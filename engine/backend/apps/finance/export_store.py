"""`finance.card_exports` (PLAN-V35 T3-2, choice 24). Database code only.

An export takes a month's Coded lines and marks them Exported, pointing at it. The lines are
held while it does (`FOR UPDATE`), so two exports at once never take the same line: the second
finds none left. The month's statements are held first, as a delete holds its statement first
(`statement_store.remove`): an export and a delete at the same moment go one after the other,
and the second sees what the first did. The caller commits.
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance.tables import CardExport, CardLine, CardStatement


@dataclass(frozen=True)
class FileLine:
    """One line as an export's file needs it."""

    spent_on: date
    description: str
    amount_cents: int
    account_code: str
    card_holder: str | None
    note: str | None


async def take_coded(session: AsyncSession, month: date) -> list[tuple[uuid.UUID, int]]:
    """The month's Coded lines, held until the caller commits: (id, cents). The month's
    statements are held first, in the order of their ids."""
    await session.execute(
        select(CardStatement.id)
        .where(CardStatement.month == month)
        .order_by(CardStatement.id)
        .with_for_update()
    )
    found = await session.execute(
        select(CardLine.id, CardLine.amount_cents)
        .join(CardStatement, CardStatement.id == CardLine.statement_id)
        .where(CardStatement.month == month, CardLine.status == "coded")
        .order_by(CardLine.id)
        .with_for_update(of=CardLine)
    )
    return [(row.id, row.amount_cents) for row in found]


async def add(
    session: AsyncSession,
    *,
    month: date,
    layout: str,
    line_ids: list[uuid.UUID],
    total_cents: int,
    by: uuid.UUID | None,
    now: datetime,
) -> CardExport:
    """Makes the export and marks its lines Exported."""
    made = CardExport(
        month=month,
        format=layout,
        line_count=len(line_ids),
        total_cents=total_cents,
        made_by=by,
        made_at=now,
    )
    session.add(made)
    await session.flush()
    await session.execute(
        update(CardLine)
        .where(CardLine.id.in_(line_ids), CardLine.status == "coded")
        .values(status="exported", export_id=made.id, version=CardLine.version + 1, updated_at=now)
    )
    return made


async def get(session: AsyncSession, export_id: uuid.UUID) -> CardExport | None:
    return await session.get(CardExport, export_id, populate_existing=True)


async def page(
    session: AsyncSession, *, month: date | None, limit: int, offset: int
) -> tuple[list[CardExport], int]:
    where = [] if month is None else [CardExport.month == month]
    total = await session.scalar(select(func.count()).select_from(CardExport).where(*where))
    found = await session.scalars(
        select(CardExport)
        .where(*where)
        .order_by(CardExport.made_at.desc(), CardExport.id)
        .limit(limit)
        .offset(offset)
    )
    return list(found), int(total or 0)


async def lines(session: AsyncSession, export_id: uuid.UUID) -> list[FileLine]:
    """The export's lines in a fixed order (day, statement, row, id), so the same export always
    gives the same file."""
    found = await session.execute(
        select(
            CardLine.spent_on,
            CardLine.description,
            CardLine.amount_cents,
            CardLine.account_code,
            CardLine.card_holder,
            CardLine.note,
        )
        .where(CardLine.export_id == export_id)
        .order_by(CardLine.spent_on, CardLine.statement_id, CardLine.row, CardLine.id)
    )
    return [
        FileLine(
            spent_on=row.spent_on,
            description=row.description,
            amount_cents=row.amount_cents,
            account_code=row.account_code or "",
            card_holder=row.card_holder,
            note=row.note,
        )
        for row in found
    ]


async def undo(session: AsyncSession, export_id: uuid.UUID, now: datetime) -> int | None:
    """Takes the export's lines back to Coded and deletes the export. None: it isn't there (a
    second click). Else how many lines went back."""
    held = await session.scalar(
        select(CardExport.id).where(CardExport.id == export_id).with_for_update()
    )
    if held is None:
        return None
    found = await session.execute(
        update(CardLine)
        .where(CardLine.export_id == export_id)
        .values(status="coded", export_id=None, version=CardLine.version + 1, updated_at=now)
        .returning(CardLine.id)
    )
    back = len(found.all())
    await session.execute(delete(CardExport).where(CardExport.id == export_id))
    return back
