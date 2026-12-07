"""PLAN-V35 T4-4: Ops in the other tabs, on the real app and the test database.

- Reporting's Ops report, counted from real jobs: each number's link lists the same jobs in Ops,
  someone without the report's tick gets a 404, the Overview shows its card only with it, and
  only someone who can open Jobs gets the links and the "Click ..." hints;
- Sales' "Hand over to Ops": only with the Ops tick, and it finds the deal's job or makes it;
- a deal's job and a company's jobs for the other tabs' pages: empty, never an error, without the
  Ops tick;
- Today, for a job's project manager: "Handover Mon: Sample Bakery", "Handover was Tue: Sample
  Freight" (a missed one, until the job is Done) and "Variation waiting 15 days: Sample Freight".

The clock starts on Wed 4 Nov 2026 (Melbourne). Every name is made up.
"""

import logging
from datetime import date
from decimal import Decimal
from typing import Any

import httpx
import pytest

from apps.ops.tables import Job
from apps.ops.today import missed_day
from core import today_items
from core.auth.features import effective_features, is_admin
from core.auth.models import User
from core.hubspot.models import HubSpotDealStage
from core.today_items import TodayAsk, TodayItemOut
from tests.core.auth_world import World, all_rows, make_platform_admin
from tests.ops.helpers import API, BOSS, add, as_person, company, deal, person
from tests.ops.test_jobs_api import job, names, seed_for_filters, variation

pytestmark = pytest.mark.integration

REPORTS = "/api/v1/dashboards"
CLIENT_JOBS = "/api/v1/client-jobs"
NOBODY = {"jobs": [], "total": 0, "can_see": False}


@pytest.fixture
async def boss(world: World) -> User:
    return await make_platform_admin(world, name=BOSS)


async def seeded(world: World) -> dict[str, Job]:
    """The jobs of the list's filter test (`seed_for_filters`), with Sample Vets deleted.

    Five open jobs on 4 Nov: Northwind (5 days late) and Sample Freight (1 day late, a variation
    of A$7,000 waiting 15 days, no budget) are late; Sample Bakery (due Mon 9 Nov, a cent over
    its budget after a credit), Sample Legal (due today) and Sample Dental (no dates) are on
    time. Sample Logistics was handed over on 16 Sep.
    """
    jobs = await seed_for_filters(world)  # it makes jones and patty, with the Ops tick
    async with as_person(world, "jones") as browser:
        assert (
            await browser.delete(f"{API}/jobs/{jobs['Sample Vets'].id}?version=1")
        ).status_code == 200
    return jobs


async def total_of(browser: httpx.AsyncClient, link: str) -> int:
    """How many jobs a report's link lists: the Jobs list route takes the same filters."""
    assert link.startswith("/ops/jobs?"), link
    answer = await browser.get(f"{API}/jobs?{link.split('?', 1)[1]}")
    assert answer.status_code == 200, (link, answer.text)
    return int(answer.json()["total"])


# --- Reporting's Ops report -----------------------------------------------------------------------


async def test_the_ops_report_counts_the_jobs_and_each_link_lists_the_same(
    world: World, boss: User
) -> None:
    jobs = await seeded(world)
    async with as_person(world, "alkhair") as browser:
        answer = await browser.get(f"{REPORTS}/ops")
        assert answer.status_code == 200, answer.text
        body = answer.json()
        assert (body["key"], body["title"], body["scopes"]) == ("ops", "Ops", ["team"])
        assert body["answer"]["line"] == (
            "Not yet. 3 of 5 open jobs are on time. 1 is over budget. 2 handovers are due this "
            "week. 1 variation has waited 14 days or more."
        )
        on_time, over, waiting, month = body["kpis"]
        # "3 of 5" is a number and its target, never words to split: the card's own text is
        # the number alone, as every report's.
        assert (on_time["value"], on_time["target"], on_time["value_text"]) == ("3", "5", "3")
        assert (on_time["target_line"], on_time["status"], on_time["headline"]) == (
            "All 5 open jobs on time",
            "behind",
            True,
        )
        assert (over["value"], over["value_text"], over["status"]) == ("1", "1", "needs_you")
        assert (waiting["value"], waiting["value_text"], waiting["status"]) == (
            "7000",
            "A$7,000",
            "needs_you",
        )
        assert waiting["note"] == "1 variation. The oldest has waited 15 days."
        assert (month["value"], month["target"], month["value_text"]) == ("0", "3", "0")
        assert (month["target_line"], month["period"], month["status"]) == (
            "3 this month: 0 done, 3 due",
            "November 2026",
            None,
        )
        assert month["note"] == "1 of those due is past its date."
        # Each number's link opens the Jobs list with the same filter: the same count.
        assert await total_of(browser, on_time["link"]) == 3
        assert await total_of(browser, over["link"]) == 1
        assert await total_of(browser, waiting["link"]) == 1
        assert await total_of(browser, month["link"]) == 3
        stages, progress = body["charts"]
        assert (stages["kind"], progress["kind"]) == ("bars", "progress")
        assert [(bar["label"], bar["value"]) for bar in stages["bars"]] == [
            ("Design and approvals", "2"),
            ("Ordering", "1"),
            ("On site", "1"),
            ("Handover", "1"),
        ]
        for bar in stages["bars"]:
            assert await total_of(browser, bar["link"]) == int(bar["value"]), bar["label"]
        # Three open jobs have a budget. Sample Bakery has spent it all, with all the work
        # still to do on record; Northwind likewise; Sample Legal has spent nothing.
        assert [bar["label"] for bar in progress["bars"]] == [
            "Northwind",
            "Sample Bakery",
            "Sample Legal",
        ]
        northwind = progress["bars"][0]
        assert northwind["link"] == f"/ops/jobs?job={jobs['Northwind'].id}"
        assert (await browser.get(f"{API}/jobs/{jobs['Northwind'].id}")).status_code == 200
        assert [(row["kind"], row["company"]["name"]) for row in body["do_next"]] == [
            ("handover_due", "Sample Legal"),
            ("late_job", "Northwind"),
            ("variation_waiting", "Sample Freight"),
            ("handover_due", "Sample Bakery"),
            ("late_job", "Sample Freight"),
        ]
        assert (
            body["do_next"][0]["line"]
            == "Handover due Wed 4 Nov. 0% done, at Design and approvals."
        )
        assert body["do_next"][0]["company"]["link"] == f"/ops/jobs?job={jobs['Sample Legal'].id}"
        assert body["do_next"][1]["owner"] == "Jones Sample"
        assert all(row["actions"] == [] for row in body["do_next"])
        assert body["notices"] == [
            "2 open jobs have no budget yet, so they can't be over budget and aren't on the "
            "budget chart. Add the budget in Ops."
        ]
        assert "Dashboard" not in answer.text

        # Kept for 5 minutes, then counted again: a deleted job leaves the numbers.
        await browser.delete(f"{API}/jobs/{jobs['Sample Freight'].id}?version=1")
        assert (await browser.get(f"{REPORTS}/ops")).json()["kpis"][0]["target"] == "5"
        world.clock.advance(minutes=6)
        again = (await browser.get(f"{REPORTS}/ops")).json()
        assert (again["kpis"][0]["value"], again["kpis"][0]["target"]) == ("3", "4")
        assert (again["kpis"][2]["value"], again["kpis"][2]["value_text"]) == ("0", "A$0")
        assert again["kpis"][2]["note"] == "No variation is waiting."
        # It is whole team only.
        me = await browser.get(f"{REPORTS}/ops", params={"scope": "me"})
        assert me.status_code == 409


async def test_a_budget_of_nothing_is_no_budget_everywhere(world: World, boss: User) -> None:
    """A$0 is "no budget", as an empty one: never over, in the row, the filter, the company
    page's line and the report, whatever is spent and whatever variation is approved."""
    await person(world, "jones", ["ops.jobs"])
    zero = job(
        "Sample Freight",
        hubspot_company_id="302",
        stage="on_site",
        agreed_handover=date(2026, 12, 10),
        budget_cents=0,
        spent_cents=9_000_00,
    )
    over = job("Northwind", stage="on_site", budget_cents=100, spent_cents=101)
    await add(world, zero, over, variation(zero.id, 5_000_00, date(2026, 10, 1), "approved"))
    async with as_person(world, "alkhair") as browser:
        row = (await browser.get(f"{API}/jobs/{zero.id}")).json()
        assert (row["budget_cents"], row["budget_with_variations_cents"]) == (0, None)
        assert (row["approved_variations_cents"], row["over_budget"]) == (5_000_00, False)
        assert await names(browser, "?over_budget=true") == ["Northwind"]
        assert await names(browser, "?over_budget=false") == ["Sample Freight"]
        lines = (await browser.get(f"{CLIENT_JOBS}/by-company/302")).json()["jobs"]
        assert [(line["over_budget"], line["line"]) for line in lines] == [
            (False, "On site. Handover due Thu 10 Dec. On time.")
        ]
        body = (await browser.get(f"{REPORTS}/ops")).json()
        over_card = body["kpis"][1]
        assert (over_card["key"], over_card["value"]) == ("jobs_over_budget", "1")
        assert await total_of(browser, over_card["link"]) == 1
        assert [bar["label"] for bar in body["charts"][1]["bars"]] == ["Northwind"]
        assert body["notices"] == [
            "1 open job has no budget yet, so it can't be over budget and isn't on the budget "
            "chart. Add the budget in Ops."
        ]


async def test_the_ops_report_needs_its_own_tick(world: World, boss: User) -> None:
    await seeded(world)
    await person(world, "olive", ["dashboards.ops"])
    await person(world, "vance", ["dashboards.ops"], role="viewer")
    await person(world, "sally", ["dashboards.overview", "dashboards.sales", "ops.jobs"])
    for login in ("olive", "vance"):  # the report's tick alone opens it, for a Viewer too
        async with as_person(world, login) as browser:
            listed = (await browser.get(REPORTS)).json()
            assert [module["key"] for module in listed["modules"]] == ["ops"], login
            (module,) = listed["modules"]
            assert (module["title"], module["status"], module["amber"]) == ("Ops", "behind", 3)
            # Its headline, for Home's Reporting card.
            assert (module["headline_name"], module["headline_value"]) == ("Jobs on time", "3")
            assert (await browser.get(f"{REPORTS}/ops")).status_code == 200, login
    # The Ops tab's own tick isn't the report's: without `dashboards.ops` the report isn't there.
    async with as_person(world, "sally") as browser:
        listed = (await browser.get(REPORTS)).json()
        assert [module["key"] for module in listed["modules"]] == ["overview", "sales"]
        gone = await browser.get(f"{REPORTS}/ops")
        assert (gone.status_code, gone.json()["code"]) == (404, "dashboard_not_found")
        assert gone.json()["title"] == "We can't find that report"
        starred = await browser.put(f"{REPORTS}/star", json={"module": "ops"})
        assert starred.status_code == 404
        overview = (await browser.get(f"{REPORTS}/overview")).json()
        assert "ops" not in [card["module"] for card in overview["kpis"]]
        assert "Ops" not in overview["answer"]["line"]


async def test_the_overview_shows_the_ops_card_only_with_the_tick(world: World, boss: User) -> None:
    await seeded(world)
    await person(world, "olive", ["dashboards.overview", "dashboards.ops"])
    await person(world, "nolan", ["dashboards.overview"])
    async with as_person(world, "olive") as browser:
        overview = (await browser.get(f"{REPORTS}/overview")).json()
        (card,) = overview["kpis"]
        assert (card["module"], card["key"]) == ("ops", "jobs_on_time")
        assert (card["value"], card["target"], card["value_text"]) == ("3", "5", "3")
        assert card["why"].startswith("Not yet. 3 of 5 open jobs are on time.")
        assert card["link"] is None  # olive can't open Jobs (see the test of the links below)
        assert overview["answer"]["line"].startswith("Not yet. Look first at Ops: 3 of 5 open")
        (row,) = overview["do_next"]
        assert (row["module"], row["kind"], row["company"]["name"]) == (
            "ops",
            "handover_due",
            "Sample Legal",
        )
        # Just me has no Ops card: the report is whole team only.
        # (This account has no HubSpot user, so Just me is refused before that.)
        assert (await browser.get(f"{REPORTS}/overview", params={"scope": "me"})).status_code == 409
    async with as_person(world, "nolan") as browser:
        overview = (await browser.get(f"{REPORTS}/overview")).json()
        assert (overview["kpis"], overview["do_next"]) == ([], [])


STAGES_READ = "Each bar is the open jobs at that stage."
PROGRESS_READ = (
    "Each job has two bars: the share of its budget spent, and the share of the work done. "
    "Where the money runs ahead of the work, look at the job."
)


async def test_only_someone_who_can_open_jobs_gets_the_links_and_the_click_hints(
    world: World, boss: User
) -> None:
    """The report is counted once for everyone, then fitted to the reader: the same numbers,
    and a way into Ops only with the Ops tick (`ops.jobs`), for a Viewer too."""
    jobs = await seeded(world)
    await person(world, "olive", ["dashboards.overview", "dashboards.ops"])
    await person(world, "opal", ["dashboards.overview", "dashboards.ops", "ops.jobs"])
    await person(world, "vance", ["dashboards.ops", "ops.jobs"], role="viewer")
    # Olive has the report and no Ops: asked first, so the others read the copy kept for all.
    async with as_person(world, "olive") as browser:
        answer = await browser.get(f"{REPORTS}/ops")
        assert answer.status_code == 200, answer.text
        plain = answer.json()
        assert "/ops/jobs" not in answer.text
        assert "Click" not in answer.text
        assert [card["link"] for card in plain["kpis"]] == [None] * 4
        stages, progress = plain["charts"]
        assert (stages["how_to_read"], progress["how_to_read"]) == (STAGES_READ, PROGRESS_READ)
        assert [bar["link"] for bar in (*stages["bars"], *progress["bars"])] == [None] * 7
        assert len(plain["do_next"]) == 5
        # A row's name opens nothing: neither the job nor its client's page.
        assert all(
            (row["company"]["link"], row["company"]["hubspot_id"]) == (None, "")
            for row in plain["do_next"]
        )
        overview = await browser.get(f"{REPORTS}/overview")
        assert "/ops/jobs" not in overview.text
        (card,) = overview.json()["kpis"]
        (row,) = overview.json()["do_next"]
        assert (card["module"], card["link"]) == ("ops", None)
        assert (row["module"], row["company"]["name"]) == ("ops", "Sample Legal")
        assert (row["company"]["link"], row["company"]["hubspot_id"]) == (None, "")
    for login in ("opal", "vance"):
        async with as_person(world, login) as browser:
            linked = (await browser.get(f"{REPORTS}/ops")).json()
            assert [card["link"] for card in linked["kpis"]] == [
                "/ops/jobs?open=true&late=false",
                "/ops/jobs?open=true&over_budget=true",
                "/ops/jobs?variations_waiting=true",
                "/ops/jobs?handover_from=2026-11-01&handover_to=2026-11-30",
            ], login
            stages, progress = linked["charts"]
            assert stages["how_to_read"] == f"{STAGES_READ} Click a bar to see them in Ops."
            assert progress["how_to_read"] == f"{PROGRESS_READ} Click a job to open it."
            assert [bar["link"] for bar in stages["bars"]] == [
                "/ops/jobs?stage=design_approvals",
                "/ops/jobs?stage=ordering",
                "/ops/jobs?stage=on_site",
                "/ops/jobs?stage=handover",
            ]
            assert progress["bars"][0]["link"] == f"/ops/jobs?job={jobs['Northwind'].id}"
            first = linked["do_next"][0]["company"]
            assert first["link"] == f"/ops/jobs?job={jobs['Sample Legal'].id}"
            # But for the links, the hints and a row's company id, it is the same report.
            for card, bare in zip(linked["kpis"], plain["kpis"], strict=True):
                assert {**card, "link": None} == bare
            assert [row["line"] for row in linked["do_next"]] == [
                row["line"] for row in plain["do_next"]
            ]
            assert (linked["answer"], linked["notices"]) == (plain["answer"], plain["notices"])
    async with as_person(world, "opal") as browser:
        overview = (await browser.get(f"{REPORTS}/overview")).json()
        assert overview["kpis"][0]["link"] == "/ops/jobs?open=true&late=false"
        assert overview["do_next"][0]["company"]["link"] == (
            f"/ops/jobs?job={jobs['Sample Legal'].id}"
        )


# --- Sales' Hand over to Ops ----------------------------------------------------------------------


async def a_deal_won_this_week(world: World) -> None:
    await add(
        world,
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="closedwon",
            pipeline="Sales Pipeline",
            label="Ordered - Contract Signed",
            display_order=12,
            closed=True,
        ),
        company("301", "Northwind"),
    )
    await add(
        world,
        deal(
            "901",
            "301",
            "Northwind - Fitout",
            pipeline_id="default",
            stage_id="closedwon",
            amount_aud=Decimal("400000"),
            close_date=date(2026, 11, 2),
        ),
    )


def hand_overs(body: dict[str, Any]) -> list[str]:
    return [
        row["deal_id"]
        for row in body["do_next"]
        for item in row["actions"]
        if item["action"] == "hand_over"
    ]


async def test_hand_over_to_ops_shows_with_the_ops_tick_and_opens_the_deals_job(
    world: World, boss: User
) -> None:
    await a_deal_won_this_week(world)
    await person(world, "sally", ["dashboards.sales", "ops.jobs"])
    await person(world, "sammy", ["dashboards.sales", "companies.call_logs", "companies.deals"])
    await person(world, "vance", ["dashboards.sales", "ops.jobs"], role="viewer")
    for login in ("sammy", "vance"):  # no Ops tick, and a Viewer: the row, with no button
        async with as_person(world, login) as browser:
            body = (await browser.get(f"{REPORTS}/sales")).json()
            assert [row["key"] for row in body["do_next"]] == ["won_deal:901"], login
            assert hand_overs(body) == [], login
            refused = await browser.post(f"{API}/jobs/from-deal/901")
            assert refused.status_code == 403, login
    async with as_person(world, "sally") as browser:
        body = (await browser.get(f"{REPORTS}/sales")).json()
        assert hand_overs(body) == ["901"]
        (row,) = body["do_next"]
        assert row["actions"] == [
            {"action": "hand_over", "label": "Hand over to Ops", "reminder": None}
        ]
        # The button's flow: ask Ops for the deal's job, then open it.
        made = await browser.post(f"{API}/jobs/from-deal/{row['deal_id']}")
        assert made.status_code == 200, made.text
        assert made.json()["made"] is True
        job_id = made.json()["job"]["id"]
        again = await browser.post(f"{API}/jobs/from-deal/{row['deal_id']}")
        assert (again.json()["made"], again.json()["job"]["id"]) == (False, job_id)
        # The deal's page then shows its job.
        line = (await browser.get(f"{CLIENT_JOBS}/by-deal/901")).json()
        assert (line["total"], line["can_see"]) == (1, True)
        assert line["jobs"][0]["id"] == job_id
        assert line["jobs"][0]["line"] == "Design and approvals. No handover date yet."
        assert line["jobs"][0]["link"] == f"/ops/jobs?job={job_id}"
    assert len(await all_rows(world, Job)) == 1


# --- A deal's job and a company's jobs, on the other tabs' pages ---------------------------------


async def test_a_company_page_and_a_deal_page_read_their_jobs(world: World, boss: User) -> None:
    await person(world, "jones", ["ops.jobs"])
    await person(world, "veena", ["ops.jobs"], role="viewer")
    await person(world, "sammy", ["companies.companies", "companies.deals", "dashboards.ops"])
    late = job(
        "Northwind",
        site_address="1 Sample Street",
        hubspot_company_id="301",
        hubspot_deal_id="901",
        stage="on_site",
        agreed_handover=date(2026, 11, 2),
        budget_cents=100,
        spent_cents=101,
    )
    due = job(
        "Northwind",
        site_address="9 Sample Parade",
        hubspot_company_id="301",
        stage="ordering",
        agreed_handover=date(2026, 12, 10),
        expected_handover=date(2026, 12, 10),
    )
    done = job(
        "Northwind",
        hubspot_company_id="301",
        hubspot_deal_id="902",
        stage="done",
        handed_over_on=date(2026, 9, 16),
        percent_done=100,
    )
    gone = job("Northwind", hubspot_company_id="301", hubspot_deal_id="903", stage="on_site")
    other = job("Sample Freight", hubspot_company_id="302", stage="on_site")
    typed = job("Northwind", stage="on_site")  # the client typed by hand: no company to go by
    await add(world, late, due, done, gone, other, typed)
    async with as_person(world, "jones") as browser:
        assert (await browser.delete(f"{API}/jobs/{gone.id}?version=1")).status_code == 200
        answer = await browser.get(f"{CLIENT_JOBS}/by-company/301")
        assert answer.status_code == 200, answer.text
        body = answer.json()
        assert (body["total"], body["can_see"]) == (3, True)
        # Open jobs first, the soonest handover first, then the Done one.
        assert [(found["id"], found["status_label"], found["line"]) for found in body["jobs"]] == [
            (str(late.id), "Late", "On site. Handover due Mon 2 Nov. 2 days late. Over budget."),
            (str(due.id), "On time", "Ordering. Handover due Thu 10 Dec. On time."),
            (str(done.id), "Done", "Done. Handed over 16 Sep 2026."),
        ]
        first = body["jobs"][0]
        assert (first["stage"], first["stage_label"], first["handover_day"]) == (
            "on_site",
            "On site",
            "2026-11-02",
        )
        assert (first["late"], first["days_late"], first["over_budget"], first["done"]) == (
            True,
            2,
            True,
            False,
        )
        assert (first["client_name"], first["site_address"]) == ("Northwind", "1 Sample Street")
        assert first["link"] == f"/ops/jobs?job={late.id}"
        one = (await browser.get(f"{CLIENT_JOBS}/by-deal/901")).json()
        assert [found["id"] for found in one["jobs"]] == [str(late.id)]
        # A deal with no job, a deal whose job was deleted, and a company with none.
        for path in ("by-deal/999", "by-deal/903", "by-company/999"):
            assert (await browser.get(f"{CLIENT_JOBS}/{path}")).json() == {
                "jobs": [],
                "total": 0,
                "can_see": True,
            }
        assert (await browser.get(f"{CLIENT_JOBS}/by-deal/a%20b")).status_code == 422
    async with as_person(world, "veena") as viewer:  # a Viewer with the tick can look
        assert (await viewer.get(f"{CLIENT_JOBS}/by-company/301")).json()["total"] == 3
    # Without the Ops tick: an empty answer, never an error, so the page shows no jobs.
    async with as_person(world, "sammy") as browser:
        for path in ("by-company/301", "by-deal/901"):
            answer = await browser.get(f"{CLIENT_JOBS}/{path}")
            assert (answer.status_code, answer.json()) == (200, NOBODY), path
    async with world.browser() as stranger:
        assert (await stranger.get(f"{CLIENT_JOBS}/by-company/301")).status_code == 401
    # With Ops switched off, nobody sees jobs.
    world.app.state.apps = [spec for spec in world.app.state.apps if spec.name != "ops"]
    async with as_person(world, "alkhair") as browser:
        assert (await browser.get(f"{CLIENT_JOBS}/by-company/301")).json() == NOBODY


# --- Today ----------------------------------------------------------------------------------------


async def todays(world: World, user: User | None) -> list[TodayItemOut]:
    """Today's items from every loaded project, as Today's route gathers them."""

    def may(tick: str) -> bool:
        if user is None or is_admin(user.role):
            return True
        return tick in effective_features(user.role, user.features)

    async with world.factory() as db:
        ask = TodayAsk(user=user, now=world.clock.now, may=may)
        found = await today_items.gather(db, world.app.state.apps, ask)
    return [item for item in found if item.app == "ops"]


async def user_of(world: World, login: str) -> User:
    people: list[User] = await all_rows(world, User)
    return next(user for user in people if user.username == login)


async def test_today_shows_a_project_manager_their_handovers_and_old_variations(
    world: World, boss: User, caplog: pytest.LogCaptureFixture
) -> None:
    jobs = await seeded(world)
    jones, patty = await user_of(world, "jones"), await user_of(world, "patty")
    # Jones runs Sample Bakery (due Mon 9 Nov) and Northwind (due 23 Dec: not this week).
    with caplog.at_level(logging.WARNING, logger="core.today_items"):
        mine = await todays(world, jones)
    # No item broke Today's rules, and no read failed.
    assert [found for found in caplog.records if found.name == "core.today_items"] == []
    assert [(item.title, item.place, item.line) for item in mine] == [
        ("Handover Mon: Sample Bakery", "next_up", "Mon 9 Nov. 0% done, at Handover.")
    ]
    (handover,) = mine
    assert handover.id == f"ops:handover:{jobs['Sample Bakery'].id}"
    assert (handover.kind, handover.app) == ("job_handover", "ops")
    assert handover.link == f"/ops/jobs?job={jobs['Sample Bakery'].id}"
    assert handover.due_at is not None
    assert handover.due_at.isoformat() == "2026-11-09T06:00:00+00:00"  # 5 pm in Melbourne

    # Patty runs Sample Freight. Its handover was yesterday and it isn't Done, so it stays as a
    # missed one. Its variation of A$7,000 has waited 15 days, past the 14 set in Admin.
    theirs = await todays(world, patty)
    assert [(item.title, item.place, item.line) for item in theirs] == [
        ("Handover was Tue: Sample Freight", "next_up", "Was due Tue 3 Nov. 0% done, at Ordering."),
        ("Variation waiting 15 days: Sample Freight", "waiting", "A$7,000, sent 20 Oct 2026."),
    ]
    assert theirs[0].due_at is not None
    assert theirs[0].due_at.isoformat() == "2026-11-03T06:00:00+00:00"  # still that day's 5 pm
    assert theirs[1].link == f"/ops/jobs?job={jobs['Sample Freight'].id}"
    assert (theirs[1].kind, theirs[1].due_at) == ("variation_waiting", None)

    # Nobody else's: the Platform admin runs no job, and sign-in off has no "me".
    assert await todays(world, boss) == []
    assert await todays(world, None) == []


async def test_todays_items_follow_the_tick_the_role_and_the_setting(
    world: World, boss: User
) -> None:
    jones = await person(world, "jones", ["ops.jobs"])
    await add(
        world,
        *(
            job(
                f"Sample Company {n}",
                manager_id=jones.id,
                stage="on_site",
                agreed_handover=date(2026, 11, 4 + n),
            )
            for n in range(8)
        ),
    )
    late = job("Northwind", manager_id=jones.id, stage="on_site", agreed_handover=date(2026, 9, 1))
    missed = job(
        "Sample Bakery",
        manager_id=jones.id,
        stage="handover",
        agreed_handover=date(2026, 10, 30),
        expected_handover=date(2026, 11, 3),
        percent_done=90,
    )
    done = job(
        "Sample Vets",
        manager_id=jones.id,
        stage="done",
        agreed_handover=date(2026, 11, 5),
        handed_over_on=date(2026, 11, 3),
    )
    await add(world, late, missed, done)
    await add(
        world,
        variation(late.id, 100_000, date(2026, 10, 21)),  # 14 days: old enough
        variation(late.id, 200_000, date(2026, 10, 22)),  # 13 days: not yet
        variation(late.id, 300_000, date(2026, 9, 1), "approved"),
        variation(done.id, 400_000, date(2026, 10, 1)),  # a Done job's still waits: 34 days
    )
    mine = await todays(world, jones)
    # 7 handovers fall in the 7 days from today (4 to 10 Nov); the 8th is on the 11th. Two open
    # jobs are past their handover day, and a Done job has none. At most 5 items in all: the
    # first 3 handovers (the missed ones before the ones to come), then the old variations, the
    # oldest first. Today lists the soonest due first.
    assert [(item.place, item.title) for item in mine] == [
        ("next_up", "Handover was 1 Sep: Northwind"),
        ("next_up", "Handover was Tue: Sample Bakery"),
        ("next_up", "Handover Wed: Sample Company 0"),
        ("waiting", "Variation waiting 34 days: Sample Vets"),
        ("waiting", "Variation waiting 14 days: Northwind"),
    ]
    # Today sorts by the due time, and a missed handover's is still 5 pm on its own day.
    by_title = {item.title: item for item in mine}
    was = by_title["Handover was Tue: Sample Bakery"]
    assert (was.line, was.kind) == ("Was due Tue 3 Nov. 90% done, at Handover.", "job_handover")
    assert was.id == f"ops:handover:{missed.id}"
    assert was.due_at is not None
    assert was.due_at.isoformat() == "2026-11-03T06:00:00+00:00"
    old_one = by_title["Handover was 1 Sep: Northwind"]
    assert old_one.line == "Was due Tue 1 Sep. 0% done, at On site."
    # A week on (Wed 11 Nov) nine jobs are past their day. The 3 most recently missed are kept,
    # and the two old ones give way to them.
    world.clock.advance(days=7)
    later = await todays(world, jones)
    assert [item.title for item in later if item.place == "next_up"] == [
        "Handover was Sun: Sample Company 4",
        "Handover was Mon: Sample Company 5",
        "Handover was Tue: Sample Company 6",
    ]
    world.clock.advance(days=-7)
    assert missed_day(date(2026, 11, 5), date(2026, 11, 11)) == "Thu"
    assert missed_day(date(2026, 11, 4), date(2026, 11, 11)) == "4 Nov"  # a week ago: the date
    async with world.factory() as db:
        gone, moved = await db.get(Job, missed.id), await db.get(Job, late.id)
        assert gone is not None and moved is not None
        gone.stage, gone.handed_over_on = "done", date(2026, 11, 4)
        moved.expected_handover = date(2026, 12, 1)  # a later day: not missed, and not this week
        await db.commit()
    assert [item.title for item in await todays(world, jones) if item.place == "next_up"] == [
        "Handover Wed: Sample Company 0",
        "Handover Thu: Sample Company 1",
        "Handover Fri: Sample Company 2",
    ]
    # Without the tick, or as a Viewer, the same person gets none.
    async with world.factory() as db:
        user = await db.get(User, jones.id)
        assert user is not None
        user.features = ["companies.companies"]
        await db.commit()
    assert await todays(world, await user_of(world, "jones")) == []
    async with world.factory() as db:
        user = await db.get(User, jones.id)
        assert user is not None
        user.features = ["ops.jobs"]
        user.role = "viewer"
        await db.commit()
    assert await todays(world, await user_of(world, "jones")) == []
