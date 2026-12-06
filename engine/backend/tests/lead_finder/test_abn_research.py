"""ABN Lookup in the research (PLAN-V34 T6-2): the lead card's `abn`, read after the judging.

What it proves:
- an ABN that the company's own page shows, in what the research read, is read first, and the
  card, the saved lead and the lead's page carry its record;
- else a search by name, in the lead's state;
- with no key nothing is asked, and the card says nothing;
- it changes no score and no result, and a failure is one line in the card's problems;
- a HubSpot company's name goes to ABN Lookup only with Levi's OK.
A fake ABN Lookup answers (tests/core/abn_fake.py). Made-up companies only.
"""

from datetime import date

import pytest
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder import research as research_module
from apps.lead_finder.context import ResearchContext
from apps.lead_finder.lead_store import get_detail
from apps.lead_finder.research import LeadCard, ResearchRequest, research_company
from apps.lead_finder.rules import load_rules
from apps.lead_finder.tables import Lead
from core.abn import client as abn_client
from core.abn.client import AbnLookup, AbnLookupError
from core.config import Settings, get_settings
from tests.core.abn_fake import NORTHWIND_ABN, FakeAbnLookup, northwind_register
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import ANGLE_NOTES, SITE, FakeClaude

pytestmark = pytest.mark.integration

RULES = load_rules()
TODAY = date(2026, 12, 6)
COMPANY = "Northwind Partners"
ABOUT = "https://northwindpartners.com.au/about"  # the fake research's About page for it
FAILURE = AbnLookupError("ABN Lookup can't be reached", "The connection to the ABR didn't work.")


def spaced(abn: str) -> str:
    return f"{abn[:2]} {abn[2:5]} {abn[5:8]} {abn[8:]}"


@pytest.fixture
def abn_on_the_about_page(monkeypatch: pytest.MonkeyPatch) -> None:
    """The research reads the company's About page, and it shows the company's ABN."""
    people = [
        note.model_copy(update={"claim": f"{note.claim} ABN {spaced(NORTHWIND_ABN)}."})
        if note.url == SITE
        else note
        for note in ANGLE_NOTES["people"]
    ]
    assert people != ANGLE_NOTES["people"]  # the sample still has an About page
    monkeypatch.setitem(ANGLE_NOTES, "people", people)


async def research(
    session: AsyncSession,
    *,
    abn: AbnLookup | None = None,
    company: str = COMPANY,
    context: ResearchContext | None = None,
    settings: Settings | None = None,
) -> LeadCard:
    """Researches the company in Melbourne, with FakeClaude's sample under its own name."""
    return await research_company(
        session,
        FakeEmbedder(),
        FakeClaude(),
        RULES,
        settings or get_settings(),
        ResearchRequest(company=company, city="Melbourne"),
        today=TODAY,
        context=context,
        abn=abn,
    )


def abn_lines(card: LeadCard) -> list[str]:
    return [line for line in card.problems if "ABN" in line]


@pytest.mark.usefixtures("abn_on_the_about_page")
async def test_the_card_carries_the_abn_the_companys_own_site_shows(session: AsyncSession) -> None:
    fake = northwind_register()
    card = await research(session, abn=fake)

    assert fake.calls == [("record", NORTHWIND_ABN)]  # no name search
    assert card.abn is not None
    assert (card.abn.number, card.abn.how_found, card.abn.source_url) == (
        NORTHWIND_ABN,
        "own_site",
        ABOUT,
    )
    assert (card.abn.status, card.abn.years_trading) == ("active", 17)
    assert card.abn.official_name == "NORTHWIND PARTNERS PTY LTD"
    assert card.abn.name_differs is False and abn_lines(card) == []

    saved = await session.scalar(select(Lead.card).where(Lead.id == card.id))
    assert saved is not None
    assert (saved["abn"]["number"], saved["abn"]["status_since"]) == (NORTHWIND_ABN, "2009-11-02")
    detail = await get_detail(session, card.id)
    assert detail is not None and detail.abn == card.abn


async def test_else_a_name_search_in_the_leads_state(session: AsyncSession) -> None:
    fake = northwind_register()
    card = await research(session, abn=fake)

    assert fake.calls == [("names", COMPANY), ("record", NORTHWIND_ABN)]
    assert card.abn is not None and card.abn.how_found == "name_search"
    assert (card.abn.state, card.abn.source_url) == ("VIC", None)  # Melbourne is in VIC


@pytest.mark.usefixtures("abn_on_the_about_page")
async def test_with_no_key_nothing_is_asked(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(*args: object, **kwargs: object) -> None:
        raise AssertionError("an ABN Lookup client was made")

    monkeypatch.setattr(abn_client.HttpAbnLookup, "__init__", refuse)
    assert get_settings().abn_lookup_guid is None  # the tests have no key
    card = await research(session)

    assert card.abn is None and abn_lines(card) == []


@pytest.mark.usefixtures("abn_on_the_about_page")
async def test_with_a_key_the_settings_client_is_used_then_closed(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = northwind_register()
    given: list[Settings] = []

    def from_settings(settings: Settings) -> FakeAbnLookup:
        given.append(settings)
        return fake

    monkeypatch.setattr(research_module, "get_abn_lookup", from_settings)
    keyed = get_settings().model_copy(update={"abn_lookup_guid": SecretStr("a-made-up-guid")})
    card = await research(session, settings=keyed)

    assert [settings.abn_lookup_guid for settings in given] == [keyed.abn_lookup_guid]
    assert card.abn is not None and card.abn.number == NORTHWIND_ABN
    assert fake.closed


@pytest.mark.usefixtures("abn_on_the_about_page")
async def test_it_changes_no_score_and_no_result_and_a_failure_is_one_line(
    session: AsyncSession,
) -> None:
    # The failure first: a saved record would answer the others' own page (the same ABN) free
    failed = await research(session, abn=FakeAbnLookup(error=FAILURE), company="Northwind Advisory")
    found = await research(session, abn=northwind_register())
    off = await research(session, company="Northwind Consulting")

    assert found.abn is not None and failed.abn is None and off.abn is None
    judged = {(card.result, card.score, card.tier, card.stage) for card in (found, failed, off)}
    assert len(judged) == 1
    assert abn_lines(failed) == [
        "ABN Lookup can't be reached. The connection to the ABR didn't work. "
        "The company's ABN record is not known."
    ]
    saved = await session.scalar(select(Lead.card).where(Lead.id == failed.id))
    assert saved is not None and saved["abn"] is None  # the lead is saved all the same
    assert abn_lines(found) == abn_lines(off) == []


async def test_a_hubspot_companys_name_goes_only_with_levis_ok(session: AsyncSession) -> None:
    fake = northwind_register()
    card = await research(session, abn=fake, context=ResearchContext(origin="hubspot"))

    assert fake.calls == [] and card.abn is None and abn_lines(card) == []


async def test_with_levis_ok_a_hubspot_companys_name_is_searched(session: AsyncSession) -> None:
    fake = northwind_register()
    ok = get_settings().model_copy(update={"hubspot_names_to_claude_ok": True})
    card = await research(session, abn=fake, context=ResearchContext(origin="hubspot"), settings=ok)

    assert fake.calls[0] == ("names", COMPANY)
    assert card.abn is not None and card.abn.number == NORTHWIND_ABN


@pytest.mark.usefixtures("abn_on_the_about_page")
async def test_an_abn_alone_goes_for_a_hubspot_company(session: AsyncSession) -> None:
    """The ABN its own page shows is no name from HubSpot, so it may go without Levi's OK."""
    fake = northwind_register()
    card = await research(session, abn=fake, context=ResearchContext(origin="hubspot"))

    assert fake.calls == [("record", NORTHWIND_ABN)]
    assert card.abn is not None and card.abn.how_found == "own_site"
