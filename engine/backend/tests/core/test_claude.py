"""Cost, caps, and reading Claude's replies. No real requests are made.

The real client streams every request (PLAN-V31 T1-1), so the fake network answers as the API
does: a stream of events (`streamed`)."""

import asyncio
import json
import logging
from collections.abc import AsyncIterator, Iterator
from decimal import Decimal
from typing import Any

import anthropic
import httpx2
import pytest
from anthropic.types.beta import BetaMessage
from pydantic import BaseModel

from apps.lead_finder.fields import AngleNotes
from core.api import request_id as request_ids
from core.api.request_id import install_log_ids
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import (
    FETCH_MAX_CONTENT_TOKENS,
    MAX_CONTINUES,
    AnthropicClaude,
    Claude,
    ClaudeError,
    ClaudeUnavailable,
    Reply,
    SecondTry,
    WebTools,
    after_cut_off,
    build_reply,
    deadline_seconds,
    next_limit_up,
    output_limit,
)
from core.claude.pricing import Usage, cost_usd
from core.config import Settings, get_settings
from tests.lead_finder.samples import FakeClaude

PAGE = "https://www.afr.com/property/acme-moves"


class Answer(BaseModel):
    city: str


def message(
    content: list[dict[str, Any]], stop_reason: str = "end_turn", searches: int = 1
) -> BetaMessage:
    return BetaMessage.model_validate(
        {
            "id": "msg_1",
            "type": "message",
            "role": "assistant",
            "model": "claude-opus-5-5",
            "stop_reason": stop_reason,
            "stop_sequence": None,
            "content": content,
            "usage": {
                "input_tokens": 10_000,
                "output_tokens": 500,
                "cache_read_input_tokens": 2_000,
                "server_tool_use": {"web_search_requests": searches, "web_fetch_requests": 0},
            },
        }
    )


def events(answer: BetaMessage) -> list[tuple[str, dict[str, Any]]]:
    """The answer as the API streams it: a ping, the message's start, each block (a text block's
    words come as a delta), then the stop reason and the usage, and the end."""
    body: dict[str, Any] = answer.to_dict()
    blocks: list[dict[str, Any]] = body.pop("content")
    start = {**body, "content": [], "stop_reason": None, "stop_sequence": None}
    out: list[tuple[str, dict[str, Any]]] = [
        ("ping", {"type": "ping"}),
        ("message_start", {"type": "message_start", "message": start}),
    ]
    for index, block in enumerate(blocks):
        text = block["type"] == "text"
        opened = {**block, "text": ""} if text else block
        out.append(
            (
                "content_block_start",
                {"type": "content_block_start", "index": index, "content_block": opened},
            )
        )
        if text:
            delta = {"type": "text_delta", "text": block["text"]}
            out.append(
                (
                    "content_block_delta",
                    {"type": "content_block_delta", "index": index, "delta": delta},
                )
            )
        out.append(("content_block_stop", {"type": "content_block_stop", "index": index}))
    stop = {"stop_reason": body["stop_reason"], "stop_sequence": body.get("stop_sequence")}
    out.append(("message_delta", {"type": "message_delta", "delta": stop, "usage": body["usage"]}))
    out.append(("message_stop", {"type": "message_stop"}))
    return out


def sse(items: list[tuple[str, dict[str, Any]]]) -> bytes:
    return "".join(f"event: {name}\ndata: {json.dumps(data)}\n\n" for name, data in items).encode()


STREAM_HEADERS = {"content-type": "text/event-stream"}


def streamed(answer: BetaMessage, *, request_id: str = "req_streamed") -> httpx2.Response:
    """The API's streamed answer, with the request id in its header as the API sends it."""
    return httpx2.Response(
        200, content=sse(events(answer)), headers={**STREAM_HEADERS, "request-id": request_id}
    )


SEARCH: list[dict[str, Any]] = [
    {"type": "text", "text": "I'll search for the lease."},
    {
        "type": "server_tool_use",
        "id": "srvtoolu_1",
        "name": "web_search",
        "input": {"query": "acme lease"},
    },
    {
        "type": "web_search_tool_result",
        "tool_use_id": "srvtoolu_1",
        "content": [
            {
                "type": "web_search_result",
                "url": PAGE,
                "title": "Acme moves",
                "encrypted_content": "x",
                "page_age": "1 week",
            }
        ],
    },
]


def test_cost_of_a_request() -> None:
    usage = Usage(
        input_tokens=1_000_000, output_tokens=100_000, cache_read_tokens=1_000_000, web_searches=3
    )
    # $4 in + $2 out + $0.20 cached + 3 searches x $0.01
    assert cost_usd("claude-opus-5-5", usage) == Decimal("6.230000")
    assert cost_usd("claude-sonnet-5-5", Usage(cache_write_tokens=1_000_000)) == Decimal("2.500000")


def test_the_reply_keeps_sources_queries_and_the_final_answer() -> None:
    reply = build_reply([message([*SEARCH, {"type": "text", "text": '{"city": "Perth"}'}])], Answer)
    assert reply.parsed == Answer(city="Perth")
    assert [s.url for s in reply.sources] == [PAGE]
    assert reply.queries == ("acme lease",)
    assert reply.usage.web_searches == 1
    # 10k x $4/M + 500 x $20/M + 2k x $0.20/M + 1 search
    assert reply.cost_usd == Decimal("0.060400")


def test_paused_turns_add_up() -> None:
    first = message(SEARCH, stop_reason="pause_turn")
    second = message([{"type": "text", "text": '{"city": "Adelaide"}'}], searches=0)
    reply = build_reply([first, second], Answer)
    assert reply.parsed == Answer(city="Adelaide")
    assert reply.usage.input_tokens == 20_000
    assert reply.usage.web_searches == 1


@pytest.mark.parametrize(
    ("text", "stop_reason"),
    [('{"city": "Perth"}', "refusal"), ('{"city": "Per', "max_tokens"), ("not json", "end_turn")],
)
def test_no_answer_when_claude_declined_was_cut_off_or_left_the_form(
    text: str, stop_reason: str
) -> None:
    reply = build_reply(
        [message([{"type": "text", "text": text}], stop_reason=stop_reason)], Answer
    )
    assert reply.parsed is None
    assert reply.cost_usd > 0  # it still cost money, so it's still logged


def fake_reply(cost: str, searches: int) -> Reply[Answer]:
    usage = Usage(web_searches=searches)
    return Reply("claude-opus-5-5", "end_turn", None, "", (), (), usage, Decimal(cost))


def test_budget_reserves_searches_and_stops_at_the_cap() -> None:
    budget = Budget(cap_usd=Decimal("1.00"), max_searches=5)
    assert budget.reserve_searches(3) == 3
    assert budget.reserve_searches(3) == 2  # only 2 left while the first request runs
    with pytest.raises(BudgetSpent):
        budget.reserve_searches(1)
    budget.record(fake_reply("0.40", searches=1), reserved=3)
    budget.release(2)
    assert budget.reserve_searches(9) == 4  # unused searches came back
    budget.record(fake_reply("0.70", searches=4), reserved=4)
    with pytest.raises(BudgetSpent):
        budget.check()


async def test_the_sdk_accepts_our_request_and_we_read_its_answer() -> None:
    """A real SDK request into a fake network, so we know its shape without spending money. It
    is streamed (PLAN-V31 T1-1), with the same form, fallback, cache and tools as before."""
    sent: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        sent.append(request)
        answer = message([*SEARCH, {"type": "text", "text": '{"city": "Perth"}'}])
        return streamed(answer, request_id="req_northwind_1")

    sdk = anthropic.AsyncAnthropic(
        api_key="test-key", http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
    )
    claude = AnthropicClaude(client=sdk)
    reply = await claude.ask(
        system="Find the city.", prompt="Acme", form=Answer, web=WebTools(2, 1)
    )

    assert reply.parsed == Answer(city="Perth")
    assert [s.url for s in reply.sources] == [PAGE] and reply.queries == ("acme lease",)
    assert reply.cost_usd == Decimal("0.060400")  # the usage of the stream's last event
    assert reply.request_id == "req_northwind_1"  # from the header: a stream has no other
    request = json.loads(sent[0].content)
    assert request["stream"] is True
    assert request["model"] == "claude-opus-5-5"
    assert request["thinking"] == {"type": "adaptive"}
    assert request["output_config"]["format"]["type"] == "json_schema"
    assert request["system"][0]["cache_control"] == {"type": "ephemeral"}
    assert request["fallbacks"] == "default"
    assert [tool["max_uses"] for tool in request["tools"]] == [2, 1]
    assert "server-side-fallback-2026-07-01" in sent[0].headers["anthropic-beta"]


async def test_a_missing_key_is_a_clear_error(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE"):
        monkeypatch.delenv(name, raising=False)

    def never(request: httpx2.Request) -> httpx2.Response:
        raise AssertionError("No request should be sent without a key")

    sdk = anthropic.AsyncAnthropic(
        api_key=None, http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(never))
    )
    with pytest.raises(ClaudeUnavailable, match="set up yet"):
        await AnthropicClaude(client=sdk).ask(system="x", prompt="y", form=Answer)


# --- What we send: web tool limits, blocked sites, and a model and effort per call --------------


def claude_that_answers(
    sent: list[httpx2.Request], *messages: BetaMessage, **options: Any
) -> AnthropicClaude:
    """The real client on a fake network. It gives these messages in turn, then repeats the last,
    each streamed as the API does. `options` go to `AnthropicClaude` (like `lanes=` or `daily=`)."""
    queue = list(messages)

    def handler(request: httpx2.Request) -> httpx2.Response:
        sent.append(request)
        answer = queue.pop(0) if len(queue) > 1 else queue[0]
        return streamed(answer, request_id=f"req_{len(sent)}")

    sdk = anthropic.AsyncAnthropic(
        api_key="test-key", http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
    )
    return AnthropicClaude(client=sdk, **options)


FINAL = message([{"type": "text", "text": '{"city": "Perth"}'}], searches=0)


async def test_blocked_domains_go_to_both_web_tools_and_a_fetch_is_capped() -> None:
    sent: list[httpx2.Request] = []
    web = WebTools(3, 2, blocked_domains=("propertydaily.com.au", "zoominfo.com"))
    await claude_that_answers(sent, FINAL).ask(system="s", prompt="p", form=Answer, web=web)

    search, fetch = json.loads(sent[0].content)["tools"]
    assert (search["name"], search["max_uses"]) == ("web_search", 3)
    assert (fetch["name"], fetch["max_uses"]) == ("web_fetch", 2)
    assert search["blocked_domains"] == ["propertydaily.com.au", "zoominfo.com"]
    assert fetch["blocked_domains"] == ["propertydaily.com.au", "zoominfo.com"]
    assert fetch["max_content_tokens"] == FETCH_MAX_CONTENT_TOKENS == 20_000
    assert "max_content_tokens" not in search


async def test_a_request_that_may_read_no_page_sends_no_page_tool() -> None:
    """The rivals search allows 0 page reads. The API refuses a page tool with a limit of 0 (a 400
    that stopped a run on 18 Nov), so only the search tool is sent."""
    sent: list[httpx2.Request] = []
    web = WebTools(2, 0, blocked_domains=("propertydaily.com.au",))
    await claude_that_answers(sent, FINAL).ask(system="s", prompt="p", form=Answer, web=web)

    (search,) = json.loads(sent[0].content)["tools"]
    assert (search["name"], search["max_uses"]) == ("web_search", 2)


async def test_no_blocked_domains_means_no_key_at_all() -> None:
    sent: list[httpx2.Request] = []
    await claude_that_answers(sent, FINAL).ask(
        system="s", prompt="p", form=Answer, web=WebTools(3, 2)
    )
    search, fetch = json.loads(sent[0].content)["tools"]
    assert "blocked_domains" not in search
    assert "blocked_domains" not in fetch
    assert fetch["max_content_tokens"] == 20_000


async def test_no_web_tools_means_no_tools() -> None:
    sent: list[httpx2.Request] = []
    await claude_that_answers(sent, FINAL).ask(system="s", prompt="p", form=Answer)
    assert "tools" not in json.loads(sent[0].content)


async def test_the_settings_model_and_effort_are_the_default() -> None:
    sent: list[httpx2.Request] = []
    await claude_that_answers(sent, FINAL).ask(system="s", prompt="p", form=Answer)
    request = json.loads(sent[0].content)
    assert request["model"] == get_settings().claude_model
    assert request["output_config"]["effort"] == get_settings().claude_effort


async def test_a_model_and_effort_can_be_chosen_for_one_call() -> None:
    sent: list[httpx2.Request] = []
    claude = claude_that_answers(sent, FINAL)
    await claude.ask(system="s", prompt="p", form=Answer, model="claude-haiku-5-5", effort="low")
    await claude.ask(system="s", prompt="p", form=Answer, model="claude-sonnet-5-5")
    await claude.ask(system="s", prompt="p", form=Answer)  # nothing is remembered between calls

    first, second, third = (json.loads(request.content) for request in sent)
    assert (first["model"], first["output_config"]["effort"]) == ("claude-haiku-5-5", "low")
    assert second["model"] == "claude-sonnet-5-5"
    assert second["output_config"]["effort"] == get_settings().claude_effort
    assert third["model"] == get_settings().claude_model


PAUSED = message(SEARCH, stop_reason="pause_turn")


@pytest.mark.parametrize(
    ("max_continues", "requests"),
    [(None, 1 + MAX_CONTINUES), (0, 1), (1, 2), (2, 3)],
)
async def test_a_paused_turn_is_resumed_at_most_max_continues_times(
    max_continues: int | None, requests: int
) -> None:
    sent: list[httpx2.Request] = []
    reply = await claude_that_answers(sent, PAUSED).ask(
        system="s", prompt="p", form=Answer, web=WebTools(3, 2), max_continues=max_continues
    )
    assert len(sent) == requests
    assert reply.stop_reason == "pause_turn"
    assert reply.parsed is None
    assert reply.usage.web_searches == requests  # every paused request is still counted


async def test_a_paused_turn_is_sent_back_and_finishes() -> None:
    sent: list[httpx2.Request] = []
    reply = await claude_that_answers(sent, PAUSED, FINAL).ask(
        system="s", prompt="p", form=Answer, web=WebTools(3, 2), max_continues=1
    )
    assert reply.parsed == Answer(city="Perth")
    assert len(sent) == 2
    second = json.loads(sent[1].content)["messages"]
    assert [m["role"] for m in second] == ["user", "assistant"]


async def test_a_negative_max_continues_means_none() -> None:
    sent: list[httpx2.Request] = []
    await claude_that_answers(sent, PAUSED).ask(
        system="s", prompt="p", form=Answer, web=WebTools(3, 2), max_continues=-4
    )
    assert len(sent) == 1


async def test_the_real_client_and_the_fake_both_fit_the_protocol() -> None:
    """mypy checks these two lines. The fake takes the new keywords too."""
    real: Claude = AnthropicClaude(client=anthropic.AsyncAnthropic(api_key="test-key"))
    fake: Claude = FakeClaude()
    assert real is not None
    reply = await fake.ask(
        system="s",
        prompt="Angle: property.",
        form=AngleNotes,
        web=WebTools(2, 1),
        model="claude-haiku-5-5",
        effort="low",
        max_continues=0,
        max_tokens=8_000,
        thinking="between_tools",
    )
    assert reply.parsed is not None


def test_a_budget_still_takes_a_reply_from_the_client_with_no_hold() -> None:
    """The old three-line use of Budget (reserve, ask, record) still works as it did."""
    budget = Budget(cap_usd=Decimal("1.00"), max_searches=5)
    granted = budget.reserve_searches(3)
    budget.record(fake_reply("0.10", searches=1), reserved=granted)
    assert (budget.spent_usd, budget.searches) == (Decimal("0.10"), 1)


# --- More room, streamed (PLAN-V31 T1-1, choices 6 and 11) -------------------------------------


@pytest.mark.parametrize(
    ("effort", "limit"),
    [("low", 16_000), ("medium", 32_000), ("high", 48_000), ("xhigh", 64_000), ("max", 64_000)],
)
async def test_the_output_limit_follows_the_effort(effort: str, limit: int) -> None:
    sent: list[httpx2.Request] = []
    reply = await claude_that_answers(sent, FINAL).ask(
        system="s", prompt="p", form=Answer, effort=effort
    )
    request = json.loads(sent[0].content)
    assert (request["max_tokens"], request["output_config"]["effort"]) == (limit, effort)
    assert (reply.effort, reply.max_tokens) == (effort, limit)  # what the log and a retry read
    assert output_limit(effort) == limit


async def test_the_default_effort_has_its_own_limit_and_a_call_can_choose_another() -> None:
    sent: list[httpx2.Request] = []
    claude = claude_that_answers(sent, FINAL)
    first = await claude.ask(system="s", prompt="p", form=Answer)
    second = await claude.ask(system="s", prompt="p", form=Answer, effort="low", max_tokens=40_000)
    asked = [json.loads(request.content)["max_tokens"] for request in sent]
    default = get_settings().claude_effort
    assert asked == [output_limit(default), 40_000]
    assert (first.effort, first.max_tokens) == (default, output_limit(default))
    assert (second.effort, second.max_tokens) == ("low", 40_000)


@pytest.mark.parametrize("bad", [0, -1, 128_001])
async def test_an_output_limit_outside_what_a_model_writes_is_never_sent(bad: int) -> None:
    sent: list[httpx2.Request] = []
    with pytest.raises(ValueError, match="max_tokens"):
        await claude_that_answers(sent, FINAL).ask(
            system="s", prompt="p", form=Answer, max_tokens=bad
        )
    assert sent == []


@pytest.mark.parametrize(
    ("model", "effort", "thinking", "sent_as"),
    [
        ("claude-sonnet-5-5", "low", "between_tools", "between_tools"),
        ("claude-sonnet-5-5", "medium", "between_tools", "between_tools"),
        ("claude-sonnet-5-5", "high", "between_tools", "between_tools"),
        # The API takes between_tools from Sonnet 5.5 only, at high effort or below.
        ("claude-sonnet-5-5", "xhigh", "between_tools", "adaptive"),
        ("claude-sonnet-5-5", "max", "between_tools", "adaptive"),
        ("claude-opus-5-5", "low", "between_tools", "adaptive"),  # Opus 5.5 always thinks
        ("claude-haiku-5-5", "low", "between_tools", "adaptive"),
        ("claude-sonnet-5-5", "low", "adaptive", "adaptive"),
        ("claude-sonnet-5-5", "low", None, "adaptive"),  # today's, the default
    ],
)
async def test_thinking_between_tools_goes_only_where_the_api_takes_it(
    model: str, effort: str, thinking: Any, sent_as: str
) -> None:
    sent: list[httpx2.Request] = []
    await claude_that_answers(sent, FINAL).ask(
        system="s", prompt="p", form=Answer, model=model, effort=effort, thinking=thinking
    )
    assert json.loads(sent[0].content)["thinking"] == {"type": sent_as}


async def test_the_reply_says_how_long_it_took_and_its_request_id() -> None:
    sent: list[httpx2.Request] = []
    reply = await claude_that_answers(sent, PAUSED, FINAL).ask(
        system="s", prompt="p", form=Answer, web=WebTools(3, 2), max_continues=1
    )
    assert reply.parsed == Answer(city="Perth")
    assert reply.request_id == "req_2"  # the last part's, as the daily limit matches it
    assert reply.duration_ms is not None and reply.duration_ms >= 0


async def test_a_cut_off_answer_says_so_with_its_limit() -> None:
    """A cut-off (`max_tokens`) is no answer, and the reply says which limit it hit, so the task
    can try again a different way (choice 7)."""
    sent: list[httpx2.Request] = []
    cut = message([{"type": "text", "text": '{"city": "Per'}], stop_reason="max_tokens")
    reply = await claude_that_answers(sent, cut).ask(
        system="s", prompt="p", form=Answer, effort="medium"
    )
    assert (reply.stop_reason, reply.parsed) == ("max_tokens", None)
    assert (reply.effort, reply.max_tokens) == ("medium", 32_000)


@pytest.fixture
def inside_a_request() -> Iterator[None]:
    """As in a request to the app: every log line gets the request's own id (PLAN-V15 T1-2)."""
    install_log_ids()
    token = request_ids._request_id.set("rq_northwind")
    try:
        yield
    finally:
        request_ids._request_id.reset(token)


@pytest.mark.usefixtures("inside_a_request")
def test_a_refusal_logs_claudes_request_id_inside_a_request(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A refusal logs Claude's request id under its own name. Under `request_id` it raised inside
    a request, where every log line already has the app's id, so a refused deal review failed as
    our fault instead of trying again."""
    caplog.set_level(logging.INFO, logger="core.claude.client")
    refused = message([{"type": "text", "text": "No."}], stop_reason="refusal")
    assert build_reply([refused], Answer, request_id="req_declined").parsed is None
    [line] = [item.__dict__ for item in caplog.records if item.message == "claude_declined"]
    assert (line["request_id"], line["claude_request_id"]) == ("rq_northwind", "req_declined")


# --- A cut-off's second try (choice 7) -----------------------------------------------------------


def stopped(reason: str | None, effort: str | None, limit: int | None) -> Reply[Answer]:
    return Reply(
        model="claude-sonnet-5-5",
        stop_reason=reason,
        parsed=None,
        text="",
        sources=(),
        queries=(),
        usage=Usage(),
        cost_usd=Decimal("0.05"),
        request_id="req_first",
        effort=effort,
        max_tokens=limit,
    )


@pytest.mark.parametrize(
    ("effort", "limit", "again"),
    [
        ("medium", 32_000, SecondTry("low", 32_000)),  # low effort, the same limit
        ("high", 48_000, SecondTry("low", 48_000)),
        ("max", 64_000, SecondTry("low", 64_000)),
        ("medium", 8_000, SecondTry("low", 8_000)),  # a task's own limit is kept too
        ("low", 16_000, SecondTry("low", 32_000)),  # already low: the next limit up (TBC)
        ("low", 64_000, SecondTry("low", 128_000)),  # past the table: the most a model writes
        ("low", None, SecondTry("low", 32_000)),  # a reply that names no limit: low's own
        (None, None, SecondTry("low", None)),  # a fake that names nothing: low's own limit
    ],
)
def test_a_cut_off_is_tried_again_at_low_effort(
    effort: str | None, limit: int | None, again: SecondTry
) -> None:
    assert after_cut_off(stopped("max_tokens", effort, limit)) == again


@pytest.mark.parametrize("reason", ["end_turn", "refusal", "pause_turn", None])
def test_only_a_cut_off_gets_the_low_effort_try(reason: str | None) -> None:
    """A form miss or a refusal keeps each task's own second try."""
    assert after_cut_off(stopped(reason, "medium", 32_000)) is None


def test_the_next_limit_up_steps_through_the_table() -> None:
    assert [next_limit_up(size) for size in (1, 16_000, 32_000, 48_000, 64_000)] == [
        16_000,
        32_000,
        48_000,
        64_000,
        128_000,
    ]


@pytest.mark.usefixtures("inside_a_request")
def test_the_log_keeps_both_tries_settings(caplog: pytest.LogCaptureFixture) -> None:
    """The second try's output limit is logged next to the first's, with Claude's request id
    under its own name, so it works inside a request too."""
    caplog.set_level(logging.INFO, logger="core.claude.client")
    after_cut_off(stopped("max_tokens", "medium", 32_000))
    [line] = [item.__dict__ for item in caplog.records if item.message == "claude_second_try"]
    names = ("claude_request_id", "effort", "max_tokens", "again_effort", "again_max_tokens")
    assert {name: line[name] for name in names} == {
        "claude_request_id": "req_first",
        "effort": "medium",
        "max_tokens": 32_000,
        "again_effort": "low",
        "again_max_tokens": 32_000,
    }
    assert line["request_id"] == "rq_northwind"  # the app's own stays


# --- A stream that stalls or breaks ends in plain words ----------------------------------------


def claude_on_a_stream(body: AsyncIterator[bytes], *, timeout: float = 5.0) -> AnthropicClaude:
    """The real client on a network whose one answer is `body`, with `claude_timeout_seconds`."""
    calls: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(request)
        assert len(calls) == 1, "a stream that failed half-way is never sent again"
        return httpx2.Response(200, content=body, headers=STREAM_HEADERS)

    sdk = anthropic.AsyncAnthropic(
        api_key="test-key", http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
    )
    return AnthropicClaude(
        client=sdk, settings=Settings(_env_file=None, claude_timeout_seconds=timeout)
    )


async def test_a_stream_that_stalls_ends_at_the_time_limit_as_too_slow() -> None:
    """Claude starts, then nothing more comes: the request ends at `claude_timeout_seconds`, with
    the words of a time-out, as a request that timed out before streaming did."""

    async def stalls() -> AsyncIterator[bytes]:
        yield sse(events(FINAL)[:2])  # a ping and the message's start
        await asyncio.sleep(3600)

    claude = claude_on_a_stream(stalls(), timeout=0.2)
    with pytest.raises(ClaudeError) as caught:
        await claude.ask(system="s", prompt="p", form=Answer)
    assert (caught.value.title, caught.value.detail) == (
        "Claude took too long to answer",
        "Nothing was lost. Try again.",
    )
    assert isinstance(caught.value.__cause__, anthropic.APITimeoutError)  # what tasks read
    assert not isinstance(caught.value, ClaudeUnavailable)  # one slow answer stops no run


def test_a_bigger_output_limit_gets_more_time_to_finish() -> None:
    """300 seconds stay 300 up to a 32,000-token limit, and grow in step above it, so a long
    answer at high effort isn't cut off by the clock (PLAN-V31 choice 6, TBC A3)."""
    assert deadline_seconds(300, output_limit("low")) == 300
    assert deadline_seconds(300, output_limit("medium")) == 300
    assert deadline_seconds(300, output_limit("high")) == 450
    assert deadline_seconds(300, output_limit("max")) == 600
    assert deadline_seconds(300, 1_000) == 300  # a small limit never gets less time


async def test_a_stream_with_a_bigger_limit_may_take_longer() -> None:
    """A slow answer that a 32,000-token limit would end at 0.2 seconds finishes with the most a
    model writes, 128,000, whose deadline is four times as long."""

    async def slow() -> AsyncIterator[bytes]:
        yield sse(events(FINAL)[:2])
        await asyncio.sleep(0.3)  # past 0.2 seconds, well within 0.8
        yield sse(events(FINAL)[2:])

    claude = claude_on_a_stream(slow(), timeout=0.2)
    reply = await claude.ask(system="s", prompt="p", form=Answer, max_tokens=128_000)
    assert reply.parsed is not None


async def test_a_stream_that_goes_quiet_past_the_read_time_out_is_too_slow() -> None:
    async def goes_quiet() -> AsyncIterator[bytes]:
        yield sse(events(FINAL)[:2])
        raise httpx2.ReadTimeout("nothing came")  # what the SDK's time-out raises mid-stream

    with pytest.raises(ClaudeError) as caught:
        await claude_on_a_stream(goes_quiet()).ask(system="s", prompt="p", form=Answer)
    assert caught.value.title == "Claude took too long to answer"
    assert isinstance(caught.value.__cause__, anthropic.APITimeoutError)


async def test_a_stream_whose_connection_breaks_says_claude_cant_be_reached() -> None:
    async def breaks() -> AsyncIterator[bytes]:
        yield sse(events(FINAL)[:2])
        raise httpx2.RemoteProtocolError("the connection closed half-way")

    with pytest.raises(ClaudeUnavailable) as caught:
        await claude_on_a_stream(breaks()).ask(system="s", prompt="p", form=Answer)
    assert caught.value.title == "Our server can't reach Claude"
    assert "half-way" not in caught.value.detail  # what broke goes to the log only


async def test_an_error_in_the_middle_of_an_answer_is_said_plainly_and_never_sent_again() -> None:
    error = {"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}

    async def fails() -> AsyncIterator[bytes]:
        yield sse([*events(FINAL)[:2], ("error", error)])

    with pytest.raises(ClaudeError) as caught:
        await claude_on_a_stream(fails()).ask(system="s", prompt="p", form=Answer)
    assert (caught.value.title, caught.value.detail) == (
        "Claude couldn't answer",
        "Try again in a minute.",
    )
    assert "Overloaded" not in caught.value.detail
