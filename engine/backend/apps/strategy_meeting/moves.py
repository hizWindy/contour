"""The one start for every move from BD to CR (PLAN-V38 T6-2): Key projects' one path
(`project_edit.apply`, for a move by hand and a status update's save) and a move made in HubSpot
that the copy brings in (`project_edit.follow_hubspot`) each call `moved` in the move's own
transaction. It saves the project's handover note as being written, and the writer
(`handover.py`) writes it after the commit. It sits apart from the writer, so the code that moves
a project needs nothing else.
"""

import logging
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import written_store
from apps.strategy_meeting.tables import WrittenAhead

log = logging.getLogger(__name__)

KIND: Final = "handover"
PENDING: Final = "strategy_handover_pending"  # in a session's info: a note waits for the writer


def version_of(row: WrittenAhead) -> int:
    """The note's version, which an edit sends back (kept with the note's own data)."""
    found = (row.extra or {}).get("version")
    return found if isinstance(found, int) and found >= 1 else 1


async def moved(
    session: AsyncSession,
    project_id: uuid.UUID,
    *,
    before: str,
    after: str,
    by: uuid.UUID | None,
    via: str,
    now: datetime,
) -> bool:
    """A project's group changed from `before` to `after`. A move from BD to CR saves its note
    as being written, unless a person edited it already: their words are never written over.
    Called in the move's own transaction, before its commit, while the caller holds the project.
    True: a note waits for the writer."""
    if before != "bd" or after != "cr":
        return False
    row = await written_store.of_project(session, KIND, project_id, lock=True)
    if row is not None and row.edited_at is not None:
        return False
    version = version_of(row) + 1 if row is not None else 1
    if row is None:
        row = WrittenAhead(kind=KIND, subject=str(project_id), project_id=project_id)
        row.cost_usd = Decimal(0)
        written_store.add(session, row)
    row.status = "drafting"
    row.facts, row.facts_key = {}, None
    row.lines, row.code_lines, row.sources = None, [], []
    row.extra = {
        "moved_at": now.isoformat(),
        "moved_by": str(by) if by is not None else None,
        "via": via,
        "version": version,
    }
    row.ai_written = False
    row.error = None
    row.made_at = None
    row.updated_at = now
    session.info[PENDING] = True
    log.info("strategy_handover_due", extra={"project_id": str(project_id), "via": via})
    return True


def waiting(session: AsyncSession) -> bool:
    """Whether a move in this session left a note for the writer. It forgets it once asked."""
    return bool(session.info.pop(PENDING, False))
