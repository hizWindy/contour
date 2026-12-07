"""The database code for `finance.categories` (PLAN-V35 choice 13): what a claim can be for.

The migration puts the first eight in (`FIRST`, the same list as migration 0047, which keeps its
own frozen copy). An admin renames one or switches it off in Admin's Data tab.
"""

from collections.abc import Sequence
from typing import Final

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance.tables import Category

# Choice 13's eight, in the order the list shows them (TBC in the side-by-side week).
FIRST: Final[tuple[tuple[str, str], ...]] = (
    ("travel", "Travel and parking"),
    ("meals", "Meals and entertainment"),
    ("gifts", "Client gifts"),
    ("office", "Office supplies"),
    ("materials", "Materials and samples"),
    ("phone", "Phone and internet"),
    ("training", "Training"),
    ("other", "Other"),
)


async def listed(session: AsyncSession, *, only_active: bool = False) -> Sequence[Category]:
    """The categories in the order the list shows them. There are a handful, so no paging."""
    query = select(Category).order_by(Category.position, Category.name)
    if only_active:
        query = query.where(Category.active.is_(True))
    return (await session.scalars(query)).all()


async def find(session: AsyncSession, key: str) -> Category | None:
    return await session.get(Category, key)


async def put_first(session: AsyncSession) -> None:
    """Puts the first eight in where they are missing, as the migration does. For a database that
    was emptied, like a test's. The caller commits."""
    await session.execute(
        insert(Category)
        .values(
            [
                {"key": key, "name": name, "position": place}
                for place, (key, name) in enumerate(FIRST, start=1)
            ]
        )
        .on_conflict_do_nothing()
    )
