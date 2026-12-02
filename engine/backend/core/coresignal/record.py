"""What a Core Signal read keeps: company numbers only (PLAN-V29 T2-3, PLAN-V30 T2-1).

A company read (Enrich by website, or Collect by Core Signal's id) asks for the core record and
the Growth Signals bundle, and names in `fields` only what is read here. A field outside the
bundles asked for makes Core Signal answer 400, so every field asked for is listed below, in one
place. The names come from Core Signal's docs, read on 30 Nov and 2 Dec 2026. **TBC:** none has
been checked against a real answer yet. T1-4 (a script at the laptop) does, on the trial key.

What is kept, and nothing else:
- the company: Core Signal's id, its name, its website, its head office's city and country;
- its headcount now and 12 months before, and by month for 3 years;
- its headcount in Australia now and by month, when the record has it: from the counts by
  country (Australia alone), else from the region `employees_count_australia_new_zealand`
  (Australia and New Zealand together). `au_scope` says which;
- its job ads open now and by month;
- its key executives' arrivals and departures: **the job title and the day only.** The record
  names the person (and may link a profile): neither is ever kept;
- its offices: city, state, country, and whether it is the head office. No street;
- its funding rounds: the kind of round, the day, the amount and the currency.
A headcount is the people a professional network lists at the company, not its real staff.

Every field is optional and read leniently: a value of an odd type or out of range is dropped,
not an error, because the docs don't promise each type. Where the docs don't show a part's own
keys (the offices, the executives, the rounds, the counts by country), each is read from the
likely names listed here (TBC with T1-4).

A job ad keeps its title, city, country, day posted, department, seniority and its company's
website. Never its text, which can name a recruiter or hold contact details.
"""

from collections.abc import Callable, Iterable
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from core.coresignal.errors import CoreSignalError

# --- What is asked for --------------------------------------------------------------------------

# The PLAN-V29 read: the core record's name, website and country, and the bundle's headcount and
# job counts.
FIELDS: Final = (
    "company_name",
    "website",
    "website_domain",
    "hq_country",
    "employees_count",
    "employees_count_change",
    "employees_count_by_month",
    "active_job_postings_count_change",
)
# PLAN-V30 T2-1: more company numbers (TBC: T1-4 checks each name). If Core Signal refuses the
# whole list (a 400 or 422, which is never charged), the client asks once more with FIELDS alone,
# so a wrong name here can't stop the PLAN-V29 numbers.
MORE_FIELDS: Final = (
    "id",
    "hq_city",
    "employees_count_by_country",
    "employees_count_by_country_by_month",
    "employees_count_breakdown_by_region",
    "employees_count_breakdown_by_region_by_month",
    "active_job_postings_count_by_month",
    "key_executive_arrivals",
    "key_executive_departures",
    "company_locations_full",
    "funding_rounds",
)
# A job ad's fields (the docs' names, TBC). Never `description`.
JOB_FIELDS: Final = (
    "id",
    "title",
    "city",
    "country",
    "date_posted",
    "department",
    "seniority",
    "company_domain",
)

MAX_COUNT: Final = 10_000_000  # a headcount or a job count above this is a mistake, not a number
MAX_IN: Final = 240  # the most items read from one list; a longer list is cut
MONTHS_KEPT: Final = 36  # the monthly lines keep 3 years
MAX_KEPT: Final = 30  # the most offices, executive moves or funding rounds kept
MAX_TEXT_CHARS: Final = 200
TITLE_CHARS: Final = 120
MAX_AMOUNT: Final = Decimal(10) ** 13  # a funding round above US$10 trillion is a mistake
MAX_ID: Final = 2**62  # Core Signal's ids are whole numbers; one this big is a mistake

# The likely names of a part's own keys (TBC with T1-4).
COUNT_KEYS: Final = ("employees_count", "employee_count", "count")
JOB_COUNT_KEYS: Final = ("active_job_postings_count", "count")
COUNTRY_KEYS: Final = ("country", "country_name", "location_country", "country_iso2")
AUSTRALIA: Final = frozenset({"australia", "au", "aus"})
ANZ_KEY: Final = "employees_count_australia_new_zealand"
TITLE_KEYS: Final = ("member_position_title", "position_title", "job_title", "title", "position")
ARRIVAL_KEYS: Final = ("arrival_date", "date", "start_date", "date_from")
DEPARTURE_KEYS: Final = ("departure_date", "date", "end_date", "date_to")
CITY_KEYS: Final = ("city", "location_city", "locality")
STATE_KEYS: Final = ("state", "location_state", "province")
HQ_KEYS: Final = ("is_hq", "is_headquarters", "headquarters", "hq", "is_primary")
ROUND_KEYS: Final = ("name", "round_name", "funding_round_name", "round_type", "type")
ANNOUNCED_KEYS: Final = ("announced_date", "announced_on", "date")
AMOUNT_KEYS: Final = ("amount_raised", "amount", "money_raised")
CURRENCY_KEYS: Final = ("amount_raised_currency", "currency", "money_raised_currency")

AustraliaScope = Literal["australia", "australia_new_zealand"]


# --- What is kept --------------------------------------------------------------------------------


class Kept(BaseModel):
    """A part of a kept record: frozen, and read back from its JSON as it was saved."""

    model_config = ConfigDict(frozen=True, extra="ignore")


class MonthCount(Kept):
    month: date = Field(description="The month's first day")
    count: int = Field(ge=0)


class LeaderMove(Kept):
    """A key executive's arrival or departure: the job title and the day, never the person."""

    title: str = Field(examples=["Chief Operating Officer"])
    on: date | None = Field(description="The day, or the month's first day when only that is known")


class Office(Kept):
    city: str | None
    state: str | None
    country: str | None
    hq: bool = Field(description="True for the head office")


class FundingRound(Kept):
    kind: str | None = Field(examples=["Series B"])
    announced_on: date | None
    amount: Decimal | None = Field(description="An exact amount, in `currency`")
    currency: str | None = Field(examples=["USD"])


class GrowthRecord(Kept):
    """A company's numbers as Core Signal's record has them. A number is None, and a list empty,
    when the record doesn't hold it. Monthly lines run oldest first and keep 3 years."""

    name: str | None = None
    website: str | None = None  # the record's own: its website_domain, else its website
    country: str | None = None  # where its head office is
    headcount_now: int | None = None
    headcount_year_ago: int | None = None  # 12 months before `headcount_now`
    open_jobs: int | None = None
    coresignal_id: int | None = None
    hq_city: str | None = None
    headcount_by_month: tuple[MonthCount, ...] = ()
    headcount_au: int | None = None
    headcount_au_by_month: tuple[MonthCount, ...] = ()
    au_scope: AustraliaScope | None = None  # Australia alone, or with New Zealand
    open_jobs_by_month: tuple[MonthCount, ...] = ()
    leaders_joined: tuple[LeaderMove, ...] = ()  # newest first
    leaders_left: tuple[LeaderMove, ...] = ()
    offices: tuple[Office, ...] = ()
    funding: tuple[FundingRound, ...] = ()  # newest first


class JobAd(Kept):
    """One job ad: where and what, never its text."""

    job_id: int | None
    title: str | None
    city: str | None
    country: str | None
    posted_on: date | None
    department: str | None
    seniority: str | None
    company_domain: str | None


# --- Reading values leniently ---------------------------------------------------------------------


def _text(value: Any, limit: int = MAX_TEXT_CHARS) -> str | None:
    if not isinstance(value, str):
        return None
    return " ".join(value.split())[:limit] or None


def _whole(value: Any, *, signed: bool = False) -> int | None:
    """A whole number, from an int or from a float with nothing after the point. None for
    anything else, and for a number out of range."""
    if isinstance(value, bool):
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if not isinstance(value, int):
        return None
    low = -MAX_COUNT if signed else 0
    return value if low <= value <= MAX_COUNT else None


def _id(value: Any) -> int | None:
    """Core Signal's id for a record: a whole number above 0, or the same written in digits."""
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    return value if 0 < value < MAX_ID else None


def _day(value: Any) -> date | None:
    """A day written `2026-10-14`, or a month written `2026-10` (its first day)."""
    if not isinstance(value, str):
        return None
    text = value.strip()[:10]
    if len(text) == len("2026-10"):
        text = f"{text}-01"
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def _month(value: Any) -> date | None:
    """The month of a record date, written `2026-10-01` or `2026-10` (the docs show both)."""
    day = _day(value)
    return None if day is None else day.replace(day=1)


def _flag(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, int | float):
        return value == 1
    return isinstance(value, str) and value.strip().casefold() in {"1", "true", "yes"}


def _amount(value: Any) -> Decimal | None:
    """An exact amount from a number or digits. Never a float's rounding: the float's own
    shortest text is read."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        value = str(value)
    if not isinstance(value, str):
        return None
    try:
        amount = Decimal(value.strip().replace(",", ""))
    except InvalidOperation:
        return None
    return amount if amount.is_finite() and Decimal(0) <= amount < MAX_AMOUNT else None


def _first[T](
    item: dict[str, Any], keys: Iterable[str], read: Callable[[Any], T | None]
) -> T | None:
    """The first of these keys whose value reads."""
    for key in keys:
        found = read(item.get(key))
        if found is not None:
            return found
    return None


def _items(value: Any) -> list[dict[str, Any]]:
    """The objects in a list, at most MAX_IN of them. Anything else is an empty list."""
    if not isinstance(value, list):
        return []
    return [item for item in value if isinstance(item, dict)][:MAX_IN]


# --- The answer, as Core Signal sends it -----------------------------------------------------


class _Reply(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)


class _Change(_Reply):
    """One of the record's `..._change` parts: the count now, and its change over a year."""

    current: int | None = None
    change_yearly: int | None = None

    @field_validator("current", mode="before")
    @classmethod
    def _count(cls, value: Any) -> int | None:
        return _whole(value)

    @field_validator("change_yearly", mode="before")
    @classmethod
    def _change(cls, value: Any) -> int | None:
        return _whole(value, signed=True)


class _Record(_Reply):
    id: int | None = None
    company_id: int | None = None
    company_name: str | None = None
    website: str | None = None
    website_domain: str | None = None
    hq_country: str | None = None
    hq_city: str | None = None
    employees_count: int | None = None
    employees_count_change: _Change | None = None
    employees_count_by_month: list[dict[str, Any]] = Field(default_factory=list)
    active_job_postings_count_change: _Change | None = None
    active_job_postings_count_by_month: list[dict[str, Any]] = Field(default_factory=list)
    employees_count_by_country: list[dict[str, Any]] = Field(default_factory=list)
    employees_count_by_country_by_month: list[dict[str, Any]] = Field(default_factory=list)
    employees_count_breakdown_by_region: dict[str, Any] | None = None
    employees_count_breakdown_by_region_by_month: list[dict[str, Any]] = Field(default_factory=list)
    employees_count_australia_new_zealand: int | None = None
    key_executive_arrivals: list[dict[str, Any]] = Field(default_factory=list)
    key_executive_departures: list[dict[str, Any]] = Field(default_factory=list)
    company_locations_full: list[dict[str, Any]] = Field(default_factory=list)
    funding_rounds: list[dict[str, Any]] = Field(default_factory=list)

    @field_validator("id", "company_id", mode="before")
    @classmethod
    def _ids(cls, value: Any) -> int | None:
        return _id(value)

    @field_validator(
        "company_name", "website", "website_domain", "hq_country", "hq_city", mode="before"
    )
    @classmethod
    def _plain(cls, value: Any) -> str | None:
        return _text(value)

    @field_validator("employees_count", "employees_count_australia_new_zealand", mode="before")
    @classmethod
    def _count(cls, value: Any) -> int | None:
        return _whole(value)

    @field_validator("employees_count_change", "active_job_postings_count_change", mode="before")
    @classmethod
    def _part(cls, value: Any) -> Any:
        return value if isinstance(value, dict) else None

    @field_validator("employees_count_breakdown_by_region", mode="before")
    @classmethod
    def _object(cls, value: Any) -> Any:
        return value if isinstance(value, dict) else None

    @field_validator(
        "employees_count_by_month",
        "active_job_postings_count_by_month",
        "employees_count_by_country",
        "employees_count_by_country_by_month",
        "employees_count_breakdown_by_region_by_month",
        "key_executive_arrivals",
        "key_executive_departures",
        "company_locations_full",
        "funding_rounds",
        mode="before",
    )
    @classmethod
    def _list(cls, value: Any) -> list[dict[str, Any]]:
        return _items(value)


class _Job(_Reply):
    id: int | None = None
    title: str | None = None
    city: str | None = None
    country: str | None = None
    date_posted: date | None = None
    department: str | None = None
    seniority: str | None = None
    company_domain: str | None = None

    @field_validator("id", mode="before")
    @classmethod
    def _identity(cls, value: Any) -> int | None:
        return _id(value)

    @field_validator(
        "title", "city", "country", "department", "seniority", "company_domain", mode="before"
    )
    @classmethod
    def _plain(cls, value: Any) -> str | None:
        return _text(value, TITLE_CHARS)

    @field_validator("date_posted", mode="before")
    @classmethod
    def _posted(cls, value: Any) -> date | None:
        return _day(value)


# --- From the answer to what is kept ---------------------------------------------------------


def _unreadable() -> CoreSignalError:
    return CoreSignalError(
        "Core Signal sent an answer we couldn't read",
        "It didn't have the shape its documentation describes.",
    )


def read_record(data: dict[str, Any]) -> GrowthRecord:
    """The company numbers in one company answer (Enrich or Collect). Nothing else in it is
    kept."""
    try:
        record = _Record.model_validate(data)
    except ValidationError as error:
        raise _unreadable() from error
    months = _counts_by_month(record.employees_count_by_month, COUNT_KEYS)
    now, year_ago = _headcounts(record, months)
    jobs_by_month = _counts_by_month(record.active_job_postings_count_by_month, JOB_COUNT_KEYS)
    jobs = record.active_job_postings_count_change
    open_jobs = jobs.current if jobs is not None and jobs.current is not None else None
    if open_jobs is None and jobs_by_month:
        open_jobs = jobs_by_month[max(jobs_by_month)]
    au_now, au_line, scope = _australia(record)
    return GrowthRecord(
        name=record.company_name,
        website=record.website_domain or record.website,
        country=record.hq_country,
        headcount_now=now,
        headcount_year_ago=year_ago,
        open_jobs=open_jobs,
        coresignal_id=record.id or record.company_id,
        hq_city=record.hq_city,
        headcount_by_month=_line(months),
        headcount_au=au_now,
        headcount_au_by_month=_line(au_line),
        au_scope=scope,
        open_jobs_by_month=_line(jobs_by_month),
        leaders_joined=_moves(record.key_executive_arrivals, ARRIVAL_KEYS),
        leaders_left=_moves(record.key_executive_departures, DEPARTURE_KEYS),
        offices=_offices(record.company_locations_full),
        funding=_rounds(record.funding_rounds),
    )


def _counts_by_month(items: list[dict[str, Any]], keys: tuple[str, ...]) -> dict[date, int]:
    """Each month's count. A month given twice keeps its first count."""
    found: dict[date, int] = {}
    for item in items:
        month = _month(item.get("date"))
        count = _first(item, keys, _whole)
        if month is not None and count is not None and month not in found:
            found[month] = count
    return found


def _line(found: dict[date, int]) -> tuple[MonthCount, ...]:
    """The newest MONTHS_KEPT months, oldest first."""
    newest = sorted(found)[-MONTHS_KEPT:]
    return tuple(MonthCount(month=month, count=found[month]) for month in newest)


def _headcounts(record: _Record, months: dict[date, int]) -> tuple[int | None, int | None]:
    """The headcount now and 12 months before, both from one place so they belong together: Core
    Signal's own change over a year, else its monthly counts. With neither, the count now alone."""
    change = record.employees_count_change
    if change is not None and change.current is not None and change.change_yearly is not None:
        before = change.current - change.change_yearly
        if before >= 0:
            return change.current, before
    if months:
        newest = max(months)
        year_before = newest.replace(year=newest.year - 1)  # always the 1st: no 29 Feb
        if year_before in months:
            return months[newest], months[year_before]
    if change is not None and change.current is not None:
        return change.current, None
    if record.employees_count is not None:
        return record.employees_count, None
    return (months[max(months)], None) if months else (None, None)


def _is_australia(item: dict[str, Any]) -> bool:
    name = _first(item, COUNTRY_KEYS, _text)
    return name is not None and name.casefold() in AUSTRALIA


def _australia_in(items: list[dict[str, Any]]) -> int | None:
    """Australia's count in a list of counts by country."""
    for item in items:
        if _is_australia(item):
            return _first(item, COUNT_KEYS, _whole)
    return None


def _australia_by_month(items: list[dict[str, Any]]) -> dict[date, int]:
    """Australia's count each month, from either shape the counts by country by month may have:
    `{date, employees_count_by_country: [...]}`, or one `{date, country, employees_count}` for each
    country and month (TBC with T1-4)."""
    found: dict[date, int] = {}
    for item in items:
        month = _month(item.get("date"))
        if month is None or month in found:
            continue
        inner = _items(item.get("employees_count_by_country"))
        if inner:
            count = _australia_in(inner)
        else:
            count = _first(item, COUNT_KEYS, _whole) if _is_australia(item) else None
        if count is not None:
            found[month] = count
    return found


def _region_by_month(items: list[dict[str, Any]]) -> dict[date, int]:
    """The Australia and New Zealand region's count each month: under the month's
    `employees_count_breakdown_by_region`, or on the month itself (TBC with T1-4)."""
    found: dict[date, int] = {}
    for item in items:
        month = _month(item.get("date"))
        region = item.get("employees_count_breakdown_by_region")
        count = _whole((region if isinstance(region, dict) else item).get(ANZ_KEY))
        if month is not None and count is not None and month not in found:
            found[month] = count
    return found


def _australia(record: _Record) -> tuple[int | None, dict[date, int], AustraliaScope | None]:
    """The headcount in Australia now and by month: Australia alone when the record counts by
    country, else Australia and New Zealand together from its regions."""
    line = _australia_by_month(record.employees_count_by_country_by_month)
    now = _australia_in(record.employees_count_by_country)
    if now is not None or line:
        return (now if now is not None else line[max(line)]), line, "australia"
    region = record.employees_count_breakdown_by_region
    now = _whole(region.get(ANZ_KEY)) if region is not None else None
    if now is None:
        now = record.employees_count_australia_new_zealand
    line = _region_by_month(record.employees_count_breakdown_by_region_by_month)
    if now is not None or line:
        return (now if now is not None else line[max(line)]), line, "australia_new_zealand"
    return None, {}, None


def _moves(items: list[dict[str, Any]], date_keys: tuple[str, ...]) -> tuple[LeaderMove, ...]:
    """Key executives' arrivals or departures: the job title and the day. The person's name, id
    and profile are never read. Newest first, each move once."""
    found: dict[tuple[str, date | None], LeaderMove] = {}
    for item in items:
        title = _first(item, TITLE_KEYS, lambda value: _text(value, TITLE_CHARS))
        if title is None:
            continue
        on = _first(item, date_keys, _day)
        found.setdefault((title.casefold(), on), LeaderMove(title=title, on=on))
    moves = sorted(found.values(), key=lambda move: move.on or date.min, reverse=True)
    return tuple(moves[:MAX_KEPT])


def _offices(items: list[dict[str, Any]]) -> tuple[Office, ...]:
    """Each office's city, state and country, and whether it is the head office. No street."""
    found: dict[tuple[str, str, str], Office] = {}
    for item in items:
        city = _first(item, CITY_KEYS, _text)
        state = _first(item, STATE_KEYS, _text)
        country = _first(item, COUNTRY_KEYS, _text)
        if city is None and state is None and country is None:
            continue
        hq = any(_flag(item.get(key)) for key in HQ_KEYS)
        key = ((city or "").casefold(), (state or "").casefold(), (country or "").casefold())
        if key not in found or (hq and not found[key].hq):
            found[key] = Office(city=city, state=state, country=country, hq=hq)
    offices = sorted(found.values(), key=lambda office: not office.hq)  # the head office first
    return tuple(offices[:MAX_KEPT])


def _rounds(items: list[dict[str, Any]]) -> tuple[FundingRound, ...]:
    """Each funding round's kind, day, amount and currency. Never its investors. Newest first."""
    found: list[FundingRound] = []
    for item in items:
        kind = _first(item, ROUND_KEYS, lambda value: _text(value, 80))
        announced = _first(item, ANNOUNCED_KEYS, _day)
        amount = _first(item, AMOUNT_KEYS, _amount)
        currency = _first(item, CURRENCY_KEYS, lambda value: _text(value, 8))
        if kind is None and announced is None and amount is None:
            continue
        round_ = FundingRound(kind=kind, announced_on=announced, amount=amount, currency=currency)
        if round_ not in found:
            found.append(round_)
    found.sort(key=lambda item: item.announced_on or date.min, reverse=True)
    return tuple(found[:MAX_KEPT])


def read_job(data: dict[str, Any]) -> JobAd:
    """One job ad's where and what. Its text is never read."""
    try:
        job = _Job.model_validate(data)
    except ValidationError as error:
        raise _unreadable() from error
    return JobAd(
        job_id=job.id,
        title=job.title,
        city=job.city,
        country=job.country,
        posted_on=job.date_posted,
        department=job.department,
        seniority=job.seniority,
        company_domain=job.company_domain,
    )


def read_ids(data: Any, limit: int) -> list[int]:
    """The ids a search answered: a JSON list of whole numbers, as the docs show (TBC). An item
    that is an object is read by its `id`. Anything else in the list is dropped; at most `limit`
    are kept, each once."""
    if not isinstance(data, list):
        raise CoreSignalError(
            "Core Signal sent an answer we couldn't read", "A search didn't answer with a list."
        )
    found: dict[int, None] = {}
    if limit <= 0:
        return []
    for item in data:
        value = _id(item.get("id")) if isinstance(item, dict) else _id(item)
        if value is not None:
            found.setdefault(value, None)
        if len(found) >= limit:
            break
    return list(found)
