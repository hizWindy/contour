"""The report page's side panel (PLAN-V32 T3-3, choice 27), through `GET /research/reports/{id}`
with sign-in on, on the test database. Free: our HubSpot copy and saved Core Signal numbers only.

- **Who to call:** a leader with the same full name among that company's own HubSpot contacts is
  "in HubSpot", with the contact's link and their last call's time and outcome; two contacts
  with the name give no link; no match, or a company not in HubSpot, is "not in HubSpot"; a job
  title with no name is "no name". No HubSpot contact's name, email or phone number comes back.
- **Access:** the marks and the company in HubSpot only with the Companies tick; the route needs
  the Research tick; and no marks while our copy has no contacts or calls at all.
- **In HubSpot:** the owner, the last contact, the active deals as the Deals tab counts them, and
  the link. **Growth:** the company page's own part.
- A report still running has no panel, and one saved before PLAN-V32 has no one to call.

Made-up names only (Northwind, Sample Logistics Pty Ltd; Dana Reid, Priya Nair, Jo Sample).
"""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest

from apps.companies.research.keys import Company
from core.auth.features import default_features
from core.company_leads import CompanyReport
from core.coresignal.growth import save_snapshot
from core.coresignal.record import read_record
from core.hubspot.models import HubSpotCall, HubSpotContact, HubSpotDealStage
from tests.companies.helpers import add, company, deal
from tests.companies.research_world import STAFF_RESEARCH, a_report, person
from tests.core.auth_world import GOOD, World, sign_in
from tests.core.coresignal_fake import NORTHWIND, NORTHWIND_ANSWER

pytestmark = pytest.mark.integration
REPORTS = "/api/v1/companies/research/reports"
PAGE = "https://www.northwind.example/team"
HUBSPOT = "https://app.hubspot.com/contacts/1"
CONTACT_EMAIL = "dana.reid@northwind.example"
CONTACT_PHONE = "+61 3 9555 0142"
NORTHWIND_KEY = Company.of("Northwind", website=NORTHWIND, hubspot_id="901")


@asynccontextmanager
async def signed_in(world: World, login: str) -> AsyncIterator[httpx.AsyncClient]:
    async with world.browser() as browser:
        assert (await sign_in(browser, login=login, password=GOOD)).status_code == 200
        yield browser


@pytest.fixture
async def people(world: World) -> None:
    """Jo: the Research and Companies ticks. Pat: Research only. Sam: no Research."""
    await person(world, "josample", "staff", STAFF_RESEARCH)
    await person(world, "patsample", "staff", ["companies.research"])
    await person(world, "samsample", "staff", default_features("staff"))


def body(people: list[tuple[str, str]], roles: list[str]) -> dict[str, Any]:
    """A report as a finished research saves it, with its leaders and job titles."""
    return CompanyReport.model_validate(
        {
            "lead_id": uuid.uuid4(),
            "company": "Northwind",
            "result": "pass",
            "result_label": "Pass",
            "score": 70,
            "summary": "Northwind is hiring 40 staff in Melbourne.",
            "researched_at": datetime(2026, 11, 18, 1, tzinfo=UTC),
            "people": [
                {"name": name, "title": title, "source_url": PAGE} for name, title in people
            ],
            "contact_roles": roles,
        }
    ).model_dump(mode="json")


def contact(contact_id: str, company_id: str, name: str, **more: Any) -> HubSpotContact:
    return HubSpotContact(
        hubspot_id=contact_id,
        hubspot_company_id=company_id,
        name=name,
        hubspot_url=f"{HUBSPOT}/contact/{contact_id}",
        **more,
    )


def call(call_id: str, contact_id: str, at: datetime | None, outcome: str | None) -> HubSpotCall:
    return HubSpotCall(
        hubspot_id=call_id,
        hubspot_company_id="901",
        hubspot_contact_id=contact_id,
        called_at=at,
        outcome=outcome,
    )


async def northwind_in_hubspot(world: World) -> None:
    """Northwind (901) in our copy with its contacts, calls and deals, and Sample Logistics
    (902), whose contact Jo Sample isn't Northwind's."""
    await add(
        world,
        company(
            "901",
            "Northwind",
            domain=NORTHWIND,
            city="Melbourne",
            owner="Jo Sample",
            last_contacted=date(2026, 11, 3),
            hubspot_url=f"{HUBSPOT}/company/901",
        ),
        company("902", "Sample Logistics Pty Ltd", city="Perth"),
        HubSpotDealStage(
            pipeline_id="default", stage_id="open", pipeline="Sales", label="Open", closed=False
        ),
        HubSpotDealStage(
            pipeline_id="default", stage_id="won", pipeline="Sales", label="Won", closed=True
        ),
    )
    await add(
        world,
        contact(
            "c1",
            "901",
            "Dana Reid",
            job_title="Chief Executive Officer",
            email=CONTACT_EMAIL,
            phone=CONTACT_PHONE,
        ),
        contact("c2", "901", "Priya Nair"),
        contact("c3", "901", "PRIYA NAIR"),  # a second contact with the same name
        contact("c4", "901", "Dana"),  # one word: never counts
        contact("c5", "902", "Jo Sample"),  # another company's
        call("k1", "c1", datetime(2026, 10, 20, 1, tzinfo=UTC), "Connected"),
        call("k2", "c1", datetime(2026, 11, 3, 2, tzinfo=UTC), "No answer"),  # the newest
        call("k3", "c1", None, "Busy"),  # no time: never the last call
        call("k4", "c2", datetime(2026, 11, 10, 1, tzinfo=UTC), "Connected"),
        deal("d1", "901", "Open", pipeline_id="default", stage_id="open"),
        deal("d2", "901", "Open", pipeline_id="default", stage_id="open"),
        deal("d3", "901", "Won", pipeline_id="default", stage_id="won"),  # closed
        deal("d4", "901", "Old", stage_id=None),  # an export row: not active
        deal("d5", "902", "Open", pipeline_id="default", stage_id="open"),  # not Northwind's
    )


async def test_who_to_call_marks_each_leader_among_the_companys_own_contacts(
    world: World, people: None
) -> None:
    await northwind_in_hubspot(world)
    leaders = [
        ("Dana Reid", "Chief Executive Officer"),
        ("Priya Nair", "Chief Financial Officer"),
        ("Jo Sample", "Head of People and Culture"),
    ]
    row = a_report(NORTHWIND_KEY, report=body(leaders, ["Head of Property"]))
    await add(world, row)

    async with signed_in(world, "josample") as jo:
        answer = await jo.get(f"{REPORTS}/{row.id}")
    assert answer.status_code == 200, answer.text
    read = answer.json()

    dana, priya, jo_sample = read["who_to_call"]  # 3 at most: the job title is left out
    assert dana == {
        "name": "Dana Reid",
        "title": "Chief Executive Officer",
        "source_url": PAGE,
        "hubspot_mark": "in_hubspot",
        "hubspot_matches": 1,
        "hubspot_url": f"{HUBSPOT}/contact/c1",
        "last_call_at": "2026-11-03T02:00:00Z",
        "last_call_outcome": "No answer",
    }
    assert (priya["hubspot_mark"], priya["hubspot_matches"], priya["hubspot_url"]) == (
        "two_or_more",
        2,
        None,
    )
    assert (priya["last_call_at"], priya["last_call_outcome"]) == (None, None)
    assert (jo_sample["hubspot_mark"], jo_sample["hubspot_matches"]) == ("not_in_hubspot", 0)
    assert read["hubspot"] == {
        "owner": "Jo Sample",
        "last_contacted": "2026-11-03",
        "open_deals": 2,  # active only, and only Northwind's
        "hubspot_url": f"{HUBSPOT}/company/901",
    }
    # Only the research's own names go out: never a contact's email or phone number
    assert CONTACT_EMAIL not in answer.text and "9555" not in answer.text
    assert "PRIYA NAIR" not in answer.text


async def test_job_titles_have_no_name_and_a_company_not_in_hubspot_has_no_match(
    world: World, people: None
) -> None:
    """Sample Logistics isn't in our copy by this report: its leader Dana Reid isn't Northwind's
    contact of that name. CFO is Dana's own title, so it isn't asked for again."""
    await northwind_in_hubspot(world)
    row = a_report(
        Company.of("Sample Logistics Pty Ltd", city="Perth"),
        report=body(
            [("Dana Reid", "Chief Financial Officer")],
            ["CFO", "Head of Property", "Workplace Manager", "Office Manager"],
        ),
    )
    await add(world, row)

    async with signed_in(world, "josample") as jo:
        read = (await jo.get(f"{REPORTS}/{row.id}")).json()

    assert [
        (item["name"], item["title"], item["hubspot_mark"]) for item in read["who_to_call"]
    ] == [
        ("Dana Reid", "Chief Financial Officer", "not_in_hubspot"),
        (None, "Head of Property", "no_name"),
        (None, "Workplace Manager", "no_name"),
    ]
    assert all(item["source_url"] is None for item in read["who_to_call"][1:])
    assert read["hubspot"] is None
    assert read["growth"] == {"state": "none", "numbers": None, "problem": None}


async def test_the_marks_and_hubspot_need_the_companies_tick_and_the_route_needs_research(
    world: World, people: None
) -> None:
    await northwind_in_hubspot(world)
    leaders = [("Dana Reid", "Chief Executive Officer")]
    row = a_report(NORTHWIND_KEY, report=body(leaders, ["Head of Property"]))
    await add(world, row)

    async with signed_in(world, "patsample") as pat:
        read = (await pat.get(f"{REPORTS}/{row.id}")).json()
    async with signed_in(world, "samsample") as sam:
        refused = await sam.get(f"{REPORTS}/{row.id}")

    assert [
        (item["name"], item["title"], item["hubspot_mark"], item["hubspot_matches"])
        for item in read["who_to_call"]
    ] == [
        ("Dana Reid", "Chief Executive Officer", None, 0),
        (None, "Head of Property", None, 0),
    ]
    assert all(
        (item["hubspot_url"], item["last_call_at"], item["last_call_outcome"]) == (None,) * 3
        for item in read["who_to_call"]
    )
    assert read["hubspot"] is None
    assert read["growth"]["state"] == "none"  # Growth is for everyone with the Research tick
    assert (refused.status_code, refused.json()["code"]) == (403, "feature_not_allowed")


async def test_no_marks_while_our_copy_has_no_contacts_or_calls(world: World, people: None) -> None:
    """HubSpot's contacts scope isn't there yet: "Not in HubSpot yet" would be a guess."""
    await add(world, company("901", "Northwind", domain=NORTHWIND, owner="Jo Sample"))
    row = a_report(NORTHWIND_KEY, report=body([("Dana Reid", "Chief Executive Officer")], []))
    await add(world, row)
    async with signed_in(world, "josample") as jo:
        read = (await jo.get(f"{REPORTS}/{row.id}")).json()
    assert [item["hubspot_mark"] for item in read["who_to_call"]] == [None]
    assert read["hubspot"]["owner"] == "Jo Sample"  # the company is still in our copy
    assert read["hubspot"]["open_deals"] == 0


async def test_growth_is_the_company_pages_part_by_the_reports_website(
    world: World, people: None
) -> None:
    await northwind_in_hubspot(world)
    async with world.factory() as db:
        await save_snapshot(
            db,
            domain=NORTHWIND,
            record=read_record(NORTHWIND_ANSWER),
            purpose="research",
            read_at=datetime.now(UTC) - timedelta(days=3),
            hubspot_company_id=None,
        )
        await db.commit()
    row = a_report(NORTHWIND_KEY, report=body([], []))
    await add(world, row)
    async with signed_in(world, "josample") as jo:
        read = (await jo.get(f"{REPORTS}/{row.id}")).json()
        page = (await jo.get("/api/v1/companies/901")).json()
    assert read["growth"]["state"] == "numbers"
    assert read["growth"]["numbers"]["headcount_now"] == 310
    assert read["growth"] == page["growth"]  # the same part the company page has
    assert read["who_to_call"] == []  # a report with no leaders and no job titles


async def test_a_running_report_and_an_old_report_have_no_one_to_call(
    world: World, people: None
) -> None:
    await northwind_in_hubspot(world)
    going = a_report(NORTHWIND_KEY, status="running", finished=None)
    old = body([], [])
    for part in ("who_they_are", "people", "contact_roles", "size", "boosters", "dampeners"):
        del old[part]
    saved = a_report(NORTHWIND_KEY, report=old)
    await add(world, going, saved)

    async with signed_in(world, "josample") as jo:
        running = (await jo.get(f"{REPORTS}/{going.id}")).json()
        before = (await jo.get(f"{REPORTS}/{saved.id}")).json()

    assert (running["who_to_call"], running["hubspot"], running["growth"]) == ([], None, None)
    assert before["who_to_call"] == [] and before["report"]["people"] == []
    assert before["hubspot"]["open_deals"] == 2  # the company's panel still shows
