"""`rejudge` with Core Signal's newest numbers (PLAN-V30 T1-3, choice 13): the card's growth numbers
become the newest snapshot's, and Core Signal's fast_growth sign can go as well as come.

The judging is pure code (fast); `save_rejudged` reads the snapshots and saves the card on the
test database (`integration`). A fake Core Signal answers the research; nothing is paid. Made-up
companies only (Northwind).
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.coresignal_company import (
    PROBLEM,
    REGROW_DAYS,
    SOURCE_URL,
    build_details,
    growth_for_card,
    growth_problem_in,
    growth_problem_of,
    regrown_problems,
    with_growth_sign,
)
from apps.lead_finder.coresignal_signs import JOBS_PROBLEM
from apps.lead_finder.rejudge import (
    SIGN_CAME,
    SIGN_GONE,
    newest_snapshots,
    rejudge,
    save_rejudged,
)
from apps.lead_finder.research import ResearchRequest, research_company
from apps.lead_finder.rules import load_rules
from apps.lead_finder.tables import Lead
from core.config import get_settings
from core.coresignal.growth import GrowthSnapshot, read_on_of, save_snapshot
from core.coresignal.record import GrowthRecord, read_record
from tests.core.coresignal_fake import (
    NORTHWIND,
    NORTHWIND_ANSWER,
    FakeCoreSignal,
    growing_answer,
    rules_with_coresignal,
    rules_without_coresignal,
)
from tests.lead_finder.factories import FakeEmbedder, make_card
from tests.lead_finder.samples import FakeClaude, fact, make_facts

RULES = rules_with_coresignal(load_rules())  # Core Signal listed in size.growth_sources
OFF = rules_without_coresignal(load_rules())  # Core Signal listed nowhere
TODAY = date(2026, 12, 2)
FIRST_READ = datetime(2026, 11, 2, 9, 0, tzinfo=UTC)
LATER = datetime(2026, 12, 1, 22, 0, tzinfo=UTC)  # 2 Dec in Melbourne
COMPANY = "Northwind Logistics"


def flat_record(name: str = "Northwind Logistics Pty Ltd") -> GrowthRecord:
    """Northwind a month on: 200 to 210 people (5%) and 3 job ads, under both marks."""
    return read_record(
        growing_answer(
            name, NORTHWIND, newest=(2026, 11), counts=[210, *[205] * 11, 200], jobs=[3, 3, 3, 3]
        )
    )


def snapshot(record: GrowthRecord, read_at: datetime = LATER) -> GrowthSnapshot:
    return GrowthSnapshot(
        domain=NORTHWIND,
        month=date(read_at.year, read_at.month, 1),
        coresignal_id=None,
        hubspot_company_id=None,
        purpose="tracking",
        read_at=read_at,
        record=record,
    )


def card_with(record: GrowthRecord | None, read_at: datetime = FIRST_READ) -> dict[str, Any]:
    """A saved card of Northwind whose research read `record` on `read_at`: its growth numbers,
    and Core Signal's sign when they met the marks. None: Core Signal gave no numbers."""
    card = make_card(uuid.uuid4(), COMPANY)
    facts = make_facts(name=COMPANY, website=fact(NORTHWIND))
    growth = None
    if record is not None:
        details = build_details(record, NORTHWIND, read_at)
        growth, _ = growth_for_card(details, COMPANY, RULES, record=record)
        facts = with_growth_sign(facts, growth, RULES)
    card["facts"] = facts.model_dump(mode="json")
    card["growth"] = growth.model_dump(mode="json") if growth is not None else None
    return card


def ours(triggers: list[Any]) -> list[Any]:
    return [sign for sign in triggers if sign.source_url == SOURCE_URL]


# --- Judging (pure code) --------------------------------------------------------------------------


def test_the_sign_goes_when_the_newest_numbers_no_longer_meet_the_marks() -> None:
    card = card_with(read_record(NORTHWIND_ANSWER))  # 24% and 14 job ads: fast growth
    assert ours(make_facts().triggers) == []
    assert len([s for s in card["facts"]["triggers"] if s["source_url"] == SOURCE_URL]) == 1

    item = rejudge(COMPANY, "pass", 80, card, RULES, TODAY, snapshot=snapshot(flat_record()))

    assert item.regrown is not None
    assert (item.regrown.sign_was, item.regrown.sign_now) == (True, False)
    assert ours(item.regrown.facts.triggers) == []
    assert not [score for score in item.now.triggers if score.trigger.source_url == SOURCE_URL]
    growth = item.regrown.growth
    assert growth is not None and growth.added_sign is None
    assert (growth.headcount_now, growth.headcount_change_12m, growth.open_jobs) == (210, 5.0, 3)
    assert growth.read_at == LATER
    assert SIGN_GONE in item.changes


def test_the_sign_comes_when_the_newest_numbers_meet_the_marks() -> None:
    card = card_with(flat_record())  # no sign on the card
    item = rejudge(
        COMPANY, "pass", 60, card, RULES, TODAY, snapshot=snapshot(read_record(NORTHWIND_ANSWER))
    )

    assert item.regrown is not None
    assert (item.regrown.sign_was, item.regrown.sign_now) == (False, True)
    signs = {sign.id: sign for sign in ours(item.regrown.facts.triggers)}
    sign = signs["fast_growth"]
    assert sign.date == "2026-12-02"  # LATER's Melbourne day, which the card shows (not 1 Dec)
    assert item.regrown.growth is not None and item.regrown.growth.read_on == date(2026, 12, 2)
    # PLAN-V30 T2-4: the snapshot's Series B (June) and new COO (September) come too
    assert sorted(signs) == ["capital_raise", "fast_growth", "new_leader"]
    assert (signs["capital_raise"].date, signs["new_leader"].date) == ("2026-06-30", "2026-09-14")
    assert [booster.id for booster in item.regrown.facts.boosters][-1] == "can_pay"
    assert sorted(
        score.trigger.id for score in item.now.triggers if score.trigger.source_url == SOURCE_URL
    ) == ["capital_raise", "fast_growth", "new_leader"]
    assert SIGN_CAME in item.changes
    assert item.regrown.growth is not None and item.regrown.growth.headcount_au == 280


def test_a_card_whose_read_failed_gets_the_newest_numbers() -> None:
    item = rejudge(
        COMPANY,
        "pass",
        60,
        card_with(None),
        RULES,
        TODAY,
        snapshot=snapshot(read_record(NORTHWIND_ANSWER)),
    )
    assert item.regrown is not None and item.regrown.growth is not None
    assert item.regrown.sign_now


def test_a_snapshot_no_newer_than_the_cards_own_read_changes_nothing() -> None:
    card = card_with(read_record(NORTHWIND_ANSWER))
    older = snapshot(flat_record(), FIRST_READ - timedelta(days=30))
    item = rejudge(COMPANY, "pass", 80, card, RULES, TODAY, snapshot=older)
    plain = rejudge(COMPANY, "pass", 80, card, RULES, TODAY)

    assert item.regrown is None and item.now == plain.now
    assert SIGN_GONE not in item.changes


# In Melbourne days before TODAY (2 Dec): 1 Sep is 92 days, 31 Aug is 93
DAY_92 = datetime(2026, 8, 31, 14, 30, tzinfo=UTC)  # 1 Sep, 12:30 am in Melbourne
DAY_93 = datetime(2026, 8, 31, 13, 30, tzinfo=UTC)  # 31 Aug, 11:30 pm in Melbourne
A_YEAR_AGO = datetime(2025, 12, 1, 22, 0, tzinfo=UTC)


def test_a_snapshot_older_than_92_days_adds_no_sign_to_a_card_with_no_numbers() -> None:
    """A year-old read can't add fast growth (PLAN-V30's review): only a snapshot read in the last
    92 Melbourne days, as My accounts counts them, changes a card."""
    assert REGROW_DAYS == 92
    growing = read_record(NORTHWIND_ANSWER)  # 24% and 14 job ads: fast growth
    card = card_with(None)
    for old in (A_YEAR_AGO, DAY_93):
        item = rejudge(COMPANY, "pass", 60, card, RULES, TODAY, snapshot=snapshot(growing, old))
        assert item.regrown is None
        assert not [s for s in item.now.triggers if s.trigger.source_url == SOURCE_URL]
        assert SIGN_CAME not in item.changes
    item = rejudge(COMPANY, "pass", 60, card, RULES, TODAY, snapshot=snapshot(growing, DAY_92))
    assert item.regrown is not None and item.regrown.sign_now  # 92 days: still counts


def test_an_old_snapshot_leaves_the_cards_own_numbers_words_and_sign() -> None:
    """The card read Northwind 200 days ago (fast growth). A flat snapshot from 150 days ago is
    newer, but too old to change it: the card keeps what it shows, its own read's."""
    card = card_with(read_record(NORTHWIND_ANSWER), FIRST_READ - timedelta(days=200))
    flat = snapshot(flat_record(), FIRST_READ - timedelta(days=150))
    item = rejudge(COMPANY, "pass", 80, card, RULES, TODAY, snapshot=flat)
    plain = rejudge(COMPANY, "pass", 80, card, RULES, TODAY)

    assert item.regrown is None and item.now == plain.now
    assert SIGN_GONE not in item.changes
    assert [s.trigger.id for s in item.now.triggers if s.trigger.source_url == SOURCE_URL] == [
        "fast_growth"
    ]


def test_another_companys_snapshot_leaves_no_numbers_and_no_sign() -> None:
    card = card_with(read_record(NORTHWIND_ANSWER))
    other = snapshot(flat_record(name="Southwind Holdings"))
    item = rejudge(COMPANY, "pass", 80, card, RULES, TODAY, snapshot=other)

    assert item.regrown is not None and item.regrown.growth is None
    assert ours(item.regrown.facts.triggers) == []
    assert SIGN_GONE in item.changes
    # The card says why it has no numbers, as a research's card would (PLAN-V30's review)
    assert item.regrown.problem == ANOTHER_COMPANY


ANOTHER_COMPANY = (
    f"{PROBLEM}: Core Signal's record for {NORTHWIND} is Southwind Holdings, another company, so "
    "its numbers aren't used."
)
TIMED_OUT = f"{PROBLEM}: Core Signal took too long. It didn't answer in time."
JOB_ADS = f"{JOBS_PROBLEM}: Core Signal took too long."


def test_the_cards_problems_say_the_newest_snapshots_outcome() -> None:
    """The line about the card's older read goes, and another company's record says so; the job
    ad lines stay, since rejudge keeps the office roles."""
    card = card_with(None)
    other = rejudge(
        COMPANY,
        "pass",
        60,
        card,
        RULES,
        TODAY,
        snapshot=snapshot(flat_record("Southwind Holdings")),
    ).regrown
    assert other is not None
    assert regrown_problems(["Search failed.", TIMED_OUT, JOB_ADS], other) == [
        "Search failed.",
        JOB_ADS,
        ANOTHER_COMPANY,
    ]
    assert growth_problem_of(regrown_problems([TIMED_OUT], other)) == ANOTHER_COMPANY.removeprefix(
        f"{PROBLEM}: "
    )
    numbers = rejudge(
        COMPANY, "pass", 60, card, RULES, TODAY, snapshot=snapshot(flat_record())
    ).regrown
    assert numbers is not None and numbers.problem is None
    assert regrown_problems(["Search failed.", TIMED_OUT], numbers) == ["Search failed."]


# --- Saved (integration) ------------------------------------------------------------------------


async def research_northwind(
    session: AsyncSession, rules: Any, *, job_ads: bool = False, **context: Any
) -> Any:
    """Northwind researched now, with a fake Core Signal: 24% and 14 job ads, so fast growth.
    `job_ads`: its office manager ad is found too (PLAN-V30 T2-4), else no ad."""
    from apps.lead_finder.context import ResearchContext

    facts = make_facts(name=COMPANY, website=fact(None))
    return await research_company(
        session,
        FakeEmbedder(),
        FakeClaude(facts=facts),
        rules,
        get_settings(),
        ResearchRequest(company=COMPANY, city="Melbourne", website=NORTHWIND),
        context=ResearchContext(**context),
        coresignal=FakeCoreSignal() if job_ads else FakeCoreSignal(job_ids=[]),
    )


@pytest.mark.integration
async def test_rejudge_save_drops_fast_growth_when_the_newest_snapshot_no_longer_shows_it(
    session: AsyncSession,
) -> None:
    card = await research_northwind(session, RULES)
    assert card.growth is not None and ours(card.facts.triggers)
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=flat_record(),
        purpose="tracking",
        read_at=datetime.now(UTC) + timedelta(hours=1),
    )
    await session.commit()

    (item,) = await save_rejudged(session, RULES, TODAY)

    assert item.regrown is not None and SIGN_GONE in item.changes
    saved = await session.scalar(select(Lead).where(Lead.id == card.id))
    assert saved is not None
    assert saved.card["growth"]["headcount_change_12m"] == 5.0
    assert saved.card["growth"]["added_sign"] is None
    assert not [s for s in saved.card["facts"]["triggers"] if s["source_url"] == SOURCE_URL]
    assert not [s for s in saved.card["triggers"] if s["trigger"]["source_url"] == SOURCE_URL]
    assert saved.score == saved.card["score"] and "fast_growth" not in (saved.trigger_ids or [])


@pytest.mark.integration
async def test_rejudge_save_keeps_the_line_when_the_newest_record_is_another_companys(
    session: AsyncSession,
) -> None:
    """The newest snapshot of Northwind's website is Southwind's record (a website our copy has
    wrong): the saved card has no numbers, and its growth_problem says why, for the Growth part
    of the lead card and of the company page (PLAN-V30's review)."""
    card = await research_northwind(session, RULES)
    assert card.growth is not None and card.growth_problem is None
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=flat_record(name="Southwind Holdings"),
        purpose="tracking",
        read_at=datetime.now(UTC) + timedelta(hours=1),
    )
    await session.commit()

    (item,) = await save_rejudged(session, RULES, TODAY)

    assert item.regrown is not None and item.regrown.growth is None
    saved = await session.scalar(select(Lead).where(Lead.id == card.id))
    assert saved is not None and saved.card["growth"] is None
    words = ANOTHER_COMPANY.removeprefix(f"{PROBLEM}: ")
    assert saved.card["growth_problem"] == words
    assert growth_problem_in(saved.card) == words  # the company page's hook reads the same
    assert ANOTHER_COMPANY in saved.card["problems"]


@pytest.mark.integration
async def test_rejudge_save_never_adds_fast_growth_from_a_year_old_snapshot(
    session: AsyncSession,
) -> None:
    """Core Signal didn't know Northwind's website at its research, so the card has no numbers. A
    growing snapshot read a year ago is its website's newest: rejudge leaves the card as it is."""
    card = await research_company(
        session,
        FakeEmbedder(),
        FakeClaude(facts=make_facts(name=COMPANY, website=fact(None))),
        RULES,
        get_settings(),
        ResearchRequest(company=COMPANY, city="Melbourne", website=NORTHWIND),
        coresignal=FakeCoreSignal(answers={}, job_ids=[]),
    )
    assert card.growth is None
    now = datetime.now(UTC)
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=read_record(NORTHWIND_ANSWER),  # 24% and 14 job ads: fast growth
        purpose="tracking",
        read_at=now - timedelta(days=365),
    )
    await session.commit()

    (item,) = await save_rejudged(session, RULES, read_on_of(now))

    assert item.regrown is None and SIGN_CAME not in item.changes
    saved = await session.scalar(select(Lead).where(Lead.id == card.id))
    assert saved is not None and saved.card["growth"] is None
    assert not [s for s in saved.card["facts"]["triggers"] if s["source_url"] == SOURCE_URL]
    assert "fast_growth" not in (saved.trigger_ids or [])


@pytest.mark.integration
async def test_the_snapshots_are_read_only_while_core_signal_is_on_for_every_lead(
    session: AsyncSession,
) -> None:
    """A snapshot is read free and sends nothing, so a lead from HubSpot is judged with it too:
    its research showed the same saved numbers (PLAN-V29's L5 only stops a paid read)."""
    typed = await research_northwind(session, RULES)
    from_hubspot = await research_northwind(session, RULES, origin="hubspot")
    await session.commit()
    # The watchlist lead paid for nothing: it shows the typed one's snapshot, read minutes ago
    assert typed.growth is not None and from_hubspot.growth is not None
    assert from_hubspot.growth.read_at == typed.growth.read_at
    leads = [
        (lead.id, lead.domain, lead.card) for lead in (await session.scalars(select(Lead))).all()
    ]
    assert {lead.id for lead in [typed, from_hubspot]} == {key for key, *_ in leads}

    found = await newest_snapshots(session, leads, RULES)
    assert set(found) == {typed.id, from_hubspot.id}
    assert await newest_snapshots(session, leads, OFF) == {}  # Core Signal off: none
