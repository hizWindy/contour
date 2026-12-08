"""The Research routes (PLAN-V29 T3-2, choices 17 to 21), through the API with sign-in on, on the
test database. Claude is never called: a fake run engine keeps each start, and the one real run
uses the fake Claude.

- **Guards:** every route needs a session and the Research tick; a Viewer reads every report but
  never starts one.
- **Start:** the Assistant's run of one company, for a person without the Lead Finder tick; a
  typed website goes in the key; the same Idempotency-Key gives the same report; while one of a
  company is going, another start gives that one back and starts nothing; a HubSpot company's
  report is keyed and named by our copy, while the run researches the name in the box, HubSpot's
  spelling only while HubSpot names may go to Claude, and is marked from HubSpot for Signal Hire
  (choice 17, PLAN-V29 T3-5); a name that can't be researched is a plain 422; and while another
  run fills the run limit, the start says so in Research's own words.
- **The current report:** the newest finished one, fresh for `research_reuse_days`, a research
  going now, and the one question with its cost.
- **The list:** newest first; everyone's, mine or my team's (by HubSpot teams); by company or
  domain; a page at a time; one row a company, with its earlier tries inside (PLAN-V36 T4-2);
  and why Mine or My team is empty.
- **One report**, with its body; and a read fills a report its run's end missed: done from the
  lead, or failed after a restart or with its run gone. No email address or phone number the
  lead's card had reaches the page (PLAN-V29 T3-5).
- **The findings relay:** a person without the Lead Finder tick follows a real research's
  findings and its end, and nothing else of the run, whose own feed stays closed to them.

Made-up names only (Northwind, Sample Logistics Pty Ltd, Jo Sample Trading, Pat Sample Freight).
"""

import json
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import timedelta
from decimal import Decimal
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update

from apps.companies.meeting_store import NOT_LINKED_TEAM
from apps.companies.research.api import RELAYED
from apps.companies.research.keys import Company
from apps.companies.research.models import ResearchReport
from apps.companies.research.words import FAILED_RESTARTED, FAILED_RUN_GONE, NO_ACCOUNT
from apps.lead_finder.steps import graph
from core.api.deps import settings_dependency
from core.api.errors import Problem
from core.auth.features import default_features
from core.auth.models import User
from core.auth.sessions import AuthContext
from core.company_leads import CompanyReport
from core.hubspot.models import HubSpotOwnerTeam
from core.runs.models import Run
from tests.companies.helpers import add, company
from tests.companies.research_world import (
    RUN_DAY,
    STAFF_RESEARCH,
    FakeRuns,
    a_report,
    done_event,
    ended_run,
    no_env,
    person,
    real_engine,
)
from tests.core.auth_world import GOOD, World, make_platform_admin, sign_in
from tests.core.runs_fakes import wait_until_idle
from tests.lead_finder.test_company_report import DIGITS, EMAIL, dirty_northwind

pytestmark = pytest.mark.integration
API = "/api/v1/companies/research"
REPORTS = f"{API}/reports"
CURRENT = f"{API}/current"
BOSS = "Al Sample"  # the Platform admin a refusal names


@pytest.fixture(autouse=True)
def sample_day(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(graph, "run_day", lambda: RUN_DAY)


@pytest.fixture
async def people(world: World) -> dict[str, AuthContext]:
    """Jo: Staff with Research but no Lead Finder tick. Pat: a Viewer with Research. Sam: Staff
    with the starting ticks, so no Research."""
    await make_platform_admin(world, name=BOSS)
    viewer = [*default_features("viewer"), "companies.research"]
    return {
        "jo": await person(world, "josample", "staff", STAFF_RESEARCH),
        "pat": await person(world, "patsample", "viewer", viewer),
        "sam": await person(world, "samsample", "staff", default_features("staff")),
    }


@asynccontextmanager
async def signed_in(world: World, login: str) -> AsyncIterator[httpx.AsyncClient]:
    async with world.browser() as browser:
        assert (await sign_in(browser, login=login, password=GOOD)).status_code == 200
        yield browser


def fake_runs(world: World, **options: Any) -> FakeRuns:
    made = FakeRuns(world, **options)
    world.app.state.run_manager = made
    return made


async def saved(world: World) -> list[ResearchReport]:
    async with world.factory() as db:
        return list(await db.scalars(select(ResearchReport).order_by(ResearchReport.created_at)))


def names(page: dict[str, Any]) -> list[str]:
    return [item["company"] for item in page["items"]]


# --- Guards ------------------------------------------------------------------------------------


async def test_every_route_needs_sign_in_and_the_research_tick(
    world: World, people: dict[str, AuthContext]
) -> None:
    row = a_report(Company.of("Northwind"))
    await add(world, row)
    calls: list[tuple[str, str, dict[str, Any] | None]] = [
        ("GET", f"{CURRENT}?name=Northwind", None),
        ("GET", REPORTS, None),
        ("POST", REPORTS, {"company": "Northwind"}),
        ("GET", f"{REPORTS}/{row.id}", None),
        ("GET", f"{REPORTS}/{row.id}/findings", None),
    ]
    async with world.browser() as nobody:
        for method, path, body in calls:
            answer = await nobody.request(method, path, json=body)
            assert (answer.status_code, answer.json()["code"]) == (401, "auth_required"), path
    async with signed_in(world, "samsample") as sam:
        for method, path, body in calls:
            answer = await sam.request(method, path, json=body)
            assert (answer.status_code, answer.json()["code"]) == (403, "feature_not_allowed")
            assert answer.json()["detail"] == (
                f"You don't have access to Research. Ask {BOSS} to turn it on."
            )


async def test_a_viewer_reads_every_report_but_never_starts_one(
    world: World, people: dict[str, AuthContext]
) -> None:
    runs = fake_runs(world)
    await add(world, a_report(Company.of("Northwind"), made_by=people["jo"].user.id))
    async with signed_in(world, "patsample") as pat:
        page = (await pat.get(REPORTS)).json()
        assert names(page) == ["Northwind"] and page["items"][0]["started_by"] == "Josample"
        refused = await pat.post(REPORTS, json={"company": "Sample Logistics"})
        assert (refused.status_code, refused.json()["code"]) == (403, "viewer_read_only")
    assert runs.started == []


# --- Start -------------------------------------------------------------------------------------


async def test_a_start_is_the_assistants_run_and_one_research_of_a_company_at_a_time(
    world: World, people: dict[str, AuthContext]
) -> None:
    runs = fake_runs(world)
    body = {
        "company": "Northwind",
        "city": "Melbourne",
        "website": "https://www.Northwind.com.au/x",
    }
    async with signed_in(world, "josample") as jo:
        first = await jo.post(REPORTS, json=body, headers={"Idempotency-Key": "box-1"})
        assert first.status_code == 201, first.text
        started = first.json()
        report = started["report"]
        assert started["started"] is True
        assert (report["status"], report["company"], report["city"], report["domain"]) == (
            "running",
            "Northwind",
            "Melbourne",
            "northwind.com.au",  # the typed website, in the key
        )
        assert (report["style"], report["started_by"], report["mine"]) == (
            "standard",
            "Josample",
            True,
        )

        again = await jo.post(REPORTS, json=body, headers={"Idempotency-Key": "box-1"})
        assert again.status_code == 201
        assert (again.json()["report"]["id"], again.json()["started"]) == (report["id"], True)
        other = await jo.post(REPORTS, json={"company": "NORTHWIND", "website": "northwind.com.au"})
        assert other.status_code == 200  # one is going: it comes back, and nothing starts
        assert (other.json()["report"]["id"], other.json()["started"]) == (report["id"], False)

    assert runs.started == [
        (
            "lead_finder",
            "company",
            {"companies": [{"name": "Northwind", "city": "Melbourne"}], "from_assistant": True},
            "box-1",
        )
    ]
    (row,) = await saved(world)
    assert (row.company_key, row.made_by) == ("domain:northwind.com.au", people["jo"].user.id)


async def test_a_hubspot_company_is_keyed_by_our_copy_and_researched_by_the_name_in_the_box(
    world: World, people: dict[str, AuthContext]
) -> None:
    """With HubSpot names off, the run gets the words in the box, as the Assistant's does, and
    HubSpot's spelling never leaves. The person asked, so it runs (choice 17), marked from
    HubSpot so Signal Hire waits for its own names switch (PLAN-V29 T3-5)."""
    runs = fake_runs(world)
    world.app.dependency_overrides[settings_dependency] = lambda: no_env()  # both switches off
    await add(
        world,
        company("301", "Northwind Pty Ltd", city="Perth", domain="northwind.com.au"),
        company("302", "Sample Logistics Pty Ltd", city="Sydney"),
    )
    async with signed_in(world, "josample") as jo:
        made = await jo.post(REPORTS, json={"company": " north  wind ", "hubspot_id": "301"})
        assert made.status_code == 201, made.text
        report = made.json()["report"]
        assert (report["company"], report["city"], report["hubspot_id"], report["domain"]) == (
            "Northwind Pty Ltd",
            "Perth",
            "301",
            "northwind.com.au",
        )
        gone = await jo.post(REPORTS, json={"company": "Northwind", "hubspot_id": "999"})
        assert (gone.status_code, gone.json()["code"]) == (404, "company_not_found")

        names_on = no_env(hubspot_names_to_claude_ok=True)
        world.app.dependency_overrides[settings_dependency] = lambda: names_on
        spelled = await jo.post(REPORTS, json={"company": "sample logistics", "hubspot_id": "302"})
        assert spelled.status_code == 201, spelled.text

    boxed, by_hubspot = (start[2] for start in runs.started)
    assert boxed == {
        "companies": [{"name": "north wind", "city": "Perth"}],
        "from_assistant": True,
        "from_hubspot": True,
    }
    # With HubSpot names on, HubSpot's own spelling goes, as the Assistant sends it
    assert by_hubspot["companies"] == [{"name": "Sample Logistics Pty Ltd", "city": "Sydney"}]
    assert by_hubspot["from_hubspot"] is True
    first, second = await saved(world)
    assert (first.company_key, first.company_name) == ("hubspot:301", "Northwind Pty Ltd")
    assert (second.company_key, second.company_name) == ("hubspot:302", "Sample Logistics Pty Ltd")


async def test_a_name_that_cant_be_researched_is_a_plain_422(
    world: World, people: dict[str, AuthContext]
) -> None:
    runs = fake_runs(world, check=True)  # the real run's own field check
    async with signed_in(world, "josample") as jo:
        bad = await jo.post(REPORTS, json={"company": "!!"})
        assert (bad.status_code, bad.json()["code"]) == (422, "research_name")
        assert bad.json()["detail"].startswith("Use the company's name")
        nameless = await jo.get(CURRENT)
        assert (nameless.status_code, nameless.json()["code"]) == (422, "research_name")
    assert runs.started == [] and await saved(world) == []


async def test_while_another_run_fills_the_limit_a_start_says_so_in_researchs_words(
    world: World, people: dict[str, AuthContext]
) -> None:
    """Jo has Research but not the Lead Finder, so can't stop the other run: the words don't ask
    to. The run engine's code stays, and nothing is saved."""
    other = str(uuid.uuid4())
    busy = Problem(
        409,
        "A run is already going",
        "Wait for it to finish, or stop it, then start this one.",
        code="run_already_active",
        run_id=other,
    )
    runs = fake_runs(world, refuse=busy)
    async with signed_in(world, "josample") as jo:
        answer = await jo.post(REPORTS, json={"company": "Northwind"})
    assert answer.status_code == 409, answer.text
    assert answer.headers["content-type"].startswith("application/problem+json")
    refused = answer.json()
    assert (refused["code"], refused["title"], refused["detail"], refused["run_id"]) == (
        "run_already_active",
        "Research is busy",
        "Another research is running. Try again in a few minutes.",
        other,
    )
    assert runs.started == [] and await saved(world) == []


async def test_a_start_waits_for_the_run_engine(
    world: World, people: dict[str, AuthContext]
) -> None:
    async with signed_in(world, "josample") as jo:
        answer = await jo.post(REPORTS, json={"company": "Northwind"})
    assert (answer.status_code, answer.json()["code"]) == (503, "runs_not_ready")
    assert "Retry-After" in answer.headers


# --- The current report ------------------------------------------------------------------------


async def test_the_current_report_opens_while_fresh_with_the_one_question(
    world: World, people: dict[str, AuthContext]
) -> None:
    fake_runs(world, cost=Decimal("0.3712"))
    now = world.clock.now
    northwind = Company.of("Northwind", city="Melbourne")
    await add(
        world,
        a_report(northwind, finished=now - timedelta(days=40), score=50),
        a_report(northwind, finished=now - timedelta(days=10), score=81),
    )
    where = {"name": "Northwind", "city": "Melbourne"}
    async with signed_in(world, "josample") as jo:
        current = (await jo.get(CURRENT, params=where)).json()
        assert (current["report"]["score"], current["fresh"], current["reuse_days"]) == (
            81,
            True,
            30,
        )
        assert current["running"] is None
        assert (current["question"], current["cost_usd"]) == (
            "Research Northwind? About US$0.38.",
            "0.38",
        )

        world.app.dependency_overrides[settings_dependency] = lambda: no_env(research_reuse_days=7)
        stale = (await jo.get(CURRENT, params=where)).json()
        assert (stale["report"]["score"], stale["fresh"], stale["report"]["fresh"]) == (
            81,
            False,
            False,
        )

        run = Run(app="lead_finder", mode="company", status="running")
        await add(world, run)
        await add(world, a_report(northwind, status="running", finished=None, run_id=run.id))
        going = (await jo.get(CURRENT, params=where)).json()
        assert going["running"]["status"] == "running" and going["report"]["score"] == 81

        none_yet = (await jo.get(CURRENT, params={"name": "Sample Logistics"})).json()
        assert (none_yet["report"], none_yet["fresh"], none_yet["running"]) == (None, False, None)
        assert none_yet["question"] == "Research Sample Logistics? About US$0.38."


# --- The list ----------------------------------------------------------------------------------


async def link(world: World, person_id: uuid.UUID, owner_id: str) -> None:
    async with world.factory() as db:
        await db.execute(
            update(User)
            .where(User.id == person_id)
            .values(hubspot_owner_id=owner_id, hubspot_owner_matched_by="person")
        )
        await db.commit()


async def test_the_list_is_newest_first_by_who_and_by_company(
    world: World, people: dict[str, AuthContext]
) -> None:
    jo, pat = people["jo"], people["pat"]
    kim = await person(world, "kimsample", "staff", STAFF_RESEARCH)
    lee = await person(world, "leesample", "staff", STAFF_RESEARCH)
    for who, owner in ((jo, "11"), (kim, "12"), (lee, "13")):
        await link(world, who.user.id, owner)
    await add(
        world,
        HubSpotOwnerTeam(owner_id="11", team_id="900", team_name="Sample Sales"),
        HubSpotOwnerTeam(owner_id="12", team_id="900", team_name="Sample Sales"),
        HubSpotOwnerTeam(owner_id="13", team_id="901", team_name="Sample Leasing"),
    )
    now = world.clock.now
    await add(
        world,
        a_report(Company.of("Northwind"), made_by=jo.user.id, finished=now - timedelta(hours=1)),
        a_report(
            Company.of("Sample Logistics Pty Ltd"),
            made_by=kim.user.id,
            finished=now - timedelta(hours=2),
        ),
        a_report(
            Company.of("Jo Sample Trading", website="jst.com.au"),
            made_by=lee.user.id,
            finished=now - timedelta(hours=3),
        ),
        a_report(
            Company.of("Pat Sample Freight"), made_by=pat.user.id, finished=now - timedelta(hours=4)
        ),
    )
    every = ["Northwind", "Sample Logistics Pty Ltd", "Jo Sample Trading", "Pat Sample Freight"]
    async with signed_in(world, "josample") as browser:
        everyone = (await browser.get(REPORTS)).json()
        assert (names(everyone), everyone["total"], everyone["who"]) == (every, 4, "all")
        assert everyone["empty_reason"] is None
        mine = (await browser.get(REPORTS, params={"who": "mine"})).json()
        assert names(mine) == ["Northwind"] and mine["items"][0]["mine"] is True
        team = (await browser.get(REPORTS, params={"who": "team"})).json()
        assert names(team) == ["Northwind", "Sample Logistics Pty Ltd"]
        found = (await browser.get(REPORTS, params={"q": "SAMPLE"})).json()
        assert names(found) == every[1:]
        assert names((await browser.get(REPORTS, params={"q": "jst.com"})).json()) == [every[2]]
        paged = (await browser.get(REPORTS, params={"limit": 2, "offset": 1})).json()
        assert (names(paged), paged["total"]) == (every[1:3], 4)
    async with signed_in(world, "patsample") as browser:  # no HubSpot link
        team = (await browser.get(REPORTS, params={"who": "team"})).json()
        assert (team["items"], team["empty_reason"]) == ([], NOT_LINKED_TEAM)


async def test_a_company_tried_four_times_is_one_row_with_its_earlier_tries_inside(
    world: World, people: dict[str, AuthContext]
) -> None:
    """PLAN-V36 T4-2: on 8 Dec one company had 4 rows, 2 of them "Didn't finish". Each start
    saves its own row, so a retry after a try that didn't finish (a restart, a Stop) and a
    Research again each added one, and the list showed every row. Now the company is one row, its
    newest try, with the earlier ones inside; the total counts companies. What a research finds
    (a website) changes its key, never the name and city it was asked with, so its tries stay
    together. The same name in another city is another company."""
    jo, pat = people["jo"], people["pat"]
    now = world.clock.now
    asked = Company.of("Northwind Pty Ltd", city="Melbourne")
    found = Company.of("Northwind Pty Ltd", city="Melbourne", website="northwind.com.au")
    tries = [
        a_report(asked, status="failed", finished=now - timedelta(hours=8), made_by=jo.user.id),
        a_report(asked, status="failed", finished=now - timedelta(hours=6), made_by=jo.user.id),
        a_report(found, finished=now - timedelta(hours=4), made_by=pat.user.id),
        a_report(found, finished=now - timedelta(hours=1), made_by=jo.user.id),
    ]
    other = a_report(
        Company.of("Sample Logistics Pty Ltd"),
        finished=now - timedelta(hours=2),
        made_by=pat.user.id,
    )
    perth = a_report(Company.of("Northwind", city="Perth"), finished=now - timedelta(hours=3))
    await add(world, *tries, other, perth)
    async with signed_in(world, "josample") as browser:
        listed = (await browser.get(REPORTS)).json()
        mine = (await browser.get(REPORTS, params={"who": "mine"})).json()
        named = (await browser.get(REPORTS, params={"q": "northwind"})).json()
        paged = (await browser.get(REPORTS, params={"limit": 1, "offset": 1})).json()
    every = ["Northwind Pty Ltd", "Sample Logistics Pty Ltd", "Northwind"]
    assert (names(listed), listed["total"]) == (every, 3)
    northwind = listed["items"][0]
    assert (northwind["id"], northwind["status"], northwind["tries"]) == (
        str(tries[3].id),
        "done",
        4,
    )
    earlier = northwind["earlier"]
    assert [item["id"] for item in earlier] == [str(row.id) for row in reversed(tries[:3])]
    assert [item["status"] for item in earlier] == ["done", "failed", "failed"]
    assert earlier[0]["started_by"] == "Patsample" and earlier[1]["error"]
    assert "earlier" not in earlier[0]  # a try inside is a plain row
    assert [(item["tries"], item["earlier"]) for item in listed["items"][1:]] == [(1, []), (1, [])]
    # Mine groups my own tries only.
    assert (names(mine), mine["total"], mine["items"][0]["tries"]) == (every[:1], 1, 3)
    assert [item["status"] for item in mine["items"][0]["earlier"]] == ["failed", "failed"]
    assert (names(named), named["total"]) == ([every[0], every[2]], 2)
    assert (names(paged), paged["total"]) == ([every[1]], 3)


async def test_a_company_tried_twelve_times_sends_its_ten_newest_earlier_tries(
    world: World, people: dict[str, AuthContext]
) -> None:
    now = world.clock.now
    rows = [
        a_report(Company.of("Northwind"), status="failed", finished=now - timedelta(hours=hour))
        for hour in range(1, 13)
    ]
    await add(world, *rows)
    async with signed_in(world, "josample") as browser:
        (northwind,) = (await browser.get(REPORTS)).json()["items"]
    assert (northwind["id"], northwind["tries"]) == (str(rows[0].id), 12)
    assert [item["id"] for item in northwind["earlier"]] == [str(row.id) for row in rows[1:11]]


async def test_with_sign_in_off_mine_says_why_it_is_empty(world: World) -> None:
    world.settings(auth_required=False)
    await add(world, a_report(Company.of("Northwind")))
    async with world.browser() as browser:
        mine = (await browser.get(REPORTS, params={"who": "mine"})).json()
        assert mine == {"total": 0, "items": [], "who": "mine", "empty_reason": NO_ACCOUNT}
        assert (await browser.get(REPORTS)).json()["total"] == 1


# --- One report, and a read that fills what a run's end missed ---------------------------------


async def test_one_report_comes_with_its_body(world: World, people: dict[str, AuthContext]) -> None:
    body = CompanyReport.model_validate(
        {
            "lead_id": uuid.uuid4(),
            "company": "Northwind",
            "result": "pass",
            "result_label": "Pass",
            "score": 70,
            "summary": "Northwind is hiring 40 staff in Melbourne.",
            "researched_at": world.clock.now,
        }
    )
    row = a_report(Company.of("Northwind"), report=body.model_dump(mode="json"))
    await add(world, row)
    async with signed_in(world, "josample") as jo:
        one = (await jo.get(f"{REPORTS}/{row.id}")).json()
        assert (one["status"], one["report"]["summary"]) == ("done", body.summary)
        assert CompanyReport.model_validate(one["report"]) == body
        missing = await jo.get(f"{REPORTS}/{uuid.uuid4()}")
        assert (missing.status_code, missing.json()["code"]) == (404, "report_not_found")


async def test_a_report_whose_run_is_going_reads_as_running(
    world: World, people: dict[str, AuthContext]
) -> None:
    """The report page reads it again and again while the research runs (T3-3): each read is
    the row as it is now, never an error."""
    run = Run(app="lead_finder", mode="company", status="running")
    await add(world, run)
    going = a_report(Company.of("Northwind"), status="running", finished=None, run_id=run.id)
    await add(world, going)
    async with signed_in(world, "josample") as jo:
        first = await jo.get(f"{REPORTS}/{going.id}")
        again = await jo.get(f"{REPORTS}/{going.id}")
    assert first.status_code == 200, first.text
    read = first.json()
    assert (read["status"], read["report"], read["run_id"]) == ("running", None, str(run.id))
    assert again.json() == read


async def test_a_read_fills_a_report_its_runs_end_missed(
    world: World, people: dict[str, AuthContext]
) -> None:
    lead_id = uuid.uuid4()
    over = await ended_run(world, status="done", events=[done_event(lead_id)], lead_id=lead_id)
    waiting = a_report(Company.of("Northwind"), status="running", finished=None, run_id=over.id)
    restarted = await ended_run(world, status="interrupted", events=[])
    cut_off = a_report(
        Company.of("Sample Logistics Pty Ltd"),
        status="running",
        finished=None,
        run_id=restarted.id,
    )
    gone = a_report(Company.of("Jo Sample Trading"), status="running", finished=None)
    await add(world, waiting, cut_off, gone)
    async with signed_in(world, "josample") as jo:
        one = (await jo.get(f"{REPORTS}/{waiting.id}")).json()
        assert (one["status"], one["report"]["lead_id"], one["cost_usd"]) == (
            "done",
            str(lead_id),
            "0.412000",
        )
        by_name = {item["company"]: item for item in (await jo.get(REPORTS)).json()["items"]}
    assert (
        by_name["Sample Logistics Pty Ltd"]["status"],
        by_name["Sample Logistics Pty Ltd"]["error"],
    ) == (
        "failed",
        FAILED_RESTARTED,
    )
    assert (by_name["Jo Sample Trading"]["status"], by_name["Jo Sample Trading"]["error"]) == (
        "failed",
        FAILED_RUN_GONE,
    )


async def test_the_report_page_shows_no_email_or_phone_number_the_card_had(
    world: World, people: dict[str, AuthContext]
) -> None:
    """The report is made from the lead's card when the read fills it, and its texts are blanked
    (PLAN-V29 T3-5): the card's free text is never checked for them."""
    lead_id = uuid.uuid4()
    card = dirty_northwind().card
    over = await ended_run(
        world, status="done", events=[done_event(lead_id)], lead_id=lead_id, lead={"card": card}
    )
    waiting = a_report(Company.of("Northwind"), status="running", finished=None, run_id=over.id)
    await add(world, waiting)
    async with signed_in(world, "josample") as jo:
        page = await jo.get(f"{REPORTS}/{waiting.id}")
    assert page.status_code == 200, page.text
    body = page.json()["report"]
    assert body["summary"] == (
        "Northwind is hiring. Ring Jo Sample on [number left out] or write to [email left out]."
    )
    assert EMAIL not in page.text and DIGITS not in page.text
    (row,) = await saved(world)
    assert row.report is not None and EMAIL not in json.dumps(row.report)  # nor what is kept


# --- The findings relay ------------------------------------------------------------------------


def events_in(answer: httpx.Response) -> list[tuple[int, dict[str, Any]]]:
    """The (id, data) of each message of a finished stream."""
    found: list[tuple[int, dict[str, Any]]] = []
    seq = 0
    for line in answer.text.splitlines():
        if line.startswith("id:"):
            seq = int(line.split(":", 1)[1])
        elif line.startswith("data:"):
            found.append((seq, json.loads(line.split(":", 1)[1])))
    return found


async def test_findings_come_through_the_relay_without_the_lead_finder_tick(
    world: World, people: dict[str, AuthContext], monkeypatch: pytest.MonkeyPatch
) -> None:
    async with real_engine(world, monkeypatch) as manager, signed_in(world, "josample") as jo:
        made = await jo.post(REPORTS, json={"company": "Northwind", "city": "Melbourne"})
        assert made.status_code == 201, made.text
        report = made.json()["report"]
        await wait_until_idle(manager, timeout=60)

        relayed = await jo.get(f"{REPORTS}/{report['id']}/findings")
        assert relayed.status_code == 200
        assert relayed.headers["content-type"].startswith("text/event-stream")
        events = events_in(relayed)
        types = [data["type"] for _, data in events]
        assert "finding" in types and types[-2:] == ["company_done", "run_finished"]
        assert set(types) <= RELAYED  # nothing else of the run: no searches, plans or costs
        finding = next(data["data"] for _, data in events if data["type"] == "finding")
        assert finding["company"] == "Northwind" and "@" not in finding["text"]

        own_feed = await jo.get(f"/api/v1/runs/{report['run_id']}/events")
        assert own_feed.status_code == 403  # the run's own feed is the Lead Finder's
        last = events[-1][0]
        after = await jo.get(f"{REPORTS}/{report['id']}/findings", params={"after": last})
        assert after.status_code == 204
        done = (await jo.get(f"{REPORTS}/{report['id']}")).json()
        assert done["status"] == "done" and done["report"]["findings"]
        unknown = await jo.get(f"{REPORTS}/{uuid.uuid4()}/findings")
        assert (unknown.status_code, unknown.json()["code"]) == (404, "report_not_found")
