"""The Core Signal client (PLAN-V29 T2-3): what it sends, what it makes of the answers, its
errors, and that a timeout is never asked again. No real request is made: the answers are saved
samples in the shape Core Signal's docs show (tests/core/coresignal_fake.py)."""

from collections.abc import Awaitable, Callable
from dataclasses import asdict
from typing import Any

import httpx2
import pytest

from core.config import EDITABLE_KEYS, Settings, get_settings
from core.coresignal.client import (
    BUNDLE,
    CREDITS_PER_COMPANY,
    FIELDS,
    MAX_TRIES,
    CoreSignalError,
    CoreSignalOutOfCredits,
    CoreSignalTimeout,
    CoreSignalUnavailable,
    GrowthRecord,
    HttpCoreSignal,
    get_coresignal,
    read_record,
)
from core.logs import REDACTED, redact
from tests.core.coresignal_fake import (
    NORTHWIND,
    NORTHWIND_ANSWER,
    SAMPLE_MONTHS_ANSWER,
    answer_for,
)

KEY = "cs-test-key-1234567890abcdef"
Handler = Callable[[httpx2.Request], httpx2.Response | Awaitable[httpx2.Response]]


def make(handler: Handler, pauses: list[float] | None = None) -> HttpCoreSignal:
    async def pause(seconds: float) -> None:
        if pauses is not None:
            pauses.append(seconds)

    transport = httpx2.MockTransport(handler)  # type: ignore[arg-type]
    return HttpCoreSignal(KEY, client=httpx2.AsyncClient(transport=transport), pause=pause)


def answer(status: int, data: Any = None, **headers: str) -> httpx2.Response:
    named = {name.replace("_", "-"): value for name, value in headers.items()}  # retry_after
    return httpx2.Response(status, json=data if data is not None else {}, headers=named)


NORTHWIND_RECORD = GrowthRecord(
    name="Northwind Logistics Pty Ltd",
    website=NORTHWIND,
    country="Australia",
    headcount_now=310,
    headcount_year_ago=250,
    open_jobs=14,
)


# --- What it sends --------------------------------------------------------------------------------


async def test_enrich_sends_the_website_the_bundle_and_only_the_fields_it_reads() -> None:
    seen: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return answer(200, NORTHWIND_ANSWER, x_credits_remaining="9986")

    found = await make(handler).company_by_website(NORTHWIND)

    assert found == NORTHWIND_RECORD
    (request,) = seen
    assert request.method == "GET"
    assert request.url.host == "api.coresignal.com"
    assert request.url.path == "/cdapi/v2/company_multi_source/enrich"
    assert request.url.params.get_list("website") == [NORTHWIND]
    assert request.url.params.get_list("bundle") == [BUNDLE] == ["growth_signals"]
    assert request.url.params.get_list("fields") == list(FIELDS)
    # Never a field of a person, a phone or an email
    assert not {"company_phone_numbers", "company_emails", "featured_employees"} & set(FIELDS)
    assert request.headers["apikey"] == KEY
    assert KEY not in str(request.url)  # the key is in a header, never in the address
    assert CREDITS_PER_COMPANY == 14  # the core record (10) and one bundle (4)


# --- What it reads --------------------------------------------------------------------------------


def test_the_answer_gives_the_headcount_now_and_12_months_ago_and_the_open_jobs() -> None:
    assert read_record(NORTHWIND_ANSWER) == NORTHWIND_RECORD


def test_nothing_else_in_the_record_is_kept() -> None:
    """The answer has the company's public phone and email and one of its people: none of it is
    read, even if Core Signal sent them despite `fields`."""
    record = read_record(NORTHWIND_ANSWER)
    kept = asdict(record)
    assert set(kept) == {
        "name",
        "website",
        "country",
        "headcount_now",
        "headcount_year_ago",
        "open_jobs",
    }
    text = " ".join(str(value) for value in kept.values())
    assert "@" not in text and "5550" not in text and "Jo Sample" not in text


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
    ],
)
def test_odd_values_are_dropped_not_errors(odd: dict[str, Any]) -> None:
    record = read_record(answer_for(NORTHWIND, active_job_postings_count_change=None, **odd))
    assert record.open_jobs is None
    assert record.headcount_year_ago is None or record.headcount_year_ago == 250
    assert record.name == "Northwind Logistics Pty Ltd"  # the rest is still read


def test_a_count_from_a_whole_float_is_read_and_a_year_of_shrinking_is_kept() -> None:
    record = read_record(
        answer_for(NORTHWIND, employees_count_change={"current": 200.0, "change_yearly": -50})
    )
    assert (record.headcount_now, record.headcount_year_ago) == (200, 250)


def test_text_is_one_short_line() -> None:
    record = read_record(answer_for(NORTHWIND, company_name="  Northwind\n Logistics " + "x" * 400))
    assert record.name is not None and "\n" not in record.name and len(record.name) <= 200


# --- What a failure means -------------------------------------------------------------------------


async def test_a_website_core_signal_does_not_know_is_none_and_is_asked_once() -> None:
    calls: list[int] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(1)
        return answer(404, {"detail": "Not found"})

    assert await make(handler).company_by_website("unknown.example") is None
    assert len(calls) == 1


@pytest.mark.parametrize(
    ("status", "kind", "words"),
    [
        (401, CoreSignalUnavailable, "check the Core Signal key"),
        (403, CoreSignalUnavailable, "check the plan"),
        (402, CoreSignalOutOfCredits, "credits are used up"),
        (400, CoreSignalError, "refused"),
        (422, CoreSignalError, "refused"),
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
        await make(handler, pauses=[]).company_by_website(NORTHWIND)

    assert words in caught.value.detail
    assert KEY not in str(caught.value)
    assert len(calls) == 1  # none of these is tried again
    if kind is CoreSignalError:
        assert not isinstance(caught.value, CoreSignalUnavailable | CoreSignalTimeout)


async def test_a_busy_answer_is_tried_again_after_the_wait_core_signal_asks_for() -> None:
    """Only a 200 is charged, so a 429 or a server error is safe to ask again."""
    replies = [
        answer(429, retry_after="2"),
        answer(503, retry_after="1"),
        answer(200, NORTHWIND_ANSWER),
    ]
    pauses: list[float] = []

    found = await make(lambda request: replies.pop(0), pauses).company_by_website(NORTHWIND)

    assert found == NORTHWIND_RECORD
    assert pauses == [2.0, 1.0]


async def test_it_gives_up_after_three_tries() -> None:
    calls: list[int] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(1)
        return answer(503, retry_after="120")

    pauses: list[float] = []
    with pytest.raises(CoreSignalError, match="error 503"):
        await make(handler, pauses).company_by_website(NORTHWIND)
    assert len(calls) == MAX_TRIES == 3
    assert pauses == [10.0, 10.0]  # a long wait asked for is cut to 10 seconds


async def test_a_timeout_is_never_asked_again() -> None:
    """The answer may have been charged, so a slow call is not repeated."""
    calls: list[int] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(1)
        raise httpx2.ReadTimeout("slow", request=request)

    pauses: list[float] = []
    with pytest.raises(CoreSignalTimeout, match="took too long") as caught:
        await make(handler, pauses).company_by_website(NORTHWIND)

    assert len(calls) == 1 and pauses == []
    assert not isinstance(caught.value, CoreSignalUnavailable)


async def test_no_connection_is_unavailable() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("down", request=request)

    with pytest.raises(CoreSignalUnavailable, match="can't be reached"):
        await make(handler).company_by_website(NORTHWIND)


@pytest.mark.parametrize(
    "reply",
    [
        httpx2.Response(200, content=b"not json"),
        httpx2.Response(200, json=[1, 2, 3]),
    ],
)
async def test_an_answer_that_is_not_a_json_object_is_an_error(reply: httpx2.Response) -> None:
    with pytest.raises(CoreSignalError, match="couldn't read"):
        await make(lambda request: reply).company_by_website(NORTHWIND)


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
    """No key, 280 credits a run (20 companies at 14), a month's saved copy, a 30-second wait.
    None of them is on the Settings page: only the server's environment changes them."""
    assert Settings.model_fields["coresignal_api_key"].default is None
    settings = Settings(_env_file=None)  # the tests' environment blanks the key
    assert get_coresignal(settings) is None
    assert settings.coresignal_max_credits_per_run == 20 * CREDITS_PER_COMPANY == 280
    assert settings.coresignal_details_fresh_days == 30
    assert settings.coresignal_timeout_seconds == 30
    assert not {key for key in EDITABLE_KEYS if key.startswith("coresignal")}
