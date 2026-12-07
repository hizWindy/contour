"""PLAN-V35 T4-2: Ops' job routes.

The list and its filters, one job with its variations and history, adding, editing, moving
stages, variations, deleting, and who may do what: someone without the Ops tick is refused, and a
Viewer with it can look but not change. The clock starts on 4 Nov 2026 (Melbourne). Every name
is made up.
"""

import uuid
from datetime import date
from typing import Any

import httpx
import pytest
from sqlalchemy import select

from apps.ops.tables import Job, JobChange, Variation
from core.auth.models import User
from tests.core.auth_world import World, all_rows, make_platform_admin
from tests.ops.helpers import API, BOSS, add, as_person, company, person

pytestmark = pytest.mark.integration

TODAY = date(2026, 11, 4)


@pytest.fixture
async def boss(world: World) -> User:
    return await make_platform_admin(world, name=BOSS)


def job(client: str, **values: Any) -> Job:
    return Job(id=uuid.uuid4(), client_name=client, source="hand", **values)


def variation(job_id: uuid.UUID, cents: int, sent: date, status: str = "waiting") -> Variation:
    return Variation(
        id=uuid.uuid4(),
        job_id=job_id,
        description="More power points",
        amount_cents=cents,
        sent_on=sent,
        status=status,
        decided_on=None if status == "waiting" else sent,
    )


async def names(browser: httpx.AsyncClient, query: str = "") -> list[str]:
    answer = await browser.get(f"{API}/jobs{query}")
    assert answer.status_code == 200, answer.text
    return [row["client_name"] for row in answer.json()["items"]]


# --- The list -------------------------------------------------------------------------------------


async def test_a_row_carries_what_the_list_shows(world: World, boss: User) -> None:
    jo = await person(world, "jones", ["ops.jobs"])
    northwind = job(
        "Northwind",
        site_address="Level 3, 1 Sample Street, Melbourne",
        hubspot_company_id="301",
        manager_id=jo.id,
        stage="on_site",
        start_on=date(2026, 9, 1),
        agreed_handover=date(2026, 12, 18),
        expected_handover=date(2026, 12, 23),
        budget_cents=120_000_000,
        spent_cents=125_000_001,
        percent_done=60,
    )
    await add(world, northwind)
    await add(
        world,
        variation(northwind.id, 5_000_000, date(2026, 10, 1), "approved"),
        variation(northwind.id, 900_000, date(2026, 10, 20), "declined"),
        variation(northwind.id, 1_200_000, date(2026, 10, 12)),
        variation(northwind.id, 300_000, date(2026, 10, 28)),
    )
    async with as_person(world, "jones") as browser:
        answer = await browser.get(f"{API}/jobs")
        assert answer.status_code == 200, answer.text
        body = answer.json()
        assert (body["total"], body["limit"], body["offset"]) == (1, 50, 0)
        row = body["items"][0]
        expected = {
            "client_name": "Northwind",
            "hubspot_company_id": "301",
            "hubspot_deal_id": None,
            "site_address": "Level 3, 1 Sample Street, Melbourne",
            "manager": {"id": str(jo.id), "name": "Jones Sample"},
            "stage": "on_site",
            "stage_label": "On site",
            "start_on": "2026-09-01",
            "agreed_handover": "2026-12-18",
            "expected_handover": "2026-12-23",
            "handed_over_on": None,
            "handover_day": "2026-12-23",
            "budget_cents": 120_000_000,
            "approved_variations_cents": 5_000_000,
            "budget_with_variations_cents": 125_000_000,
            "spent_cents": 125_000_001,
            "percent_done": 60,
            "variations_waiting": 2,
            "variations_waiting_cents": 1_500_000,
            "oldest_variation_sent_on": "2026-10-12",
            "on_time": False,
            "late": True,
            "days_late": 5,
            "status_label": "Late",
            "over_budget": True,  # one cent past the budget with the approved variation
            "source": "hand",
            "version": 1,
            "deleted_at": None,
        }
        assert {key: row[key] for key in expected} == expected


async def seed_for_filters(world: World) -> dict[str, Job]:
    jo = await person(world, "jones", ["ops.jobs"])
    pat = await person(world, "patty", ["ops.jobs"])
    jobs = {
        # On time, in budget, hands over in 5 days.
        "Sample Bakery": job(
            "Sample Bakery",
            site_address="7 Sample Row",
            manager_id=jo.id,
            stage="handover",
            agreed_handover=date(2026, 11, 9),
            expected_handover=date(2026, 11, 9),
            budget_cents=50_000_000,
            spent_cents=50_000_000,
            hubspot_company_id="501",
        ),
        # Late: expected after agreed. Over budget.
        "Northwind": job(
            "Northwind",
            site_address="1 Sample Street",
            deal_name="Northwind - Fitout",
            manager_id=jo.id,
            stage="on_site",
            agreed_handover=date(2026, 12, 18),
            expected_handover=date(2026, 12, 23),
            budget_cents=100_000_000,
            spent_cents=100_000_001,
        ),
        # Late: the agreed date has passed, and there is no expected date. No budget.
        "Sample Freight": job(
            "Sample Freight",
            site_address="3 Sample Lane",
            manager_id=pat.id,
            stage="ordering",
            agreed_handover=date(2026, 11, 3),
            spent_cents=1_000_000,
        ),
        # The agreed date is today: not late. Nobody runs it.
        "Sample Legal": job(
            "Sample Legal",
            site_address="4 Sample Way",
            stage="design_approvals",
            agreed_handover=TODAY,
            budget_cents=20_000_000,
        ),
        # No dates at all: on time.
        "Sample Dental": job("Sample Dental", stage="design_approvals"),
        # Done late and over budget: Done is never late, but it is still over budget.
        "Sample Logistics Pty Ltd": job(
            "Sample Logistics Pty Ltd",
            site_address="2 Sample Road",
            manager_id=pat.id,
            stage="done",
            agreed_handover=date(2026, 8, 31),
            expected_handover=date(2026, 9, 14),
            handed_over_on=date(2026, 9, 16),
            budget_cents=48_000_000,
            spent_cents=49_000_000,
            percent_done=100,
        ),
        # Deleted: in no list.
        "Sample Vets": job(
            "Sample Vets", stage="on_site", agreed_handover=date(2026, 10, 1), deleted_at=None
        ),
    }
    await add(world, *jobs.values())
    await add(
        world,
        # An approved variation brings Northwind back inside its budget ...
        variation(jobs["Northwind"].id, 1, date(2026, 10, 1), "approved"),
        # ... and an approved credit takes the Bakery over its budget.
        variation(jobs["Sample Bakery"].id, -1, date(2026, 10, 1), "approved"),
        variation(jobs["Sample Freight"].id, 700_000, date(2026, 10, 20)),
    )
    return jobs


async def test_the_filters_list_what_they_say(world: World, boss: User) -> None:
    jobs = await seed_for_filters(world)
    jo = jobs["Northwind"].manager_id
    async with as_person(world, "jones") as browser:
        await browser.delete(f"{API}/jobs/{jobs['Sample Vets'].id}?version=1")
        # Open jobs first, the soonest handover first; jobs with no date last; Done at the end.
        assert await names(browser) == [
            "Sample Freight",
            "Sample Legal",
            "Sample Bakery",
            "Northwind",
            "Sample Dental",
            "Sample Logistics Pty Ltd",
        ]
        assert await names(browser, "?late=true") == ["Sample Freight", "Northwind"]
        assert await names(browser, "?late=false") == [
            "Sample Legal",
            "Sample Bakery",
            "Sample Dental",
            "Sample Logistics Pty Ltd",
        ]
        assert await names(browser, "?over_budget=true") == [
            "Sample Bakery",
            "Sample Logistics Pty Ltd",
        ]
        assert await names(browser, "?open=true&over_budget=true") == ["Sample Bakery"]
        assert await names(browser, "?open=false") == ["Sample Logistics Pty Ltd"]
        assert await names(browser, "?open=true&late=false") == [
            "Sample Legal",
            "Sample Bakery",
            "Sample Dental",
        ]
        assert await names(browser, "?stage=ordering&stage=handover") == [
            "Sample Freight",
            "Sample Bakery",
        ]
        assert await names(browser, f"?manager_id={jo}") == ["Sample Bakery", "Northwind"]
        assert await names(browser, "?unassigned=true") == ["Sample Legal", "Sample Dental"]
        assert await names(browser, "?variations_waiting=true") == ["Sample Freight"]
        assert await names(browser, "?handover_from=2026-11-04&handover_to=2026-11-10") == [
            "Sample Legal",
            "Sample Bakery",
        ]
        # A Done job's handover day is the day it was handed over.
        assert await names(browser, "?handover_from=2026-09-16&handover_to=2026-09-16") == [
            "Sample Logistics Pty Ltd"
        ]
        assert await names(browser, "?company_id=501") == ["Sample Bakery"]
        assert await names(browser, "?q=sample%20la") == ["Sample Freight"]  # the site
        assert await names(browser, "?q=fitout") == ["Northwind"]  # the deal's name
        assert await names(browser, "?q=LOGISTICS") == ["Sample Logistics Pty Ltd"]
        assert await names(browser, "?q=100%25") == []  # a % is a plain character
        assert await names(browser, "?sort=client&limit=2&offset=1") == [
            "Sample Bakery",
            "Sample Dental",
        ]
        assert (await names(browser, "?sort=stage"))[:3] == [
            "Sample Legal",
            "Sample Dental",
            "Sample Freight",
        ]
        for bad in ("?stage=painting", "?sort=price", "?limit=201", "?manager_id=jo", "?late=x"):
            assert (await browser.get(f"{API}/jobs{bad}")).status_code == 422, bad


async def test_a_filter_and_a_rows_own_flag_never_disagree(world: World, boss: User) -> None:
    await seed_for_filters(world)
    async with as_person(world, "alkhair") as browser:
        every = (await browser.get(f"{API}/jobs")).json()["items"]
        assert len(every) == 7
        for flag in ("late", "over_budget"):
            listed = set(await names(browser, f"?{flag}=true"))
            assert listed == {row["client_name"] for row in every if row[flag]}, flag
            unlisted = set(await names(browser, f"?{flag}=false"))
            assert unlisted == {row["client_name"] for row in every if not row[flag]}, flag
        assert all(row["on_time"] is not row["late"] for row in every)


# --- Who may ask ----------------------------------------------------------------------------------

WRITES = [
    ("post", "/jobs", {"client_name": "Northwind"}),
    ("post", "/jobs/from-deal/901", None),
    ("patch", "/jobs/{job}", {"version": 1, "note": "A note"}),
    ("post", "/jobs/{job}/stage", {"version": 1, "stage": "ordering"}),
    ("delete", "/jobs/{job}?version=1", None),
    ("post", "/jobs/{job}/restore", None),
    (
        "post",
        "/jobs/{job}/variations",
        {"version": 1, "description": "A wall", "amount_cents": 100},
    ),
    ("patch", "/jobs/{job}/variations/{variation}", {"version": 1, "amount_cents": 200}),
    ("post", "/jobs/{job}/variations/{variation}/decide", {"version": 1, "status": "approved"}),
]
READS = ["/stages", "/managers", "/clients?q=north", "/jobs", "/jobs/this-week", "/jobs/{job}"]
CSV = {"file": ("jobs.csv", b"Client\nSample Freight\n", "text/csv")}


async def test_a_viewer_with_the_tick_can_look_but_not_change(world: World, boss: User) -> None:
    await person(world, "veena", ["ops.jobs"], role="viewer")
    northwind = job("Northwind", stage="on_site")
    await add(world, northwind)
    waiting = variation(northwind.id, 100, date(2026, 10, 1))
    await add(world, waiting)
    async with as_person(world, "veena") as browser:
        for path in READS:
            answer = await browser.get(API + path.format(job=northwind.id))
            assert answer.status_code == 200, (path, answer.text)
        for method, path, body in WRITES:
            url = API + path.format(job=northwind.id, variation=waiting.id)
            answer = await browser.request(method, url, json=body)
            assert answer.status_code == 403, (method, path, answer.text)
            assert answer.headers["content-type"].startswith("application/problem+json")
            assert answer.json()["code"] == "viewer_read_only", (method, path)
            assert answer.json()["detail"] == (
                f"Viewers can look but not change things. Ask {BOSS} if you need more."
            )
        for path in ("/jobs/csv/preview", "/jobs/csv/load"):
            answer = await browser.post(API + path, files=CSV)
            assert answer.status_code == 403, (path, answer.text)
            assert answer.json()["code"] == "viewer_read_only"
    # Nothing changed.
    async with world.factory() as db:
        kept = (await db.scalars(select(Job))).one()
        assert (kept.stage, kept.version, kept.note, kept.deleted_at) == ("on_site", 1, "", None)
        assert (await db.scalars(select(Variation))).one().status == "waiting"
        assert list(await db.scalars(select(JobChange))) == []


async def test_without_the_tick_every_route_is_refused(world: World, boss: User) -> None:
    await person(world, "patty", ["companies.companies", "dashboards.ops"])
    northwind = job("Northwind", stage="on_site")
    await add(world, northwind)
    waiting = variation(northwind.id, 100, date(2026, 10, 1))
    await add(world, waiting)
    refusal = f"You don't have access to Ops. Ask {BOSS} to turn it on."
    async with as_person(world, "patty") as browser:
        for path in READS:
            answer = await browser.get(API + path.format(job=northwind.id))
            assert answer.status_code == 403, (path, answer.text)
            assert (answer.json()["code"], answer.json()["detail"]) == (
                "feature_not_allowed",
                refusal,
            )
        for method, path, body in WRITES:
            url = API + path.format(job=northwind.id, variation=waiting.id)
            answer = await browser.request(method, url, json=body)
            assert answer.status_code == 403, (method, path, answer.text)
            assert answer.json()["code"] == "feature_not_allowed", (method, path)
        for path in ("/jobs/csv/preview", "/jobs/csv/load"):
            answer = await browser.post(API + path, files=CSV)
            assert answer.status_code == 403, (path, answer.text)
    async with world.browser() as stranger:
        assert (await stranger.get(f"{API}/jobs")).status_code == 401
        assert (await stranger.post(f"{API}/jobs", json={"client_name": "X"})).status_code == 401
    assert len(await all_rows(world, Job)) == 1


# --- Adding and editing ---------------------------------------------------------------------------


async def test_a_job_is_added_by_hand_with_a_typed_or_a_picked_client(
    world: World, boss: User
) -> None:
    jo = await person(world, "jones", ["ops.jobs"])
    await add(world, company("301", "Northwind", city="Melbourne"))
    async with as_person(world, "jones") as browser:
        typed = await browser.post(
            f"{API}/jobs",
            json={
                "client_name": "  Sample Freight ",
                "site_address": "3 Sample Lane",
                "manager_id": str(jo.id),
                "start_on": "2026-11-10",
                "agreed_handover": "2027-02-26",
                "budget_cents": 48_000_000,
            },
        )
        assert typed.status_code == 201, typed.text
        body = typed.json()
        assert body["client_name"] == "Sample Freight"
        assert body["hubspot_company_id"] is None
        assert body["manager"] == {"id": str(jo.id), "name": "Jones Sample"}
        assert (body["stage"], body["source"], body["version"]) == ("design_approvals", "hand", 1)
        assert (body["on_time"], body["over_budget"], body["note"]) == (True, False, "")
        assert body["variations"] == []
        assert [line["line"] for line in body["history"]] == ["Added, at Design and approvals"]
        assert body["history"][0]["by"] == {"id": str(jo.id), "name": "Jones Sample"}

        picked = await browser.post(f"{API}/jobs", json={"hubspot_company_id": "301"})
        assert picked.status_code == 201, picked.text
        assert (picked.json()["client_name"], picked.json()["hubspot_company_id"]) == (
            "Northwind",
            "301",
        )

        # A job added as Done is what a move to Done makes it: all the work done, and handed
        # over on its handover date, never a day after today.
        done = await browser.post(
            f"{API}/jobs",
            json={"client_name": "Sample Legal", "stage": "done", "agreed_handover": "2026-12-01"},
        )
        assert (done.json()["handed_over_on"], done.json()["percent_done"]) == ("2026-11-04", 100)
        earlier = await browser.post(
            f"{API}/jobs",
            json={"client_name": "Sample Vets", "stage": "done", "agreed_handover": "2026-10-30"},
        )
        assert earlier.json()["handed_over_on"] == "2026-10-30"
        # With no date at all it is today (Melbourne), so "Handovers this month" counts it.
        bare = await browser.post(
            f"{API}/jobs", json={"client_name": "Sample Dental", "stage": "done"}
        )
        assert bare.status_code == 201, bare.text
        assert (bare.json()["handed_over_on"], bare.json()["percent_done"]) == ("2026-11-04", 100)
        assert bare.json()["handover_day"] == "2026-11-04"
        handed = await names(browser, "?handover_from=2026-11-01&handover_to=2026-11-30")
        assert sorted(handed) == ["Sample Dental", "Sample Legal"]

        cases: list[tuple[dict[str, Any], str]] = [
            ({}, "body"),
            ({"client_name": "   "}, "body.client_name"),
            ({"hubspot_company_id": "999"}, "body.hubspot_company_id"),
            ({"client_name": "X", "manager_id": str(uuid.uuid4())}, "body.manager_id"),
            (
                {"client_name": "X", "start_on": "2026-12-01", "agreed_handover": "2026-11-30"},
                "body.agreed_handover",
            ),
            ({"client_name": "X", "budget_cents": -1}, "body.budget_cents"),
            ({"client_name": "X", "percent_done": 101}, "body.percent_done"),
            ({"client_name": "X", "stage": "painting"}, "body.stage"),
            ({"client_name": "X", "colour": "red"}, "body.colour"),
        ]
        for sent, field in cases:
            answer = await browser.post(f"{API}/jobs", json=sent)
            assert answer.status_code == 422, (sent, answer.text)
            assert field in [error["field"] for error in answer.json()["errors"]], sent
    assert len(await all_rows(world, Job)) == 5


async def test_a_viewer_or_someone_without_the_tick_cant_be_the_project_manager(
    world: World, boss: User
) -> None:
    await person(world, "jones", ["ops.jobs"])
    viewer = await person(world, "veena", ["ops.jobs"], role="viewer")
    other = await person(world, "patty", ["companies.companies"])
    admin = await person(world, "adams", [], role="admin")
    async with as_person(world, "jones") as browser:
        people = (await browser.get(f"{API}/managers")).json()["people"]
        assert [found["name"] for found in people] == ["Adams Sample", BOSS, "Jones Sample"]
        assert set(people[0]) == {"id", "name"}  # never an email
        for refused in (viewer, other):
            answer = await browser.post(
                f"{API}/jobs", json={"client_name": "X", "manager_id": str(refused.id)}
            )
            assert answer.status_code == 422
            assert (
                answer.json()["detail"] == "Pick someone who has the Ops tick and isn't a Viewer."
            )
        fine = await browser.post(
            f"{API}/jobs", json={"client_name": "X", "manager_id": str(admin.id)}
        )
        assert fine.status_code == 201


async def test_clients_are_found_in_our_hubspot_copy(world: World, boss: User) -> None:
    await person(world, "jones", ["ops.jobs"])
    await add(
        world,
        company("301", "Northwind", city="Melbourne"),
        company("302", "Great Northwind Holdings"),
        company("303", "Sample Logistics Pty Ltd"),
    )
    async with as_person(world, "jones") as browser:
        found = (await browser.get(f"{API}/clients", params={"q": "north"})).json()["clients"]
        assert found == [
            {"hubspot_company_id": "301", "name": "Northwind", "city": "Melbourne"},
            {"hubspot_company_id": "302", "name": "Great Northwind Holdings", "city": None},
        ]
        assert (await browser.get(f"{API}/clients")).json() == {"clients": []}
        assert (await browser.get(f"{API}/clients", params={"q": "%"})).json() == {"clients": []}


async def test_an_edit_changes_only_what_is_sent_and_keeps_the_history(
    world: World, boss: User
) -> None:
    jo = await person(world, "jones", ["ops.jobs"])
    pat = await person(world, "patty", ["ops.jobs"])
    northwind = job(
        "Northwind",
        site_address="1 Sample Street",
        manager_id=jo.id,
        stage="ordering",
        start_on=date(2026, 10, 1),
        agreed_handover=date(2026, 12, 18),
        budget_cents=100_000_000,
        note="Second floor first",
    )
    await add(world, northwind)
    url = f"{API}/jobs/{northwind.id}"
    async with as_person(world, "patty") as browser:
        answer = await browser.patch(
            url,
            json={
                "version": 1,
                "expected_handover": "2026-12-23",
                "budget_cents": 110_000_000,
                "manager_id": str(pat.id),
                "spent_cents": 4_000_000,
                "percent_done": 35,
            },
        )
        assert answer.status_code == 200, answer.text
        body = answer.json()
        assert body["version"] == 2
        assert (body["expected_handover"], body["late"]) == ("2026-12-23", True)
        assert (body["budget_cents"], body["spent_cents"], body["percent_done"]) == (
            110_000_000,
            4_000_000,
            35,
        )
        assert body["manager"]["name"] == "Patty Sample"
        # What wasn't sent stays.
        assert (body["site_address"], body["note"], body["agreed_handover"], body["stage"]) == (
            "1 Sample Street",
            "Second floor first",
            "2026-12-18",
            "ordering",
        )
        assert sorted(line["line"] for line in body["history"]) == [
            "Budget: A$1,000,000 to A$1,100,000",
            "Expected handover: none to 23 Dec 2026",
            "Project manager: Jones Sample to Patty Sample",
        ]
        assert all(line["by"]["name"] == "Patty Sample" for line in body["history"])

        # An edit from the old copy is refused in plain words, and nothing changes.
        stale = await browser.patch(url, json={"version": 1, "note": "Mine wins"})
        assert stale.status_code == 409, stale.text
        assert stale.headers["content-type"].startswith("application/problem+json")
        assert stale.json()["code"] == "job_changed"
        assert stale.json()["title"] == "This job changed while you had it open"
        assert stale.json()["detail"] == (
            "Someone else saved a change to it. Open the job again to see it, then make your "
            "change."
        )
        assert (await browser.get(url)).json()["note"] == "Second floor first"

        # Sent as empty: the dates, the budget and the project manager can be taken off.
        cleared = await browser.patch(
            url,
            json={
                "version": 2,
                "expected_handover": None,
                "budget_cents": None,
                "manager_id": None,
            },
        )
        assert cleared.status_code == 200, cleared.text
        assert cleared.json()["version"] == 3
        assert (
            cleared.json()["expected_handover"],
            cleared.json()["budget_cents"],
            cleared.json()["manager"],
            cleared.json()["late"],
        ) == (None, None, None, False)

        # The same values again change nothing: no new version and no new history.
        same = await browser.patch(url, json={"version": 3, "note": "Second floor first"})
        assert (same.json()["version"], len(same.json()["history"])) == (3, 6)

        for sent, field in [
            ({"note": "No version"}, "body.version"),
            ({"version": 3, "client_name": None}, "body.client_name"),
            ({"version": 3, "start_on": "2027-01-01"}, "body.agreed_handover"),
            ({"version": 3, "stage": "done"}, "body.stage"),
            ({"version": 3, "note": "a\x00b"}, "body.note"),
        ]:
            refused = await browser.patch(url, json=sent)
            assert refused.status_code == 422, (sent, refused.text)
            assert field in [error["field"] for error in refused.json()["errors"]], sent
        missing = await browser.patch(f"{API}/jobs/{uuid.uuid4()}", json={"version": 1})
        assert (missing.status_code, missing.json()["code"]) == (404, "job_not_found")


# --- Stages ---------------------------------------------------------------------------------------


async def test_a_stage_change_is_kept_in_the_history_with_who_and_when(
    world: World, boss: User
) -> None:
    await person(world, "jones", ["ops.jobs"])
    pat = await person(world, "patty", ["ops.jobs"])
    northwind = job("Northwind", stage="ordering", agreed_handover=date(2026, 10, 30))
    await add(world, northwind)
    url = f"{API}/jobs/{northwind.id}"
    async with as_person(world, "patty") as browser:
        moved = await browser.post(f"{url}/stage", json={"version": 1, "stage": "on_site"})
        assert moved.status_code == 200, moved.text
        body = moved.json()
        assert (body["stage"], body["stage_label"], body["version"]) == ("on_site", "On site", 2)
        first = body["history"][0]
        assert first["field"] == "stage"
        assert (first["from_value"], first["to_value"]) == ("ordering", "on_site")
        assert first["line"] == "Stage: Ordering to On site"
        assert first["by"] == {"id": str(pat.id), "name": "Patty Sample"}
        assert first["at"] == "2026-11-04T09:00:00Z"

        # Two people move it at once: the second is told, and the first move stands.
        stale = await browser.post(f"{url}/stage", json={"version": 1, "stage": "handover"})
        assert (stale.status_code, stale.json()["code"]) == (409, "job_changed")
        assert (await browser.get(url)).json()["stage"] == "on_site"

        # The same stage again is no move.
        same = await browser.post(f"{url}/stage", json={"version": 2, "stage": "on_site"})
        assert (same.json()["version"], len(same.json()["history"])) == (2, 1)

        world.clock.advance(days=2)
        async with as_person(world, "jones") as other:
            done = await other.post(f"{url}/stage", json={"version": 2, "stage": "done"})
            body = done.json()
            assert done.status_code == 200, done.text
            # Done: the day is kept, the work is 100% done, and a Done job is never late.
            assert (body["handed_over_on"], body["handover_day"]) == ("2026-11-06", "2026-11-06")
            assert (body["percent_done"], body["late"], body["on_time"]) == (100, False, True)
            assert [line["line"] for line in body["history"]] == [
                "Stage: On site to Done",
                "Stage: Ordering to On site",
            ]
            assert body["history"][0]["by"]["name"] == "Jones Sample"
            assert body["history"][0]["at"] == "2026-11-06T09:00:00Z"

            # The day it was handed over can be set right, but never to a day after today.
            fixed = await other.post(
                f"{url}/stage", json={"version": 3, "stage": "done", "handed_over_on": "2026-11-05"}
            )
            assert (fixed.json()["handed_over_on"], fixed.json()["version"]) == ("2026-11-05", 4)
            for sent in (
                {"version": 4, "stage": "done", "handed_over_on": "2026-11-07"},
                {"version": 4, "stage": "handover", "handed_over_on": "2026-11-05"},
            ):
                refused = await other.post(f"{url}/stage", json=sent)
                assert refused.status_code == 422, refused.text
                assert refused.json()["errors"][0]["field"] == "body.handed_over_on"

            # Back out of Done: the day goes, and it is late again.
            back = await other.post(f"{url}/stage", json={"version": 4, "stage": "handover"})
            assert (back.json()["handed_over_on"], back.json()["late"]) == (None, True)
            assert back.json()["days_late"] == 7
    saved = await all_rows(world, JobChange)
    assert sorted((change.from_value, change.to_value) for change in saved) == [
        ("done", "handover"),
        ("on_site", "done"),
        ("ordering", "on_site"),
    ]


# --- Variations -----------------------------------------------------------------------------------


async def test_variations_are_added_edited_and_decided(world: World, boss: User) -> None:
    await person(world, "jones", ["ops.jobs"])
    northwind = job("Northwind", stage="on_site", budget_cents=100_000_000, spent_cents=101_000_000)
    other = job("Sample Freight", stage="on_site")
    await add(world, northwind, other)
    url = f"{API}/jobs/{northwind.id}"
    async with as_person(world, "jones") as browser:
        added = await browser.post(
            f"{url}/variations",
            json={
                "version": 1,
                "description": " A new wall ",
                "amount_cents": 2_000_000,
                "sent_on": "2026-10-21",
            },
        )
        assert added.status_code == 201, added.text
        body = added.json()
        assert (body["variations_waiting"], body["variations_waiting_cents"]) == (1, 2_000_000)
        assert (body["oldest_variation_sent_on"], body["over_budget"]) == ("2026-10-21", True)
        assert body["version"] == 2  # a variation is part of its job: the job's version goes up
        wall = body["variations"][0]
        assert (wall["description"], wall["status"], wall["status_label"]) == (
            "A new wall",
            "waiting",
            "Waiting",
        )
        assert (wall["days_waiting"], wall["decided_on"]) == (14, None)

        credit = await browser.post(
            f"{url}/variations",
            json={"version": 2, "description": "Fewer desks", "amount_cents": -500_000},
        )
        assert credit.json()["variations"][0]["sent_on"] == "2026-11-04"  # today, in Melbourne
        desks = credit.json()["variations"][0]["id"]

        edited = await browser.patch(
            f"{url}/variations/{wall['id']}", json={"version": 3, "amount_cents": 1_000_000}
        )
        assert (edited.json()["variations_waiting_cents"], edited.json()["version"]) == (500_000, 4)

        # Approved: it lifts the budget the job is held against, and the job is back in budget.
        approved = await browser.post(
            f"{url}/variations/{wall['id']}/decide",
            json={"version": 4, "status": "approved", "decided_on": "2026-11-02"},
        )
        body = approved.json()
        assert approved.status_code == 200, approved.text
        assert body["version"] == 5
        assert (body["approved_variations_cents"], body["budget_with_variations_cents"]) == (
            1_000_000,
            101_000_000,
        )
        assert (body["over_budget"], body["variations_waiting"]) == (False, 1)
        decided = next(item for item in body["variations"] if item["id"] == wall["id"])
        assert (decided["status_label"], decided["decided_on"], decided["days_waiting"]) == (
            "Approved",
            "2026-11-02",
            None,
        )

        declined = await browser.post(
            f"{url}/variations/{desks}/decide", json={"version": 5, "status": "declined"}
        )
        assert declined.json()["variations_waiting"] == 0
        assert declined.json()["approved_variations_cents"] == 1_000_000

        # A decision can be taken back.
        back = await browser.post(
            f"{url}/variations/{wall['id']}/decide", json={"version": 6, "status": "waiting"}
        )
        assert (back.json()["variations_waiting"], back.json()["over_budget"]) == (1, True)
        assert back.json()["version"] == 7

        refusals: list[tuple[str, str, dict[str, Any], str]] = [
            ("post", f"{url}/variations", {"description": "", "amount_cents": 1}, "description"),
            ("post", f"{url}/variations", {"description": "X"}, "amount_cents"),
            (
                "post",
                f"{url}/variations",
                {"description": "X", "amount_cents": 1, "sent_on": "2026-11-05"},
                "sent_on",
            ),
            ("patch", f"{url}/variations/{wall['id']}", {"description": None}, "description"),
            (
                "post",
                f"{url}/variations/{wall['id']}/decide",
                {"status": "approved", "decided_on": "2026-10-20"},
                "decided_on",
            ),
            (
                "post",
                f"{url}/variations/{wall['id']}/decide",
                {"status": "approved", "decided_on": "2026-11-05"},
                "decided_on",
            ),
            (
                "post",
                f"{url}/variations/{wall['id']}/decide",
                {"status": "waiting", "decided_on": "2026-11-01"},
                "decided_on",
            ),
            ("post", f"{url}/variations/{wall['id']}/decide", {"status": "maybe"}, "status"),
        ]
        for method, path, sent, field in refusals:
            answer = await browser.request(method, path, json={"version": 7, **sent})
            assert answer.status_code == 422, (sent, answer.text)
            assert f"body.{field}" in [error["field"] for error in answer.json()["errors"]], sent
        # Nothing refused changed the job.
        assert (await browser.get(url)).json()["version"] == 7

        # A variation opens only under its own job.
        wrong = await browser.patch(
            f"{API}/jobs/{other.id}/variations/{wall['id']}",
            json={"version": 1, "amount_cents": 1},
        )
        assert (wrong.status_code, wrong.json()["code"]) == (404, "variation_not_found")
        gone = await browser.post(
            f"{API}/jobs/{uuid.uuid4()}/variations",
            json={"version": 1, "description": "X", "amount_cents": 1},
        )
        assert (gone.status_code, gone.json()["code"]) == (404, "job_not_found")


async def test_a_variation_change_or_a_delete_from_an_old_copy_is_refused(
    world: World, boss: User
) -> None:
    """Jo has the job open (version 1). Pat saves a note first. Nothing Jo then sends from the
    old copy is saved: not a new variation, not a change or a decision on one, not a delete."""
    await person(world, "jones", ["ops.jobs"])
    await person(world, "patty", ["ops.jobs"])
    await person(world, "adams", [], role="admin")
    northwind = job("Northwind", stage="on_site", budget_cents=100_000_000)
    await add(world, northwind)
    waiting = variation(northwind.id, 2_000_000, date(2026, 10, 21))
    await add(world, waiting)
    url = f"{API}/jobs/{northwind.id}"
    one = f"{url}/variations/{waiting.id}"
    async with as_person(world, "patty") as other:
        saved = await other.patch(url, json={"version": 1, "note": "Second floor first"})
        assert saved.json()["version"] == 2
    async with as_person(world, "jones") as browser:
        stale = [
            await browser.post(
                f"{url}/variations", json={"version": 1, "description": "X", "amount_cents": 1}
            ),
            await browser.patch(one, json={"version": 1, "amount_cents": 1}),
            await browser.post(f"{one}/decide", json={"version": 1, "status": "approved"}),
            await browser.delete(f"{url}?version=1"),
        ]
        for answer in stale:
            assert answer.status_code == 409, answer.text
            assert answer.headers["content-type"].startswith("application/problem+json")
            assert (answer.json()["code"], answer.json()["title"], answer.json()["detail"]) == (
                "job_changed",
                "This job changed while you had it open",
                "Someone else saved a change to it. Open the job again to see it, then make "
                "your change.",
            )
        kept = (await browser.get(url)).json()
        assert (kept["version"], kept["deleted_at"], kept["note"]) == (
            2,
            None,
            "Second floor first",
        )
        assert [(item["amount_cents"], item["status"]) for item in kept["variations"]] == [
            (2_000_000, "waiting")
        ]

        # No version at all is refused too, with the field named.
        for method, path, sent, field in (
            ("post", f"{url}/variations", {"description": "X", "amount_cents": 1}, "body.version"),
            ("patch", one, {"amount_cents": 1}, "body.version"),
            ("post", f"{one}/decide", {"status": "approved"}, "body.version"),
            ("delete", url, None, "query.version"),
            ("delete", f"{url}?version=0", None, "query.version"),
        ):
            answer = await browser.request(method, path, json=sent)
            assert answer.status_code == 422, (method, path, answer.text)
            assert [error["field"] for error in answer.json()["errors"]] == [field], (method, path)

        # With the version as it stands, each change is saved and raises it by one.
        approved = await browser.post(f"{one}/decide", json={"version": 2, "status": "approved"})
        assert (approved.status_code, approved.json()["version"]) == (200, 3)
        # The same decision or the same values again change nothing: no new version.
        same = await browser.post(
            f"{one}/decide", json={"version": 3, "status": "approved", "decided_on": "2026-11-04"}
        )
        assert (same.status_code, same.json()["version"]) == (200, 3)
        same = await browser.patch(one, json={"version": 3, "amount_cents": 2_000_000})
        assert (same.status_code, same.json()["version"]) == (200, 3)
        # Pat still holds version 2, from before the decision: refused.
        async with as_person(world, "patty") as other:
            late = await other.patch(one, json={"version": 2, "amount_cents": 5})
            assert (late.status_code, late.json()["code"]) == (409, "job_changed")
            assert (await other.delete(f"{url}?version=2")).status_code == 409
        deleted = await browser.delete(f"{url}?version=3")
        assert (deleted.status_code, deleted.json()["version"]) == (200, 4)
        assert deleted.json()["deleted_at"] is not None

    # Bringing it back takes no version: nothing else can change a deleted job. A second
    # "bring back" gives the job as it is, and never undoes what was saved since.
    world.clock.advance(minutes=5)
    async with as_person(world, "adams") as admin:
        restored = await admin.post(f"{url}/restore")
        assert (restored.status_code, restored.json()["version"]) == (200, 5)
        edited = await admin.patch(url, json={"version": 5, "note": "Back on"})
        assert edited.json()["version"] == 6
        again = await admin.post(f"{url}/restore")
        assert (again.status_code, again.json()["version"]) == (200, 6)
        assert (again.json()["note"], again.json()["deleted_at"]) == ("Back on", None)
        assert [line["line"] for line in again.json()["history"]] == ["Brought back", "Deleted"]


# --- Deleting -------------------------------------------------------------------------------------


async def test_a_deleted_job_is_kept_and_only_an_admin_sees_it_or_brings_it_back(
    world: World, boss: User
) -> None:
    await person(world, "jones", ["ops.jobs"])
    await person(world, "adams", [], role="admin")
    northwind = job("Northwind", stage="on_site")
    await add(world, northwind)
    url = f"{API}/jobs/{northwind.id}"
    async with as_person(world, "jones") as browser:
        deleted = await browser.delete(f"{url}?version=1")
        assert deleted.status_code == 200, deleted.text
        assert deleted.json()["deleted_at"] == "2026-11-04T09:00:00Z"
        assert await names(browser) == []
        for answer in (
            await browser.get(url),
            await browser.patch(url, json={"version": 2, "note": "X"}),
            await browser.post(f"{url}/stage", json={"version": 2, "stage": "done"}),
            await browser.delete(f"{url}?version=2"),
            await browser.post(
                f"{url}/variations", json={"version": 2, "description": "X", "amount_cents": 1}
            ),
        ):
            assert (answer.status_code, answer.json()["code"]) == (404, "job_not_found")
        hidden = await browser.get(f"{API}/jobs?include_deleted=true")
        assert (hidden.status_code, hidden.json()["code"]) == (403, "admin_only")
        refused = await browser.post(f"{url}/restore")
        assert (refused.status_code, refused.json()["code"]) == (403, "admin_only")
        assert refused.json()["detail"] == "Only an Admin can bring a deleted job back."
    world.clock.advance(minutes=5)
    async with as_person(world, "adams") as admin:
        assert await names(admin) == []
        assert await names(admin, "?include_deleted=true") == ["Northwind"]
        assert (await admin.get(url)).json()["deleted_at"] is not None
        restored = await admin.post(f"{url}/restore")
        assert restored.status_code == 200, restored.text
        assert restored.json()["deleted_at"] is None
        assert [line["line"] for line in restored.json()["history"]] == ["Brought back", "Deleted"]
        assert await names(admin) == ["Northwind"]
        assert (await admin.post(f"{API}/jobs/{uuid.uuid4()}/restore")).status_code == 404


# --- This week ------------------------------------------------------------------------------------


async def test_this_week_lists_handovers_late_jobs_and_the_oldest_variations(
    world: World, boss: User
) -> None:
    jobs = await seed_for_filters(world)
    await add(
        world,
        variation(jobs["Northwind"].id, 300_000, date(2026, 10, 7)),
        # A deleted job's variation and a Done job's handover don't show.
        variation(jobs["Sample Vets"].id, 100, date(2026, 9, 1)),
    )
    async with as_person(world, "jones") as browser:
        await browser.delete(f"{API}/jobs/{jobs['Sample Vets'].id}?version=1")
        answer = await browser.get(f"{API}/jobs/this-week")
        assert answer.status_code == 200, answer.text
        body = answer.json()
        assert (body["from_day"], body["to_day"]) == ("2026-11-04", "2026-11-10")
        assert [(row["client_name"], row["line"]) for row in body["handovers"]] == [
            ("Sample Legal", "Handover Wed 4 Nov"),
            ("Sample Bakery", "Handover Mon 9 Nov"),
        ]
        assert body["handovers_total"] == 2
        assert [(row["client_name"], row["line"]) for row in body["late"]] == [
            ("Northwind", "5 days late"),
            ("Sample Freight", "1 day late"),
        ]
        assert body["late_total"] == 2
        assert [(row["client_name"], row["line"]) for row in body["variations"]] == [
            ("Northwind", "Waiting 28 days"),
            ("Sample Freight", "Waiting 15 days"),
        ]
        assert body["variations_total"] == 2
