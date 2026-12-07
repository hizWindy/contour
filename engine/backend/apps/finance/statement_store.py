"""`finance.statements` and `finance.column_maps` (PLAN-V35 T3-2). Database code only.

A statement is one loaded file. Its numbers (lines at each step, spends with no receipt, the
total) are counted from its lines each time, never kept, so they can't drift. The caller
commits.
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import ColumnElement, and_, delete, exists, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from apps.finance.tables import (
    CardAccount,
    CardColumnMap,
    CardExport,
    CardLine,
    CardReceipt,
    CardStatement,
)

# Its own name for the receipts table, so the test still works in a query that joins receipts.
_RECEIPT = aliased(CardReceipt)
HAS_RECEIPT: ColumnElement[bool] = exists(
    select(_RECEIPT.id).where(_RECEIPT.line_id == CardLine.id).correlate(CardLine)
)
# A spend with no receipt. A refund needs none.
MISSING_RECEIPT: ColumnElement[bool] = and_(CardLine.amount_cents > 0, ~HAS_RECEIPT)


@dataclass(frozen=True)
class Stats:
    """A statement's or a month's lines, counted."""

    lines: int = 0
    to_code: int = 0
    coded: int = 0
    exported: int = 0
    missing_receipts: int = 0
    total_cents: int = 0
    statements: int = 0

    @property
    def done(self) -> bool:
        """Every line is exported. A statement with no line is not done: it is nothing."""
        return self.lines > 0 and self.exported == self.lines


def _counted() -> tuple[Any, ...]:
    def how_many(status: str) -> Any:
        return func.count().filter(CardLine.status == status)

    return (
        func.count(CardLine.id),
        how_many("to_code"),
        how_many("coded"),
        how_many("exported"),
        func.count().filter(MISSING_RECEIPT),
        func.coalesce(func.sum(CardLine.amount_cents), 0),
    )


def _stats(counted: Sequence[Any], *, statements: int) -> Stats:
    lines, to_code, coded, exported, missing, total = counted
    return Stats(
        lines=int(lines),
        to_code=int(to_code),
        coded=int(coded),
        exported=int(exported),
        missing_receipts=int(missing),
        total_cents=int(total),
        statements=statements,
    )


async def column_map(session: AsyncSession, header_hash: str) -> CardColumnMap | None:
    return await session.get(CardColumnMap, header_hash)


async def save_column_map(
    session: AsyncSession,
    header_hash: str,
    columns: Mapping[str, str],
    spend_sign: str,
    *,
    by: uuid.UUID | None,
    now: datetime,
) -> None:
    """Remembers which column is which for this header, in place of what was remembered."""
    values = {"columns": dict(columns), "spend_sign": spend_sign, "saved_by": by, "saved_at": now}
    await session.execute(
        insert(CardColumnMap)
        .values(header_hash=header_hash, **values)
        .on_conflict_do_update(index_elements=[CardColumnMap.header_hash], set_=values)
    )


async def get(session: AsyncSession, statement_id: uuid.UUID) -> CardStatement | None:
    return await session.get(CardStatement, statement_id, populate_existing=True)


async def page(
    session: AsyncSession, *, month: date | None, limit: int, offset: int
) -> tuple[list[CardStatement], int]:
    """A page of statements, the newest month first, then the newest load."""
    where = [] if month is None else [CardStatement.month == month]
    total = await session.scalar(select(func.count()).select_from(CardStatement).where(*where))
    found = await session.scalars(
        select(CardStatement)
        .where(*where)
        .order_by(CardStatement.month.desc(), CardStatement.loaded_at.desc(), CardStatement.id)
        .limit(limit)
        .offset(offset)
    )
    return list(found), int(total or 0)


async def stats(session: AsyncSession, ids: Collection[uuid.UUID]) -> dict[uuid.UUID, Stats]:
    """Each of these statements' lines, counted in one query."""
    if not ids:
        return {}
    found = await session.execute(
        select(CardLine.statement_id, *_counted())
        .where(CardLine.statement_id.in_(set(ids)))
        .group_by(CardLine.statement_id)
    )
    return {row[0]: _stats(row[1:], statements=1) for row in found}


async def month_stats(
    session: AsyncSession, *, months: Collection[date] | None = None, limit: int = 24
) -> dict[date, Stats]:
    """The newest months that have a statement, each with its lines counted."""
    query = (
        select(CardStatement.month, *_counted(), func.count(func.distinct(CardStatement.id)))
        .outerjoin(CardLine, CardLine.statement_id == CardStatement.id)
        .group_by(CardStatement.month)
        .order_by(CardStatement.month.desc())
        .limit(limit)
    )
    if months is not None:
        query = query.where(CardStatement.month.in_(set(months)))
    found = await session.execute(query)
    return {row[0]: _stats(row[1:7], statements=int(row[7])) for row in found}


async def open_months(session: AsyncSession, *, limit: int) -> dict[date, Stats]:
    """The oldest months that still have a line not exported, each counted."""
    not_done = (
        select(CardStatement.month)
        .join(CardLine, CardLine.statement_id == CardStatement.id)
        .where(CardLine.status != "exported")
        .group_by(CardStatement.month)
        .order_by(CardStatement.month)
        .limit(limit)
    )
    months = list(await session.scalars(not_done))
    if not months:
        return {}
    found = await month_stats(session, months=months, limit=limit)
    return dict(sorted(found.items()))


async def spend_by_account(
    session: AsyncSession, months: Collection[date]
) -> list[tuple[date, str, str, int, int]]:
    """For each of these statement months and each account: its code and name, what its lines
    add up to in cents (spends less refunds), and how many lines. Lines with an account only."""
    if not months:
        return []
    found = await session.execute(
        select(
            CardStatement.month,
            CardAccount.code,
            CardAccount.name,
            func.coalesce(func.sum(CardLine.amount_cents), 0),
            func.count(CardLine.id),
        )
        .join(CardLine, CardLine.statement_id == CardStatement.id)
        .join(CardAccount, CardAccount.code == CardLine.account_code)
        .where(CardStatement.month.in_(set(months)))
        .group_by(CardStatement.month, CardAccount.code, CardAccount.name)
        .order_by(CardStatement.month, CardAccount.code)
    )
    return [(row[0], row[1], row[2], int(row[3]), int(row[4])) for row in found]


async def loaded_months(session: AsyncSession, months: Collection[date]) -> set[date]:
    """Which of these months have a statement."""
    found = await session.scalars(
        select(CardStatement.month).where(CardStatement.month.in_(set(months))).distinct()
    )
    return set(found)


async def any_statement(session: AsyncSession) -> bool:
    """A card statement was loaded at some time: the team codes its card here."""
    found = await session.scalar(select(CardStatement.id).limit(1))
    return found is not None


async def add(
    session: AsyncSession, *, month: date, label: str, by: uuid.UUID | None, now: datetime
) -> CardStatement:
    statement = CardStatement(month=month, label=label, loaded_by=by, loaded_at=now)
    session.add(statement)
    await session.flush()
    return statement


async def remove(session: AsyncSession, statement_id: uuid.UUID) -> bool:
    """Deletes the statement with its lines and their receipts, only while none of its lines is
    exported. False: nothing was deleted.

    The statement is held first (`FOR UPDATE`), as an export holds its month's statements
    first (`export_store.take_coded`). So a delete that starts while an export is being saved
    waits for it, and then looks at the lines again: it finds them exported and deletes
    nothing. Without the hold it had already decided, and deleted lines an export pointed at."""
    held = await session.scalar(
        select(CardStatement.id).where(CardStatement.id == statement_id).with_for_update()
    )
    if held is None:
        return False
    exported = exists(
        select(CardLine.id).where(
            CardLine.statement_id == statement_id, CardLine.status == "exported"
        )
    )
    found = await session.execute(
        delete(CardStatement)
        .where(CardStatement.id == statement_id, ~exported)
        .returning(CardStatement.id)
    )
    return found.scalar() is not None


async def start_suggesting(
    session: AsyncSession,
    statement_id: uuid.UUID,
    *,
    by: uuid.UUID | None,
    now: datetime,
    stuck: bool = False,
    stuck_since: datetime | None = None,
) -> bool:
    """Marks the statement's suggestions as running, only if they aren't running already: one
    guarded statement, so two clicks at once start one. `stuck`: a run a restart left behind may
    be taken over, by whoever still sees the start time they read (`stuck_since`), so two
    people taking it over start one too. False: someone else started them."""
    not_running = CardStatement.suggest_status.is_distinct_from("running")
    if stuck:
        same_start = CardStatement.suggest_started_at.is_not_distinct_from(stuck_since)
        guard: ColumnElement[bool] = or_(not_running, same_start)
    else:
        guard = not_running
    found = await session.execute(
        update(CardStatement)
        .where(CardStatement.id == statement_id, guard)
        .values(
            suggest_status="running",
            suggest_by=by,
            suggest_started_at=now,
            suggest_finished_at=None,
            suggest_note=None,
        )
        .returning(CardStatement.id)
    )
    return found.scalar() is not None


async def end_suggesting(
    session: AsyncSession,
    statement_id: uuid.UUID,
    *,
    status: str,
    note: str | None,
    now: datetime,
    only_running: bool = True,
) -> None:
    """Ends a run of suggestions with where it got to and one plain line."""
    where = [CardStatement.id == statement_id]
    if only_running:
        where.append(CardStatement.suggest_status == "running")
    await session.execute(
        update(CardStatement)
        .where(*where)
        .values(suggest_status=status, suggest_note=note, suggest_finished_at=now)
    )


async def add_cost(session: AsyncSession, statement_id: uuid.UUID, cost_usd: Decimal) -> None:
    """Adds one request's cost to what the statement's suggestions have cost. A statement that
    was deleted meanwhile changes nothing: the request log still gets its row."""
    await session.execute(
        update(CardStatement)
        .where(CardStatement.id == statement_id)
        .values(suggest_cost_usd=func.coalesce(CardStatement.suggest_cost_usd, 0) + cost_usd)
    )


async def set_last_export(session: AsyncSession, month: date) -> None:
    """Sets each of the month's statements' last export from the exports its lines point at:
    the newest one, or none."""
    statements = await session.scalars(select(CardStatement).where(CardStatement.month == month))
    for statement in statements:
        newest = await session.execute(
            select(CardExport.made_at, CardExport.format)
            .join(CardLine, CardLine.export_id == CardExport.id)
            .where(CardLine.statement_id == statement.id)
            .order_by(CardExport.made_at.desc())
            .limit(1)
        )
        row = newest.first()
        statement.exported_at = row.made_at if row else None
        statement.export_format = row.format if row else None
    await session.flush()
