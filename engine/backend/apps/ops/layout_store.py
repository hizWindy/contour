"""The database code for `ops.csv_layouts`: which column of the old tool's file is which, kept by
the file's header (PLAN-V35 T4-2, choice 26)."""

import uuid
from datetime import datetime

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.ops.tables import CsvLayout


async def get(session: AsyncSession, header_hash: str) -> dict[str, str] | None:
    """The choice kept for this header, or None the first time it is seen."""
    found = await session.get(CsvLayout, header_hash)
    if found is None:
        return None
    return {str(field): str(column) for field, column in found.columns.items()}


async def save(
    session: AsyncSession,
    header_hash: str,
    columns: dict[str, str],
    *,
    by: uuid.UUID | None,
    at: datetime,
) -> None:
    """Keeps the choice for this header: the newest choice wins."""
    statement = insert(CsvLayout).values(
        header_hash=header_hash, columns=columns, saved_by=by, saved_at=at
    )
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=[CsvLayout.header_hash],
            set_={"columns": columns, "saved_by": by, "saved_at": at},
        )
    )
