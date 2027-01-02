"""The made-up HubSpot companies (PLAN-V39 T2-2, choice 9): about 40 companies that never
existed, in our HubSpot copy and in the stand-in for HubSpot, so the demo's Companies page, its
search, call prep and look-alikes have something to show.

Nothing in a sample can reach anyone: every website and email is on a reserved name, and every
phone number is one the ACMA keeps for fiction (`tests/demo/reserved.py`). And the demo never
opens the client export.

The tests on a database are integration tests: the test database and the memory model.
"""

import asyncio
import sys
import uuid
from collections import Counter
from collections.abc import Iterator
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import func, select, text

from apps.lead_finder.tables import Lead
from core.config import get_settings
from core.hubspot.mapping import Converter, Lookups, Problems, company_rows, load_field_map
from core.hubspot.matching import names_are_close
from core.hubspot.models import HubSpotCompany, HubSpotContact, HubSpotOffice
from tests.core.runs_fakes import wait_until_idle
from tests.demo import reserved
from tests.demo.conftest import Factory, Site
from tests.demo.reserved import could_reach_someone, hosts_in, phones_in, reserved_host
from tests.e2e import companies as made_up
from tests.e2e import samples as shared
from tests.e2e import serve as fake_backend
from tests.lead_finder.samples import reserved_site, reserved_sites_in

TODAY = date.today()
# Who didn't pick up when the demo Admin rang (PLAN-V41 T3-1): in both stand-ins, for Try again.
MISSED = {person for person, *_ in shared.MISSED_PEOPLE}
# The two tools' own sites, as the app itself links to them: HubSpot's record links (to a
# made-up account number), and Core Signal's home page as the source of its numbers.
OWN_TOOLS = ("app.hubspot.com", "coresignal.com")


# --- What the companies are ----------------------------------------------------------------------


def test_about_forty_companies_spread_over_what_the_screens_filter_by() -> None:
    companies = made_up.COMPANIES
    assert len(companies) == 40
    assert {company.state for company in companies} == {
        "VIC", "NSW", "QLD", "WA", "SA", "ACT", "TAS", "NT",
    }  # fmt: skip
    sizes = Counter(
        "small" if company.staff < 100 else "mid" if company.staff < 1000 else "big"
        for company in companies
    )
    assert min(sizes.values()) >= 6, sizes
    assert len({company.industry for company in companies}) >= 20
    assert {company.stage for company in companies} == {"lead", "opportunity", "customer"}
    # Pat is the demo's Platform admin in HubSpot: My accounts and My meetings aren't empty.
    assert sum(company.owner == shared.PAT for company in companies) >= 8
    assert sum(owner == shared.PAT for _, _, owner, *_ in made_up.MEETINGS) >= 2
    assert {made_up.BY_NUMBER[number].owner for number, *_ in made_up.PICKS} == {shared.PAT}
    assert any(company.owner is None for company in companies)  # and some are nobody's yet


def test_no_two_companies_or_people_are_alike_and_every_name_says_it_is_made_up() -> None:
    companies = made_up.COMPANIES
    for values in (
        [company.id for company in companies],
        [company.name for company in companies],
        [company.site for company in companies],
        [company.phone() for company in companies],
        [person.id for person in made_up.people()],
        [person.name for person in made_up.people()],
        [person.email for person in made_up.people()],
    ):
        assert len(set(values)) == len(values)
    assert all(company.name.startswith("Sample ") for company in companies)
    assert {person.last for person in made_up.people()} <= {"Sample", "Example", "Demo"}
    # Nobody shares a name with a sample owner or account.
    taken = {name for _, name, *_ in shared.DASH_OWNERS} | {
        name for _, name in shared.SAMPLE_OWNERS
    }
    assert not taken & {person.name for person in made_up.people()}
    # Other samples' ids are left alone.
    others = {company for company, _ in shared.SAMPLE_COMPANIES}
    others |= {company for company, *_ in (*shared.DASH_LEADS, *shared.DASH_CLIENTS)}
    assert not others & set(made_up.COMPANY_IDS)
    assert not set(shared.DASH_DEALS) & set(made_up.DEAL_IDS)


def test_no_made_up_company_is_taken_for_one_the_lead_finder_finds() -> None:
    """A run in the demo finds the made-up Claude's companies. None of them reads like a company
    in the made-up HubSpot, so the run keeps every one of them (the lead count never drops)."""
    scenario, facts = fake_backend.sample_world(TODAY)
    found = {candidate.name for group in scenario.values() for candidate in group} | set(facts)
    found |= {
        shared.SIGNALHIRE_SAMPLE,
        shared.GROWTH_FULL,
        shared.GROWTH_NONE,
        shared.GROWTH_FAILED,
    }
    close = [
        (lead, company.name)
        for lead in sorted(found)
        for company in made_up.COMPANIES
        if names_are_close(lead, company.name)
    ]
    assert close == []


# --- The stand-in holds what our copy holds ----------------------------------------------------


def demo_hubspot() -> Any:
    """The stand-in for HubSpot as the demo's app gets it (`demo/app.py`)."""
    return fake_backend.fake_hubspot(export=False, made_up=True, today=TODAY)


def test_the_demos_stand_in_for_hubspot_holds_the_companies() -> None:
    hubspot = demo_hubspot()

    assert set(made_up.COMPANY_IDS) <= set(hubspot.companies)
    assert len(made_up.people()) == 100
    assert set(hubspot.contacts) == {person.id for person in made_up.people()} | MISSED
    assert set(made_up.DEAL_IDS) <= set(hubspot.deals)
    assert set(made_up.MEETING_IDS) <= set(hubspot.meetings)
    assert len(hubspot.call_log) == sum(len(made_up.call_days(c)) for c in made_up.COMPANIES)
    owners = {owner.id: owner for owner in hubspot.owners_active}
    assert {shared.JO, shared.PAT, shared.KIM, shared.LEE} <= set(owners)
    assert [team.name for team in owners[shared.PAT].teams] == [shared.DASH_TEAM]


def test_the_fake_backend_itself_is_as_it_was(monkeypatch: pytest.MonkeyPatch) -> None:
    """The made-up companies are the demo site's own. The fake backend's HubSpot holds none of
    them, and its samples leave their step out, so it starts with what it always had."""
    hubspot = fake_backend.fake_hubspot(export=False)
    assert not set(made_up.COMPANY_IDS) & set(hubspot.companies)
    assert set(hubspot.contacts) == MISSED
    assert not hubspot.call_log and not hubspot.meetings

    asked: list[dict[str, Any]] = []

    async def fill(sessions: Any, **told: Any) -> list[str]:
        asked.append(told)
        return []

    monkeypatch.setattr(shared, "fill", fill)
    asyncio.run(fake_backend.add_samples())
    asyncio.run(fake_backend.add_samples(only=("companies",)))
    assert [(told["only"], told["without"]) for told in asked] == [
        (None, ("companies",)),
        (("companies",), ()),
    ]


def test_a_company_reads_back_from_the_stand_in_as_the_sync_would_save_it() -> None:
    """One definition: what `company_properties` writes in HubSpot's own field names is what the
    sync's own code reads back, column by column."""
    fields = load_field_map()
    names = {owner: name for owner, name, *_ in shared.DASH_OWNERS}
    convert = Converter(Lookups(owners=names), Problems())
    company = made_up.BY_NUMBER[15]  # four offices, a customer, Lee's
    hubspot = demo_hubspot()
    record = hubspot.companies[company.id].as_object(fields.company_properties(), False)

    rows = company_rows(record, fields, convert)

    row = rows.company
    assert (row.name, row.domain, row.city, row.state) == (
        "Sample Highland Telecom",
        "sample-highland-telecom.example.com",
        "Melbourne",
        "VIC",
    )
    assert (row.employees, row.industry, row.owner) == (4200, "Telecommunications", "Lee Sample")
    assert row.last_contacted == TODAY.fromordinal(TODAY.toordinal() - 11)
    assert row.offices_on_record == "Melbourne, Brisbane, Sydney, Perth"
    assert [office.city for office in rows.offices] == ["Melbourne", "Brisbane", "Sydney", "Perth"]
    assert convert.problems == Problems()  # nothing was cut, unknown or unreadable


# --- Nothing can reach anyone --------------------------------------------------------------------


def test_the_reader_tells_a_reserved_name_and_number_from_one_that_could_reach_someone() -> None:
    text = (
        "See https://www.sample-freight.example.com/about, jo@sample.example.org, "
        "ring 03 5550 1234 or 0491 570 156. Not northwind.com.au, jo@acme.com, "
        "https://news.smh.com.au/x, (03) 9000 0000, +61 400 000 000 or 1300 200 750."
    )
    assert could_reach_someone([text]) == {
        "northwind.com.au",
        "acme.com",
        "news.smh.com.au",
        "0390000000",
        "0400000000",
        "1300200750",
    }
    assert could_reach_someone(["a.test, b.invalid, c.example, localhost.example.net"]) == set()
    assert reserved_host("EXAMPLE.com") and not reserved_host("notexample.com")
    assert phones_in("lease 2026-12-18, A$1,300,200 and 990000101") == set()
    # A name is read whole: a reserved start with more after it is another name.
    assert could_reach_someone(
        ["sample.example.com.nz and https://sample.example.com.evil.io/"]
    ) == {
        "sample.example.com.nz",
        "sample.example.com.evil.io",
    }
    assert could_reach_someone(["Sample Pty.Ltd grew 1.5 times, see notes.md"]) == set()


def test_only_the_eight_mobiles_kept_for_fiction_are_reserved() -> None:
    """PLAN-V39 T4-3: not the whole `0491 570 XXX` range. The samples use exactly those."""
    eight = {mobile.replace(" ", "") for mobile in made_up.MOBILES}
    assert len(eight) == 8
    assert eight == {f"0491570{last}" for last in reserved.RESERVED_MOBILES}
    in_range = {f"0491570{last:03d}" for last in range(1000)}
    assert {phone for phone in in_range if reserved.reserved_phone(phone)} == eight
    assert could_reach_someone(["0491 570 000, 0491 570 155 or +61 491 570 999"]) == {
        "0491570000",
        "0491570155",
        "0491570999",
    }
    for area in ("02", "03", "07", "08"):
        assert reserved.reserved_phone(f"{area}55501234")
    assert not reserved.reserved_phone("0455501234") and not reserved.reserved_phone("0655501234")


def test_the_made_up_claude_keeps_every_website_under_a_reserved_name() -> None:
    assert reserved_site("acme.com.au") == "acme.example.com"
    assert reserved_site("www.smh.com.au") == "news.example.com"
    assert reserved_site("sample.example.com") == "sample.example.com"
    moved = reserved_sites_in('{"url": "https://www.afr.com/a-b", "site": "Acme.com.au"}')
    assert moved == '{"url": "https://paper.example.com/a-b", "site": "acme.example.com"}'
    claude = fake_backend.fake_claude(TODAY, delay_seconds=0)
    assert claude.reserved_sites
    scenario, facts = fake_backend.sample_world(TODAY)
    websites = [candidate.website for group in scenario.values() for candidate in group]
    websites += [fact.website.value for fact in facts.values()]
    assert all(reserved_host(site) for site in websites), websites


def stand_in_texts(hubspot: Any) -> Iterator[str]:
    for store in ("companies", "deals", "contacts", "call_log", "tasks", "meetings", "notes"):
        for record in getattr(hubspot, store).values():
            yield " | ".join(str(value) for value in record.properties.values() if value)
    for owner_id, email in hubspot.owner_email.items():
        yield f"{owner_id} {email}"


def test_nothing_in_the_stand_ins_can_reach_anyone() -> None:
    texts = list(stand_in_texts(demo_hubspot()))
    assert len(texts) > 200  # 40 companies, 100 people, their calls, meetings and deals
    assert could_reach_someone(texts) == set()
    # They do hold websites, emails and phones: the reader had something to read.
    assert len({host for text in texts for host in hosts_in(text)}) >= 40
    assert len({phone for text in texts for phone in phones_in(text)}) >= 100

    microsoft = fake_backend.fake_microsoft(TODAY)
    week = [str(vars(microsoft))] + [str(event) for event in shared.sample_events(TODAY)]
    assert could_reach_someone(week) == set()


async def unreserved(factory: Factory) -> tuple[int, dict[str, set[str]]]:
    """How many rows the database holds, and per table what in them could reach someone. The
    two tools' own sites are the app's own links."""
    found: dict[str, set[str]] = {}
    read = 0
    async with factory() as db:
        tables = await db.execute(
            text(
                "SELECT table_schema, table_name FROM information_schema.tables "
                "WHERE table_type = 'BASE TABLE' "
                "AND table_schema NOT IN ('pg_catalog', 'information_schema')"
            )
        )
        for schema, table in tables.all():
            # A memory row's numbers are no text: left out, as a long run of digits reads like
            # a phone number.
            name = f'"{schema}"."{table}"'
            rows = await db.scalars(text(f"SELECT (to_jsonb(t) - 'embedding')::text FROM {name} t"))
            texts = list(rows.all())
            read += len(texts)
            bad = could_reach_someone(texts, allowed=OWN_TOOLS)
            if bad:
                found[f"{schema}.{table}"] = bad
    return read, found


@pytest.mark.integration
async def test_nothing_in_the_filled_database_can_reach_anyone(demo_site: Site) -> None:
    """Every row of every table, after the demo's fill and again after a whole Lead Finder run
    on the stand-in for Claude: no website, email or phone number outside the reserved ones."""
    read, found = await unreserved(demo_site.sessions)
    assert read > 600  # the samples' rows, each read whole
    assert found == {}

    options = await demo_site.get("/lead-finder/run-options")
    defaults = options["defaults"]
    params = {key: defaults[key] for key in ("cities", "triggers", "since_days", "area")}
    params["target_companies"] = options["target_companies"]["default"]
    run = await demo_site.post(
        "/runs",
        json={"app": "lead_finder", "mode": "discovery", "params": params},
        headers={"Idempotency-Key": str(uuid.uuid4())},
    )
    await wait_until_idle(demo_site.app.state.run_manager, timeout=180)
    finished = await demo_site.get(f"/runs/{run['id']}")
    assert finished["status"] == "done", finished
    leads = await demo_site.get("/lead-finder/leads", params={"run_id": run["id"], "limit": 100})
    assert leads["total"] > 0
    # No company the run found was taken for one of the made-up HubSpot companies.
    # No company the run found was taken for one of the made-up HubSpot companies. (One is a
    # possible match for an older sample, "Sample Insurance": a flag for a person, as on live.)
    assert "in_hubspot" not in {lead["hubspot_status"] for lead in leads["items"]}
    matched = [lead["company"] for lead in leads["items"] if lead["hubspot_status"] != "new"]
    assert [
        (lead, company.name)
        for lead in matched
        for company in made_up.COMPANIES
        if names_are_close(lead, company.name)
    ] == []

    more, found = await unreserved(demo_site.sessions)
    assert more > read  # the run wrote its leads, searches and memory
    assert found == {}


# --- The export stays closed -------------------------------------------------------------------

_opened: list[str] = []
_watching = False


def _note_opens(event: str, args: tuple[Any, ...]) -> None:
    if _watching and event == "open" and str(args[0]).casefold().endswith("companies.xlsx"):
        _opened.append(str(args[0]))


sys.addaudithook(_note_opens)  # Python can't take a hook off again: it only notes while watching


@pytest.mark.integration
async def test_demo_mode_never_opens_the_client_export(
    demo_site: Site, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The fill, the app's start with its stand-ins, and a look at Companies: nothing opens
    `COMPANIES.xlsx`, whether it is on this computer or not."""
    global _watching
    here = tmp_path / "COMPANIES.xlsx"
    here.write_bytes(b"not a real export")
    _watching = True
    try:
        _open(here)
        assert _opened == [str(here)]  # the watch sees an open
        _opened.clear()
        monkeypatch.setattr(fake_backend, "EXPORT", here)

        assert get_settings().demo_mode
        assert fake_backend.export_file() is None
        assert (await fake_backend.load_hubspot()).startswith("No HubSpot export")
        demo_hubspot()
        from demo import samples
        from demo.app import build_app

        assert await samples.fill_once(demo_site.sessions, today=TODAY, now=shared_now()) == [
            samples.ALREADY_IN
        ]
        build_app(TODAY, delay_seconds=0)
        await demo_site.get("/companies?limit=5")
        assert _opened == []
    finally:
        _watching = False
        _opened.clear()


def _open(path: Path) -> None:
    with path.open("rb"):
        pass


def shared_now() -> Any:
    from tests.demo.conftest import NOW

    return NOW


# --- The demo shows them -------------------------------------------------------------------------


async def count(factory: Factory, table: type, *where: Any) -> int:
    async with factory() as db:
        return int(await db.scalar(select(func.count()).select_from(table).where(*where)) or 0)


@pytest.mark.integration
async def test_companies_its_search_call_prep_and_look_alikes_show_them(demo_site: Site) -> None:
    ours = HubSpotCompany.hubspot_id.in_(made_up.COMPANY_IDS)
    assert await count(demo_site.sessions, HubSpotCompany, ours) == 40
    # Theirs only: the deals' samples have people and an office of their own (PLAN-V40).
    people_of_ours = HubSpotContact.hubspot_company_id.in_(made_up.COMPANY_IDS)
    assert await count(demo_site.sessions, HubSpotContact, people_of_ours) == 100
    offices_of_ours = HubSpotOffice.hubspot_company_id.in_(made_up.COMPANY_IDS)
    assert await count(demo_site.sessions, HubSpotOffice, offices_of_ours) == 65

    # Companies: the list, a search by name and by industry, and the city and owner filters.
    everything = await demo_site.get("/companies?limit=100")
    assert everything["total"] >= 65
    names = {row["name"] for row in everything["items"]}
    assert {company.name for company in made_up.COMPANIES} <= names
    by_name = await demo_site.get("/companies?q=Kookaburra")
    assert [row["name"] for row in by_name["items"]] == ["Sample Kookaburra Couriers"]
    by_industry = await demo_site.get("/companies?q=Mining")
    assert {row["name"] for row in by_industry["items"]} >= {
        "Sample Ironbark Drilling",
        "Sample Goldfields Exploration",
        "Sample Hunter Steelworks",
    }
    in_hobart = await demo_site.get("/companies?city=Hobart")
    assert {row["name"] for row in in_hobart["items"]} == {
        "Sample Derwent Outfitters",
        "Sample Tasman Aquaculture",
    }
    pats = await demo_site.get("/companies?owner=Pat Sample&limit=100")
    assert pats["total"] >= 11
    facets = await demo_site.get("/companies/facets")
    assert {"Hobart", "Darwin", "Canberra", "Perth"} <= {city["value"] for city in facets["cities"]}
    assert "Pat Sample" in {owner["value"] for owner in facets["owners"]}

    # My accounts: the companies of Pat's (the demo's Platform admin) most worth a call.
    worth = await demo_site.get("/companies?worth_a_call=true")
    assert {row["name"] for row in worth["items"]} == {
        made_up.BY_NUMBER[number].name for number, *_ in made_up.PICKS
    }
    picks = await demo_site.get("/companies/accounts/picks")
    assert picks["total"] == len(made_up.PICKS) and picks["items"][0]["jump"] is True

    # The prep box's search: a company, and a person.
    found = await demo_site.get("/companies/search?q=Highland")
    assert [row["name"] for row in found["companies"]] == ["Sample Highland Telecom"]
    person = made_up.people()[0]
    people = await demo_site.get(f"/companies/search?q={person.first} {person.last}")
    assert [(row["name"], row["company_name"]) for row in people["people"]] == [
        (person.name, person.company.name)
    ]

    # One company: its offices, people, calls and deal.
    law = made_up.BY_NUMBER[1]
    detail = await demo_site.get(f"/companies/{law.id}")
    assert detail["name"] == law.name and detail["owner"] == "Pat Sample"
    assert detail["website"] == "sample-harbour-law.example.com"
    assert {office["label"] for office in detail["offices"]} == {"Melbourne", "Sydney"}
    assert len(detail["people"]) == 3 and len(detail["calls"]) == 2
    assert [deal["name"] for deal in detail["deals"]] == ["Sample Harbour Law - Level 12 fitout"]
    assert detail["relationship"]["stage"] == "open_deal"

    # Call prep opens on the quick facts, free, from our copy: the company, its people with
    # their numbers, and the last call.
    facts = await demo_site.get(f"/companies/{law.id}/facts")
    assert facts["company_name"] == law.name and facts["phone"] == law.phone()
    assert "Industry: Law Practice." in [fact["text"] for fact in facts["facts"]]
    assert [person["name"] for person in facts["people"]] == [
        person.name for person in made_up.people() if person.company is law
    ]
    assert facts["last_call"]["owner"] == "Pat Sample"

    # My meetings: Pat's own, once an admin has switched Meetings on in Settings (it starts
    # off, as on a new site). HubSpot's meetings count as read, so they show at once.
    await demo_site.ok("PATCH", "/settings", json={"values": {"meeting_forms_enabled": True}})
    mine = await demo_site.get("/companies/meetings?who=mine")
    assert mine["meetings_state"] == "ready" and mine["linked"] is True
    assert {row["meeting"]["title"] for row in mine["items"]} >= {"Workplace strategy catch-up"}
    assert {row["owner_name"] for row in mine["items"]} == {"Pat Sample"}
    everyone = await demo_site.get("/companies/meetings")
    assert everyone["total"] > mine["total"] >= 1

    # Look-alikes: a lead compared with the made-up HubSpot companies that have a deal.
    async with demo_site.sessions() as db:
        lead = await db.scalar(select(Lead.id).where(Lead.company == shared.SIGNALHIRE_SAMPLE))
    alike = await demo_site.get(f"/lead-finder/leads/{lead}/similar")
    assert len(alike["deals"]) >= 3
    assert {row["hubspot_id"] for row in alike["deals"]} & set(made_up.COMPANY_IDS)
