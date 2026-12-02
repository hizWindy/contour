"""Growth snapshots: a company's Core Signal numbers, one row each month (PLAN-V30 choices 10, 13
and 15), in `core.company_growth`.

**Saving.** Every paid read keeps its numbers here (`save_snapshot`): the research's (PLAN-V29
T2-3), and later the trigger's (T2-2) and the monthly tracking's (T2-3). The key is the company's
website domain and the Melbourne month of the read, so a second read in the same month takes the
first one's place and the trend builds one month at a time. An older read never replaces a newer
one. A HubSpot company id or a Core Signal id, once known, is kept when a later read lacks it.

**Reading** costs nothing: the newest snapshot by domain (`newest_by_domain`) or by HubSpot
company (`newest_by_hubspot_id`), for the company page, call prep, My accounts and `rejudge`; and a
company's snapshots, newest first (`snapshots_of`), for the tracking's comparisons. A saved record
that no longer fits the code's shape is skipped, never an error.

**The summary** (`growth_summary`, pure code) is what a screen shows: the headcount now and 12
months before with the change in per cent, the headcount in Australia, the 3-year line, the job
ads open now and their trend, and the source and the day it was read.

Company numbers only: never a person's name or profile, an email address or a phone number.
"""

import re
from collections.abc import Sequence
from datetime import date, datetime
from decimal import Decimal
from typing import Final, Literal

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.models import OutModel
from core.coresignal.ledger import MONTH_ZONE, Purpose, month_of
from core.coresignal.models import CompanyGrowth
from core.coresignal.record import AustraliaScope, GrowthRecord, MonthCount

SOURCE_NAME: Final = "Core Signal"
MAX_DOMAIN_CHARS: Final = 100
TREND_MONTHS: Final = 3  # job ads now against this many months before (TBC with Levi)
_LABEL = r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
_DOMAIN = re.compile(rf"{_LABEL}(?:\.{_LABEL})+")

JobsTrend = Literal["up", "down", "flat"]


class GrowthSnapshot(BaseModel):
    """One saved snapshot, as the code reads it."""

    domain: str
    month: date  # the Melbourne month's first day
    coresignal_id: int | None
    hubspot_company_id: str | None
    purpose: Purpose
    read_at: datetime
    record: GrowthRecord


def snapshot_domain(website: str) -> str:
    """The key for a website: lower case, no `www.`, a plain domain like northwind.com.au. A
    ValueError for anything else: the caller passes the bare domain it asked Core Signal by."""
    text = website.strip().lower().removeprefix("www.")
    if len(text) > MAX_DOMAIN_CHARS or not _DOMAIN.fullmatch(text):
        raise ValueError("a snapshot is kept by a plain website domain, like northwind.com.au")
    return text


# --- Saving and reading ----------------------------------------------------------------------


async def save_snapshot(
    session: AsyncSession,
    *,
    domain: str,
    record: GrowthRecord,
    purpose: Purpose,
    read_at: datetime,
    hubspot_company_id: str | None = None,
) -> None:
    """Keeps this read as its company's snapshot for the month of `read_at`, in place of an
    older read in the same month. The caller commits."""
    values = {
        "domain": snapshot_domain(domain),
        "month": month_of(read_at).first,
        "coresignal_id": record.coresignal_id,
        "hubspot_company_id": hubspot_company_id,
        "name": record.name[:200] if record.name else None,
        "headcount": record.headcount_now,
        "headcount_12m_ago": record.headcount_year_ago,
        "headcount_au": record.headcount_au,
        "open_jobs": record.open_jobs,
        "record": record.model_dump(mode="json"),
        "purpose": purpose,
        "read_at": read_at,
    }
    statement = insert(CompanyGrowth).values(**values)
    new = statement.excluded
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=[CompanyGrowth.domain, CompanyGrowth.month],
            set_={
                "coresignal_id": func.coalesce(new.coresignal_id, CompanyGrowth.coresignal_id),
                "hubspot_company_id": func.coalesce(
                    new.hubspot_company_id, CompanyGrowth.hubspot_company_id
                ),
                "name": new.name,
                "headcount": new.headcount,
                "headcount_12m_ago": new.headcount_12m_ago,
                "headcount_au": new.headcount_au,
                "open_jobs": new.open_jobs,
                "record": new.record,
                "purpose": new.purpose,
                "read_at": new.read_at,
            },
            where=CompanyGrowth.read_at <= new.read_at,  # an older read never replaces a newer
        )
    )


def _snapshot(row: CompanyGrowth) -> GrowthSnapshot | None:
    try:
        return GrowthSnapshot(
            domain=row.domain,
            month=row.month,
            coresignal_id=row.coresignal_id,
            hubspot_company_id=row.hubspot_company_id,
            purpose=row.purpose,  # the table's check keeps it to the purposes
            read_at=row.read_at,
            record=GrowthRecord.model_validate(row.record),
        )
    except ValidationError:
        return None


async def newest_by_domain(session: AsyncSession, domain: str) -> GrowthSnapshot | None:
    """The company's newest snapshot, by its website's domain. None when it has none."""
    try:
        key = snapshot_domain(domain)
    except ValueError:
        return None
    row = await session.scalar(
        select(CompanyGrowth)
        .where(CompanyGrowth.domain == key)
        .order_by(CompanyGrowth.month.desc())
        .limit(1)
    )
    return None if row is None else _snapshot(row)


async def newest_by_hubspot_id(
    session: AsyncSession, hubspot_company_id: str
) -> GrowthSnapshot | None:
    """A HubSpot company's newest snapshot. None when it has none."""
    row = await session.scalar(
        select(CompanyGrowth)
        .where(CompanyGrowth.hubspot_company_id == hubspot_company_id)
        .order_by(CompanyGrowth.month.desc(), CompanyGrowth.read_at.desc())
        .limit(1)
    )
    return None if row is None else _snapshot(row)


async def snapshots_of(session: AsyncSession, domain: str, limit: int = 12) -> list[GrowthSnapshot]:
    """The company's snapshots, newest first, at most `limit`."""
    try:
        key = snapshot_domain(domain)
    except ValueError:
        return []
    rows = await session.scalars(
        select(CompanyGrowth)
        .where(CompanyGrowth.domain == key)
        .order_by(CompanyGrowth.month.desc())
        .limit(max(1, limit))
    )
    return [snapshot for row in rows if (snapshot := _snapshot(row)) is not None]


# --- The summary a screen shows (pure code) ----------------------------------------------------


class GrowthSummary(OutModel):
    """A company's growth numbers, for the lead card, the company page and call prep."""

    source: Literal["Core Signal"] = Field(description="Where the numbers come from")
    read_at: datetime
    read_on: date = Field(description="The Melbourne day Core Signal was read")
    headcount_now: int | None = Field(
        description="The people a professional network lists at the company: not its real staff"
    )
    headcount_12m_ago: int | None
    change_12m_pct: float | None = Field(
        description="The change in 12 months, in per cent to one decimal, like 24.0. Empty when "
        "either count isn't known"
    )
    headcount_au: int | None = Field(description="The same count in Australia, when known")
    au_scope: AustraliaScope | None = Field(
        description="australia, or australia_new_zealand when only the region was known"
    )
    headcount_line: list[MonthCount] = Field(
        description="Each month's count, oldest first: 3 years"
    )
    open_jobs: int | None = Field(description="The job ads open now")
    open_jobs_trend: JobsTrend | None = Field(
        description="The job ads now against 3 months before (TBC). Empty when not known"
    )
    open_jobs_line: list[MonthCount]
    words: str = Field(examples=["240 staff, up 22% in 12 months (Core Signal, 3 Dec)"])


def change_pct(now: int | None, before: int | None) -> float | None:
    """The change in per cent, to one decimal place: 250 to 310 gives 24.0. None when a count
    isn't known, or the count before was 0."""
    if now is None or before is None or before <= 0:
        return None
    change = Decimal(now - before) * 100 / Decimal(before)
    return float(round(change, 1))


def jobs_trend(line: Sequence[MonthCount]) -> JobsTrend | None:
    """Up, down or flat: the newest month's job ads against the month `TREND_MONTHS` before it.
    None when the line doesn't have both months."""
    if not line:
        return None
    by_month = {item.month: item.count for item in line}
    newest = max(by_month)
    total = newest.year * 12 + newest.month - 1 - TREND_MONTHS
    before = by_month.get(date(total // 12, total % 12 + 1, 1))
    if before is None:
        return None
    now = by_month[newest]
    return "up" if now > before else "down" if now < before else "flat"


def _day_words(day: date) -> str:
    return f"{day.day} {day:%b}"


def summary_words(
    headcount: int | None, change: float | None, read_on: date, *, source: str = SOURCE_NAME
) -> str:
    """ "240 staff, up 22% in 12 months (Core Signal, 3 Dec)". The per cent is rounded to a whole
    number in words; the number itself keeps one decimal."""
    where = f"({source}, {_day_words(read_on)})"
    if headcount is None:
        return f"No headcount {where}"
    said = f"{headcount:,} staff"
    if change is not None:
        whole = round(change)
        if whole > 0:
            said += f", up {whole}% in 12 months"
        elif whole < 0:
            said += f", down {-whole}% in 12 months"
        else:
            said += ", no change in 12 months"
    return f"{said} {where}"


def growth_summary(record: GrowthRecord, read_at: datetime) -> GrowthSummary:
    """What a screen shows from one read or snapshot."""
    read_on = read_at.astimezone(MONTH_ZONE).date()
    change = change_pct(record.headcount_now, record.headcount_year_ago)
    return GrowthSummary(
        source=SOURCE_NAME,
        read_at=read_at,
        read_on=read_on,
        headcount_now=record.headcount_now,
        headcount_12m_ago=record.headcount_year_ago,
        change_12m_pct=change,
        headcount_au=record.headcount_au,
        au_scope=record.au_scope,
        headcount_line=list(record.headcount_by_month),
        open_jobs=record.open_jobs,
        open_jobs_trend=jobs_trend(record.open_jobs_by_month),
        open_jobs_line=list(record.open_jobs_by_month),
        words=summary_words(record.headcount_now, change, read_on),
    )
