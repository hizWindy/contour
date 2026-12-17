"""What the meeting's services share (PLAN-V38 Part 4): one request's context, and the people.

- **The team** (`team`): who an action can go to. An active account with either Strategy meeting
  tick (an Admin has every tick), and not a Viewer, who changes nothing. An owner is always one
  of them: a name heard that isn't on the team is asked about, never guessed.
- **People by id** (`people`): names only, never an address.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final

from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import meeting_store, team_store
from apps.strategy_meeting.cycle import MeetingFacts, next_meeting, schedule_of, today_of
from apps.strategy_meeting.now import JOIN, RUN
from apps.strategy_meeting.schemas import StrategyPersonOut
from apps.strategy_meeting.tables import Meeting, MeetingProject
from core.api.errors import Problem
from core.auth.features import effective_features, is_viewer
from core.auth.models import User
from core.config import Settings

APP: Final = "strategy_meeting"
TEAM_MAX: Final = 200


@dataclass(frozen=True)
class Ask:
    """One request: its session, the settings in use, the time, who asks and whether they may
    run the meeting (the Run tick, and not a Viewer; sign-in off: yes)."""

    session: AsyncSession
    settings: Settings
    now: datetime
    user_id: uuid.UUID | None
    runs: bool
    app: FastAPI | None = None

    @property
    def today(self) -> date:
        return today_of(self.now)


def next_meeting_after(settings: Settings, today: date) -> date:
    """The meeting day after today's: what "by the next meeting" and "next week" mean."""
    return next_meeting(schedule_of(settings), today, MeetingFacts(last_held_on=today))


async def team(session: AsyncSession) -> list[StrategyPersonOut]:
    """Who an action can go to (see the module text), by name."""
    rows = await session.execute(
        select(User.id, User.name, User.role, User.features)
        .where(User.active.is_(True), User.deleted_at.is_(None))
        .order_by(func.lower(User.name), User.id)
    )
    found: list[StrategyPersonOut] = []
    for user_id, name, role, features in rows.all():
        if is_viewer(role):
            continue
        owned = effective_features(role, features)
        if JOIN in owned or RUN in owned:
            found.append(StrategyPersonOut(id=user_id, name=name))
        if len(found) >= TEAM_MAX:
            break
    return found


async def people(
    session: AsyncSession, ids: Iterable[uuid.UUID | None]
) -> dict[uuid.UUID, StrategyPersonOut]:
    """These accounts by id, where active. A deleted one is left out."""
    wanted = [person_id for person_id in ids if person_id is not None]
    return {
        account.id: StrategyPersonOut(id=account.id, name=account.name)
        for account in await team_store.by_ids(session, wanted)
    }


def first_name(name: str) -> str:
    return name.split()[0] if name.split() else name


def came_ids(meeting: Meeting) -> list[uuid.UUID]:
    """Who came, by account."""
    found: list[uuid.UUID] = []
    for value in meeting.came or []:
        try:
            found.append(uuid.UUID(str(value)))
        except ValueError:
            continue
    return found


# --- The meeting a request is about, and the problems every route shares ---------------------


def not_found() -> Problem:
    return Problem(
        404,
        "Meeting not found",
        "This meeting isn't in Contour HQ. Open the Strategy meeting again.",
        code="meeting_not_found",
    )


def not_open() -> Problem:
    return Problem(
        409,
        "The meeting has ended",
        "This meeting has ended, so its notes can't change now. Its minutes are ready to check.",
        code="meeting_not_open",
    )


def not_on_meeting() -> Problem:
    return Problem(
        422,
        "That project isn't in this meeting",
        "Pick a project on the meeting's list.",
        code="meeting_project_invalid",
    )


def not_on_team() -> Problem:
    return Problem(
        422,
        "Who owns this?",
        "Pick someone on the team: a person with the Strategy meeting.",
        code="meeting_person_invalid",
    )


async def get_meeting(ask: Ask, meeting_id: uuid.UUID, *, lock: bool = False) -> Meeting:
    found = await meeting_store.get(ask.session, meeting_id, lock=lock)
    if found is None:
        raise not_found()
    return found


async def get_open(ask: Ask, meeting_id: uuid.UUID) -> Meeting:
    """The meeting, locked until the transaction ends, while it is open."""
    found = await get_meeting(ask, meeting_id, lock=True)
    if found.state != "open":
        raise not_open()
    return found


async def copy_of(
    ask: Ask, meeting_id: uuid.UUID, project_id: uuid.UUID | None
) -> MeetingProject | None:
    """The meeting's copy of a project (None for no project). Raises 422 when it isn't on the
    meeting's list."""
    if project_id is None:
        return None
    found = await meeting_store.item_of(ask.session, meeting_id, project_id)
    if found is None:
        raise not_on_meeting()
    return found
