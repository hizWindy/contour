"""Core Signal over HTTPS: free searches, paid company and job ad reads, and a free check
(PLAN-V29 T2-3, PLAN-V30 T2-1 and T1-2).

Built from Core Signal's public API docs (docs.coresignal.com, read on 30 Nov and 2 Dec 2026).
The address is `https://api.coresignal.com/cdapi/v2`. The key goes in an `apikey` header, never
in the address, and is never logged (core.logs removes it from any line).

**The calls,** with what one answer with status 200 costs (only a 200 is charged):
- `search_companies`: a company search by named filters (`POST /company_multi_source/search/
  filter`), and `search_companies_dsl` by an Elasticsearch query (`.../search/es_dsl`) for what
  the named filters can't say, like growth (TBC: T1-4 finds out what a search can filter on).
  Both answer Core Signal's company ids. Free.
- `company_by_website` (Enrich, `GET /company_multi_source/enrich?website=`) and `company_by_id`
  (Collect, `GET /company_multi_source/collect/{id}`): one company's record with the Growth
  Signals bundle (`bundle=growth_signals`). 14 credits: the core record (10) and one bundle (4).
- `search_jobs`: a job ad search by an Elasticsearch query (`POST /job_multi_source/search/
  es_dsl`). Free.
- `job_by_id`: one job ad. 1 credit. Its address isn't in the docs read (TBC, `JOB_READ_PATH`).
- `check`: the free check for Admin's Health row: one narrow company search, never tried again.
- `subscribe` (PLAN-V30 T2-5): daily change alerts for some companies, posted to our address
  (`POST /subscriptions/company_multi_source/ids`). Whether it costs credits isn't in the docs
  (TBC, L1): it is booked at 0 until then. A subscription lasts 91 days (TBC). Only the alerts
  module calls it, and only while the alerts are switched on.

`fields` names only what is read (core/coresignal/record.py), so no phone, email or person is
kept. A field outside the bundles asked for makes Core Signal answer 400, so a company read
that gets a 400 or a 422 asks once more with the PLAN-V29 fields alone (a refusal isn't charged).

**Pace.** At most 5 requests a second for this whole backend, every client together (`PACE`):
Core Signal's limit on the trial, Mini and Starter plans. A 429 (too many requests) or a 503
(busy) waits for the `Retry-After` Core Signal asks for (at most 10 seconds) and tries once more.
Nothing else is tried again. A 500, 502 or 504 may have been done and charged, and a slow answer
is never asked again either, because it may have been charged.

**What is counted** (PLAN-V30's review): the docs say only a 200 is charged, but until T1-4 shows
it, a paid call's price stays counted for a 200, any 5xx (a 503 too), a timeout and a connection
lost after the request was sent (`CoreSignalError.maybe_charged`). A 404, a 4xx, and a failure
before the request left (`NEVER_SENT`: no connection, our own pool full) count nothing.

**The log and the month's budget** (core/coresignal/ledger.py). Every request is written down
with its purpose, which the caller gives. A paid one is sent only when this month's budget has
room for it; if not, `CoreSignalMonthSpent` and nothing is sent. Writing a row down never stops
or holds up a call for more than `LOG_SECONDS`.

**A listener** (`listen`, PLAN-V30 T1-4) hears each answer: its kind, status and JSON. Only the
check script (`lead-finder coresignal-check`, core/coresignal/probe.py) listens, to say what shape
Core Signal's real answers have; it keeps shapes and counts, never a value. A listener that fails
never stops a call.

Projects depend on the `CoreSignal` protocol, not on this class, so tests use a fake that
answers from saved samples in the shape the docs show (tests/core/coresignal_fake.py).
"""

import asyncio
import logging
import threading
import time
import uuid
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Final, Literal, Protocol, Self

import httpx2
from pydantic import BaseModel, ConfigDict, Field

from core.auth.clock import utcnow
from core.config import Settings, get_settings
from core.coresignal.calls import DbLedger
from core.coresignal.contacts import (
    CONTACT_CREDITS,
    CONTACT_PATH,
    EmailAnswer,
    contact_body,
    read_work_email,
)
from core.coresignal.errors import (
    CoreSignalError,
    CoreSignalMonthSpent,
    CoreSignalOutOfCredits,
    CoreSignalTimeout,
    CoreSignalUnavailable,
)
from core.coresignal.ledger import Call, CallKind, Ledger, OverBudget, Purpose
from core.coresignal.record import (
    DETAIL_FIELDS,
    FIELDS,
    JOB_FIELDS,
    MORE_FIELDS,
    GrowthRecord,
    JobAd,
    read_ids,
    read_job,
    read_record,
)
from core.db.engine import get_sessionmaker

log = logging.getLogger(__name__)

BASE_URL: Final = "https://api.coresignal.com/cdapi/v2"
ENRICH_PATH: Final = "/company_multi_source/enrich"
COLLECT_PATH: Final = "/company_multi_source/collect/{company_id}"
SEARCH_FILTER_PATH: Final = "/company_multi_source/search/filter"
SEARCH_DSL_PATH: Final = "/company_multi_source/search/es_dsl"
JOB_SEARCH_PATH: Final = "/job_multi_source/search/es_dsl"
# TBC: the docs read on 2 Dec 2026 give a job ad's price (1 credit) but not its address. This is
# Collect's address for companies, in the jobs API. T1-4 checks it; it is kept in this one place.
JOB_READ_PATH: Final = "/job_multi_source/collect/{job_id}"
SUBSCRIBE_PATH: Final = "/subscriptions/company_multi_source/ids"  # PLAN-V30 T2-5
BUNDLE: Final = "growth_signals"
# TBC: the docs read on 2 Dec say a subscription takes our address, the ids and the fields to
# watch, but don't show the keys' own names. Kept here, in one place, for the first real try.
SUBSCRIBE_KEYS: Final = {"url": "webhook_url", "ids": "ids", "fields": "fields"}
# The fields an alert can watch (the docs): not the change per cent fields.
WATCHED_FIELDS: Final = (
    "employees_count",
    "active_job_postings",
    "key_executive_arrivals",
    "company_locations_full",
    "hq_city",
    "funding_rounds",
)
MAX_SUBSCRIBE_IDS: Final = 1000  # the most ids one subscribe call sends (TBC)

# What one answer with status 200 costs (the docs, 2 Dec 2026). A company read is the core record
# (10) and one bundle (4). Whether a subscription for change alerts costs credits isn't in the docs
# (TBC, PLAN-V30 L1): T2-5 settles it before it subscribes.
CREDITS_PER_COMPANY: Final = 14
PRICES: Final[dict[CallKind, int]] = {
    "search": 0,
    "enrich": CREDITS_PER_COMPANY,
    "collect": CREDITS_PER_COMPANY,
    "job_search": 0,
    "job_read": 1,
    "subscribe": 0,
    "contact": CONTACT_CREDITS,  # one person's work email (PLAN-V34 T5-3)
}

REQUESTS_PER_SECOND: Final = 5.0
MAX_TRIES: Final = 2  # a 429 or a 503 is tried once more; nothing else is tried again
RETRY_ONCE: Final = frozenset({429, 503})
MAX_WAIT_SECONDS: Final = 10.0
MAX_IDS: Final = 1000  # the most ids a search keeps
CHECK_SECONDS: Final = 3.0  # the free check's own limit, inside the Health tab's 5 seconds
LOG_SECONDS: Final = 2.0  # writing a call down never holds a call up for longer
BUDGET_SECONDS: Final = 5.0  # reading the month's budget before a paid call
INT_MAX: Final = 2_147_483_647  # the largest number a Postgres integer column holds


class CompanyFilters(BaseModel):
    """Named filters for the free company search (`search/filter`). Only those set are sent.

    The first five are in the docs read on 2 Dec 2026. The last three weren't (TBC): T1-4
    checks them, and a filter Core Signal doesn't know is answered 422, which costs nothing."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    hq_country: str | None = Field(None, examples=["Australia"])
    hq_country_iso2: str | None = Field(None, examples=["AU"])
    hq_state: str | None = Field(None, examples=["New South Wales"])
    hq_city: str | None = Field(None, examples=["Sydney"])
    last_updated_at_gte: str | None = Field(None, examples=["2026-11-01"])
    industry: str | None = None  # TBC
    employees_count_gte: int | None = Field(None, ge=0)  # TBC
    employees_count_lte: int | None = Field(None, ge=0)  # TBC

    def body(self) -> dict[str, Any]:
        return self.model_dump(exclude_none=True)


# The free check: one city, a narrow search, nothing kept but how many ids came back.
CHECK_FILTERS: Final = CompanyFilters(hq_city="Hobart", hq_country="Australia")


class CoreSignal(Protocol):
    """What projects use. Every call says why it is made (`purpose`, for the call log) and, when
    a run asked, which run."""

    async def company_by_website(
        self, website: str, *, purpose: Purpose, run_id: uuid.UUID | None = None
    ) -> GrowthRecord | None:
        """The company with this website, or None when Core Signal doesn't know it. Costs
        `CREDITS_PER_COMPANY` when it knows it, and nothing when it doesn't."""
        ...

    async def company_by_id(
        self, company_id: int, *, purpose: Purpose, run_id: uuid.UUID | None = None
    ) -> GrowthRecord | None:
        """The company with Core Signal's id, or None when it has none. Costs
        `CREDITS_PER_COMPANY` when found."""
        ...

    async def search_companies(
        self,
        filters: CompanyFilters,
        *,
        purpose: Purpose,
        run_id: uuid.UUID | None = None,
        limit: int = MAX_IDS,
    ) -> list[int]:
        """The ids of the companies these filters find. Free."""
        ...

    async def search_companies_dsl(
        self,
        query: Mapping[str, Any],
        *,
        purpose: Purpose,
        run_id: uuid.UUID | None = None,
        limit: int = MAX_IDS,
    ) -> list[int]:
        """The ids of the companies an Elasticsearch query finds. Free."""
        ...

    async def search_jobs(
        self,
        query: Mapping[str, Any],
        *,
        purpose: Purpose,
        run_id: uuid.UUID | None = None,
        limit: int = MAX_IDS,
    ) -> list[int]:
        """The ids of the job ads an Elasticsearch query finds. Free."""
        ...

    async def job_by_id(
        self, job_id: int, *, purpose: Purpose, run_id: uuid.UUID | None = None
    ) -> JobAd | None:
        """One job ad, or None when Core Signal has none with this id. 1 credit when found."""
        ...

    async def check(self) -> int:
        """The free check for Admin's Health row: how many ids one narrow search found. Raises a
        `CoreSignalError` when Core Signal didn't answer well."""
        ...

    async def subscribe(
        self, company_ids: Sequence[int], *, url: str, fields: Sequence[str] = WATCHED_FIELDS
    ) -> int:
        """Asks for daily change alerts for these companies at `url` (PLAN-V30 T2-5), watching
        `fields`; how many ids were sent. Raises a `CoreSignalError` when refused."""
        ...

    async def work_email(
        self, *, name: str, website: str | None, person_id: int | None
    ) -> EmailAnswer:
        """One person's work email and its confidence (PLAN-V34 T5-3, core/coresignal/
        contacts.py), if Core Signal has one, and whether the call was charged
        (`CONTACT_CREDITS` for any answer). Only on a person's click; the email is never kept or
        logged. Raises a `CoreSignalError` when refused."""
        ...


# --- The pace, for the whole backend ---------------------------------------------------------


class Pace:
    """At most `per_second` requests a second, spread out evenly. One `PACE` serves every client
    in this backend, so two researches at once share Core Signal's limit. It holds a thread lock
    only while it picks the next turn, never while a caller waits for it, so it works from any
    event loop. `clock` is for tests."""

    def __init__(self, per_second: float, *, clock: Callable[[], float] = time.monotonic) -> None:
        if per_second <= 0:
            raise ValueError("per_second must be more than 0")
        self._gap = 1.0 / per_second
        self._clock = clock
        self._next: float | None = None
        self._lock = threading.Lock()

    def turn(self) -> float:
        """Takes the next turn, and says how many seconds to wait for it."""
        with self._lock:
            now = self._clock()
            start = now if self._next is None else max(now, self._next)
            self._next = start + self._gap
            return start - now


PACE: Final = Pace(REQUESTS_PER_SECOND)


# --- What a failure means, in plain words ----------------------------------------------------


def _problem(status: int) -> CoreSignalError:
    """What a failed answer means. Core Signal's body is never repeated: it isn't ours."""
    if status == 401:
        return CoreSignalUnavailable(
            "Core Signal refused the key",
            "An admin needs to check the Core Signal key.",
            status=status,
        )
    if status == 402:
        return CoreSignalOutOfCredits(
            "Core Signal has no credits left",
            "The plan's credits are used up. More come with the plan's next month, or a top-up.",
            status=status,
        )
    if status == 403:
        return CoreSignalUnavailable(
            "Core Signal said no",
            "This key's plan can't read this data. An admin needs to check the plan.",
            status=status,
        )
    if status in (400, 422):
        return CoreSignalError(
            "Core Signal didn't accept the request",
            f"It refused what was asked for (error {status}).",
            status=status,
        )
    if status == 429:
        return CoreSignalError(
            "Too many requests to Core Signal",
            "It asked us to slow down. Try again in a moment.",
            status=status,
        )
    if status == 503:
        return CoreSignalError(
            "Core Signal is busy",
            "It couldn't answer just now. Try again in a few minutes.",
            status=status,
            maybe_charged=True,
        )
    return CoreSignalError(
        "Core Signal had a problem",
        f"It answered with error {status}.",
        status=status,
        maybe_charged=status >= 500,  # a 5xx may still have been charged (TBC with T1-4)
    )


TIMEOUT_TITLE: Final = "Core Signal took too long"
UNREACHABLE_TITLE: Final = "Core Signal can't be reached"
# Failures before the request left this computer: no connection made, our own pool full, or a
# request we couldn't write. Nothing was charged. Any other transport failure came after it was
# sent, so it may have been.
NEVER_SENT: Final = (
    httpx2.ConnectError,
    httpx2.ConnectTimeout,
    httpx2.PoolTimeout,
    httpx2.UnsupportedProtocol,
    httpx2.LocalProtocolError,
    httpx2.ProxyError,
)
NOT_SENT_TITLE: Final = "Stopped before it was sent"


def _credits_left(response: httpx2.Response) -> int | None:
    """The account's credits after this answer (`x-credits-remaining`), when it says."""
    left = str(response.headers.get("x-credits-remaining", "")).strip()
    if not left.isdigit():
        return None
    return int(left) if int(left) <= INT_MAX else None


def _wait(response: httpx2.Response) -> float:
    """Seconds to wait before trying once more: what Core Signal asks for, else 1 second."""
    asked = str(response.headers.get("retry-after", "")).strip()
    return min(float(asked), MAX_WAIT_SECONDS) if asked.isdigit() else 1.0


@dataclass(frozen=True)
class Heard:
    """One answer Core Signal gave, for a listener (PLAN-V30 T1-4). `body` is its JSON, or None
    when it wasn't JSON. Nothing here keeps it: the check script reads its shape and lets it go."""

    kind: CallKind
    status: int
    content_type: str | None
    body: Any
    # The account's credits after it (`x-credits-remaining`), when the answer says (PLAN-V30's
    # review: the check proves the free part is free by the balance before and after).
    credits_left: int | None = None


type Listener = Callable[[Heard], None]


@dataclass(frozen=True)
class _Ask:
    """One request to make."""

    method: Literal["GET", "POST"]
    path: str
    kind: CallKind
    purpose: Purpose
    run_id: uuid.UUID | None
    params: Mapping[str, str | list[str]] | None = None
    body: Mapping[str, Any] | None = None
    timeout: float | None = None  # None: the client's own


# --- The real Core Signal --------------------------------------------------------------------


class HttpCoreSignal:
    """The real Core Signal, over HTTPS. Every call is written in `ledger`. `client`, `pause`,
    `pace` and `clock` are for tests."""

    def __init__(
        self,
        api_key: str,
        *,
        ledger: Ledger,
        timeout: float = 30.0,
        client: httpx2.AsyncClient | None = None,
        pause: Callable[[float], Awaitable[None]] = asyncio.sleep,
        pace: Pace = PACE,
        clock: Callable[[], datetime] = utcnow,
        listen: Listener | None = None,
    ) -> None:
        self._key = api_key
        self._ledger = ledger
        self._client = client or httpx2.AsyncClient(timeout=httpx2.Timeout(timeout))
        self._owns_client = client is None
        self._pause = pause
        self._pace = pace
        self._clock = clock
        self._listen = listen

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    # --- Companies -------------------------------------------------------------------------

    async def company_by_website(
        self, website: str, *, purpose: Purpose, run_id: uuid.UUID | None = None
    ) -> GrowthRecord | None:
        return await self._company(ENRICH_PATH, {"website": website}, "enrich", purpose, run_id)

    async def company_by_id(
        self, company_id: int, *, purpose: Purpose, run_id: uuid.UUID | None = None
    ) -> GrowthRecord | None:
        if company_id <= 0:
            raise ValueError("a Core Signal id is a whole number above 0")
        path = COLLECT_PATH.format(company_id=company_id)
        return await self._company(path, {}, "collect", purpose, run_id)

    async def _company(
        self,
        path: str,
        params: dict[str, str],
        kind: CallKind,
        purpose: Purpose,
        run_id: uuid.UUID | None,
    ) -> GrowthRecord | None:
        # A field Core Signal doesn't know (TBC names) would stop every read: each refusal asks
        # once more with fewer, never charged. First without PLAN-V34's details (T5-1), then
        # with the PLAN-V29 fields alone.
        first, *fewer = (
            [*FIELDS, *MORE_FIELDS, *DETAIL_FIELDS],
            [*FIELDS, *MORE_FIELDS],
            [*FIELDS],
        )

        def asking(fields: list[str]) -> _Ask:
            asked: dict[str, str | list[str]] = {**params, "bundle": BUNDLE, "fields": fields}
            return _Ask("GET", path, kind, purpose, run_id, params=asked)

        response = await self._call(asking(first))
        for fields in fewer:
            if response.status_code not in (400, 422):
                break
            log.warning(
                "coresignal_fields_refused", extra={"kind": kind, "status": response.status_code}
            )
            response = await self._call(asking(fields))
        data = self._object(response)
        return None if data is None else read_record(data, details=True)

    async def search_companies(
        self,
        filters: CompanyFilters,
        *,
        purpose: Purpose,
        run_id: uuid.UUID | None = None,
        limit: int = MAX_IDS,
    ) -> list[int]:
        ask = _Ask("POST", SEARCH_FILTER_PATH, "search", purpose, run_id, body=filters.body())
        return await self._ids(ask, limit)

    async def search_companies_dsl(
        self,
        query: Mapping[str, Any],
        *,
        purpose: Purpose,
        run_id: uuid.UUID | None = None,
        limit: int = MAX_IDS,
    ) -> list[int]:
        ask = _Ask("POST", SEARCH_DSL_PATH, "search", purpose, run_id, body=dict(query))
        return await self._ids(ask, limit)

    # --- Job ads ---------------------------------------------------------------------------

    async def search_jobs(
        self,
        query: Mapping[str, Any],
        *,
        purpose: Purpose,
        run_id: uuid.UUID | None = None,
        limit: int = MAX_IDS,
    ) -> list[int]:
        ask = _Ask("POST", JOB_SEARCH_PATH, "job_search", purpose, run_id, body=dict(query))
        return await self._ids(ask, limit)

    async def job_by_id(
        self, job_id: int, *, purpose: Purpose, run_id: uuid.UUID | None = None
    ) -> JobAd | None:
        if job_id <= 0:
            raise ValueError("a Core Signal id is a whole number above 0")
        path = JOB_READ_PATH.format(job_id=job_id)
        ask = _Ask("GET", path, "job_read", purpose, run_id, params={"fields": list(JOB_FIELDS)})
        data = self._object(await self._call(ask))
        return None if data is None else read_job(data)

    # --- The free check --------------------------------------------------------------------

    async def check(self) -> int:
        ask = _Ask(
            "POST",
            SEARCH_FILTER_PATH,
            "search",
            "check",
            None,
            body=CHECK_FILTERS.body(),
            timeout=CHECK_SECONDS,
        )
        response = await self._call(ask, retry=False)  # Health says what went wrong at once
        if response.status_code == 404:
            return 0
        return len(read_ids(self._decoded(response), 1))

    # --- Change alerts (PLAN-V30 T2-5) -------------------------------------------------------

    async def subscribe(
        self, company_ids: Sequence[int], *, url: str, fields: Sequence[str] = WATCHED_FIELDS
    ) -> int:
        ids = sorted({company_id for company_id in company_ids if company_id > 0})
        keys = SUBSCRIBE_KEYS
        for start in range(0, len(ids), MAX_SUBSCRIBE_IDS):
            body = {
                keys["url"]: url,
                keys["ids"]: ids[start : start + MAX_SUBSCRIBE_IDS],
                keys["fields"]: list(fields),
            }
            ask = _Ask("POST", SUBSCRIBE_PATH, "subscribe", "alerts", None, body=body)
            response = await self._call(ask)
            if not 200 <= response.status_code < 300:
                raise _problem(response.status_code)
        return len(ids)

    # --- Get email (PLAN-V34 T5-3) -----------------------------------------------------------

    async def work_email(
        self, *, name: str, website: str | None, person_id: int | None
    ) -> EmailAnswer:
        body = contact_body(name=name, website=website, person_id=person_id)
        # Sent once, never asked again by itself: a 503 may have been charged and is booked at
        # its full price, so a second try could pay twice for one click. A person's click asks
        # again. The person goes in the body, never the address.
        ask = _Ask("POST", CONTACT_PATH, "contact", "contacts", None, body=body)
        response = await self._call(ask, retry=False)
        if response.status_code == 404:  # a person Core Signal doesn't know: not charged
            return EmailAnswer(None, charged=False)
        return EmailAnswer(read_work_email(self._decoded(response)), charged=True)

    # --- One request -----------------------------------------------------------------------

    async def _ids(self, ask: _Ask, limit: int) -> list[int]:
        response = await self._call(ask)
        if response.status_code == 404:  # nothing found, if Core Signal says it so (TBC)
            return []
        return read_ids(self._decoded(response), min(limit, MAX_IDS))

    async def _call(self, ask: _Ask, *, retry: bool = True) -> httpx2.Response:
        """The answer, after one more try for a 429 or a 503 unless `retry` is off. A 503 is
        booked at its full price in case it was charged (TBC with T1-4), so a second try books
        it again: Get email sends once (`work_email`)."""
        response = await self._send(ask)
        if retry and response.status_code in RETRY_ONCE:
            await self._pause(_wait(response))
            response = await self._send(ask)
        return response

    async def _send(self, ask: _Ask) -> httpx2.Response:
        """One request: the month's budget first for a paid one, then its turn in the pace, then
        the request, then its row in the log."""
        price = PRICES[ask.kind]
        ticket = await self._reserve(ask, price) if price else None
        wait = self._pace.turn()
        try:
            if wait > 0:
                await self._pause(wait)
        except asyncio.CancelledError:
            if ticket is not None:  # stopped before it was sent: its credits go back
                stopped = self._note(
                    ask, ticket, self._clock(), time.monotonic(), None, 0, None, NOT_SENT_TITLE
                )
                await asyncio.shield(stopped)
            raise
        at, started = self._clock(), time.monotonic()
        try:
            response = await self._client.request(
                ask.method,
                f"{BASE_URL}{ask.path}",
                params=ask.params,
                json=ask.body,
                headers={"apikey": self._key, "accept": "application/json"},
                timeout=httpx2.USE_CLIENT_DEFAULT if ask.timeout is None else ask.timeout,
            )
        except NEVER_SENT as error:
            # The request never left: nothing was charged.
            await self._note(ask, ticket, at, started, None, 0, None, UNREACHABLE_TITLE)
            raise CoreSignalUnavailable(
                UNREACHABLE_TITLE, "Check the connection, then try again."
            ) from error
        except httpx2.TimeoutException as error:
            # Not asked again: the answer may have been charged, so its credits stay counted.
            await self._note(ask, ticket, at, started, None, price, None, TIMEOUT_TITLE)
            raise CoreSignalTimeout(
                TIMEOUT_TITLE,
                "It didn't answer in time, and it wasn't asked again in case it had charged.",
            ) from error
        except httpx2.HTTPError as error:
            # Lost after it was sent (like a dropped connection): it may have been charged, so
            # its credits stay counted until T1-4 shows what Core Signal charges.
            await self._note(ask, ticket, at, started, None, price, None, UNREACHABLE_TITLE)
            raise CoreSignalUnavailable(
                UNREACHABLE_TITLE,
                "The connection was lost after the request was sent. Try again later.",
                maybe_charged=True,
            ) from error
        status = response.status_code
        left = _credits_left(response)
        # Only a 200 is charged (the docs). A 5xx may have been too: until T1-4 shows what Core
        # Signal charges, its credits stay counted (PLAN-V30 review).
        charged = price if status == 200 or status >= 500 else 0
        failed = None if 200 <= status < 300 or status == 404 else _problem(status).title
        await self._note(ask, ticket, at, started, status, charged, left, failed)
        log.info(
            "coresignal_call",
            extra={
                "kind": ask.kind,
                "purpose": ask.purpose,
                "status": status,
                "credits": charged,
                "credits_left": left,
            },
        )
        if self._listen is not None and ask.kind != "contact":  # a person's email is never heard
            self._hear(ask.kind, response)
        return response

    def _hear(self, kind: CallKind, response: httpx2.Response) -> None:
        """Tells the listener about one answer. A failure there is logged and never stops a call."""
        listen = self._listen
        if listen is None:
            return
        try:
            body: Any = response.json()
        except ValueError:
            body = None
        content_type = response.headers.get("content-type")
        try:
            listen(
                Heard(
                    kind,
                    response.status_code,
                    str(content_type or "") or None,
                    body,
                    _credits_left(response),
                )
            )
        except Exception as error:
            log.warning("coresignal_listener_failed", extra={"reason": type(error).__name__})

    async def _reserve(self, ask: _Ask, price: int) -> int:
        """Room in this month's budget for a paid call, or the reason it isn't sent."""
        try:
            async with asyncio.timeout(BUDGET_SECONDS):
                held = await self._ledger.reserve(ask.kind, ask.purpose, ask.run_id, price)
        except Exception as error:
            log.warning("coresignal_budget_unread", extra={"reason": type(error).__name__})
            raise CoreSignalError(
                "Core Signal's monthly budget couldn't be checked",
                "So nothing was read or paid for. Try again in a minute.",
            ) from error
        if isinstance(held, OverBudget):
            again = held.starts_again
            raise CoreSignalMonthSpent(
                "This month's Core Signal budget is used",
                f"{held.used:,} of its {held.budget:,} credits are used, so nothing was read. "
                f"Paid reads start again on {again.day} {again:%b}.",
            )
        return held

    async def _note(
        self,
        ask: _Ask,
        ticket: int | None,
        at: datetime,
        started: float,
        status: int | None,
        credits: int,
        left: int | None,
        error: str | None,
    ) -> None:
        """Writes the call down. A failure here is logged and never stops the call."""
        call = Call(
            kind=ask.kind,
            purpose=ask.purpose,
            run_id=ask.run_id,
            at=at,
            status=status,
            credits=credits,
            credits_left=left,
            error=error,
            ms=max(0, round((time.monotonic() - started) * 1000)),
        )
        try:
            async with asyncio.timeout(LOG_SECONDS):
                if ticket is None:
                    await self._ledger.record(call)
                else:
                    await self._ledger.finish(ticket, call)
        except Exception as failure:
            log.warning(
                "coresignal_log_failed",
                extra={"kind": ask.kind, "reason": type(failure).__name__},
            )

    @staticmethod
    def _decoded(response: httpx2.Response) -> Any:
        """The answer's JSON, for a 200. Any other status is its error, in plain words."""
        if response.status_code != 200:
            raise _problem(response.status_code)
        try:
            return response.json()
        except ValueError as error:
            raise CoreSignalError(
                "Core Signal sent an answer we couldn't read", "It wasn't JSON."
            ) from error

    @classmethod
    def _object(cls, response: httpx2.Response) -> dict[str, Any] | None:
        """A record, or None for a 404 (one Core Signal doesn't know)."""
        if response.status_code == 404:
            return None
        data = cls._decoded(response)
        if not isinstance(data, dict):
            raise CoreSignalError(
                "Core Signal sent an answer we couldn't read", "It wasn't a JSON object."
            )
        return data


def get_coresignal(
    settings: Settings | None = None,
    *,
    ledger: Ledger | None = None,
    listen: Listener | None = None,
) -> HttpCoreSignal | None:
    """A client for the key in settings, or None when there is no key. Its calls are written in
    `ledger`: by default the database's call log (`core.coresignal_calls`), with this month's
    budget from settings. `listen` hears each answer (the check script only). The caller closes it
    (`async with`)."""
    settings = settings or get_settings()
    secret = settings.coresignal_api_key
    key = secret.get_secret_value().strip() if secret is not None else ""
    if not key:
        return None
    if ledger is None:
        ledger = DbLedger(get_sessionmaker(), monthly_credits=settings.coresignal_monthly_credits)
    return HttpCoreSignal(
        key, ledger=ledger, timeout=settings.coresignal_timeout_seconds, listen=listen
    )
