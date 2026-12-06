"""The search report (PLAN-V34 T2-4, choice 19): `engine searches report` and the Lead Finder's
part of it (`search_report.py`). Made-up runs, companies and deals only. Free: no request leaves.

- Pure: what a slice id, a skip reason and a page's address say, then the counts and the text from
  made-up runs.
- On the test database: the same counts read from the tables (test set, reset and older runs left
  out), and the command itself.
"""

import asyncio
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any, Final

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from apps.lead_finder.app import APP as LEAD_FINDER
from apps.lead_finder.coresignal_trigger import NO_GROWTH, known_words
from apps.lead_finder.rules import load_rules
from apps.lead_finder.search_report import (
    ANOTHER,
    HEADINGS,
    NO_SEARCH,
    OLDER,
    UNMATCHED,
    Gathered,
    LeadSeen,
    LeftOut,
    Report,
    Request,
    SliceEvent,
    build,
    is_australian,
    key_of_slice,
    reason_words,
    render,
    search_report,
)
from apps.lead_finder.steps.choose import IN_HUBSPOT_REASON, OVER_LIMIT_REASON, PAST_STAGE_REASON
from apps.lead_finder.steps.discover import LINK_NOT_READ
from apps.lead_finder.steps.plan import job_id_of_slice
from apps.lead_finder.testing import MODE as TESTSET
from core import cli
from core.apps import load_apps
from core.db.engine import get_engine, get_sessionmaker
from core.runs.models import Run, RunEvent
from core.searches.models import SearchLog
from core.searches.report import DAYS_MAX
from core.searches.report import search_report as whole_report
from tests.conftest import TEST_TABLES
from tests.lead_finder.factories import make_lead

RULES = load_rules()
NOW: Final = datetime(2026, 12, 6, 1, 0, tzinfo=UTC)  # 6 Dec, 12 pm in Melbourne
RUN_A: Final = uuid.UUID("00000000-0000-4000-8000-00000000000a")
RUN_B: Final = uuid.UUID("00000000-0000-4000-8000-00000000000b")
DEAL: Final = "Sample Secret Deal"  # a HubSpot deal's name, inside a skip reason
NAMES: Final = ("Sample Grid Co", "Sample Raise Co", DEAL, "Sample Odd Co")
AU_PAGE: Final = "https://www.news.example.com.au/story"
OTHER_PAGE: Final = "https://news.example.com/story"


def web(sign: str, place: str, industry: str | None = None) -> dict[str, Any]:
    return {"source": "web", "sign": sign, "industry": industry, "place": place, "job_id": "j"}


# --- Pure ----------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("slice_id", "key"),
    [
        ("perth:fast_growth", ("sign", "fast_growth", "perth")),
        ("perth:fast_growth:sweep3", ("sign", "fast_growth", "perth")),  # every sweep, one row
        ("gold-coast:industry:defence", ("industry", "defence", "gold-coast")),
        ("australia:capital_raise", ("sign", "capital_raise", "australia")),
        ("perth", None),
        ("", None),
    ],
)
def test_a_slice_id_says_its_sign_or_industry_and_place(
    slice_id: str, key: tuple[str, str, str] | None
) -> None:
    assert key_of_slice(slice_id) == key


@pytest.mark.parametrize(
    ("reason", "words"),
    [
        (IN_HUBSPOT_REASON, IN_HUBSPOT_REASON),  # the code's own words show as they are
        (OVER_LIMIT_REASON, OVER_LIMIT_REASON),
        (PAST_STAGE_REASON, PAST_STAGE_REASON),
        (LINK_NOT_READ, LINK_NOT_READ),
        (NO_GROWTH, NO_GROWTH),
        (f"Open deal in HubSpot: {DEAL}", "an open deal in HubSpot"),  # never the deal's name
        (
            "Deal dissolved 2026-05-01. Wait until 2026-11-01, unless a new trigger",
            "a deal dissolved too recently",
        ),
        ("older than 30 days", "older than the run's look-back"),
        (
            "researched 1 day ago (memory is fresh for 30 days)",
            "researched recently (memory is fresh)",
        ),
        (
            "already rejected on 2026-10-01, and nothing newer was found",
            "already sent or rejected, and nothing newer was found",
        ),
        (known_words(30), "found by Core Signal, but already a recent lead"),
        ("The run reached its limit of US$5.00", "the run's cost limit is reached"),
        ("Claude's daily limit is reached", "Claude's daily limit is reached"),
        (f"{DEAL} looked odd", ANOTHER),  # anything else: never as written
        (f"older than 30 days {DEAL}", ANOTHER),  # a pattern matches the whole reason only
    ],
)
def test_a_reason_shows_only_in_the_codes_own_words(reason: str, words: str) -> None:
    assert reason_words(reason) == words


@pytest.mark.parametrize(
    ("url", "australian"),
    [
        (AU_PAGE, True),
        ("https://example.gov.au/", True),
        ("HTTPS://EXAMPLE.COM.AU./x", True),
        (OTHER_PAGE, False),  # not sure: an Australian company's page can end in .com
        ("https://news.example.com/au", False),
        ("https://au.example.com", False),
        ("not a link", False),
        ("http://[::1", False),  # an address Python can't read
    ],
)
def test_a_page_is_from_australia_when_its_address_ends_in_au(url: str, australian: bool) -> None:
    assert is_australian(url) is australian


def request(run_id: uuid.UUID, slice_id: str | None, cost: str, *pages: str) -> Request:
    job = job_id_of_slice(run_id, slice_id) if slice_id else uuid.uuid4()
    return Request(run_id=run_id, job_id=job, cost_usd=Decimal(cost), pages=pages)


def made_up() -> Gathered:
    """Two runs. Run A searched fast_growth in Perth (two sweeps) and the industry defence there;
    run B the sign capital_raise for all of Australia, and fast_growth in Adelaide, whose search
    failed after its answer. One request's run has no saved events."""
    slices = [
        SliceEvent(RUN_A, "perth:fast_growth"),
        SliceEvent(RUN_A, "perth:fast_growth", found=3),
        SliceEvent(RUN_A, "perth:fast_growth:sweep2"),
        SliceEvent(RUN_A, "perth:fast_growth:sweep2", found=1),
        SliceEvent(RUN_A, "perth:industry:defence"),
        SliceEvent(RUN_A, "perth:industry:defence", found=2),
        SliceEvent(RUN_B, "australia:capital_raise"),
        SliceEvent(RUN_B, "australia:capital_raise", found=4),
        SliceEvent(RUN_B, "adelaide:fast_growth"),  # started, then failed: no slice_done
    ]
    requests = [
        request(RUN_A, "perth:fast_growth", "0.30", AU_PAGE, AU_PAGE, OTHER_PAGE),
        request(RUN_A, "perth:fast_growth:sweep2", "0.20", OTHER_PAGE),
        request(RUN_A, "perth:industry:defence", "0.25", AU_PAGE),
        request(RUN_B, "australia:capital_raise", "0.40", OTHER_PAGE, OTHER_PAGE),
        request(RUN_B, "adelaide:fast_growth", "0.10"),
        request(RUN_B, None, "0.05", AU_PAGE),  # its slice is unknown
    ]
    leads = [
        LeadSeen("pass", "web", web("fast_growth", "Perth")),
        LeadSeen("director_review", "web", web("fast_growth", "Perth")),
        LeadSeen("watch", "web", web("fast_growth", "Perth")),
        LeadSeen("director_review", "web", web("fast_growth", "Perth", industry="defence")),
        LeadSeen("drop", "web", web("capital_raise", "Australia")),
        LeadSeen("pass", "web", {"source": "property_daily", "sign": "lease_ending"}),
        LeadSeen("watch", "web", {"source": "newsletter", "sign": "fast_growth"}),
        LeadSeen("pass", "web", None),  # from before leads kept what found them
        LeadSeen("director_review", "hubspot", None),  # the watchlist's
        LeadSeen("pass", "web", {"what": "not a found_by"}),  # can't be read: not known
    ]
    left_out = [
        LeftOut(IN_HUBSPOT_REASON, 12),
        LeftOut(f"Open deal in HubSpot: {DEAL}", 1),
        LeftOut(f"Open deal in HubSpot: {DEAL} and another", 1),
        LeftOut("older than 30 days", 1),
        LeftOut("older than 14 days", 2),
        LeftOut("Sample Odd Co said so", 1),
    ]
    return Gathered(runs=2, requests=requests, slices=slices, leads=leads, left_out=left_out)


def rows_of(report: Report) -> list[tuple[str, str, int, int, int, Decimal, Decimal | None]]:
    return [
        (row.what, row.place, row.requests, row.found, row.good, row.cost_usd, row.per_good_lead)
        for row in report.rows
    ]


def test_made_up_runs_give_the_right_counts_best_first() -> None:
    report = build(made_up(), RULES)
    assert rows_of(report) == [
        # With good leads, by cost per good lead (a tie: A to Z)
        ("Defence", "Perth", 1, 2, 1, Decimal("0.25"), Decimal("0.25")),
        ("Fast growth", "Perth", 2, 4, 2, Decimal("0.50"), Decimal("0.25")),  # both sweeps
        # Then none, by cost: the weakest last
        ("Fast growth", "Adelaide", 1, 0, 0, Decimal("0.10"), None),
        ("Capital raise", "Australia", 1, 4, 0, Decimal("0.40"), None),
        (UNMATCHED, "-", 1, 0, 0, Decimal("0.05"), None),
    ]
    pages = [(row.pages, row.au_pages) for row in report.rows]
    assert pages == [(1, 1), (4, 2), (0, 0), (2, 0), (1, 1)]
    total = report.total
    assert (total.requests, total.found, total.good) == (6, 10, 3)
    assert (total.cost_usd, total.per_good_lead) == (Decimal("1.30"), Decimal("0.43"))
    assert (total.pages, total.au_pages) == (8, 4)
    assert [(s.what, s.researched, s.good) for s in report.sources] == [
        (OLDER, 2, 2),
        ("Newsletters", 1, 0),
        ("Property Daily", 1, 1),
        (NO_SEARCH, 1, 1),
    ]
    assert report.left_out == [
        (IN_HUBSPOT_REASON, 12),
        ("older than the run's look-back", 3),
        ("an open deal in HubSpot", 2),
        (ANOTHER, 1),
    ]


def test_the_text_has_the_headings_and_counts_and_never_a_name() -> None:
    shown = render(build(made_up(), RULES))
    lines = shown.splitlines()
    assert lines[0] == (
        "Lead Finder: 2 runs (test set runs and reset runs are left out). Counts only, no names."
    )
    heading = next(line for line in lines if line.startswith("Sign or industry"))
    assert [word for word in HEADINGS if word in heading] == list(HEADINGS)
    assert any(
        line.split() == ["Defence", "Perth", "1", "2", "1", "US$0.25", "US$0.25", "100%"]
        for line in lines
    )
    assert any(
        line.split() == ["Capital", "raise", "Australia", "1", "4", "0", "US$0.40", "-", "0%"]
        for line in lines
    )
    assert any(
        line.split() == ["All", "searches", "6", "10", "3", "US$1.30", "US$0.43", "50%"]
        for line in lines
    )
    assert (
        "Pages from Australia: 50% of the 8 pages the searches read end in .au. "
        "The rest are not sure." in lines
    )
    assert "  Already in HubSpot: 12" in lines
    assert "  An open deal in HubSpot: 2" in lines
    assert "  Another reason: 1" in lines
    for name in NAMES:
        assert name not in shown


def test_no_runs_says_so_in_one_line() -> None:
    assert render(build(Gathered(runs=0), RULES)) == (
        "Lead Finder: 0 runs (test set runs and reset runs are left out). Counts only, no names."
    )


def test_a_run_with_no_search_says_so_and_still_counts_the_left_out() -> None:
    gathered = Gathered(
        runs=1,
        leads=[LeadSeen("pass", "hubspot", None)],
        left_out=[LeftOut(IN_HUBSPOT_REASON, 2)],
    )
    lines = render(build(gathered, RULES)).splitlines()
    assert "No searches of the web in these runs." in lines
    assert "  Already in HubSpot: 2" in lines
    assert not any(line.startswith("Sign or industry") for line in lines)


def test_the_lead_finder_gives_its_part_to_the_core() -> None:
    assert LEAD_FINDER.search_report is search_report


async def test_no_project_that_searches_says_so() -> None:
    def no_session() -> Any:
        raise AssertionError("nothing to read")

    shown = await whole_report(no_session, [], 30, NOW)  # type: ignore[arg-type]
    assert shown == (
        "The search report: the last 30 days, since 6 Nov 2026 (Melbourne time). It reads our own "
        "tables only, so it's free.\n\nNo project searches the web, so there is nothing to report."
    )


def test_the_command_takes_the_days_and_prints_the_report(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    asked: list[int] = []

    async def report(days: int) -> str:
        asked.append(days)
        return f"report of {days} days"

    monkeypatch.setattr(cli, "_searches_report", report)
    assert cli.main(["searches", "report"]) == 0
    assert cli.main(["searches", "report", "--days", "7"]) == 0
    assert asked == [30, 7]
    assert capsys.readouterr().out == "report of 30 days\nreport of 7 days\n"
    for days in ("0", str(DAYS_MAX + 1), "soon"):
        with pytest.raises(SystemExit):
            cli.main(["searches", "report", "--days", days])
    with pytest.raises(SystemExit):
        cli.main(["searches"])  # it needs `report`
    assert asked == [30, 7]


# --- On the test database ------------------------------------------------------------------------


def a_run(mode: str = "discovery", days_ago: float = 2, **values: Any) -> Run:
    return Run(app="lead_finder", mode=mode, created_at=NOW - timedelta(days=days_ago), **values)


def events(run: Run, *items: tuple[str, dict[str, Any]]) -> list[RunEvent]:
    return [
        RunEvent(run_id=run.id, seq=seq, type=kind, data=data)
        for seq, (kind, data) in enumerate(items, start=1)
    ]


def searched(run: Run, slice_id: str, cost: str, *pages: str) -> SearchLog:
    return SearchLog(
        app="lead_finder",
        step="discover",
        run_id=run.id,
        job_id=job_id_of_slice(run.id, slice_id),
        subject="Perth: fast growth",
        model="claude-opus-5-5",
        cost_usd=Decimal(cost),
        answer_ok=True,
        sources=[{"url": page, "title": "A news page", "page_age": None} for page in pages],
        created_at=NOW - timedelta(days=2),
    )


def counted(run: Run, kind: str = "perth:fast_growth") -> list[Any]:
    """One search in Perth that found 2 companies, 1 company left out, and 2 leads: one good."""
    return [
        *events(
            run,
            ("slice_started", {"slice_id": kind, "label": "Perth: fast growth"}),
            (
                "slice_done",
                {"slice_id": kind, "label": "x", "found": 2, "cost_usd": "0.3", "searches": 3},
            ),
            ("company_skipped", {"name": "1 company", "reason": IN_HUBSPOT_REASON, "count": 1}),
        ),
        searched(run, kind, "0.30", AU_PAGE, OTHER_PAGE),
        make_lead(
            "Sample Grid Co",
            run_id=run.id,
            origin="web",
            result="pass",
            found_by=web("fast_growth", "Perth"),
        ),
        make_lead(
            "Sample Raise Co",
            run_id=run.id,
            origin="web",
            result="watch",
            found_by=web("fast_growth", "Perth"),
        ),
    ]


async def a_month_of_runs(session: AsyncSession) -> None:
    """One run that counts, one deleted run (counted, but its deleted lead isn't), and three that
    don't: the test set's, a reset one, and one from 40 days ago."""
    kept, deleted = a_run(), a_run(deleted_at=NOW - timedelta(days=1))
    test_set, reset = a_run(TESTSET), a_run(reset_at=NOW - timedelta(days=1))
    older = a_run(days_ago=40)
    session.add_all([kept, deleted, test_set, reset, older])
    await session.flush()
    for run in (kept, test_set, reset, older):
        session.add_all(counted(run))
    session.add_all(counted(deleted)[:-2])  # its search, without its leads
    session.add(
        make_lead(
            "Sample Gone Co",
            run_id=deleted.id,
            origin="web",
            result="pass",
            found_by=web("fast_growth", "Perth"),
            deleted_at=NOW,
        )
    )
    session.add(
        make_lead(
            "Sample Test Co",
            run_id=kept.id,
            origin="web",
            result="pass",
            found_by=web("fast_growth", "Perth"),
            is_test=True,
        )
    )
    await session.commit()


def table_line(shown: str, first: str) -> list[str]:
    return next(line.split() for line in shown.splitlines() if line.startswith(first))


@pytest.mark.integration
async def test_the_report_reads_the_months_runs_from_the_test_database(
    session: AsyncSession, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    await a_month_of_runs(session)
    specs = load_apps(["lead_finder"])

    shown = await whole_report(session_factory, specs, 30, NOW)
    assert shown.startswith("The search report: the last 30 days, since 6 Nov 2026")
    assert "Lead Finder: 2 runs (test set runs and reset runs are left out)." in shown
    # Two searches (the kept run's and the deleted run's), 4 companies, 1 good lead (the kept
    # run's: the deleted lead and the test lead don't count)
    assert table_line(shown, "Fast growth") == [
        "Fast",
        "growth",
        "Perth",
        "2",
        "4",
        "1",
        "US$0.60",
        "US$0.60",
        "50%",
    ]
    assert "  Already in HubSpot: 2" in shown.splitlines()
    for name in ("Sample Grid Co", "Sample Raise Co", "Sample Gone Co", "Sample Test Co"):
        assert name not in shown

    longer = await whole_report(session_factory, specs, 60, NOW)  # the older run too
    assert "Lead Finder: 3 runs" in longer
    assert table_line(longer, "Fast growth")[3:6] == ["3", "6", "2"]


@pytest.fixture
def fresh_engine() -> Iterator[None]:
    """The command builds its own engine, in its own event loop: none is kept from a test before."""
    get_sessionmaker.cache_clear()
    get_engine.cache_clear()
    yield
    get_sessionmaker.cache_clear()
    get_engine.cache_clear()


@pytest.mark.integration
def test_the_command_prints_the_report_from_the_test_database(
    database_url: str, fresh_engine: None, capsys: pytest.CaptureFixture[str]
) -> None:
    async def seed() -> None:
        engine = create_async_engine(database_url)
        try:
            async with engine.begin() as connection:
                await connection.execute(text(f"TRUNCATE {', '.join(TEST_TABLES)}"))
            async with async_sessionmaker(engine, expire_on_commit=False)() as session:
                run = Run(app="lead_finder", mode="discovery")  # made now: in the last 7 days
                session.add(run)
                await session.flush()
                session.add_all(counted(run))
                await session.commit()
        finally:
            await engine.dispose()

    asyncio.run(seed())
    assert cli.main(["searches", "report", "--days", "7"]) == 0
    shown = capsys.readouterr().out
    assert "the last 7 days" in shown
    assert "Lead Finder: 1 run (test set runs and reset runs are left out)." in shown
    assert table_line(shown, "Fast growth")[3:6] == ["1", "2", "1"]
    assert "Sample Grid Co" not in shown
