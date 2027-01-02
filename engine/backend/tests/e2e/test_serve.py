"""The fake backend's parts: the sample world, the Claude it uses, the Signal Hire sample, the
Research tab's sample reports (PLAN-V29 T3-3) and the Deals tab's made-up deals (T5-5).

The whole fake backend (a run through the sample world over HTTP) is in
tests/lead_finder/test_flow.py.
"""

import os
from collections.abc import Iterator
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.deals import service
from apps.companies.deals.checks import MELBOURNE
from apps.companies.deals.gaps import UP_TO_DATE
from apps.companies.deals.models import DealReview
from apps.companies.deals.review import ReviewRunner
from apps.companies.deals.schemas import DealOut
from apps.companies.deals.visibility import DealAccess
from apps.companies.research import reports as research_reports
from apps.companies.research import store as research_store
from apps.companies.research.keys import Company
from core.abn.client import get_abn_lookup
from core.api.app import create_app
from core.api.deps import claude_dependency
from core.company_leads import CompanyReport
from core.config import Settings, get_settings
from core.coresignal.changes import recent_moves
from core.coresignal.client import get_coresignal
from core.hubspot.check import DEALS_WRITE_SCOPE
from core.hubspot.matching import forget_loaded_copy
from core.hubspot.models import HubSpotCall, HubSpotContact, HubSpotMeeting, HubSpotOffice
from core.memory.embedder import get_embedder
from core.signalhire.client import get_signalhire
from tests.e2e.samples import (
    FAILED_REPORT,
    GROWTH_FAILED,
    GROWTH_FULL,
    GROWTH_NONE,
    OLDER_REPORT,
    REPORT_AGE_DAYS,
    SAMPLE_CALLS,
    SAMPLE_COMPANIES,
    SAMPLE_DEALS,
    SAMPLE_MEETINGS,
    SAMPLE_MOVES,
    SAMPLE_PEOPLE,
    SAMPLE_SITES,
    SIGNALHIRE_SAMPLE,
    add_hubspot_growth,
    add_sample_deals,
    fresh_report,
    research_growth_samples,
    research_signalhire_sample,
    sample_reports,
)
from tests.e2e.serve import (
    DEMO_EMAIL,
    DEMO_USERNAME,
    DEMO_WORDS,
    E2E_ENV_NAMES,
    WIPED_TABLES,
    build_app,
    demo_password,
    fake_claude,
    fake_hubspot,
    sample_world,
    use_e2e_database,
)
from tests.lead_finder.factories import FakeEmbedder

TODAY = date(2026, 10, 26)
NOW = datetime(2026, 11, 30, 1, tzinfo=UTC)


@pytest.fixture
def settings_restored(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """`use_e2e_database` changes the environment. Put every name it touches back after the test."""
    for name in E2E_ENV_NAMES:
        monkeypatch.setenv(name, "set before the test")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()  # so no later test sees the e2e settings


def test_every_company_found_is_a_sample_found_this_week() -> None:
    scenario, company_facts = sample_world(TODAY)
    found = [company for companies in scenario.values() for company in companies]

    assert found and all(company.name.startswith("Sample ") for company in found)
    assert {company.date for company in found} == {"2026-10-23"}
    assert set(company_facts) <= {company.name for company in found}
    assert {city for _, city in scenario} == {"Melbourne", "Adelaide", "Perth"}


def test_runs_and_the_research_route_use_the_fake_claude() -> None:
    claude = fake_claude(TODAY, delay_seconds=0)
    app = build_app(claude)

    assert app.state.claude_provider() is claude
    assert app.dependency_overrides[claude_dependency]() is claude
    # Reporting's AI helpers have a fake of their own in front of it (PLAN-V35 T5-7).
    from apps.dashboards.note_runner import claude_of

    assert claude_of(app) is app.state.report_claude_provider()
    assert claude_of(app)._inner is claude  # type: ignore[attr-defined]


@pytest.mark.usefixtures("settings_restored")
def test_no_key_for_a_real_service_survives_into_the_fake_backend() -> None:
    """Whatever engine/.env holds, a run on the fake backend reaches neither Claude nor Signal
    Hire, nor Core Signal (PLAN-V29 T2-3), nor ABN Lookup (PLAN-V34 T6-2)."""
    use_e2e_database()

    assert os.environ["ANTHROPIC_API_KEY"] == ""
    assert os.environ["SIGNALHIRE_API_KEY"] == ""
    assert get_signalhire(get_settings()) is None  # so no client can be made, even if it is on
    assert os.environ["CORESIGNAL_API_KEY"] == ""
    assert get_coresignal(get_settings()) is None
    assert os.environ["ABN_LOOKUP_GUID"] == ""
    assert get_abn_lookup(get_settings()) is None


@pytest.mark.integration
async def test_the_signalhire_sample_shows_details_people_and_a_staff_conflict(
    session: AsyncSession,
) -> None:
    card = await research_signalhire_sample(session, get_embedder(), TODAY)

    assert card.company == SIGNALHIRE_SAMPLE
    assert card.facts.staff_in_city.value == 570  # 285 people on file x 2: the main source wins
    assert card.from_signalhire == [
        "Staff in Melbourne: about 570, from Signal Hire (285 people on file x 2, TBC)."
    ]
    staff = next(entry for entry in card.fact_sources if entry.fact == "staff_in_city")
    assert [(other.source, other.value) for other in staff.others] == [("claude", "250")]
    assert staff.conflict is not None  # 570 against 250: more than 2 times apart
    assert card.signalhire_company is not None
    assert card.signalhire_company.offices[0].head_office is True
    assert len(card.signalhire_people) == 2 and len(card.facts.decision_makers) == 1
    assert card.result == "pass" and card.problems == [] and card.dropped == []


# --- The Deals tab's made-up deals (PLAN-V29 T5-5) --------------------------------------------


@pytest.mark.integration
async def test_the_deals_tab_has_a_red_an_amber_and_a_green_made_up_deal(
    session: AsyncSession,
) -> None:
    deals = await add_sample_deals(session, TODAY)
    again = await add_sample_deals(session, TODAY)  # each start writes them afresh

    async def listed(**sort: Any) -> list[tuple[str, str]]:
        page = await service.deal_list(
            session,
            DealAccess.of(None),  # sign-in is off in the fake backend
            owner="me",
            rating=None,
            q=None,
            limit=50,
            offset=0,
            settings=Settings(_env_file=None),
            now=datetime.combine(TODAY, time(9, 0), tzinfo=MELBOURNE),
            **sort,
        )
        assert {row.company_name for row in page.items} == {name for _, name in SAMPLE_COMPANIES}
        return [(row.deal_id, row.rating) for row in page.items]

    assert deals == again == list(SAMPLE_DEALS)
    red, amber, green = zip(SAMPLE_DEALS, ("red", "amber", "green"), strict=True)
    assert await listed() == [amber, green, red]  # newest first: 3, 30 and 120 days ago
    assert await listed(sort="rating") == [red, amber, green]
    reviews = (await session.scalars(select(DealReview))).all()
    assert {review.hubspot_deal_id for review in reviews} == {SAMPLE_DEALS[1]}
    assert {review.status for review in reviews} == {"ready"}
    assert "companies.deal_reviews" in WIPED_TABLES
    hubspot = fake_hubspot()
    assert set(SAMPLE_DEALS) <= set(hubspot.deals) and DEALS_WRITE_SCOPE in hubspot.scopes


@pytest.mark.integration
async def test_the_made_up_deals_have_what_the_deal_check_reads(
    session: AsyncSession, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    """PLAN-V40: field ages, calls and meetings with dates counted back from today, and a review
    of the amber deal in the new form, so every part of the deal check has something to show."""
    await add_sample_deals(session, TODAY)
    await add_sample_deals(session, TODAY)  # each start writes them afresh: one of each row
    claude = fake_claude(TODAY, delay_seconds=0)
    runner = ReviewRunner(sessions=session_factory, claude=lambda: claude)
    app = create_app()

    async def page(deal_id: str) -> DealOut:
        return await service.deal_page(
            session,
            DealAccess.of(None),  # sign-in is off in the fake backend
            deal_id,
            owner="everyone",
            rating=None,
            q=None,
            app=app,
            settings=Settings(_env_file=None),
            runner=runner,
            now=datetime.combine(TODAY, time(9, 0), tzinfo=MELBOURNE),
        )

    def flags(deal: DealOut) -> set[str]:
        return {check.id for check in deal.checks if check.state == "flag"}

    def gaps(deal: DealOut) -> list[tuple[str, str]]:
        return [(gap.kind, gap.field) for gap in deal.gaps.items]

    red, amber, green = [await page(deal_id) for deal_id in SAMPLE_DEALS]
    assert [deal.deal.rating for deal in (red, amber, green)] == ["red", "amber", "green"]
    assert not any(deal.checks_verdict.thin for deal in (red, amber, green))  # each has a call

    # Red: one person on one call 40 days ago, a cancelled meeting, and an old deal overview.
    assert {"no_meeting", "one_person"} <= flags(red)
    assert red.checks_verdict.word == "off_track" and len(red.checks_verdict.reasons) == 3
    assert gaps(red) == [
        ("missing", "next_step"),
        ("missing", "decision_maker_tagged"),
        ("not_updated", "deal_overview"),
    ]
    assert red.gaps.items[2].days == 100 and red.review is None
    assert red.gaps.task is not None and red.gaps.task.owner == "Sam Example"
    assert (red.scores.admin.band, red.scores.engagement.band) == ("weak", "weak")

    # Amber: the lease ends before the close date, and the review is in PLAN-V40's form.
    assert flags(amber) == {"incumbent_or_competitor", "close_after_lease"}
    assert amber.review is not None and amber.review.status == "ready"
    body = amber.review.review
    assert body is not None and body.verdict is not None
    assert (body.verdict.word, body.verdict.from_checks, body.verdict.thin) == (
        amber.checks_verdict.word,
        False,
        False,
    )
    assert len(body.reasons) == 3 and len(body.ask_owner) == 3 and body.where_it_stands == []
    assert body.based_on == "Based on 2 calls, 1 meeting and HubSpot."
    assert [line.field for line in body.doesnt_match] == ["close_date"]
    assert gaps(amber) == [("missing", "deal_overview"), ("doesnt_match", "close_date")]
    known = {source.id for source in amber.review.sources}
    lines = [*body.reasons, *body.doesnt_match, *body.ask_owner, *body.ask_next]
    cited = [body.verdict.sources, *(line.sources for line in lines)]
    assert all(sources and set(sources) <= known for sources in cited)
    assert (amber.scores.admin.band, amber.scores.engagement.band) == ("strong", "strong")

    # Green: nothing to fix, two meetings, two people and a senior one.
    assert flags(green) == set() and green.checks_verdict.reasons == []
    assert (gaps(green), green.gaps.sentence, green.gaps.task) == ([], UP_TO_DATE, None)
    assert green.scores.engagement.value == 100

    # A name and a job title only, and no row twice.
    people = (await session.scalars(select(HubSpotContact))).all()
    assert sorted(person.hubspot_id for person in people) == [row[0] for row in SAMPLE_PEOPLE]
    assert all(
        (person.email, person.phone, person.mobile) == (None, None, None) and person.job_title
        for person in people
    )
    assert await session.scalar(select(func.count()).select_from(HubSpotCall)) == len(SAMPLE_CALLS)
    assert await session.scalar(select(func.count()).select_from(HubSpotMeeting)) == len(
        SAMPLE_MEETINGS
    )
    assert await session.scalar(select(func.count()).select_from(HubSpotOffice)) == 1


# --- Sign-in in the fake backend (PLAN-V6 B4) -------------------------------------------------


@pytest.mark.usefixtures("settings_restored")
def test_sign_in_is_off_in_the_fake_backend_whatever_the_environment_says(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AUTH_REQUIRED", "true")  # as if engine/.env had it on
    monkeypatch.setenv("SESSION_COOKIE_SECURE", "true")
    use_e2e_database()
    settings = get_settings()
    assert (settings.auth_required, settings.session_cookie_secure) == (False, False)


@pytest.mark.usefixtures("settings_restored")
def test_the_auth_option_turns_sign_in_on_and_never_secure() -> None:
    use_e2e_database(auth=True)
    settings = get_settings()
    assert (settings.auth_required, settings.session_cookie_secure) == (True, False)


def test_the_sign_in_tables_are_wiped_on_every_start() -> None:
    assert {"core.audit_log", "core.sessions", "core.users"} <= set(WIPED_TABLES)


def test_the_demo_password_is_new_each_time_and_passes_the_rules() -> None:
    from core.auth.passwords import check_rules

    passwords = {demo_password() for _ in range(40)}
    assert len(passwords) > 30  # random, not fixed
    for password in passwords:
        assert check_rules(password, email=DEMO_EMAIL, username=DEMO_USERNAME) == [], password
        assert all(word in DEMO_WORDS for word in password.split("-"))


# --- The Research tab's sample reports (PLAN-V29 T3-3) ----------------------------------------


def test_the_sample_reports_are_made_up_and_wiped_on_every_start() -> None:
    rows = sample_reports(NOW)

    assert [row.company_name for row in rows] == [OLDER_REPORT, FAILED_REPORT]
    assert all(row.company_name.startswith("Sample ") for row in rows)
    assert "companies.research_reports" in WIPED_TABLES
    assert all(row.made_by is None and row.run_id is None for row in rows)  # sign-in is off


def test_the_sample_reports_hold_the_table_s_checks() -> None:
    """What `ResearchReport`'s constraints ask, in Python: a finished report has its body, a
    failed one its words, both an end, a cost and a key."""
    for row in sample_reports(NOW):
        assert (row.status == "done") == (row.report is not None), row.company_name
        assert (row.status == "failed") == (row.error is not None), row.company_name
        assert row.finished_at is not None and row.created_at < row.finished_at
        assert row.cost_usd >= 0 and row.company_key.strip() and row.name_key


def test_one_sample_report_is_older_than_a_report_stays_fresh() -> None:
    older, failed = sample_reports(NOW)
    reuse_days = 30  # research_reuse_days' default (TBC)

    assert older.finished_at is not None
    assert NOW - older.finished_at == timedelta(days=REPORT_AGE_DAYS) > timedelta(days=reuse_days)
    body = CompanyReport.model_validate(older.report)
    assert (body.result, body.tier, body.score) == (older.result, older.tier, older.score)
    assert body.facts and body.signs and body.why_now and body.findings
    assert all(fact.source_url for fact in body.facts)
    assert any(not sign.checked for sign in body.signs)  # the "not checked" mark shows
    assert failed.error == (
        "The research didn't finish. Claude's daily limit is reached. Try again later."
    )


@pytest.mark.integration
async def test_the_sample_reports_save_and_read_as_the_tab_reads_them(
    session: AsyncSession,
) -> None:
    """The three reports save under the table's real checks, and the list reads them newest
    first: the failed one (a day ago), Sample Headcount's own (fresh, from its lead, three days
    ago), then the older one (45 days ago)."""
    await research_signalhire_sample(session, FakeEmbedder(), TODAY)  # no model download
    fresh = await fresh_report(session, NOW)
    assert fresh is not None
    session.add_all([fresh, *sample_reports(NOW)])
    await session.commit()

    total, found = await research_store.page(session, makers=None, q="", limit=25, offset=0)
    assert total == 3
    rows = [company.newest for company in found]  # three companies, each tried once
    assert [company.tries for company in found] == [1, 1, 1]
    assert [row.company_name for row, _ in rows] == [
        FAILED_REPORT,
        SIGNALHIRE_SAMPLE,
        OLDER_REPORT,
    ]
    shown = [research_reports.is_fresh(row, NOW, 30) for row, _ in rows]
    assert shown == [False, True, False]
    body = CompanyReport.model_validate(rows[1][0].report)
    assert body.company == SIGNALHIRE_SAMPLE and body.facts


@pytest.mark.integration
async def test_the_box_opens_the_older_report_by_its_name_alone(session: AsyncSession) -> None:
    """The real-browser case PLAN-V29 M1 found: "Sample Logistics Pty Ltd" typed with no city is
    the made-up HubSpot company (Melbourne in our copy, with an open deal), and its report was
    saved in Melbourne with no HubSpot id. The box opens that report, not the paid question."""
    forget_loaded_copy()  # the matcher reads this test's copy
    await add_sample_deals(session, TODAY)
    session.add_all(sample_reports(NOW))
    await session.commit()
    try:
        answer = await research_reports.current(
            session,
            Company.of(OLDER_REPORT),
            engine=None,
            auth=None,
            leads=[],
            settings=Settings(_env_file=None),
            now=NOW,
            estimate=None,
        )
    finally:
        forget_loaded_copy()
    assert answer.known[0].text == f"{OLDER_REPORT} is in HubSpot, with an open deal."
    assert answer.report is not None
    assert (answer.report.company, answer.report.city) == (OLDER_REPORT, "Melbourne")


# --- Core Signal's Growth part (PLAN-V30 T1-1) --------------------------------------------------


@pytest.mark.integration
async def test_the_growth_samples_have_numbers_none_and_a_read_that_failed(
    session: AsyncSession,
) -> None:
    full, none, failed = await research_growth_samples(session, FakeEmbedder(), TODAY)

    assert [card.company for card in (full, none, failed)] == [
        GROWTH_FULL,
        GROWTH_NONE,
        GROWTH_FAILED,
    ]
    assert all(card.company.startswith("Sample ") for card in (full, none, failed))
    growth = full.growth
    assert growth is not None and full.growth_problem is None
    assert (growth.headcount_au, growth.au_scope) == (235, "australia")
    assert len(growth.headcount_line) == 36 and growth.open_jobs_trend == "up"
    assert growth.added_sign == "fast_growth"  # 240 to 270 is 12.5%, but 16 job ads are open
    assert none.growth is None and none.growth_problem is None
    assert failed.growth is None
    assert failed.growth_problem is not None
    assert failed.growth_problem.startswith("Core Signal took too long.")
    assert {"core.company_growth", "core.coresignal_calls"} <= set(WIPED_TABLES)


@pytest.mark.integration
async def test_a_made_up_hubspot_company_shows_its_snapshot_on_its_page_and_in_call_prep(
    session: AsyncSession,
) -> None:
    from apps.companies import store
    from apps.companies.facts import build_facts, facts_out

    await add_sample_deals(session, TODAY)
    company_id = await add_hubspot_growth(session, NOW)

    detail = await store.company_detail(session, company_id, [])
    assert detail is not None and detail.domain == SAMPLE_SITES[company_id]
    assert detail.growth.state == "numbers" and detail.growth.numbers is not None
    assert detail.growth.numbers.headcount_au == 235
    assert len(detail.growth.numbers.headcount_line) == 36
    pack = await build_facts(session, company_id, None, [])
    assert pack is not None
    prep = facts_out(
        pack,
        prep_enabled=False,
        names_ok=False,
        people_ready=False,
        prep_cap_usd=Settings(_env_file=None).prep_cap_usd,
    )
    assert prep.growth == detail.growth
    hubspot = fake_hubspot()
    assert hubspot.companies[company_id].properties["domain"] == SAMPLE_SITES[company_id]

    # PLAN-V30 T2-3: the tracking's big moves there, for Today's "Jump on this now" lines.
    (found,) = await recent_moves(session, NOW - timedelta(days=31))
    assert (found.hubspot_id, found.name) == (company_id, "Sample Freight Pty Ltd")
    assert [(move.kind, move.words) for move in found.moves] == list(SAMPLE_MOVES)
    assert "core.coresignal_changes" in WIPED_TABLES


# --- The Dashboards' made-up numbers (PLAN-V30 T4-1 to T4-3) ---------------------------------

DASH_NOW = datetime(2026, 12, 2, 10, tzinfo=UTC)  # 9 pm in Melbourne: day 63 of the quarter


@pytest.mark.integration
async def test_the_dashboards_show_real_looking_numbers(session: AsyncSession) -> None:
    """BD, Sales and the Overview from the fake backend's samples, with the Deals tab's three
    deals beside them, as the fake backend has them. Names start with "Sample"."""
    from apps.dashboards import service as dashboards
    from apps.dashboards.cache import DashboardCache
    from core.api.access import AppAccess
    from core.apps import load_apps
    from core.prefs.service import effective_settings
    from tests.e2e.samples import DASH_CLIENTS, DASH_LEADS, DASH_OWNERS, add_sample_dashboards

    await add_sample_deals(session, DASH_NOW.date())
    said = await add_sample_dashboards(session, DASH_NOW)
    again = await add_sample_dashboards(session, DASH_NOW)  # each start writes them afresh
    assert (
        said
        == again
        == (
            "Added the Dashboards' made-up numbers: 4 owners, 8 leads, 9 calls, 6 meetings and 15 "
            "deals."
        )
    )
    assert all(name.startswith("Sample") for _, name, *_ in (*DASH_LEADS, *DASH_CLIENTS))
    assert all(name.endswith(" Sample") for _, name, _, _ in DASH_OWNERS)
    settings = await effective_settings(session)
    assert settings.bd_team_name == "Sample BD"

    async def read(module: str) -> Any:
        return await dashboards.read_dashboard(
            module,
            access=AppAccess(auth=None, every=("dashboards",)),  # sign-in is off
            session=session,
            specs=load_apps(["lead_finder", "companies", "dashboards", "ops"]),
            settings=settings,
            now=DASH_NOW,
            scope="team",
            cache=cache,
        )

    cache = DashboardCache()
    bd = await read("bd")
    cards = {card.key: card for card in bd.kpis}
    # Jo and Pat: Pat's 3 calls, and Jo's call logged in Contour; 3 first meetings and 1 ahead.
    assert (cards["calls_made"].value_text, cards["first_meetings"].value_text) == ("4", "3")
    assert cards["first_meetings"].note == "Plus 1 booked for the weeks ahead."
    assert (cards["call_to_meeting"].value_text, cards["waiting"].value_text) == ("67%", "3")
    funnel = bd.charts[0]
    assert funnel.kind == "funnel"
    assert [step.count for step in funnel.steps] == [8, 6, 4, 1, 1]
    assert funnel.biggest_drop == "meeting"
    assert [row.key for row in bd.do_next][:4] == [
        "pre_read:990000204",
        "follow_up:990000202",
        "open_deal:990000207",
        "call:990000201",
    ]
    assert "call:990000208" in [row.key for row in bd.do_next]  # the Lead Finder's lead
    assert bd.notices == []  # the BD team is set and found

    sales = await read("sales")
    won, cover, rate, quiet = sales.kpis
    assert (won.value_text, won.status) == ("A$900K", "watch")
    assert (cover.value_text, rate.value_text, quiet.value_text) == ("2.6x", "67%", "4")
    assert sales.answer.line == (
        "Probably. A$900K won of A$1.5M this quarter. Forecast A$2.45M by 31 Dec. 4 deals have "
        "gone quiet."
    )
    assert [row.kind for row in sales.do_next] == [
        "late_deal",
        "quiet_deal",
        "proposal",
        "deal_follow_up",
        "won_deal",
        "late_deal",
        "quiet_deal",
        "quiet_deal",
    ]
    stages = sales.charts[1]
    assert stages.kind == "stages"
    # Early: four of these and the Deals tab's three; Proposal: 524, 525 and the whale 529.
    assert [bar.deals for bar in stages.bars] == [7, 3, 1, 1]

    # As the fake backend starts: Sample Freight's big moves (the Core Signal sample) too.
    await add_hubspot_growth(session, DASH_NOW)
    overview = await read("overview")
    # Claims', Card coding's and Ops' cards too (PLAN-V35 T2-5, T3-5, T4-4), and the Strategy
    # meeting's (PLAN-V38 T7-1): sign-in is off, so every page is open. No job here yet, so Ops
    # has no line under Needs you, and no meeting has ended, so the Strategy meeting has none.
    assert [card.module for card in overview.kpis] == [
        "bd",
        "sales",
        "claims",
        "card_coding",
        "ops",
        "strategy",
    ]
    assert overview.kpis[3].value_text == "No statement"
    assert overview.kpis[4].value_text == "No open jobs"
    assert overview.kpis[5].value_text == "A$0"
    assert [(row.module, row.kind) for row in overview.do_next] == [
        ("bd", "pre_read"),
        ("sales", "late_deal"),
        (None, "big_move"),  # PLAN-V30 choice 15: Jump on this now, with sign-in off
    ]
    move = overview.do_next[-1]
    assert (move.company.name, move.company.link) == ("Sample Freight Pty Ltd", None)
    assert move.line == f"{SAMPLE_MOVES[0][1]}. Found by Core Signal on 27 Nov."
    assert overview.answer.line.startswith("Not yet. Look first at BD pipeline:")


@pytest.mark.integration
async def test_ops_has_made_up_jobs_and_its_report_counts_them(session: AsyncSession) -> None:
    """PLAN-V35 T4-4: seven made-up jobs, written afresh at each start, and Reporting's Ops report
    counted from them. Worked by hand for 2 Dec: six open jobs, of which Sample Property Group
    (expected a week after its agreed day) and Sample Freight (its agreed day was 29 Nov) are late;
    Sample Logistics West has spent A$262,000 of A$250,000."""
    from apps.dashboards import service as dashboards
    from apps.dashboards.cache import DashboardCache
    from apps.ops.tables import Job, JobChange, Variation
    from core.api.access import AppAccess
    from core.apps import load_apps
    from core.auth.models import User
    from core.prefs.service import effective_settings
    from tests.e2e.samples import (
        DASH_REP,
        OPS_DEMO_JOBS,
        OPS_JOBS,
        add_sample_dashboards,
        add_sample_ops,
        give_ops_jobs,
        ops_job_id,
    )

    assert "ops.jobs" in WIPED_TABLES
    await add_sample_deals(session, DASH_NOW.date())
    await add_sample_dashboards(session, DASH_NOW)
    said = await add_sample_ops(session, DASH_NOW)
    again = await add_sample_ops(session, DASH_NOW)  # each start writes them afresh
    assert said == again == "Added Ops' made-up jobs: 7 jobs and 4 variations."
    jobs = {job.id: job for job in await session.scalars(select(Job))}
    assert set(jobs) == {ops_job_id(spec["key"]) for spec in OPS_JOBS}  # the same ids each start
    assert len(list(await session.scalars(select(Variation)))) == 4
    assert len(list(await session.scalars(select(JobChange)))) == 7 + 5  # made, and five moved
    names = [job.client_name for job in jobs.values()]
    assert all(name == "Northwind" or name.startswith("Sample ") for name in names)
    # Each job from a deal names one of the Dashboards' won deals; Sample Clinic's has no job yet.
    assert {job.hubspot_deal_id for job in jobs.values()} == {None, "990000532", "990000535"}
    jo = await session.scalar(select(User).where(User.email == DASH_REP[0]))
    assert jo is not None and "ops.jobs" in jo.features
    jo_id = jo.id  # read now: the report's read ends with a rollback
    managed = sorted(job.client_name for job in jobs.values() if job.manager_id == jo_id)
    assert managed == ["Northwind", "Sample Dental Group", "Sample Labs"]

    settings = await effective_settings(session)
    ops = await dashboards.read_dashboard(
        "ops",
        access=AppAccess(auth=None, every=("dashboards", "ops")),  # sign-in is off
        session=session,
        specs=load_apps(["lead_finder", "companies", "dashboards", "ops"]),
        settings=settings,
        now=DASH_NOW,
        scope="team",
        cache=DashboardCache(),
    )
    on_time, over, waiting, handovers = ops.kpis
    assert (on_time.value_text, on_time.target, on_time.status) == ("4", Decimal(6), "behind")
    assert (over.value_text, over.status) == ("1", "needs_you")
    # A$12,000 sent 16 days ago and A$3,500 sent 4 days ago: the older one has waited too long.
    assert (waiting.value_text, waiting.status) == ("A$15.5K", "needs_you")
    assert waiting.note == "2 variations. The oldest has waited 16 days."
    # Due in December: Logistics West (4 Dec), Dental (6 Dec) and Property Group (29 Dec). Sample
    # Labs was handed over on 26 Nov, last month.
    assert (handovers.value_text, handovers.target) == ("0", Decimal(3))
    assert handovers.target_line == "3 this month: 0 done, 3 due"
    assert ops.answer.line == (
        "Not yet. 4 of 6 open jobs are on time. 1 is over budget. 2 handovers are due this week. "
        "1 variation has waited 14 days or more."
    )
    stages, budget = ops.charts
    assert stages.kind == "bars" and budget.kind == "progress"
    assert [(bar.label, int(bar.value)) for bar in stages.bars] == [
        ("Design and approvals", 1),
        ("Ordering", 2),
        ("On site", 2),
        ("Handover", 1),
    ]
    # Every open job with a budget: all but Sample Freight.
    assert len(budget.bars) == 5 and [bar.label for bar in budget.bars if bar.over_budget] == [
        "Sample Logistics West"
    ]
    assert [(row.kind, row.company.name) for row in ops.do_next] == [
        ("handover_due", "Sample Logistics West"),
        ("late_job", "Sample Property Group"),
        ("variation_waiting", "Sample Property Group"),
        ("handover_due", "Sample Dental Group"),
        ("late_job", "Sample Freight Pty Ltd"),
        ("variation_waiting", "Sample Property Group"),
    ]

    # With --auth, the demo Admin manages the two jobs from won deals.
    await give_ops_jobs(session, jo_id)
    await session.commit()
    mine = await session.scalars(select(Job.id).where(Job.manager_id == jo_id))
    assert set(OPS_DEMO_JOBS) < set(mine) and len(OPS_DEMO_JOBS) == 2


@pytest.mark.integration
async def test_the_demo_admin_is_pat_sample_in_hubspot_for_just_me(session: AsyncSession) -> None:
    """With --auth, the demo Admin is linked to Pat Sample, so the Dashboards' Just me shows Pat's
    numbers. It writes to this test database (the environment names it)."""
    from core.auth.models import User
    from tests.e2e.samples import DEMO_OWNER, PAT
    from tests.e2e.serve import make_demo_admin

    said = await make_demo_admin(demo_password())
    assert said == f"Made the demo Admin {DEMO_EMAIL} (or the username {DEMO_USERNAME})."
    found = await session.scalar(select(User).where(User.email == DEMO_EMAIL))
    assert found is not None
    assert (found.role, found.hubspot_owner_id, found.hubspot_owner_matched_by) == (
        "platform_admin",
        PAT,
        "person",
    )
    assert DEMO_OWNER == PAT


@pytest.mark.integration
async def test_the_claims_sample_fills_finance_and_the_claims_report(session: AsyncSession) -> None:
    """PLAN-V35 T2-5: the fake backend's made-up claims, as Reporting's Claims page and Finance's
    list read them. Written afresh on every start, and the demo Admin (--auth) gets its own."""
    from apps.dashboards import service as dashboards
    from apps.dashboards.cache import DashboardCache
    from apps.finance import claim_store
    from apps.finance.tables import Claim, Receipt
    from core.api.access import AppAccess
    from core.apps import load_apps
    from core.auth import admin
    from core.prefs.service import effective_settings
    from tests.e2e.samples import (
        DEMO_CLAIMS,
        SAMPLE_CLAIMS,
        add_sample_claims,
        add_sample_dashboards,
        sample_receipt,
    )

    await add_sample_dashboards(session, DASH_NOW)  # Jo's account
    said = await add_sample_claims(session, DASH_NOW)
    again = await add_sample_claims(session, DASH_NOW)  # each start writes them afresh
    assert said == again == "Added 8 made-up claims for Jo Sample and Pat Sample (all fake)."
    await add_sample_dashboards(session, DASH_NOW)  # Jo's account is remade: its claims go
    assert await add_sample_claims(session, DASH_NOW) == said
    assert await session.scalar(select(func.count()).select_from(Claim)) == len(SAMPLE_CLAIMS)
    assert await session.scalar(select(func.count()).select_from(Receipt)) == 6
    assert sample_receipt().startswith(b"\x89PNG\r\n\x1a\n")

    claims = await dashboards.read_dashboard(
        "claims",
        access=AppAccess(auth=None, every=("dashboards",)),  # sign-in is off
        session=session,
        specs=load_apps(["lead_finder", "companies", "dashboards", "finance"]),
        settings=await effective_settings(session),
        now=DASH_NOW,
        scope="team",
        cache=DashboardCache(),
    )
    # 9 pm on 2 Dec in Melbourne. The taxi took 2 days and the train 3; the pens were paid 35 days
    # ago. Waiting: the parking, the lunch, the boards and the paper (approved, not paid).
    assert [(card.key, card.value_text, card.status) for card in claims.kpis] == [
        ("days_to_repay", "3 days", "on_track"),
        ("money_waiting", "A$803", None),
        ("paid_this_month", "A$36", None),  # the taxi, today
        ("problems_to_check", "2", "needs_you"),  # the lunch, and the boards twice over
    ]
    assert claims.kpis[3].note == "1 no receipt, 1 over the limit, 1 waiting 8 days."
    assert claims.answer.line == (
        "Mostly. Claims paid in the last 30 days took 3 days, against a goal of 7. A$803 is "
        "waiting in 4 claims. 2 claims need a check."
    )
    ages, spend = claims.charts
    assert ages.kind == "bars"
    assert spend.kind == "bars"
    assert [(bar.label, bar.value_text) for bar in ages.bars] == [
        ("0 to 2 days", "A$18"),
        ("3 to 7 days", "A$145"),
        ("8 days or more", "A$640"),
    ]
    # Every day of a spend is in November (the day before each was sent): last month's bars.
    assert [(bar.label, bar.value_text, bar.previous_text) for bar in spend.bars] == [
        ("Materials and samples", "A$0", "A$640"),
        ("Travel and parking", "A$0", "A$187"),
        ("Meals and entertainment", "A$0", "A$96"),
        ("Office supplies", "A$0", "A$49"),
    ]
    assert [row.kind for row in claims.do_next] == ["claim", "claim", "claim"]
    assert claims.do_next[0].line == (
        "A$640.00 for Materials and samples, sent 10 days ago. Over the limit, Waiting 8 days."
    )

    # With --auth: the demo Admin has one claim to fix and one that waits.
    demo = await admin.create_admin(
        session,
        email=DEMO_EMAIL,
        username=DEMO_USERNAME,
        name="Demo Admin",
        password=demo_password(),
        now=DASH_NOW,
        role="platform_admin",
    )
    await session.commit()
    with_demo = await add_sample_claims(session, DASH_NOW, DEMO_EMAIL)
    assert with_demo == (
        "Added 10 made-up claims for Jo Sample, Pat Sample and the demo Admin (all fake)."
    )
    assert len(DEMO_CLAIMS) == 2
    fix = await claim_store.sent_back_to(session, demo.id, limit=5)
    assert [claim.what_for for claim in fix] == ["Team lunch"]


@pytest.mark.integration
async def test_the_card_sample_fills_card_coding_its_report_and_today(
    session: AsyncSession,
) -> None:
    """PLAN-V35 T3-5: the fake backend's made-up card statements, as Finance's Card coding page,
    Reporting's Card coding report and Today read them. Loaded through Finance's own code, so
    every row holds the tables' checks. Written afresh on every start."""
    from decimal import Decimal

    from apps.dashboards import service as dashboards
    from apps.dashboards.cache import DashboardCache
    from apps.finance import statement_store, today
    from apps.finance.tables import (
        CardAccount,
        CardExport,
        CardLine,
        CardReceipt,
        CardStatement,
    )
    from core.api.access import AppAccess
    from core.apps import load_apps
    from core.prefs.service import effective_settings
    from tests.e2e.samples import (
        CARD_BEFORE,
        CARD_LINES,
        add_sample_card,
        add_sample_claims,
        add_sample_dashboards,
    )

    async def count(table: Any) -> int:
        return int(await session.scalar(select(func.count()).select_from(table)) or 0)

    alone = await add_sample_card(session, DASH_NOW)  # with no Pat yet: nobody is recorded
    assert alone == (
        "Added a made-up card statement for November 2026 (10 lines) and October's, exported "
        "(4 lines), with 6 accounts (all fake)."
    )
    assert await session.scalar(select(func.count(CardLine.coded_by))) == 0
    await add_sample_dashboards(session, DASH_NOW)  # Jo's account, for the claims sample
    await add_sample_claims(session, DASH_NOW)  # Pat's account
    assert await add_sample_card(session, DASH_NOW) == alone  # each start writes them afresh
    assert await count(CardAccount) == 6
    assert await count(CardStatement) == 2
    assert await count(CardExport) == 1
    assert await count(CardLine) == len(CARD_LINES) + len(CARD_BEFORE) == 14
    assert await count(CardReceipt) == 2
    assert await session.scalar(select(func.count(CardLine.coded_by))) == 8  # 4 and 4, by Pat

    # No card number is kept whole: only its last four digits.
    holders = set(await session.scalars(select(CardLine.card_holder)))
    assert holders == {"**** 1234", "**** 5678"}
    november, october = date(2026, 11, 1), date(2026, 10, 1)
    months = await statement_store.month_stats(session, months=[october, november])
    assert (months[october].lines, months[october].exported) == (4, 4)
    found = months[november]
    # Coded: the taxi, the hardware, its refund and the stationery. Nine spends, two receipts.
    assert (found.to_code, found.coded, found.exported, found.missing_receipts) == (6, 4, 0, 7)
    lines = {
        line.description: line
        for line in await session.scalars(
            select(CardLine)
            .join(CardStatement, CardStatement.id == CardLine.statement_id)
            .where(CardStatement.month == november)
        )
    }
    suggested = {
        words: (line.suggestion, line.suggested_by, line.suggested_code)
        for words, line in lines.items()
        if line.status == "to_code"
    }
    assert suggested == {
        "NORTHWIND CAFE CARLTON": ("question", "ai", None),
        "SAMPLE SOFTWARE PTY LTD": ("sure", "rule", "6-1900"),  # October's was coded to it
        "SAMPLE AIRLINE MEL-SYD": ("sure", "ai", "6-1200"),
        "SAMPLE PARKING CBD": ("sure", "ai", "6-1200"),
        "SAMPLE FLORIST RICHMOND": (None, None, None),
        "SAMPLE PRINT SHOP": (None, None, None),
    }
    cafe = lines["NORTHWIND CAFE CARLTON"]
    assert (cafe.question, cafe.answer_a_code, cafe.answer_b_code) == (
        "Was a client there?",
        "6-1300",
        "6-1310",
    )
    assert lines["SAMPLE HARDWARE 0042 REFUND"].amount_cents == -4015  # a refund is below zero
    statement = await session.get(CardStatement, cafe.statement_id)
    assert statement is not None
    assert (statement.suggest_status, statement.suggest_cost_usd) == ("ready", Decimal(0))

    report = await dashboards.read_dashboard(
        "card_coding",
        access=AppAccess(auth=None, every=("dashboards",)),  # sign-in is off
        session=session,
        specs=load_apps(["lead_finder", "companies", "dashboards", "finance"]),
        settings=await effective_settings(session),
        now=DASH_NOW,
        scope="team",
        cache=DashboardCache(),
    )
    # 9 pm on Wed 2 Dec in Melbourne. November is due on December's 5th working day: Mon 7 Dec.
    assert [(card.key, card.value_text, card.status) for card in report.kpis] == [
        ("lines_to_code", "6 of 10", "on_track"),
        ("lines_to_export", "4", None),
        ("missing_receipts", "7", "needs_you"),
        ("export_due", "Mon 7 Dec", None),
    ]
    assert report.kpis[3].note == "Due in 5 days."
    assert report.answer.line == (
        "Mostly. November 2026: 6 of 10 lines are left to code. 4 are ready to export. 7 receipts "
        "are missing. It is due Mon 7 Dec."
    )
    steps, spend = report.charts
    assert steps.kind == "bars"
    assert spend.kind == "bars"
    assert [(bar.label, bar.value_text) for bar in steps.bars] == [
        ("To code", "6"),
        ("Coded", "4"),
        ("Exported", "0"),
    ]
    # November's coded lines beside October's: the hardware less its refund is A$200.
    assert [(bar.label, bar.value_text, bar.previous_text) for bar in spend.bars] == [
        ("Tools and materials (6-1400)", "A$200", "A$112"),
        ("Office supplies (6-1100)", "A$58", "A$45"),
        ("Travel (6-1200)", "A$27", "A$32"),
        ("Software (6-1900)", "A$0", "A$99"),
    ]
    assert [(row.kind, row.company.name, row.line) for row in report.do_next] == [
        (
            "card_month",
            "November 2026 card statement",
            "6 lines to code, 4 ready to export, 7 receipts missing. Due Mon 7 Dec.",
        )
    ]
    assert report.notices == []  # October is closed

    (item,) = await today.card_items(session, DASH_NOW)
    assert item.title == "Card statement: 6 lines to code, due Mon"
    assert item.link == "/finance/card?month=2026-11&status=to_code"
    assert item.line == "November 2026. 4 coded and ready to export. 7 receipts missing."


# --- Calendar (PLAN-V35 Part 6) -------------------------------------------------------------------


@pytest.mark.usefixtures("settings_restored")
def test_calendar_is_on_against_the_fake_microsoft_only() -> None:
    """The Microsoft keys in the fake backend are made up, whatever engine/.env holds, and the
    client it uses is answered by the fake Microsoft: nothing reaches Microsoft."""
    from tests.e2e.serve import CALENDAR_ENV

    use_e2e_database()
    settings = get_settings()
    assert settings.calendar_ready
    assert {name: os.environ[name] for name in CALENDAR_ENV} == CALENDAR_ENV
    assert all("made-up" in os.environ[name] for name in ("MS_CLIENT_SECRET", "CALENDAR_TOKEN_KEY"))
    assert {"calendar.bookings", "calendar.connections"} <= set(WIPED_TABLES)
    app = build_app(fake_claude(TODAY, delay_seconds=0))
    transport = app.state.outlook.client._http._transport
    assert type(transport).__name__ == "MockTransport"


async def test_the_sample_fortnight_gives_a_week_view_and_three_free_times() -> None:
    from zoneinfo import ZoneInfo

    from apps.calendar import free_times
    from tests.e2e.samples import DEMO_ACCESS, DEMO_EVENT, sample_events
    from tests.e2e.serve import fake_microsoft

    zone = ZoneInfo("Australia/Melbourne")
    monday = date(2026, 12, 7)
    now = datetime(2026, 12, 6, 21, 0, tzinfo=UTC)  # Monday 8:00 am in Melbourne
    fake = fake_microsoft(monday)
    async with fake.client() as client:
        start, end = free_times.window(now, zone)
        events = await client.events(DEMO_ACCESS, start, end)
    assert len(events) == 8 and any(event.id == DEMO_EVENT for event in events)
    names = {item["subject"] for item in sample_events(monday)}
    assert all("Sample" in name or "Northwind" in name or " " in name for name in names)
    slots = free_times.best_slots(
        free_times.busy_blocks(events, zone, ("Contour",)),
        now=now,
        zone=zone,
        hours=free_times.Hours.of("08:30", "17:30"),
        minutes=60,
        travel_minutes=30,
    )
    found = [slot.start.astimezone(zone).strftime("%a %H:%M") for slot in slots]
    # Tuesday 10:00 is the client meeting across town, so Tuesday's best is mid-afternoon.
    assert found == ["Mon 10:00", "Tue 14:00", "Wed 10:00"]


# --- The AI helpers' made-up rows (PLAN-V35 T5-7) ------------------------------------------------


@pytest.mark.integration
async def test_the_ai_helpers_have_a_report_to_check_two_past_ones_and_first_calls(
    session: AsyncSession,
) -> None:
    """With --auth, the demo Admin has a weekly report ready to check, two sent ones, today's
    three first calls, their call tips and a plan for the day, and Jo Sample's three sent reports
    fill everyone's weeks. All made up."""
    from apps.companies.call_tips import my_tips
    from apps.companies.day_plan_store import of_day
    from apps.companies.first_calls import picks_today
    from apps.companies.helper_models import CallPicks, WeeklyReport
    from apps.companies.weekly_jobs import draft_week
    from apps.companies.weekly_service import team_weeks, weekly_today_items
    from apps.dashboards.words import melbourne_day
    from core.auth.models import User
    from core.config import Settings
    from core.today_items import TodayAsk
    from tests.e2e.samples import (
        DAY_TASKS,
        HELPER_CALLS,
        add_sample_dashboards,
        add_sample_helpers,
    )
    from tests.e2e.serve import (
        make_demo_admin,
    )

    await add_sample_dashboards(session, DASH_NOW)  # Jo Sample's account
    await make_demo_admin(demo_password())
    said = await add_sample_helpers(session, DASH_NOW, DEMO_EMAIL)
    # Each start writes them afresh.
    again = await add_sample_helpers(session, DASH_NOW, DEMO_EMAIL)
    assert said == again
    assert said == (
        "Added the AI helpers' made-up rows: 6 weekly reports, today's first calls and call tips "
        "for 2 people, 4 promises and a thank-you email."
    )
    demo = await session.scalar(select(User).where(User.email == DEMO_EMAIL))
    assert demo is not None
    mine = (
        await session.scalars(
            select(WeeklyReport)
            .where(WeeklyReport.user_id == demo.id)
            .order_by(WeeklyReport.week_start.desc())
        )
    ).all()
    assert [row.status for row in mine] == ["ready", "sent", "sent"]
    assert mine[0].week_start == draft_week(DASH_NOW).start and mine[0].ai_written
    # Today asks the demo Admin to check it.
    ask = TodayAsk(user=demo, now=DASH_NOW, may=lambda tick: True)
    assert [item.kind for item in await weekly_today_items(session, ask)] == ["weekly_report"]
    # Everyone's weeks: three weeks, two people each.
    weeks = await team_weeks(session, DASH_NOW, 10, 0)
    assert weeks.total == 3
    # Today's first calls, three for each, with a first line. Names start with "Sample".
    found = await picks_today(session, demo.id, DASH_NOW)
    assert found is not None and found.ai_written and len(found.picks) == 3
    assert all(pick.first_line and pick.name.startswith("Sample") for pick in found.picks)
    assert await session.scalar(select(func.count()).select_from(CallPicks)) == 2
    assert all(
        name.startswith("Sample") for calls in HELPER_CALLS.values() for _, name, *_ in calls
    )
    # What their best calls share (PLAN-V41 T3-8): each tip's calls are theirs, and each has a note.
    settings = Settings(_env_file=None, ai_call_tips_enabled=True)
    tips = await my_tips(session, demo, settings, DASH_NOW)
    assert (tips.state, tips.best_calls) == ("ready", 6)
    assert [tip.words for tip in tips.tips] == [
        "You asked when their lease ends in 4 of your 6 best calls.",
        "You agreed on the next step before you hung up in 3 of your 6 best calls.",
        "You asked who else decides in 2 of your 6 best calls.",
    ]
    for tip in tips.tips:
        assert len(tip.calls) == tip.times and all(call.note for call in tip.calls)
        assert all((call.company_name or "").startswith("Sample") for call in tip.calls)
    # Their plan for today (PLAN-V41 T3-5): every made-up task, around the morning catch-up.
    plan = await of_day(session, demo.id, melbourne_day(DASH_NOW))
    assert plan is not None and plan.ai_written and plan.did_not_fit == []
    planned = [item["task"] for item in plan.items if item["kind"] == "task"]
    assert [task["id"] for task in planned] == [task_id for task_id, *_ in DAY_TASKS]
    assert all(task["company_name"].startswith("Sample") and task["reason"] for task in planned)
    assert sum(item["kind"] == "busy" for item in plan.items) == 1
    fake = fake_hubspot(export=False, today=melbourne_day(DASH_NOW))
    assert {task_id for task_id, *_ in DAY_TASKS} <= set(fake.tasks)  # Tasks lists them too


@pytest.mark.integration
async def test_two_companies_we_meet_soon_have_what_we_promised_them(
    session: AsyncSession,
) -> None:
    """PLAN-V41 T3-3: the samples are what a real reading would keep. Each one's words are in its
    call's note, its day is worked out from them, and its task is in the fake HubSpot."""
    from apps.companies import promises_store
    from apps.companies.asked_note import Quoted, asked_about
    from apps.companies.note_words import due_day
    from tests.e2e.samples import HELPER_PROMISES, add_sample_dashboards, add_sample_helpers

    await add_sample_dashboards(session, DASH_NOW)
    await add_sample_helpers(session, DASH_NOW)
    since = DASH_NOW - timedelta(days=90)
    shown = {
        company: await promises_store.open_at(session, company, since=since)
        for company in ("990000204", "990000225")
    }
    assert {company: [one.words for one in found] for company, found in shown.items()} == {
        "990000204": [
            "Send two floor layouts",
            "Send the agenda for our first meeting",
            "Ask our builder about the power on level 2",
        ],
        "990000225": ["Bring two options for the front desk"],
    }
    (late, in_tasks, looks_done), (no_day,) = shown.values()
    said_on = late.said_at.astimezone(MELBOURNE).date()
    assert late.due_on == due_day("by Friday", said_on) and late.due_on is not None
    assert said_on < late.due_on < DASH_NOW.date()  # it is late by now
    assert (in_tasks.task_state, looks_done.task_state, no_day.task_state) == ("open", "done", None)
    assert in_tasks.due_on is looks_done.due_on is no_day.due_on is None

    notes = {call.hubspot_id: call.note for call in await session.scalars(select(HubSpotCall))}
    fake = fake_hubspot(export=False, today=DASH_NOW.date())
    statuses = {"open": "NOT_STARTED", "done": "COMPLETED"}
    for call, _, quote, _, task_id, state in HELPER_PROMISES:
        asked = asked_about(notes[call] or "", company="Sample", names_ok=True)
        assert isinstance(asked.find(quote), Quoted), quote
        if task_id is not None and state is not None:
            assert fake.tasks[task_id].properties["hs_task_status"] == statuses[state]


@pytest.mark.integration
async def test_the_demo_admin_has_people_to_ring_again_every_working_day(
    session: AsyncSession,
) -> None:
    """PLAN-V41 T3-1: two people who didn't pick up, one of them tried twice, whatever working day
    the samples go in."""
    from apps.companies.try_again_store import try_again
    from core.auth.models import User
    from core.config import Settings
    from tests.e2e.samples import add_sample_dashboards, add_sample_helpers
    from tests.e2e.serve import make_demo_admin

    await make_demo_admin(demo_password())
    settings = Settings(_env_file=None)
    monday = DASH_NOW - timedelta(days=DASH_NOW.astimezone(MELBOURNE).weekday())
    for day in range(5):
        now = monday + timedelta(days=day)
        await add_sample_dashboards(session, now)
        await add_sample_helpers(session, now, DEMO_EMAIL)
        demo = await session.scalar(select(User).where(User.email == DEMO_EMAIL))
        mine = await try_again(
            session, user=demo, specs=(), settings=settings, now=now, limit=25, offset=0
        )
        assert {(one.person_name, one.company_name, one.tries) for one in mine.items} == {
            ("Sam Sample", "Sample Dental Group", 2),
            ("Priya Sample", "Sample Accounting", 1),
        }, now


@pytest.mark.integration
async def test_the_demo_admins_week_has_a_summary(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PLAN-V41 T2-6: it sits on the meetings Calendar shows this week, a suggestion rests on what
    we promised them, and the page doesn't call it old. On a weekend with nothing left to come this
    week there is none."""
    from types import SimpleNamespace
    from typing import cast

    from apps.companies.api_week_summary import my_week_summary
    from apps.companies.helper_models import WeekSummary
    from apps.companies.meeting_store import MeetingSource
    from apps.companies.week_summary_job import WeekSummaryRunner
    from core.apps import load_apps
    from core.auth.models import User
    from core.auth.sessions import AuthContext
    from core.config import Settings
    from core.hubspot.meetings import MeetingsStatus
    from tests.e2e.samples import (
        add_sample_calendar,
        add_sample_dashboards,
        add_sample_helpers,
        add_sample_week_summary,
        make_admin_pat,
    )
    from tests.e2e.serve import CALENDAR_ENV, make_demo_admin

    async def ready(session: AsyncSession) -> MeetingsStatus:
        return MeetingsStatus(state="ready")

    keys: dict[str, Any] = {name.lower(): value for name, value in CALENDAR_ENV.items()}
    settings = Settings(_env_file=None, ai_week_summary_enabled=True, **keys)
    monkeypatch.setattr("core.config.get_settings", lambda: settings)  # its tokens are kept locked

    await add_sample_dashboards(session, DASH_NOW)
    await make_demo_admin(demo_password())
    await make_admin_pat(session, DEMO_EMAIL)
    await add_sample_calendar(session, DASH_NOW.date(), DASH_NOW, DEMO_EMAIL)
    await add_sample_helpers(session, DASH_NOW, DEMO_EMAIL)
    nobody = await add_sample_week_summary(session, DASH_NOW, None)
    assert nobody == "No demo Admin, so there is no summary of a week."
    said = await add_sample_week_summary(session, DASH_NOW, DEMO_EMAIL)
    assert said == await add_sample_week_summary(session, DASH_NOW, DEMO_EMAIL)
    assert said == "The demo Admin's week in Calendar has a summary of 2 client meetings."

    demo = await session.scalar(select(User).where(User.email == DEMO_EMAIL))
    assert demo is not None
    app: Any = SimpleNamespace(
        state=SimpleNamespace(
            apps=load_apps(settings.apps), meeting_source=MeetingSource(status=ready)
        )
    )
    page = await my_week_summary(
        session,
        app=app,
        auth=AuthContext(demo, cast(Any, None)),
        settings=settings,
        runner=WeekSummaryRunner(app),
        week_start=None,
        now=DASH_NOW,
    )
    assert (page.state, page.ai_written, page.changed, page.notes) == ("ready", True, False, [])
    assert page.week == (
        "2 client meetings, on Tue and Fri. Sample Engineering wait for two floor layouts."
    )
    over, coming = page.meetings
    assert over.meeting.title == "Sample Logistics and Contour" and over.suggestion is None
    assert coming.meeting.company_name == "Sample Engineering"
    assert coming.about.startswith("A first look") and coming.suggestion is not None
    assert [one.label for one in coming.suggestion_sources] == ["Promise, 24 Nov"]

    saturday = DASH_NOW + timedelta(days=3)
    await add_sample_dashboards(session, saturday)
    await make_admin_pat(session, DEMO_EMAIL)
    said = await add_sample_week_summary(session, saturday, DEMO_EMAIL)
    assert said.endswith("has no summary: their first meeting is next week.")
    assert await session.scalar(select(func.count()).select_from(WeekSummary)) == 0


@pytest.mark.integration
@pytest.mark.parametrize("with_admin", [True, False])
async def test_the_demo_admins_past_meeting_has_its_thank_you_email(
    session: AsyncSession, with_admin: bool
) -> None:
    """PLAN-V41 T3-4: on a past meeting of theirs, and every line of it may go to the client. With
    sign-in off it is nobody's, so everybody sees it."""
    from apps.companies.helper_models import ThankYou
    from apps.companies.named_companies import read_company_names
    from apps.companies.not_for_clients import not_for_them
    from apps.companies.promises_store import Note
    from apps.companies.thank_you import BODY_MAX, build_request
    from core.auth.models import User
    from tests.e2e.samples import DEMO_OWNER, add_sample_dashboards, add_sample_helpers
    from tests.e2e.serve import make_demo_admin

    await add_sample_dashboards(session, DASH_NOW)
    if with_admin:
        await make_demo_admin(demo_password())
    await add_sample_helpers(session, DASH_NOW, DEMO_EMAIL if with_admin else None)
    (email,) = await session.scalars(select(ThankYou))
    demo = await session.scalar(select(User).where(User.email == DEMO_EMAIL))
    assert email.user_id == (demo.id if demo is not None else None)
    assert (demo is not None) == with_admin
    meeting = await session.get(HubSpotMeeting, email.meeting_id)
    assert meeting is not None and meeting.owner_id == DEMO_OWNER
    assert (email.held_at, email.company_key) == (meeting.starts_at, meeting.hubspot_company_id)
    assert email.held_at < DASH_NOW and email.status == "ready"
    assert email.subject is not None and email.body is not None and email.draft is not None
    lines = [email.draft["thanks"], *email.draft["agreed"], *email.draft["next_steps"]]
    assert len(lines) == 5 and len(email.body) <= BODY_MAX
    note = Note(
        source="note",
        source_id="n1",
        kind="transcript",
        company_key=email.company_key,
        company_name=email.company_name,
        text=" ".join(line["quote"] for line in lines),
        said_at=email.held_at,
    )
    asked = build_request([note], names_ok=True, named=await read_company_names(session))
    for line in lines:
        assert not_for_them(line["text"], asked.client) is None and line["text"] in email.body


@pytest.mark.integration
async def test_the_week_both_sent_has_a_team_summary(session: AsyncSession) -> None:
    """PLAN-V41 T3-7: of the newest week with two sent reports, and none with only Jo's."""
    from apps.companies.helper_models import TeamSummary, WeeklyReport
    from apps.companies.weekly_jobs import draft_week
    from tests.e2e.samples import (
        TEAM_LINES,
        add_sample_dashboards,
        add_sample_helpers,
        add_sample_team_summary,
    )
    from tests.e2e.serve import make_demo_admin

    await add_sample_dashboards(session, DASH_NOW)  # Jo Sample's account
    await add_sample_helpers(session, DASH_NOW)
    assert await add_sample_team_summary(session, DASH_NOW) is None
    await make_demo_admin(demo_password())
    await add_sample_helpers(session, DASH_NOW, DEMO_EMAIL)
    said = await add_sample_team_summary(session, DASH_NOW)
    assert said == await add_sample_team_summary(session, DASH_NOW)  # written afresh
    assert said == "Added the team's summary of 2 of them, for Reporting's BD pipeline."
    (row,) = (await session.scalars(select(TeamSummary))).all()
    # The demo Admin's newest report isn't sent yet, so it is the week before it
    assert row.week_start == draft_week(DASH_NOW).previous().start
    sent = await session.scalars(
        select(WeeklyReport.id).where(WeeklyReport.week_start == row.week_start)
    )
    ids = {str(report) for report in sent}
    assert set(row.report_ids) == ids and len(ids) == row.reports_due == 2
    for part, text in TEAM_LINES:
        ((line),) = row.lines[part]
        assert line["text"] == text and set(line["reports"]) == ids


# --- Reporting's AI helpers' made-up rows (PLAN-V35 T5-7) ----------------------------------------


@pytest.mark.integration
async def test_reporting_has_this_weeks_notes_and_four_months_of_leads_that_worked(
    session: AsyncSession,
) -> None:
    """BD pipeline and Sales pipeline have this week's What changed note, whose first line is
    code's own count, and Leads that worked shows ranked groups and one with too few leads."""
    from apps.dashboards import leads_worked, notes
    from apps.dashboards.tables import DashboardNote
    from tests.e2e.samples import (
        NOTE_NEXT,
        NOTE_WHY,
        add_sample_dashboards,
        add_sample_report_helpers,
    )

    await add_sample_dashboards(session, DASH_NOW)
    said = await add_sample_report_helpers(session, DASH_NOW)
    again = await add_sample_report_helpers(session, DASH_NOW)  # each start writes them afresh
    assert (
        said
        == again
        == (
            "Added Reporting's made-up notes: 2 What changed notes and 4 months of Leads that "
            "worked. Ask your numbers is on."
        )
    )
    rows = (await session.scalars(select(DashboardNote).order_by(DashboardNote.module))).all()
    week = [row for row in rows if row.kind == "what_changed"]
    assert [(row.module, row.period_start, row.status) for row in week] == [
        ("bd", notes.week_start(DASH_NOW), "ready"),
        ("sales", notes.week_start(DASH_NOW), "ready"),
    ]
    for row in week:
        assert row.ai_written and row.lines is not None
        assert row.lines == [row.code_lines[0], NOTE_WHY[row.module], NOTE_NEXT]
        assert row.extra["action"] is not None  # a button the page's Do next has
    assert len(rows) == 6
    worked = await leads_worked.read_leads_worked(session, DASH_NOW)
    assert (worked.status, worked.months, worked.ai_written) == ("ready", 4, True)
    assert (worked.sent, worked.met, worked.deals) == (56, 15, 3)
    signs = {group.key: group for group in worked.by_sign}
    assert (signs["fast_growth"].best, signs["fast_growth"].met_share_text) == (True, "48%")
    # Small numbers say so: both New CEO leads met, and it still isn't the best.
    assert (signs["new_ceo"].sent, signs["new_ceo"].met, signs["new_ceo"].best) == (2, 2, False)
    assert signs["new_ceo"].note == "Only 2 leads: too few to judge."
    assert [(pick.by, pick.key) for pick in worked.look_for] == [
        ("sign", "fast_growth"),
        ("source", "web"),
    ]
    assert worked.lines[0].startswith("56 leads went to HubSpot in ")


async def test_the_fake_claude_picks_a_number_question_and_writes_notes_with_no_number() -> None:
    from apps.dashboards import ask
    from apps.dashboards.ask import NumbersPick
    from apps.dashboards.leads_worked import LeadsWorkedAnswer
    from apps.dashboards.notes import WhatChangedAnswer
    from core.ai_notes import Facts, check_lines
    from tests.e2e.samples import HelperClaude

    claude = HelperClaude(fake_claude(TODAY, delay_seconds=0))
    only_bd = [question for question in ask.QUESTIONS if question.module == "bd"]

    async def picked(words: str, questions: Any = ask.QUESTIONS) -> NumbersPick:
        reply = await claude.ask(
            system="", prompt=ask.request_text(words, questions), form=NumbersPick
        )
        assert isinstance(reply.parsed, NumbersPick)
        return reply.parsed

    booked = await picked("Did we book many meetings lately?")
    assert (booked.question, booked.scope, booked.when) == ("bd.first_meetings", "team", "now")
    mine = await picked("How many calls did I make last week?")
    assert (mine.question, mine.scope, mine.when) == ("bd.calls_made", "me", "week_ago")
    assert (await picked("What is the weather?")).question == "none"
    # A question of a report that isn't on this person's list is never picked.
    assert (await picked("How much have we won?", only_bd)).question == "none"
    # Its notes hold no number, so the number check keeps every line.
    for form in (WhatChangedAnswer, LeadsWorkedAnswer):
        reply = await claude.ask(system="", prompt="<report>BD pipeline</report>", form=form)
        lines = reply.parsed.lines
        assert check_lines(lines, Facts.of()).lines == tuple(lines)


@pytest.mark.usefixtures("settings_restored")
def test_ask_your_numbers_is_on_in_the_fake_backend_and_the_other_helpers_stay_off() -> None:
    use_e2e_database()
    settings = get_settings()
    assert settings.ai_ask_numbers_enabled is True
    assert (settings.ai_what_changed_enabled, settings.ai_leads_worked_enabled) == (False, False)
    assert settings.anthropic_api_key in (None, "") or not str(settings.anthropic_api_key)


# --- The Strategy meeting's made-up week (PLAN-V38) -----------------------------------------------


@pytest.mark.integration
async def test_the_strategy_sample_fills_each_section_the_week_and_the_texts_written_ahead(
    session: AsyncSession,
) -> None:
    """Key projects in all five sections, status updates ready and not, the last meeting with its
    minutes sent, its actions open, late and done, and the texts written ahead, written afresh at
    each start. Worked for Wed 2 Dec 2026: the last meeting was Tue 1 Dec, the next is 8 Dec."""
    from apps.strategy_meeting import project_list, updates
    from apps.strategy_meeting.now import read_standing, read_week
    from apps.strategy_meeting.tables import Action, Meeting, MeetingProject, Send, WrittenAhead
    from core.prefs.service import effective_settings
    from tests.core.hubspot_fake import FakeHubSpot
    from tests.e2e.samples import (
        STRATEGY_PROJECTS,
        add_sample_dashboards,
        add_sample_strategy,
        add_strategy_tasks,
        strategy_id,
    )

    assert {"strategy_meeting.projects", "strategy_meeting.meetings"} <= set(WIPED_TABLES)
    await add_sample_dashboards(session, DASH_NOW)
    said = await add_sample_strategy(session, DASH_NOW)
    again = await add_sample_strategy(session, DASH_NOW)  # each start writes them afresh
    assert (
        said
        == again
        == (
            "Added the Strategy meeting's made-up week: 8 key projects in 5 sections, 8 status "
            "updates, the meeting on 1 Dec with its minutes sent, 4 actions and 6 texts written "
            "ahead."
        )
    )

    settings = await effective_settings(session)
    assert settings.ai_strategy_question_enabled is True
    listing = await project_list.read_list(session, settings, DASH_NOW, project_list.NOBODY)
    sections = {row.deal_name: row.section for row in listing.rows.values()}
    assert sections == {
        "Sample Legal Partners - Fitout": "bd_now",
        "Sample Labs - New office": "bd_now",  # its strategy date passed
        "Sample Council - Civic centre": "bd_next",
        "Sample Retail Group - Head office": "bd_focus",
        "Sample Insurance - Level 5": "cr_now",
        "Sample Tech - Fitout": "cr_now",
        "Sample Hotels - Refurbishment": "cr_now",
        "Sample Airline - Campus": "cr_next",
    }
    assert {row.id for row in listing.rows.values()} == {
        strategy_id(key) for key, *_ in STRATEGY_PROJECTS
    }
    changes = listing.page.changes
    assert changes is not None and changes.since_on == date(2026, 12, 1)
    assert (changes.projects, changes.new, changes.values_up, changes.values_down) == (5, 1, 1, 1)
    assert (changes.dates_moved, changes.sections_moved, changes.taken_off) == (2, 1, 0)
    news = {row.deal_name for row in listing.rows.values() if row.in_the_news}
    assert news == {"Sample Legal Partners - Fitout", "Sample Airline - Campus"}
    # Every card has its question, written ahead for the card's facts today.
    assert listing.page.cards and all(card.question for card in listing.page.cards)
    late = next(card for card in listing.page.cards if card.deal_name == "Sample Labs - New office")
    assert late.question == "What is the new strategy date?"

    week = await read_week(session, settings, DASH_NOW)
    assert (week.meeting_on, week.last is not None) == (date(2026, 12, 8), True)
    standing = await read_standing(session, settings, week)
    assert sum(item.ready for item in standing) == 5  # labs, insurance and hotels wait
    board = await updates.read_board(session, settings, DASH_NOW)
    assert (
        board.rows[strategy_id("labs")].ai_text and board.rows[strategy_id("labs")].state == "draft"
    )
    jo_projects = updates.by_person(board)
    assert sorted(len(found) for found in jo_projects.values()) == [3]  # Jo: no demo Admin here

    meeting = await session.get(Meeting, strategy_id("meeting"))
    assert meeting is not None and meeting.state == "ended" and meeting.minutes_sent_at
    copies = list(await session.scalars(select(MeetingProject)))
    assert len(copies) == 7  # Sample Hotels came on the list after it
    actions = {row.what: row for row in await session.scalars(select(Action))}
    assert sorted((row.status, row.due_on < DASH_NOW.date()) for row in actions.values()) == [
        ("done", False),
        ("open", False),
        ("open", False),
        ("open", True),  # late: due yesterday
    ]
    sends = list(await session.scalars(select(Send)))
    assert sends and {row.state for row in sends} == {"sent"}
    kinds = [row.kind for row in await session.scalars(select(WrittenAhead))]
    assert sorted(set(kinds)) == ["news", "question"] and len(kinds) == 6

    hubspot = FakeHubSpot()
    add_strategy_tasks(hubspot, DASH_NOW.date())
    tasks = {row.hubspot_task_id for row in actions.values()}
    assert set(hubspot.tasks) == tasks
    done = next(row for row in actions.values() if row.status == "done")
    assert hubspot.tasks[done.hubspot_task_id or ""].properties["hs_task_status"] == "COMPLETED"
