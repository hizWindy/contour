"""AI task 1, the drafts, on the test database (PLAN-V38 T3-1, choices 19 and 43), with a made-up
AI: `draft_all`, the job that starts it, and the page that shows what it wrote.

- one draft for each project on the list that isn't ready, AI's where there is something new to
  read, code's own otherwise; a ready project is left alone;
- a made-up number or date is thrown out, and a call note's words that try to steer AI stay data;
- code's draft with the switch off, or when AI fails, with a note in plain words;
- the job in the top bar's Running sign while it works, only the day before a meeting on time;
- AI asked once for each draft, however many starts at once, and AI's words written only to a
  draft nobody touched while AI answered (T3-5).

The team and its projects are in `status_world.py`. Made-up names only.
"""

import asyncio
import uuid
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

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
from core.schedules.jobs import JobContext, JobResult, JobSkipped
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
NORTHWINDS = "Lee Sample confirmed the budget of A$2.5M."  # AI's draft for Northwind's


async def until(ready: Callable[[], bool]) -> None:
    """Waits until `ready()` is true, for at most about 5 seconds."""
    for _ in range(500):
        if ready():
            return
        await asyncio.sleep(0.01)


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
    assert northwind.ai_made_at is None  # the claim is let go: a later start may try again
    assert await fills_of(world, northwind) == []
    shown = card(await page_of(world, "jo.sample"), "9")
    assert (shown["draft"]["by"], shown["draft"]["note"]) == ("code", note)
    assert shown["draft"]["text"].startswith("No update yet. Since 15 Oct: a call on 12 Dec")


# --- Asked once, and written only to an untouched draft (T3-5) -----------------------------------


async def test_two_starts_at_once_ask_ai_once_for_each_draft(world: World) -> None:
    """A second start while the first waits for AI's answer on Northwind's draft leaves it alone,
    so AI is asked, and paid, once."""
    team = await a_team(world)
    hold = asyncio.Event()
    claude = use_claude(world, FakeClaude(hold=hold))
    settings = status_settings(**AI_ON)
    first = asyncio.create_task(drafts.draft_all(world.app, settings, now=MONDAY_SEVEN))
    started = [first]
    try:
        await until(lambda: bool(claude.asked))  # AI is writing Northwind's draft
        second = asyncio.create_task(drafts.draft_all(world.app, settings, now=MONDAY_SEVEN))
        started.append(second)
        await until(lambda: second.done() or len(claude.asked) > 1)
        assert len(claude.asked) == 1
        assert second.done()
        later = second.result()
        assert (later.drafted, later.by_ai, later.left) == (2, 0, 1)  # Northwind's is the first's
    finally:
        hold.set()
        await asyncio.gather(*started, return_exceptions=True)

    done = first.result()
    assert (done.drafted, done.by_ai, done.left) == (3, 1, 0)
    northwind = (await updates_of(world, team))["9"]
    assert (northwind.ai_text, northwind.cost_usd) == (NORTHWINDS, Decimal("0.02"))  # paid once


async def test_a_save_while_ai_answers_keeps_what_the_rep_saved(world: World) -> None:
    """Jo saves Northwind's update while AI writes its draft: AI's words and fills are dropped,
    so the card that says "Saved" shows the words that were saved."""
    team = await a_team(world)
    hold = asyncio.Event()
    claude = use_claude(world, FakeClaude(hold=hold))
    settings = use_settings(world, strategy_meeting_field_status=None, **AI_ON)  # kept here
    writing = asyncio.create_task(drafts.draft_all(world.app, settings, now=MONDAY_SEVEN))
    try:
        await until(lambda: bool(claude.asked))
        async with as_person(world, "jo.sample") as jo:
            answer = await jo.get(f"{API}/updates")
            version = card(answer.json(), "9")["version"]
            pick = {"project_id": team.id_of("9"), "version": version}
            checked = await jo.post(f"{API}/updates/preview", json={"items": [pick]})
            (item,) = checked.json()["items"]
            pick = {**pick, "version": item["version"], "write_id": item["write_id"]}
            saved = await jo.post(f"{API}/updates/save", json={"items": [pick]})
        assert saved.json()["items"][0]["saved"] is True, saved.text
    finally:
        hold.set()
        done = await writing

    assert (done.by_ai, done.left) == (0, 1)
    northwind = (await updates_of(world, team))["9"]
    assert (northwind.state, northwind.ai_text, northwind.ai_made_at) == ("saved", None, None)
    assert northwind.saved_text == northwind.code_text
    assert northwind.cost_usd == Decimal("0.02")  # what AI was paid is still counted
    assert await fills_of(world, northwind) == []
    shown = card(await page_of(world, "jo.sample"), "9")
    assert (shown["state"], shown["draft"]["by"]) == ("saved", "code")
    assert shown["will_save"] == shown["now"]["text"] == northwind.saved_text


@pytest.mark.parametrize(
    ("claimed", "asked"),
    [
        pytest.param(timedelta(0), 0, id="another-start-is-writing-it"),
        pytest.param(drafts.CLAIM_FOR + timedelta(minutes=1), 1, id="left-by-a-stopped-backend"),
    ],
)
async def test_a_claim_is_left_alone_until_its_time_is_up(
    world: World, claimed: timedelta, asked: int
) -> None:
    team = await a_team(world)
    claude = use_claude(world, FakeClaude())
    await add(
        world,
        Update(
            project_id=team.projects["9"].id,
            meeting_on=TUESDAY,
            owner_id=team.people["jo"].id,
            code_text="No update yet.",
            ai_made_at=datetime.now(UTC) - claimed,
        ),
    )
    await drafts.draft_all(world.app, status_settings(**AI_ON), now=MONDAY_SEVEN)
    assert len(claude.asked) == asked
    northwind = (await updates_of(world, team))["9"]
    assert northwind.ai_text == (NORTHWINDS if asked else None)


async def test_a_draft_is_claimed_in_one_statement(world: World) -> None:
    """Two claims of one draft at once: the second waits for the first, and takes nothing. A
    touched draft (another version, or saving) is never taken."""
    team = await a_team(world)
    row = Update(
        project_id=team.projects["9"].id, meeting_on=TUESDAY, owner_id=team.people["jo"].id
    )
    await add(world, row)
    now = datetime.now(UTC)

    async def claim(db: AsyncSession) -> bool:
        return await update_store.claim_for_ai(
            db, row.id, version=1, at=now, stale_before=now - drafts.CLAIM_FOR
        )

    async def change(db: AsyncSession, **values: Any) -> None:
        await db.execute(
            update(Update)
            .where(Update.id == row.id)
            .values(ai_made_at=None, **values)
            .execution_options(synchronize_session=False)
        )

    async with world.factory() as one, world.factory() as two:
        assert await claim(one)  # holds the row until it commits
        other = asyncio.create_task(claim(two))
        await asyncio.sleep(0.1)
        await one.commit()
        assert await other is False
        await two.commit()
    async with world.factory() as db:
        await change(db, state="saving")
        assert await claim(db) is False  # being saved
        await change(db, state="draft", version=2)
        assert await claim(db) is False  # changed since it was checked at version 1


# --- The job -------------------------------------------------------------------------------------


async def test_two_presses_of_run_now_at_once_start_one_job(world: World) -> None:
    """The second start finds the first running, and starts nothing (T3-5)."""
    await a_team(world)
    await add(world, Setting(key="ai_strategy_drafts_enabled", value=True))
    hold = asyncio.Event()
    claude = use_claude(world, FakeClaude(hold=hold))
    context = JobContext(world.app, uuid.uuid4(), {}, MONDAY_SEVEN, by_hand=True)
    try:
        first, second = await asyncio.gather(
            start_drafts_job(context), start_drafts_job(context), return_exceptions=True
        )
        assert isinstance(first, JobResult)
        assert isinstance(second, JobSkipped) and second.reason == STILL_RUNNING
        await until(lambda: bool(claude.asked))
    finally:
        hold.set()
        await wait_for_drafts(world.app)
    assert len(claude.asked) == 1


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
