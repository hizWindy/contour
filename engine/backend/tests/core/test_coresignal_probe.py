"""`lead-finder coresignal-check` (PLAN-V30 T1-4): Core Signal's first real answers, checked at
the laptop.

What it proves (with the fake server, the real client and an in-memory call log): the output has
counts and shapes only, never a company's name, website or numbers; nothing is spent without
`--yes`; the check stops at the month's budget; and each guess about Core Signal's real answers
gets a yes or a no. Fast: no database and no network, but for the HubSpot check (integration): a
HubSpot company's website is refused before anything is sent. Made-up companies only.
"""

import logging
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

import httpx2
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder import cli
from core.config import Settings
from core.coresignal import client as coresignal_client
from core.coresignal.client import REQUESTS_PER_SECOND, Heard, HttpCoreSignal, Pace
from core.coresignal.ledger import MemoryLedger
from core.coresignal.probe import (
    MAX_WEBSITES,
    CheckRefused,
    CheckReport,
    balance_words,
    clean_websites,
    keys_of,
    most_credits,
    most_words,
    refuse_hubspot,
    run_check,
    shape_of,
)
from core.db import engine as db_engine
from core.hubspot.models import HubSpotCompany
from core.logs import QUIET
from tests.core.coresignal_fake import (
    KEY,
    NORTHWIND,
    PERSON_WORDS,
    SAMPLE_LOGISTICS,
    FakeCoreSignal,
    FakeCoreSignalServer,
    Ticks,
)

UNKNOWN = "nobody.example.com"
WEBSITES = [NORTHWIND, SAMPLE_LOGISTICS, UNKNOWN]
# What must never be in the output: the websites, the names, the people and the numbers.
NEVER = (
    "northwind",
    "samplelogistics",
    "nobody.example",
    "Sample Logistics",
    "contour-check-",
    "310",
    "250",
    "280",
    *PERSON_WORDS,
)


def client_on(
    server: FakeCoreSignalServer, ledger: MemoryLedger, heard: list[Heard], *, key: str = KEY
) -> HttpCoreSignal:
    return HttpCoreSignal(
        key,
        ledger=ledger,
        client=httpx2.AsyncClient(transport=httpx2.MockTransport(server.handler)),
        pace=Pace(REQUESTS_PER_SECOND, clock=Ticks()),
        listen=heard.append,
    )


async def check(
    server: FakeCoreSignalServer,
    *,
    pay: bool,
    websites: list[str] | None = None,
    budget: int = 2000,
    key: str = KEY,
) -> tuple[CheckReport, MemoryLedger]:
    ledger = MemoryLedger(monthly_credits=budget)
    heard: list[Heard] = []
    async with client_on(server, ledger, heard, key=key) as client:
        report = await run_check(client, heard, WEBSITES if websites is None else websites, pay=pay)
    return report, ledger


def paid_paths(server: FakeCoreSignalServer) -> list[str]:
    return [
        request.url.path
        for request in server.requests
        if request.method == "GET"  # Enrich, Collect and a job ad: every paid call is a GET
    ]


def answers(report: CheckReport) -> dict[str, str]:
    return dict(report.guesses)


def no_secrets_in(text: str) -> None:
    for word in NEVER:
        assert word.casefold() not in text.casefold(), word


# --- Free unless --yes ----------------------------------------------------------------------------


async def test_without_yes_nothing_is_spent_and_no_website_is_sent() -> None:
    server = FakeCoreSignalServer()
    report, ledger = await check(server, pay=False)

    assert server.charged == 0 and report.charged == 0
    assert paid_paths(server) == []  # no company read, no job ad
    assert all(row.credits == 0 and row.purpose == "check" for row in ledger.rows)
    text = report.text()
    assert f"at most {most_credits(3)} credits" in text and most_credits(3) == 43
    assert answers(report)["The Growth Signals bundle answers on this plan"] == (
        "not checked: it needs --yes"
    )
    assert answers(report)["The free check answers within 3 seconds"] == "yes"
    assert answers(report)["A search answers a list of ids"] == "yes: a list of whole numbers"
    no_secrets_in(text)


# --- With --yes: counts and shapes only -----------------------------------------------------------


async def test_with_yes_it_says_counts_and_shapes_only() -> None:
    server = FakeCoreSignalServer()
    report, ledger = await check(server, pay=True)

    # Two companies found (14 each), one unknown and the made-up one free, one job ad (1)
    assert server.charged == report.charged == 29
    assert {row.purpose for row in ledger.rows} == {"check"}
    text = report.text()
    assert "Companies: 3 asked, 2 found, 1 Core Signal doesn't know, 0 failed." in text
    assert "With a headcount in Australia: 1 of 2 found (1 Australia alone" in text
    assert "A 404 looks like: error 404, application/json, an object with the keys detail." in text
    assert (
        "Part employees_count_by_month: in 2 of 2, a list of 13 objects with the keys date, "
        "employees_count." in text
    )
    found = answers(report)
    assert found["The Growth Signals bundle answers on this plan"] == "yes"
    assert found["Every field name asked for is known"] == "yes"
    assert found["The keys inside each part are the ones the reader looks for"] == (
        "yes, for every part seen"
    )
    assert found["A job ad is read at its guessed address"].startswith("yes")
    no_secrets_in(text)


async def test_it_stops_at_the_months_budget() -> None:
    """20 credits of room: the first company (14) is read, the second doesn't fit, and nothing
    after it is asked."""
    server = FakeCoreSignalServer()
    report, ledger = await check(server, pay=True, budget=20)

    assert server.charged == 14 and report.charged == 14
    assert report.stopped is not None
    assert report.stopped.startswith("Stopped before company 2 of 3:")
    assert "This month's Core Signal budget is used" in report.stopped
    assert len(paid_paths(server)) == 1  # no second read, no 404 check, no job ad
    assert sum(row.credits for row in ledger.rows) == 14
    no_secrets_in(report.text())


async def test_a_refused_field_list_says_the_names_are_wrong() -> None:
    server = FakeCoreSignalServer(refuse_fields=frozenset({"key_executive_arrivals"}))
    report, _ = await check(server, pay=True, websites=[NORTHWIND])

    assert answers(report)["Every field name asked for is known"].startswith("no:")
    assert server.charged == 14 + 1  # the second ask, with the older fields, found it
    assert "key_executive_arrivals" in report.text()  # a field's name, never a value


@dataclass
class NoPlan(FakeCoreSignalServer):
    """A plan that can't read companies: every company read is refused (403)."""

    def handler(self, request: httpx2.Request) -> httpx2.Response:
        if request.url.path.endswith("/enrich"):
            self.requests.append(request)
            return httpx2.Response(403, json={"detail": "Not on this plan"})
        return super().handler(request)


async def test_a_plan_that_cant_read_companies_says_no_to_the_bundle() -> None:
    server = NoPlan()
    report, _ = await check(server, pay=True, websites=[NORTHWIND])

    assert answers(report)["The Growth Signals bundle answers on this plan"] == (
        "no: the plan refused the read (error 403)"
    )
    assert "Companies: 1 asked, 0 found, 0 Core Signal doesn't know, 1 failed." in report.text()
    assert server.charged == 1  # the job ad only


@dataclass
class Slow(FakeCoreSignalServer):
    """Every company read times out."""

    def handler(self, request: httpx2.Request) -> httpx2.Response:
        if request.url.path.endswith("/enrich"):
            self.requests.append(request)
            raise httpx2.ReadTimeout("slow", request=request)
        return super().handler(request)


async def test_a_read_that_timed_out_says_its_credits_stay_counted() -> None:
    report, ledger = await check(Slow(), pay=True, websites=[NORTHWIND])

    assert (
        "Company 1: Core Signal took too long. It may have been charged, so its 14 credits stay "
        "counted." in report.text()
    )
    assert [row.credits for row in ledger.rows if row.kind == "enrich"] == [14, 14]  # and the 404
    no_secrets_in(report.text())


async def test_a_wrong_key_stops_after_the_free_check() -> None:
    server = FakeCoreSignalServer()
    report, _ = await check(server, pay=True, key="not-the-key")

    assert report.stopped == "Core Signal refused the key, so nothing else was asked."
    assert len(server.requests) == 1 and server.charged == 0


# --- The websites, the shapes and the listener ----------------------------------------------------


def test_the_websites_are_checked_first_and_never_repeated() -> None:
    assert clean_websites([" https://www.Northwind.com.au/about ", SAMPLE_LOGISTICS]) == [
        NORTHWIND,
        SAMPLE_LOGISTICS,
    ]
    with pytest.raises(CheckRefused, match="at most 5 websites"):
        clean_websites([f"site{index}.example.com" for index in range(MAX_WEBSITES + 1)])
    with pytest.raises(CheckRefused) as refused:
        clean_websites([NORTHWIND, "not a website at all"])
    assert str(refused.value) == "Website 2 isn't a website, like northwind.com.au."


def test_a_shape_never_holds_a_value() -> None:
    assert shape_of([5001234, 5001235]) == "a list of 2 whole numbers"
    assert shape_of([{"id": 1}]) == "a list of 1 object with the keys id"
    assert shape_of({"detail": "Not found"}) == "an object with the keys detail"
    assert shape_of([]) == "an empty list" and shape_of(None) == "no JSON"
    # A key that isn't a field name (a country, a person) is counted, never shown
    assert keys_of({"Australia": 280, "Jo Sample": 1, "employees_count": 3}) == (
        ["employees_count"],
        2,
    )
    assert "Jo Sample" not in shape_of([{"Jo Sample": 1, "date": "2026-11-01"}])


async def test_the_listener_hears_each_answer_and_never_stops_a_call() -> None:
    server = FakeCoreSignalServer()
    heard: list[Heard] = []
    async with client_on(server, MemoryLedger(), heard) as client:
        record = await client.company_by_website(NORTHWIND, purpose="check")
    assert record is not None
    assert [(item.kind, item.status) for item in heard] == [("enrich", 200)]
    assert heard[0].content_type == "application/json" and isinstance(heard[0].body, dict)

    def broken(answer: Heard) -> None:
        raise RuntimeError("a listener bug")

    broke = HttpCoreSignal(
        KEY,
        ledger=MemoryLedger(),
        client=httpx2.AsyncClient(transport=httpx2.MockTransport(server.handler)),
        pace=Pace(REQUESTS_PER_SECOND, clock=Ticks()),
        listen=broken,
    )
    async with broke:
        assert await broke.company_by_website(NORTHWIND, purpose="check") is not None


async def test_no_website_reaches_the_log(caplog: pytest.LogCaptureFixture) -> None:
    """The client's own lines name the kind and the purpose, and setup_logging quiets httpx2,
    whose INFO lines name each address (core.logs.QUIET)."""
    logging.getLogger("httpx2").setLevel(logging.WARNING)  # as setup_logging does
    try:
        with caplog.at_level(logging.INFO):
            await check(FakeCoreSignalServer(), pay=True)
    finally:
        logging.getLogger("httpx2").setLevel(logging.NOTSET)
    assert "coresignal_call" in caplog.text
    no_secrets_in(caplog.text)


# --- The command ----------------------------------------------------------------------------------


@pytest.fixture
def quiet_loggers() -> Iterator[None]:
    """The command sets up the log (core.logs.setup_logging): its quiet levels are put back."""
    levels = {name: logging.getLogger(name).level for name in QUIET}
    yield
    for name, level in levels.items():
        logging.getLogger(name).setLevel(level)


@pytest.mark.usefixtures("quiet_loggers")
def test_the_command_checks_the_websites_before_the_database(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def no_migrate() -> None:
        raise AssertionError("migrated before the websites were checked")

    monkeypatch.setattr(cli, "migrate", no_migrate)
    many = [f"site{index}.example.com" for index in range(6)]
    assert cli.main(["coresignal-check", *many]) == 1
    assert cli.main(["coresignal-check", NORTHWIND, "not a website at all"]) == 1
    said = capsys.readouterr()
    assert "Give at most 5 websites" in said.err and "Website 2 isn't a website" in said.err
    assert "not a website at all" not in said.out + said.err


@pytest.mark.usefixtures("quiet_loggers")
def test_the_command_runs_the_check_quietly_and_asks_before_paying(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    seen: list[Any] = []

    async def fake_check(websites: list[str], pay: bool) -> int:
        seen.append((websites, pay))
        return 0

    monkeypatch.setattr(cli, "migrate", lambda: None)
    monkeypatch.setattr(cli, "_coresignal_check", fake_check)
    assert cli.main(["coresignal-check", "www.Northwind.com.au"]) == 0
    assert cli.main(["coresignal-check", NORTHWIND, "--yes"]) == 0

    assert seen == [([NORTHWIND], False), ([NORTHWIND], True)]
    assert logging.getLogger("httpx2").level == logging.WARNING
    out = capsys.readouterr().out
    assert out.count("at most 15 credits") == 1  # said with --yes only: a website and a job ad
    no_secrets_in(out)


def test_without_a_key_the_command_says_so(capsys: pytest.CaptureFixture[str]) -> None:
    """The tests blank the key: no client, nothing asked, and no database touched."""
    import asyncio

    assert asyncio.run(cli._coresignal_check([], False)) == 1
    assert "CORESIGNAL_API_KEY is not set" in capsys.readouterr().err


# --- PLAN-V30's review: HubSpot companies, the balance, the most it costs ------------------------


def test_the_most_is_71_credits_for_5_reads_and_one_job_ad() -> None:
    assert most_words(MAX_WEBSITES) == "at most 71 credits (5 reads and one job ad)"
    assert most_words(1) == "at most 15 credits (1 read and one job ad)"


def test_a_hubspot_companys_website_is_refused_while_the_switch_is_off() -> None:
    """The one rule (core/coresignal/privacy.py): nothing in our HubSpot copy goes to Core Signal
    while CORESIGNAL_HUBSPOT_OK is off. The words never repeat the website."""
    in_copy = {"samplefreight.com.au": "301"}
    off = Settings(_env_file=None)
    with pytest.raises(CheckRefused) as refused:
        refuse_hubspot([NORTHWIND, "samplefreight.com.au"], in_copy, off)
    said = str(refused.value)
    assert said.startswith("Website 2 is a company in our HubSpot copy")
    assert "samplefreight" not in said
    refuse_hubspot([NORTHWIND], in_copy, off)  # not in HubSpot: fine
    refuse_hubspot(
        ["samplefreight.com.au"], in_copy, Settings(_env_file=None, coresignal_hubspot_ok=True)
    )


def test_the_balance_before_and_after_the_free_part_says_whether_it_was_free() -> None:
    assert balance_words(1840, 1840) == [
        "Core Signal's credits left before the free part: 1,840.",
        "After the free part: 1,840, the same, so the free part was free.",
    ]
    assert balance_words(1840, 1826)[1] == (
        "After the free part: 1,826, 14 fewer, so a free call may have been charged."
    )
    assert balance_words(None, 1840) == [
        "Core Signal's credits left before the free part: not known yet (no answer has said).",
        "After the free part: 1,840.",
    ]
    assert balance_words(1840, None)[1].startswith("After the free part: not said")


async def test_the_report_says_the_balance_around_the_free_part() -> None:
    """The fake's searches say no balance, as the docs suggest (TBC with T1-4)."""
    ledger = MemoryLedger()
    heard: list[Heard] = []
    async with client_on(FakeCoreSignalServer(), ledger, heard) as client:
        report = await run_check(client, heard, [], pay=False, credits_before=1840)
    assert "Core Signal's credits left before the free part: 1,840." in report.lines
    assert any(line.startswith("After the free part: not said") for line in report.lines)
    assert any("at most 1 credits (0 reads and one job ad)" in line for line in report.lines)


@pytest.mark.integration
async def test_the_command_refuses_a_hubspot_company_before_sending_anything(
    session_factory: Any, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    async with session_factory() as session:
        session.add(
            HubSpotCompany(
                hubspot_id="301", name="Sample Freight", source="api", domain="samplefreight.com.au"
            )
        )
        await session.commit()
    server = FakeCoreSignalServer()

    def made(settings: Settings, *, listen: Any = None, **_: Any) -> HttpCoreSignal:
        return client_on(server, MemoryLedger(), [])

    monkeypatch.setattr(
        cli, "get_settings", lambda: Settings(_env_file=None, coresignal_api_key=KEY)
    )
    monkeypatch.setattr("core.coresignal.client.get_coresignal", made)
    assert await cli._coresignal_check(["samplefreight.com.au"], True) == 1
    assert server.requests == []  # refused before anything was sent
    said = capsys.readouterr()
    assert "Website 1 is a company in our HubSpot copy" in said.err
    assert "samplefreight" not in said.out + said.err


# --- The check stops before any call for a HubSpot company's website (integration) ------------


async def northwind_in_our_copy(session: AsyncSession) -> None:
    session.add(
        HubSpotCompany(
            hubspot_id="901", name="Northwind Pty Ltd", domain=NORTHWIND, source="export"
        )
    )
    await session.commit()


class NoDispose:
    """The command disposes the backend's engine when it ends; the test's engine stays open."""

    async def dispose(self) -> None:
        return None


@pytest.mark.integration
async def test_with_yes_a_hubspot_companys_website_stops_the_check_before_any_call(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """The check script asks the one rule before it sends anything: no read, no search, not even
    the free check, and the month's budget isn't read."""
    await northwind_in_our_copy(session)
    fake = FakeCoreSignal()
    monkeypatch.setattr(coresignal_client, "get_coresignal", lambda *args, **kwargs: fake)
    monkeypatch.setattr(db_engine, "get_sessionmaker", lambda: session_factory)
    monkeypatch.setattr(db_engine, "get_engine", NoDispose)

    assert await cli._coresignal_check([SAMPLE_LOGISTICS, NORTHWIND], True) == 1

    assert fake.asked == [] and fake.closed
    said = capsys.readouterr()
    assert "Website 2 is a company in our HubSpot copy" in said.err
    assert "budget" not in said.out and "northwind" not in (said.out + said.err).casefold()
