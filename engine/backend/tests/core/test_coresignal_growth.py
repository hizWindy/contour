"""Growth snapshots (PLAN-V30 choices 10, 13 and 15): one company's Core Signal numbers each month,
saved by every paid read and read later for free, and the summary a screen shows.

The summary is pure code (fast). The store needs the database (`integration`). Made-up companies
only.
"""

import json
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from core.coresignal.growth import (
    change_pct,
    growth_summary,
    jobs_trend,
    newest_by_domain,
    newest_by_hubspot_id,
    save_snapshot,
    snapshot_domain,
    snapshots_of,
    summary_words,
)
from core.coresignal.models import CompanyGrowth
from core.coresignal.record import GrowthRecord, MonthCount, read_record
from tests.core.coresignal_fake import (
    NORTHWIND,
    NORTHWIND_ANSWER,
    NORTHWIND_ID,
    PERSON_WORDS,
    SAMPLE_LOGISTICS,
    SAMPLE_LOGISTICS_ANSWER,
    answer_for,
)

db = pytest.mark.integration
# Wednesday 2 Dec 2026, 9:00 am in Melbourne (UTC+11).
READ = datetime(2026, 12, 1, 22, 0, tzinfo=UTC)


def headcount_of(count: int) -> dict[str, Any]:
    """Northwind's answer with only a headcount now, and no counts to work 12 months back from."""
    return answer_for(
        NORTHWIND,
        employees_count_change=None,
        employees_count_by_month=None,
        employees_count=count,
    )


def line(*counts: int, newest: tuple[int, int] = (2026, 11)) -> tuple[MonthCount, ...]:
    """Monthly counts given oldest first, ending in `newest`."""
    year, month = newest
    months: list[date] = []
    for _ in counts:
        months.append(date(year, month, 1))
        year, month = (year, month - 1) if month > 1 else (year - 1, 12)
    return tuple(
        MonthCount(month=month, count=count)
        for month, count in zip(reversed(months), counts, strict=True)
    )


# --- The summary (pure code) ----------------------------------------------------------------------


def test_the_summary_has_what_a_screen_shows() -> None:
    summary = growth_summary(read_record(NORTHWIND_ANSWER), READ)

    assert (summary.source, summary.read_on) == ("Core Signal", date(2026, 12, 2))
    assert (summary.headcount_now, summary.headcount_12m_ago, summary.change_12m_pct) == (
        310,
        250,
        24.0,
    )
    assert (summary.headcount_au, summary.au_scope) == (280, "australia")
    assert len(summary.headcount_line) == 13
    assert summary.headcount_line[0].month < summary.headcount_line[-1].month  # oldest first
    assert (summary.open_jobs, summary.open_jobs_trend) == (14, "up")  # 9 three months before
    assert [item.count for item in summary.open_jobs_line] == [7, 9, 10, 12, 14]
    assert summary.words == "310 staff, up 24% in 12 months (Core Signal, 2 Dec)"


def test_the_change_is_to_one_decimal_place() -> None:
    assert change_pct(310, 250) == 24.0
    assert change_pct(239, 240) == -0.4
    assert change_pct(10, 0) is None and change_pct(None, 10) is None


def test_the_words_say_up_down_or_no_change() -> None:
    day = date(2026, 12, 3)
    assert summary_words(240, 22.4, day) == "240 staff, up 22% in 12 months (Core Signal, 3 Dec)"
    assert summary_words(180, -10.0, day) == "180 staff, down 10% in 12 months (Core Signal, 3 Dec)"
    assert summary_words(240, 0.2, day) == "240 staff, no change in 12 months (Core Signal, 3 Dec)"
    assert summary_words(1200, None, day) == "1,200 staff (Core Signal, 3 Dec)"
    assert summary_words(None, None, day) == "No headcount (Core Signal, 3 Dec)"


def test_the_job_ads_trend_is_now_against_3_months_before() -> None:
    assert jobs_trend(line(5, 6, 7, 9)) == "up"
    assert jobs_trend(line(9, 6, 7, 5)) == "down"
    assert jobs_trend(line(5, 9, 1, 5)) == "flat"
    assert jobs_trend(line(5, 9, 1)) is None  # no month 3 before
    assert jobs_trend(()) is None
    across_a_year = line(4, 4, 4, 8, newest=(2027, 2))  # November to February
    assert across_a_year[0].month == date(2026, 11, 1) and jobs_trend(across_a_year) == "up"


def test_a_record_with_no_numbers_has_an_empty_summary() -> None:
    summary = growth_summary(GrowthRecord(), READ)
    assert summary.headcount_now is None and summary.change_12m_pct is None
    assert summary.headcount_line == [] and summary.open_jobs_trend is None
    assert summary.words == "No headcount (Core Signal, 2 Dec)"


def test_a_snapshot_is_kept_by_a_plain_domain() -> None:
    assert snapshot_domain(" WWW.Northwind.com.au ") == NORTHWIND
    for bad in ("", "https://northwind.com.au", "northwind", "north wind.com.au", "a" * 99 + ".au"):
        with pytest.raises(ValueError, match="plain website domain"):
            snapshot_domain(bad)


# --- The store (integration) ----------------------------------------------------------------------


async def rows(session: AsyncSession) -> list[CompanyGrowth]:
    found = await session.scalars(
        select(CompanyGrowth).order_by(CompanyGrowth.domain, CompanyGrowth.month)
    )
    return list(found)


@db
async def test_a_read_is_saved_as_its_months_snapshot_and_read_back(session: AsyncSession) -> None:
    record = read_record(NORTHWIND_ANSWER)
    await save_snapshot(session, domain=NORTHWIND, record=record, purpose="research", read_at=READ)
    await session.commit()

    (row,) = await rows(session)
    assert (row.domain, row.month, row.purpose, row.read_at) == (
        NORTHWIND,
        date(2026, 12, 1),  # 2 Dec in Melbourne
        "research",
        READ,
    )
    assert (row.coresignal_id, row.name, row.headcount, row.headcount_12m_ago) == (
        NORTHWIND_ID,
        "Northwind Logistics Pty Ltd",
        310,
        250,
    )
    assert (row.headcount_au, row.open_jobs, row.hubspot_company_id) == (280, 14, None)
    for word in PERSON_WORDS:
        assert word not in str(row.record), word
    found = await newest_by_domain(session, "www.northwind.com.au")
    assert found is not None and found.record == record and found.month == date(2026, 12, 1)
    assert await newest_by_domain(session, SAMPLE_LOGISTICS) is None
    assert await newest_by_domain(session, "not a domain") is None


@db
async def test_one_snapshot_a_month_the_newer_read_wins(session: AsyncSession) -> None:
    first = read_record(NORTHWIND_ANSWER)
    later = read_record(headcount_of(330))
    await save_snapshot(session, domain=NORTHWIND, record=first, purpose="research", read_at=READ)
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=later,
        purpose="tracking",
        read_at=READ + timedelta(days=5),
        hubspot_company_id="301",
    )
    # An older read of the same month, saved after, never replaces the newer one
    await save_snapshot(
        session, domain=NORTHWIND, record=first, purpose="trigger", read_at=READ + timedelta(days=1)
    )
    await session.commit()

    (row,) = await rows(session)
    assert (row.purpose, row.read_at, row.hubspot_company_id) == (
        "tracking",
        READ + timedelta(days=5),
        "301",
    )
    assert row.headcount == 330


@db
async def test_the_ids_once_known_are_kept_by_a_later_read_without_them(
    session: AsyncSession,
) -> None:
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=read_record(NORTHWIND_ANSWER),
        purpose="tracking",
        read_at=READ,
        hubspot_company_id="301",
    )
    without_id = read_record(answer_for(NORTHWIND, id=None))
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=without_id,
        purpose="research",
        read_at=READ + timedelta(hours=2),
    )
    await session.commit()
    (row,) = await rows(session)
    assert (row.coresignal_id, row.hubspot_company_id, row.purpose) == (
        NORTHWIND_ID,
        "301",
        "research",
    )


@db
async def test_each_month_keeps_its_own_snapshot_newest_first(session: AsyncSession) -> None:
    for months_ago, count in ((2, 290), (1, 300), (0, 310)):
        record = read_record(headcount_of(count))
        read_at = READ - timedelta(days=31 * months_ago)
        await save_snapshot(
            session,
            domain=NORTHWIND,
            record=record,
            purpose="tracking",
            read_at=read_at,
            hubspot_company_id="301",
        )
    await save_snapshot(
        session,
        domain=SAMPLE_LOGISTICS,
        record=read_record(SAMPLE_LOGISTICS_ANSWER),
        purpose="trigger",
        read_at=READ,
    )
    await session.commit()

    history = await snapshots_of(session, NORTHWIND)
    assert [item.record.headcount_now for item in history] == [310, 300, 290]
    assert [item.month for item in history] == [
        date(2026, 12, 1),
        date(2026, 11, 1),
        date(2026, 10, 1),
    ]
    assert [item.record.headcount_now for item in await snapshots_of(session, NORTHWIND, 2)] == [
        310,
        300,
    ]
    newest = await newest_by_hubspot_id(session, "301")
    assert newest is not None and newest.record.headcount_now == 310
    assert await newest_by_hubspot_id(session, "999") is None


@db
async def test_a_saved_record_that_no_longer_fits_is_skipped(session: AsyncSession) -> None:
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=read_record(NORTHWIND_ANSWER),
        purpose="research",
        read_at=READ,
    )
    await session.commit()
    bad: dict[str, Any] = {"headcount_by_month": "not a list"}
    await session.execute(
        text("UPDATE core.company_growth SET record = CAST(:bad AS jsonb)"),
        {"bad": json.dumps(bad)},
    )
    await session.commit()
    assert await newest_by_domain(session, NORTHWIND) is None
    assert await snapshots_of(session, NORTHWIND) == []
