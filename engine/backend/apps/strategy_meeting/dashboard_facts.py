"""What the Strategy meeting tells Reporting (PLAN-V38 T7-1, choice 40), through core's hook
(`core/dashboard_facts.py`), so Reporting never imports this project.

- **The list as Key projects shows it** (`project_list.read_list`, as nobody in particular):
  this quarter's total and its change since the last meeting, each section's total, and each
  project with its section and the date that places it. So the report and Key projects' tiles
  can't disagree.
- **A date that slipped** (`slipped_from`): the date that places a project (a BD project's
  strategy date, else its close date) is later now than on the last meeting's copy of the list.
  A date that wasn't known then, or isn't now, didn't slip, and nor did another date (a BD
  project's close date, while its strategy date places it).
- **Left this quarter** (`left_quarter`): on the last meeting's list it was in one of this
  quarter's sections, and now it isn't.
- **The last 4 meetings that ended** (`LAST_MEETINGS`): how many projects each one's copy of the
  list held, how many of them were ready when it started (Part 4 keeps that on the copy), and its
  actions done on time by the Actions page's own rule (`action_rules.tally`): done by their day,
  out of those done or open past their day. A closed action isn't judged either way.
- **Late actions** from those meetings: open and past their day, the most days late first, each
  with its project's and its owner's names. Never an action's words.

It only reads: no AI, no HubSpot request and no write.
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final, cast

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import project_list
from apps.strategy_meeting.action_rules import Judged, Status, tally
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.rules import SECTION_QUARTER, DateKind
from apps.strategy_meeting.schemas import StrategyChangeOut, StrategyProjectOut
from apps.strategy_meeting.tables import Action, Meeting, MeetingProject, Project
from core.auth.models import User
from core.config import Settings
from core.dashboard_facts import (
    DashboardFacts,
    KeyProjectFact,
    KeySectionFact,
    LateActionFact,
    StrategyFacts,
    StrategyMeetingFact,
)

LAST_MEETINGS: Final = 4  # the report's actions are those of the last 4 meetings (choice 40)


# --- The rules (pure) ----------------------------------------------------------------------------


def slipped_from(kind: DateKind, changes: Iterable[StrategyChangeOut]) -> date | None:
    """The date that places a project, as the last meeting's list had it, when it is later now
    (see the module text). None: it didn't slip."""
    moved = "strategy_on" if kind == "strategy" else "close_on"
    for change in changes:
        if (
            change.kind == moved
            and change.from_on is not None
            and change.to_on is not None
            and change.to_on > change.from_on
        ):
            return change.from_on
    return None


def left_quarter(changes: Iterable[StrategyChangeOut]) -> bool:
    """It was in this quarter on the last meeting's list, and now it isn't."""
    return any(
        change.kind == "section"
        and change.from_section is not None
        and change.to_section is not None
        and SECTION_QUARTER[change.from_section] == "this"
        and SECTION_QUARTER[change.to_section] != "this"
        for change in changes
    )


def owner_of(row: StrategyProjectOut) -> str | None:
    """Who to ask about a project, as its "Talk about these first" card names them: the BD rep,
    or for Client relations its own rep, else the BD rep."""
    rep = (row.cr_rep or row.bd_rep) if row.group == "cr" else row.bd_rep
    return rep.name if rep is not None else None


def project_fact(row: StrategyProjectOut) -> KeyProjectFact:
    return KeyProjectFact(
        id=str(row.id),
        deal_name=row.deal_name,
        company_name=row.company_name,
        section=row.section,
        amount_cents=row.amount_cents,
        date_on=row.date_on,
        slipped_from=slipped_from(row.date_kind, row.changes),
        left_quarter=left_quarter(row.changes),
        owner_name=owner_of(row),
    )


@dataclass(frozen=True)
class AgreedAction:
    """An action as the report reads it: when it was agreed, and how it stands."""

    id: str
    meeting_id: uuid.UUID
    judged: Judged
    deal_name: str | None
    company_name: str | None
    owner_name: str | None


def meeting_facts(
    meetings: Sequence[tuple[uuid.UUID, date]],
    listed: Mapping[uuid.UUID, tuple[int, int]],
    actions: Sequence[AgreedAction],
    today: date,
) -> tuple[StrategyMeetingFact, ...]:
    """Each meeting, in the order given (the newest first): its list (`listed`: how many
    projects, how many ready) and its actions done on time, judged on `today`."""
    found: list[StrategyMeetingFact] = []
    for meeting_id, meeting_on in meetings:
        projects, ready = listed.get(meeting_id, (0, 0))
        counted = tally((item.judged for item in actions if item.meeting_id == meeting_id), today)
        found.append(
            StrategyMeetingFact(
                id=str(meeting_id),
                meeting_on=meeting_on,
                projects=projects,
                ready=ready,
                actions_judged=counted.of,
                actions_on_time=counted.on_time,
            )
        )
    return tuple(found)


def late_of(actions: Iterable[AgreedAction], today: date) -> tuple[LateActionFact, ...]:
    """The open actions past their day, the most days late first."""
    late = [item for item in actions if item.judged.status == "open" and item.judged.due_on < today]
    late.sort(key=lambda item: (item.judged.due_on, (item.deal_name or "").lower(), item.id))
    return tuple(
        LateActionFact(
            id=item.id,
            meeting_on=item.judged.meeting_on,
            due_on=item.judged.due_on,
            deal_name=item.deal_name,
            company_name=item.company_name,
            owner_name=item.owner_name,
        )
        for item in late
    )


# --- The reads -----------------------------------------------------------------------------------


async def last_meetings(session: AsyncSession) -> list[tuple[uuid.UUID, date]]:
    """The last meetings that ended, the newest first, as `meeting_store.last_ended` orders
    them."""
    rows = await session.execute(
        select(Meeting.id, Meeting.meeting_on)
        .where(Meeting.state == "ended")
        .order_by(Meeting.ended_at.desc(), Meeting.id)
        .limit(LAST_MEETINGS)
    )
    return [(row[0], row[1]) for row in rows.all()]


async def lists_of(
    session: AsyncSession, meeting_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, tuple[int, int]]:
    """Each meeting's copy of the list: how many projects, and how many were ready."""
    rows = await session.execute(
        select(
            MeetingProject.meeting_id,
            func.count(),
            func.count().filter(MeetingProject.ready.is_(True)),
        )
        .where(MeetingProject.meeting_id.in_(meeting_ids))
        .group_by(MeetingProject.meeting_id)
    )
    return {row[0]: (int(row[1]), int(row[2])) for row in rows.all()}


async def actions_of(
    session: AsyncSession, meetings: Sequence[tuple[uuid.UUID, date]]
) -> list[AgreedAction]:
    """The actions agreed at these meetings, with their project's and owner's names."""
    days = dict(meetings)
    rows = await session.execute(
        select(
            Action.id,
            Action.meeting_id,
            Action.status,
            Action.due_on,
            Action.done_at,
            Project.deal_name,
            Project.company_name,
            User.name,
        )
        .outerjoin(Project, Project.id == Action.project_id)
        .outerjoin(User, User.id == Action.owner_id)
        .where(Action.meeting_id.in_(list(days)))
    )
    return [
        AgreedAction(
            id=str(row[0]),
            meeting_id=row[1],
            judged=Judged(
                meeting_on=days[row[1]],
                status=cast(Status, row[2]),
                due_on=row[3],
                done_on=today_of(row[4]) if row[4] is not None else None,
            ),
            deal_name=row[5],
            company_name=row[6],
            owner_name=row[7],
        )
        for row in rows.all()
    ]


async def strategy_facts(session: AsyncSession, settings: Settings, now: datetime) -> StrategyFacts:
    """How the key projects and their meetings stand today (see the module text)."""
    listing = await project_list.read_list(session, settings, now, project_list.NOBODY)
    page, today = listing.page, listing.week.today
    meetings = await last_meetings(session)
    ids = [meeting_id for meeting_id, _ in meetings]
    listed = await lists_of(session, ids) if ids else {}
    actions = await actions_of(session, meetings) if ids else []
    sections = [section for group in page.groups for section in group.sections]
    quarter = page.this_quarter
    return StrategyFacts(
        today=today,
        quarter_words=quarter.words,
        quarter_count=quarter.count,
        quarter_cents=quarter.total_cents,
        quarter_no_value=quarter.no_value,
        quarter_change_cents=quarter.change_cents,
        sections=tuple(
            KeySectionFact(
                key=section.key,
                name=section.name,
                count=section.count,
                total_cents=section.total_cents,
                no_value=section.no_value,
            )
            for section in sections
        ),
        projects=tuple(project_fact(row) for section in sections for row in section.projects),
        meetings=meeting_facts(meetings, listed, actions, today),
        late_actions=late_of(actions, today),
    )


DASHBOARD_FACTS: Final = DashboardFacts(app="strategy_meeting", strategy=strategy_facts)
