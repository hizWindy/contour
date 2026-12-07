"""`finance.accounts`: Contour's account list (PLAN-V35 T3-2, choice 22). Database code only.

An account is never deleted: card lines point at it by its code. A load that no longer has it
switches it off (`switch_off`). The caller commits.
"""

from collections.abc import Collection, Mapping, Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance.tables import CardAccount


async def everything(session: AsyncSession) -> dict[str, CardAccount]:
    """Every account by its code, switched off or not. A few hundred rows at most."""
    found = await session.scalars(select(CardAccount))
    return {account.code: account for account in found}


async def pickable(session: AsyncSession) -> list[CardAccount]:
    """The accounts that can be picked, by code."""
    found = await session.scalars(
        select(CardAccount).where(CardAccount.active.is_(True)).order_by(CardAccount.code)
    )
    return list(found)


async def by_codes(session: AsyncSession, codes: Collection[str]) -> dict[str, CardAccount]:
    if not codes:
        return {}
    found = await session.scalars(select(CardAccount).where(CardAccount.code.in_(set(codes))))
    return {account.code: account for account in found}


async def count_active(session: AsyncSession) -> int:
    total = await session.scalar(
        select(func.count()).select_from(CardAccount).where(CardAccount.active.is_(True))
    )
    return int(total or 0)


async def page(
    session: AsyncSession, *, q: str, active: bool | None, limit: int, offset: int
) -> tuple[Sequence[CardAccount], int]:
    """A page of accounts by code, and how many match. `q` looks in the code and the name."""
    where: list[ColumnElement[bool]] = []
    if active is not None:
        where.append(CardAccount.active.is_(active))
    word = q.strip()
    if word:
        like = f"%{word.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')}%"
        where.append(or_(CardAccount.code.ilike(like), CardAccount.name.ilike(like)))
    total = await session.scalar(select(func.count()).select_from(CardAccount).where(*where))
    found = await session.scalars(
        select(CardAccount).where(*where).order_by(CardAccount.code).limit(limit).offset(offset)
    )
    return found.all(), int(total or 0)


async def put(session: AsyncSession, rows: Sequence[Mapping[str, Any]], now: datetime) -> None:
    """Adds each account, or updates the one with its code: the name, the kind and on or off."""
    if not rows:
        return
    statement = insert(CardAccount).values([{**row, "updated_at": now} for row in rows])
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=[CardAccount.code],
            set_={
                "name": statement.excluded.name,
                "kind": statement.excluded.kind,
                "active": statement.excluded.active,
                "updated_at": statement.excluded.updated_at,
            },
        )
    )


async def switch_off(session: AsyncSession, codes: Collection[str], now: datetime) -> None:
    if codes:
        await session.execute(
            update(CardAccount)
            .where(CardAccount.code.in_(set(codes)), CardAccount.active.is_(True))
            .values(active=False, updated_at=now)
        )


async def changed_since(session: AsyncSession, since: datetime) -> bool:
    """The account list was loaded again after this moment."""
    found = await session.scalar(
        select(CardAccount.code).where(CardAccount.updated_at > since).limit(1)
    )
    return found is not None
