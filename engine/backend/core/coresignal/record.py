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

**The company's own details** (PLAN-V34 T5-1, choices 33 and 34), from the same read, at no extra
credit (TBC: PLAN-V30 T1-4's read at the laptop confirms the names and the price). The company
read asks for `DETAIL_FIELDS` too, and `read_record(..., details=True)` reads them into
`GrowthRecord.details` (`CompanyDetails`):
- the industry, a short description (every email and phone in it blanked), the founded year, the
  size range, and private or public;
- the main phone and the general email (a reception, like info@): company details, not a
  person's (TBC with Levi, L3). An email is kept only when it is a shared mailbox (`MAILBOXES`),
  and a number only when it isn't a mobile, so a person's own never gets in;
- every office: city, state, country, and whether it is the head office. No street;
- its current senior people (`CompanyLeader`): the name, the job title and since when, from the
  key executives and the new arrivals, less anyone who left. Never a profile link, an email or
  a phone: the read gives none of a person's.
`details` is never written out (`exclude`): a snapshot, an alert and the monthly tracking keep
company numbers only, as before. Only the Lead Finder's saved copy keeps the details, for
`coresignal_details_fresh_days` (30), and the lead card shows them. They never go to Claude.
"""

import re
from collections.abc import Callable, Iterable
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from core.coresignal.errors import CoreSignalError
from core.hubspot.meetings import without_contact_details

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
# PLAN-V34 T5-1 (choices 33 and 34): the company's own details and its current senior people, in
# the core record, so the read still costs 14 credits. TBC: the names follow Core Signal's
# multi-source company data dictionary as far as we know it; PLAN-V30 T1-4's read at the laptop
# confirms them. If Core Signal refuses them (a 400 or 422, never charged), the client asks once
# more without them, so a wrong name here can't stop the growth numbers.
DETAIL_FIELDS: Final = (
    "industry",
    "description",
    "founded_year",
    "size_range",
    "type",
    "is_public",
    "company_phone_numbers",  # the company's own numbers: only a main line is kept
    "company_emails",  # the company's own addresses: only a shared mailbox is kept
    "key_executives",  # name, job title and since when; never a profile, email or phone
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
# PLAN-V34 T5-1's part keys (TBC with T1-4)
NAME_KEYS: Final = ("member_full_name", "full_name", "name")
PERSON_ID_KEYS: Final = ("member_id", "employee_id", "id")
SINCE_KEYS: Final = (
    "member_position_start_date",
    "position_start_date",
    "start_date",
    "date_from",
    "arrival_date",
)
NUMBER_KEYS: Final = ("phone_number", "number", "phone", "value")
EMAIL_KEYS: Final = ("email", "address", "value")
PUBLIC_TYPES: Final = frozenset({"public company", "public", "publicly held", "public listed"})
PRIVATE_TYPES: Final = frozenset({"privately held", "private", "private company"})
# The shared mailboxes a general email may be (TBC with Levi, L3): anything else may be a person's.
MAILBOXES: Final = frozenset(
    {
        "admin",
        "contact",
        "contactus",
        "enquiries",
        "enquiry",
        "hello",
        "info",
        "inquiries",
        "inquiry",
        "mail",
        "office",
        "reception",
        "sales",
        "service",
        "support",
        "team",
    }
)
MAX_LEADERS: Final = 10  # the most current senior people kept from one read (TBC)
DESCRIPTION_CHARS: Final = 600
_EMAIL_SHAPE: Final = re.compile(r"[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+")
_NUMBER_SHAPE: Final = re.compile(r"\+?[0-9 ().-]{6,24}")
# An Australian mobile, which is a person's: never kept as the main phone (TBC). Its digits only,
# written any of these ways: 04..., +61 4..., +61 (0)4... and 0061 4...
_MOBILE: Final = re.compile(r"(?:(?:00)?610?|0)4\d{8}")

AustraliaScope = Literal["australia", "australia_new_zealand"]
Ownership = Literal["private", "public"]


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


class CoreSignalOffice(Office):
    """One of the company's offices on the lead card (PLAN-V34 T5-1): its own name in the API,
    apart from the card's current office."""


class CompanyLeader(Kept):
    """One of the company's current senior people, as Core Signal's read names them (PLAN-V34
    choice 34): the name, the job title and since when. Never a profile link, an email or a
    phone."""

    name: str = Field(examples=["Jo Sample"])
    title: str | None = Field(examples=["Chief Operating Officer"])
    since: date | None = Field(
        None,
        description="When they started in the job, or the month's first day. Empty if not known",
    )
    coresignal_id: int | None = Field(
        None, description="Core Signal's id for the person, to look up a work email on a click"
    )


class CompanyDetails(Kept):
    """The company's own details from Core Signal's read (PLAN-V34 choices 33 and 34). Each is
    empty when the read doesn't hold it. The phone and the email are the company's (a main line
    and a shared mailbox, TBC with Levi, L3), never a person's, and never go to Claude."""

    industry: str | None = None
    description: str | None = Field(None, description="Its own words, with no email or phone")
    founded_year: int | None = None
    size_range: str | None = Field(None, examples=["201-500 employees"])
    ownership: Ownership | None = Field(None, description="private or public")
    phone: str | None = Field(None, description="Its main phone, like a reception's")
    email: str | None = Field(None, description="Its general email, like info@")
    offices: tuple[CoreSignalOffice, ...] = Field(
        default=(), description="Every office: city, state, country and the head office first"
    )
    leaders: tuple[CompanyLeader, ...] = Field(
        default=(), description="Its current senior people, best known first"
    )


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
    # PLAN-V34 T5-1: the company's own details, read only for the Lead Finder's company read
    # (`read_record(..., details=True)`). Never written out, so a snapshot never keeps them.
    details: CompanyDetails | None = Field(None, exclude=True)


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
    # PLAN-V34 T5-1's details: kept raw here, read only by `_details`
    industry: Any = None
    description: Any = None
    founded_year: Any = None
    size_range: Any = None
    type: Any = None
    is_public: Any = None
    company_phone_numbers: Any = None
    company_emails: Any = None
    key_executives: list[dict[str, Any]] = Field(default_factory=list)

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
        "key_executives",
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


def read_record(data: dict[str, Any], *, details: bool = False) -> GrowthRecord:
    """The company numbers in one company answer (Enrich or Collect). Nothing else in it is
    kept, except the company's own details with `details` (PLAN-V34 T5-1: the company read
    only), which are never written out."""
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
        details=_details(record) if details else None,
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


# --- PLAN-V34 T5-1: the company's own details ------------------------------------------------


def _details(record: _Record) -> CompanyDetails:
    """The company's own details: each one read leniently, and empty when it doesn't read."""
    description = _text(record.description, DESCRIPTION_CHARS)
    return CompanyDetails(
        industry=_text(record.industry, TITLE_CHARS),
        description=without_contact_details(description) if description else None,
        founded_year=_year(record.founded_year),
        size_range=_text(record.size_range, 40),
        ownership=_ownership(record.type, record.is_public),
        phone=_main_phone(record.company_phone_numbers),
        email=_general_email(record.company_emails),
        offices=tuple(
            CoreSignalOffice.model_validate(office.model_dump())
            for office in _offices(record.company_locations_full)
        ),
        leaders=_leaders(record),
    )


def _year(value: Any) -> int | None:
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    year = _whole(value)
    return year if year is not None and 1700 <= year <= 2100 else None


def _ownership(kind: Any, is_public: Any) -> Ownership | None:
    """Private or public: from the company's type, like "Privately Held", else the public flag."""
    text = _text(kind, 60)
    if text is not None and text.casefold() in PUBLIC_TYPES:
        return "public"
    if text is not None and text.casefold() in PRIVATE_TYPES:
        return "private"
    if isinstance(is_public, bool):
        return "public" if is_public else "private"
    return None


def _values(value: Any, keys: tuple[str, ...]) -> list[str]:
    """The texts in a list (or one text): plain strings, or objects read by `keys`."""
    items = value if isinstance(value, list) else [value]
    found: list[str] = []
    for item in items[:MAX_IN]:
        text = _first(item, keys, _text) if isinstance(item, dict) else _text(item)
        if text is not None:
            found.append(text)
    return found


def _main_phone(value: Any) -> str | None:
    """The first number that looks like a phone and isn't a mobile (a mobile is a person's)."""
    for text in _values(value, NUMBER_KEYS):
        digits = re.sub(r"\D", "", text)
        if not _NUMBER_SHAPE.fullmatch(text) or not 6 <= len(digits) <= 15:
            continue
        if _MOBILE.fullmatch(digits):
            continue
        return text
    return None


def _general_email(value: Any) -> str | None:
    """The first shared mailbox, like info@ or hello@. Any other address may be a person's."""
    for text in _values(value, EMAIL_KEYS):
        email = text.strip().casefold()
        if not _EMAIL_SHAPE.fullmatch(email) or len(email) > 120:
            continue
        mailbox = email.split("@", 1)[0].split("+", 1)[0]
        if re.sub(r"[^a-z]", "", mailbox) in MAILBOXES:
            return email
    return None


def _leaders(record: _Record) -> tuple[CompanyLeader, ...]:
    """The current senior people: the key executives, then the new arrivals not listed, less
    anyone who left. The name, the job title, since when and Core Signal's id only. A name with
    a digit or an @ in it isn't a name; each person once, at most MAX_LEADERS."""
    left = {
        name.casefold()
        for item in record.key_executive_departures
        if (name := _first(item, NAME_KEYS, lambda value: _text(value, TITLE_CHARS)))
    }
    found: dict[str, CompanyLeader] = {}
    for item in [*record.key_executives, *record.key_executive_arrivals]:
        name = _first(item, NAME_KEYS, lambda value: _text(value, TITLE_CHARS))
        title = _first(item, TITLE_KEYS, lambda value: _text(value, TITLE_CHARS))
        if (
            name is None
            or any(char.isdigit() for char in name)
            or "@" in name
            or (title is not None and ("@" in title or sum(map(str.isdigit, title)) >= 6))
            or name.casefold() in left
        ):
            continue
        since = _first(item, SINCE_KEYS, _day)
        known = found.get(name.casefold())
        if known is None:
            person = _first(item, PERSON_ID_KEYS, _id)
            found[name.casefold()] = CompanyLeader(
                name=name, title=title, since=since, coresignal_id=person
            )
        elif known.since is None and since is not None:
            found[name.casefold()] = known.model_copy(update={"since": since})
    return tuple(list(found.values())[:MAX_LEADERS])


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
