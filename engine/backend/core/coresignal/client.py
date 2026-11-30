"""Core Signal: a company's headcount now and 12 months ago, and its open jobs (PLAN-V29 T2-3).

Built from Core Signal's public API docs (docs.coresignal.com, read on 30 Nov 2026). It uses one
call, Enrich: `GET /cdapi/v2/company_multi_source/enrich?website=...` finds a company by its
website and answers with its company record. It asks for the core record and one bundle, Growth
Signals (`bundle=growth_signals`): 14 credits for each answer that finds the company (10 for the
core record and 4 for the first bundle). Only an answer with status 200 is charged.

`fields` asks for only what is read here, so the answer holds no phone number, no email address
and no person (the core record has the company's public phones and emails, and some of its
people). The parser keeps nothing else either. What it reads, from the Growth Signals bundle:
- the headcount now: `employees_count_change.current`, else the core record's `employees_count`;
- 12 months before: `current` less `employees_count_change.change_yearly`, else the
  `employees_count_by_month` entry 12 months before the newest one (the list keeps 3 years);
- the open jobs: `active_job_postings_count_change.current`.
A headcount here is the people a professional network lists at the company, not its real staff.
Every field is optional and read leniently: an odd value is dropped, not an error.

The key goes in an `apikey` header, never in the address, and is never logged (core.logs removes
it from any line). A 429 or a server error is tried again, at most twice, after the wait Core
Signal asks for (`Retry-After`): only a 200 is charged. A slow answer is never asked again, because
it may have been charged.

Projects depend on the `CoreSignal` protocol, not on this class, so tests use a fake that answers
from saved samples in the shape the docs show.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date
from typing import Any, Protocol, Self

import httpx2
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from core.config import Settings, get_settings

log = logging.getLogger(__name__)

BASE_URL = "https://api.coresignal.com/cdapi/v2"
ENRICH_PATH = "/company_multi_source/enrich"
BUNDLE = "growth_signals"
# What one answer that finds the company costs: the core record (10) and one bundle (4)
CREDITS_PER_COMPANY = 14
# The record's fields read here. Each is in the core record or the Growth Signals bundle: a field
# outside the bundles asked for makes Core Signal answer 400.
FIELDS = (
    "company_name",
    "website",
    "website_domain",
    "hq_country",
    "employees_count",
    "employees_count_change",
    "employees_count_by_month",
    "active_job_postings_count_change",
)
MAX_TRIES = 3  # a 429 or a server error is tried again, at most twice
MAX_WAIT_SECONDS = 10.0
RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
MAX_COUNT = 10_000_000  # a headcount or a job count above this is a mistake, not a number
MAX_MONTHS = 240  # the monthly counts keep 3 years; a longer list is cut
MAX_TEXT_CHARS = 200


class CoreSignalError(Exception):
    """Core Signal couldn't answer. `title` and `detail` are safe to show to a person."""

    def __init__(self, title: str, detail: str) -> None:
        super().__init__(f"{title}: {detail}")
        self.title = title
        self.detail = detail


class CoreSignalUnavailable(CoreSignalError):
    """No connection, or a refused key or plan. Trying again won't help until someone fixes it.
    Nothing was charged."""


class CoreSignalOutOfCredits(CoreSignalError):
    """The plan's credits are used up (HTTP 402). Nothing was charged."""


class CoreSignalTimeout(CoreSignalError):
    """No answer in time. It may still have been charged, so it is never asked again."""


@dataclass(frozen=True)
class GrowthRecord:
    """A company's growth numbers as Core Signal's record has them. A number is None when the
    record doesn't hold it."""

    name: str | None
    website: str | None  # the record's own: its website_domain, else its website
    country: str | None  # where its head office is
    headcount_now: int | None
    headcount_year_ago: int | None  # 12 months before `headcount_now`
    open_jobs: int | None


class CoreSignal(Protocol):
    async def company_by_website(self, website: str) -> GrowthRecord | None:
        """The company with this website, or None when Core Signal doesn't know it. Costs
        `CREDITS_PER_COMPANY` when it knows it, and nothing when it doesn't."""
        ...


# --- What Core Signal sends. Every field is optional and read leniently: a field of an odd type
# is dropped, not an error, because the docs don't promise each type. -----------------------------


def _text(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    return " ".join(value.split())[:MAX_TEXT_CHARS] or None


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


def _month(value: Any) -> date | None:
    """The month of a record date, written `2026-10-01` or `2026-10` (the docs show both)."""
    if not isinstance(value, str):
        return None
    text = value.strip()[:10]
    if len(text) == len("2026-10"):
        text = f"{text}-01"
    try:
        return date.fromisoformat(text).replace(day=1)
    except ValueError:
        return None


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


class _Month(_Reply):
    employees_count: int | None = None
    month: date | None = Field(None, alias="date")

    @field_validator("employees_count", mode="before")
    @classmethod
    def _count(cls, value: Any) -> int | None:
        return _whole(value)

    @field_validator("month", mode="before")
    @classmethod
    def _date(cls, value: Any) -> date | None:
        return _month(value)


class _Record(_Reply):
    company_name: str | None = None
    website: str | None = None
    website_domain: str | None = None
    hq_country: str | None = None
    employees_count: int | None = None
    employees_count_change: _Change | None = None
    employees_count_by_month: list[_Month] = Field(default_factory=list)
    active_job_postings_count_change: _Change | None = None

    @field_validator("company_name", "website", "website_domain", "hq_country", mode="before")
    @classmethod
    def _plain(cls, value: Any) -> str | None:
        return _text(value)

    @field_validator("employees_count", mode="before")
    @classmethod
    def _count(cls, value: Any) -> int | None:
        return _whole(value)

    @field_validator("employees_count_change", "active_job_postings_count_change", mode="before")
    @classmethod
    def _part(cls, value: Any) -> Any:
        return value if isinstance(value, dict) else None

    @field_validator("employees_count_by_month", mode="before")
    @classmethod
    def _list(cls, value: Any) -> list[Any]:
        if not isinstance(value, list):
            return []
        return [item for item in value if isinstance(item, dict)][:MAX_MONTHS]


def read_record(data: dict[str, Any]) -> GrowthRecord:
    """The growth numbers in one Enrich answer. Nothing else in it is kept."""
    try:
        record = _Record.model_validate(data)
    except ValidationError as error:
        raise CoreSignalError(
            "Core Signal sent an answer we couldn't read",
            "It didn't have the shape its documentation describes.",
        ) from error
    now, year_ago = _headcounts(record)
    jobs = record.active_job_postings_count_change
    return GrowthRecord(
        name=record.company_name,
        website=record.website_domain or record.website,
        country=record.hq_country,
        headcount_now=now,
        headcount_year_ago=year_ago,
        open_jobs=jobs.current if jobs is not None else None,
    )


def _headcounts(record: _Record) -> tuple[int | None, int | None]:
    """The headcount now and 12 months before, both from one place so they belong together: Core
    Signal's own change over a year, else its monthly counts. With neither, the count now alone."""
    change = record.employees_count_change
    if change is not None and change.current is not None and change.change_yearly is not None:
        before = change.current - change.change_yearly
        if before >= 0:
            return change.current, before
    months = {
        item.month: item.employees_count
        for item in record.employees_count_by_month
        if item.month is not None and item.employees_count is not None
    }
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


def _problem(status: int) -> CoreSignalError:
    """What a failed answer means, in plain words. The body is never repeated: it isn't ours."""
    if status == 401:
        return CoreSignalUnavailable(
            "Core Signal refused the key", "An admin needs to check the Core Signal key."
        )
    if status == 402:
        return CoreSignalOutOfCredits(
            "Core Signal has no credits left",
            "The plan's credits are used up. More come with the plan's next month, or a top-up.",
        )
    if status == 403:
        return CoreSignalUnavailable(
            "Core Signal said no",
            "This key's plan can't read company data. An admin needs to check the plan.",
        )
    if status in (400, 422):
        return CoreSignalError(
            "Core Signal didn't accept the request",
            f"It refused the website or the data asked for (error {status}).",
        )
    if status == 429:
        return CoreSignalError(
            "Core Signal is busy", "Too many requests at once. Try again in a moment."
        )
    return CoreSignalError("Core Signal had a problem", f"It answered with error {status}.")


def _credits_left(response: httpx2.Response) -> int | None:
    """The account's credits after this answer (`x-credits-remaining`), when it says."""
    left = str(response.headers.get("x-credits-remaining", "")).strip()
    return int(left) if left.isdigit() else None


class HttpCoreSignal:
    """The real Core Signal, over HTTPS. `client` and `pause` are for tests."""

    def __init__(
        self,
        api_key: str,
        *,
        timeout: float = 30.0,
        client: httpx2.AsyncClient | None = None,
        pause: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._key = api_key
        self._client = client or httpx2.AsyncClient(timeout=httpx2.Timeout(timeout))
        self._owns_client = client is None
        self._pause = pause

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    async def company_by_website(self, website: str) -> GrowthRecord | None:
        params: dict[str, str | list[str]] = {
            "website": website,
            "bundle": BUNDLE,
            "fields": list(FIELDS),
        }
        data = await self._call(ENRICH_PATH, params)
        return None if data is None else read_record(data)

    # --- One request -----------------------------------------------------------------------

    async def _call(self, path: str, params: dict[str, str | list[str]]) -> dict[str, Any] | None:
        """The answer as a dict, or None for a 404 (a company Core Signal doesn't know)."""
        response = await self._send(path, params)
        for attempt in range(MAX_TRIES - 1):
            if response.status_code not in RETRY_STATUSES:
                break
            await self._pause(self._wait(response, attempt))
            response = await self._send(path, params)
        if response.status_code == 404:
            return None
        if response.status_code != 200:
            raise _problem(response.status_code)
        try:
            data = response.json()
        except ValueError as error:
            raise CoreSignalError(
                "Core Signal sent an answer we couldn't read", "It wasn't JSON."
            ) from error
        if not isinstance(data, dict):
            raise CoreSignalError(
                "Core Signal sent an answer we couldn't read", "It wasn't a JSON object."
            )
        return data

    async def _send(self, path: str, params: dict[str, str | list[str]]) -> httpx2.Response:
        try:
            response = await self._client.get(
                f"{BASE_URL}{path}",
                params=params,
                headers={"apikey": self._key, "accept": "application/json"},
            )
        except httpx2.TimeoutException as error:
            # Not asked again: the answer may have been charged already.
            raise CoreSignalTimeout(
                "Core Signal took too long",
                "It didn't answer in time, and it wasn't asked again in case it had charged.",
            ) from error
        except httpx2.HTTPError as error:
            raise CoreSignalUnavailable(
                "Core Signal can't be reached", "Check the connection, then try again."
            ) from error
        log.info(
            "coresignal_call",
            extra={
                "endpoint": path,
                "status": response.status_code,
                "credits_left": _credits_left(response),
            },
        )
        return response

    @staticmethod
    def _wait(response: httpx2.Response, attempt: int) -> float:
        """Seconds to wait before the next try: what Core Signal asks for, or 0.5, 1, 2 ..."""
        asked = str(response.headers.get("retry-after", "")).strip()
        if asked.isdigit():
            return min(float(asked), MAX_WAIT_SECONDS)
        return min(0.5 * (1 << attempt), MAX_WAIT_SECONDS)


def get_coresignal(settings: Settings | None = None) -> HttpCoreSignal | None:
    """A client for the key in settings, or None when there is no key. The caller closes it
    (`async with`)."""
    settings = settings or get_settings()
    secret = settings.coresignal_api_key
    key = secret.get_secret_value().strip() if secret is not None else ""
    if not key:
        return None
    return HttpCoreSignal(key, timeout=settings.coresignal_timeout_seconds)
