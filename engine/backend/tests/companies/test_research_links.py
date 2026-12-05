"""The links to a company's research report (PLAN-V29 T3-4, choice 20), and what the Research box
knows at once, on the test database. Claude is never called: call prep's fake answers.

- **Call prep:** a fresh report's facts go in the pack as R1, R2 ... just before the stage facts,
  only for a person with the Research tick, and the F facts keep their numbers; nothing from a
  property tool Claude may not read; a stale report stays out.
- **A prep made with it** says so (`report_used`) and is hidden from anyone without the Research
  tick: not shown, not reused, and its chip left out. What it sends Claude holds no email or
  phone number, and no name while names may not go, the report's own spelling included. A report
  made from a card with an email address or a phone number in its texts brings neither to the
  pack, on screen or to Claude (PLAN-V29 T3-5).
- **The company page** finds the current report by the HubSpot id (`GET /research/current`), with
  what we already know: HubSpot's view for everyone with the Research tick, and the Lead Finder's
  lines only with a Lead Finder tick. A typed name is matched against our copy too, and a sure
  match is looked up as that HubSpot company, with the city in our copy (PLAN-V29 M1).
- **The lead card** finds the report made from it (`GET /research/reports?lead_id=`).

Made-up names only (ABC Logistics is the Companies tests' own; Northwind; Jo Sample).
"""

import json
import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest

from apps.companies.prep import PrepRunner
from apps.companies.research.keys import Company
from apps.companies.research.models import ResearchReport
from apps.lead_finder.company_leads import card_report
from apps.lead_finder.rules import load_rules
from core.api.deps import settings_dependency
from core.company_leads import (
    CompanyReport,
    ReportFact,
    ReportSign,
    ReportWhyNow,
)
from core.hubspot.matching import forget_loaded_copy
from core.sources.models import PropertyRecordRow
from tests.companies.helpers import API, a_small_copy, add, company
from tests.companies.research_world import a_report, person
from tests.companies.test_prep import (
    EMAIL,
    LONG_NUMBER,
    PREPS,
    FakeClaude,
    ask_and_finish,
    people_and_calls,
    prep_settings,
)
from tests.core.auth_world import GOOD, World, sign_in
from tests.lead_finder.factories import FakeEmbedder, make_lead
from tests.lead_finder.test_company_report import ADDRESS as CARD_ADDRESS
from tests.lead_finder.test_company_report import DIGITS as CARD_DIGITS
from tests.lead_finder.test_company_report import EMAIL as CARD_EMAIL
from tests.lead_finder.test_company_report import WHO as CARD_WHO
from tests.lead_finder.test_company_report import briefed_northwind, dirty_northwind

pytestmark = pytest.mark.integration
RESEARCH = f"{API}/research"
CALLS = ["companies.companies", "companies.call_prep", "companies.call_logs"]
WITH_RESEARCH = [*CALLS, "companies.research"]
WITH_BOTH = [*WITH_RESEARCH, "lead_finder.results", "lead_finder.start_run"]


@pytest.fixture(autouse=True)
def fresh_copy() -> Iterator[None]:
    forget_loaded_copy()  # each test has its own HubSpot copy for the matcher
    yield
    forget_loaded_copy()


@pytest.fixture
def chosen(world: World) -> dict[str, Any]:
    """The settings the routes see (call prep on, names allowed). A test changes them."""
    values: dict[str, Any] = {}
    world.app.dependency_overrides[settings_dependency] = lambda: prep_settings(**values)
    return values


@pytest.fixture
def claude() -> FakeClaude:
    return FakeClaude()


@pytest.fixture
def runner(world: World, claude: FakeClaude) -> PrepRunner:
    made = PrepRunner(sessions=world.factory, claude=lambda: claude, embedder=FakeEmbedder)
    world.app.state.prep_runner = made
    return made


@asynccontextmanager
async def signed_in(world: World, login: str) -> AsyncIterator[httpx.AsyncClient]:
    async with world.browser() as browser:
        assert (await sign_in(browser, login=login, password=GOOD)).status_code == 200
        yield browser


def abc_report(lead_id: uuid.UUID, at: datetime) -> dict[str, Any]:
    """A report of ABC Logistics, in the report's own spelling, as a saved row holds it."""
    return CompanyReport(
        lead_id=lead_id,
        company="ABC Logistics Group",
        domain="abc-logistics.example",
        city="Perth",
        result="pass",
        result_label="Pass",
        tier="B",
        score=72,
        summary="ABC Logistics Group is hiring 40 staff in Perth this year.",
        signs=[
            ReportSign(
                kind="fast_growth",
                label="Fast growth",
                what_happened="ABC Logistics Group is hiring 40 staff in Perth.",
                date="2026-10",
                strength="high",
                points=12,
                source="web",
                source_url="https://news.example/abc-hiring",
                checked=True,
            ),
            ReportSign(
                kind="lease_ending",
                label="Lease ending",
                what_happened="Its Perth lease ends in March 2028",
                date="2028-03",
                strength="medium",
                points=8,
                source="property_daily",
                source_url="https://www.propertydaily.com.au/report/abc",
                checked=True,
            ),
        ],
        facts=[
            ReportFact(
                key="website",
                label="Website",
                value="abc-logistics.example",
                source="web",
                source_url="https://abc-logistics.example",
            ),
            ReportFact(
                key="staff_in_city",
                label="Staff in the city",
                value="320",
                source="web",
                source_url="https://news.example/abc-staff",
                source_date="2026-10-02",
                certainty="confirmed",
            ),
            ReportFact(
                key="lease_end",
                label="Lease ends",
                value="2028-03",
                source="arealytics",  # Arealytics may not go to Claude (its switch is off)
                certainty="confirmed",
            ),
        ],
        why_now=ReportWhyNow(
            reason="ABC Logistics Group is growing fast and its Perth lease ends in 2028."
        ),
        researched_at=at,
    ).model_dump(mode="json")


ABC = Company.of("ABC Logistics", city="Perth", website="abclogistics.com.au", hubspot_id="101")


async def a_fresh_report(world: World, *, days_old: int = 3) -> uuid.UUID:
    """ABC Logistics' report, finished `days_old` days ago (by the clock the routes read)."""
    at = world.clock.now - timedelta(days=days_old)
    lead_id = uuid.uuid4()
    row = a_report(ABC, finished=at, report=abc_report(lead_id, at))
    row.lead_id = lead_id
    await add(world, row)
    return row.id


def ids_of(pack: dict[str, Any], prefix: str) -> list[str]:
    return [fact["id"] for fact in pack["facts"] if fact["id"].startswith(prefix)]


# --- Call prep's facts -------------------------------------------------------------------------


async def test_a_fresh_report_goes_in_the_pack_as_r_facts_before_the_stage_facts(
    world: World, chosen: dict[str, Any]
) -> None:
    world.clock.now = datetime.now(UTC)  # call prep reads the real time
    await a_small_copy(world)
    report_id = await a_fresh_report(world)
    await person(world, "josample", "staff", WITH_RESEARCH)
    await person(world, "miasample", "staff", CALLS)

    async with signed_in(world, "josample") as jo:
        pack = (await jo.get(f"{API}/101/facts")).json()
    async with signed_in(world, "miasample") as mia:
        without = (await mia.get(f"{API}/101/facts")).json()

    assert pack["report_id"] == str(report_id)
    reported = [fact for fact in pack["facts"] if fact["source"]["kind"] == "report"]
    assert [fact["id"] for fact in reported] == ["R1", "R2", "R3", "R4", "R5"]
    texts = [fact["text"] for fact in reported]
    assert texts[0].endswith(
        "rated it Pass, a B lead. ABC Logistics Group is hiring 40 staff in Perth this year."
    )
    assert texts[1:] == [
        # Each sign under its own name, never all as "an office change" (M1's review)
        "Fast growth: ABC Logistics Group is hiring 40 staff in Perth (Oct 2026).",
        "Lease ending: Its Perth lease ends in March 2028 (Mar 2028).",
        "Staff in the city: 320.",  # not the website (HubSpot's), nor Arealytics' lease end
        "Why call now: ABC Logistics Group is growing fast and its Perth lease ends in 2028.",
    ]
    assert reported[1]["source"]["url"] == "https://news.example/abc-hiring"
    assert reported[3]["source"]["date"] == "2026-10-02"
    # Just before the stage facts, which stay last
    last = pack["facts"][-1]
    assert last["text"].startswith("Relationship stage:")
    position = [fact["id"] for fact in pack["facts"]].index("R5")
    assert all(fact["id"].startswith("F") for fact in pack["facts"][position + 1 :])
    # Without the Research tick: no report, and the F facts are the same, with the same numbers
    assert without["report_id"] is None and ids_of(without, "R") == []
    f_facts = [(fact["id"], fact["text"]) for fact in pack["facts"] if fact["id"][0] == "F"]
    assert f_facts == [(fact["id"], fact["text"]) for fact in without["facts"]]


async def test_a_stale_report_stays_out_of_the_pack(world: World, chosen: dict[str, Any]) -> None:
    world.clock.now = datetime.now(UTC)
    await a_small_copy(world)
    await a_fresh_report(world, days_old=40)  # older than research_reuse_days (30)
    await person(world, "josample", "staff", WITH_RESEARCH)
    async with signed_in(world, "josample") as jo:
        pack = (await jo.get(f"{API}/101/facts")).json()
    assert pack["report_id"] is None and ids_of(pack, "R") == []


# --- A prep made with it ------------------------------------------------------------------------


async def test_a_prep_made_with_a_report_is_hidden_from_anyone_without_the_research_tick(
    world: World, chosen: dict[str, Any], claude: FakeClaude, runner: PrepRunner
) -> None:
    world.clock.now = datetime.now(UTC)
    await people_and_calls(world)
    await a_fresh_report(world)
    await person(world, "josample", "staff", WITH_RESEARCH)
    await person(world, "miasample", "staff", CALLS)

    async with signed_in(world, "josample") as jo:
        made = await ask_and_finish(jo, runner, contact_id="c1")
    assert made["status"] == "ready" and made["report_used"] is True
    prompt = claude.asked[0]["prompt"]
    assert "R1 (Research report): Our research of" in prompt
    assert "R2 (Research report: sign): Fast growth: ABC Logistics Group" in prompt
    assert "A sign of an office change" not in prompt
    assert "Lease ends: 2028-03" not in prompt  # Arealytics stays out
    sent = claude.asked[0]["system"] + prompt
    assert "R1, R2" in claude.asked[0]["system"]
    assert not EMAIL.search(sent)
    assert all(sum(ch.isdigit() for ch in found) < 8 for found in LONG_NUMBER.findall(sent))

    async with signed_in(world, "miasample") as mia:
        assert (await mia.get(f"{PREPS}/{made['id']}")).status_code == 404
        chips = (await mia.get(f"{PREPS}/today")).json()
        assert made["id"] not in [chip["id"] for chip in chips]
        own = await ask_and_finish(mia, runner, contact_id="c1")
    assert own["id"] != made["id"]  # not reused: it would show the report's facts
    assert own["report_used"] is False
    assert "Research report" not in claude.asked[1]["prompt"]


async def test_no_name_reaches_claude_from_the_report_while_names_are_off(
    world: World, chosen: dict[str, Any], claude: FakeClaude, runner: PrepRunner
) -> None:
    world.clock.now = datetime.now(UTC)
    chosen.update(hubspot_names_to_claude_ok=False)
    await people_and_calls(world)
    await a_fresh_report(world)
    await person(world, "josample", "staff", WITH_RESEARCH)
    async with signed_in(world, "josample") as jo:
        made = await ask_and_finish(jo, runner, contact_id="c1")
    assert made["report_used"] is True
    sent = (claude.asked[0]["system"] + claude.asked[0]["prompt"]).lower()
    for name in ("abc logistics", "abc-logistics.example", "abclogistics", "jason", "reeds"):
        assert name not in sent, name
    assert "{company} is hiring 40 staff in perth" in sent


async def test_no_email_or_phone_number_from_the_card_reaches_call_prep(
    world: World, chosen: dict[str, Any], claude: FakeClaude, runner: PrepRunner
) -> None:
    """The report is made from a lead card by the Lead Finder's own code, with an email address
    or a phone number in each of its texts, and saved as ABC Logistics' report."""
    world.clock.now = datetime.now(UTC)
    await people_and_calls(world)
    at = world.clock.now - timedelta(days=3)
    lead = dirty_northwind()
    row = a_report(ABC, finished=at, report=card_report(lead, load_rules()).model_dump(mode="json"))
    row.lead_id = lead.id
    await add(world, row)
    await person(world, "josample", "staff", WITH_RESEARCH)

    async with signed_in(world, "josample") as jo:
        pack = (await jo.get(f"{API}/101/facts")).json()
        made = await ask_and_finish(jo, runner, contact_id="c1")

    reported = [fact["text"] for fact in pack["facts"] if fact["source"]["kind"] == "report"]
    assert any("[email left out]" in text for text in reported)  # the report's own blanks
    shown = json.dumps(pack)  # what the prep shows before any Claude request
    assert CARD_EMAIL not in shown
    assert CARD_DIGITS not in shown  # (the contact's own phone is shown: it is ours, in HubSpot)
    assert made["report_used"] is True
    sent = claude.asked[0]["system"] + claude.asked[0]["prompt"]
    assert "R1 (Research report)" in sent
    assert not EMAIL.search(sent) and CARD_DIGITS not in sent
    assert "before 2028-03-31." in sent  # a date isn't a phone number: it stays


async def test_call_prep_leaves_out_the_reports_people_and_its_page_parts(
    world: World, chosen: dict[str, Any], claude: FakeClaude, runner: PrepRunner
) -> None:
    """PLAN-V32 choice 22: the report's leaders, job titles, "Who they are", size, boosters,
    dampeners, open roles, tender flag and office address are for the report page. Call prep's
    pack and what it sends Claude keep only the summary, the signs, the other facts and Why now,
    as before. Property Daily may go to Claude, so only the rule keeps the address out."""
    world.clock.now = datetime.now(UTC)
    await people_and_calls(world)
    at = world.clock.now - timedelta(days=3)
    lead = briefed_northwind()
    report = card_report(lead, load_rules())
    assert report.people and report.contact_roles and report.who_they_are and report.size
    assert {"open_roles", "tender_only", "office_address"} <= {fact.key for fact in report.facts}
    row = a_report(ABC, finished=at, report=report.model_dump(mode="json"))
    row.lead_id = lead.id
    await add(world, row)
    await person(world, "josample", "staff", WITH_RESEARCH)

    async with signed_in(world, "josample") as jo:
        pack = (await jo.get(f"{API}/101/facts")).json()
        made = await ask_and_finish(jo, runner, contact_id="c1")

    reported = [fact["text"] for fact in pack["facts"] if fact["source"]["kind"] == "report"]
    assert any(text.startswith("Staff in the city: 250") for text in reported)  # facts still go
    assert "Lease ends: 2028-03." in reported  # Property Daily's lease end, as before
    assert made["report_used"] is True
    sent = claude.asked[0]["system"] + claude.asked[0]["prompt"]
    left_out = [
        "Dana Reid",  # the leaders
        "Priya Nair",
        "Tom Hale",  # Signal Hire's list, never in the report at all
        "Chief Financial Officer",
        "Workplace Manager",  # the job titles
        *CARD_WHO[:3],  # "Who they are"
        "Open roles",
        "tender portal",
        CARD_ADDRESS,
        "raised money",  # Core Signal's booster
        "Procurement red flags",  # a dampener
        "about $3.8M fitout",  # the size's own line (2,500 m²)
    ]
    for text in (json.dumps(pack), sent):
        for words in left_out:
            assert words not in text, words


# --- The company page, and what we know ---------------------------------------------------------


async def test_the_company_page_finds_its_current_report_by_its_hubspot_id(
    world: World, chosen: dict[str, Any]
) -> None:
    await a_small_copy(world)
    report_id = await a_fresh_report(world)
    await add(
        world,
        make_lead(
            "ABC Logistics",
            result="pass",
            city="Perth",
            hubspot_status="open_deal",
            hubspot_id="101",
            tier="B",
            created_at=world.clock.now - timedelta(days=2),
        ),
        PropertyRecordRow(
            source="property_daily",
            kind="lease",
            via="lookup",
            company="Northwind",
            company_key="northwind",
            city=None,
            area_m2=1400,
            lease_end=date(2028, 3, 31),
            published_on=date(2026, 10, 3),
            summary="Leased 1,400 m2 on level 12, ending in March 2028.",
            url="https://propertydaily.example/report/1",
            record_key="northwind-lease",
            read_at=datetime(2026, 10, 3, 1, tzinfo=UTC),
        ),
    )
    await person(world, "josample", "staff", WITH_RESEARCH)
    await person(world, "leesample", "staff", WITH_BOTH)

    async with signed_in(world, "josample") as jo:
        page = (await jo.get(f"{RESEARCH}/current", params={"hubspot_id": "101"})).json()
        typed = (await jo.get(f"{RESEARCH}/current", params={"name": "abc logistics"})).json()
        new = (await jo.get(f"{RESEARCH}/current", params={"name": "Northwind"})).json()
    async with signed_in(world, "leesample") as lee:
        with_leads = (await lee.get(f"{RESEARCH}/current", params={"hubspot_id": "101"})).json()
        leased = (await lee.get(f"{RESEARCH}/current", params={"name": "Northwind"})).json()

    assert (page["report"]["id"], page["fresh"]) == (str(report_id), True)
    assert [line["text"] for line in page["known"]] == [
        "ABC Logistics is in HubSpot, with an open deal."
    ]  # no Lead Finder line without its tick
    assert typed["known"][0]["text"] == "ABC Logistics is in HubSpot, with an open deal."
    assert typed["report"]["id"] == str(report_id)  # the same company, by its name
    # Property Daily's lease end and size are the Lead Finder's: only with one of its ticks
    assert [line["text"] for line in new["known"]] == ["Northwind: not in HubSpot."]
    assert [(line["kind"], line["text"]) for line in leased["known"]] == [
        ("hubspot", "Northwind: not in HubSpot."),
        ("lease_end", "Property Daily, 3 Oct: lease ends March 2028."),
        ("size", "Property Daily, 3 Oct: an office of 1,400 m²."),
    ]
    assert leased["known"][1]["url"] == "https://propertydaily.example/report/1"
    kinds = [line["kind"] for line in with_leads["known"]]
    assert kinds == ["hubspot", "lead"]
    assert with_leads["known"][1]["source"] == "Lead Finder"
    assert with_leads["known"][1]["text"].endswith(": a B lead.")


async def test_a_typed_name_with_no_city_finds_its_hubspot_companys_report_in_its_city(
    world: World, chosen: dict[str, Any]
) -> None:
    """The Research box with a name and no city (PLAN-V29 M1): a name our copy surely matches is
    looked up as that HubSpot company, with the city and website in our copy. So a report saved
    with its city and no HubSpot id (researched before it was in HubSpot) opens, while a report
    from another city never reaches a HubSpot company elsewhere."""
    await add(
        world,
        company(
            "901", "Sample Logistics Pty Ltd", city="Melbourne", domain="samplelogistics.example"
        ),
        company("902", "Pat Sample Freight Pty Ltd", city="Perth", domain="patfreight.example"),
    )
    at = world.clock.now - timedelta(days=17)
    in_melbourne = a_report(
        Company.of("Sample Logistics Pty Ltd", city="Melbourne"), finished=at, score=64
    )
    other_city = a_report(
        Company.of("Pat Sample Freight Pty Ltd", city="Melbourne"), finished=at, score=58
    )
    await add(world, in_melbourne, other_city)
    await person(world, "josample", "staff", WITH_RESEARCH)

    async with signed_in(world, "josample") as jo:
        typed = await jo.get(f"{RESEARCH}/current", params={"name": "Sample Logistics Pty Ltd"})
        elsewhere = await jo.get(f"{RESEARCH}/current", params={"name": "Pat Sample Freight"})

    assert typed.status_code == 200, typed.text
    found = typed.json()
    assert "is in HubSpot" in found["known"][0]["text"]  # a sure match, not "may be"
    assert found["report"]["id"] == str(in_melbourne.id)
    assert found["report"]["hubspot_id"] is None  # saved before it had a HubSpot id
    assert elsewhere.status_code == 200, elsewhere.text
    other = elsewhere.json()
    assert "is in HubSpot" in other["known"][0]["text"]
    assert other["report"] is None  # its HubSpot company is in Perth: Melbourne's isn't its report


# --- The lead card ------------------------------------------------------------------------------


async def test_the_lead_card_finds_the_report_made_from_it(
    world: World, chosen: dict[str, Any]
) -> None:
    report_id = await a_fresh_report(world)
    await person(world, "josample", "staff", WITH_RESEARCH)
    lead_id = await lead_of(world, report_id)
    async with signed_in(world, "josample") as jo:
        found = (await jo.get(f"{RESEARCH}/reports", params={"lead_id": str(lead_id)})).json()
        other = (await jo.get(f"{RESEARCH}/reports", params={"lead_id": str(uuid.uuid4())})).json()
    assert [item["id"] for item in found["items"]] == [str(report_id)]
    assert other["items"] == [] and other["total"] == 0


async def lead_of(world: World, report_id: uuid.UUID) -> uuid.UUID:
    async with world.factory() as db:
        row = await db.get(ResearchReport, report_id)
    assert row is not None and row.lead_id is not None
    return row.lead_id
