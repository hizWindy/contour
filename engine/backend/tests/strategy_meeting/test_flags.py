"""AI task 2, the question to ask (PLAN-V38 T2-4, choices 14 and 43), with a made-up Claude: the
card has code's reasons with the switch off, AI's question with it on, a question with a number
we don't have is thrown out, a card is asked again only when its facts change, and opening the
page makes no AI request. No request leaves the test. Made-up names only (Northwind, Jo Sample).
"""

import re
import uuid
from collections.abc import Callable, Iterator
from datetime import date
from types import SimpleNamespace
from typing import Any, cast

import pytest
from fastapi import FastAPI
from sqlalchemy import update

from apps.strategy_meeting import flags
from apps.strategy_meeting.app import APP
from apps.strategy_meeting.flags import QuestionItem, QuestionsAnswer, QuestionView
from apps.strategy_meeting.rules import Reason
from apps.strategy_meeting.synced import after_copy
from apps.strategy_meeting.tables import Project, WrittenAhead
from core.api.deps import claude_dependency
from core.claude.client import ClaudeError, claude_holder
from core.claude.forms import form_size
from core.hubspot.connection import after_sync
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from core.hubspot.sync import SyncOut
from core.searches.models import SearchLog
from tests.core.auth_world import World, all_rows
from tests.dashboards.ai_fakes import FakeClaude, set_settings, use_claude
from tests.strategy_meeting.helpers import API, as_person
from tests.strategy_meeting.key_world import NOW, key_list

PROJECTS = f"{API}/projects"
GOOD = "What is the new contract date?"


@pytest.fixture
def claude(world: World) -> Iterator[FakeClaude]:
    yield from use_claude(world)


def ask(*questions: str) -> Callable[[str], QuestionsAnswer]:
    """Claude's answer: the first question for card c1, the next for c2, and the last for the
    rest."""

    def answer(prompt: str) -> QuestionsAnswer:
        ids = re.findall(r'"id": "(c\d+)"', prompt)
        return QuestionsAnswer(
            questions=[
                QuestionItem(id=card_id, question=questions[min(n, len(questions) - 1)])
                for n, card_id in enumerate(ids)
            ]
        )

    return answer


async def copied(world: World, fake: FakeClaude) -> None:
    """What runs after a HubSpot copy, with the made-up Claude."""
    async with world.factory() as db:
        await after_copy(db, now=NOW, claude=lambda: fake)


async def cards_of(world: World, login: str = "jo.sample") -> list[dict[str, Any]]:
    async with as_person(world, login) as browser:
        answer = await browser.get(PROJECTS)
    assert answer.status_code == 200, answer.text
    found: list[dict[str, Any]] = answer.json()["cards"]
    return found


@pytest.mark.integration
async def test_with_the_switch_off_a_card_has_codes_reasons_alone(
    world: World, claude: FakeClaude
) -> None:
    await key_list(world)
    claude.answers[QuestionsAnswer] = ask(GOOD)
    await copied(world, claude)
    assert claude.asked == []
    assert await all_rows(world, WrittenAhead) == []
    cards = await cards_of(world)
    assert len(cards) == 4 and all(card["question"] is None for card in cards)
    assert cards[0]["reasons"][0]["words"] == "Contract by passed 12 days ago."


@pytest.mark.integration
async def test_with_it_on_ai_adds_the_question_once_for_each_change(
    world: World, claude: FakeClaude
) -> None:
    await key_list(world)
    await set_settings(world, ai_strategy_question_enabled=True)
    claude.answers[QuestionsAnswer] = ask(GOOD)
    await copied(world, claude)
    assert len(claude.asked) == 1  # one request for all the cards
    request = claude.asked[0]
    assert request["model"] == "claude-sonnet-5-5"
    assert len(re.findall(r'"id": "c\d+"', request["prompt"])) == 4
    assert "<today>Thursday 17 December 2026</today>" in request["prompt"]
    assert "Saturday 5 December 2026" in request["prompt"]  # a day, never "12 days ago"
    assert "Northwind" not in request["prompt"]  # no HubSpot names while they may not go
    assert "Send the handover pack" not in request["prompt"]
    cards = await cards_of(world)
    assert [card["question"] for card in cards] == [GOOD] * 4
    rows = await all_rows(world, WrittenAhead)
    assert {(row.kind, row.status, row.ai_written) for row in rows} == {("question", "ready", True)}
    assert all(row.facts_key and len(row.facts_key) == 64 for row in rows)
    assert all("company" not in row.facts and row.code_lines for row in rows)
    logged = [(row.app, row.step) for row in await all_rows(world, SearchLog)]
    assert logged == [("strategy_meeting", "strategy_question")]

    await copied(world, claude)  # nothing changed: nothing is asked
    assert len(claude.asked) == 1

    async with world.factory() as db:  # one card's facts change: only it is asked again
        await db.execute(
            update(HubSpotDeal)
            .where(HubSpotDeal.hubspot_deal_id == "10")
            .values(close_date=date(2026, 12, 8))
        )
        await db.commit()
    claude.answers[QuestionsAnswer] = ask("Is the contract still coming?")
    await copied(world, claude)
    assert len(claude.asked) == 2
    assert re.findall(r'"id": "(c\d+)"', claude.asked[1]["prompt"]) == ["c1"]
    assert "Tuesday 8 December 2026" in claude.asked[1]["prompt"]
    cards = await cards_of(world)
    assert [card["question"] for card in cards] == ["Is the contract still coming?"] + [GOOD] * 3

    await set_settings(world, ai_strategy_question_enabled=False)
    assert all(card["question"] is None for card in await cards_of(world))  # code's alone


@pytest.mark.integration
async def test_a_question_with_a_number_we_dont_have_is_thrown_out(
    world: World, claude: FakeClaude
) -> None:
    await key_list(world)
    await set_settings(world, ai_strategy_question_enabled=True)
    claude.answers[QuestionsAnswer] = ask(
        "Can they still sign by 20 December?",  # not one of the card's days
        "Who chases the action due 10 December?",  # the late action's own day
        "Is it still live",  # not a question
        GOOD,
    )
    await copied(world, claude)
    cards = await cards_of(world)
    assert [card["question"] for card in cards] == [
        None,
        "Who chases the action due 10 December?",
        None,
        GOOD,
    ]
    rows = {str(row.project_id): row for row in await all_rows(world, WrittenAhead)}
    thrown = [rows[card["project_id"]] for card in cards if card["question"] is None]
    assert len(thrown) == 2
    assert all(row.status == "ready" and row.lines is None for row in thrown)
    assert all(row.error == flags.NOTHING_KEPT and not row.ai_written for row in thrown)


@pytest.mark.integration
async def test_a_failed_request_is_asked_again_at_the_next_copy(
    world: World, claude: FakeClaude
) -> None:
    await key_list(world)
    await set_settings(world, ai_strategy_question_enabled=True)
    claude.answers[QuestionsAnswer] = ClaudeError("Claude is busy", "Try again soon.")
    await copied(world, claude)
    rows = await all_rows(world, WrittenAhead)
    assert {(row.status, row.error) for row in rows} == {("failed", flags.CLAUDE_FAILED)}
    assert all(card["question"] is None for card in await cards_of(world))
    claude.answers[QuestionsAnswer] = ask(GOOD)
    await copied(world, claude)
    assert len(claude.asked) == 2
    assert [card["question"] for card in await cards_of(world)] == [GOOD] * 4


@pytest.mark.integration
async def test_opening_the_page_makes_no_ai_request(
    world: World, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    await key_list(world)
    await set_settings(world, ai_strategy_question_enabled=True)
    claude.answers[QuestionsAnswer] = ask(GOOD)
    await copied(world, claude)

    def no_claude(*_: Any) -> Any:
        raise AssertionError("the page never asks Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    world.app.dependency_overrides[claude_dependency] = no_claude
    world.app.state.claude_provider = no_claude
    assert [card["question"] for card in await cards_of(world, "chair")] == [GOOD] * 4
    async with as_person(world, "chair") as browser:
        project_id = (await cards_of(world, "chair"))[0]["project_id"]
        panel = (await browser.get(f"{PROJECTS}/{project_id}")).json()
    assert panel["card"]["question"] == GOOD
    assert len(claude.asked) == 1


@pytest.mark.integration
async def test_each_hubspot_copy_runs_it_and_keeps_the_names(
    world: World, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    listed = await key_list(world)
    await set_settings(world, ai_strategy_question_enabled=True)
    claude.answers[QuestionsAnswer] = ask(GOOD)
    monkeypatch.setattr(claude_holder, "get", lambda: claude)
    async with world.factory() as db:
        await db.execute(
            update(HubSpotDeal)
            .where(HubSpotDeal.hubspot_deal_id == "9")
            .values(name="Northwind fit-out, stage 2")
        )
        # A company with no name in the copy: the name saved on the project stays.
        await db.execute(
            update(HubSpotCompany).where(HubSpotCompany.hubspot_id == "101").values(name=" ")
        )
        await db.commit()
    app = cast(FastAPI, SimpleNamespace(state=SimpleNamespace(apps=[APP])))
    await after_sync(app, world.factory, cast(SyncOut, SimpleNamespace(id=1, status="done")))
    assert len(claude.asked) == 1
    kept = {row.hubspot_deal_id: row for row in await all_rows(world, Project)}
    assert kept["9"].deal_name == "Northwind fit-out, stage 2"
    assert kept["9"].company_name == "Northwind"
    assert kept["9"].version == listed.projects["9"].version  # not a change to the list


def view(**changes: Any) -> QuestionView:
    values: dict[str, Any] = {
        "project_id": uuid.uuid4(),
        "group": "bd",
        "section": "bd_now",
        "reasons": (Reason("date_passed", "Contract by passed 12 days ago.", ""),),
        "date_kind": "close",
        "day": date(2026, 12, 5),
        "history": (),
        "strategy_on": None,
        "close_on": date(2026, 12, 5),
        "cents": 210_000_000,
        "rating": 4,
        "last_activity": date(2026, 12, 14),
        "has_next_action": True,
        "next_action_on": None,
        "company_name": "Northwind",
        "deal_name": "Northwind fit-out",
        "status": "Pricing sent to jo.sample@northwind.example, call 0412 345 678.",
        "next_action": "Chase the board's decision",
    }
    values.update(changes)
    return QuestionView(**values)


def test_names_and_the_reps_words_go_only_while_hubspot_names_may() -> None:
    hidden = flags.facts_for(view(), names_ok=False)
    assert set(hidden.line) == {
        "group",
        "section",
        "why",
        "value",
        "rating",
        "contract_by",
        "last_activity",
    }
    assert hidden.line["why"] == "the contract by passed: it was Saturday 5 December 2026"
    assert hidden.line["value"] == "A$2,100,000"
    shown = flags.facts_for(view(), names_ok=True)
    assert (shown.line["company"], shown.line["project"]) == ("Northwind", "Northwind fit-out")
    assert "@" not in shown.line["status_update"] and "0412" not in shown.line["status_update"]
    assert shown.key != hidden.key  # turning names on asks again
    assert flags.facts_for(view(), names_ok=False).key == hidden.key  # the same facts, one key


def test_the_check_keeps_a_question_with_only_the_cards_numbers() -> None:
    card = flags.facts_for(view(), names_ok=False)
    assert flags.keep("Is 5 December still the contract date?", card) == (
        "Is 5 December still the contract date?"
    )
    assert flags.keep("Can it close at A$2,100,000?", card) == "Can it close at A$2,100,000?"
    assert flags.keep("Can it close at A$2.5M?", card) is None
    assert flags.keep("Will it sign by 19 December?", card) is None
    assert flags.keep("Call jo.sample@northwind.example now.", card) is None  # not a question
    assert flags.keep("", card) is None and flags.keep(None, card) is None


def test_the_form_is_small() -> None:
    size = form_size(QuestionsAnswer)
    assert size.within_limits, size
    assert (size.union_fields, size.optional_fields) == (0, 0)
    assert flags.prompt().version.startswith("strategy-question-")
