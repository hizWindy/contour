"""Our copy of the tools, in the database (PLAN-V16 T2-4, T2-7).

- **Records:** saved once each (`record_key`), with the company's cleaned name as its key.
- **Lookups:** the 30-day memory, one row for each tool and company.
- **The ledger** (`DbLedger`) for the browser's reader: the page log, the 24-hour pause, the last
  problem and the last sign-in. Each call opens its own short session, so a reader waiting for its
  pace never holds a database connection.
"""

import uuid
from collections.abc import Collection, Iterable, Sequence
from datetime import date, datetime
from typing import Final, Literal

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.browser.reader import Pause, Read
from core.browser.stops import Outcome
from core.hubspot.matching import clean_name
from core.sources.models import PropertyLookup, PropertyRecordRow, SourceRead, SourceState
from core.sources.property_daily.parse import Parsed
from core.sources.types import NEWSLETTER, PropertyRecord, SourceId

# The records that can bring companies into a run, by how they came in (`via`), each with its own
# switch (PLAN-V34 choice 20): Property Daily's daily news items, and its lease list (read on
# Mondays). A lookup's records never do: they are about a company already found. Since PLAN-V34
# T3-3 a growth newsletter's records do too (`rss`, `newsletters_find_companies`): they aren't a
# tool's feed, so `FEEDS` stays the two tools' and `recent_news` reads them.
type FeedVia = Literal["feed", "lease_endings", "rss"]
NEWS_ITEMS: Final = "feed"
LEASE_LIST: Final = "lease_endings"
NEWSLETTERS: Final = "rss"
FEEDS: Final[tuple[FeedVia, ...]] = (NEWS_ITEMS, LEASE_LIST)
# A newsletter's record keeps its outlet and what the headline shows in `ref`, as "outlet:what",
# like "startup_daily:fast_growth" (a growth sign) or "property_news:move" (PLAN-V34 T3-3).
GROWTH_NEWS: Final = "news"  # a growth outlet's record: the kind with a growth sign
SIGN_IN_PROBLEMS = frozenset({"signin_page", "signin_failed", "signin_twice"})


# --- Records ---------------------------------------------------------------------------------


async def save_records(session: AsyncSession, parsed: Iterable[Parsed], *, via: str) -> int:
    """Saves new facts and leaves known ones as they are. Returns how many were new."""
    rows = [
        {
            "id": uuid.uuid4(),
            **item.record.model_dump(),
            "company_key": clean_name(item.record.company),
            "via": via,
            "ref": item.ref[:64],
            "record_key": item.key,
        }
        for item in parsed
    ]
    if not rows:
        return 0
    unique = list({(row["source"], row["record_key"]): row for row in rows}.values())
    statement = (
        insert(PropertyRecordRow)
        .values(unique)
        .on_conflict_do_nothing(index_elements=["source", "record_key"])
        .returning(PropertyRecordRow.id)
    )
    saved = (await session.execute(statement)).scalars().all()
    return len(saved)


def newsletter_ref(outlet: str, what: str) -> str:
    """A newsletter record's `ref`: its outlet and what the headline shows (a sign, or `move`)."""
    return f"{outlet}:{what}"


def ref_parts(ref: str | None) -> tuple[str | None, str | None]:
    """(outlet, what) of a newsletter record's `ref`. (None, None) for anything else."""
    outlet, colon, what = (ref or "").partition(":")
    return (outlet, what) if colon and outlet and what else (None, None)


def _record(row: PropertyRecordRow) -> PropertyRecord:
    return PropertyRecord(
        source=row.source,  # the table's check keeps it to the two tools and newsletters
        kind=row.kind,
        company=row.company,
        city=row.city,
        address=row.address,
        building=row.building,
        floor=row.floor,
        area_m2=row.area_m2,
        lease_start=row.lease_start,
        lease_end=row.lease_end,
        happened_on=row.happened_on,
        published_on=row.published_on,
        summary=row.summary,
        url=row.url,
        read_at=row.read_at,
    )


def _newest_key(record: PropertyRecord) -> date:
    return record.happened_on or record.published_on or record.lease_start or date.min


def _newest_first(records: list[PropertyRecord]) -> list[PropertyRecord]:
    return sorted(records, key=_newest_key, reverse=True)


async def records_for(
    session: AsyncSession, company_key: str, city: str | None
) -> list[PropertyRecord]:
    """A company's records, newest first: in its city, or with no city (a city of its own is
    another branch, maybe another company)."""
    query = select(PropertyRecordRow).where(PropertyRecordRow.company_key == company_key)
    if city:
        query = query.where((PropertyRecordRow.city == city) | (PropertyRecordRow.city.is_(None)))
    rows = (await session.scalars(query.limit(200))).all()
    return _newest_first([_record(row) for row in rows])


async def recent_records(
    session: AsyncSession,
    cities: Sequence[str] | None,
    since: datetime,
    vias: Sequence[FeedVia] = FEEDS,
) -> list[PropertyRecord]:
    """What the tools' feeds in `vias` brought since `since`, for these cities (None: every
    city). Both feeds when `vias` is left out; none when it is empty. A newsletter's records
    (`rss`) are `recent_news`'."""
    kinds = [via for via in FEEDS if via in vias]
    if not kinds:
        return []
    query = select(PropertyRecordRow).where(
        PropertyRecordRow.via.in_(kinds), PropertyRecordRow.read_at >= since
    )
    if cities:
        query = query.where(PropertyRecordRow.city.in_(list(cities)))
    rows = (
        await session.scalars(query.order_by(PropertyRecordRow.read_at.desc()).limit(2000))
    ).all()
    return _newest_first([_record(row) for row in rows])


async def recent_news(
    session: AsyncSession, since: datetime, outlets: Collection[str]
) -> list[tuple[PropertyRecord, str]]:
    """The growth newsletters' records read since `since`, newest first, each with the growth
    sign its headline shows (PLAN-V34 T3-3). Every city: the run checks each record's place, since
    Claude writes the city as the item does. A property outlet's records (`move`) are never here:
    they bring no company in (choice 24). Only the records of `outlets`, the ones switched on now
    (the outlet is the first part of `ref`): an outlet switched off feeds no run (T3-5)."""
    if not outlets:
        return []
    rows = (
        await session.scalars(
            select(PropertyRecordRow)
            .where(
                PropertyRecordRow.source == NEWSLETTER,
                PropertyRecordRow.via == NEWSLETTERS,
                PropertyRecordRow.kind == GROWTH_NEWS,
                PropertyRecordRow.read_at >= since,
                func.split_part(PropertyRecordRow.ref, ":", 1).in_(sorted(outlets)),
            )
            .order_by(PropertyRecordRow.read_at.desc())
            .limit(2000)
        )
    ).all()
    found = [
        (_record(row), sign)
        for row in rows
        if (parts := ref_parts(row.ref))[0] in outlets and (sign := parts[1])
    ]
    return sorted(found, key=lambda pair: _newest_key(pair[0]), reverse=True)


async def last_feed_day(session: AsyncSession, source: SourceId) -> date | None:
    return await session.scalar(
        select(func.max(PropertyRecordRow.published_on)).where(
            PropertyRecordRow.source == source, PropertyRecordRow.via == NEWS_ITEMS
        )
    )


async def count_records(session: AsyncSession, source: SourceId) -> int:
    return int(
        await session.scalar(
            select(func.count())
            .select_from(PropertyRecordRow)
            .where(PropertyRecordRow.source == source)
        )
        or 0
    )


# --- Lookups ---------------------------------------------------------------------------------


async def last_lookup(
    session: AsyncSession, source: SourceId, company_key: str
) -> PropertyLookup | None:
    return await session.get(PropertyLookup, (source, company_key))


async def save_lookup(
    session: AsyncSession,
    *,
    source: SourceId,
    company_key: str,
    company: str,
    city: str | None,
    status: str,
    records: int,
    at: datetime,
    run_id: uuid.UUID | None,
) -> None:
    values = {
        "source": source,
        "company_key": company_key,
        "company": company,
        "city": city,
        "status": status,
        "records": records,
        "looked_up_at": at,
        "run_id": run_id,
    }
    statement = insert(PropertyLookup).values(values)
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=["source", "company_key"],
            set_={
                key: statement.excluded[key]
                for key in values
                if key not in ("source", "company_key")
            },
        )
    )


# --- The state of each tool ------------------------------------------------------------------


async def get_state(session: AsyncSession, source: SourceId) -> SourceState | None:
    return await session.get(SourceState, source)


async def _upsert_state(session: AsyncSession, source: SourceId, **values: object) -> None:
    statement = insert(SourceState).values(source=source, **values)
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=["source"], set_={**values, "updated_at": func.now()}
        )
    )


async def resume(session: AsyncSession, source: SourceId) -> None:
    """Lifts a pause (an Admin's "Resume")."""
    await _upsert_state(session, source, paused_until=None, pause_reason=None)


async def pages_since(session: AsyncSession, source: SourceId, since: datetime) -> int:
    return int(
        await session.scalar(
            select(func.count())
            .select_from(SourceRead)
            .where(SourceRead.source == source, SourceRead.at >= since)
        )
        or 0
    )


async def last_good_read(session: AsyncSession, source: SourceId) -> datetime | None:
    return await session.scalar(
        select(func.max(SourceRead.at)).where(SourceRead.source == source, SourceRead.ok)
    )


class DbLedger:
    """The browser reader's ledger, in the database (`core.browser.reader.Ledger`)."""

    def __init__(self, factory: async_sessionmaker[AsyncSession]) -> None:
        self.factory = factory

    async def pause_state(self, source: SourceId) -> Pause | None:
        async with self.factory() as session:
            state = await get_state(session, source)
        if state is None or state.paused_until is None or state.pause_reason is None:
            return None
        return Pause(state.paused_until, state.pause_reason)  # type: ignore[arg-type]

    async def pages_since(self, source: SourceId, since: datetime) -> int:
        async with self.factory() as session:
            return await pages_since(session, source, since)

    async def pages_in_run(self, source: SourceId, run_id: uuid.UUID) -> int:
        async with self.factory() as session:
            return int(
                await session.scalar(
                    select(func.count())
                    .select_from(SourceRead)
                    .where(SourceRead.source == source, SourceRead.run_id == run_id)
                )
                or 0
            )

    async def record(self, read: Read) -> None:
        async with self.factory.begin() as session:
            session.add(
                SourceRead(
                    source=read.source,
                    kind=read.kind[:24],
                    at=read.at,
                    ok=read.ok,
                    outcome=read.outcome,
                    ms=read.ms,
                    run_id=read.run_id,
                )
            )

    async def pause(self, source: SourceId, reason: Outcome, until: datetime) -> None:
        async with self.factory.begin() as session:
            await _upsert_state(session, source, paused_until=until, pause_reason=reason)

    async def problem(self, source: SourceId, outcome: Outcome, at: datetime) -> None:
        async with self.factory.begin() as session:
            await _upsert_state(session, source, last_problem=outcome, last_problem_at=at)

    async def signed_in(self, source: SourceId, at: datetime) -> None:
        async with self.factory.begin() as session:
            state = await get_state(session, source)
            clear = state is not None and state.last_problem in SIGN_IN_PROBLEMS
            values: dict[str, object] = {"signed_in_at": at}
            if clear:
                values |= {"last_problem": None, "last_problem_at": None}
            await _upsert_state(session, source, **values)
