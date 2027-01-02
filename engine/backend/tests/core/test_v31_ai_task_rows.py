"""PLAN-V31 T1-5: Admin's AI tasks. Each row changes only its own task, and Reset goes back to the
default. Think first shows only for Claude Sonnet 5.5, and limits its effort to high or below. The
usual time and the failures come from the request log. Only the Platform admin reads or resets a
row. With no setting changed, every task sends the model and the effort it sent before."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any, cast

import httpx
import pytest
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.ai_tasks import DEAL_REVIEW
from apps.lead_finder.ai_tasks import RESEARCH, WHY
from apps.strategy_meeting.ai_tasks import TASKS as STRATEGY_TASKS
from core.ai_tasks import (
    AITask,
    AITaskSettings,
    TaskClaude,
    ai_task_settings,
    tasks_of,
    think_first_problems,
)
from core.apps import load_apps
from core.claude.client import Claude, Reply
from core.claude.pricing import Usage
from core.config import EFFORT_CHOICES, MODEL_CHOICES, Settings
from core.prefs import service as prefs
from core.searches.models import SearchLog
from core.searches.service import StepTimes, task_times
from tests.core.auth_world import World, make_account, make_platform_admin, sign_in

SPECS = load_apps(["companies", "lead_finder"])
TASKS = tasks_of(SPECS)
KEYS = [
    "deal_review",
    "prep_web",
    "prep_script",
    "meeting_form",
    "call_notes",
    "assistant",
    "account_news",
    "weekly_report",  # PLAN-V35 T5-1: the AI helpers' two rows
    "first_calls",
    "week_summary",  # PLAN-V41 T1-5: the seven helpers of a rep's own week
    "promises",
    "thank_you",
    "day_plan",
    "weekly_fill",
    "team_summary",
    "call_tips",
    "discover",
    "research",
    "extract",
    "why",
]
FINANCE_KEY = "card_coding"  # the whole app has Finance's row too
CALENDAR_KEY = "meeting_follow_up"  # and Calendar's
SONNET, OPUS, HAIKU = "claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"
API = "/api/v1/ai/tasks"
THINK_WORDS = (
    "Deal review: Think first is off, so its effort can be low, medium or high. Turn Think first "
    "on, or pick one of those."
)


# The shared settings the rows follow, as their defaults in core/config.py, whatever engine/.env
# or the environment holds.
PINNED: dict[str, Any] = {
    "claude_model": OPUS,
    "claude_effort": "medium",
    "model_prep": SONNET,
    "model_notes": HAIKU,
    "model_meeting_form": SONNET,
    "claude_effort_discover": "medium",
    "claude_effort_research": "medium",
    **dict.fromkeys(("model_discover", "model_search", "model_extract", "model_why")),
}


def plain(**values: Any) -> Settings:
    """Settings from these values and the pinned ones only."""
    return Settings(_env_file=None, **{**PINNED, **values})


@pytest.fixture
def server(monkeypatch: pytest.MonkeyPatch) -> None:
    """The server's own settings (what a reset goes back to) are the pinned ones."""
    monkeypatch.setattr(prefs, "get_settings", plain)


def sent(settings: Settings) -> dict[str, AITaskSettings]:
    return {task.key: ai_task_settings(settings, task) for task in TASKS}


# --- The rows (fast) -----------------------------------------------------------------------------


def test_every_kind_of_request_has_one_row_with_its_own_four_settings() -> None:
    assert [task.key for task in TASKS] == KEYS  # each project's rows, in the projects' order
    owned = [key for task in TASKS for key in task.own]
    assert len(owned) == len(set(owned)) == 4 * len(KEYS)
    assert {task.app for task in TASKS} == {"companies", "lead_finder"}


@pytest.mark.parametrize(
    ("settings"),
    [
        plain(),
        plain(claude_model=SONNET, model_prep=None, claude_effort="high", model_notes=OPUS),
        plain(claude_effort_research="low", claude_effort_discover="xhigh", model_why=HAIKU),
    ],
    ids=["defaults", "shared changed", "lead finder changed"],
)
def test_with_no_row_setting_changed_each_task_sends_what_it_sent_before(
    settings: Settings,
) -> None:
    """The model and the effort each call site sent before PLAN-V31, no thinking choice and no
    output limit: each blank row setting follows the shared one."""
    prep = settings.model_prep or settings.claude_model
    research = settings.claude_effort_research
    before = {
        "deal_review": (prep, settings.claude_effort),
        "prep_web": (prep, settings.claude_effort),
        "prep_script": (prep, settings.claude_effort),
        "meeting_form": (settings.model_meeting_form, "medium"),
        "call_notes": (settings.model_notes, "medium"),
        "assistant": (settings.model_notes, "low"),
        "account_news": (prep, settings.claude_effort),
        # PLAN-V35: new tasks, on their own model and effort from the start
        "weekly_report": (SONNET, "medium"),
        "first_calls": (SONNET, "low"),
        # PLAN-V41: new too. The summary and the tips start at medium, and the rest at low.
        "week_summary": (SONNET, "medium"),
        "promises": (SONNET, "low"),
        "thank_you": (SONNET, "low"),
        "day_plan": (SONNET, "low"),
        "weekly_fill": (SONNET, "low"),
        "team_summary": (SONNET, "low"),
        "call_tips": (SONNET, "medium"),
        "discover": (settings.model_for("discover"), settings.claude_effort_discover),
        "research": (settings.model_for("search"), research),
        "extract": (settings.model_for("extract"), research),
        "why": (settings.model_for("why"), research),
    }
    assert {
        key: AITaskSettings(model, effort, None, None) for key, (model, effort) in before.items()
    } == sent(settings)


@pytest.mark.parametrize("task", TASKS, ids=lambda task: task.key)
def test_each_row_changes_only_its_own_task(task: AITask) -> None:
    base = plain()
    before = sent(base)
    effort = "high" if before[task.key].effort != "high" else "low"
    sonnet = base.model_copy(
        update={
            task.model[0]: SONNET,
            task.effort[0]: effort,
            task.think_first: False,
            task.max_tokens: 20_000,
        }
    )
    after = sent(sonnet)
    assert after[task.key] == AITaskSettings(SONNET, effort, "between_tools", 20_000)
    assert {key: after[key] for key in KEYS if key != task.key} == {
        key: before[key] for key in KEYS if key != task.key
    }
    opus = sent(base.model_copy(update={task.model[0]: OPUS}))
    assert opus[task.key].model == OPUS
    assert {key: opus[key] for key in KEYS if key != task.key} == {
        key: before[key] for key in KEYS if key != task.key
    }


def test_think_first_off_turns_thinking_off_on_sonnet_only() -> None:
    off = plain(think_first_deal_review=False)
    assert ai_task_settings(off, DEAL_REVIEW).thinking == "between_tools"  # model_prep: Sonnet
    on_opus = plain(think_first_deal_review=False, model_deal_review=OPUS)
    assert ai_task_settings(on_opus, DEAL_REVIEW).thinking is None  # Opus always thinks
    assert ai_task_settings(plain(), DEAL_REVIEW).thinking is None
    # A run keeps the models it started with: Think first follows that one.
    research_off = plain(think_first_research=False, model_search=SONNET)
    assert ai_task_settings(research_off, RESEARCH).thinking == "between_tools"
    assert ai_task_settings(research_off, RESEARCH, model=OPUS).thinking is None


def test_think_first_off_limits_the_effort_to_high_or_below() -> None:
    wrong = plain(think_first_deal_review=False, effort_deal_review="xhigh")
    assert think_first_problems(wrong, TASKS, ["effort_deal_review"]) == [
        ("effort_deal_review", THINK_WORDS)
    ]
    changed = ["think_first_deal_review", "effort_deal_review"]
    assert [key for key, _ in think_first_problems(wrong, TASKS, changed)] == changed
    for effort in ("low", "medium", "high"):
        fine = plain(think_first_deal_review=False, effort_deal_review=effort)
        assert think_first_problems(fine, TASKS, changed) == []
    on_opus = wrong.model_copy(update={"model_deal_review": OPUS})  # Opus can't turn it off
    assert think_first_problems(on_opus, TASKS, changed) == []
    # Only the rows a change touches are checked, so an old mistake never blocks another change.
    assert think_first_problems(wrong, TASKS, ["run_cap_usd", "effort_why"]) == []
    # A shared setting touches every row that follows it; only the one with Think first off is
    # wrong.
    shared = plain(think_first_deal_review=False, claude_effort="max")
    assert think_first_problems(shared, TASKS, ["claude_effort"]) == [
        ("claude_effort", THINK_WORDS)
    ]


def test_a_wrong_row_stops_the_start() -> None:
    companies = SPECS[0]
    twin = replace(DEAL_REVIEW, key="deal_review_twin", name="Twin")  # reads the same settings
    with pytest.raises(RuntimeError, match="own"):
        tasks_of([replace(companies, ai_tasks=(DEAL_REVIEW, twin))])
    with pytest.raises(RuntimeError, match="share a key"):
        tasks_of([replace(companies, ai_tasks=(DEAL_REVIEW, DEAL_REVIEW))])
    blank_end = replace(DEAL_REVIEW, model=("model_deal_review", "model_prep"))
    with pytest.raises(RuntimeError, match="ends a list"):
        tasks_of([replace(companies, ai_tasks=(blank_end,))])
    unknown = replace(DEAL_REVIEW, effort=("effort_northwind", "claude_effort"))
    with pytest.raises(RuntimeError, match="isn't a setting"):
        tasks_of([replace(companies, ai_tasks=(unknown,))])
    elsewhere = replace(DEAL_REVIEW, app="lead_finder")
    with pytest.raises(RuntimeError, match="belongs to"):
        tasks_of([replace(companies, ai_tasks=(elsewhere,))])


class Answer(BaseModel):
    summary: str


class Recorder:
    """Keeps what each request was sent with."""

    def __init__(self) -> None:
        self.asked: list[dict[str, Any]] = []

    async def ask(self, **options: Any) -> Reply[Any]:
        self.asked.append(options)
        return Reply(
            model=options["model"],
            stop_reason="end_turn",
            parsed=Answer(summary="Northwind is growing"),
            text="",
            sources=(),
            queries=(),
            usage=Usage(),
            cost_usd=Decimal(0),
        )


async def test_why_now_gets_its_rows_think_first_and_output_limit_unless_it_names_its_own() -> None:
    """Why now's writer (the rules' own file) passes a model and an effort only: the row's Think
    first and output limit reach its request through `TaskClaude`."""
    recorder = Recorder()
    row = ai_task_settings(
        plain(model_why=SONNET, think_first_why=False, max_tokens_why=8_000, effort_why="low"), WHY
    )
    claude = TaskClaude(cast(Claude, recorder), row)
    await claude.ask(system="s", prompt="p", form=Answer, model=SONNET, effort="low")
    await claude.ask(system="s", prompt="p", form=Answer, max_tokens=4_000, thinking="adaptive")
    first, second = recorder.asked
    assert (first["model"], first["effort"], first["thinking"], first["max_tokens"]) == (
        SONNET,
        "low",
        "between_tools",
        8_000,
    )
    assert (second["model"], second["effort"], second["thinking"], second["max_tokens"]) == (
        SONNET,
        "low",
        "adaptive",
        4_000,
    )


# --- The usual time and the failures (database) --------------------------------------------------


def logged(step: str, ms: int | None, *, ok: bool = True, days_ago: float = 1) -> SearchLog:
    return SearchLog(
        app="lead_finder",
        step=step,
        model=SONNET,
        cost_usd=Decimal("0.02"),
        answer_ok=ok,
        stop_reason="end_turn" if ok else "max_tokens",
        duration_ms=ms,
        effort=None if ms is None else "medium",
        created_at=datetime.now(UTC) - timedelta(days=days_ago),
    )


@pytest.mark.integration
async def test_a_task_counts_each_of_its_steps_and_a_star_takes_every_step_that_starts_so(
    session: AsyncSession,
) -> None:
    session.add_all(
        [
            *(
                logged(f"search:{angle}", ms)
                for angle, ms in (("property", 10_000), ("people", 30_000))
            ),
            logged("search:money", 50_000, ok=False),
            logged("search:deep", 20_000),
            logged("search:dampeners", 40_000),
            logged("search:tenure", 60_000, days_ago=31),  # too old
            logged("searches", 1),  # not "search:"
            logged("extract", 5_000),
            logged("extract:extras:retry", 7_000, ok=False),
            logged("why", 2_000),
            logged("ai_check:deal_review", 9_000),  # the quality test's requests count nowhere
            logged("deal_review", None),
        ]
    )
    await session.commit()
    times = await task_times(
        session,
        {
            "research": ("search:*",),
            "extract": ("extract", "extract:*"),
            "why": ("why", "why:*"),
            "deal_review": ("deal_review",),
            "nothing": (),
        },
    )
    assert times == {
        "research": StepTimes("research", requests=5, timed=5, usual_ms=30_000, failures=1),
        "extract": StepTimes("extract", requests=2, timed=2, usual_ms=None, failures=1),
        "why": StepTimes("why", requests=1, timed=1, usual_ms=None, failures=0),
        "deal_review": StepTimes("deal_review", requests=1, timed=0, usual_ms=None, failures=0),
        "nothing": StepTimes("nothing", requests=0, timed=0, usual_ms=None, failures=0),
    }


# --- The routes (database) -----------------------------------------------------------------------


@asynccontextmanager
async def boss_browser(world: World) -> AsyncIterator[httpx.AsyncClient]:
    """A browser signed in as the Platform admin."""
    await make_platform_admin(world, email="boss@example.test", username="boss", name="Jo Sample")
    async with world.browser() as browser:
        assert (await sign_in(browser, login="boss")).status_code == 200
        yield browser


def rows_of(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {row["key"]: row for row in body["tasks"]}


def settings_only(row: dict[str, Any]) -> dict[str, Any]:
    """A row without its numbers from the log."""
    return {key: row[key] for key in ("model", "effort", "think_first", "output_limit")}


@pytest.mark.integration
async def test_the_rows_show_their_settings_defaults_and_the_last_30_days(
    world: World, session: AsyncSession, server: None
) -> None:
    session.add_all(
        [
            *(logged("deal_review", ms) for ms in (10_000, 20_000, 30_000, 40_000, 50_000)),
            logged("deal_review", 60_000, ok=False),
            logged("deal_review", 70_000, days_ago=45),  # too old
        ]
    )
    await session.commit()
    async with boss_browser(world) as browser:
        answer = await browser.get(API)
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert body["days"] == 30
    rows = rows_of(body)
    # Reporting's three AI helpers have rows too (PLAN-V35 T5-7), in a group of their own.
    reporting = ["what_changed", "ask_numbers", "leads_worked"]
    assert [key for key, row in rows.items() if row["group"] == "Reporting"] == reporting
    assert (rows["ask_numbers"]["model"]["value"], rows["ask_numbers"]["effort"]["value"]) == (
        HAIKU,
        "low",
    )
    # Calendar's one row: sorting the answer to "How did it go?" (PLAN-V35 T6-8).
    assert [key for key, row in rows.items() if row["group"] == "Calendar"] == [CALENDAR_KEY]
    # The Strategy meeting's ten rows (PLAN-V38 choice 43), in its own group and order.
    strategy = [task.key for task in STRATEGY_TASKS]
    assert [key for key, row in rows.items() if row["group"] == "Strategy meeting"] == strategy
    assert sorted(rows) == sorted([*KEYS, *reporting, FINANCE_KEY, CALENDAR_KEY, *strategy])
    # Each project's rows in its own order, the projects as the server lists them
    first = KEYS.index("discover")  # the Lead Finder's first, after all of Companies'
    assert [key for key, row in rows.items() if row["group"] == "Companies"] == KEYS[:first]
    assert [key for key, row in rows.items() if row["group"] == "Lead Finder"] == KEYS[first:]
    # Finance's one row: Card coding's suggested codes (PLAN-V35 T3-3), on Sonnet at low effort
    assert [key for key, row in rows.items() if row["group"] == "Finance"] == [FINANCE_KEY]
    coding = rows[FINANCE_KEY]
    assert (coding["name"], coding["steps"]) == ("Card coding", ["card_coding"])
    assert (coding["model"]["value"], coding["effort"]["value"]) == (SONNET, "low")
    assert coding["model"]["setting"] == "model_card_coding"
    review = rows["deal_review"]
    assert (review["name"], review["group"], review["steps"]) == (
        "Deal review",
        "Companies",
        ["deal_review"],
    )
    assert review["model"] == {
        "value": SONNET,
        "default": SONNET,
        "setting": "model_deal_review",
        "choices": list(MODEL_CHOICES),
    }
    assert review["effort"] == {
        "value": "medium",
        "default": "medium",
        "setting": "effort_deal_review",
        "choices": list(EFFORT_CHOICES),
    }
    assert review["think_first"] == {
        "value": True,
        "shown": True,
        "setting": "think_first_deal_review",
        "efforts_when_off": ["low", "medium", "high"],
    }
    assert review["output_limit"] == {
        "value": 32_000,
        "follows_effort": True,
        "setting": "max_tokens_deal_review",
        "min": 1_000,
        "max": 128_000,
    }
    assert (review["usual_ms"], review["requests"], review["failures"]) == (35_000, 6, 1)
    assert review["overridden"] is False
    discover = rows["discover"]
    assert (discover["group"], discover["steps"]) == ("Lead Finder", ["discover", "rivals"])
    assert (discover["model"]["value"], discover["think_first"]["shown"]) == (OPUS, False)
    assert (discover["usual_ms"], discover["requests"], discover["failures"]) == (None, 0, 0)


@pytest.mark.integration
async def test_a_change_to_one_row_changes_no_other_and_reset_puts_only_it_back(
    world: World, server: None
) -> None:
    async with boss_browser(world) as browser:
        before = rows_of((await browser.get(API)).json())
        changed = await browser.patch(
            "/api/v1/settings",
            json={
                "values": {
                    "model_deal_review": OPUS,
                    "effort_deal_review": "high",
                    "max_tokens_deal_review": 20_000,
                    "effort_why": "low",
                }
            },
        )
        assert changed.status_code == 200, changed.text
        after = rows_of((await browser.get(API)).json())
        review = after["deal_review"]
        assert (review["model"]["value"], review["model"]["default"]) == (OPUS, SONNET)
        assert (review["effort"]["value"], review["effort"]["default"]) == ("high", "medium")
        assert review["output_limit"]["value"] == 20_000
        assert review["output_limit"]["follows_effort"] is False
        assert review["think_first"]["shown"] is False  # Opus can't turn thinking off
        assert review["overridden"] is True
        assert after["why"]["effort"]["value"] == "low" and after["why"]["overridden"] is True
        untouched = [key for key in KEYS if key not in ("deal_review", "why")]
        assert {key: settings_only(after[key]) for key in untouched} == {
            key: settings_only(before[key]) for key in untouched
        }

        reset = await browser.post(f"{API}/deal_review/reset")
        assert reset.status_code == 200, reset.text
        assert settings_only(reset.json()) == settings_only(before["deal_review"])
        assert reset.json()["overridden"] is False
        again = rows_of((await browser.get(API)).json())
        assert again["why"]["effort"]["value"] == "low"  # another row's change stays
        page = {
            field["key"]: field
            for field in (await browser.get("/api/v1/settings")).json()["fields"]
        }
        assert page["effort_why"]["overridden"] is True
        assert page["model_deal_review"]["overridden"] is False

        unknown = await browser.post(f"{API}/northwind/reset")
        assert unknown.status_code == 404
        assert unknown.json()["code"] == "ai_task_not_found"
        assert unknown.json()["title"] == "No such AI task"


@pytest.mark.integration
async def test_think_first_off_on_sonnet_refuses_extra_high_and_max_in_plain_words(
    world: World, server: None
) -> None:
    async with boss_browser(world) as browser:
        refused = await browser.patch(
            "/api/v1/settings",
            json={"values": {"think_first_deal_review": False, "effort_deal_review": "xhigh"}},
        )
        assert refused.status_code == 422, refused.text
        errors = {error["field"]: error["message"] for error in refused.json()["errors"]}
        assert errors == {
            "body.values.think_first_deal_review": THINK_WORDS,
            "body.values.effort_deal_review": THINK_WORDS,
        }
        row = rows_of((await browser.get(API)).json())["deal_review"]
        assert (row["think_first"]["value"], row["effort"]["value"]) == (True, "medium")

        fine = await browser.patch(
            "/api/v1/settings",
            json={"values": {"think_first_deal_review": False, "effort_deal_review": "high"}},
        )
        assert fine.status_code == 200, fine.text
        row = rows_of((await browser.get(API)).json())["deal_review"]
        assert row["effort"]["choices"] == ["low", "medium", "high"]
        assert row["think_first"] == {
            "value": False,
            "shown": True,
            "setting": "think_first_deal_review",
            "efforts_when_off": ["low", "medium", "high"],
        }
        higher = await browser.patch(
            "/api/v1/settings", json={"values": {"effort_deal_review": "max"}}
        )
        assert higher.status_code == 422

        # On Opus, Think first left off does nothing, so any effort is fine; but putting the
        # model back to Sonnet would leave the row wrong, so that reset is refused too.
        opus = await browser.patch(
            "/api/v1/settings",
            json={"values": {"model_deal_review": OPUS, "effort_deal_review": "xhigh"}},
        )
        assert opus.status_code == 200, opus.text
        back = await browser.delete("/api/v1/settings/model_deal_review")
        assert back.status_code == 422, back.text
        assert [error["field"] for error in back.json()["errors"]] == [
            "body.values.model_deal_review"
        ]
        row = rows_of((await browser.get(API)).json())["deal_review"]
        assert row["model"]["value"] == OPUS


@pytest.mark.integration
async def test_only_the_platform_admin_reads_changes_or_resets_a_row(
    world: World, server: None
) -> None:
    await make_account(world, email="mid@example.test", username="mid", name="Sam Sample")
    change = {"values": {"effort_deal_review": "low"}}
    async with world.browser() as nobody:
        assert (await nobody.get(API)).status_code == 401
        assert (await nobody.post(f"{API}/deal_review/reset")).status_code == 401
        assert (await nobody.patch("/api/v1/settings", json=change)).status_code == 401
    async with world.browser() as admin:
        assert (await sign_in(admin, login="mid")).status_code == 200
        for answer in (
            await admin.get(API),
            await admin.post(f"{API}/deal_review/reset"),
            await admin.patch("/api/v1/settings", json=change),  # a row changes here
            await admin.delete("/api/v1/settings/effort_deal_review"),
        ):
            assert answer.status_code == 403
            assert answer.json()["code"] == "platform_admin_only"
    async with boss_browser(world) as boss:
        assert (await boss.get(API)).status_code == 200
        assert (await boss.patch("/api/v1/settings", json=change)).status_code == 200
        assert (await boss.post(f"{API}/deal_review/reset")).status_code == 200
