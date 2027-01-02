"""The database code for `companies.weekly_reports` (PLAN-V35 T5-2), one row a person and week, and
for `companies.weekly_summaries` (PLAN-V41 T3-7), one row a week: the team's summary of them.

Every change that could race is one statement, so two jobs at once, or a job and a click, never
draft or send the same report twice:

- `add_drafting` inserts the week's row, or does nothing when it is there already, and so does
  `add_ready`, for the daily fill (PLAN-V41 T3-6);
- `claim_for_draft` takes an unsent report that holds no draft for a new one, once;
- `mark_sent` and `mark_nudged` each change a row once, and say whether this call did;
- `take_summary` lets one start write a week's summary, and `end_summary` only the one that took it.

What changes only a part of a row, like one of its three boxes, holds the row first (`to_change`).
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.helper_models import TeamSummary, WeeklyReport
from core.auth.models import User

UNSENT: Final = ("ready", "failed")  # drafted, and waiting for the rep


async def by_id(session: AsyncSession, report_id: uuid.UUID) -> WeeklyReport | None:
    return await session.get(WeeklyReport, report_id)


async def to_change(session: AsyncSession, report_id: uuid.UUID) -> WeeklyReport | None:
    """One report as it is now, held until the caller commits. What AI adds at 5:00 pm and what
    its person saves in the same second then come one after the other, and neither writes over
    the other (PLAN-V41 T3-6)."""
    return await session.scalar(
        select(WeeklyReport)
        .where(WeeklyReport.id == report_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


async def of_week(
    session: AsyncSession, user_id: uuid.UUID, week_start: date
) -> WeeklyReport | None:
    return await session.scalar(
        select(WeeklyReport).where(
            WeeklyReport.user_id == user_id, WeeklyReport.week_start == week_start
        )
    )


async def add_drafting(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    week_start: date,
    trigger: str,
    made_by: uuid.UUID | None,
) -> uuid.UUID | None:
    """A new report for the week, saved as `drafting`. None when the person already has one for
    that week: the unique index lets one in. The caller commits."""
    found: uuid.UUID | None = await session.scalar(
        insert(WeeklyReport)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            week_start=week_start,
            status="drafting",
            trigger=trigger,
            made_by=made_by,
            draft_started_at=func.now(),
        )
        .on_conflict_do_nothing(index_elements=["user_id", "week_start"])
        .returning(WeeklyReport.id)
    )
    return found


async def add_ready(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    week_start: date,
    stage: int,
    questions: Sequence[Mapping[str, str]],
    answers: Sequence[Mapping[str, str]],
    numbers: Mapping[str, int],
    now: datetime,
) -> bool:
    """The week's report as the daily fill makes it: `ready` from the start, because nothing is
    being written, so its person can type in it. True when this call made it, False when the
    person has one. The caller commits."""
    made = await session.scalar(
        insert(WeeklyReport)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            week_start=week_start,
            status="ready",
            trigger="job",
            stage=stage,
            questions=list(questions),
            answers=list(answers),
            numbers=dict(numbers),
            counted_at=now,
        )
        .on_conflict_do_nothing(index_elements=["user_id", "week_start"])
        .returning(WeeklyReport.id)
    )
    return made is not None


async def count_unsent(
    session: AsyncSession,
    user_id: uuid.UUID,
    week_start: date,
    numbers: Mapping[str, int],
    now: datetime,
) -> None:
    """Puts code's numbers as they are now on an unsent report. The caller commits."""
    await session.execute(
        update(WeeklyReport)
        .where(
            WeeklyReport.user_id == user_id,
            WeeklyReport.week_start == week_start,
            WeeklyReport.status.in_(UNSENT),
        )
        .values(numbers=dict(numbers), counted_at=now, updated_at=func.now())
    )


async def add_cost(session: AsyncSession, report_id: uuid.UUID, cost: Decimal) -> None:
    """Adds what one request cost to its report, whatever else changes on it. The caller
    commits."""
    await session.execute(
        update(WeeklyReport)
        .where(WeeklyReport.id == report_id)
        .values(cost_usd=WeeklyReport.cost_usd + cost, updated_at=func.now())
    )


async def claim_for_draft(
    session: AsyncSession, report_id: uuid.UUID, *, trigger: str, made_by: uuid.UUID | None
) -> bool:
    """Takes an unsent report that holds no draft yet for a new one. AI's daily lines aren't a
    draft. True when this call took it: a second call finds it `drafting` and takes nothing. The
    caller commits."""
    taken = await session.scalar(
        update(WeeklyReport)
        .where(
            WeeklyReport.id == report_id,
            WeeklyReport.status.in_(UNSENT),
            WeeklyReport.ai_written.is_(False),
        )
        .values(
            status="drafting",
            stage=0,
            error=None,
            trigger=trigger,
            made_by=made_by,
            draft_started_at=func.now(),
            updated_at=func.now(),
        )
        .returning(WeeklyReport.id)
    )
    return taken is not None


async def fail_stuck(
    session: AsyncSession, report_id: uuid.UUID, *, before: datetime, why: str
) -> bool:
    """Fails a draft nothing has touched since `before` (a restart left it running). True when
    this call failed it. The caller commits."""
    failed = await session.scalar(
        update(WeeklyReport)
        .where(
            WeeklyReport.id == report_id,
            WeeklyReport.status == "drafting",
            WeeklyReport.updated_at < before,
        )
        .values(status="failed", error=why, updated_at=func.now())
        .returning(WeeklyReport.id)
    )
    return failed is not None


async def mark_sent(session: AsyncSession, report_id: uuid.UUID, now: datetime) -> bool:
    """Sends an unsent report. True when this call sent it: a second click changes nothing. The
    caller commits."""
    sent = await session.scalar(
        update(WeeklyReport)
        .where(WeeklyReport.id == report_id, WeeklyReport.status.in_(UNSENT))
        .values(status="sent", sent_at=now, updated_at=func.now())
        .returning(WeeklyReport.id)
    )
    return sent is not None


async def mark_nudged(session: AsyncSession, report_id: uuid.UUID, now: datetime) -> bool:
    """Marks Monday's reminder as gone for an unsent report. True when this call marked it, so
    the reminder goes once. The caller commits."""
    nudged = await session.scalar(
        update(WeeklyReport)
        .where(
            WeeklyReport.id == report_id,
            WeeklyReport.status.in_(UNSENT),
            WeeklyReport.nudged_at.is_(None),
        )
        .values(nudged_at=now, updated_at=func.now())
        .returning(WeeklyReport.id)
    )
    return nudged is not None


async def mine(
    session: AsyncSession, user_id: uuid.UUID, *, limit: int, offset: int
) -> tuple[list[WeeklyReport], int]:
    """A person's own reports, the newest week first, and how many there are in all."""
    total = await session.scalar(
        select(func.count()).select_from(WeeklyReport).where(WeeklyReport.user_id == user_id)
    )
    rows = await session.scalars(
        select(WeeklyReport)
        .where(WeeklyReport.user_id == user_id)
        .order_by(WeeklyReport.week_start.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(rows), total or 0


async def newest_unsent(
    session: AsyncSession, user_id: uuid.UUID, *, since: date, until: date
) -> WeeklyReport | None:
    """The person's newest drafted report that isn't sent, of the weeks from `since` to `until`
    (both Mondays, both counted)."""
    return await session.scalar(
        select(WeeklyReport)
        .where(
            WeeklyReport.user_id == user_id,
            WeeklyReport.status.in_(UNSENT),
            WeeklyReport.week_start >= since,
            WeeklyReport.week_start <= until,
        )
        .order_by(WeeklyReport.week_start.desc())
        .limit(1)
    )


async def of_everyone(session: AsyncSession, week_start: date) -> list[tuple[WeeklyReport, User]]:
    """Every person's report for one week, with the person, by name."""
    rows = await session.execute(
        select(WeeklyReport, User)
        .join(User, User.id == WeeklyReport.user_id)
        .where(WeeklyReport.week_start == week_start)
        .order_by(func.lower(User.name), User.id)
    )
    return [(report, user) for report, user in rows.all()]


async def weeks_page(
    session: AsyncSession, *, before: date, limit: int, offset: int
) -> tuple[list[date], int]:
    """The weeks before `before` that have a report, the newest first, and how many there are."""
    weeks = (
        select(WeeklyReport.week_start)
        .where(WeeklyReport.week_start < before)
        .group_by(WeeklyReport.week_start)
    )
    total = await session.scalar(select(func.count()).select_from(weeks.subquery()))
    rows = await session.scalars(
        weeks.order_by(WeeklyReport.week_start.desc()).limit(limit).offset(offset)
    )
    return list(rows), total or 0


async def of_weeks(session: AsyncSession, weeks: Sequence[date]) -> list[tuple[WeeklyReport, User]]:
    """Every report of these weeks with its person: the newest week first, then by name."""
    if not weeks:
        return []
    rows = await session.execute(
        select(WeeklyReport, User)
        .join(User, User.id == WeeklyReport.user_id)
        .where(WeeklyReport.week_start.in_(list(weeks)))
        .order_by(WeeklyReport.week_start.desc(), func.lower(User.name), User.id)
    )
    return [(report, user) for report, user in rows.all()]


async def reports_of(
    session: AsyncSession, people: Collection[uuid.UUID], weeks: Collection[date]
) -> list[WeeklyReport]:
    """These people's reports for these weeks, in any order."""
    if not people or not weeks:
        return []
    rows = await session.scalars(
        select(WeeklyReport).where(
            WeeklyReport.user_id.in_(list(people)), WeeklyReport.week_start.in_(list(weeks))
        )
    )
    return list(rows)


async def to_recount(
    session: AsyncSession, week_start: date, week_end: datetime
) -> list[WeeklyReport]:
    """The week's reports whose numbers were counted before the week ended."""
    rows = await session.scalars(
        select(WeeklyReport).where(
            WeeklyReport.week_start == week_start,
            WeeklyReport.status != "drafting",
            (WeeklyReport.counted_at.is_(None)) | (WeeklyReport.counted_at < week_end),
        )
    )
    return list(rows)


async def people_with_hubspot_user(session: AsyncSession) -> list[User]:
    """The accounts that can sign in, have a HubSpot user and whose weekly report isn't switched
    off, by name. The Call logs tick is the caller's check (`weekly_report.gets_report`)."""
    rows = await session.scalars(
        select(User)
        .where(
            User.active.is_(True),
            User.weekly_report.is_(True),
            User.hubspot_owner_id.is_not(None),
            User.no_hubspot_user.is_(False),
        )
        .order_by(func.lower(User.name), User.id)
    )
    return list(rows)


def stuck_before(now: datetime, minutes: int) -> datetime:
    return now - timedelta(minutes=minutes)


# --- The team's summary of a week (PLAN-V41 T3-7) ------------------------------------------------


async def sent_of_week(session: AsyncSession, week_start: date) -> list[WeeklyReport]:
    """The week's sent reports, by their writer's name. What isn't sent is never read here."""
    rows = await session.scalars(
        select(WeeklyReport)
        .join(User, User.id == WeeklyReport.user_id)
        .where(WeeklyReport.week_start == week_start, WeeklyReport.status == "sent")
        .order_by(func.lower(User.name), User.id)
    )
    return list(rows)


async def sent_ids(session: AsyncSession, week_start: date) -> set[str]:
    """The ids of the week's sent reports."""
    rows = await session.scalars(
        select(WeeklyReport.id).where(
            WeeklyReport.week_start == week_start, WeeklyReport.status == "sent"
        )
    )
    return {str(report_id) for report_id in rows}


async def people_with_report(session: AsyncSession, week_start: date) -> set[uuid.UUID]:
    """Who has a report for the week, sent or not."""
    rows = await session.scalars(
        select(WeeklyReport.user_id).where(WeeklyReport.week_start == week_start)
    )
    return set(rows)


async def summary_of(session: AsyncSession, week_start: date) -> TeamSummary | None:
    """The week's summary as it is now."""
    return await session.scalar(
        select(TeamSummary)
        .where(TeamSummary.week_start == week_start)
        .execution_options(populate_existing=True)
    )


async def summaries_of(session: AsyncSession, weeks: Collection[date]) -> list[TeamSummary]:
    """These weeks' summaries, in any order. A week with none isn't there."""
    if not weeks:
        return []
    rows = await session.scalars(select(TeamSummary).where(TeamSummary.week_start.in_(list(weeks))))
    return list(rows)


async def take_summary(
    session: AsyncSession, week_start: date, *, now: datetime, stuck_before: datetime
) -> uuid.UUID | None:
    """Takes the week's summary to write it: its row, made when it isn't there. What it holds
    stays until the new words are in. None while another start writes it, unless a restart left
    that one behind (`stuck_before`). The caller commits."""
    taken: uuid.UUID | None = await session.scalar(
        insert(TeamSummary)
        .values(id=uuid.uuid4(), week_start=week_start, status="drafting", started_at=now)
        .on_conflict_do_update(
            index_elements=["week_start"],
            set_={
                "status": "drafting",
                "started_at": now,
                "finished_at": None,
                "error": None,
                "updated_at": func.now(),
            },
            where=or_(TeamSummary.status != "drafting", TeamSummary.started_at < stuck_before),
        )
        .returning(TeamSummary.id)
    )
    return taken


async def end_summary(
    session: AsyncSession, summary_id: uuid.UUID, *, started_at: datetime, **values: Any
) -> bool:
    """Ends the writing of a summary with these values. Only the start that took it may: False
    when a later one has it. The caller commits."""
    ended = await session.scalar(
        update(TeamSummary)
        .where(
            TeamSummary.id == summary_id,
            TeamSummary.status == "drafting",
            TeamSummary.started_at == started_at,
        )
        .values(**values, updated_at=func.now())
        .returning(TeamSummary.id)
    )
    return ended is not None


async def add_summary_cost(session: AsyncSession, summary_id: uuid.UUID, cost: Decimal) -> None:
    """Adds what one request cost to its summary. The caller commits."""
    await session.execute(
        update(TeamSummary)
        .where(TeamSummary.id == summary_id)
        .values(cost_usd=TeamSummary.cost_usd + cost, updated_at=func.now())
    )
