"""Core Signal's growth numbers in the research (PLAN-V29 T2-3, choice 14): built, but off.

What it proves (the plan's "Done when"):
- no key means no call and no error;
- with a key and the switch on, a company is read once a month;
- the credit cap holds, and a timeout isn't retried;
- the growth facts reach the card with their source, and fast_growth follows the numbers.
A fake Core Signal answers from saved samples in the shape its docs show (tests/core/
coresignal_fake.py), so no test costs a credit or reaches the network. Made-up companies only.
"""

import shutil
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql
from pydantic import ValidationError
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.context import CreditMeter, ResearchContext
from apps.lead_finder.coresignal_company import (
    HUBSPOT_MAYBE_WAITING,
    HUBSPOT_WAITING,
    JOBS_HUBSPOT_MAYBE_WAITING,
    JOBS_HUBSPOT_WAITING,
    PROBLEM,
    SOURCE_URL,
    GrowthLookup,
    change_in_12_months,
    domain_of,
    growth_for_card,
    growth_headcount,
    growth_problem_of,
    growth_sign,
    growth_state_in,
    growth_state_of,
    kept_from_core_signal,
    look_up_growth,
    same_company,
    wants_growth,
    with_growth_sign,
)
from apps.lead_finder.fields import TriggerFound
from apps.lead_finder.research import ResearchRequest, research_company
from apps.lead_finder.rules import RULE_FILES, RULES_DIR, LeadFinderRules, load_rules, read_rules
from apps.lead_finder.scoring import judge
from apps.lead_finder.tables import CoreSignalDetails, Lead
from core.config import Settings, get_settings
from core.coresignal import client as coresignal_client
from core.coresignal.client import CREDITS_PER_COMPANY
from core.coresignal.details import CoreSignalCompany
from core.coresignal.errors import (
    CoreSignalError,
    CoreSignalMonthSpent,
    CoreSignalOutOfCredits,
    CoreSignalTimeout,
    CoreSignalUnavailable,
)
from core.coresignal.growth import newest_by_domain, save_snapshot
from core.coresignal.ledger import Purpose
from core.coresignal.models import CompanyGrowth
from core.coresignal.record import GrowthRecord, read_record
from core.hubspot.matching import HubSpotMatch
from core.hubspot.models import HubSpotCompany, HubSpotOffice
from tests.conftest import alembic_config, server_conninfo
from tests.core.coresignal_fake import (
    NORTHWIND,
    NORTHWIND_ANSWER,
    NORTHWIND_EMAIL,
    NOT_KEPT_CONTACTS,
    SAMPLE_HIRING,
    SAMPLE_LOGISTICS,
    FakeCoreSignal,
    rules_with_coresignal,
    rules_without_coresignal,
)
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import NEWS, FakeClaude, fact, make_facts

db = pytest.mark.integration
RULES = rules_with_coresignal(load_rules())  # Core Signal listed in size.growth_sources
OFF = rules_without_coresignal(load_rules())  # Core Signal listed nowhere
SETTINGS = Settings(_env_file=None)
READ_ON = datetime(2026, 11, 2, 9, 0, tzinfo=UTC)
TODAY = date(2026, 11, 2)


def details(**changes: Any) -> CoreSignalCompany:
    """Northwind's numbers as the lookup keeps them: 250 to 310 people (24%), 14 job ads open,
    with the company's own details from the same read (PLAN-V34 T5-1)."""
    base = CoreSignalCompany(
        website=NORTHWIND,
        name="Northwind Logistics Pty Ltd",
        country="Australia",
        headcount_now=310,
        headcount_12m_ago=250,
        open_jobs=14,
        fetched_at=READ_ON,
        company=read_record(NORTHWIND_ANSWER, details=True).details,
    )
    return base.model_copy(update=changes)


async def lookup(
    session: AsyncSession,
    client: FakeCoreSignal | None,
    *,
    website: str | None = NORTHWIND,
    credits: CreditMeter | None = None,
    now: datetime = READ_ON,
    run_id: uuid.UUID | None = None,
) -> GrowthLookup:
    return await look_up_growth(
        client,
        session,
        website=website,
        settings=SETTINGS,
        credits=credits if credits is not None else CreditMeter(280),
        now=now,
        run_id=run_id,
    )


async def saved_rows(session: AsyncSession) -> list[CoreSignalDetails]:
    return list((await session.scalars(select(CoreSignalDetails))).all())


# --- On in the rules file (since 4 Dec 2026) ----------------------------------------------------


def test_core_signal_is_on_in_the_rules_file_and_its_numbers_are_the_plans() -> None:
    size = load_rules().criteria.size
    assert size.growth_sources == ["core_signal"]  # on since 4 Dec 2026, on Al-khair's word
    assert wants_growth(load_rules()) and not wants_growth(OFF)
    numbers = size.growth_numbers
    assert (numbers.sign, numbers.headcount_change_pct, numbers.open_jobs) == (
        "fast_growth",
        20,
        10,
    )
    assert numbers.sign in OFF.criteria.score.growth_signs  # it counts as growth first (T1-3)
    tbc = {note.key for note in OFF.criteria.tbc}
    assert {"size.growth_sources", "size.growth_numbers"} <= tbc


def test_it_is_wanted_only_when_listed() -> None:
    """Whether a HubSpot company's website may go is the privacy rule's, after the HubSpot match
    (`kept_from_core_signal`, below), not the rules'."""
    assert wants_growth(RULES) and not wants_growth(OFF)


def copy_rules(target: Path) -> Path:
    for name in RULE_FILES:
        shutil.copy(RULES_DIR / f"{name}.yaml", target / f"{name}.yaml")
    return target


def edit(path: Path, old: str, new: str) -> None:
    content = path.read_text(encoding="utf-8")
    assert old in content, f"{old!r} not found in {path.name}"
    path.write_text(content.replace(old, new), encoding="utf-8")


@pytest.mark.parametrize(
    ("old", "new", "words"),
    [
        (
            "growth_sources: [core_signal]",
            "growth_sources: [core_signal, core_signal]",
            "lists a source twice",
        ),
        ("growth_sources: [core_signal]", "growth_sources: [signal_hire]", "growth_sources"),
        ("    sign: fast_growth", "    sign: long_tenure", "must be one of score.growth_signs"),
        ("    headcount_change_pct: 20", "    headcount_change_pct: 0", "headcount_change_pct"),
        ("    open_jobs: 10", "    open_jobs: -1", "open_jobs"),
    ],
)
def test_a_wrong_growth_rule_stops_start_up(tmp_path: Path, old: str, new: str, words: str) -> None:
    rules_dir = copy_rules(tmp_path)
    edit(rules_dir / "criteria.yaml", old, new)
    with pytest.raises(ValidationError, match=words):
        read_rules(rules_dir)


def test_the_rules_file_alone_switches_it_on_and_off(tmp_path: Path) -> None:
    rules_dir = copy_rules(tmp_path)
    assert wants_growth(read_rules(rules_dir))  # as shipped since 4 Dec 2026
    edit(rules_dir / "criteria.yaml", "growth_sources: [core_signal]", "growth_sources: []")
    edit(rules_dir / "criteria.yaml", "trigger_sources: [core_signal]", "trigger_sources: []")
    assert not wants_growth(read_rules(rules_dir))


# --- When fast growth follows the numbers (pure code) ---------------------------------------------


@pytest.mark.parametrize(
    ("now", "before", "jobs", "sign"),
    [
        (310, 250, 14, "fast_growth"),  # 24% and 14 job ads
        (240, 200, None, "fast_growth"),  # exactly 20%
        (239, 200, None, None),  # 19.5%: never rounded up to 20%
        (200, 200, 10, "fast_growth"),  # exactly 10 job ads, no growth
        (200, 200, 9, None),
        (150, 250, 30, "fast_growth"),  # shrinking, but 30 job ads open
        (100, 0, None, None),  # nothing to compare with
        (None, 200, None, None),
        (310, None, 3, None),  # 12 months ago not known
    ],
)
def test_fast_growth_follows_the_numbers(
    now: int | None, before: int | None, jobs: int | None, sign: str | None
) -> None:
    growth, problem = growth_for_card(
        details(headcount_now=now, headcount_12m_ago=before, open_jobs=jobs),
        "Northwind Logistics",
        RULES,
    )
    assert problem is None and growth is not None
    assert growth.added_sign == sign
    assert (growth_sign(growth, RULES) is None) == (sign is None)


def test_the_marks_come_from_the_rules() -> None:
    stricter = rules_with_coresignal(load_rules(), headcount_change_pct=30, open_jobs=20)
    growth, _ = growth_for_card(details(), "Northwind Logistics", stricter)  # 24%, 14 job ads
    assert growth is not None and growth.added_sign is None


def test_the_change_is_in_per_cent_to_one_place() -> None:
    assert change_in_12_months(310, 250) == 24.0
    assert change_in_12_months(239, 200) == 19.5
    assert change_in_12_months(150, 250) == -40.0
    assert change_in_12_months(5, 0) is None and change_in_12_months(None, 3) is None


def test_the_sign_names_core_signal_and_only_the_numbers_that_met_their_mark() -> None:
    growth, _ = growth_for_card(details(), "Northwind", RULES)
    sign = growth_sign(growth, RULES)
    assert sign == TriggerFound(
        id="fast_growth",
        what_happened=(
            "Core Signal: its headcount grew 24% in 12 months (250 to 310), and it has 14 job "
            "ads open."
        ),
        date="2026-11-02",  # the day Core Signal was read, so the sign ages like any other
        source_url=SOURCE_URL,
        label="confirmed",
    )
    jobs_only, _ = growth_for_card(details(headcount_12m_ago=300), "Northwind", RULES)
    words = growth_sign(jobs_only, RULES)
    assert words is not None and words.what_happened == "Core Signal: it has 14 job ads open."


def test_the_sign_is_dated_the_melbourne_day_the_card_shows() -> None:
    """A read at 1:30 am on 2 Dec in Melbourne is still 1 Dec in UTC. The card says "Core Signal,
    2 Dec", and the sign and the shrinking dampener's numbers from the same read say 2 Dec too,
    never the UTC day (PLAN-V30's review)."""
    late = datetime(2026, 12, 1, 14, 30, tzinfo=UTC)  # 2 Dec, 1:30 am in Melbourne
    growth, _ = growth_for_card(details(fetched_at=late), "Northwind", RULES)
    assert growth is not None and growth.read_on == date(2026, 12, 2)
    assert growth.words == "310 staff, up 24% in 12 months (Core Signal, 2 Dec)"
    sign = growth_sign(growth, RULES)
    assert sign is not None and sign.date == "2026-12-02"
    headcount = growth_headcount(growth)
    assert headcount is not None and headcount.read_on == "2026-12-02"


@pytest.mark.parametrize(
    ("asked", "found", "same"),
    [
        ("Northwind", "Northwind Logistics Pty Ltd", True),  # one starts the other
        ("Northwind Logistics", "Northwind Logistics Pty Ltd", True),
        ("Northwind Traders", "Northwind", True),
        ("Northwind", None, True),  # no name: taken on its website
        ("Northwind", "Southwind Holdings", False),
        ("Sample Logistics", "Northwind Logistics", False),
    ],
)
def test_the_record_found_by_the_website_must_be_the_same_company(
    asked: str, found: str | None, same: bool
) -> None:
    assert same_company(asked, found) is same


def test_another_companys_record_is_not_used_and_the_card_says_so() -> None:
    growth, problem = growth_for_card(details(name="Southwind Holdings"), "Northwind", RULES)
    assert growth is None
    assert problem == (
        f"{PROBLEM}: Core Signal's record for {NORTHWIND} is Southwind Holdings, another company, "
        "so its numbers aren't used."
    )


def test_the_sign_joins_claudes_once_and_the_score_counts_it_as_growth() -> None:
    """Claude found fast growth in the news too: both stay, the same sign is never two signs, and
    a lead with only an office sign becomes growth-first's Tier A or B material."""
    claudes = TriggerFound(
        id="fast_growth",
        what_happened="Northwind is hiring 60 people.",
        date="2026-10-20",
        source_url=NEWS,
        label="confirmed",
    )
    with_claudes = make_facts(triggers=[claudes])
    growth, _ = growth_for_card(details(), "Northwind", RULES)
    once = with_growth_sign(with_claudes, growth, RULES)
    twice = with_growth_sign(once, growth, RULES)
    assert [sign.source_url for sign in twice.triggers] == [NEWS, SOURCE_URL]

    lease_only = make_facts(triggers=[make_facts().triggers[0]])  # a lease ending, no growth
    assert lease_only.triggers[0].id == "lease_ending"
    before = judge(lease_only, HubSpotMatch(status="new"), RULES, TODAY)
    after = judge(
        with_growth_sign(lease_only, growth, RULES), HubSpotMatch(status="new"), RULES, TODAY
    )
    assert before.tier == "C"  # growth first: no growth sign, Tier C at most
    assert after.triggers[0].trigger.id == "fast_growth"
    assert after.triggers[0].strength == "very_high"
    assert after.score > before.score and after.tier in ("A", "B")


def test_no_numbers_or_none_that_met_their_mark_add_no_sign() -> None:
    facts = make_facts()
    assert with_growth_sign(facts, None, RULES) is facts
    steady, _ = growth_for_card(details(headcount_now=255, open_jobs=2), "Northwind", RULES)
    assert with_growth_sign(facts, steady, RULES) is facts


@pytest.mark.parametrize(
    ("website", "domain"),
    [
        ("northwind.com.au", "northwind.com.au"),
        ("https://www.Northwind.com.au/about", "northwind.com.au"),
        ("careers.northwind.com.au", "careers.northwind.com.au"),
        ("northwind", None),
        ("", None),
        (None, None),
    ],
)
def test_core_signal_is_asked_by_a_bare_domain(website: str | None, domain: str | None) -> None:
    assert domain_of(website) == domain


# --- No key, no call, no error --------------------------------------------------------------------


def no_client_may_be_made(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(*args: object, **kwargs: object) -> None:
        raise AssertionError("a Core Signal client was made")

    monkeypatch.setattr(coresignal_client.HttpCoreSignal, "__init__", refuse)


def northwind_facts() -> Any:
    """Claude's facts for Northwind: no website of its own, so the one asked with is used."""
    return make_facts(name="Northwind Logistics", website=fact(None))


async def research_northwind(
    session: AsyncSession,
    rules: LeadFinderRules,
    *,
    coresignal: FakeCoreSignal | None = None,
    context: ResearchContext | None = None,
    website: str = NORTHWIND,
    company: str = "Northwind Logistics",
    settings: Settings | None = None,
) -> Any:
    request = ResearchRequest(company=company, city="Melbourne", website=website)
    return await research_company(
        session,
        FakeEmbedder(),
        FakeClaude(facts=northwind_facts().model_copy(update={"name": company})),
        rules,
        settings or get_settings(),
        request,
        context=context,
        coresignal=coresignal,
    )


@db
async def test_no_key_means_no_call_and_no_error(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Core Signal is listed in the rules, but the tests have no key: no client is made, nothing is
    asked, and the card says nothing about it."""
    no_client_may_be_made(monkeypatch)
    card = await research_northwind(session, RULES)

    assert card.growth is None
    assert not [line for line in card.problems if "Core Signal" in line]
    assert SOURCE_URL not in {sign.trigger.source_url for sign in card.triggers}
    assert await saved_rows(session) == []


@db
async def test_with_the_switch_off_nothing_is_asked_even_with_a_key(session: AsyncSession) -> None:
    fake = FakeCoreSignal()
    card = await research_northwind(session, OFF, coresignal=fake)

    assert fake.calls == [] and card.growth is None


@db
async def test_a_company_from_hubspot_is_never_sent(session: AsyncSession) -> None:
    """A watchlist company: nothing is asked, not even the free job ad search, which sends the
    website too, and the card says why in plain words. Calmly: nothing failed, so its Growth part
    is none, not failed."""
    fake = FakeCoreSignal()
    card = await research_northwind(
        session, RULES, coresignal=fake, context=ResearchContext(origin="hubspot")
    )
    assert fake.asked == [] and card.growth is None
    assert (card.growth_state, card.growth_problem) == ("none", WAITING_WORDS)
    assert HUBSPOT_WAITING in card.problems


# --- A HubSpot company's website never goes (PLAN-V29's L5, core/coresignal/privacy.py) -----------

WAITING_WORDS = (
    "The company is in HubSpot, so its numbers were not read. HubSpot companies go to Core Signal "
    "only after Levi's OK."
)


async def in_our_copy(session: AsyncSession, domain: str | None = NORTHWIND) -> None:
    """Our HubSpot copy has Northwind, with this website."""
    session.add(
        HubSpotCompany(
            hubspot_id="901", name="Northwind Logistics Pty Ltd", domain=domain, source="export"
        )
    )
    await session.commit()


@db
async def test_a_typed_company_hubspot_already_has_is_never_sent(session: AsyncSession) -> None:
    """A person typed Northwind, and our HubSpot copy has its website. The research's HubSpot
    match comes before the growth step, so its website never goes (PLAN-V30's review)."""
    await in_our_copy(session)
    fake = FakeCoreSignal()
    card = await research_northwind(session, RULES, coresignal=fake)

    assert card.hubspot.hubspot_id == "901"
    assert fake.asked == [] and card.growth is None
    assert (card.growth_state, card.growth_problem) == ("none", WAITING_WORDS)
    saved = await session.scalar(select(Lead.card).where(Lead.id == card.id))
    assert saved is not None and saved["growth_problem"] == WAITING_WORDS
    assert growth_state_in(saved) == saved["growth_state"] == "none"  # the company page's hook


@db
async def test_a_company_the_match_gives_a_hubspot_id_is_never_sent(session: AsyncSession) -> None:
    """Our copy has Northwind under another website: the match finds it by its name, and its
    HubSpot id is enough. Nobody worked it lately, so a Find new leads run keeps it (quiet)."""
    await in_our_copy(session, domain="northwind-group.com.au")
    fake = FakeCoreSignal()
    card = await research_northwind(session, RULES, coresignal=fake)

    assert (card.hubspot.hubspot_id, card.hubspot.matched_by) == ("901", "name")
    assert fake.asked == [] and card.growth_problem == WAITING_WORDS


@db
async def test_a_hubspot_companys_saved_numbers_are_shown_and_nothing_is_paid(
    session: AsyncSession,
) -> None:
    """A snapshot from 3 days ago is free to show. No read and no job ad search: the card says the
    job ads weren't searched, and has no office roles sign."""
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=read_record(NORTHWIND_ANSWER),
        purpose="trigger",
        read_at=datetime.now(UTC) - timedelta(days=3),
    )
    await session.commit()
    fake = FakeCoreSignal()
    card = await research_northwind(
        session, RULES, coresignal=fake, context=ResearchContext(origin="hubspot")
    )

    assert fake.asked == [] and fake.credits_used == 0
    assert card.growth is not None and card.growth.headcount_au == 280
    assert card.growth_problem is None and HUBSPOT_WAITING not in card.problems
    assert card.growth_state == "numbers"
    assert JOBS_HUBSPOT_WAITING in card.problems
    assert "office_roles_hiring" not in {sign.id for sign in card.facts.triggers}


MAYBE_WORDS = (
    "The company may be in HubSpot, so its numbers were not read. HubSpot companies go to Core "
    "Signal only after Levi's OK."
)


async def a_maybe_in_our_copy(session: AsyncSession) -> None:
    """Our HubSpot copy has a Northwind Logistics with no website and an office in Sydney only:
    the same name in another city, so the research's match is a maybe (PLAN-V27 choice 26)."""
    session.add(
        HubSpotCompany(
            hubspot_id="902", name="Northwind Logistics Pty Ltd", domain=None, source="export"
        )
    )
    await session.flush()
    session.add(HubSpotOffice(hubspot_company_id="902", label="Sydney"))
    await session.commit()


@db
async def test_a_company_the_match_is_unsure_about_is_never_sent(session: AsyncSession) -> None:
    """PLAN-V30's review: a maybe names no company, so it has no HubSpot id, but it may be one.
    While HubSpot companies may not go, it is held back too, the rule failing closed, and the
    card says so calmly, in the same words but \"may be\" (TBC with Al-khair)."""
    await a_maybe_in_our_copy(session)
    fake = FakeCoreSignal()
    card = await research_northwind(session, RULES, coresignal=fake)

    assert (card.hubspot.status, card.hubspot.hubspot_id) == ("possible_match", None)
    assert fake.asked == [] and card.growth is None
    assert (card.growth_state, card.growth_problem) == ("none", MAYBE_WORDS)
    assert HUBSPOT_MAYBE_WAITING in card.problems and HUBSPOT_WAITING not in card.problems


@db
async def test_a_maybes_saved_numbers_are_shown_and_no_job_ad_is_searched(
    session: AsyncSession,
) -> None:
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=read_record(NORTHWIND_ANSWER),
        purpose="trigger",
        read_at=datetime.now(UTC) - timedelta(days=3),
    )
    await a_maybe_in_our_copy(session)
    fake = FakeCoreSignal()
    card = await research_northwind(session, RULES, coresignal=fake)

    assert fake.asked == [] and card.growth is not None and card.growth_state == "numbers"
    assert JOBS_HUBSPOT_MAYBE_WAITING in card.problems
    assert JOBS_HUBSPOT_WAITING not in card.problems


@db
async def test_with_levis_ok_a_maybe_is_read(session: AsyncSession) -> None:
    await a_maybe_in_our_copy(session)
    fake = FakeCoreSignal(job_ids=[])
    card = await research_northwind(
        session,
        RULES,
        coresignal=fake,
        settings=get_settings().model_copy(update={"coresignal_hubspot_ok": True}),
    )
    assert card.hubspot.status == "possible_match"
    assert fake.calls == [NORTHWIND] and card.growth is not None


@db
async def test_with_levis_ok_a_hubspot_company_is_read(session: AsyncSession) -> None:
    await in_our_copy(session)
    fake = FakeCoreSignal(job_ids=[])
    card = await research_northwind(
        session,
        RULES,
        coresignal=fake,
        context=ResearchContext(origin="hubspot"),
        settings=get_settings().model_copy(update={"coresignal_hubspot_ok": True}),
    )
    assert fake.calls == [NORTHWIND] and card.growth is not None
    assert not [line for line in card.problems if "Levi's OK" in line]


@db
async def test_the_rule_is_the_one_rule_and_fails_closed(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A HubSpot company: from HubSpot, a HubSpot id, or a website our copy has. Levi's OK lets
    each go. A rule that can't be checked keeps the company back."""
    await in_our_copy(session)
    ok = SETTINGS.model_copy(update={"coresignal_hubspot_ok": True})

    async def kept(settings: Settings = SETTINGS, **company: Any) -> bool:
        asked: dict[str, Any] = {"origin": "typed", "hubspot_id": None, "website": SAMPLE_LOGISTICS}
        return await kept_from_core_signal(session, settings, **{**asked, **company})

    assert not await kept()  # not in our copy: it may go
    hubspot_companies: list[dict[str, Any]] = [
        {"origin": "hubspot"},
        {"hubspot_id": "77"},
        {"website": "https://www.Northwind.com.au/about"},  # its domain is in our copy
        {"maybe": True},  # an unsure match: it may be one (PLAN-V30's review)
    ]
    for company in hubspot_companies:
        assert await kept(**company), company
        assert not await kept(ok, **company), company

    async def broken(*args: object, **kwargs: object) -> bool:
        raise RuntimeError("a bug")

    monkeypatch.setattr("apps.lead_finder.coresignal_company.held_back", broken)
    assert await kept()


@db
async def test_without_a_client_only_a_saved_copy_is_used(session: AsyncSession) -> None:
    """A re-fill passes no client: it reads the saved copy, and never pays."""
    assert (await lookup(session, None)) == GrowthLookup()
    await lookup(session, FakeCoreSignal())  # one read, saved
    again = await lookup(session, None, now=READ_ON + timedelta(days=5))
    assert again.from_saved and again.details == details()
    assert again.credits_used == 0


@db
async def test_a_company_with_no_website_is_not_asked(session: AsyncSession) -> None:
    fake = FakeCoreSignal()
    assert await lookup(session, fake, website=None) == GrowthLookup()
    assert fake.calls == []


# --- Read once a month ----------------------------------------------------------------------------


@db
async def test_a_company_is_read_once_and_saved(session: AsyncSession) -> None:
    fake, credits = FakeCoreSignal(), CreditMeter(280)
    found = await lookup(session, fake, credits=credits)

    assert found.details == details()
    assert (found.from_saved, found.credits_used, found.problems) == (False, 14, [])
    assert fake.calls == [NORTHWIND] and credits.used == CREDITS_PER_COMPANY
    (row,) = await saved_rows(session)
    assert (row.domain, row.fetched_at) == (NORTHWIND, READ_ON)
    assert set(row.details) == set(CoreSignalCompany.model_fields)  # counts, a name, details
    # PLAN-V34 T5-1: the company's own phone and email, and its leaders' names and titles, are
    # kept (choices 33 and 34); a person's email, mobile or profile never is
    text = str(row.details)
    assert text.count("@") == 1 and NORTHWIND_EMAIL in text
    for word in (*NOT_KEPT_CONTACTS, "network.example"):
        assert word not in text, word


@db
async def test_a_second_read_within_the_month_uses_the_saved_copy_and_asks_nothing(
    session: AsyncSession,
) -> None:
    await lookup(session, FakeCoreSignal())
    second, credits = FakeCoreSignal(), CreditMeter(280)
    found = await lookup(session, second, credits=credits, now=READ_ON + timedelta(days=29))

    assert found.from_saved and found.details == details()
    assert found.credits_used == 0 and credits.used == 0
    assert second.calls == []


@db
async def test_a_copy_older_than_a_month_is_read_again_in_its_place(session: AsyncSession) -> None:
    await lookup(session, FakeCoreSignal())
    later = FakeCoreSignal()
    found = await lookup(session, later, now=READ_ON + timedelta(days=31))

    assert not found.from_saved and found.credits_used == 14 and later.calls == [NORTHWIND]
    (row,) = await saved_rows(session)  # the new copy took the place of the old one
    assert row.fetched_at == READ_ON + timedelta(days=31)


@db
async def test_a_website_core_signal_does_not_know_costs_nothing(session: AsyncSession) -> None:
    fake, credits = FakeCoreSignal(answers={}), CreditMeter(280)
    found = await lookup(session, fake, credits=credits)

    assert found == GrowthLookup() and credits.used == 0
    assert fake.calls == [NORTHWIND] and await saved_rows(session) == []


# --- The credit cap, and failures -----------------------------------------------------------------


@db
async def test_the_run_cap_holds(session: AsyncSession) -> None:
    """One meter for the whole run: 14 credits read one company, and the next isn't read."""
    credits, fake = CreditMeter(14), FakeCoreSignal()
    first = await lookup(session, fake, credits=credits)
    second = await lookup(session, fake, website=SAMPLE_LOGISTICS, credits=credits)

    assert first.details is not None and credits.used == 14
    assert second.details is None and second.credits_used == 0
    assert second.problems == [
        f"{PROBLEM}: this run has used its 14 Core Signal credits, so they were not read."
    ]
    assert fake.calls == [NORTHWIND]  # no second paid call


@db
async def test_a_run_that_may_not_spend_reads_saved_copies_only(session: AsyncSession) -> None:
    fake = FakeCoreSignal()
    found = await lookup(session, fake, credits=CreditMeter(0))
    assert found.problems == [
        f"{PROBLEM}: this run reads saved copies only, so they were not read."
    ]
    assert fake.calls == []


@db
async def test_a_timeout_is_not_asked_again_and_its_credits_stay_counted(
    session: AsyncSession,
) -> None:
    slow = CoreSignalTimeout("Core Signal took too long", "It didn't answer in time.")
    fake, credits = FakeCoreSignal(failure=slow), CreditMeter(280)
    found = await lookup(session, fake, credits=credits)

    assert fake.calls == [NORTHWIND]  # one try only
    assert found.details is None
    assert found.problems == [f"{PROBLEM}: Core Signal took too long. It didn't answer in time."]
    assert credits.used == found.credits_used == 14  # it may have been charged
    assert await saved_rows(session) == []


@pytest.mark.parametrize(
    "failure",
    [
        CoreSignalError("Core Signal had a problem", "Error 502.", status=502, maybe_charged=True),
        CoreSignalError("Core Signal is busy", "Later.", status=503, maybe_charged=True),
        CoreSignalUnavailable(
            "Core Signal can't be reached", "The connection was lost.", maybe_charged=True
        ),
    ],
)
@db
async def test_a_failure_that_may_have_been_charged_keeps_its_credits_in_the_runs_meter(
    session: AsyncSession, failure: CoreSignalError
) -> None:
    """PLAN-V30's review: a 5xx or a connection lost after the request was sent may have been
    charged, so the run's meter doesn't give its credits back (TBC until T1-4)."""
    credits = CreditMeter(280)
    fake = FakeCoreSignal(failure=failure)
    found = await lookup(session, fake, credits=credits)
    assert fake.calls == [NORTHWIND]  # one try only
    assert found.problems == [f"{PROBLEM}: {failure.title}. {failure.detail}"]
    assert credits.used == found.credits_used == 14


@pytest.mark.parametrize(
    "failure",
    [
        CoreSignalUnavailable("Core Signal refused the key", "An admin needs to check it."),
        CoreSignalOutOfCredits("Core Signal has no credits left", "The plan's are used up."),
    ],
)
@db
async def test_a_refused_answer_gives_its_credits_back(
    session: AsyncSession, failure: CoreSignalUnavailable
) -> None:
    credits = CreditMeter(280)
    found = await lookup(session, FakeCoreSignal(failure=failure), credits=credits)

    assert found.problems == [f"{PROBLEM}: {failure.title}. {failure.detail}"]
    assert credits.used == 0 and found.credits_used == 0  # only a 200 is charged


@db
async def test_a_bug_in_the_lookup_is_a_line_and_never_stops_the_lead(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def broken(*args: object, **kwargs: object) -> None:
        raise RuntimeError("a bug")

    monkeypatch.setattr("apps.lead_finder.coresignal_company.save_details", broken)
    found = await lookup(session, FakeCoreSignal())
    assert found.problems == [f"{PROBLEM}: they couldn't be read."]


# --- On the card ----------------------------------------------------------------------------------


@db
async def test_the_growth_facts_reach_the_card_with_their_source_and_add_fast_growth(
    session: AsyncSession,
) -> None:
    fake = FakeCoreSignal(job_ids=[])  # no job ads: the office roles are tested apart
    card = await research_northwind(session, RULES, coresignal=fake)

    assert fake.calls == [NORTHWIND]
    growth = card.growth
    assert growth is not None
    assert (growth.source, growth.url, growth.website) == ("core_signal", SOURCE_URL, NORTHWIND)
    assert (growth.headcount_now, growth.headcount_12m_ago, growth.open_jobs) == (310, 250, 14)
    assert growth.headcount_change_12m == 24.0
    assert growth.added_sign == "fast_growth"
    assert growth.company == "Northwind Logistics Pty Ltd"
    # PLAN-V30 T2-4: the sign counts Australia first (230 to 280), and the read's Series B and new
    # COO are signs of their own
    assert (growth.headcount_au, growth.headcount_au_12m_ago) == (280, 230)
    ours = [sign for sign in card.triggers if sign.trigger.source_url == SOURCE_URL]
    assert [sign.trigger.id for sign in ours] == ["fast_growth", "capital_raise", "new_leader"]
    assert ours[0].trigger.what_happened == (
        "Core Signal: its headcount in Australia grew 21.7% in 12 months (230 to 280), and it has "
        "14 job ads open."
    )
    assert [sign.strength for sign in ours] == ["very_high", "high", "medium"]

    saved = await session.scalar(select(Lead.card).where(Lead.id == card.id))
    assert saved is not None and saved["growth"]["headcount_change_12m"] == 24.0
    assert any(sign["source_url"] == SOURCE_URL for sign in saved["facts"]["triggers"])


@db
async def test_no_database_connection_is_held_while_core_signal_answers(
    session: AsyncSession,
) -> None:
    """As for Signal Hire: the transaction ends before Core Signal is asked, so a slow answer
    never holds a database connection (PLAN-V29 T2-4's review)."""
    seen: list[bool] = []

    class Watching(FakeCoreSignal):
        async def company_by_website(
            self, website: str, *, purpose: Purpose, run_id: uuid.UUID | None = None
        ) -> GrowthRecord | None:
            seen.append(session.in_transaction())
            return await super().company_by_website(website, purpose=purpose, run_id=run_id)

    card = await research_northwind(session, RULES, coresignal=Watching())

    assert card.growth is not None
    assert seen == [False]  # the transaction had ended before Core Signal was asked


@db
async def test_numbers_under_the_marks_reach_the_card_but_add_no_sign(
    session: AsyncSession,
) -> None:
    fake = FakeCoreSignal(job_ids=[])
    card = await research_northwind(
        session, RULES, coresignal=fake, website=SAMPLE_LOGISTICS, company="Sample Logistics"
    )

    assert card.growth is not None and card.growth.added_sign is None
    assert (card.growth.headcount_change_12m, card.growth.open_jobs) == (5.0, 3)
    assert SOURCE_URL not in {sign.trigger.source_url for sign in card.triggers}


@db
async def test_another_companys_record_leaves_the_card_without_growth(
    session: AsyncSession,
) -> None:
    """Sample Hiring's record, found by a website the research had wrong, isn't Northwind's."""
    fake = FakeCoreSignal()
    card = await research_northwind(session, RULES, coresignal=fake, website=SAMPLE_HIRING)

    assert card.growth is None
    assert any("is Sample Hiring, another company" in line for line in card.problems)
    assert SOURCE_URL not in {sign.trigger.source_url for sign in card.triggers}


@db
async def test_a_runs_companies_share_one_meter(session: AsyncSession) -> None:
    """A run passes its meter in the context, so its companies can't spend more than the cap."""
    meter = CreditMeter(14)
    first = await research_northwind(
        session,
        RULES,
        coresignal=FakeCoreSignal(),
        context=ResearchContext(coresignal_credits=meter),
    )
    second = await research_northwind(
        session,
        RULES,
        coresignal=FakeCoreSignal(),
        context=ResearchContext(coresignal_credits=meter),
        website=SAMPLE_LOGISTICS,
        company="Sample Logistics",
    )
    assert first.growth is not None and second.growth is None
    assert any("this run has used its 14 Core Signal credits" in line for line in second.problems)


# --- The month's snapshot and the call's purpose (PLAN-V30) ---------------------------------------


@db
async def test_a_paid_read_keeps_the_months_growth_snapshot_too(session: AsyncSession) -> None:
    """The research's read is kept whole as the company's snapshot for the month (purpose
    research), so later screens and `rejudge` can read it for free. The call says its purpose
    and the run that asked."""
    fake, run = FakeCoreSignal(), uuid.uuid4()
    found = await lookup(session, fake, run_id=run)

    assert found.details == details() and found.credits_used == 14
    assert [(item.kind, item.purpose, item.run_id) for item in fake.asked] == [
        ("enrich", "research", run)
    ]
    snapshot = await newest_by_domain(session, NORTHWIND)
    assert snapshot is not None
    assert (snapshot.purpose, snapshot.read_at, snapshot.month) == (
        "research",
        READ_ON,
        date(2026, 11, 1),
    )
    assert snapshot.record.headcount_now == 310 and snapshot.record.headcount_au == 280
    assert snapshot.record.leaders_joined[0].title == "Chief Operating Officer"
    assert "Jo Sample" not in str(snapshot.record.model_dump())


@db
async def test_a_saved_copy_reads_no_snapshot_and_pays_nothing(session: AsyncSession) -> None:
    await lookup(session, FakeCoreSignal())
    again = await lookup(session, FakeCoreSignal(), now=READ_ON + timedelta(days=3))
    assert again.from_saved
    rows = list((await session.scalars(select(CompanyGrowth))).all())
    assert len(rows) == 1  # only the paid read made one


@db
async def test_a_snapshot_that_cant_be_kept_never_loses_the_paid_numbers(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def broken(*args: object, **kwargs: object) -> None:
        raise RuntimeError("a bug")

    monkeypatch.setattr("apps.lead_finder.coresignal_company.save_snapshot", broken)
    found = await lookup(session, FakeCoreSignal())
    assert found.details == details() and found.problems == []
    assert (await saved_rows(session))[0].domain == NORTHWIND  # the saved copy is still kept
    assert await newest_by_domain(session, NORTHWIND) is None


@db
async def test_a_spent_month_is_a_line_and_its_credits_go_back(session: AsyncSession) -> None:
    spent = CoreSignalMonthSpent(
        "This month's Core Signal budget is used",
        "2,000 of its 2,000 credits are used, so nothing was read. Paid reads start again on "
        "1 Dec.",
    )
    credits = CreditMeter(280)
    found = await lookup(session, FakeCoreSignal(failure=spent), credits=credits)
    assert found.problems == [f"{PROBLEM}: {spent.title}. {spent.detail}"]
    assert credits.used == 0 and found.details is None


# --- Migration 0032 (integration) -----------------------------------------------------------------

MIGRATION = "0032_v29_coresignal"


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo). The shared
    test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_migcs"
    server = server_conninfo(settings)
    drop = sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name))
    with psycopg.connect(server, autocommit=True) as connection:
        connection.execute(drop)
        connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    try:
        yield settings.database_url(name), server_conninfo(settings, name)
    finally:
        with psycopg.connect(server, autocommit=True) as connection:
            connection.execute(drop)


def the_table(conninfo: str) -> tuple[object, list[str]]:
    """The table and its columns."""
    with psycopg.connect(conninfo, autocommit=True) as connection:
        table = connection.execute(
            "SELECT to_regclass('lead_finder.coresignal_details')"
        ).fetchone()
        columns = connection.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_schema = "
            "'lead_finder' AND table_name = 'coresignal_details' ORDER BY ordinal_position"
        ).fetchall()
    return (table[0] if table else None), [column for (column,) in columns]


@db
def test_0032_adds_the_saved_copies_after_0031_and_runs_down(scratch: tuple[str, str]) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    # One chain: 0031, then 0032, then the research reports (0033)
    assert script.get_revision(MIGRATION).down_revision == "0031_v29_lead_marks"
    assert script.get_revision("0033_v29_research").down_revision == MIGRATION
    assert len(script.get_heads()) == 1

    command.upgrade(config, "0031_v29_lead_marks")
    assert the_table(conninfo) == (None, [])

    command.upgrade(config, MIGRATION)
    assert the_table(conninfo) == (
        "lead_finder.coresignal_details",
        ["domain", "details", "fetched_at"],
    )
    insert = (
        "INSERT INTO lead_finder.coresignal_details (domain, details, fetched_at) "
        "VALUES (%s, '{}', now())"
    )
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(insert, (NORTHWIND,))
        with pytest.raises(psycopg.errors.UniqueViolation):
            connection.execute(insert, (NORTHWIND,))  # one saved copy for each website

    command.upgrade(config, "head")
    command.check(config)  # the model declares the same table

    command.downgrade(config, "0031_v29_lead_marks")
    assert the_table(conninfo) == (None, [])
    command.upgrade(config, "head")
    assert the_table(conninfo)[0] == "lead_finder.coresignal_details"


# --- The Growth part on the card (PLAN-V30 T1-1) and the newest snapshot first (T1-3) -------------


@db
async def test_a_card_with_numbers_has_the_whole_growth_part(session: AsyncSession) -> None:
    card = await research_northwind(session, RULES, coresignal=FakeCoreSignal())

    growth = card.growth
    assert growth is not None and card.growth_problem is None
    assert card.growth_state == "numbers"
    assert (growth.source, growth.source_name) == ("core_signal", "Core Signal")
    assert (growth.headcount_au, growth.au_scope) == (280, "australia")
    assert len(growth.headcount_line) == 13  # every month the answer had, oldest first
    assert growth.headcount_line[0].month < growth.headcount_line[-1].month
    assert (growth.open_jobs, growth.open_jobs_trend) == (14, "up")
    assert [item.count for item in growth.open_jobs_line] == [7, 9, 10, 12, 14]
    assert growth.read_on is not None
    assert growth.words is not None and growth.words.startswith("310 staff, up 24% in 12 months")
    saved = await session.scalar(select(Lead.card).where(Lead.id == card.id))
    assert saved is not None and saved["growth"]["headcount_au"] == 280
    assert "Jo Sample" not in str(saved["growth"])


@db
async def test_a_card_without_numbers_says_no_problem(session: AsyncSession) -> None:
    """Core Signal doesn't know the website: nothing is charged, and the card has no numbers and
    no problem, which is how it differs from a read that failed."""
    fake = FakeCoreSignal(answers={})
    card = await research_northwind(session, RULES, coresignal=fake)

    assert fake.calls == [NORTHWIND] and fake.credits_used == 0
    assert card.growth is None and card.growth_problem is None
    assert card.growth_state == "none"


@db
async def test_a_card_whose_read_failed_says_why(session: AsyncSession) -> None:
    slow = CoreSignalTimeout("Core Signal took too long", "It didn't answer in time.")
    card = await research_northwind(session, RULES, coresignal=FakeCoreSignal(failure=slow))

    assert card.growth is None and card.growth_state == "failed"
    assert card.growth_problem == "Core Signal took too long. It didn't answer in time."
    assert f"{PROBLEM}: Core Signal took too long. It didn't answer in time." in card.problems
    saved = await session.scalar(select(Lead.card).where(Lead.id == card.id))
    assert saved is not None
    assert saved["growth_problem"] == "Core Signal took too long. It didn't answer in time."
    assert growth_state_in(saved) == saved["growth_state"] == "failed"


def test_the_growth_problem_comes_from_the_cards_own_line() -> None:
    from apps.lead_finder.coresignal_company import growth_problem_in, growth_problem_of

    spent = f"{PROBLEM}: this run has used its 280 Core Signal credits, so they were not read."
    assert growth_problem_of(["Search failed.", spent]) == (
        "This run has used its 280 Core Signal credits, so they were not read."
    )
    assert growth_problem_of(["Search failed."]) is None
    assert growth_problem_of([HUBSPOT_WAITING]) == WAITING_WORDS
    assert growth_problem_in({"growth": None, "problems": [spent]}) is not None
    assert growth_problem_in({"growth": {"headcount_now": 10}, "problems": [spent]}) is None
    assert growth_problem_in({"problems": "not a list"}) is None


def test_only_a_read_that_failed_is_failed_and_a_hubspot_wait_is_calm() -> None:
    """The Growth part's state from the card's own line: a HubSpot company that waits for Levi's
    OK is none (nothing failed); a timeout and a run's credits used up are failed. Only the growth
    numbers' line decides it: the job ads' line never does."""
    timeout = f"{PROBLEM}: Core Signal took too long."
    spent = f"{PROBLEM}: this run has used its 280 Core Signal credits, so they were not read."
    jobs_line = JOBS_HUBSPOT_WAITING  # the job ads' line never decides the growth state
    assert growth_state_of(False, ["Search failed.", HUBSPOT_WAITING, jobs_line]) == "none"
    assert growth_state_of(False, [timeout]) == growth_state_of(False, [spent]) == "failed"
    assert growth_state_of(False, ["Search failed.", jobs_line]) == "none"
    assert growth_state_of(False, [f"{PROBLEM}:  "]) == "none"  # a line that says nothing
    assert growth_state_of(True, [timeout]) == "numbers"
    assert growth_state_in({"growth": None, "problems": [HUBSPOT_WAITING]}) == "none"
    # A maybe the privacy rule kept back waits too (PLAN-V30's review): calm, never failed
    assert growth_state_of(False, [HUBSPOT_MAYBE_WAITING, JOBS_HUBSPOT_MAYBE_WAITING]) == "none"
    assert growth_problem_of([HUBSPOT_MAYBE_WAITING]) == MAYBE_WORDS
    assert growth_state_in({"growth": None, "problems": [timeout]}) == "failed"
    assert growth_state_in({"growth": {"headcount_now": 10}, "problems": [timeout]}) == "numbers"
    assert growth_state_in({"problems": "not a list"}) == "none"


@db
async def test_a_fresh_snapshot_of_any_read_serves_the_research_free_and_whole(
    session: AsyncSession,
) -> None:
    """A tracking read a week before is the company's newest snapshot: the research reads it,
    asks Core Signal nothing, and the card has the whole record's numbers."""
    from core.coresignal.growth import save_snapshot
    from core.coresignal.record import read_record
    from tests.core.coresignal_fake import NORTHWIND_ANSWER

    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=read_record(NORTHWIND_ANSWER),
        purpose="tracking",
        read_at=datetime.now(UTC) - timedelta(days=7),
    )
    await session.commit()
    fake = FakeCoreSignal(job_ids=[])
    card = await research_northwind(session, RULES, coresignal=fake)

    assert fake.calls == [] and fake.credits_used == 0
    assert card.growth is not None and card.growth.headcount_au == 280
    assert card.growth.added_sign == "fast_growth"


@db
async def test_a_stale_snapshot_is_read_again_and_an_old_saved_copy_has_the_counts_only(
    session: AsyncSession,
) -> None:
    from core.coresignal.growth import save_snapshot
    from core.coresignal.record import read_record
    from tests.core.coresignal_fake import NORTHWIND_ANSWER

    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=read_record(NORTHWIND_ANSWER),
        purpose="tracking",
        read_at=READ_ON - timedelta(days=40),
    )
    await session.commit()
    fake = FakeCoreSignal()
    found = await lookup(session, fake)
    assert fake.calls == [NORTHWIND] and found.record is not None  # 40 days: read again

    # A saved copy with no snapshot (kept before PLAN-V30): its counts, nothing more
    await session.execute(delete(CompanyGrowth))
    await session.commit()
    again = await lookup(session, None, now=READ_ON + timedelta(days=2))
    assert again.from_saved and again.record is None
    growth, _ = growth_for_card(again.details or details(), "Northwind Logistics", RULES)
    assert growth is not None and growth.headcount_now == 310
    assert growth.headcount_au is None and growth.headcount_line == []
    assert growth.words == "310 staff, up 24% in 12 months (Core Signal, 2 Nov)"
