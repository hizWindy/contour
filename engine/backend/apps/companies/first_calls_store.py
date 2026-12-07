"""`companies.call_picks`: one person's first calls for one day (PLAN-V35 T5-3). Table code only:
what a pick means is in `first_calls.py`."""

import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, Date, cast, func, select, update
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.helper_models import CallPicks
from core.hubspot.models import HubSpotCompany

MELBOURNE = ZoneInfo("Australia/Melbourne")


async def by_id(session: AsyncSession, picks_id: uuid.UUID) -> CallPicks | None:
    return await session.get(CallPicks, picks_id)


async def of_day(session: AsyncSession, user_id: uuid.UUID, day: date) -> CallPicks | None:
    """This person's first calls for the day, if they were made."""
    return await session.scalar(
        select(CallPicks).where(CallPicks.user_id == user_id, CallPicks.day == day)
    )


async def add(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    day: date,
    candidates: Sequence[dict[str, Any]],
    picks: Sequence[dict[str, Any]],
    facts: dict[str, Any],
) -> uuid.UUID | None:
    """A new list for this person and day, with code's picks in it, still to be looked at by
    Claude. None when there is one already: one statement, so two starts at once make one list
    and pay once. The caller commits."""
    made: uuid.UUID | None = await session.scalar(
        insert(CallPicks)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            day=day,
            status="drafting",
            candidates=list(candidates),
            picks=list(picks),
            facts=facts,
        )
        .on_conflict_do_nothing(index_elements=[CallPicks.user_id, CallPicks.day])
        .returning(CallPicks.id)
    )
    return made


def _flagged(flag: str) -> ColumnElement[bool]:
    """The row's `facts` has this flag set to true."""
    flagged: ColumnElement[bool] = CallPicks.facts[flag].as_boolean().is_(True)
    return flagged


async def retake(
    session: AsyncSession,
    picks_id: uuid.UUID,
    *,
    flag: str,
    candidates: Sequence[dict[str, Any]],
    picks: Sequence[dict[str, Any]],
    facts: dict[str, Any],
) -> bool:
    """Takes a finished list whose `facts` has `flag` for a new list: code's new candidates and
    picks, the flag gone, waiting for Claude again. True when this call took it: one statement,
    so two starts at once take it once. What it cost before stays counted. The caller commits."""
    taken = await session.scalar(
        update(CallPicks)
        .where(CallPicks.id == picks_id, CallPicks.status != "drafting", _flagged(flag))
        .values(
            status="drafting",
            candidates=list(candidates),
            picks=list(picks),
            facts=facts,
            ai_written=False,
            error=None,
            finished_at=None,
            created_at=func.now(),  # when this list started: the stuck rule reads it
        )
        .returning(CallPicks.id)
    )
    return taken is not None


async def tasks_read(session: AsyncSession, picks_id: uuid.UUID, flag: str) -> bool:
    """Drops `flag` from a list's `facts`, and changes nothing else. The caller commits."""
    cleared = await session.scalar(
        update(CallPicks)
        .where(CallPicks.id == picks_id, _flagged(flag))
        .values(facts=CallPicks.facts.op("-", return_type=JSONB)(flag))
        .returning(CallPicks.id)
    )
    return cleared is not None


async def fail_stuck(session: AsyncSession, *, before: datetime, why: str, now: datetime) -> int:
    """Lists a restart left half made (made before `before`, still waiting for Claude) end with
    code's picks and one plain line. How many. The caller commits."""
    failed = await session.scalars(
        update(CallPicks)
        .where(CallPicks.status == "drafting", CallPicks.created_at < before)
        .values(status="failed", error=why, finished_at=now)
        .returning(CallPicks.id)
    )
    return len(failed.all())


@dataclass(frozen=True)
class CompanyNow:
    """A HubSpot company as our copy has it now."""

    name: str
    owner_id: str | None
    last_contact: date | None  # the newest of its last activity (Melbourne's day) and contacted


async def companies_now(session: AsyncSession, ids: Iterable[str | None]) -> dict[str, CompanyNow]:
    """Each of these HubSpot companies that is in our copy, by its id."""
    wanted = {key for key in ids if key}
    if not wanted:
        return {}
    company = HubSpotCompany
    last = func.greatest(
        cast(func.timezone(MELBOURNE.key, company.last_activity), Date), company.last_contacted
    )
    rows = await session.execute(
        select(company.hubspot_id, company.name, company.owner_id, last).where(
            company.hubspot_id.in_(wanted)
        )
    )
    return {key: CompanyNow(name, owner, seen) for key, name, owner, seen in rows.all()}
