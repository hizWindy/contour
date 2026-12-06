"""The database code of ABN Lookup's saved answers (`core.abn_lookups`, core/abn/models.py).

Each answer is written with one upsert, so two researches that save the same answer at once
can't clash. The caller commits.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.abn.client import AbnRecord
from core.abn.models import ASKED_MAX_CHARS, AbnAnswer, AnswerKind


@dataclass(frozen=True)
class SavedRecord:
    """An ABN's saved record: `record` None means the ABR had no record of it."""

    record: AbnRecord | None
    read_at: datetime


@dataclass(frozen=True)
class SavedSearch:
    """A name search's saved answer: the ABN it matched, or None for no sure match."""

    abn: str | None
    read_at: datetime


def name_asked(key: str, state: str) -> str:
    """What a name search is saved under: the name as compared, then the state."""
    return f"{key[: ASKED_MAX_CHARS - 4]}|{state}"


async def _saved(
    session: AsyncSession, kind: AnswerKind, asked: str, since: datetime
) -> AbnAnswer | None:
    found: AbnAnswer | None = await session.scalar(
        select(AbnAnswer).where(
            AbnAnswer.kind == kind, AbnAnswer.asked == asked, AbnAnswer.read_at >= since
        )
    )
    return found


async def saved_record(session: AsyncSession, abn: str, since: datetime) -> SavedRecord | None:
    """The saved record of `abn` read since `since`, or None when there is none that new."""
    row = await _saved(session, "abn", abn, since)
    if row is None:
        return None
    if row.abn is None or row.name is None or row.status not in ("active", "cancelled"):
        return SavedRecord(None, row.read_at)
    record = AbnRecord(
        abn=row.abn,
        name=row.name,
        status="active" if row.status == "active" else "cancelled",
        status_since=row.status_since,
        entity_type=row.entity_type,
        state=row.state,
    )
    return SavedRecord(record, row.read_at)


async def saved_search(
    session: AsyncSession, key: str, state: str, since: datetime
) -> SavedSearch | None:
    """The saved answer of the name search for `key` in `state` since `since`, or None."""
    row = await _saved(session, "name", name_asked(key, state), since)
    return None if row is None else SavedSearch(row.abn, row.read_at)


async def _upsert(session: AsyncSession, values: dict[str, Any]) -> None:
    statement = insert(AbnAnswer).values(**values)
    new = statement.excluded
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=[AbnAnswer.kind, AbnAnswer.asked],
            set_={
                column: getattr(new, column) for column in values if column not in ("kind", "asked")
            },
        )
    )


async def save_record(
    session: AsyncSession, abn: str, record: AbnRecord | None, read_at: datetime
) -> None:
    """Keeps the record of `abn`, in place of an older one. None keeps that the ABR has none."""
    await _upsert(
        session,
        {
            "kind": "abn",
            "asked": abn,
            "abn": record.abn if record else None,
            "name": record.name[:200] if record else None,
            "status": record.status if record else None,
            "status_since": record.status_since if record else None,
            "entity_type": record.entity_type[:200] if record and record.entity_type else None,
            "state": record.state if record else None,
            "read_at": read_at,
        },
    )


async def save_search(
    session: AsyncSession, key: str, state: str, abn: str | None, read_at: datetime
) -> None:
    """Keeps a name search's answer: the ABN it matched, or None for no sure match."""
    await _upsert(
        session,
        {
            "kind": "name",
            "asked": name_asked(key, state),
            "abn": abn,
            "name": None,
            "status": None,
            "status_since": None,
            "entity_type": None,
            "state": state,
            "read_at": read_at,
        },
    )
