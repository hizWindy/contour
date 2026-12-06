"""A fake Core Signal, and saved answers in the shape its docs show (PLAN-V29 T2-3, PLAN-V30 T2-1).

The company answers are Enrich or Collect answers (`GET /cdapi/v2/company_multi_source/enrich` or
`.../collect/{id}`), shaped like the docs' Company Record Sample and Growth Signals bundle, read on
30 Nov and 2 Dec 2026. Where the docs don't show a part's own keys (the counts by country, the
executives, the offices, the funding rounds), the samples use the names the parser reads first
(TBC: T1-4 checks the real shape). Northwind's answer also holds what `fields` never asks for
(public phones and emails, and its people) and the names and profile links its executives come
with, to prove none of it is kept. Every company, number and person is made up.

Two fakes:
- `FakeCoreSignal` answers the `CoreSignal` protocol from these through the real parsers, so a
  test sees what the real client would make of the same answer. It counts the credits a real
  account would be charged (`credits_used`) and records every call (`asked`). No network.
- `FakeCoreSignalServer` is Core Signal's API for the real client, through `httpx2.MockTransport`:
  the same paths, prices and `x-credits-remaining` header, and failures on demand.
"""

import json
import re
import uuid
from collections.abc import Collection, Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Final

import httpx2
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.rules import LeadFinderRules
from core.coresignal.client import (
    BASE_URL,
    CREDITS_PER_COMPANY,
    REQUESTS_PER_SECOND,
    SUBSCRIBE_PATH,
    WATCHED_FIELDS,
    CompanyFilters,
    HttpCoreSignal,
    Pace,
)
from core.coresignal.contacts import (
    CONTACT_CREDITS,
    CONTACT_KEYS,
    CONTACT_PATH,
    EmailAnswer,
    WorkEmail,
)
from core.coresignal.errors import CoreSignalError
from core.coresignal.ledger import CallKind, Ledger, Purpose
from core.coresignal.models import CoreSignalCall
from core.coresignal.record import GrowthRecord, JobAd, read_job, read_record

NORTHWIND = "northwind.com.au"
SAMPLE_LOGISTICS = "samplelogistics.com.au"
SAMPLE_HIRING = "samplehiring.com.au"
SAMPLE_MONTHS = "samplemonths.com.au"
NORTHWIND_ID = 5001234
SAMPLE_LOGISTICS_ID = 5001235
OFFICE_MANAGER_AD = 9100001
KEY = "cs-test-key-1234567890abcdef"
# What a person's details look like in the samples: none of it may ever be kept.
PERSON_WORDS = ("Jo Sample", "Sam Example", "network.example", "@", "5550")


def _months(newest: tuple[int, int], counts: list[int], key: str = "employees_count") -> list[Any]:
    """The monthly counts, newest first, as the docs show them: `{employees_count, date}` with a
    `YYYY-MM-DD` date on the 1st of each month."""
    year, month = newest
    out = []
    for count in counts:
        out.append({key: count, "date": f"{year:04d}-{month:02d}-01"})
        year, month = (year, month - 1) if month > 1 else (year - 1, 12)
    return out


def _change(current: int, yearly: int, before: int) -> dict[str, Any]:
    """An `..._change` part as the docs show it, with the monthly and quarterly numbers too."""
    return {
        "current": current,
        "change_monthly": 2,
        "change_monthly_percentage": 1.0,
        "change_quarterly": 5,
        "change_quarterly_percentage": 3.0,
        "change_yearly": yearly,
        "change_yearly_percentage": round(yearly * 100 / before, 2) if before else None,
    }


# Northwind grew from 250 to 310 in 12 months (24%) and has 14 job ads open: fast growth, twice.
# 280 of its people are in Australia (230 a year before). A new COO arrived in September; its
# head of property left in August. Offices in Melbourne (the head office) and Sydney. A Series B
# of A$12.5 million in June.
NORTHWIND_ANSWER: dict[str, Any] = {
    "id": NORTHWIND_ID,
    "company_name": "Northwind Logistics Pty Ltd",
    "website": "https://www.northwind.com.au",
    "website_domain": NORTHWIND,
    "hq_country": "Australia",
    "hq_city": "Melbourne",
    "employees_count": 310,
    "employees_count_change": _change(310, 60, 250),
    "employees_count_by_month": _months(
        (2026, 11), [310, 304, 298, 290, 284, 280, 275, 270, 266, 260, 256, 252, 250]
    ),
    "active_job_postings_count_change": _change(14, 9, 5),
    "active_job_postings_count_by_month": _months(
        (2026, 11), [14, 12, 10, 9, 7], key="active_job_postings_count"
    ),
    "employees_count_by_country": [
        {"country": "Australia", "employee_count": 280},
        {"country": "New Zealand", "employee_count": 30},
    ],
    "employees_count_by_country_by_month": [
        {
            "date": "2026-11-01",
            "employees_count_by_country": [
                {"country": "Australia", "employee_count": 280},
                {"country": "New Zealand", "employee_count": 30},
            ],
        },
        {
            "date": "2025-11-01",
            "employees_count_by_country": [{"country": "Australia", "employee_count": 230}],
        },
    ],
    "employees_count_breakdown_by_region": {
        "employees_count_australia_new_zealand": 310,
        "employees_count_northern_america": 0,
    },
    "key_executive_arrivals": [
        {
            "member_id": 77,
            "member_full_name": "Jo Sample",
            "member_position_title": "Chief Operating Officer",
            "member_professional_network_url": "https://network.example/in/jo-sample",
            "arrival_date": "2026-09-14",
        }
    ],
    "key_executive_departures": [
        {
            "member_full_name": "Sam Example",
            "member_position_title": "Head of Property",
            "departure_date": "2026-08-01",
        }
    ],
    "company_locations_full": [
        {
            "location_address": "Level 4, 1 Sample St, Docklands VIC 3008, Australia",
            "city": "Sydney",
            "state": "New South Wales",
            "country": "Australia",
            "is_primary": 0,
        },
        {
            "location_address": "Level 9, 2 Sample Rd, Melbourne VIC 3000, Australia",
            "city": "Melbourne",
            "state": "Victoria",
            "country": "Australia",
            "is_primary": 1,
        },
    ],
    "funding_rounds": [
        {
            "name": "Series B",
            "announced_date": "2026-06-30",
            "amount_raised": 12500000,
            "amount_raised_currency": "AUD",
            "lead_investors": ["Sample Ventures"],
        }
    ],
    # PLAN-V34 T5-1: the company's own details, asked for since then and kept only in
    # `GrowthRecord.details` (never in a snapshot). A person's mobile and own email are in the
    # lists too, and are never kept: only the main line and the shared mailbox are.
    "industry": "Freight and logistics",
    "description": "Northwind moves freight across Australia. Call (03) 5550 0199 to book.",
    "founded_year": 2009,
    "size_range": "201-500 employees",
    "type": "Privately Held",
    "company_phone_numbers": ["0400 000 000", "(03) 5550 0100"],
    "company_emails": ["jo.sample@northwind.example", "hello@northwind.example"],
    "key_executives": [
        {
            "member_id": 78,
            "member_full_name": "Alex Example",
            "member_position_title": "Chief Executive Officer",
            "member_position_start_date": "2019-03-01",
            "member_professional_network_url": "https://network.example/in/alex-example",
        },
        {
            "member_id": 79,
            "member_full_name": "Sam Example",
            "member_position_title": "Head of Property",
        },
    ],
    # In the record, never asked for, never kept
    "featured_employees": [
        {"id": "fe_1", "full_name": "Jo Sample", "headline": "CEO at Northwind"},
    ],
}
# What Northwind's details keep (PLAN-V34 T5-1): the main line and the shared mailbox only
NORTHWIND_PHONE = "(03) 5550 0100"
NORTHWIND_EMAIL = "hello@northwind.example"
# What they never keep: a person's mobile and own email, and a number in the description
NOT_KEPT_CONTACTS = ("0400 000 000", "jo.sample@northwind.example", "5550 0199")

# Sample Logistics grew 5% (200 to 210) and has 3 job ads open: no sign.
SAMPLE_LOGISTICS_ANSWER: dict[str, Any] = {
    "id": SAMPLE_LOGISTICS_ID,
    "company_name": "Sample Logistics Pty Ltd",
    "website_domain": SAMPLE_LOGISTICS,
    "hq_country": "Australia",
    "employees_count": 210,
    "employees_count_change": _change(210, 10, 200),
    "employees_count_by_month": _months((2026, 11), [210, 208, 205, 200]),
    "active_job_postings_count_change": _change(3, 1, 2),
}

# Sample Hiring stayed at 120 people but has 12 job ads open: the sign from the jobs alone.
SAMPLE_HIRING_ANSWER: dict[str, Any] = {
    "company_name": "Sample Hiring",
    "website_domain": SAMPLE_HIRING,
    "employees_count": 120,
    "employees_count_change": _change(120, 0, 120),
    "active_job_postings_count_change": _change(12, 7, 5),
}

# Sample Months has no yearly change part: 12 months ago comes from the monthly counts, with dates
# written YYYY-MM, which the search schema allows.
SAMPLE_MONTHS_ANSWER: dict[str, Any] = {
    "company_name": "Sample Months",
    "website_domain": SAMPLE_MONTHS,
    "employees_count": 150,
    "employees_count_by_month": [
        {"employees_count": 150, "date": "2026-10"},
        {"employees_count": 140, "date": "2026-04"},
        {"employees_count": 120, "date": "2025-10"},
    ],
}

ANSWERS: dict[str, dict[str, Any]] = {
    NORTHWIND: NORTHWIND_ANSWER,
    SAMPLE_LOGISTICS: SAMPLE_LOGISTICS_ANSWER,
    SAMPLE_HIRING: SAMPLE_HIRING_ANSWER,
    SAMPLE_MONTHS: SAMPLE_MONTHS_ANSWER,
}
COMPANIES: dict[int, dict[str, Any]] = {
    NORTHWIND_ID: NORTHWIND_ANSWER,
    SAMPLE_LOGISTICS_ID: SAMPLE_LOGISTICS_ANSWER,
}

# One job ad: an office manager at Northwind. Its text names a recruiter and holds contact
# details, which are never kept.
OFFICE_MANAGER_ANSWER: dict[str, Any] = {
    "id": OFFICE_MANAGER_AD,
    "title": "Office Manager",
    "city": "Melbourne",
    "country": "Australia",
    "date_posted": "2026-11-20",
    "department": "Administrative",
    "seniority": "Mid-Senior level",
    "company_domain": NORTHWIND,
    "description": "Call Jo Sample on (03) 5550 0101 or jo@northwind.example to apply.",
}
JOB_ADS: dict[int, dict[str, Any]] = {OFFICE_MANAGER_AD: OFFICE_MANAGER_ANSWER}


def answer_for(website: str, **changes: Any) -> dict[str, Any]:
    """A copy of one saved answer, with some fields changed."""
    return {**deepcopy(ANSWERS[website]), **changes}


def growing_answer(
    name: str,
    website: str,
    *,
    newest: tuple[int, int],
    counts: Sequence[int],
    in_australia: tuple[int, int] | None = None,
    jobs: Sequence[int] = (),
) -> dict[str, Any]:
    """A made-up company's answer in the docs' shape: `counts` and `jobs` are one a month, newest
    first, ending in `newest` (year, month); `in_australia` is the headcount in Australia now and
    12 months before. For the e2e fake backend's samples and the tests (PLAN-V30 T1-1)."""
    year, month = newest
    answer: dict[str, Any] = {
        "company_name": name,
        "website_domain": website,
        "hq_country": "Australia",
        "hq_city": "Melbourne",
        "employees_count": counts[0],
        "employees_count_by_month": _months(newest, list(counts)),
    }
    if len(counts) > 12:
        answer["employees_count_change"] = _change(counts[0], counts[0] - counts[12], counts[12])
    if jobs:
        answer["active_job_postings_count_change"] = _change(jobs[0], jobs[0] - jobs[-1], jobs[-1])
        answer["active_job_postings_count_by_month"] = _months(
            newest, list(jobs), key="active_job_postings_count"
        )
    if in_australia is not None:
        now_au, before_au = in_australia
        answer["employees_count_by_country"] = [{"country": "Australia", "employee_count": now_au}]
        answer["employees_count_by_country_by_month"] = [
            {
                "date": f"{y:04d}-{month:02d}-01",
                "employees_count_by_country": [{"country": "Australia", "employee_count": count}],
            }
            for y, count in ((year, now_au), (year - 1, before_au))
        ]
    return answer


@dataclass(frozen=True)
class Asked:
    """One call to `FakeCoreSignal`."""

    kind: CallKind
    purpose: Purpose
    run_id: uuid.UUID | None
    what: str  # the website, the id, or the search's body as JSON


class FakeCoreSignal:
    """Answers like Core Signal, through the real parsers. Records every website asked by
    `company_by_website` in `calls`, and every call of any kind in `asked`.

    - `answers`: the record Core Signal would send, by website; `companies`, by Core Signal's id.
      One not listed is a company Core Signal doesn't know (a 404), which costs nothing.
    - `search_ids` and `job_ids`: what a company search and a job search answer.
    - `failure`: an error to raise on every call, like a timeout; with `failing`, only on
      those kinds of call, like a 502 on the paid reads while the free search answers.
    - `credits_used`: what a real account would be charged: only an answer that finds something.
    """

    def __init__(
        self,
        answers: Mapping[str, dict[str, Any]] | None = None,
        *,
        companies: Mapping[int, dict[str, Any]] | None = None,
        job_ads: Mapping[int, dict[str, Any]] | None = None,
        search_ids: Sequence[int] = (NORTHWIND_ID, SAMPLE_LOGISTICS_ID),
        job_ids: Sequence[int] = (OFFICE_MANAGER_AD,),
        failure: CoreSignalError | None = None,
        failing: Collection[CallKind] | None = None,
        emails: Mapping[int | str, str | None] | None = None,
    ) -> None:
        self.answers = dict(ANSWERS if answers is None else answers)
        # PLAN-V34 T5-3, Get email: by Core Signal's id for the person, else by the name. None
        # is an answer with no email (charged); one not listed is a 404 (free).
        self.emails = dict(emails or {})
        self.companies = dict(COMPANIES if companies is None else companies)
        self.job_ads = dict(JOB_ADS if job_ads is None else job_ads)
        self.search_ids = list(search_ids)
        self.job_ids = list(job_ids)
        self.failure = failure
        self.failing = None if failing is None else frozenset(failing)
        self.calls: list[str] = []
        self.asked: list[Asked] = []
        self.credits_used = 0
        self.subscribed: list[tuple[list[int], str, list[str]]] = []
        self.closed = False

    async def aclose(self) -> None:
        """Like the real client's, for code that closes the client it made."""
        self.closed = True

    def kinds(self) -> list[CallKind]:
        """The kind of every call, in order."""
        return [call.kind for call in self.asked]

    def _ask(self, kind: CallKind, purpose: Purpose, run_id: uuid.UUID | None, what: str) -> None:
        self.asked.append(Asked(kind, purpose, run_id, what))
        if self.failure is not None and (self.failing is None or kind in self.failing):
            raise self.failure

    def _company(self, data: dict[str, Any] | None) -> GrowthRecord | None:
        if data is None:
            return None
        self.credits_used += CREDITS_PER_COMPANY
        return read_record(deepcopy(data), details=True)  # as the real client's company read

    async def company_by_website(
        self, website: str, *, purpose: Purpose, run_id: uuid.UUID | None = None
    ) -> GrowthRecord | None:
        self.calls.append(website)
        self._ask("enrich", purpose, run_id, website)
        return self._company(self.answers.get(website))

    async def company_by_id(
        self, company_id: int, *, purpose: Purpose, run_id: uuid.UUID | None = None
    ) -> GrowthRecord | None:
        self._ask("collect", purpose, run_id, str(company_id))
        return self._company(self.companies.get(company_id))

    async def search_companies(
        self,
        filters: CompanyFilters,
        *,
        purpose: Purpose,
        run_id: uuid.UUID | None = None,
        limit: int = 1000,
    ) -> list[int]:
        self._ask("search", purpose, run_id, json.dumps(filters.body(), sort_keys=True))
        return self.search_ids[:limit]

    async def search_companies_dsl(
        self,
        query: Mapping[str, Any],
        *,
        purpose: Purpose,
        run_id: uuid.UUID | None = None,
        limit: int = 1000,
    ) -> list[int]:
        self._ask("search", purpose, run_id, json.dumps(query, sort_keys=True))
        return self.search_ids[:limit]

    async def search_jobs(
        self,
        query: Mapping[str, Any],
        *,
        purpose: Purpose,
        run_id: uuid.UUID | None = None,
        limit: int = 1000,
    ) -> list[int]:
        self._ask("job_search", purpose, run_id, json.dumps(query, sort_keys=True))
        return self.job_ids[:limit]

    async def job_by_id(
        self, job_id: int, *, purpose: Purpose, run_id: uuid.UUID | None = None
    ) -> JobAd | None:
        self._ask("job_read", purpose, run_id, str(job_id))
        data = self.job_ads.get(job_id)
        if data is None:
            return None
        self.credits_used += 1
        return read_job(deepcopy(data))

    async def check(self) -> int:
        self._ask("search", "check", None, "check")
        return min(1, len(self.search_ids))

    async def work_email(
        self, *, name: str, website: str | None, person_id: int | None
    ) -> EmailAnswer:
        """PLAN-V34 T5-3: the email in `emails`, with a confidence of 95%. An answer costs
        `CONTACT_CREDITS`, found or not, as Core Signal's call log books it."""
        who: int | str = person_id if person_id is not None else name
        self._ask("contact", "contacts", None, f"{who}|{website or ''}")
        if who not in self.emails:
            return EmailAnswer(None, charged=False)
        self.credits_used += CONTACT_CREDITS
        email = self.emails[who]
        return EmailAnswer(None if email is None else WorkEmail(email, "95%"), charged=True)

    async def subscribe(
        self, company_ids: Sequence[int], *, url: str, fields: Sequence[str] = WATCHED_FIELDS
    ) -> int:
        """PLAN-V30 T2-5: records the ids, the address and the fields in `subscribed`."""
        ids = sorted({company_id for company_id in company_ids if company_id > 0})
        self._ask("subscribe", "alerts", None, json.dumps(ids))
        self.subscribed.append((ids, url, list(fields)))
        return len(ids)


@dataclass
class FakeCoreSignalServer:
    """Core Signal's API for the real client, through `httpx2.MockTransport(server.handler)`.

    It answers the paths the client calls: a company by website or by id, the two company
    searches, the job search, and one job ad. A 200 that finds something is charged its price
    and says the balance left (`x-credits-remaining`); a search is free and doesn't say. `fail`
    holds the next answers' statuses (with headers), sent first, one per request.
    `refuse_fields` answers 400 to a read that asks for any of those fields, as Core Signal does
    for a field outside its bundles. A wrong key is a 401. Every request is kept in `requests`."""

    balance: int = 2000
    companies_by_website: dict[str, dict[str, Any]] = field(
        default_factory=lambda: deepcopy(ANSWERS)
    )
    companies_by_id: dict[int, dict[str, Any]] = field(default_factory=lambda: deepcopy(COMPANIES))
    job_ads: dict[int, dict[str, Any]] = field(default_factory=lambda: deepcopy(JOB_ADS))
    search_ids: list[Any] = field(default_factory=lambda: [NORTHWIND_ID, SAMPLE_LOGISTICS_ID])
    job_ids: list[Any] = field(default_factory=lambda: [OFFICE_MANAGER_AD])
    fail: list[tuple[int, dict[str, str]]] = field(default_factory=list)
    refuse_fields: frozenset[str] = frozenset()
    # PLAN-V34 T5-3, Get email: Contact Enrichment's answer by the person's id or name (as text)
    contacts: dict[str, dict[str, Any]] = field(default_factory=dict)
    charged: int = 0
    requests: list[httpx2.Request] = field(default_factory=list)

    def handler(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        if request.headers.get("apikey") != KEY:
            return httpx2.Response(401, json={"detail": "Invalid API key"})
        if self.fail:
            status, headers = self.fail.pop(0)
            return httpx2.Response(status, json={"detail": f"error {status}"}, headers=headers)
        path = str(request.url).removeprefix(BASE_URL).split("?")[0]
        if request.method == "POST":
            return self._search(path, request)
        fields = set(request.url.params.get_list("fields"))
        if fields & self.refuse_fields:
            return httpx2.Response(400, json={"detail": "Unknown field"})
        if path == "/company_multi_source/enrich":
            found = self.companies_by_website.get(request.url.params.get("website", ""))
            return self._paid(CREDITS_PER_COMPANY, found)
        if path.startswith("/company_multi_source/collect/"):
            found = self.companies_by_id.get(int(path.rsplit("/", 1)[1]))
            return self._paid(CREDITS_PER_COMPANY, found)
        if path.startswith("/job_multi_source/collect/"):
            return self._paid(1, self.job_ads.get(int(path.rsplit("/", 1)[1])))
        return httpx2.Response(404, json={"detail": "Not found"})

    def _search(self, path: str, request: httpx2.Request) -> httpx2.Response:
        if path == CONTACT_PATH:
            body = json.loads(request.content)
            who = body.get(CONTACT_KEYS["person"]) or body.get(CONTACT_KEYS["name"])
            return self._paid(CONTACT_CREDITS, self.contacts.get(str(who)))
        if path == SUBSCRIBE_PATH:  # PLAN-V30 T2-5: the shape of its answer is TBC
            return httpx2.Response(200, json={"status": "subscribed"})
        if path in ("/company_multi_source/search/filter", "/company_multi_source/search/es_dsl"):
            return httpx2.Response(200, json=self.search_ids)
        if path == "/job_multi_source/search/es_dsl":
            return httpx2.Response(200, json=self.job_ids)
        return httpx2.Response(404, json={"detail": "Not found"})

    def _paid(self, price: int, data: dict[str, Any] | None) -> httpx2.Response:
        if data is None:
            return httpx2.Response(404, json={"detail": "Not found"})
        self.balance -= price
        self.charged += price
        return httpx2.Response(200, json=data, headers={"x-credits-remaining": str(self.balance)})

    def body_of(self, index: int) -> Any:
        """The JSON body of the request at `index`."""
        return json.loads(self.requests[index].content)


class Ticks:
    """A monotonic clock that moves a second each time it is read, so the pace never waits."""

    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        self.now += 1.0
        return self.now


def real_client(
    server: FakeCoreSignalServer, ledger: Ledger, *, clock: Any = None
) -> HttpCoreSignal:
    """The real client on the fake server, writing its calls in `ledger`. Its pace never waits."""
    return HttpCoreSignal(
        KEY,
        ledger=ledger,
        client=httpx2.AsyncClient(transport=httpx2.MockTransport(server.handler)),
        pace=Pace(REQUESTS_PER_SECOND, clock=Ticks()),
        **({"clock": clock} if clock is not None else {}),
    )


async def all_calls(factory: async_sessionmaker[AsyncSession]) -> list[CoreSignalCall]:
    """Every row of the call log, oldest first."""
    async with factory() as db:
        return list(await db.scalars(select(CoreSignalCall).order_by(CoreSignalCall.id)))


async def add_call(
    factory: async_sessionmaker[AsyncSession],
    at: datetime,
    purpose: str,
    credits: int,
    **more: Any,
) -> None:
    """One finished call in the log, as if Core Signal had answered 200 (or `status`)."""
    kind = more.pop("kind", "collect" if credits else "search")
    status = more.pop("status", 200)
    async with factory() as db:
        db.add(
            CoreSignalCall(
                at=at, purpose=purpose, kind=kind, credits=credits, status=status, ms=900, **more
            )
        )
        await db.commit()


def rules_with_coresignal(rules: LeadFinderRules, **number_changes: Any) -> LeadFinderRules:
    """The rules with `core_signal` listed in `size.growth_sources` but not in `trigger_sources`,
    and any change to `size.growth_numbers`, like `open_jobs=20`."""
    size = rules.criteria.size
    numbers = size.growth_numbers.model_copy(update=number_changes)
    changed = size.model_copy(update={"growth_sources": ["core_signal"], "growth_numbers": numbers})
    criteria = rules.criteria.model_copy(update={"size": changed, "trigger_sources": []})
    return rules.model_copy(update={"criteria": criteria})


def rules_with_trigger(rules: LeadFinderRules, **search_changes: Any) -> LeadFinderRules:
    """The rules with Core Signal listed as a growth source and as a trigger (PLAN-V30 T2-2), and
    any change to the search's words (`queries.core_signal`), like `growth_filter=True`."""
    base = rules_with_coresignal(rules)
    criteria = base.criteria.model_copy(update={"trigger_sources": ["core_signal"]})
    words = base.queries.core_signal.model_copy(update=search_changes)
    queries = base.queries.model_copy(update={"core_signal": words})
    return base.model_copy(update={"criteria": criteria, "queries": queries})


def rules_without_coresignal(rules: LeadFinderRules) -> LeadFinderRules:
    """The rules with Core Signal listed nowhere: `size.growth_sources` and `trigger_sources`
    empty, as criteria.yaml had them until Al-khair switched Core Signal on (4 Dec 2026)."""
    size = rules.criteria.size.model_copy(update={"growth_sources": []})
    criteria = rules.criteria.model_copy(update={"size": size, "trigger_sources": []})
    return rules.model_copy(update={"criteria": criteria})


GROWING: Final = (130, 128, 125, 123, 120, 118, 115, 113, 110, 108, 105, 103, 100)  # up 30%
FLAT: Final = (100,) * 13  # no change in 12 months, and no job ads: no growth


def site_of(name: str) -> str:
    """The website the fake Claude gives a company's research (tests/lead_finder/samples.py), so
    a company's Core Signal record and its card agree."""
    return (re.sub(r"[^a-z0-9]+", "", name.casefold())[:30] or "company") + ".com.au"


def company_answer(
    company_id: int,
    name: str,
    *,
    counts: Sequence[int] = GROWING,
    city: str = "Sydney",
    website: str | None = None,
    **more: Any,
) -> dict[str, Any]:
    """A made-up company's Collect answer, by Core Signal's id, with its head office in `city`
    and its headcount by month (newest first): growing 30% by default (PLAN-V30 T2-2)."""
    answer = growing_answer(name, website or site_of(name), newest=(2026, 11), counts=counts)
    return {**answer, "id": company_id, "hq_city": city, **more}
