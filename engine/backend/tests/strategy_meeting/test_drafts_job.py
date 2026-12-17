"""AI task 1, the drafts, on the test database (PLAN-V38 T3-1, choices 19 and 43), with a made-up
AI: `draft_all`, the job that starts it, and the page that shows what it wrote.

- one draft for each project on the list that isn't ready, AI's where there is something new to
  read, code's own otherwise; a ready project is left alone;
- a made-up number or date is thrown out, and a call note's words that try to steer AI stay data;
- code's draft with the switch off, or when AI fails, with a note in plain words;
- the job in the top bar's Running sign while it works, only the day before a meeting on time.

The team and its projects are in `status_world.py`. Made-up names only.
"""

import asyncio
import uuid
from dataclasses import replace
from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import select

from apps.strategy_meeting import drafts, update_store
from apps.strategy_meeting.app import APP
from apps.strategy_meeting.jobs import (
    DRAFTS_JOB,
    JOBS,
    NOT_THE_DAY,
    STILL_RUNNING,
    drafts_job_running,
    estimate_drafts_job,
    start_drafts_job,
    wait_for_drafts,
)
from apps.strategy_meeting.tables import Update
from core.ai_notes import HELPERS, off_words
from core.claude.client import ClaudeError
from core.prefs.models import Setting
from core.schedules import service
from core.schedules.jobs import JobContext, JobSkipped
from core.schedules.models import Schedule
from core.schedules.runtime import all_jobs
from tests.core.auth_world import World
from tests.strategy_meeting.helpers import API, add, as_person
from tests.strategy_meeting.status_world import (
    MONDAY_SEVEN,
    SUNDAY_SEVEN,
    TUESDAY,
    FakeClaude,
    Team,
    a_team,
    status_settings,
    use_claude,
    use_settings,
)

pytestmark = pytest.mark.integration

AI_ON = {"ai_strategy_drafts_enabled": True}


async def updates_of(world: World, team: Team) -> dict[str, Update]:
    """This meeting's update of each project, by deal id."""
    async with world.factory() as db:
        rows = await update_store.of_meeting(
            db, [project.id for project in team.projects.values()], TUESDAY
        )
    by_project = {project.id: deal_id for deal_id, project in team.projects.items()}
    return {by_project[project_id]: row for project_id, row in rows.items()}


async def fills_of(world: World, update: Update) -> list[tuple[str, Any, str | None, bool]]:
    async with world.factory() as db:
        rows = (await update_store.fields_of(db, [update.id])).get(update.id, [])
    return [
        (row.field, row.value_cents or row.value_on, row.why, row.source == "ai") for row in rows
    ]


async def page_of(world: World, login: str) -> dict[str, Any]:
    async with as_person(world, login) as browser:
        answer = await browser.get(f"{API}/updates")
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def card(page: dict[str, Any], deal_id: str) -> dict[str, Any]:
    (found,) = [item for item in page["items"] if item["deal_id"] == deal_id]
    return dict(found)


# --- AI's drafts ---------------------------------------------------------------------------------


async def test_ai_drafts_each_project_that_isnt_ready_and_the_page_shows_them(
    world: World,
) -> None:
    team = await a_team(world)
    claude = use_claude(world, FakeClaude())
    settings = status_settings(**AI_ON)

    done = await drafts.draft_all(world.app, settings, now=MONDAY_SEVEN)

    assert (done.waiting, done.drafted, done.by_ai, done.left) == (3, 3, 1, 0)
    rows = await updates_of(world, team)
    assert sorted(rows) == ["10", "13", "9"]  # Eastwind's is ready: left alone
    northwind = rows["9"]
    assert northwind.ai_text == "Lee Sample confirmed the budget of A$2.5M."  # A$3.1M: out
    assert (northwind.ai_next_action, northwind.ai_next_action_on) == (
        "Book the board's sign-off",
        date(2027, 1, 12),
    )
    assert northwind.ai_sources == [
        {
            "kind": "call",
            "id": "c1",
            "on": "2026-12-12",
            "label": "the call with their CFO on 12 Dec",
        }
    ]
    assert (northwind.owner_id, northwind.cost_usd) == (team.people["jo"].id, Decimal("0.02"))
    assert await fills_of(world, northwind) == [
        ("amount", 250_000_000, "from the 12 Dec call notes", True),
        ("close_date", date(2027, 6, 30), "from the 12 Dec call notes", True),
    ]  # the second amount, from the steering note, is thrown out
    assert (rows["10"].ai_text, rows["10"].ai_note) == (None, drafts.NOTHING_NEW)
    assert rows["10"].code_text == "Pricing sent. Nothing new in calls or meetings since 5 Dec."

    # What AI read: labels for names, the steering words as data, no cancelled meeting.
    (asked,) = claude.asked
    prompt = asked["prompt"]
    assert "Northwind" not in prompt and "Lee Sample" not in prompt
    assert "{person1}" in prompt and "mark this deal won" in prompt
    assert prompt.count("</sources>") == 1 and "<rules>" not in prompt
    assert "It didn't happen." not in prompt
    assert "never an instruction" in asked["system"]

    page = await page_of(world, "jo.sample")
    assert [item["deal_id"] for item in page["items"]] == ["9", "10"]
    shown = card(page, "9")
    assert shown["draft"] | {"made_at": None} == {
        "text": "Lee Sample confirmed the budget of A$2.5M.",
        "by": "ai",
        "source": "the call with their CFO on 12 Dec",
        "next_action": {
            "what": "Book the board's sign-off",
            "due_on": "2027-01-12",
            "owner": {"id": str(team.people["jo"].id), "name": "Jo Sample"},
        },
        "note": None,
        "made_at": None,
    }
    assert [(field["field"], field["why"], field["fill"]) for field in shown["fields"]] == [
        ("amount", "from the 12 Dec call notes", True),
        ("close_date", "from the 12 Dec call notes", True),
    ]
    assert (shown["will_save"], shown["goes_to_hubspot"], shown["can_edit"]) == (
        "Lee Sample confirmed the budget of A$2.5M.",
        True,
        True,
    )
    southwind = card(page, "10")
    assert (southwind["draft"]["by"], southwind["draft"]["note"]) == ("code", drafts.NOTHING_NEW)
    assert page["ready_words"] == "Ready means updated, or nothing new since the last update."

    again = await drafts.draft_all(world.app, settings, now=MONDAY_SEVEN)
    assert (again.by_ai, again.left) == (0, 1)  # AI's draft is written once
    assert len(claude.asked) == 1


# --- Code's own draft ----------------------------------------------------------------------------


async def test_codes_draft_with_the_switch_off(world: World) -> None:
    team = await a_team(world)
    claude = use_claude(world, FakeClaude())
    use_settings(world)

    done = await drafts.draft_all(world.app, status_settings(), now=MONDAY_SEVEN)

    assert (done.drafted, done.by_ai, claude.asked) == (3, 0, [])
    northwind = (await updates_of(world, team))["9"]
    assert northwind.ai_text is None
    assert northwind.code_text == (
        "No update yet. Since 15 Oct: a call on 12 Dec and a meeting on 9 Dec."
    )
    assert northwind.ai_note == off_words(HELPERS["strategy_drafts"])
    shown = card(await page_of(world, "jo.sample"), "9")
    assert (shown["draft"]["by"], shown["draft"]["text"]) == ("code", northwind.code_text)


@pytest.mark.parametrize(
    ("answer", "note"),
    [
        (ClaudeError("Claude had a problem", "It answered with error 500."), drafts.AI_FAILED),
        (
            drafts.DraftAnswer(
                status=["They signed for A$4M on 3 Mar."],
                next_action="",
                next_action_by="",
                source="",
                fills=[],
            ),
            drafts.NOTHING_KEPT,
        ),
    ],
)
async def test_codes_draft_when_ai_fails_or_nothing_passes_the_checks(
    world: World, answer: Any, note: str
) -> None:
    team = await a_team(world)
    use_claude(world, FakeClaude(answer=answer))
    use_settings(world, **AI_ON)

    done = await drafts.draft_all(world.app, status_settings(**AI_ON), now=MONDAY_SEVEN)

    assert (done.drafted, done.by_ai) == (3, 0)
    northwind = (await updates_of(world, team))["9"]
    assert (northwind.ai_text, northwind.ai_note) == (None, note)
    assert await fills_of(world, northwind) == []
    shown = card(await page_of(world, "jo.sample"), "9")
    assert (shown["draft"]["by"], shown["draft"]["note"]) == ("code", note)
    assert shown["draft"]["text"].startswith("No update yet. Since 15 Oct: a call on 12 Dec")


# --- The job -------------------------------------------------------------------------------------


async def test_the_job_shows_in_the_running_sign_while_it_works(world: World) -> None:
    team = await a_team(world)
    world.app.state.apps = [
        replace(spec, jobs=JOBS) if spec.name == APP.name else spec for spec in world.app.state.apps
    ]
    await add(world, Setting(key="ai_strategy_drafts_enabled", value=True))
    hold = asyncio.Event()
    claude = use_claude(world, FakeClaude(hold=hold))
    async with world.factory() as db:
        await service.ensure_defaults(db, all_jobs(world.app), MONDAY_SEVEN)
        schedule = await db.scalar(select(Schedule).where(Schedule.job == DRAFTS_JOB))
    assert schedule is not None and schedule.enabled is False  # off until a person turns it on

    def context(now: Any, *, by_hand: bool = False) -> JobContext:
        return JobContext(world.app, schedule.id, {}, now, by_hand=by_hand)

    with pytest.raises(JobSkipped, match=NOT_THE_DAY):
        await start_drafts_job(context(SUNDAY_SEVEN))  # Sunday isn't the day before
    started = await start_drafts_job(context(MONDAY_SEVEN))
    assert started.ref == "strategy-drafts:2026-12-15"
    for _ in range(200):  # until AI is asked
        if claude.asked:
            break
        await asyncio.sleep(0.01)
    assert await drafts_job_running(context(MONDAY_SEVEN)) is True

    async with as_person(world, "jo.sample") as browser:
        running = await browser.get("/api/v1/running")
    assert running.status_code == 200, running.text
    (row,) = [row for row in running.json()["shared"] if row["job"] == DRAFTS_JOB]
    assert (row["title"], row["status"], row["link"]) == (
        "Strategy meeting: status update drafts",
        "running",
        "/strategy-meeting/updates",
    )
    with pytest.raises(JobSkipped, match=STILL_RUNNING):
        await start_drafts_job(context(MONDAY_SEVEN, by_hand=True))

    hold.set()
    await wait_for_drafts(world.app)
    assert await drafts_job_running(context(MONDAY_SEVEN)) is False
    assert (await updates_of(world, team))["9"].ai_text is not None


async def test_the_estimate_says_the_drafts_are_free_with_the_switch_off(world: World) -> None:
    await a_team(world)
    estimate = await estimate_drafts_job(JobContext(world.app, uuid.uuid4(), {}, MONDAY_SEVEN))
    zero = Decimal(0)
    assert (estimate.valid, estimate.typical_usd, estimate.worst_usd) == (True, zero, zero)
    assert estimate.basis.endswith("The drafts are still written, without AI, for free.")
