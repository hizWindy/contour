""" "How many first meetings have we booked?" (PLAN-V35 T5-5): the Assistant's `ask_numbers`.

- the Assistant only sorts the words into `ask_numbers`; Reporting answers through core's hook,
  with the asker's own Reporting ticks, and its answer is the card's `numbers` and read-back;
- someone without the Sales pipeline tick gets no Sales number this way either;
- a question off the list, and the helper switched off, come back in plain words on the same
  card, never as an error;
- the prompt lists the action (its version, `assistant-7`, has since been raised by the next
  action: `test_assistant_bookings.py` pins the one in use).

Every name is made up, and both Claudes are fakes: no request leaves the test.
"""

from collections.abc import Iterator
from typing import Any

import pytest

from apps.companies.assistant import PROMPT_VERSION, Assistant
from apps.companies.assistant_form import SYSTEM, CommandAnswer
from apps.companies.assistant_schemas import AssistantCommand
from apps.dashboards.ask import NumbersPick
from core.api.deps import settings_dependency
from core.claude.forms import form_size
from tests.companies.test_assistant_api import (
    COMPANIES,
    NOT_REAL_KEY,
    CommandClaude,
    ask,
    rep,
    said,
)
from tests.companies.test_call_notes_api import notes_settings
from tests.core.auth_world import World
from tests.dashboards.ai_fakes import FakeClaude, use_claude
from tests.dashboards.samples import NOW
from tests.dashboards.test_api import a_bd_week

WITH_BD = (*COMPANIES, "dashboards.bd")
QUESTION = "How many calls have we made?"


def test_the_prompt_knows_the_action_and_the_form_stays_small() -> None:
    assert int(PROMPT_VERSION.removeprefix("assistant-")) >= 7  # raised to 7 for this action
    assert "- ask_numbers: a question about the team's or the rep's own numbers" in SYSTEM
    assert "Never answer it yourself." in SYSTEM
    size = form_size(CommandAnswer)
    assert size.within_limits, size
    assert (size.union_fields, size.optional_fields) == (0, 0)
    # The website's types leave the new field optional, as the other late ones are.
    schema = AssistantCommand.model_json_schema()
    assert "numbers" in schema["properties"] and "numbers" not in schema["required"]


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    chosen: dict[str, Any] = {
        "call_notes_ai_enabled": True,
        "anthropic_api_key": NOT_REAL_KEY,
        "ai_ask_numbers_enabled": True,
        "bd_team_name": "Sample BD",  # as `a_bd_week` names it: Jo and Sam
    }
    world.app.dependency_overrides[settings_dependency] = lambda: notes_settings(**chosen)
    yield chosen


@pytest.fixture
def claude(world: World) -> CommandClaude:
    """The Assistant's own Claude: it sorts every command into `ask_numbers`."""
    made = CommandClaude()
    world.app.state.assistant = Assistant(claude=lambda: made)
    return made


@pytest.fixture
def picker(world: World) -> Iterator[FakeClaude]:
    """Reporting's Claude: it picks the question."""
    yield from use_claude(world)


@pytest.mark.integration
async def test_a_question_about_numbers_is_answered_by_reporting_on_the_card(
    world: World, settings: dict[str, Any], claude: CommandClaude, picker: FakeClaude
) -> None:
    world.clock.now = NOW
    await a_bd_week(world)
    claude.replies = [said("ask_numbers"), said("ask_numbers")]
    async with rep(world, features=WITH_BD) as client:
        answer = await ask(client, QUESTION)
        assert answer["action"] == "ask_numbers"
        numbers = answer["numbers"]
        assert (numbers["status"], numbers["question"], numbers["ai_picked"]) == (
            "answered",
            "bd.calls_made",
            False,  # the list's own words: Reporting's Claude isn't asked
        )
        assert numbers["value_text"] == "3"
        assert (
            answer["read_back"]
            == numbers["text"]
            == ("Calls made: 3. Last 7 days, for the whole team.")
        )
        assert (answer["unsure"], answer["company"], answer["task"]) == (None, None, None)
        assert picker.asked == []
        # Other words: Reporting's own Claude picks the question, and code counts.
        picker.answers[NumbersPick] = NumbersPick(
            question="bd.first_meetings", scope="team", when="now"
        )
        spoken = await ask(client, "did we book many meetings? ring 0412 345 678")
        assert spoken["numbers"]["question"] == "bd.first_meetings"
        assert spoken["numbers"]["ai_picked"] is True
        (request,) = picker.of(NumbersPick)
        assert "0412" not in request["prompt"]  # blanked before any Claude saw it
        assert "sales." not in request["prompt"]  # only this person's reports


@pytest.mark.integration
async def test_without_the_sales_tick_the_assistant_gives_no_sales_number(
    world: World, settings: dict[str, Any], claude: CommandClaude, picker: FakeClaude
) -> None:
    world.clock.now = NOW
    await a_bd_week(world)
    claude.replies = [said("ask_numbers")]
    picker.answers[NumbersPick] = NumbersPick(question="sales.win_rate", scope="team", when="now")
    async with rep(world, features=WITH_BD) as client:
        answer = await ask(client, "What is our win rate?")
    assert answer["action"] == "ask_numbers"
    numbers = answer["numbers"]
    assert (numbers["status"], numbers["value_text"]) == ("not_on_list", None)
    assert answer["read_back"].startswith("I can't answer that yet")
    assert answer["unsure"] == (
        "I can answer questions like: Are we booking enough first meetings, and where do leads "
        "stall? How many first meetings have we booked? How many calls have we made?"
    )
    assert all(question["key"].startswith("bd.") for question in numbers["can_answer"])


@pytest.mark.integration
async def test_switched_off_or_with_no_reporting_tick_the_card_says_so_in_plain_words(
    world: World, settings: dict[str, Any], claude: CommandClaude, picker: FakeClaude
) -> None:
    world.clock.now = NOW
    claude.replies = [said("ask_numbers"), said("ask_numbers"), said("unknown")]
    async with rep(world) as client:  # the Companies ticks only
        none = await ask(client, QUESTION)
        assert (none["action"], none["numbers"]["status"]) == ("ask_numbers", "no_access")
        assert none["read_back"].startswith("You don't have a report in Reporting yet")
        assert none["numbers"]["can_answer"] == [] and none["unsure"] is None
        settings["ai_ask_numbers_enabled"] = False
        off = await ask(client, QUESTION)
        assert off["numbers"]["status"] == "no_access"  # their ticks come first
        # What the Assistant says it can do names numbers only for someone with a Reporting tick.
        unknown = await ask(client, "Book me a holiday")
        assert "numbers" not in unknown["read_back"]
    async with rep(world, "lee", features=WITH_BD) as client:
        claude.replies = [said("ask_numbers"), said("unknown")]
        off = await ask(client, QUESTION)
        assert (off["action"], off["numbers"]["status"]) == ("ask_numbers", "off")
        assert off["read_back"] == (
            "Ask your numbers is switched off. An admin can switch it on in Admin, Settings."
        )
        unknown = await ask(client, "Book me a holiday")
        assert "answer a question about your numbers" in unknown["read_back"]
    assert picker.asked == []
