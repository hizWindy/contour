"""What AI task 8, the handover note, reads (PLAN-V38 T6-2): one project's history in Contour HQ,
its saved status updates, the meetings' notes on it and the actions agreed on it. Read only.

Its company's calls and meetings come from the copy of HubSpot (`copy_store.py`). A note's body
had its email addresses and phone numbers cut out before it was saved.
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Action, Meeting, Note, Update


@dataclass(frozen=True)
class Saved:
    """One saved status update."""

    saved_at: datetime
    text: str | None
    next_action: str | None
    next_action_on: date | None


async def saved_updates(session: AsyncSession, project_id: uuid.UUID, *, most: int) -> list[Saved]:
    """The project's saved status updates, the newest first."""
    rows = await session.execute(
        select(
            Update.saved_at,
            Update.saved_text,
            Update.saved_next_action,
            Update.saved_next_action_on,
        )
        .where(Update.project_id == project_id, Update.saved_at.is_not(None))
        .order_by(Update.saved_at.desc(), Update.id)
        .limit(most)
    )
    return [
        Saved(saved_at, text, action, action_on)
        for saved_at, text, action, action_on in rows.all()
        if saved_at is not None
    ]


@dataclass(frozen=True)
class MeetingNote:
    """A note taken on the project in a meeting."""

    meeting_on: date
    body: str


async def notes(session: AsyncSession, project_id: uuid.UUID, *, most: int) -> list[MeetingNote]:
    """The meetings' notes on the project, the newest first."""
    rows = await session.execute(
        select(Meeting.meeting_on, Note.body)
        .join(Meeting, Meeting.id == Note.meeting_id)
        .where(Note.project_id == project_id)
        .order_by(Note.created_at.desc(), Note.id)
        .limit(most)
    )
    return [MeetingNote(meeting_on, body) for meeting_on, body in rows.all()]


@dataclass(frozen=True)
class Agreed:
    """An action a meeting agreed on the project."""

    what: str
    due_on: date
    done: bool
    owner_id: uuid.UUID | None


async def actions(session: AsyncSession, project_id: uuid.UUID, *, most: int) -> list[Agreed]:
    """The actions agreed on the project that weren't replaced or closed: the open ones, the
    soonest due first, then the ones done, the newest first. `most` of each."""
    found: list[Agreed] = []
    for status, order in (
        ("open", (Action.due_on, Action.id)),
        ("done", (Action.done_at.desc(), Action.id)),
    ):
        rows = await session.execute(
            select(Action.what, Action.due_on, Action.owner_id)
            .where(
                Action.project_id == project_id,
                Action.replaced_by_id.is_(None),
                Action.status == status,
            )
            .order_by(*order)
            .limit(most)
        )
        found += [
            Agreed(what, due_on, status == "done", owner_id)
            for what, due_on, owner_id in rows.all()
        ]
    return found
