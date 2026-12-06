"""The Core Signal client (PLAN-V29 T2-3, PLAN-V30 T2-1 and T1-2): what each call sends, what it
makes of the answers, what it costs, its errors, the pace of 5 requests a second, the call log and
the month's budget. No real request is made: the answers come from a fake server in the shape
Core Signal's docs show (tests/core/coresignal_fake.py), and the log is kept in memory."""

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import httpx2
import pytest

from core.config import EDITABLE_KEYS, Settings, get_settings
from core.coresignal.client import (
    BUNDLE,
    CHECK_FILTERS,
    CREDITS_PER_COMPANY,
    JOB_READ_PATH,
    MAX_TRIES,
    PRICES,
    REQUESTS_PER_SECOND,
    CompanyFilters,
    HttpCoreSignal,
    Pace,
    get_coresignal,
)
from core.coresignal.errors import (
    CoreSignalError,
    CoreSignalMonthSpent,
    CoreSignalOutOfCredits,
    CoreSignalTimeout,
    CoreSignalUnavailable,
)
from core.coresignal.ledger import (
    CALL_KINDS,
    PURPOSES,
    CallKind,
    MemoryLedger,
    Purpose,
    month_before,
    month_of,
)
from core.coresignal.record import (
    DETAIL_FIELDS,
    FIELDS,
    JOB_FIELDS,
    MONTHS_KEPT,
    MORE_FIELDS,
    FundingRound,
    GrowthRecord,
    LeaderMove,
    MonthCount,
    Office,
    read_ids,
    read_record,
)
from core.logs import REDACTED, redact
from tests.core.coresignal_fake import (
    KEY,
    NORTHWIND,
    NORTHWIND_ANSWER,
    NORTHWIND_EMAIL,
    NORTHWIND_ID,
    NORTHWIND_PHONE,
    NOT_KEPT_CONTACTS,
    OFFICE_MANAGER_AD,
    PERSON_WORDS,
    SAMPLE_LOGISTICS_ID,
    SAMPLE_MONTHS_ANSWER,
    FakeCoreSignal,
    FakeCoreSignalServer,
    answer_for,
)

Handler = Callable[[httpx2.Request], httpx2.Response | Awaitable[httpx2.Response]]
# Wednesday 2 Dec 2026, 9:00 am in Melbourne (UTC+11).
NOW = datetime(2026, 12, 1, 22, 0, tzinfo=UTC)


class Ticks:
    """A monotonic clock that moves a second each time it is read: the pace never waits."""

    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        self.now += 1.0
        return self.now


def make(
    handler: Handler,
    pauses: list[float] | None = None,
    *,
    ledger: MemoryLedger | None = None,
    pace: Pace | None = None,
) -> HttpCoreSignal:
    async def pause(seconds: float) -> None:
        if pauses is not None:
            pauses.append(seconds)

    transport = httpx2.MockTransport(handler)  # type: ignore[arg-type]
    return HttpCoreSignal(
        KEY,
        ledger=ledger if ledger is not None else MemoryLedger(clock=lambda: NOW),
        client=httpx2.AsyncClient(transport=transport),
        pause=pause,
        pace=pace if pace is not None else Pace(REQUESTS_PER_SECOND, clock=Ticks()),
        clock=lambda: NOW,
    )


def served(
    server: FakeCoreSignalServer,
    pauses: list[float] | None = None,
    *,
    ledger: MemoryLedger | None = None,
) -> HttpCoreSignal:
    return make(server.handler, pauses, ledger=ledger)


def answer(status: int, data: Any = None, **headers: str) -> httpx2.Response:
    named = {name.replace("_", "-"): value for name, value in headers.items()}  # retry_after
    return httpx2.Response(status, json=data if data is not None else {}, headers=named)


def numbers(record: GrowthRecord | None) -> tuple[Any, ...]:
    """The PLAN-V29 numbers of a record."""
    assert record is not None
    return (
        record.name,
        record.website,
        record.country,
        record.headcount_now,
        record.headcount_year_ago,
        record.open_jobs,
    )


NORTHWIND_NUMBERS = ("Northwind Logistics Pty Ltd", NORTHWIND, "Australia", 310, 250, 14)


def rows_of(ledger: MemoryLedger) -> list[tuple[CallKind, Purpose, int | None, int, str | None]]:
    return [(row.kind, row.purpose, row.status, row.credits, row.error) for row in ledger.rows]


# --- What a company read sends --------------------------------------------------------------------


async def test_enrich_sends_the_website_the_bundle_and_only_the_fields_it_reads() -> None:
    server = FakeCoreSignalServer()
    found = await served(server).company_by_website(NORTHWIND, purpose="research")

    assert numbers(found) == NORTHWIND_NUMBERS
    (request,) = server.requests
    assert request.method == "GET"
    assert request.url.host == "api.coresignal.com"
    assert request.url.path == "/cdapi/v2/company_multi_source/enrich"
    assert request.url.params.get_list("website") == [NORTHWIND]
    assert request.url.params.get_list("bundle") == [BUNDLE] == ["growth_signals"]
    assert request.url.params.get_list("fields") == [*FIELDS, *MORE_FIELDS, *DETAIL_FIELDS]
    assert request.headers["apikey"] == KEY
    assert KEY not in str(request.url)  # the key is in a header, never in the address
    assert CREDITS_PER_COMPANY == 14  # the core record (10) and one bundle (4)


def test_no_field_asked_for_is_a_person_a_phone_or_an_email() -> None:
    """PLAN-V34 T5-1 asks for the company's own phone and email (choice 33) and its key
    executives' names (choice 34), and nothing else about a person: no profile, no featured
    employee, no member's details."""
    for name in {*FIELDS, *MORE_FIELDS, *JOB_FIELDS, *DETAIL_FIELDS}:
        assert not any(word in name for word in ("employee_profile", "featured", "member")), name
    for name in {*FIELDS, *MORE_FIELDS, *JOB_FIELDS}:
        assert not any(word in name for word in ("phone", "email")), name
    asked = [name for name in DETAIL_FIELDS if "phone" in name or "email" in name]
    assert asked == ["company_phone_numbers", "company_emails"]  # the company's own only
    assert "description" not in JOB_FIELDS  # a job ad's text can name a recruiter


async def test_collect_reads_a_company_by_core_signals_id_for_14_credits() -> None:
    server, ledger = FakeCoreSignalServer(), MemoryLedger(clock=lambda: NOW)
    run = uuid.uuid4()
    found = await served(server, ledger=ledger).company_by_id(
        NORTHWIND_ID, purpose="tracking", run_id=run
    )

    assert numbers(found) == NORTHWIND_NUMBERS
    (request,) = server.requests
    assert (request.method, request.url.path) == (
        "GET",
        f"/cdapi/v2/company_multi_source/collect/{NORTHWIND_ID}",
    )
    assert request.url.params.get_list("bundle") == ["growth_signals"]
    assert request.url.params.get_list("fields") == [*FIELDS, *MORE_FIELDS, *DETAIL_FIELDS]
    assert rows_of(ledger) == [("collect", "tracking", 200, 14, None)]
    assert ledger.rows[0].run_id == run and ledger.rows[0].credits_left == 2000 - 14
    assert server.charged == 14


async def test_an_id_or_a_website_core_signal_does_not_know_is_none_and_free() -> None:
    server, ledger = FakeCoreSignalServer(), MemoryLedger(clock=lambda: NOW)
    client = served(server, ledger=ledger)
    assert await client.company_by_id(42, purpose="trigger") is None
    assert await client.company_by_website("unknown.example", purpose="research") is None
    assert len(server.requests) == 2 and server.charged == 0
    assert rows_of(ledger) == [
        ("collect", "trigger", 404, 0, None),
        ("enrich", "research", 404, 0, None),
    ]
    with pytest.raises(ValueError, match="above 0"):
        await client.company_by_id(0, purpose="trigger")


async def test_a_refused_field_list_is_asked_once_more_with_the_plan_v29_fields(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A field name Core Signal doesn't know (the names are TBC) mustn't stop every read: the
    400 isn't charged, and the PLAN-V29 numbers still come back."""
    server = FakeCoreSignalServer(refuse_fields=frozenset({"funding_rounds"}))
    ledger = MemoryLedger(clock=lambda: NOW)
    with caplog.at_level(logging.WARNING, logger="core.coresignal.client"):
        found = await served(server, ledger=ledger).company_by_website(
            NORTHWIND, purpose="research"
        )

    assert numbers(found) == NORTHWIND_NUMBERS
    first, second, third = server.requests
    assert first.url.params.get_list("fields") == [*FIELDS, *MORE_FIELDS, *DETAIL_FIELDS]
    assert second.url.params.get_list("fields") == [*FIELDS, *MORE_FIELDS]
    assert third.url.params.get_list("fields") == list(FIELDS)
    assert rows_of(ledger) == [
        ("enrich", "research", 400, 0, "Core Signal didn't accept the request"),
        ("enrich", "research", 400, 0, "Core Signal didn't accept the request"),
        ("enrich", "research", 200, 14, None),
    ]
    assert "coresignal_fields_refused" in caplog.text


async def test_a_refused_detail_field_keeps_the_growth_numbers_and_costs_14() -> None:
    """PLAN-V34 T5-1: the details' names are TBC. A refusal of one of them asks once more
    without the details, never charged, so the PLAN-V30 numbers still come and the read still
    costs 14 credits."""
    server = FakeCoreSignalServer(refuse_fields=frozenset({"key_executives"}))
    ledger = MemoryLedger(clock=lambda: NOW)
    found = await served(server, ledger=ledger).company_by_website(NORTHWIND, purpose="research")

    assert found is not None and found.headcount_au == 280  # a PLAN-V30 number
    first, second = server.requests
    assert first.url.params.get_list("fields") == [*FIELDS, *MORE_FIELDS, *DETAIL_FIELDS]
    assert second.url.params.get_list("fields") == [*FIELDS, *MORE_FIELDS]
    assert [row[3] for row in rows_of(ledger)] == [0, 14] and server.charged == 14


# --- What a company read keeps --------------------------------------------------------------------


def test_the_answer_gives_the_headcount_now_and_12_months_ago_and_the_open_jobs() -> None:
    assert numbers(read_record(NORTHWIND_ANSWER)) == NORTHWIND_NUMBERS


def test_a_read_keeps_the_company_numbers_of_plan_v30() -> None:
    record = read_record(NORTHWIND_ANSWER)

    assert (record.coresignal_id, record.hq_city) == (NORTHWIND_ID, "Melbourne")
    line = record.headcount_by_month
    assert len(line) == 13 and line[0] == MonthCount(month=date(2025, 11, 1), count=250)
    assert line[-1] == MonthCount(month=date(2026, 11, 1), count=310)  # oldest first
    assert (record.headcount_au, record.au_scope) == (280, "australia")
    assert record.headcount_au_by_month == (
        MonthCount(month=date(2025, 11, 1), count=230),
        MonthCount(month=date(2026, 11, 1), count=280),
    )
    assert [item.count for item in record.open_jobs_by_month] == [7, 9, 10, 12, 14]
    assert record.leaders_joined == (
        LeaderMove(title="Chief Operating Officer", on=date(2026, 9, 14)),
    )
    assert record.leaders_left == (LeaderMove(title="Head of Property", on=date(2026, 8, 1)),)
    assert record.offices == (
        Office(city="Melbourne", state="Victoria", country="Australia", hq=True),
        Office(city="Sydney", state="New South Wales", country="Australia", hq=False),
    )
    assert record.funding == (
        FundingRound(
            kind="Series B",
            announced_on=date(2026, 6, 30),
            amount=Decimal("12500000"),
            currency="AUD",
        ),
    )


def test_nothing_about_a_person_is_ever_kept() -> None:
    """The answer has the company's public phone and email, one of its people, and each
    executive's name, id and profile link: none of it is read, and no street either."""
    kept = read_record(NORTHWIND_ANSWER).model_dump(mode="json")
    assert set(kept) == set(GrowthRecord.model_fields) - {"details"}
    text = str(kept)
    for word in (*PERSON_WORDS, "Sample St", "Sample Rd", "Sample Ventures", "member"):
        assert word not in text, word


def test_the_company_read_keeps_its_own_details_and_never_writes_them_out() -> None:
    """PLAN-V34 T5-1 (choices 33 and 34): the industry, description, founded year, size range,
    ownership, main phone, general email, every office and the current senior people (name, job
    title, since when). A person's mobile and own email, a number in the description, a profile
    link and anyone who left are never kept; and a dump (a snapshot) holds none of it."""
    record = read_record(NORTHWIND_ANSWER, details=True)
    details = record.details
    assert details is not None
    assert (details.industry, details.founded_year, details.size_range, details.ownership) == (
        "Freight and logistics",
        2009,
        "201-500 employees",
        "private",
    )
    assert (details.phone, details.email) == (NORTHWIND_PHONE, NORTHWIND_EMAIL)
    assert details.description is not None and "5550" not in details.description
    assert [office.city for office in details.offices] == ["Melbourne", "Sydney"]
    assert [(p.name, p.title, p.since, p.coresignal_id) for p in details.leaders] == [
        ("Alex Example", "Chief Executive Officer", date(2019, 3, 1), 78),
        ("Jo Sample", "Chief Operating Officer", date(2026, 9, 14), 77),
    ]  # Sam Example left, so is not a current leader
    text = str(details.model_dump(mode="json"))
    for word in (*NOT_KEPT_CONTACTS, "network.example", "Sam Example"):
        assert word not in text, word
    # Never written out: a snapshot keeps company numbers only
    assert "details" not in record.model_dump(mode="json")
    assert read_record(NORTHWIND_ANSWER).details is None  # an alert's or a probe's read


@pytest.mark.parametrize(
    ("numbers", "emails", "phone", "email"),
    [
        (["+61 412 345 678"], ["Jo.Sample@x.example"], None, None),  # a person's: never kept
        (
            [{"number": "1300 000 000"}],
            [{"email": "Info@x.example"}],
            "1300 000 000",
            "info@x.example",
        ),
        ("(02) 9000 0000", "enquiries@x.example", "(02) 9000 0000", "enquiries@x.example"),
        ([12345678], ["not an email"], None, None),
        # A mobile written with its trunk 0 or the 00 dialling code is a person's too
        (["+61 (0)4 1234 5678", "(08) 9000 0000"], [], "(08) 9000 0000", None),
        (["0061 412 345 678", "+61 (0)412 345 678"], None, None, None),
        (["+61 (0)8 9000 0000"], None, "+61 (0)8 9000 0000", None),  # a landline is kept
    ],
)
def test_only_a_main_line_and_a_shared_mailbox_are_kept(
    numbers: Any, emails: Any, phone: str | None, email: str | None
) -> None:
    answer = answer_for(NORTHWIND, company_phone_numbers=numbers, company_emails=emails)
    details = read_record(answer, details=True).details
    assert details is not None and (details.phone, details.email) == (phone, email)


def test_australia_falls_back_to_the_region_and_says_so() -> None:
    """Without counts by country, the region Australia and New Zealand stands in, marked."""
    region_months = [
        {
            "date": "2026-11-01",
            "employees_count_breakdown_by_region": {"employees_count_australia_new_zealand": 300},
        },
        {"date": "2026-10-01", "employees_count_australia_new_zealand": 295},
    ]
    record = read_record(
        answer_for(
            NORTHWIND,
            employees_count_by_country=None,
            employees_count_by_country_by_month="odd",
            employees_count_breakdown_by_region_by_month=region_months,
        )
    )
    assert (record.headcount_au, record.au_scope) == (310, "australia_new_zealand")
    assert [item.count for item in record.headcount_au_by_month] == [295, 300]
    neither = read_record(
        answer_for(
            NORTHWIND,
            employees_count_by_country=[{"country": "New Zealand", "employee_count": 30}],
            employees_count_by_country_by_month=[],
            employees_count_breakdown_by_region=None,
        )
    )
    assert (neither.headcount_au, neither.au_scope, neither.headcount_au_by_month) == (
        None,
        None,
        (),
    )


def test_the_counts_by_country_may_come_one_row_a_country_and_month() -> None:
    flat = [
        {"date": "2026-11-01", "country": "AU", "employees_count": 281},
        {"date": "2026-11-01", "country": "NZ", "employees_count": 29},
        {"date": "2026-10-01", "country_name": "Australia", "count": 270},
    ]
    record = read_record(
        answer_for(
            NORTHWIND, employees_count_by_country=[], employees_count_by_country_by_month=flat
        )
    )
    assert (record.headcount_au, record.au_scope) == (281, "australia")
    assert [item.count for item in record.headcount_au_by_month] == [270, 281]


def test_the_monthly_line_keeps_3_years_and_each_month_once() -> None:
    months: list[dict[str, Any]] = []
    year, month = 2026, 11
    for n in range(48):  # 4 years, newest first, as Core Signal sends them
        months.append({"employees_count": 400 - n, "date": f"{year:04d}-{month:02d}-01"})
        year, month = (year, month - 1) if month > 1 else (year - 1, 12)
    months.insert(1, {"employees_count": 1, "date": months[0]["date"]})  # the same month twice
    record = read_record(answer_for(NORTHWIND, employees_count_by_month=months))
    line = record.headcount_by_month
    assert len(line) == MONTHS_KEPT == 36
    assert line[-1].count == 400  # the first count given for a month is kept
    assert [item.month for item in line] == sorted(item.month for item in line)


def test_without_the_yearly_change_the_monthly_counts_give_12_months_ago() -> None:
    """The months are written YYYY-MM here, which the docs' search schema allows."""
    record = read_record(SAMPLE_MONTHS_ANSWER)
    assert (record.headcount_now, record.headcount_year_ago) == (150, 120)


def test_without_the_month_12_months_before_only_the_count_now_is_known() -> None:
    months = [
        {"employees_count": 150, "date": "2026-10-01"},
        {"employees_count": 130, "date": "2026-01-01"},
    ]
    record = read_record(
        answer_for(NORTHWIND, employees_count_change=None, employees_count_by_month=months)
    )
    assert (record.headcount_now, record.headcount_year_ago) == (310, None)  # the core record's


def test_the_two_counts_come_from_one_place_so_they_match() -> None:
    """The yearly change wins over the monthly counts, and the count now is its `current`."""
    record = read_record(
        answer_for(
            NORTHWIND,
            employees_count=999,
            employees_count_change={"current": 300, "change_yearly": 50},
        )
    )
    assert (record.headcount_now, record.headcount_year_ago) == (300, 250)


def test_the_job_ads_now_fall_back_to_the_newest_month() -> None:
    record = read_record(answer_for(NORTHWIND, active_job_postings_count_change=None))
    assert record.open_jobs == 14


@pytest.mark.parametrize(
    "odd",
    [
        {
            "employees_count_change": "310",
            "employees_count_by_month": "many",
            "employees_count": -4,
        },
        {
            "employees_count_change": {"current": True, "change_yearly": "60"},
            "employees_count": None,
        },
        {"employees_count_change": [], "employees_count_by_month": [7, None, {"date": "soon"}]},
        {
            "id": "not a number",
            "key_executive_arrivals": [{"member_full_name": "Jo Sample"}, "x", {"title": 7}],
            "company_locations_full": {"city": "Melbourne"},
            "funding_rounds": [{"amount_raised": "a lot"}, {"amount_raised": -5}, 3],
            "employees_count_breakdown_by_region": ["odd"],
        },
    ],
)
def test_odd_values_are_dropped_not_errors(odd: dict[str, Any]) -> None:
    record = read_record(
        answer_for(
            NORTHWIND,
            active_job_postings_count_change=None,
            active_job_postings_count_by_month=None,
            **odd,
        )
    )
    assert record.open_jobs is None
    assert record.headcount_year_ago is None or record.headcount_year_ago == 250
    assert record.name == "Northwind Logistics Pty Ltd"  # the rest is still read
    if "id" in odd:
        assert (record.coresignal_id, record.leaders_joined, record.offices) == (None, (), ())
        assert record.funding == ()


def test_a_count_from_a_whole_float_is_read_and_a_year_of_shrinking_is_kept() -> None:
    record = read_record(
        answer_for(NORTHWIND, employees_count_change={"current": 200.0, "change_yearly": -50})
    )
    assert (record.headcount_now, record.headcount_year_ago) == (200, 250)


def test_text_is_one_short_line() -> None:
    record = read_record(answer_for(NORTHWIND, company_name="  Northwind\n Logistics " + "x" * 400))
    assert record.name is not None and "\n" not in record.name and len(record.name) <= 200


def test_a_funding_amount_is_exact() -> None:
    rounds = [{"name": "Seed", "announced_date": "2025-02", "amount_raised": 1234567.89}]
    (seed,) = read_record(answer_for(NORTHWIND, funding_rounds=rounds)).funding
    assert seed.amount == Decimal("1234567.89") and seed.announced_on == date(2025, 2, 1)


def test_a_kept_record_comes_back_from_its_json_the_same() -> None:
    record = read_record(NORTHWIND_ANSWER)
    assert GrowthRecord.model_validate(record.model_dump(mode="json")) == record


# --- Searches and job ads -------------------------------------------------------------------------


async def test_a_company_search_sends_its_filters_and_gives_ids_for_free() -> None:
    server, ledger = FakeCoreSignalServer(), MemoryLedger(clock=lambda: NOW)
    filters = CompanyFilters(hq_city="Sydney", hq_country="Australia", employees_count_gte=100)
    run = uuid.uuid4()
    found = await served(server, ledger=ledger).search_companies(
        filters, purpose="trigger", run_id=run
    )

    assert found == [NORTHWIND_ID, SAMPLE_LOGISTICS_ID]
    (request,) = server.requests
    assert (request.method, request.url.path) == (
        "POST",
        "/cdapi/v2/company_multi_source/search/filter",
    )
    assert server.body_of(0) == {
        "hq_city": "Sydney",
        "hq_country": "Australia",
        "employees_count_gte": 100,
    }
    assert rows_of(ledger) == [("search", "trigger", 200, 0, None)]
    assert ledger.rows[0].run_id == run and server.charged == 0


async def test_an_elasticsearch_search_sends_its_query() -> None:
    server, ledger = FakeCoreSignalServer(), MemoryLedger(clock=lambda: NOW)
    query = {"query": {"bool": {"filter": [{"term": {"hq_city": "Sydney"}}]}}}
    found = await served(server, ledger=ledger).search_companies_dsl(
        query, purpose="trigger", limit=1
    )

    assert found == [NORTHWIND_ID]  # cut to the limit
    assert server.requests[0].url.path == "/cdapi/v2/company_multi_source/search/es_dsl"
    assert server.body_of(0) == query
    assert rows_of(ledger) == [("search", "trigger", 200, 0, None)]


async def test_a_job_search_is_free_and_one_job_ad_costs_1_credit() -> None:
    server, ledger = FakeCoreSignalServer(), MemoryLedger(clock=lambda: NOW)
    client = served(server, ledger=ledger)
    query = {"query": {"match": {"title": "office manager"}}}
    ids = await client.search_jobs(query, purpose="trigger")
    ad = await client.job_by_id(ids[0], purpose="trigger")

    assert ids == [OFFICE_MANAGER_AD]
    search, read = server.requests
    assert (search.method, search.url.path) == ("POST", "/cdapi/v2/job_multi_source/search/es_dsl")
    assert server.body_of(0) == query
    assert (read.method, read.url.path) == (
        "GET",
        "/cdapi/v2" + JOB_READ_PATH.format(job_id=OFFICE_MANAGER_AD),
    )
    assert read.url.params.get_list("fields") == list(JOB_FIELDS)
    assert ad is not None
    assert (ad.job_id, ad.title, ad.city, ad.posted_on, ad.company_domain) == (
        OFFICE_MANAGER_AD,
        "Office Manager",
        "Melbourne",
        date(2026, 11, 20),
        NORTHWIND,
    )
    for word in PERSON_WORDS:
        assert word not in str(ad.model_dump())  # its text is never read
    assert rows_of(ledger) == [
        ("job_search", "trigger", 200, 0, None),
        ("job_read", "trigger", 200, 1, None),
    ]
    assert await client.job_by_id(1, purpose="trigger") is None  # not known: free
    assert server.charged == 1


def test_a_searchs_ids_are_whole_numbers_each_once_and_at_most_the_limit() -> None:
    assert read_ids([3, "4", 3, {"id": 5}, None, -1, 2.5, True, {"name": "x"}], 10) == [3, 4, 5]
    assert read_ids([1, 2, 3], 2) == [1, 2]
    assert read_ids([1, 2, 3], 0) == []
    with pytest.raises(CoreSignalError, match="couldn't read"):
        read_ids({"ids": [1]}, 10)


async def test_a_search_with_nothing_found_is_an_empty_list() -> None:
    server = FakeCoreSignalServer(search_ids=[])
    assert await served(server).search_companies(CompanyFilters(), purpose="trigger") == []

    def not_found(request: httpx2.Request) -> httpx2.Response:
        return answer(404, {"detail": "nothing"})

    assert await make(not_found).search_jobs({}, purpose="tracking") == []


# --- The free check ----------------------------------------------------------------------------


async def test_the_free_check_is_one_narrow_search_and_costs_no_credits() -> None:
    server, ledger = FakeCoreSignalServer(), MemoryLedger(clock=lambda: NOW)
    assert await served(server, ledger=ledger).check() == 1

    (request,) = server.requests
    assert request.url.path == "/cdapi/v2/company_multi_source/search/filter"
    assert (
        server.body_of(0)
        == CHECK_FILTERS.body()
        == {
            "hq_city": "Hobart",
            "hq_country": "Australia",
        }
    )
    assert server.charged == 0 and server.balance == 2000  # the fake's count: nothing
    assert rows_of(ledger) == [("search", "check", 200, 0, None)]


async def test_the_fake_counts_no_credits_for_its_check_and_14_for_a_read() -> None:
    fake = FakeCoreSignal()
    assert await fake.check() == 1
    assert fake.credits_used == 0
    await fake.company_by_id(NORTHWIND_ID, purpose="trigger")
    assert fake.credits_used == 14
    assert [(item.kind, item.purpose) for item in fake.asked] == [
        ("search", "check"),
        ("collect", "trigger"),
    ]


@pytest.mark.parametrize("status", [401, 402, 403, 429, 503])
async def test_the_check_is_never_tried_again_and_keeps_the_status(status: int) -> None:
    server = FakeCoreSignalServer(fail=[(status, {"retry-after": "1"})])
    pauses: list[float] = []
    with pytest.raises(CoreSignalError) as caught:
        await served(server, pauses).check()
    assert caught.value.status == status
    assert len(server.requests) == 1 and pauses == []  # Health says what is wrong at once


async def test_a_wrong_key_is_a_401() -> None:
    server = FakeCoreSignalServer()
    client = HttpCoreSignal(
        "not-the-key",
        ledger=MemoryLedger(),
        client=httpx2.AsyncClient(transport=httpx2.MockTransport(server.handler)),
        pace=Pace(REQUESTS_PER_SECOND, clock=Ticks()),
    )
    with pytest.raises(CoreSignalUnavailable, match="refused the key") as caught:
        await client.check()
    assert caught.value.status == 401


# --- What a failure means ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("status", "kind", "words"),
    [
        (401, CoreSignalUnavailable, "check the Core Signal key"),
        (403, CoreSignalUnavailable, "check the plan"),
        (402, CoreSignalOutOfCredits, "credits are used up"),
    ],
)
async def test_each_failure_says_what_to_do_is_asked_once_and_never_repeats_the_key(
    status: int, kind: type[CoreSignalError], words: str
) -> None:
    calls: list[int] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(1)
        return answer(status, {"detail": KEY})

    with pytest.raises(kind) as caught:
        await make(handler, pauses=[]).company_by_website(NORTHWIND, purpose="research")

    assert words in caught.value.detail
    assert caught.value.status == status
    assert KEY not in str(caught.value)
    assert len(calls) == 1  # none of these is tried again


@pytest.mark.parametrize("status", [400, 422])
async def test_a_refused_request_asks_once_more_with_fewer_fields_then_says_so(
    status: int,
) -> None:
    calls: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(request)
        return answer(status, {"detail": KEY})

    with pytest.raises(CoreSignalError, match="refused") as caught:
        await make(handler, pauses=[]).company_by_website(NORTHWIND, purpose="research")

    assert not isinstance(caught.value, CoreSignalUnavailable | CoreSignalTimeout)
    assert KEY not in str(caught.value)
    assert [request.url.params.get_list("fields") for request in calls] == [
        [*FIELDS, *MORE_FIELDS, *DETAIL_FIELDS],
        [*FIELDS, *MORE_FIELDS],
        list(FIELDS),
    ]


async def test_a_429_waits_for_the_time_core_signal_asks_and_tries_once() -> None:
    """Only a 200 is charged, so a 429 is safe to ask again: once, after `Retry-After`."""
    server = FakeCoreSignalServer(fail=[(429, {"retry-after": "2"})])
    pauses: list[float] = []
    ledger = MemoryLedger(clock=lambda: NOW)
    found = await served(server, pauses, ledger=ledger).company_by_website(
        NORTHWIND, purpose="research"
    )

    assert numbers(found) == NORTHWIND_NUMBERS
    assert pauses == [2.0]
    assert rows_of(ledger) == [
        ("enrich", "research", 429, 0, "Too many requests to Core Signal"),
        ("enrich", "research", 200, 14, None),
    ]


async def test_a_second_429_is_too_many_requests() -> None:
    server = FakeCoreSignalServer(fail=[(429, {}), (429, {"retry-after": "120"})])
    pauses: list[float] = []
    with pytest.raises(CoreSignalError, match="Too many requests") as caught:
        await served(server, pauses).search_companies(CompanyFilters(), purpose="trigger")
    assert caught.value.status == 429
    assert len(server.requests) == MAX_TRIES == 2
    assert pauses == [1.0]  # no Retry-After: a second, the limit's own span


async def test_a_busy_core_signal_is_tried_once_more_after_its_wait() -> None:
    server = FakeCoreSignalServer(fail=[(503, {"retry-after": "120"}), (503, {})])
    pauses: list[float] = []
    with pytest.raises(CoreSignalError, match="busy") as caught:
        await served(server, pauses).company_by_id(NORTHWIND_ID, purpose="tracking")
    assert caught.value.status == 503
    assert len(server.requests) == 2
    assert pauses == [10.0]  # a long wait asked for is cut to 10 seconds
    assert server.charged == 0


@pytest.mark.parametrize("status", [500, 502, 504])
async def test_a_server_error_is_never_tried_again_in_case_it_was_charged(status: int) -> None:
    server = FakeCoreSignalServer(fail=[(status, {})])
    with pytest.raises(CoreSignalError, match=f"error {status}"):
        await served(server, []).company_by_website(NORTHWIND, purpose="research")
    assert len(server.requests) == 1


async def test_a_timeout_is_never_asked_again_and_its_credits_stay_counted() -> None:
    """The answer may have been charged, so a slow call is not repeated."""
    calls: list[int] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(1)
        raise httpx2.ReadTimeout("slow", request=request)

    pauses: list[float] = []
    ledger = MemoryLedger(clock=lambda: NOW)
    with pytest.raises(CoreSignalTimeout, match="took too long") as caught:
        await make(handler, pauses, ledger=ledger).company_by_website(NORTHWIND, purpose="research")

    assert len(calls) == 1 and pauses == []
    assert not isinstance(caught.value, CoreSignalUnavailable)
    assert rows_of(ledger) == [("enrich", "research", None, 14, "Core Signal took too long")]


@pytest.mark.parametrize("never", [httpx2.ConnectError, httpx2.ConnectTimeout, httpx2.PoolTimeout])
async def test_no_connection_is_unavailable_and_not_charged(never: type[Exception]) -> None:
    """The request never left this computer: nothing was charged, and nothing is counted."""

    def handler(request: httpx2.Request) -> httpx2.Response:
        raise never("down", request=request)  # type: ignore[call-arg]

    ledger = MemoryLedger(clock=lambda: NOW)
    with pytest.raises(CoreSignalUnavailable, match="can't be reached") as caught:
        await make(handler, ledger=ledger).company_by_website(NORTHWIND, purpose="research")
    assert not caught.value.maybe_charged
    assert rows_of(ledger) == [("enrich", "research", None, 0, "Core Signal can't be reached")]


@pytest.mark.parametrize("lost", [httpx2.ReadError, httpx2.RemoteProtocolError, httpx2.WriteError])
async def test_a_connection_lost_after_sending_keeps_its_credits_counted(
    lost: type[Exception],
) -> None:
    """PLAN-V30's review: the request reached Core Signal, so it may have been charged. Its
    credits stay counted until T1-4 shows what Core Signal really charges."""

    def handler(request: httpx2.Request) -> httpx2.Response:
        raise lost("dropped", request=request)  # type: ignore[call-arg]

    ledger = MemoryLedger(clock=lambda: NOW)
    with pytest.raises(CoreSignalUnavailable, match="can't be reached") as caught:
        await make(handler, ledger=ledger).company_by_website(NORTHWIND, purpose="research")
    assert caught.value.maybe_charged
    assert "lost after the request was sent" in caught.value.detail
    assert rows_of(ledger) == [("enrich", "research", None, 14, "Core Signal can't be reached")]


@pytest.mark.parametrize("status", [500, 502, 504])
async def test_a_server_error_keeps_its_credits_counted(status: int) -> None:
    """The docs say only a 200 is charged; until T1-4 shows it, a 5xx is counted as charged."""
    ledger = MemoryLedger(clock=lambda: NOW)
    server = FakeCoreSignalServer(fail=[(status, {})])
    with pytest.raises(CoreSignalError) as caught:
        await served(server, [], ledger=ledger).company_by_website(NORTHWIND, purpose="research")
    assert caught.value.maybe_charged
    assert [row[3] for row in rows_of(ledger)] == [14]


async def test_a_busy_answer_counts_each_try_and_a_refusal_counts_nothing() -> None:
    ledger = MemoryLedger(clock=lambda: NOW)
    busy = FakeCoreSignalServer(fail=[(503, {}), (503, {})])
    with pytest.raises(CoreSignalError, match="busy") as caught:
        await served(busy, [], ledger=ledger).company_by_id(NORTHWIND_ID, purpose="tracking")
    assert caught.value.maybe_charged
    assert [row[3] for row in rows_of(ledger)] == [14, 14]  # each try may have been charged

    for status in (400, 403, 422):
        refused = MemoryLedger(clock=lambda: NOW)
        server = FakeCoreSignalServer(fail=[(status, {})] * 3)  # each of the three field lists
        with pytest.raises(CoreSignalError) as caught:
            await served(server, [], ledger=refused).company_by_id(NORTHWIND_ID, purpose="research")
        assert not caught.value.maybe_charged
        assert {row[3] for row in rows_of(refused)} == {0}
    unknown = MemoryLedger(clock=lambda: NOW)
    assert (
        await served(FakeCoreSignalServer(), [], ledger=unknown).company_by_website(
            "nobody.example.com", purpose="research"
        )
        is None
    )
    assert [row[3] for row in rows_of(unknown)] == [0]  # a 404 found nothing: not charged


@pytest.mark.parametrize(
    "reply",
    [
        httpx2.Response(200, content=b"not json"),
        httpx2.Response(200, json=[1, 2, 3]),
    ],
)
async def test_an_answer_that_is_not_a_json_object_is_an_error(reply: httpx2.Response) -> None:
    with pytest.raises(CoreSignalError, match="couldn't read"):
        await make(lambda request: reply).company_by_website(NORTHWIND, purpose="research")


# --- 5 requests a second, for the whole backend -------------------------------------------------


def test_the_pace_lets_5_requests_start_in_any_second() -> None:
    now = [100.0]
    pace = Pace(REQUESTS_PER_SECOND, clock=lambda: now[0])
    waits = [pace.turn() for _ in range(11)]  # all asked at the same moment
    starts = [100.0 + wait for wait in waits]
    assert waits[:3] == [0.0, pytest.approx(0.2), pytest.approx(0.4)]
    for start in starts:  # never more than 5 starts in a second
        assert sum(1 for other in starts if start <= other < start + 1.0 - 1e-9) <= 5
    now[0] = 200.0  # after a quiet spell, no wait
    assert pace.turn() == 0.0


async def test_every_client_shares_one_pace() -> None:
    """Two clients at once (two researches) take turns in the same 5 a second."""
    now = [0.0]
    pace = Pace(REQUESTS_PER_SECOND, clock=lambda: now[0])
    server = FakeCoreSignalServer()
    pauses: list[float] = []

    async def pause(seconds: float) -> None:
        pauses.append(seconds)

    def client() -> HttpCoreSignal:
        return HttpCoreSignal(
            KEY,
            ledger=MemoryLedger(),
            client=httpx2.AsyncClient(transport=httpx2.MockTransport(server.handler)),
            pause=pause,
            pace=pace,
        )

    first, second = client(), client()
    await asyncio.gather(
        *(
            one.search_companies(CompanyFilters(), purpose="trigger")
            for one in (first, second, first, second, first, second)
        )
    )
    assert sorted(pauses) == pytest.approx([0.2, 0.4, 0.6, 0.8, 1.0])  # the first goes at once


async def test_a_paid_call_stopped_while_it_waits_its_turn_gives_its_credits_back() -> None:
    """A run stopped while its read waits in the pace: nothing was sent, so nothing is counted."""
    server, ledger = FakeCoreSignalServer(), MemoryLedger(clock=lambda: NOW)
    pace = Pace(REQUESTS_PER_SECOND, clock=lambda: 0.0)
    pace.turn()  # another call took this moment's turn: the next one waits 0.2 seconds
    client = HttpCoreSignal(
        KEY,
        ledger=ledger,
        client=httpx2.AsyncClient(transport=httpx2.MockTransport(server.handler)),
        pace=pace,
        clock=lambda: NOW,
    )
    read = asyncio.create_task(client.company_by_website(NORTHWIND, purpose="research"))
    await asyncio.sleep(0.05)  # it holds its credits and waits for its turn
    assert [row.credits for row in ledger.rows] == [14]
    read.cancel()
    with pytest.raises(asyncio.CancelledError):
        await read
    assert server.requests == []
    assert rows_of(ledger) == [("enrich", "research", None, 0, "Stopped before it was sent")]


def test_one_pace_serves_the_whole_backend() -> None:
    from core.coresignal import client as module

    one = module.get_coresignal(Settings(_env_file=None, coresignal_api_key=KEY))
    two = module.get_coresignal(Settings(_env_file=None, coresignal_api_key=KEY))
    assert one is not None and two is not None
    assert one._pace is two._pace is module.PACE


# --- The log and the month's budget ---------------------------------------------------------------


async def test_every_call_free_or_paid_adds_a_row_with_its_purpose() -> None:
    server, ledger = FakeCoreSignalServer(), MemoryLedger(clock=lambda: NOW)
    client = served(server, ledger=ledger)
    await client.company_by_website(NORTHWIND, purpose="research")
    await client.company_by_id(SAMPLE_LOGISTICS_ID, purpose="trigger")
    await client.search_companies(CompanyFilters(hq_city="Perth"), purpose="trigger")
    await client.search_jobs({}, purpose="tracking")
    await client.job_by_id(OFFICE_MANAGER_AD, purpose="tracking")
    await client.check()

    assert rows_of(ledger) == [
        ("enrich", "research", 200, 14, None),
        ("collect", "trigger", 200, 14, None),
        ("search", "trigger", 200, 0, None),
        ("job_search", "tracking", 200, 0, None),
        ("job_read", "tracking", 200, 1, None),
        ("search", "check", 200, 0, None),
    ]
    assert all(row.done and row.ms is not None and row.at == NOW for row in ledger.rows)
    assert [row.credits_left for row in ledger.rows] == [1986, 1972, None, None, 1971, None]
    assert server.charged == ledger.used(month_of(NOW)) == 29


async def test_a_paid_call_that_would_pass_the_months_budget_is_refused_and_not_sent() -> None:
    server = FakeCoreSignalServer()
    ledger = MemoryLedger(monthly_credits=28, clock=lambda: NOW)
    client = served(server, ledger=ledger)
    await client.company_by_website(NORTHWIND, purpose="research")
    await client.company_by_id(NORTHWIND_ID, purpose="tracking")  # exactly at the limit: sent
    with pytest.raises(CoreSignalMonthSpent) as caught:
        await client.company_by_id(SAMPLE_LOGISTICS_ID, purpose="trigger")

    assert caught.value.title == "This month's Core Signal budget is used"
    assert caught.value.detail == (
        "28 of its 28 credits are used, so nothing was read. Paid reads start again on 1 Jan."
    )
    assert len(server.requests) == 2 and server.charged == 28  # the third was never sent
    assert len(ledger.rows) == 2
    # A free search still goes, and so does a job ad that fits: none does here
    assert await client.search_companies(CompanyFilters(), purpose="trigger") == [
        NORTHWIND_ID,
        SAMPLE_LOGISTICS_ID,
    ]
    with pytest.raises(CoreSignalMonthSpent):
        await client.job_by_id(OFFICE_MANAGER_AD, purpose="trigger")


async def test_a_budget_of_0_sends_no_paid_call_but_searches_still_go() -> None:
    server = FakeCoreSignalServer()
    client = served(server, ledger=MemoryLedger(monthly_credits=0, clock=lambda: NOW))
    with pytest.raises(CoreSignalMonthSpent):
        await client.company_by_website(NORTHWIND, purpose="research")
    assert await client.check() == 1
    assert len(server.requests) == 1


async def test_last_months_credits_dont_count_against_this_month() -> None:
    last = month_before(month_of(NOW))
    ledger = MemoryLedger(monthly_credits=14, clock=lambda: last.start + timedelta(days=3))
    server = FakeCoreSignalServer()
    await served(server, ledger=ledger).company_by_website(NORTHWIND, purpose="research")
    ledger.clock = lambda: NOW
    await served(server, ledger=ledger).company_by_id(NORTHWIND_ID, purpose="tracking")
    assert server.charged == 28


async def test_a_broken_log_never_stops_a_call(caplog: pytest.LogCaptureFixture) -> None:
    """Writing a row down fails: the free call still answers, and it is logged."""
    ledger = MemoryLedger(clock=lambda: NOW, fail=True)
    server = FakeCoreSignalServer()
    with caplog.at_level(logging.WARNING, logger="core.coresignal.client"):
        assert await served(server, ledger=ledger).check() == 1
    assert "coresignal_log_failed" in caplog.text


async def test_a_slow_log_holds_a_call_up_for_at_most_its_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("core.coresignal.client.LOG_SECONDS", 0.05)

    class Slow(MemoryLedger):
        async def record(self, call: Any) -> None:
            await asyncio.sleep(30)

    started = asyncio.get_running_loop().time()
    assert await served(FakeCoreSignalServer(), ledger=Slow(clock=lambda: NOW)).check() == 1
    assert asyncio.get_running_loop().time() - started < 5


async def test_a_paid_call_whose_budget_cant_be_read_is_not_sent() -> None:
    server = FakeCoreSignalServer()
    client = served(server, ledger=MemoryLedger(clock=lambda: NOW, fail=True))
    with pytest.raises(CoreSignalError, match="budget couldn't be checked") as caught:
        await client.company_by_website(NORTHWIND, purpose="research")
    assert not isinstance(caught.value, CoreSignalMonthSpent)
    assert server.requests == []


def test_the_prices_and_the_lists_match_their_types() -> None:
    from typing import get_args

    assert get_args(Purpose) == PURPOSES
    assert PURPOSES == ("research", "trigger", "tracking", "check", "alerts", "contacts")
    assert get_args(CallKind) == CALL_KINDS
    assert set(PRICES) == set(CALL_KINDS)
    paid = {kind for kind, price in PRICES.items() if price}
    assert paid == {"enrich", "collect", "job_read", "contact"}
    assert (PRICES["enrich"], PRICES["collect"], PRICES["job_read"]) == (14, 14, 1)
    assert PRICES["contact"] == 10  # Get email, a person (PLAN-V34 T5-3)


def test_a_month_is_a_melbourne_month() -> None:
    """30 Nov at 2:00 pm UTC is 1 Dec at 1:00 am in Melbourne."""
    december = month_of(datetime(2026, 11, 30, 14, 0, tzinfo=UTC))
    assert (december.first, december.name, december.next_first) == (
        date(2026, 12, 1),
        "2026-12",
        date(2027, 1, 1),
    )
    assert december.start == datetime(2026, 11, 30, 13, 0, tzinfo=UTC)  # Melbourne is UTC+11
    assert month_before(december).first == date(2026, 11, 1)
    july = month_of(datetime(2026, 7, 15, tzinfo=UTC))
    assert july.start == datetime(2026, 6, 30, 14, 0, tzinfo=UTC)  # UTC+10 in winter


# --- The key and the settings ---------------------------------------------------------------------


def test_there_is_no_client_without_a_key() -> None:
    assert get_coresignal(Settings(_env_file=None)) is None
    assert get_coresignal(Settings(_env_file=None, coresignal_api_key="   ")) is None
    assert isinstance(
        get_coresignal(Settings(_env_file=None, coresignal_api_key=KEY)), HttpCoreSignal
    )


def test_the_tests_never_have_a_key() -> None:
    """tests/conftest.py blanks it, whatever engine/.env holds."""
    assert get_coresignal(get_settings()) is None


def test_the_key_is_taken_out_of_every_log_line(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CORESIGNAL_API_KEY", KEY)
    get_settings.cache_clear()
    try:
        assert redact(f"apikey: {KEY}") == f"apikey: {REDACTED}"
    finally:
        get_settings.cache_clear()  # no later test sees the key


def test_the_settings_are_off_and_only_in_the_environment() -> None:
    """No key, 280 credits a run (20 companies at 14), a month's saved copy, a 30-second wait,
    2,000 credits a month (the trial's, TBC) and HubSpot companies kept from Core Signal. Only
    the server's environment changes them. The one on the Settings page is the monthly
    tracking's share of the month (half, TBC, A2; PLAN-V30 T2-3)."""
    assert Settings.model_fields["coresignal_api_key"].default is None
    settings = Settings(_env_file=None)  # the tests' environment blanks the key
    assert get_coresignal(settings) is None
    assert settings.coresignal_max_credits_per_run == 20 * CREDITS_PER_COMPANY == 280
    assert settings.coresignal_details_fresh_days == 30
    assert settings.coresignal_timeout_seconds == 30
    assert settings.coresignal_monthly_credits == 2000
    assert settings.coresignal_hubspot_ok is False
    assert settings.coresignal_tracking_share == 0.5
    assert {key for key in EDITABLE_KEYS if key.startswith("coresignal")} == {
        "coresignal_tracking_share"
    }
