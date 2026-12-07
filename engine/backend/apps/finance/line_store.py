"""`finance.card_lines` and `finance.card_receipts` (PLAN-V35 T3-2 and T3-3). Database code only.

**Every change is one guarded statement**: it names the version the person read and the step the
line must still be at, and puts the version up by one. So two people coding the same line can't
undo each other silently: the second statement changes nothing, and its caller is told why
(`states`). A suggestion is written only onto a line that is still To code with none, so it never
overwrites a person's work.

Nothing here says who may do what: `card_lines.py` checks that first. The caller commits.
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from sqlalchemy import ColumnElement, and_, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from apps.finance.files import Upload
from apps.finance.statement_store import HAS_RECEIPT, MISSING_RECEIPT, Stats
from apps.finance.tables import CardAccount, CardLine, CardReceipt, CardStatement

# The line's suggested account can still be picked.
SUGGESTED_IS_ACTIVE: ColumnElement[bool] = CardLine.suggested_code.in_(
    select(CardAccount.code).where(CardAccount.active.is_(True))
)
CONFIRMABLE: ColumnElement[bool] = and_(
    CardLine.status == "to_code", CardLine.suggestion == "sure", SUGGESTED_IS_ACTIVE
)


@dataclass(frozen=True)
class Row:
    """A line with its receipt's details (never the file) and its statement's month."""

    line: CardLine
    receipt: CardReceipt | None
    month: date


@dataclass(frozen=True)
class Filters:
    """The list's filters. They add up: all must hold."""

    month: date | None = None
    statement_id: uuid.UUID | None = None
    statuses: tuple[str, ...] = ()
    account: str | None = None
    card_holder: str | None = None
    suggestion: str | None = None  # sure, question or none
    receipt: str | None = None  # missing or attached
    q: str = ""
    sort: str = "oldest"


@dataclass(frozen=True)
class State:
    """What a guarded statement would have needed, to say why it changed nothing."""

    version: int
    status: str
    suggestion: str | None
    suggested_active: bool


@dataclass(frozen=True)
class Totals:
    total: int
    amount_cents: int
    confirmable: int


@dataclass(frozen=True)
class File:
    content: bytes
    content_type: str
    spent_on: date


def scope(filters: Filters) -> list[ColumnElement[bool]]:
    """The month or the statement asked: what the counts are for, whatever the other filters."""
    found: list[ColumnElement[bool]] = []
    if filters.month is not None:
        found.append(CardStatement.month == filters.month)
    if filters.statement_id is not None:
        found.append(CardLine.statement_id == filters.statement_id)
    return found


def conditions(filters: Filters) -> list[ColumnElement[bool]]:
    found = scope(filters)
    if filters.statuses:
        found.append(CardLine.status.in_(filters.statuses))
    if filters.account is not None:
        found.append(CardLine.account_code == filters.account)
    if filters.card_holder is not None:
        found.append(CardLine.card_holder == filters.card_holder)
    if filters.suggestion == "none":
        found.append(CardLine.suggestion.is_(None))
    elif filters.suggestion is not None:
        found.append(CardLine.suggestion == filters.suggestion)
    if filters.receipt == "missing":
        found.append(MISSING_RECEIPT)
    elif filters.receipt == "attached":
        found.append(HAS_RECEIPT)
    word = filters.q.strip()
    if word:
        like = f"%{word.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')}%"
        found.append(CardLine.description.ilike(like))
    return found


def _rows() -> Any:
    return (
        select(CardLine, CardReceipt, CardStatement.month)
        .join(CardStatement, CardStatement.id == CardLine.statement_id)
        .outerjoin(CardReceipt, CardReceipt.line_id == CardLine.id)
    )


def _order(sort: str) -> tuple[Any, ...]:
    if sort == "newest":
        return (CardLine.spent_on.desc(), CardLine.row.desc(), CardLine.id)
    if sort == "biggest":
        return (func.abs(CardLine.amount_cents).desc(), CardLine.spent_on, CardLine.id)
    return (CardLine.spent_on, CardLine.row, CardLine.id)


async def page(session: AsyncSession, filters: Filters, *, limit: int, offset: int) -> list[Row]:
    found = await session.execute(
        _rows()
        .where(*conditions(filters))
        .order_by(*_order(filters.sort))
        .limit(limit)
        .offset(offset)
        .execution_options(populate_existing=True)
    )
    return [Row(line, receipt, month) for line, receipt, month in found]


async def totals(session: AsyncSession, filters: Filters) -> Totals:
    """Everything that matches, not only a page: how many, their amounts, and how many could be
    confirmed."""
    found = await session.execute(
        select(
            func.count(),
            func.coalesce(func.sum(CardLine.amount_cents), 0),
            func.count().filter(CONFIRMABLE),
        )
        .select_from(CardLine)
        .join(CardStatement, CardStatement.id == CardLine.statement_id)
        .where(*conditions(filters))
    )
    count, amount, confirmable = found.one()
    return Totals(int(count), int(amount), int(confirmable))


async def scope_stats(session: AsyncSession, filters: Filters) -> Stats:
    """The lines at each step for the month or statement asked."""
    how_many = func.count()
    found = await session.execute(
        select(
            how_many,
            how_many.filter(CardLine.status == "to_code"),
            how_many.filter(CardLine.status == "coded"),
            how_many.filter(CardLine.status == "exported"),
        )
        .select_from(CardLine)
        .join(CardStatement, CardStatement.id == CardLine.statement_id)
        .where(*scope(filters))
    )
    lines, to_code, coded, exported = found.one()
    return Stats(lines=lines, to_code=to_code, coded=coded, exported=exported)


async def card_holders(session: AsyncSession, filters: Filters, *, limit: int) -> list[str]:
    found = await session.scalars(
        select(CardLine.card_holder)
        .join(CardStatement, CardStatement.id == CardLine.statement_id)
        .where(CardLine.card_holder.is_not(None), *scope(filters))
        .distinct()
        .order_by(CardLine.card_holder)
        .limit(limit)
    )
    return [holder for holder in found if holder]


async def find(session: AsyncSession, line_id: uuid.UUID) -> Row | None:
    found = await session.execute(
        _rows().where(CardLine.id == line_id).execution_options(populate_existing=True)
    )
    row = found.first()
    return Row(*row) if row else None


async def by_ids(session: AsyncSession, ids: Collection[uuid.UUID]) -> dict[uuid.UUID, Row]:
    if not ids:
        return {}
    found = await session.execute(
        _rows().where(CardLine.id.in_(set(ids))).execution_options(populate_existing=True)
    )
    return {line.id: Row(line, receipt, month) for line, receipt, month in found}


async def states(session: AsyncSession, ids: Collection[uuid.UUID]) -> dict[uuid.UUID, State]:
    if not ids:
        return {}
    found = await session.execute(
        select(
            CardLine.id,
            CardLine.version,
            CardLine.status,
            CardLine.suggestion,
            SUGGESTED_IS_ACTIVE.label("active"),
        ).where(CardLine.id.in_(set(ids)))
    )
    return {
        row.id: State(row.version, row.status, row.suggestion, bool(row.active)) for row in found
    }


async def known_keys(session: AsyncSession, keys: Sequence[str]) -> set[str]:
    """Which of these line keys are loaded already."""
    found: set[str] = set()
    for start in range(0, len(keys), 1000):
        part = keys[start : start + 1000]
        found.update(
            await session.scalars(select(CardLine.line_key).where(CardLine.line_key.in_(part)))
        )
    return found


async def add_all(session: AsyncSession, rows: Sequence[Mapping[str, Any]]) -> int:
    """Adds the lines whose key isn't there yet, and says how many went in. A line another load
    brought at the same moment is left out, not doubled."""
    added = 0
    for start in range(0, len(rows), 500):
        found = await session.execute(
            insert(CardLine)
            .values(list(rows[start : start + 500]))
            .on_conflict_do_nothing(index_elements=[CardLine.line_key])
            .returning(CardLine.id)
        )
        added += len(found.all())
    return added


# --- A person's changes: each one guarded statement -----------------------------------------------


async def _guarded(
    session: AsyncSession,
    line_id: uuid.UUID,
    version: int,
    *where: ColumnElement[bool],
    values: Mapping[str, Any],
    now: datetime,
) -> bool:
    found = await session.execute(
        update(CardLine)
        .where(CardLine.id == line_id, CardLine.version == version, *where)
        .values(**values, version=CardLine.version + 1, updated_at=now)
        .returning(CardLine.id)
    )
    return found.scalar() is not None


async def change(
    session: AsyncSession,
    line_id: uuid.UUID,
    version: int,
    values: Mapping[str, Any],
    now: datetime,
) -> bool:
    """A person's change to a line that isn't exported: its account (or none), its note."""
    return await _guarded(
        session, line_id, version, CardLine.status != "exported", values=values, now=now
    )


async def confirm(
    session: AsyncSession, line_id: uuid.UUID, version: int, *, by: uuid.UUID | None, now: datetime
) -> bool:
    """Takes the line's own sure suggestion as its account, while it is still To code and the
    account can still be picked."""
    return await _guarded(
        session,
        line_id,
        version,
        CONFIRMABLE,
        values={
            "status": "coded",
            "account_code": CardLine.suggested_code,
            "coded_by": by,
            "coded_at": now,
        },
        now=now,
    )


async def uncode(session: AsyncSession, line_id: uuid.UUID, version: int, now: datetime) -> bool:
    """Takes a Coded line back to To code. Its suggestion stays."""
    return await _guarded(
        session,
        line_id,
        version,
        CardLine.status == "coded",
        values={"status": "to_code", "account_code": None, "coded_by": None, "coded_at": None},
        now=now,
    )


# --- Suggestions ---------------------------------------------------------------------------------


async def suggest_by_rule(session: AsyncSession, statement_id: uuid.UUID, now: datetime) -> int:
    """Code's own rule, in one statement: a line of this statement that is To code with no
    suggestion gets, as a sure suggestion, the account its merchant was last coded to, if that
    account can still be picked. How many lines got one."""
    earlier = aliased(CardLine)
    last_code = (
        select(earlier.account_code)
        .join(CardAccount, CardAccount.code == earlier.account_code)
        .where(
            earlier.merchant_key == CardLine.merchant_key,
            earlier.account_code.is_not(None),
            earlier.id != CardLine.id,
            CardAccount.active.is_(True),
        )
        .order_by(earlier.coded_at.desc(), earlier.id)
        .limit(1)
        .correlate(CardLine)
        .scalar_subquery()
    )
    found = await session.execute(
        update(CardLine)
        .where(
            CardLine.statement_id == statement_id,
            CardLine.status == "to_code",
            CardLine.suggestion.is_(None),
            last_code.is_not(None),
        )
        .values(
            suggestion="sure",
            suggested_by="rule",
            suggested_code=last_code,
            version=CardLine.version + 1,
            updated_at=now,
        )
        .returning(CardLine.id)
    )
    return len(found.all())


async def drop_stale_suggestions(
    session: AsyncSession, statement_id: uuid.UUID, now: datetime
) -> int:
    """Takes away a suggestion that points at an account which was switched off since, from the
    lines still To code, so they can be suggested again."""
    off = select(CardAccount.code).where(CardAccount.active.is_(False))
    found = await session.execute(
        update(CardLine)
        .where(
            CardLine.statement_id == statement_id,
            CardLine.status == "to_code",
            CardLine.suggestion.is_not(None),
            CardLine.suggested_code.in_(off)
            | CardLine.answer_a_code.in_(off)
            | CardLine.answer_b_code.in_(off),
        )
        .values(
            suggestion=None,
            suggested_by=None,
            suggested_code=None,
            question=None,
            answer_a_code=None,
            answer_b_code=None,
            version=CardLine.version + 1,
            updated_at=now,
        )
        .returning(CardLine.id)
    )
    return len(found.all())


async def without_suggestion(
    session: AsyncSession,
    statement_id: uuid.UUID,
    *,
    limit: int,
    after_row: int = 0,
    changed_after: datetime | None = None,
) -> list[CardLine]:
    """The statement's lines that are To code with no suggestion, in the file's order, after
    this row. `changed_after`: only the lines changed since that moment."""
    changed = [] if changed_after is None else [CardLine.updated_at > changed_after]
    found = await session.scalars(
        select(CardLine)
        .where(
            CardLine.statement_id == statement_id,
            CardLine.status == "to_code",
            CardLine.suggestion.is_(None),
            CardLine.row > after_row,
            *changed,
        )
        .order_by(CardLine.row, CardLine.id)
        .limit(limit)
        .execution_options(populate_existing=True)
    )
    return list(found)


async def set_suggestion(
    session: AsyncSession, line_id: uuid.UUID, values: Mapping[str, Any], now: datetime
) -> bool:
    """Writes Claude's suggestion onto a line that is still To code with none. A line someone
    coded meanwhile is left alone."""
    found = await session.execute(
        update(CardLine)
        .where(CardLine.id == line_id, CardLine.status == "to_code", CardLine.suggestion.is_(None))
        .values(**values, suggested_by="ai", version=CardLine.version + 1, updated_at=now)
        .returning(CardLine.id)
    )
    return found.scalar() is not None


# --- Receipts ------------------------------------------------------------------------------------


async def put_receipt(
    session: AsyncSession,
    line_id: uuid.UUID,
    upload: Upload,
    *,
    by: uuid.UUID | None,
    now: datetime,
) -> None:
    """Keeps this file as the line's receipt, in place of the one it had."""
    values = {
        "content": upload.content,
        "content_type": upload.content_type,
        "size_bytes": upload.size,
        "sha256": upload.sha256,
        "added_by": by,
        "created_at": now,
    }
    await session.execute(
        insert(CardReceipt)
        .values(id=uuid.uuid4(), line_id=line_id, **values)
        .on_conflict_do_update(index_elements=[CardReceipt.line_id], set_=values)
    )


async def remove_receipt(session: AsyncSession, line_id: uuid.UUID) -> bool:
    found = await session.execute(
        delete(CardReceipt).where(CardReceipt.line_id == line_id).returning(CardReceipt.id)
    )
    return found.scalar() is not None


async def receipt_file(session: AsyncSession, line_id: uuid.UUID) -> File | None:
    found = await session.execute(
        select(CardReceipt.content, CardReceipt.content_type, CardLine.spent_on)
        .join(CardLine, CardLine.id == CardReceipt.line_id)
        .where(CardReceipt.line_id == line_id)
    )
    row = found.first()
    return File(row.content, row.content_type, row.spent_on) if row else None
