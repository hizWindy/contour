"""The Strategy meeting report in Reporting and Home's quarter total (PLAN-V38 T7-1 and T7-2,
choices 40 and 41), through the real routes, on `key_world.py`'s made-up list and four more
meetings before it:

- the four cards, each counted from made-up meetings, and each opening the list behind it, which
  holds the same projects and actions;
- the headline on the Overview and in Reporting's list (Home's Reporting card reads it there);
- "Not enough meetings yet" before the first meeting ends;
- the report's own tick, and a way into the tab only with the tab's ticks;
- no AI and no HubSpot request when Reporting opens;
- Home's quarter total, the same as Key projects' This quarter tile.

The meetings (today is Thu 17 Dec 2026):

| Meeting | Its list | Its actions |
|---|---|---|
| 15 Dec (key_world's) | 4 projects, 2 ready | Sam's on the warehouse, due 10 Dec: open (late) |
| 8 Dec | | one done on time, one done late, one closed (not judged) |
| 1 Dec | | one done on time; Jo's on the fit-out, due 4 Dec: open (late) |
| 24 Nov | | one open, due 20 Dec (not judged yet) |
| 17 Nov | | not one of the last 4: one open and late, one done late |

On 15 Dec the store was in "CR · contract this quarter" with a contract date of 20 Dec. It is
15 Feb now: its date slipped 57 days and it left this quarter. The fit-out's strategy date
slipped 10 days (12 to 22 Dec). Made-up names only (Northwind, Jo Sample).
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select, update

from apps.strategy_meeting.tables import Action, Meeting, MeetingProject, Project
from core.api.deps import claude_dependency
from core.auth.models import User
from core.claude.client import claude_holder
from tests.core.auth_world import World
from tests.core.hubspot_fake import FakeHubSpot
from tests.strategy_meeting.helpers import API, JOIN, RUN, add, as_person, person
from tests.strategy_meeting.key_world import Listed, copy, key_list

pytestmark = pytest.mark.integration

REPORTS = "/api/v1/dashboards"
REPORT = f"{REPORTS}/strategy"
TICK = "dashboards.strategy"
ANSWER = (
    "Not yet. This quarter's key projects add up to A$3.3M, down A$300K since 15 Dec. 2 dates "
    "slipped since 15 Dec, 1 out of this quarter. 2 of 5 actions from the last 4 meetings were "
    "done on time. 2 of 4 updates were ready at the last meeting."
)


def ended(day: date) -> Meeting:
    """A meeting held at 9 am on `day` in Melbourne, ended an hour and a half later."""
    started = datetime(day.year, day.month, day.day, tzinfo=UTC) - timedelta(hours=2)
    return Meeting(
        meeting_on=day,
        state="ended",
        started_at=started,
        ended_at=started + timedelta(minutes=90),
    )


def agreed(
    meeting: Meeting,
    project: Project,
    owner: User,
    due_on: date,
    *,
    done_on: date | None = None,
    status: str | None = None,
) -> Action:
    """An action agreed at `meeting`: open, or done (or `status`) on the Melbourne day
    `done_on`."""
    done_at = datetime(done_on.year, done_on.month, done_on.day, 2, tzinfo=UTC) if done_on else None
    return Action(
        meeting_id=meeting.id,
        project_id=project.id,
        hubspot_deal_id=project.hubspot_deal_id,
        what="Send the revised plan",
        owner_id=owner.id,
        due_on=due_on,
        status=status or ("done" if done_on else "open"),
        done_at=done_at,
    )


async def four_meetings(world: World) -> tuple[Listed, dict[str, Action]]:
    """key_world's list and its meeting on 15 Dec, and the four meetings before it (see the
    module text)."""
    found = await key_list(world)
    last = found.meeting
    assert last is not None
    projects, jo, sam = found.projects, found.people["jo"], found.people["sam"]
    await add(world, copy(last, projects["11"], "cr_now", 3, None, close_on=date(2026, 12, 20)))
    async with world.factory() as db:
        await db.execute(
            update(MeetingProject)
            .where(MeetingProject.meeting_id == last.id)
            .where(MeetingProject.hubspot_deal_id.in_(["9", "12"]))
            .values(ready=True)
        )
        await db.commit()
    dec_8, dec_1 = ended(date(2026, 12, 8)), ended(date(2026, 12, 1))
    nov_24, nov_17 = ended(date(2026, 11, 24)), ended(date(2026, 11, 17))
    await add(world, dec_8, dec_1, nov_24, nov_17)
    actions = {
        "on_time": agreed(dec_8, projects["9"], jo, date(2026, 12, 10), done_on=date(2026, 12, 9)),
        "done_late": agreed(
            dec_8, projects["12"], sam, date(2026, 12, 10), done_on=date(2026, 12, 12)
        ),
        "closed": agreed(
            dec_8, projects["10"], jo, date(2026, 12, 1), done_on=date(2026, 12, 5), status="closed"
        ),
        "on_its_day": agreed(
            dec_1, projects["13"], jo, date(2026, 12, 4), done_on=date(2026, 12, 4)
        ),
        "late": agreed(dec_1, projects["9"], jo, date(2026, 12, 4)),
        "not_due": agreed(nov_24, projects["13"], jo, date(2026, 12, 20)),
        "too_old": agreed(nov_17, projects["9"], jo, date(2026, 11, 20)),
        "too_old_done": agreed(
            nov_17, projects["12"], sam, date(2026, 11, 18), done_on=date(2026, 11, 25)
        ),
    }
    await add(world, *actions.values())
    return found, actions


async def get(world: World, login: str, path: str, **query: Any) -> dict[str, Any]:
    async with as_person(world, login) as browser:
        answer = await browser.get(path, params=query)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def cards_of(report: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {card["key"]: card for card in report["kpis"]}


@pytest.fixture
def no_outside(world: World, monkeypatch: pytest.MonkeyPatch) -> FakeHubSpot:
    """No AI and no HubSpot: Claude fails the test if asked, and the fake HubSpot counts calls."""

    def no_claude(*_: Any) -> Any:
        raise AssertionError("the Strategy meeting report never asks Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    world.app.dependency_overrides[claude_dependency] = no_claude
    fake = FakeHubSpot()
    world.app.state.hubspot_provider = lambda: fake
    return fake


async def test_the_four_cards_count_the_made_up_meetings_and_each_opens_its_list(
    world: World, no_outside: FakeHubSpot
) -> None:
    found, actions = await four_meetings(world)
    projects = found.projects
    report = await get(world, "alkhair", REPORT)
    assert (report["title"], report["question"], report["scopes"]) == (
        "Strategy meeting",
        "Are the key projects on track this quarter?",
        ["team"],
    )
    cards = cards_of(report)
    assert list(cards) == ["quarter_total", "dates_slipped", "actions_on_time", "updates_ready"]
    shown = {
        key: (card["value_text"], card["target"], card["status"], card["link"])
        for key, card in cards.items()
    }
    assert shown == {
        "quarter_total": ("A$3.3M", None, None, "/strategy-meeting"),
        "dates_slipped": ("2", None, "needs_you", "/strategy-meeting?changed=1"),
        "actions_on_time": ("2", "5", "behind", "/strategy-meeting/actions?view=everyone"),
        "updates_ready": ("2", "4", "behind", "/strategy-meeting/updates?tab=team"),
    }
    total = cards["quarter_total"]
    assert (total["headline"], total["period"], total["change_line"], total["note"]) == (
        True,
        "Oct to Dec 2026",
        "Down A$300K since 15 Dec",
        "3 projects, 1 with no value.",
    )
    assert cards["dates_slipped"]["note"] == "1 of them left this quarter."
    assert cards["actions_on_time"]["period"] == "Last 4 meetings"
    assert cards["actions_on_time"]["note"] == "2 are open and past their day."
    assert cards["updates_ready"]["period"] == "Meeting on 15 Dec"
    assert (report["status"], report["amber"], report["answer"]["line"]) == (
        "needs_you",
        3,
        ANSWER,
    )
    assert all(card["trend"] == [] for card in report["kpis"])

    # The headline is Key projects' This quarter tile, and the bars are its sections.
    key_page = await get(world, "alkhair", f"{API}/projects")
    quarter = key_page["this_quarter"]
    assert (quarter["total_cents"], quarter["change_cents"]) == (330_000_000, -30_000_000)
    sections, dates = report["charts"]
    by_section = {
        section["key"]: section["total_cents"]
        for group in key_page["groups"]
        for section in group["sections"]
    }
    assert [(bar["key"], bar["value_text"], bar["link"]) for bar in sections["bars"]] == [
        ("bd_now", "A$2.1M", "/strategy-meeting"),
        ("bd_next", "A$0", "/strategy-meeting"),
        ("bd_focus", "A$3M", "/strategy-meeting"),
        ("cr_now", "A$1.2M", "/strategy-meeting?tab=cr"),
        ("cr_next", "A$850K", "/strategy-meeting?tab=cr"),
    ]
    assert [int(bar["value"]) * 100 for bar in sections["bars"]] == list(by_section.values())

    # Dates slipped opens Key projects with "Show only these" on: both are among its changes.
    store, fit_out = str(projects["11"].id), str(projects["9"].id)
    changed = {
        row["id"]
        for group in key_page["groups"]
        for section in group["sections"]
        for row in section["projects"]
        if row["changes"]
    }
    assert {store, fit_out} <= changed
    assert dates["title"] == "Dates slipped since 15 Dec"
    assert [(bar["label"], bar["value_text"], bar["link"]) for bar in dates["bars"]] == [
        ("Northwind store", "57 days later", f"/strategy-meeting?project={store}&tab=cr"),
        ("Northwind fit-out", "10 days later", f"/strategy-meeting?project={fit_out}"),
    ]

    # Do next: the dates that slipped and the late actions, in turn.
    assert [(row["kind"], row["company"]["name"], row["line"]) for row in report["do_next"]] == [
        (
            "slipped_project",
            "Northwind store",
            "Date moved from 20 Dec to 15 Feb: 57 days later. It left this quarter.",
        ),
        ("late_action", "Northwind fit-out", "Agreed 1 Dec, due 4 Dec. 13 days late."),
        (
            "slipped_project",
            "Northwind fit-out",
            "Date moved from 12 Dec to 22 Dec: 10 days later.",
        ),
        ("late_action", "Northwind warehouse", "Agreed 15 Dec, due 10 Dec. 7 days late."),
    ]
    assert [row["owner"] for row in report["do_next"][1::2]] == ["Jo Sample", "Sam Sample"]
    assert all(row["actions"] == [] for row in report["do_next"])  # nothing changes from here

    # Actions done on time opens everyone's Actions: both late ones are on its first tab.
    assert found.meeting is not None
    async with world.factory() as db:
        sams = await db.scalar(select(Action.id).where(Action.meeting_id == found.meeting.id))
    everyone = await get(world, "chair", f"{API}/actions", view="everyone")
    listed = {item["id"] for item in everyone["items"]}
    assert {str(actions["late"].id), str(sams)} <= listed
    assert no_outside.calls == []


async def test_before_the_first_meeting_ends_it_says_not_enough_meetings_yet(
    world: World, no_outside: FakeHubSpot
) -> None:
    await key_list(world, meeting=False)
    report = await get(world, "alkhair", REPORT)
    cards = cards_of(report)
    assert [card["value_text"] for card in cards.values()] == [
        "A$3.3M",
        "Not enough meetings yet",
        "Not enough meetings yet",
        "Not enough meetings yet",
    ]
    assert cards["quarter_total"]["change_line"] is None  # nothing to compare with yet
    assert all(card["status"] is None for card in cards.values())
    # Nothing has changed since a meeting yet: Dates slipped opens Key projects as it is.
    assert cards["dates_slipped"]["link"] == "/strategy-meeting"
    assert report["answer"]["line"] == (
        "Not enough meetings yet. This quarter's key projects add up to A$3.3M."
    )
    assert (report["status"], report["do_next"], report["charts"][1]["bars"]) == (None, [], [])
    assert no_outside.calls == []


async def test_the_headline_shows_on_the_overview_and_in_reportings_list_for_home(
    world: World, no_outside: FakeHubSpot
) -> None:
    await four_meetings(world)
    listed = await get(world, "alkhair", REPORTS)
    (module,) = [module for module in listed["modules"] if module["key"] == "strategy"]
    assert (
        module["title"],
        module["status"],
        module["headline_name"],
        module["headline_value"],
    ) == ("Strategy meeting", "needs_you", "This quarter, BD and CR", "A$3.3M")
    assert listed["modules"][-1]["key"] == "strategy"  # last in the menu
    overview = await get(world, "alkhair", f"{REPORTS}/overview")
    (card,) = [card for card in overview["kpis"] if card["module"] == "strategy"]
    assert (card["key"], card["value_text"], card["link"]) == (
        "quarter_total",
        "A$3.3M",
        "/strategy-meeting",
    )
    assert card["why"] == ANSWER
    (row,) = [row for row in overview["do_next"] if row["module"] == "strategy"]
    assert (row["kind"], row["company"]["name"]) == ("slipped_project", "Northwind store")
    assert no_outside.calls == []


async def test_the_report_needs_its_tick_and_only_the_tabs_ticks_give_a_way_in(
    world: World, no_outside: FakeHubSpot
) -> None:
    await four_meetings(world)
    await person(world, "reader", [TICK, "dashboards.overview"])
    await person(world, "joiner", [TICK, JOIN])
    await person(world, "runner", [TICK, RUN], role="viewer")
    await person(world, "member", [JOIN, "dashboards.overview", "dashboards.bd"])
    # The report's tick alone opens it, with the same numbers and no way into the tab.
    plain = await get(world, "reader", REPORT)
    assert [card["value_text"] for card in plain["kpis"]] == ["A$3.3M", "2", "2", "2"]
    assert [card["link"] for card in plain["kpis"]] == [None] * 4
    sections, dates = plain["charts"]
    assert [bar["link"] for bar in (*sections["bars"], *dates["bars"])] == [None] * 7
    assert "Click" not in sections["how_to_read"] + dates["how_to_read"]
    assert [row["company"]["link"] for row in plain["do_next"]] == [None] * 4
    overview = await get(world, "reader", f"{REPORTS}/overview")
    (card,) = overview["kpis"]
    assert (card["module"], card["link"]) == ("strategy", None)
    # Either of the tab's ticks gives the links, for a Viewer too.
    for login in ("joiner", "runner"):
        linked = await get(world, login, REPORT)
        assert [card["link"] for card in linked["kpis"]] == [
            "/strategy-meeting",
            "/strategy-meeting?changed=1",
            "/strategy-meeting/actions?view=everyone",
            "/strategy-meeting/updates?tab=team",
        ], login
        assert "Click a bar" in linked["charts"][0]["how_to_read"]
    # The tab's tick isn't the report's: without `dashboards.strategy` it isn't there.
    listed = await get(world, "member", REPORTS)
    assert [module["key"] for module in listed["modules"]] == ["overview", "bd"]
    async with as_person(world, "member") as browser:
        gone = await browser.get(REPORT)
        assert (gone.status_code, gone.json()["code"]) == (404, "dashboard_not_found")
        overview = (await browser.get(f"{REPORTS}/overview")).json()
    assert "strategy" not in [card["module"] for card in overview["kpis"]]
    assert no_outside.calls == []


async def test_homes_quarter_total_is_key_projects_this_quarter_tile(
    world: World, no_outside: FakeHubSpot
) -> None:
    await four_meetings(world)
    key_page = await get(world, "jo.sample", f"{API}/projects")
    now = await get(world, "jo.sample", f"{API}/now")
    assert now["quarter_cents"] == key_page["this_quarter"]["total_cents"] == 330_000_000
    # A project taken off leaves the total, on both.
    async with world.factory() as db:
        await db.execute(
            update(Project)
            .where(Project.hubspot_deal_id == "12")
            .values(removed_at=world.clock.now)
        )
        await db.commit()
    key_page = await get(world, "jo.sample", f"{API}/projects")
    now = await get(world, "jo.sample", f"{API}/now")
    assert now["quarter_cents"] == key_page["this_quarter"]["total_cents"] == 210_000_000
    assert no_outside.calls == []
