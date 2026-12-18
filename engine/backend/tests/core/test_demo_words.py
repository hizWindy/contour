"""What the demo site says where live would send someone to a key (PLAN-V39 T3-2).

The demo holds no key and no login, on purpose. So nothing on a screen there may tell a person
to add one:

- Admin's Health tab says what stands in for each outside service, with nothing to do next,
  and never runs that service's check. The rows about our own parts are checked as on live;
- an AI feature with no stand-in says plainly that it isn't part of the demo. On live each keeps
  its own words, unchanged.

No database.
"""

import re
from collections.abc import Callable
from typing import Any, cast

import pytest
from fastapi import FastAPI

from apps.companies import assistant, meeting_form, prep
from core.claude.client import ClaudeUnavailable
from core.config import Settings, get_settings
from core.health import checks
from tests.core.test_health_checks import NOW

# The systems outside this backend: on the demo each is a stand-in or off.
OUTSIDE = (
    "claude",
    "hubspot",
    "signalhire",
    "coresignal",
    "email",
    "outlook",
    "property_daily",
    "arealytics",
)
OURS = ("database", "runs", "schedules", "api")
# Words that would send a person to a key, a login, a file or a setting.
SENDS_TO_A_KEY = re.compile(
    r"\bAdd\b|\.env|_KEY\b|_PASSWORD\b|\bset up\b|\bset it up\b|an admin|restart", re.IGNORECASE
)


def context(settings: Settings) -> checks.Context:
    return checks.Context(app=FastAPI(), settings=settings, sessions=cast(Any, None), now=NOW)


@pytest.fixture
def demo_settings(server_env: Callable[..., None]) -> Settings:
    server_env(DEMO_MODE="true", ANTHROPIC_API_KEY="")
    return get_settings()


async def test_on_the_demo_the_health_tab_says_what_stands_in_and_asks_for_no_key(
    demo_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def never(*args: Any, **more: Any) -> Any:
        raise AssertionError("an outside service's check ran on the demo site")

    for name in ("check_claude", "check_hubspot", "check_signalhire", "check_coresignal"):
        monkeypatch.setattr(checks, name, never)
    for name in ("check_email", "check_outlook", "check_property_daily", "check_arealytics"):
        monkeypatch.setattr(checks, name, never)

    listed = checks.all_checks(context(demo_settings))
    assert [check.id for check in listed] == [
        check.id for check in checks.every_check(context(demo_settings))
    ]
    assert {check.id for check in listed} == {*OUTSIDE, *OURS}
    assert set(checks.DEMO_FINDINGS) == set(OUTSIDE)
    for check in listed:
        if check.id not in OUTSIDE:
            continue
        found = await check.run()
        assert found.state in ("ok", "off")  # never a problem, never "not set up"
        assert found.next_step is None  # nothing to do
        assert not SENDS_TO_A_KEY.search(found.sentence), found.sentence
        assert "demo" in found.sentence
    states = {check.id: (await check.run()).state for check in listed if check.id in OUTSIDE}
    assert {name for name, state in states.items() if state == "ok"} == {
        "claude",
        "hubspot",
        "outlook",
    }


def test_on_the_demo_our_own_parts_are_checked_as_on_live(demo_settings: Settings) -> None:
    ours = context(demo_settings)
    live = {check.id: check for check in checks.every_check(ours)}
    for check in checks.all_checks(ours):
        if check.id in OURS:
            assert check.name == live[check.id].name
            assert check.run.__code__ is live[check.id].run.__code__  # the same check, untouched


def test_on_live_the_health_tab_runs_every_check_itself() -> None:
    live = context(Settings(_env_file=None))
    assert live.settings.demo_mode is False
    listed = checks.all_checks(live)
    assert [check.id for check in listed] == [check.id for check in checks.every_check(live)]
    for check, own in zip(listed, checks.every_check(live), strict=True):
        assert check.run.__code__ is own.run.__code__  # no stand-in words on live


def no_claude() -> ClaudeUnavailable:
    return ClaudeUnavailable("Claude isn't set up yet", "An admin needs to add the Claude key.")


def test_on_live_a_feature_with_no_claude_keeps_its_own_words() -> None:
    assert get_settings().demo_mode is False
    assert prep.claude_words(no_claude()) == ("claude_setup", prep.CLAUDE_SETUP)
    assert meeting_form.claude_words(no_claude()) == ("claude_setup", meeting_form.CLAUDE_SETUP)
    told = assistant.assistant_off(notes_on=True)
    assert (told.status, told.code) == (409, "assistant_off")
    assert told.detail is not None and "ask an admin to switch it on" in told.detail


def test_on_the_demo_a_feature_with_no_stand_in_says_it_isnt_part_of_the_demo(
    demo_settings: Settings,
) -> None:
    said = [
        prep.claude_words(no_claude()),
        meeting_form.claude_words(no_claude()),
    ]
    assert said == [
        ("claude_setup", "Writing a call script isn't part of the demo. The facts still show."),
        (
            "claude_setup",
            "The summaries weren't written: AI's draft isn't part of the demo. "
            "Write them yourself.",
        ),
    ]
    told = assistant.assistant_off(notes_on=True)
    # The same status and code as on live, so the website opens Log call as it does there.
    assert (told.status, told.code) == (409, "assistant_off")
    assert told.detail == "Reading a command isn't part of the demo. Log the call by hand instead."
    for words in (said[0][1], said[1][1], told.detail):
        assert not re.search(r"\bkey\b|\badmin\b|set up", words, re.IGNORECASE), words
        assert "part of the demo" in words
    # The switch that is simply off says so, as on live: that is true on the demo too.
    off = assistant.assistant_off(notes_on=False)
    assert off.detail is not None and off.detail.startswith("Call notes and the Assistant are")
