"""The newsletter items in the database (`core.newsletter_items`, PLAN-V34 T3-2).

Each item is kept once, by its link: reading the same file again saves nothing new. The reader
opens a short session for each outlet's save, after its file is read, so no connection is held
while a website answers.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.sources.models import NewsletterItem


@dataclass(frozen=True)
class NewsItem:
    """One item as the reader found it: plain text, cut to the table's limits, contacts hidden."""

    outlet: str
    title: str
    link: str
    published_at: datetime | None
    summary: str


async def save_items(session: AsyncSession, items: Sequence[NewsItem], *, read_at: datetime) -> int:
    """Saves the items not seen before, and leaves known links as they are. Returns how many were
    new. The caller commits."""
    unique = {item.link: item for item in items}  # the first of two items with one link
    if not unique:
        return 0
    rows = [
        {
            "id": uuid.uuid4(),
            "outlet": item.outlet,
            "title": item.title,
            "link": item.link,
            "published_at": item.published_at,
            "summary": item.summary,
            "read_at": read_at,
        }
        for item in unique.values()
    ]
    statement = (
        insert(NewsletterItem)
        .values(rows)
        .on_conflict_do_nothing(index_elements=["link"])
        .returning(NewsletterItem.id)
    )
    return len((await session.execute(statement)).scalars().all())


async def count_items(session: AsyncSession, outlet: str | None = None) -> int:
    """How many items we keep, for one outlet or all of them."""
    query = select(func.count()).select_from(NewsletterItem)
    if outlet is not None:
        query = query.where(NewsletterItem.outlet == outlet)
    return int(await session.scalar(query) or 0)
