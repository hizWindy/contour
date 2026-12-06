"""The newsletter items in the database (`core.newsletter_items`, PLAN-V34 T3-2).

Each item is kept once, by its link: reading the same file again saves nothing new. The reader
opens a short session for each outlet's save, after its file is read, so no connection is held
while a website answers.

**When each outlet was last read** (Admin's list, T3-4) is one row of `core.settings` that isn't
a setting, `newsletter_reads`, like the Lead Finder's `lead_finder_round`: `{"<outlet id>": "<UTC
moment>"}`. No migration: the settings never read a key that isn't an editable setting. A read
that fails leaves the outlet's moment as it was, so it says when the outlet was last read
without a problem. Only this module reads and writes the row.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Final

from sqlalchemy import distinct, func, select
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.prefs.models import Setting
from core.sources.models import NewsletterItem, PropertyRecordRow
from core.sources.types import NEWSLETTER

READS_KEY: Final = "newsletter_reads"  # the row of `core.settings` with each outlet's last read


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


async def mark_outlet_read(session: AsyncSession, outlet: str, at: datetime) -> None:
    """The outlet was read without a problem at `at` (the module text). The other outlets' moments
    stay: the new one is merged in. The caller commits."""
    statement = insert(Setting).values(key=READS_KEY, value={outlet: at.isoformat()})
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=[Setting.key],
            set_={
                "value": Setting.value.op("||", return_type=JSONB)(statement.excluded.value),
                "updated_at": func.now(),
            },
        )
    )


async def last_reads(session: AsyncSession) -> dict[str, datetime]:
    """When each outlet was last read without a problem. A value that isn't a moment is left out."""
    value = await session.scalar(select(Setting.value).where(Setting.key == READS_KEY))
    if not isinstance(value, dict):
        return {}
    found: dict[str, datetime] = {}
    for outlet, moment in value.items():
        try:
            at = datetime.fromisoformat(moment) if isinstance(moment, str) else None
        except ValueError:
            at = None
        if at is not None and at.tzinfo is not None:
            found[str(outlet)] = at
    return found


async def items_since(session: AsyncSession, since: datetime) -> dict[str, int]:
    """How many items each outlet gave us since `since` (first read then)."""
    rows = await session.execute(
        select(NewsletterItem.outlet, func.count())
        .where(NewsletterItem.read_at >= since)
        .group_by(NewsletterItem.outlet)
    )
    return {outlet: int(count) for outlet, count in rows.all()}


async def companies_since(session: AsyncSession, since: datetime) -> dict[str, int]:
    """How many companies each outlet's items named since `since`: the newsletters' records
    (`find.py`), each company once an outlet, by the outlet in the record's `ref`."""
    outlet = func.split_part(PropertyRecordRow.ref, ":", 1)
    rows = await session.execute(
        select(outlet, func.count(distinct(PropertyRecordRow.company_key)))
        .where(
            PropertyRecordRow.source == NEWSLETTER,
            PropertyRecordRow.read_at >= since,
            PropertyRecordRow.ref.is_not(None),
        )
        .group_by(outlet)
    )
    return {str(name): int(count) for name, count in rows.all() if name}
