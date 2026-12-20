"""The meeting's notes (`strategy_meeting.notes`, PLAN-V38 choice 25): what was said or typed,
each saved as it was made. The browser's own key makes a note sent twice save once.

One row a meeting has the key `transcript`: what AI read in an uploaded transcript, in its
`ai_result` (each finding's action or change, by the finding's id). Its body is code's own line,
never the transcript. The meeting's screen doesn't list it.

PLAN-V40 Part 6 reads the notes about one project, meeting by meeting, for its panel
(`about_project`).
"""

import uuid
from collections import defaultdict
from collections.abc import Sequence
from datetime import datetime
from typing import Any, Final

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Note

NOTES_MAX: Final = 300  # a meeting's notes on screen at most
PROJECT_NOTES_MAX: Final = 1_000  # one project's notes a panel read holds at most (TBC)
TRANSCRIPT_KEY: Final = "transcript"


async def save_once(
    session: AsyncSession,
    *,
    meeting_id: uuid.UUID,
    client_key: str,
    body: str,
    project_id: uuid.UUID | None,
    author_id: uuid.UUID | None,
    ai_state: str,
    ai_note: str | None,
    now: datetime,
) -> tuple[Note, bool]:
    """Saves a note, or finds the one saved with the same key. True when it is new."""
    made = await session.execute(
        insert(Note)
        .values(
            id=uuid.uuid4(),
            meeting_id=meeting_id,
            project_id=project_id,
            author_id=author_id,
            client_key=client_key,
            body=body,
            ai_state=ai_state,
            ai_note=ai_note,
            created_at=now,
            updated_at=now,
        )
        .on_conflict_do_nothing(index_elements=["meeting_id", "client_key"])
        .returning(Note.id)
    )
    is_new = made.first() is not None
    found = await session.scalar(
        select(Note)
        .where(Note.meeting_id == meeting_id, Note.client_key == client_key)
        .execution_options(populate_existing=True)
    )
    if found is None:  # pragma: no cover - it was just saved, or it was there
        raise LookupError("the note is gone")
    return found, is_new


async def of_meeting(session: AsyncSession, meeting_id: uuid.UUID) -> list[Note]:
    """The meeting's notes, oldest first (never the transcript's row)."""
    rows = await session.scalars(
        select(Note)
        .where(Note.meeting_id == meeting_id, Note.client_key != TRANSCRIPT_KEY)
        .order_by(Note.created_at, Note.id)
        .limit(NOTES_MAX)
    )
    return list(rows)


async def about_project(
    session: AsyncSession, project_id: uuid.UUID, meeting_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, list[Note]]:
    """The notes about one project in these meetings, by meeting, oldest first (never the
    transcript's row). `PROJECT_NOTES_MAX` at most, the newest kept."""
    if not meeting_ids:
        return {}
    rows = await session.scalars(
        select(Note)
        .where(
            Note.project_id == project_id,
            Note.meeting_id.in_(list(meeting_ids)),
            Note.client_key != TRANSCRIPT_KEY,
        )
        .order_by(Note.created_at.desc(), Note.id)
        .limit(PROJECT_NOTES_MAX)
    )
    found: defaultdict[uuid.UUID, list[Note]] = defaultdict(list)
    for row in reversed(list(rows)):
        found[row.meeting_id].append(row)
    return dict(found)


async def get(
    session: AsyncSession, meeting_id: uuid.UUID, note_id: uuid.UUID, *, lock: bool = False
) -> Note | None:
    query = select(Note).where(Note.id == note_id, Note.meeting_id == meeting_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    found: Note | None = await session.scalar(query)
    return found


async def transcript_row(
    session: AsyncSession, meeting_id: uuid.UUID, *, lock: bool = False
) -> Note | None:
    """The meeting's row for what AI read in its transcript, if one was read."""
    query = select(Note).where(Note.meeting_id == meeting_id, Note.client_key == TRANSCRIPT_KEY)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    found: Note | None = await session.scalar(query)
    return found


async def transcript_entries(
    session: AsyncSession, meeting_id: uuid.UUID
) -> dict[str, dict[str, Any]]:
    """What the transcript's row keeps for each finding, by the finding's id."""
    row = await transcript_row(session, meeting_id)
    found = (row.ai_result or {}).get("findings", {}) if row is not None else {}
    return {key: value for key, value in found.items() if isinstance(value, dict)}


async def save_transcript_row(
    session: AsyncSession,
    *,
    meeting_id: uuid.UUID,
    body: str,
    author_id: uuid.UUID | None,
    result: dict[str, Any],
    now: datetime,
) -> Note:
    """Keeps what AI read in a transcript (each finding's action or change), in place of what an
    earlier transcript gave."""
    found = await transcript_row(session, meeting_id, lock=True)
    if found is None:
        found = Note(
            meeting_id=meeting_id,
            author_id=author_id,
            client_key=TRANSCRIPT_KEY,
            body=body,
            ai_state="done",
            created_at=now,
        )
        session.add(found)
    found.body = body
    found.ai_result = result
    found.ai_state = "done"
    found.ai_note = None
    found.updated_at = now
    return found
