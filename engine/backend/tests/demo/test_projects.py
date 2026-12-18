"""Hiding a project on the demo site, on a database (PLAN-V39 T3-1 and T3-2, choices 10, 11, 16).

On the test database, which stands in for `contour_demo`, with the demo's samples and behind the
block on outside hosts. What these show:

- each switch hides its project in every place the server fills: its routes answer exactly as a
  project this backend doesn't run, and sign-in, the health answer, Today's items, Data, Admin's
  AI tasks, Reporting and Admin's HubSpot tab leave it out; on again, everything is back as it
  was, at once, with its samples untouched;
- Companies and the Assistant share a backend project, and each hides on its own;
- it is hidden for every role, the Platform admin too, and without a session the answer is 401
  as for any path;
- its jobs keep running, and an app that starts reads the saved switches before it serves;
- the health answer and sign-in say this is the demo, and Settings → Demo gets its switches
  and the reset's time from the server.

The rules with no database are in `tests/core/test_demo_projects.py`. What the demo says where
live would send someone to a key is in `test_words.py`.

Integration: the test database and the memory model.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy import func, select, text

from apps.dashboards import actions
from core import demo as core_demo
from core.config import DEMO_SWITCHES
from core.db.engine import get_engine
from core.runs.models import Run
from core.schedules.models import Schedule
from core.schedules.runtime import all_jobs, shown_jobs
from demo import block, reset
from demo.app import build_app
from tests.core.auth_world import FAST, GOOD
from tests.core.runs_fakes import wait_until_idle
from tests.demo.conftest import (
    ADMIN_EMAIL,
    API,
    Factory,
    Site,
    add_admin,
    open_browser,
    open_site,
    sign_in,
)
from tests.demo.network import Recorder
from tests.e2e import companies as made_up

pytestmark = pytest.mark.integration

NOT_LOADED = f"{API}/a-project-this-backend-doesnt-run/jobs"
SAME = ("type", "title", "status", "detail", "code")


@dataclass(frozen=True)
class Case:
    """One project of the menu, and what goes with it while it is hidden."""

    id: str
    gone: tuple[str, ...]  # its own pages' reads: each answers 404
    app: str | None = None  # the backend project that leaves the lists. None: another shares it
    group: str | None = None  # its group on Admin's Data tab
    reports: tuple[str, ...] = ()  # its pages in Reporting


CASES = (
    Case(
        "dashboards",
        ("/dashboards", "/dashboards/bd", "/dashboards/ask"),
        app="dashboards",
        group="Reporting",
    ),
    Case(
        "companies",
        ("/companies", "/companies/facets", "/companies/deals", "/companies/research/reports"),
    ),
    Case(
        "assistant",
        (
            "/companies/assistant/today",
            "/companies/assistant/tasks",
            "/companies/meetings",
            # Home's count of meetings and Log call's options (T4-3): with the Assistant shown
            # the first says Meetings' own switch is off (409), and hidden both are gone.
            "/companies/meetings/summary",
            "/companies/call-notes",
            "/companies/call-notes/options",
            "/companies/weekly-reports",
        ),
    ),
    Case(
        "strategy_meeting",
        ("/strategy-meeting/projects", "/strategy-meeting/now"),
        app="strategy_meeting",
        group="Strategy meeting",
        reports=("strategy",),
    ),
    Case(
        "calendar",
        ("/calendar/week", "/calendar/connection"),
        app="calendar",
        group="Calendar",
    ),
    Case(
        "lead_finder",
        ("/lead-finder/leads", "/lead-finder/rules", "/schedules/lead-finder"),
        app="lead_finder",
        group="Lead Finder",
    ),
    Case("ops", ("/ops/jobs", "/ops/stages"), app="ops", group="Ops", reports=("ops",)),
    Case(
        "finance",
        ("/finance/claims", "/finance/card/months"),
        app="finance",
        group="Finance",
        reports=("claims", "card_coding"),
    ),
)
# Open while either of the two that share Companies' backend project shows.
SHARED = ("/companies/search?q=Sample", "/companies/team")


def what_it_says(answer: httpx.Response) -> dict[str, Any]:
    body = answer.json()
    return {key: body.get(key) for key in SAME}


async def switch(site: Site, **shown: bool) -> None:
    values = {core_demo.switch_of(project): on for project, on in shown.items()}
    await site.ok("PATCH", "/settings", json={"values": values})


async def status(site: Site, path: str) -> int:
    return (await site.browser.get(f"{API}{path}")).status_code


def pages_of(project: str) -> tuple[str, ...]:
    return next(one.pages for one in core_demo.PROJECTS if one.id == project)


def leads_into(link: str, project: str) -> bool:
    path = link.partition("?")[0]
    return any(path == start or path.startswith(f"{start}/") for start in pages_of(project))


async def lists(site: Site) -> dict[str, Any]:
    """Every list the server fills with more than one project's things."""
    me = await site.get("/auth/me")
    health = await site.get("/health")
    today = await site.get("/today/items")
    tasks = await site.get("/ai/tasks")
    reporting = await site.browser.get(f"{API}/dashboards")
    hubspot = await site.get("/hubspot/status")
    schedules = await site.get("/schedules")
    return {
        "hidden": me["hidden_projects"],
        "open_apps": me["open_apps"],
        "apps": health["apps"],
        "today": sorted((item["id"], item["link"]) for item in today["items"]),
        "data": sorted({table["group"] for table in await site.get("/data/tables")}),
        "ai_tasks": sorted({task["group"] for task in tasks["tasks"]}),
        "reports": (
            [module["key"] for module in reporting.json()["modules"]]
            if reporting.status_code == 200
            else None
        ),
        "hubspot": [project["app"] for project in hubspot["projects"]],
        "schedules": sorted(item["job"] for item in schedules["items"]),
    }


async def test_each_switch_hides_its_project_everywhere_and_on_brings_it_back(
    demo_site: Site, recorder: Recorder
) -> None:
    assert [case.id for case in CASES] == [project.id for project in core_demo.PROJECTS]
    unknown = await demo_site.browser.get(NOT_LOADED)
    assert unknown.status_code == 404 and what_it_says(unknown)["title"] == "Not Found"
    before = await lists(demo_site)
    assert before["hidden"] == []
    assert before["reports"] == [
        "overview",
        "bd",
        "sales",
        "claims",
        "card_coding",
        "ops",
        "strategy",
    ]
    rows_before = await sample_rows(demo_site.sessions)
    assert {job.split(".")[0] for job in before["schedules"]} >= {"core", "lead_finder", "ops"}
    # With everything shown, every project's own read answers (some say their switch is off).
    for case in CASES:
        for path in (*case.gone, *SHARED):
            assert await status(demo_site, path) in (200, 409), path
    # The samples give these three something on Today, so hiding each can be seen there.
    for project in ("assistant", "ops", "finance"):
        assert [link for _, link in before["today"] if leads_into(link, project)], project

    for case in CASES:
        await switch(demo_site, **{case.id: False})
        now = await lists(demo_site)

        # Sign-in says which, for the website's menu, and the health answer's projects follow.
        assert now["hidden"] == [case.id]
        gone_apps = {case.app} if case.app else set()
        assert now["apps"] == [name for name in before["apps"] if name not in gone_apps]
        assert now["open_apps"] == [name for name in before["open_apps"] if name not in gone_apps]
        assert now["hubspot"] == [name for name in before["hubspot"] if name not in gone_apps]
        # Admin's Schedules lists none of its jobs (they still run: the scheduler keeps them).
        assert now["schedules"] == [
            job for job in before["schedules"] if job.split(".")[0] not in gone_apps
        ]

        # Its routes answer exactly as a project this backend doesn't run, the Platform admin's
        # too, and every other project's still answer.
        for path in case.gone:
            answer = await demo_site.browser.get(f"{API}{path}")
            assert answer.status_code == 404, path
            assert answer.headers["content-type"].startswith("application/problem+json")
            assert what_it_says(answer) == what_it_says(unknown), path
            assert set(answer.json()) == set(unknown.json())
        for other in CASES:
            if other.id != case.id:
                for path in other.gone:
                    assert await status(demo_site, path) in (200, 409), (case.id, path)
        for path in SHARED:
            assert await status(demo_site, path) == 200, (case.id, path)

        # No other page lists its things.
        assert now["today"] == [
            item for item in before["today"] if not leads_into(item[1], case.id)
        ]
        if case.app:
            assert not [item for item in now["today"] if item[0].startswith(f"{case.app}:")]
        assert now["data"] == [group for group in before["data"] if group != case.group]
        assert now["ai_tasks"] == [group for group in before["ai_tasks"] if group != case.group]
        if case.id == "dashboards":
            assert now["reports"] is None
        else:
            assert now["reports"] == [key for key in before["reports"] if key not in case.reports]
        for report in case.reports:  # Reporting shows, and has no such page
            told = await demo_site.browser.get(f"{API}/dashboards/{report}")
            assert (told.status_code, told.json()["code"]) == (404, "dashboard_not_found")

        # On again: back at once, as it was.
        await switch(demo_site, **{case.id: True})
        assert await lists(demo_site) == before, case.id
        for path in case.gone:
            assert await status(demo_site, path) in (200, 409), path

    # Its samples were never touched.
    assert await sample_rows(demo_site.sessions) == rows_before
    assert block.refusals() == [] and recorder.left == []


async def sample_rows(sessions: Factory) -> dict[str, int]:
    """How many rows each table of samples holds (the tables a reset empties)."""
    counts: dict[str, int] = {}
    async with sessions() as db:
        for name in reset.WIPED:
            table = '"{}"."{}"'.format(*name.split(".", 1))
            counts[name] = int(await db.scalar(text(f"SELECT count(*) FROM {table}")) or 0)
    return counts


async def schedule_row(sessions: Factory, schedule_id: str) -> tuple[Any, ...]:
    async with sessions() as db:
        row = await db.get(Schedule, uuid.UUID(schedule_id))
        assert row is not None
        return (
            row.enabled,
            row.every,
            row.unit,
            row.at_time,
            row.next_run_at,
            row.last_run_at,
            row.last_status,
            row.settings,
        )


async def test_a_hidden_projects_schedules_cant_be_changed_or_started(demo_site: Site) -> None:
    """PLAN-V39 T4-3. Admin's Schedules lists none of a hidden project's jobs. The route that
    changes one and the route that starts one answer as for a schedule that doesn't exist, and
    the schedule is as it was. The demo holds this job back, so "Run now" starts nothing here."""
    listed = {item["job"]: item for item in (await demo_site.get("/schedules"))["items"]}
    held = listed["strategy_meeting.drafts"]
    other = next(item for job, item in listed.items() if job.startswith("core."))
    no_such = await demo_site.browser.patch(
        f"{API}/schedules/{uuid.uuid4()}", json={"enabled": True}
    )
    assert (no_such.status_code, no_such.json()["title"]) == (404, "Schedule not found")

    async def change(item: dict[str, Any], **body: Any) -> httpx.Response:
        return await demo_site.browser.patch(f"{API}/schedules/{item['id']}", json=body)

    async def start(item: dict[str, Any]) -> httpx.Response:
        return await demo_site.browser.post(f"{API}/schedules/{item['id']}/run")

    # Shown: both answer.
    assert (await change(held, enabled=held["enabled"])).status_code == 200
    started = await start(held)
    assert (started.status_code, started.json()["status"]) == (200, "skipped")
    before = await schedule_row(demo_site.sessions, held["id"])

    await switch(demo_site, strategy_meeting=False)
    assert held["job"] not in {item["job"] for item in (await demo_site.get("/schedules"))["items"]}
    refused = [
        await change(held, enabled=not held["enabled"]),
        await change(held, at="05:15"),
        await start(held),
    ]
    for answer in refused:
        assert answer.status_code == 404
        assert what_it_says(answer) == what_it_says(no_such)
    assert await schedule_row(demo_site.sessions, held["id"]) == before
    # Another project's schedule still changes.
    assert (await change(other, enabled=other["enabled"])).status_code == 200

    await switch(demo_site, strategy_meeting=True)
    assert (await change(held, enabled=held["enabled"])).status_code == 200
    assert (await start(held)).json()["status"] == "skipped"


def buttons_in(found: Any) -> set[str]:
    """Every row button in a dashboard's answer, a chart's "Draft all" too."""
    if isinstance(found, list):
        return {key for item in found for key in buttons_in(item)}
    if not isinstance(found, dict):
        return set()
    inside = {key for value in found.values() for key in buttons_in(value)}
    if isinstance(found.get("action"), str) and "label" in found:
        inside.add(found["action"])
    return inside


async def test_reportings_rows_offer_no_button_of_a_hidden_project(demo_site: Site) -> None:
    """PLAN-V39 T4-3. A row's button opens a page of one project. While the demo site hides
    that project the button goes, the Platform admin's too, and the rows stay."""
    pages = ("overview", "bd", "sales")
    of_project = {
        project: {key for key, need in actions.NEEDS.items() if need.project == project}
        for project in ("assistant", "companies", "ops")
    }

    async def read() -> dict[str, Any]:
        return {page: await demo_site.get(f"/dashboards/{page}") for page in pages}

    def offered(answers: dict[str, Any]) -> set[str]:
        return {key for answer in answers.values() for key in buttons_in(answer)}

    def rows(answers: dict[str, Any]) -> dict[str, list[str]]:
        # The two pipelines' own rows. The Overview takes rows from every report, so a hidden
        # project's report leaves it, with its rows.
        return {page: [row["key"] for row in answers[page]["do_next"]] for page in ("bd", "sales")}

    before = await read()
    # The samples give each of the three projects a button to hide.
    for project, keys in of_project.items():
        assert offered(before) & keys, project
    assert "open_deal" in offered(before)

    for project, keys in of_project.items():
        await switch(demo_site, **{project: False})
        now = await read()
        assert not offered(now) & keys, project
        assert offered(now) == offered(before) - keys  # every other button is still there
        assert rows(now) == rows(before)  # and every row of a pipeline keeps its place
        await switch(demo_site, **{project: True})
    assert await read() == before


async def test_a_companys_record_lists_no_meetings_while_the_assistant_is_hidden(
    demo_site: Site,
) -> None:
    """PLAN-V39 T4-3. Meetings are the Assistant's: each one on a company's record opens a page
    of it. Hidden, the record sends none, and the rest of it is as it was."""
    await demo_site.ok("PATCH", "/settings", json={"values": {"meeting_forms_enabled": True}})
    company = made_up.BY_NUMBER[1]  # Pat's, with a meeting in 3 days
    before = await demo_site.get(f"/companies/{company.id}")
    assert [item["meeting"]["title"] for item in before["meetings"]] == [
        "Workplace strategy catch-up"
    ]

    await switch(demo_site, assistant=False)
    hidden = await demo_site.get(f"/companies/{company.id}")
    assert hidden["meetings"] == []
    assert hidden["name"] == before["name"] == company.name
    assert set(hidden) == set(before)

    await switch(demo_site, assistant=True)
    assert (await demo_site.get(f"/companies/{company.id}"))["meetings"] == before["meetings"]


async def test_companies_and_the_assistant_hide_one_by_one_and_together(demo_site: Site) -> None:
    companies, the_assistant = CASES[1], CASES[2]
    await switch(demo_site, companies=False, assistant=False)
    now = await lists(demo_site)
    assert now["hidden"] == ["companies", "assistant"]  # the menu's order
    assert "companies" not in now["apps"] and "companies" not in now["hubspot"]
    assert "Companies" not in now["data"] and "Companies" not in now["ai_tasks"]
    assert not [item for item in now["today"] if item[0].startswith("companies:")]
    for path in (*companies.gone, *the_assistant.gone, *SHARED):
        assert await status(demo_site, path) == 404, path

    # The Assistant alone: Today shows nothing of Companies, Research or Deals.
    await switch(demo_site, assistant=True)
    assert (await lists(demo_site))["hidden"] == ["companies"]
    today = await demo_site.get("/companies/assistant/today")
    assert today["deals"] == [] and today["deal_steps"] == []
    assert not [item for item in today["items"] if leads_into(item["link"], "companies")]
    for path in SHARED:  # a call log still finds its company
        assert await status(demo_site, path) == 200, path

    # Companies alone: no Assistant page, and Today's items don't lead into one.
    await switch(demo_site, companies=True, assistant=False)
    assert await status(demo_site, "/companies") == 200
    items = (await demo_site.get("/today/items"))["items"]
    assert items and not [item for item in items if leads_into(item["link"], "assistant")]


async def test_the_assistant_starts_no_research_while_the_lead_finder_is_hidden(
    demo_site: Site,
) -> None:
    """PLAN-V39 T4-3. "Research a company" in the Assistant is the Lead Finder's work. While it
    is hidden the start is refused in plain words, before anything is looked up or written. On
    again, the same request starts a run."""

    async def runs() -> int:
        async with demo_site.sessions() as db:
            return int(await db.scalar(select(func.count()).select_from(Run)) or 0)

    async def ask() -> httpx.Response:
        return await demo_site.browser.post(
            f"{API}/companies/assistant/research",
            json={"company": "Northwind Freight"},
            headers={"Idempotency-Key": str(uuid.uuid4())},
        )

    before = await runs()
    await switch(demo_site, lead_finder=False)
    refused = await ask()
    assert (refused.status_code, refused.json()["code"]) == (403, "feature_not_allowed")
    assert refused.json()["detail"] == (
        "Researching a new company needs the Lead Finder. Ask your Platform admin."
    )
    assert await runs() == before

    await switch(demo_site, lead_finder=True)
    started = await ask()
    assert started.status_code < 300, started.text
    assert started.json()["run_id"]
    await wait_until_idle(demo_site.app.state.run_manager, timeout=120)
    assert await runs() == before + 1


async def test_it_is_hidden_for_every_role_and_needs_a_session_as_any_path(
    demo_site: Site,
) -> None:
    await add_admin(demo_site.sessions, "jo.visitor@example.com", "Jo Visitor", role="staff")
    await add_admin(demo_site.sessions, "sam.viewer@example.com", "Sam Viewer", role="viewer")
    await switch(demo_site, ops=False, lead_finder=False)
    unknown = await demo_site.browser.get(NOT_LOADED)

    for login in ("jo.visitor@example.com", "sam.viewer@example.com"):
        async with open_browser(demo_site.app) as browser:
            await sign_in(browser, login)
            mine = (await browser.get(f"{API}/auth/me")).json()
            assert mine["demo"] is True
            assert mine["hidden_projects"] == ["lead_finder", "ops"]
            assert "ops" not in mine["open_apps"]
            for path in ("/ops/jobs", "/lead-finder/leads", "/schedules/lead-finder"):
                answer = await browser.get(f"{API}{path}")
                # Not "ask for access": the project isn't there, whatever the ticks say.
                assert answer.status_code == 404, (login, path)
                assert what_it_says(answer) == what_it_says(unknown)

    # A run of a hidden project can't be started: there is no such project.
    started = await demo_site.browser.post(
        f"{API}/runs", json={"app": "lead_finder", "mode": "discovery"}
    )
    assert started.status_code == 404
    assert what_it_says(started) == what_it_says(unknown)

    async with open_browser(demo_site.app) as nobody:
        hidden, any_path = await nobody.get(f"{API}/ops/jobs"), await nobody.get(NOT_LOADED)
        assert hidden.status_code == any_path.status_code == 401
        assert what_it_says(hidden) == what_it_says(any_path)
        # The health answer needs no session, and says the same to everyone.
        health = (await nobody.get(f"{API}/health")).json()
        assert health["demo"] is True
        assert "ops" not in health["apps"] and "lead_finder" not in health["apps"]


async def test_a_hidden_projects_jobs_keep_running_and_a_start_reads_the_switches(
    demo_database: Factory,
) -> None:
    async with open_site(demo_database, today=date.today()) as site:
        await switch(site, ops=False, finance=False)
        app = site.app
        assert app.state.demo_hidden == frozenset({"ops", "finance"})

        # The scheduler keeps every project's jobs: only the Running list leaves them out.
        every = {job.key for job in all_jobs(app)}
        left_out = every - {job.key for job in shown_jobs(app)}
        assert left_out and all(key.startswith(("ops.", "finance.")) for key in left_out)
        assert {spec.name for spec in app.state.apps} >= {"ops", "finance"}  # still loaded
        running = await site.get("/running")
        assert not [job for job in running["shared"] if job["job"] in left_out]

    # One process serves the demo. When it starts again, it reads what was saved before it
    # serves a request.
    await get_engine().dispose()
    again = build_app(date.today(), delay_seconds=0)
    again.state.hasher = FAST
    assert again.state.demo_hidden == frozenset()  # built: nothing read yet
    async with again.router.lifespan_context(again), open_browser(again) as browser:
        assert again.state.demo_hidden == frozenset({"ops", "finance"})
        await sign_in(browser)
        mine = (await browser.get(f"{API}/auth/me")).json()
        assert mine["hidden_projects"] == ["ops", "finance"]
        assert (await browser.get(f"{API}/ops/jobs")).status_code == 404
        assert (await browser.get(f"{API}/calendar/week")).status_code == 200
    await get_engine().dispose()


async def test_sign_in_and_settings_demo_get_what_they_show_from_the_server(
    demo_site: Site,
) -> None:
    # The health answer and both of sign-in's answers say this is the demo, always.
    assert (await demo_site.get("/health"))["demo"] is True
    async with open_browser(demo_site.app) as browser:
        login = await browser.post(
            f"{API}/auth/login", json={"login": ADMIN_EMAIL, "password": GOOD}
        )
        assert login.status_code == 200
        assert (login.json()["demo"], login.json()["hidden_projects"]) == (True, [])
    me = await demo_site.get("/auth/me")
    assert (me["demo"], me["hidden_projects"]) == (True, [])

    # The Settings page lists the switches after live's own settings, in the menu's order.
    fields = (await demo_site.get("/settings"))["fields"]
    switches = [field for field in fields if field["key"] in DEMO_SWITCHES]
    assert tuple(field["key"] for field in switches) == DEMO_SWITCHES
    assert [field["label"] for field in switches] == [one.label for one in core_demo.PROJECTS]
    assert all(
        (field["type"], field["value"], field["default"], field["editable"])
        == ("bool", True, True, True)
        for field in switches
    )

    # Settings → Demo: each project and whether it shows, and when the samples reset.
    await switch(demo_site, calendar=False)
    page = await demo_site.get("/demo")
    assert (page["resets_at"], page["time_zone"]) == ("03:00", "Australia/Melbourne")
    assert page["next_reset_at"].endswith("Z")  # UTC, as every time the API sends
    next_reset = datetime.fromisoformat(page["next_reset_at"])
    there = next_reset.astimezone(ZoneInfo("Australia/Melbourne"))
    assert (there.hour, there.minute) == (3, 0)  # the next 3:00 am in Melbourne
    assert timedelta(0) < next_reset - datetime.now(UTC) <= timedelta(days=1, minutes=5)
    assert [
        (one["id"], one["label"], one["setting"], one["shown"]) for one in page["projects"]
    ] == [
        (one.id, one.label, core_demo.switch_of(one.id), one.id != "calendar")
        for one in core_demo.PROJECTS
    ]
    # "Back to the default" shows it again, and the app knows at once.
    back = await demo_site.browser.delete(f"{API}/settings/demo_show_calendar")
    assert back.status_code == 200
    assert (await demo_site.get("/auth/me"))["hidden_projects"] == []
    assert await status(demo_site, "/calendar/week") == 200

    # Only the Platform admin sees the page or saves a switch.
    await add_admin(demo_site.sessions, "jo.visitor@example.com", "Jo Visitor", role="admin")
    async with open_browser(demo_site.app) as jo:
        await sign_in(jo, "jo.visitor@example.com")
        refused = await jo.get(f"{API}/demo")
        assert (refused.status_code, refused.json()["code"]) == (403, "platform_admin_only")
        saved = await jo.patch(f"{API}/settings", json={"values": {"demo_show_ops": False}})
        assert saved.status_code == 403
    assert (await demo_site.get("/auth/me"))["hidden_projects"] == []
