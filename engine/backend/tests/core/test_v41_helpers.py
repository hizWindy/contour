"""PLAN-V41 T1-5: the seven AI helpers of a rep's own week, and the six plain settings.

Every helper starts off, on Claude Sonnet 5.5, with its own limit for one day ("What it costs")
and its own effort. Admin → Settings shows the seven switches off, and Admin's AI tasks has a row
for each. Three of them can be started by a person, so only those three are AI work in the top bar.
"""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, get_args

import httpx
import pytest
from pydantic import ValidationError

from apps.companies.activity import SPEND_KINDS
from apps.companies.ai_tasks import REP_TASKS
from core.ai_notes import HELPERS, may_ask
from core.ai_tasks import ai_task_settings
from core.ai_work import AiKind
from core.config import EDITABLE_KEYS, REP_AI_TASKS, Settings, clamp_to_ceilings
from core.prefs.service import TEXT, effective_settings
from tests.core.auth_world import World, make_platform_admin, sign_in

SETTINGS = "/api/v1/settings"
SONNET = "claude-sonnet-5-5"
NOW = datetime(2027, 1, 5, 2, 0, tzinfo=UTC)  # 1 pm on Tuesday 5 Jan in Melbourne

# The plan's "What it costs" (US$ a day, to start) and T1-5's effort for each.
STARTS = {
    "week_summary": ("1", "medium"),
    "promises": ("1", "low"),
    "thank_you": ("0.50", "low"),
    "day_plan": ("1", "low"),
    "weekly_fill": ("0.50", "low"),
    "team_summary": ("0.50", "low"),
    "call_tips": ("0.50", "medium"),
}
# Choices 31 and 37: (to start, the least, the most).
PLAIN = {
    "try_again_days": (14, 1, 60),
    "try_again_most": (6, 1, 20),
    "try_again_gap_hours": (24, 1, 168),
    "plan_call_minutes": (10, 5, 120),
    "plan_email_minutes": (15, 5, 120),
    "plan_task_minutes": (30, 5, 240),
}
PARTS = (
    "ai_{}_enabled",
    "ai_{}_cap_usd",
    "model_{}",
    "effort_{}",
    "think_first_{}",
    "max_tokens_{}",
)


def plain(**values: Any) -> Settings:
    return Settings(_env_file=None, **values)


# --- The settings (fast) -------------------------------------------------------------------------


def test_the_seven_are_the_plans_seven_everywhere() -> None:
    assert set(REP_AI_TASKS) == set(STARTS)
    assert tuple(task.key for task in REP_TASKS) == REP_AI_TASKS
    assert set(REP_AI_TASKS) <= set(HELPERS)


@pytest.mark.parametrize("key", STARTS)
def test_each_starts_off_with_the_plans_limit_and_effort(key: str) -> None:
    settings = plain()
    cap, effort = STARTS[key]
    helper = next(helper for helper in HELPERS.values() if helper.key == key)
    assert getattr(settings, helper.switch) is False
    assert getattr(settings, helper.cap) == Decimal(cap)
    assert (helper.app, helper.steps) == ("companies", (key,))
    task = next(task for task in REP_TASKS if task.key == key)
    row = ai_task_settings(settings, task)
    assert (row.model, row.effort) == (SONNET, effort)
    assert (row.thinking, row.max_tokens) == (None, None)  # Think first on, no limit of its own
    for part in PARTS:
        assert part.format(key) in EDITABLE_KEYS


@pytest.mark.parametrize("key", PLAIN)
def test_each_plain_setting_has_a_start_and_a_range(key: str) -> None:
    start, low, high = PLAIN[key]
    assert getattr(plain(), key) == start
    assert key in EDITABLE_KEYS
    for allowed in (low, high):
        assert getattr(plain(**{key: allowed}), key) == allowed
    for refused in (low - 1, high + 1):
        with pytest.raises(ValidationError):
            plain(**{key: refused})


def test_a_helpers_limit_is_never_above_the_servers_own_daily_limit() -> None:
    raised = {f"ai_{key}_cap_usd": "5" for key in STARTS}
    clamped = clamp_to_ceilings(plain(hard_daily_cap_usd="2", daily_cap_usd="2", **raised))
    for cap in raised:
        assert getattr(clamped, cap) == Decimal("2")


def test_the_words_say_what_each_does_what_it_costs_and_what_shows_when_it_is_off() -> None:
    for key, (cap, _) in STARTS.items():
        label, does = TEXT[f"ai_{key}_enabled"]
        assert "AI" in label
        assert "(estimate)" in does and "Off: " in does
        _, limit = TEXT[f"ai_{key}_cap_usd"]
        assert f"US${cap} to start, TBC." in limit
    for key in (*PLAIN, *(part.format(task) for task in STARTS for part in PARTS)):
        for words in TEXT[key]:
            assert "_" not in words, f"{key} shows a setting's name: {words}"


@pytest.mark.parametrize("key", ["week_summary", "promises", "thank_you", "weekly_fill"])
def test_a_switch_says_that_notes_go_to_claude(key: str) -> None:
    """Whoever turns it on knows what Claude reads (T2-11)."""
    on, _off = TEXT[f"ai_{key}_enabled"][1].split("Off: ")
    assert "notes" in on
    if key == "week_summary":
        assert "the notes of the last meeting and the last 3 calls with each company" in on


def test_a_person_can_start_three_of_them() -> None:
    """The other four run in a job or after something a person sends, so nobody waits for them."""
    kinds = set(get_args(AiKind))
    assert set(REP_AI_TASKS) & kinds == {"week_summary", "thank_you", "day_plan"}


def test_each_ones_spending_has_its_own_name_in_activity() -> None:
    assert [SPEND_KINDS[key] for key in REP_AI_TASKS] == [task.name for task in REP_TASKS]


# --- Admin → Settings and AI tasks (database) ----------------------------------------------------


def by_key(answer: httpx.Response) -> dict[str, dict[str, Any]]:
    assert answer.status_code == 200, answer.text
    return {field["key"]: field for field in answer.json()["fields"]}


@pytest.mark.integration
async def test_admin_settings_shows_the_seven_switches_all_off(world: World) -> None:
    await make_platform_admin(world)
    async with world.browser() as admin:
        assert (await sign_in(admin)).status_code == 200
        fields = by_key(await admin.get(SETTINGS))
        for key, (cap, _) in STARTS.items():
            switch, limit = fields[f"ai_{key}_enabled"], fields[f"ai_{key}_cap_usd"]
            assert (switch["type"], switch["value"], switch["editable"]) == ("bool", False, True)
            assert Decimal(limit["value"]) == Decimal(cap)
        for key, (start, low, high) in PLAIN.items():
            field = fields[key]
            assert (field["value"], field["min"], field["max"]) == (start, low, high)

        tasks = (await admin.get("/api/v1/ai/tasks")).json()
        rows = {row["key"]: row for row in tasks["tasks"]}
        assert [(rows[key]["effort"]["value"], rows[key]["model"]["value"]) for key in STARTS] == [
            (effort, SONNET) for _, effort in STARTS.values()
        ]
        assert {rows[key]["group"] for key in STARTS} == {"Companies"}


@pytest.mark.integration
async def test_switching_one_on_opens_only_its_own_gate(world: World) -> None:
    await make_platform_admin(world)
    async with world.browser() as admin:
        assert (await sign_in(admin)).status_code == 200
        body = {"values": {"ai_week_summary_enabled": True}}
        changed = by_key(await admin.patch(SETTINGS, json=body))
    assert changed["ai_week_summary_enabled"]["value"] is True
    async with world.factory() as db:
        settings = await effective_settings(db)
        gates = {
            helper.key: (await may_ask(db, settings, helper.key, now=NOW)).code
            for helper in HELPERS.values()
            if helper.key in STARTS
        }
    assert gates == {key: "ok" if key == "week_summary" else "off" for key in STARTS}
