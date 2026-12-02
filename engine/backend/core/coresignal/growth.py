"""Growth snapshots: a company's Core Signal numbers, one row each month (PLAN-V30 choices 10, 13
and 15), in `core.company_growth`.

**Saving.** Every paid read keeps its numbers here (`save_snapshot`): the research's (PLAN-V29
T2-3), and later the trigger's (T2-2) and the monthly tracking's (T2-3). The key is the company's
website domain and the Melbourne month of the read, so a second read in the same month takes the
first one's place and the trend builds one month at a time. An older read never replaces a newer
one. A HubSpot company id or a Core Signal id, once known, is kept when a later read lacks it.

**Reading** costs nothing and never asks Core Signal: the newest snapshot by domain
(`newest_by_domain`), by HubSpot company (`newest_by_hubspot_id`), or by either, whichever is newer
(`newest_for`), for the company page and call prep (T1-1); the same for many companies in a few
queries (`newest_by_domains`, `newest_for_companies`), for My accounts' free pass and `rejudge`
(T1-3); a company's snapshots, newest first (`snapshots_of`), for the tracking's comparisons; and
by Core Signal's own id (`newest_by_coresignal_id`), for a change alert (T2-5).
A saved record that no longer fits the code's shape is skipped, never an error.

**The summary** (`growth_summary`, pure code) is what every Growth part shows (choice 10): the
headcount now and 12 months before with the change in per cent, the headcount in Australia, the
3-year line, the job ads open now and their trend, and the source and the day it was read. The
lead card's `GrowthFacts` is this summary with the card's own fields. `GrowthPart` is the company
page's and call prep's: the numbers; none, with why when there is a calm reason to say, like a
HubSpot company that waits for Levi's OK; or why the newest try to read them failed.

**The marks** (`GrowthMarks`) say when numbers count as growth: the Lead Finder's
`size.growth_numbers` (TBC with Levi), which other projects get through `AppSpec.growth_marks`.
`same_company` says whether a record found by a website is the company asked about.

Company numbers only: never a person's name or profile, an email address or a phone number.
"""

import re
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.models import OutModel
from core.coresignal.ledger import MONTH_ZONE, Purpose, month_of
from core.coresignal.models import CompanyGrowth
from core.coresignal.record import AustraliaScope, GrowthRecord, MonthCount
from core.hubspot.matching import core_tokens, names_are_close

SOURCE: Final = "core_signal"  # its id, as the lead card says it
SOURCE_NAME: Final = "Core Signal"
MAX_DOMAIN_CHARS: Final = 100
TREND_MONTHS: Final = 3  # job ads now against this many months before (TBC with Levi)
BATCH: Final = 500  # the most domains or ids one query asks for
_LABEL = r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
_DOMAIN = re.compile(rf"{_LABEL}(?:\.{_LABEL})+")

JobsTrend = Literal["up", "down", "flat"]
GrowthState = Literal["numbers", "none", "failed"]


class GrowthSnapshot(BaseModel):
    """One saved snapshot, as the code reads it."""

    domain: str
    month: date  # the Melbourne month's first day
    coresignal_id: int | None
    hubspot_company_id: str | None
    purpose: Purpose
    read_at: datetime
    record: GrowthRecord

    def newer_than(self, other: "GrowthSnapshot | None") -> bool:
        """Whether this is the newer of the two: by month, then by when it was read."""
        return other is None or (self.month, self.read_at) > (other.month, other.read_at)


def snapshot_domain(website: str) -> str:
    """The key for a website: lower case, no `www.`, a plain domain like northwind.com.au. A
    ValueError for anything else: the caller passes the bare domain it asked Core Signal by."""
    text = website.strip().lower().removeprefix("www.")
    if len(text) > MAX_DOMAIN_CHARS or not _DOMAIN.fullmatch(text):
        raise ValueError("a snapshot is kept by a plain website domain, like northwind.com.au")
    return text


def domain_key(domain: str | None) -> str | None:
    """`snapshot_domain`, or None for anything that isn't a plain domain."""
    if not domain:
        return None
    try:
        return snapshot_domain(domain)
    except ValueError:
        return None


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
    key = domain_key(domain)
    if key is None:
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


async def newest_by_coresignal_id(
    session: AsyncSession, coresignal_id: int
) -> GrowthSnapshot | None:
    """The newest snapshot of the company with Core Signal's id, as a change alert names it
    (PLAN-V30 T2-5). None when no snapshot has it."""
    row = await session.scalar(
        select(CompanyGrowth)
        .where(CompanyGrowth.coresignal_id == coresignal_id)
        .order_by(CompanyGrowth.month.desc(), CompanyGrowth.read_at.desc())
        .limit(1)
    )
    return None if row is None else _snapshot(row)


async def newest_for(
    session: AsyncSession, *, domain: str | None, hubspot_id: str | None
) -> GrowthSnapshot | None:
    """A company's newest snapshot, by its website's domain or its HubSpot id, whichever is
    newer. A HubSpot company's tracking read keeps its id, so it is found even after its website
    changes. None when it has none, or with neither key."""
    by_domain = await newest_by_domain(session, domain) if domain else None
    by_hubspot = await newest_by_hubspot_id(session, hubspot_id) if hubspot_id else None
    if by_hubspot is not None and by_hubspot.newer_than(by_domain):
        return by_hubspot
    return by_domain


async def snapshots_of(session: AsyncSession, domain: str, limit: int = 12) -> list[GrowthSnapshot]:
    """The company's snapshots, newest first, at most `limit`."""
    key = domain_key(domain)
    if key is None:
        return []
    rows = await session.scalars(
        select(CompanyGrowth)
        .where(CompanyGrowth.domain == key)
        .order_by(CompanyGrowth.month.desc())
        .limit(max(1, limit))
    )
    return [snapshot for row in rows if (snapshot := _snapshot(row)) is not None]


def _chunks[T](values: Collection[T]) -> list[list[T]]:
    ordered = sorted(set(values), key=str)
    return [ordered[start : start + BATCH] for start in range(0, len(ordered), BATCH)]


async def newest_by_domains(
    session: AsyncSession, domains: Iterable[str]
) -> dict[str, GrowthSnapshot]:
    """Each domain's newest snapshot, by its key (`snapshot_domain`), in one query a 500
    domains. A domain with none, or that isn't a plain domain, is left out."""
    keys = {key for domain in domains if (key := domain_key(domain)) is not None}
    found: dict[str, GrowthSnapshot] = {}
    for chunk in _chunks(keys):
        rows = await session.scalars(
            select(CompanyGrowth)
            .where(CompanyGrowth.domain.in_(chunk))
            .ext(distinct_on(CompanyGrowth.domain))
            .order_by(CompanyGrowth.domain, CompanyGrowth.month.desc())
        )
        for row in rows:
            if (snapshot := _snapshot(row)) is not None:
                found[row.domain] = snapshot
    return found


async def newest_by_hubspot_ids(
    session: AsyncSession, hubspot_ids: Iterable[str]
) -> dict[str, GrowthSnapshot]:
    """Each HubSpot company's newest snapshot, by its id, in one query a 500 ids."""
    found: dict[str, GrowthSnapshot] = {}
    for chunk in _chunks({hubspot_id for hubspot_id in hubspot_ids if hubspot_id}):
        rows = await session.scalars(
            select(CompanyGrowth)
            .where(CompanyGrowth.hubspot_company_id.in_(chunk))
            .ext(distinct_on(CompanyGrowth.hubspot_company_id))
            .order_by(
                CompanyGrowth.hubspot_company_id,
                CompanyGrowth.month.desc(),
                CompanyGrowth.read_at.desc(),
            )
        )
        for row in rows:
            if row.hubspot_company_id is not None and (snapshot := _snapshot(row)) is not None:
                found[row.hubspot_company_id] = snapshot
    return found


async def newest_for_companies(
    session: AsyncSession, companies: Sequence[tuple[str, str | None]]
) -> dict[str, GrowthSnapshot]:
    """Each HubSpot company's newest snapshot, by its id or its website's domain, whichever is
    newer, keyed by its HubSpot id. `companies` is (HubSpot id, domain) pairs. Free: a few
    queries for any number of companies."""
    by_hubspot = await newest_by_hubspot_ids(session, [hubspot_id for hubspot_id, _ in companies])
    by_domain = await newest_by_domains(session, [domain for _, domain in companies if domain])
    found: dict[str, GrowthSnapshot] = {}
    for hubspot_id, domain in companies:
        key = domain_key(domain)
        best = by_domain.get(key) if key is not None else None
        other = by_hubspot.get(hubspot_id)
        if other is not None and other.newer_than(best):
            best = other
        if best is not None:
            found[hubspot_id] = best
    return found


async def table_ready(session: AsyncSession) -> bool:
    """Whether the snapshots' table is there: a database not yet moved to migration 0036 has
    none, and a read-only command (`rejudge`) still works on it."""
    found = await session.scalar(text("SELECT to_regclass('core.company_growth') IS NOT NULL"))
    return bool(found)


# --- The summary a screen shows (pure code) ----------------------------------------------------


class GrowthSummary(BaseModel):
    """A company's growth numbers, as every Growth part shows them (PLAN-V30 choice 10): the
    lead card's (with its own fields, `GrowthFacts`), the company page's and call prep's."""

    # The API always sends every field, so the website's types have them all.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    source: Literal["core_signal"] = Field(description="Where the numbers come from: Core Signal")
    source_name: Literal["Core Signal"] = Field(
        SOURCE_NAME, description="The source's name on screen, as in 'Core Signal, 3 Dec'"
    )
    read_at: datetime = Field(
        description="When Core Signal was read. Saved numbers keep it, so they can be weeks old"
    )
    read_on: date | None = Field(
        None,
        description="The Melbourne day Core Signal was read, for 'Core Signal, 3 Dec'. Empty only "
        "on a lead card made before PLAN-V30",
    )
    headcount_now: int | None = Field(
        description="The people a professional network lists at the company now: a count of "
        "profiles, not its real staff"
    )
    headcount_12m_ago: int | None = Field(description="The same count 12 months before")
    headcount_change_12m: float | None = Field(
        description="How much that count changed in 12 months, in per cent to one decimal, like "
        "24.0 for about a quarter more. Empty when either count isn't known"
    )
    headcount_au: int | None = Field(
        None, description="The same count in Australia, when Core Signal has it"
    )
    au_scope: AustraliaScope | None = Field(
        None,
        description="australia, or australia_new_zealand when Core Signal only has the region "
        "(Australia and New Zealand together). Empty without an Australian count",
    )
    headcount_line: list[MonthCount] = Field(
        default_factory=list,
        description="The count each month, oldest first: up to 36 months. Empty when not known",
    )
    open_jobs: int | None = Field(description="The job ads the company has open now")
    open_jobs_trend: JobsTrend | None = Field(
        None,
        description="up, down or flat: the job ads now against 3 months before (TBC). Empty when "
        "not known",
    )
    open_jobs_line: list[MonthCount] = Field(
        default_factory=list, description="The job ads open each month, oldest first"
    )
    words: str | None = Field(
        None,
        description="The numbers in one line. Empty only on a lead card made before PLAN-V30",
        examples=["240 staff, up 22% in 12 months (Core Signal, 3 Dec)"],
    )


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


def read_on_of(read_at: datetime) -> date:
    """The Melbourne day of a read, as its month is a Melbourne month: the day every screen shows
    ("Core Signal, 3 Dec") and the date of each sign the Lead Finder makes from the read."""
    return read_at.astimezone(MONTH_ZONE).date()


def day_words(day: date) -> str:
    """ "3 Dec"."""
    return f"{day.day} {day:%b}"


def summary_words(
    headcount: int | None, change: float | None, read_on: date, *, source: str = SOURCE_NAME
) -> str:
    """ "240 staff, up 22% in 12 months (Core Signal, 3 Dec)". The per cent is rounded to a whole
    number in words; the number itself keeps one decimal."""
    where = f"({source}, {day_words(read_on)})"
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
    read_on = read_on_of(read_at)
    change = change_pct(record.headcount_now, record.headcount_year_ago)
    return GrowthSummary(
        source=SOURCE,
        source_name=SOURCE_NAME,
        read_at=read_at,
        read_on=read_on,
        headcount_now=record.headcount_now,
        headcount_12m_ago=record.headcount_year_ago,
        headcount_change_12m=change,
        headcount_au=record.headcount_au,
        au_scope=record.au_scope,
        headcount_line=list(record.headcount_by_month),
        open_jobs=record.open_jobs,
        open_jobs_trend=jobs_trend(record.open_jobs_by_month),
        open_jobs_line=list(record.open_jobs_by_month),
        words=summary_words(record.headcount_now, change, read_on),
    )


# --- The company page's and call prep's Growth part (PLAN-V30 T1-1) ------------------------------


class GrowthPart(OutModel):
    """A company's Growth part on the company page and in call prep (PLAN-V30 choice 10): its
    newest saved Core Signal numbers, read free. Never a reason to ask Core Signal."""

    state: GrowthState = Field(
        description="numbers: Core Signal's numbers are saved, in `numbers`. none: none are "
        "saved, and nothing failed: Core Signal wasn't asked, or doesn't know the company. A "
        "HubSpot company that waits for Levi's OK before it goes to Core Signal is none too, and "
        "`problem` says so. failed: the newest try to read them gave none, and `problem` says "
        "why, like a timeout, a run's Core Signal credits used up, or another company's record"
    )
    numbers: GrowthSummary | None = Field(description="With numbers: the newest saved ones")
    problem: str | None = Field(
        description="Why there are no numbers, in plain words. Always with failed. With none, "
        "only when there is a reason to say, like a HubSpot company that waits for Levi's OK: "
        "calm words, not an error. Empty otherwise",
        examples=[
            "Core Signal took too long. It didn't answer in time.",
            "The company is in HubSpot, so its numbers were not read. HubSpot companies go to "
            "Core Signal only after Levi's OK.",
        ],
    )


def no_growth(problem: str | None = None) -> GrowthPart:
    """No numbers saved, and no failed read to say. `problem` is a calm reason why Core Signal
    wasn't asked, when there is one to say: a HubSpot company that waits for Levi's OK."""
    return GrowthPart(state="none", numbers=None, problem=problem)


def numbers_part(snapshot: GrowthSnapshot) -> GrowthPart:
    return GrowthPart(
        state="numbers",
        numbers=growth_summary(snapshot.record, snapshot.read_at),
        problem=None,
    )


def failed_part(problem: str) -> GrowthPart:
    return GrowthPart(state="failed", numbers=None, problem=problem)


def another_company(domain: str, found: str) -> str:
    """Why a snapshot isn't shown: Core Signal's record for the website is another company's."""
    return (
        f"Core Signal's record for {domain} is {found}, another company, so its numbers aren't "
        "shown."
    )


def same_company(asked: str, found: str | None) -> bool:
    """Whether Core Signal's record, found by the company's website, is the company asked about.
    The website already matched, so the names only have to agree: close by the matcher's own test,
    or one name's key words start the other's, like "Northwind" and "Northwind Logistics Pty Ltd".
    "Southwind Holdings" isn't Northwind. A record with no name is taken on its website."""
    if not found:
        return True
    if names_are_close(asked, found):
        return True
    words, other = core_tokens(asked), core_tokens(found)
    if not words or not other:
        return False
    short, long = sorted((words, other), key=len)
    return long[: len(short)] == short


# --- When numbers count as growth (the Lead Finder's marks, TBC with Levi) ----------------------


@dataclass(frozen=True)
class GrowthMarks:
    """When growth numbers count as growth (the Lead Finder's `size.growth_numbers`, TBC with
    Levi): the headcount grew `headcount_change_pct` per cent or more in 12 months, or the company
    has `open_jobs` job ads or more open."""

    headcount_change_pct: int
    open_jobs: int


def grew(now: int | None, before: int | None, marks: GrowthMarks) -> bool:
    """The headcount grew by the mark or more. Counted in whole numbers, so 19.99% is never
    rounded up to 20%."""
    if now is None or before is None or before <= 0:
        return False
    return (now - before) * 100 >= marks.headcount_change_pct * before


def hiring(open_jobs: int | None, marks: GrowthMarks) -> bool:
    return open_jobs is not None and open_jobs >= marks.open_jobs


def meets_marks(
    now: int | None, before: int | None, open_jobs: int | None, marks: GrowthMarks
) -> bool:
    return grew(now, before, marks) or hiring(open_jobs, marks)


def per_cent_words(value: float) -> str:
    """24.0 gives '24', 19.5 gives '19.5'."""
    return f"{value:.1f}".removesuffix(".0")


def growth_words(
    now: int | None, before: int | None, open_jobs: int | None, marks: GrowthMarks
) -> str:
    """The growth numbers in a sentence, with only the numbers that met their mark, like "Its
    headcount grew 24% in 12 months (250 to 310), and it has 14 job ads open." For a line that
    names Core Signal as its source beside it, like My accounts' reason, so the words don't say
    it again."""
    parts: list[str] = []
    change = change_pct(now, before)
    if now is not None and before is not None and change is not None and grew(now, before, marks):
        parts.append(
            f"its headcount grew {per_cent_words(change)}% in 12 months ({before:,} to {now:,})"
        )
    if open_jobs is not None and hiring(open_jobs, marks):
        parts.append(f"it has {open_jobs:,} job {'ad' if open_jobs == 1 else 'ads'} open")
    said = ", and ".join(parts) or "its growth numbers met the rules' marks"
    return f"{said[:1].upper()}{said[1:]}."
