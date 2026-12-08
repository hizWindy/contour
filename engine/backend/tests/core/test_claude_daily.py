"""The daily limit: how much Claude may cost in any 24 hours, across the whole process.

Fast tests replace the read of the search log with a fake total. The integration tests sum real
`core.searches` rows. Nothing calls Claude.
"""

import asyncio
import json
import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import httpx2
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core import work
from core.claude import daily as daily_module
from core.claude.budget import BudgetSpent
from core.claude.client import (
    AnthropicClaude,
    ClaudeError,
    ClaudeRefused,
    ClaudeUnavailable,
    Reply,
    WebTools,
)
from core.claude.daily import (
    DAILY_REASON,
    NO_ID_SECONDS,
    DailyCap,
    DailyLimitReached,
    RunsShareReached,
    cap_for,
    read_spent,
    stop_reason,
    whole_cents,
)
from core.claude.pricing import Usage
from core.config import get_settings
from core.searches.models import SearchLog
from core.searches.service import log_reply
from tests.core.test_claude import FINAL, Answer, claude_that_answers

D = Decimal


class Log:
    """A fake search log: its 24-hour total and the request ids it holds."""

    def __init__(self, total: str = "0") -> None:
        self.total = D(total)
        self.ids: set[str] = set()
        self.reads = 0
        self.down = False

    async def read(
        self, session: Any, request_ids: list[str] | None = None
    ) -> tuple[Decimal, set[str]]:
        self.reads += 1
        if self.down:
            raise OSError("connection refused for user leadfinder")
        return self.total, {item for item in (request_ids or []) if item in self.ids}


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@asynccontextmanager
async def no_session() -> AsyncIterator[Any]:
    yield object()


@pytest.fixture
def log(monkeypatch: pytest.MonkeyPatch) -> Log:
    fake = Log()
    monkeypatch.setattr(daily_module, "read_spent", fake.read)
    return fake


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture(autouse=True)
def a_persons_work() -> Iterator[None]:
    """These tests ask as a person does, so the whole cap is theirs. Runs and jobs may use 80% of it
    (PLAN-V36 choice 4): the tests of that line name their lane."""
    with work.doing(work.Work("people")):
        yield


def cap(clock: Clock, limit: str = "10", reserve: str = "1", **more: Any) -> DailyCap:
    return DailyCap(no_session, D(limit), D(reserve), clock=clock, **more)


# --- Holding money for a request (fast) -------------------------------------------------------


async def test_each_request_holds_its_reserve_until_it_ends(log: Log, clock: Clock) -> None:
    limit = cap(clock)
    async with limit.reserve():
        assert (limit.held_usd, limit.in_flight) == (D("1"), 1)
        async with limit.reserve():
            assert (limit.held_usd, limit.in_flight) == (D("2"), 2)
        assert limit.held_usd == D("1")
    assert (limit.held_usd, limit.in_flight) == (D("0"), 0)


async def test_a_request_that_would_pass_the_cap_is_refused_before_it_holds_anything(
    log: Log, clock: Clock
) -> None:
    log.total = D("8.50")
    limit = cap(clock)
    async with limit.reserve():  # 8.50 + 1 = 9.50: fits
        with pytest.raises(DailyLimitReached) as refused:
            async with limit.reserve():  # 8.50 + 1 held + 1 = 10.50: does not
                pytest.fail("it was let in")
        assert limit.held_usd == D("1")  # the refused one held nothing
    error = refused.value
    assert (error.cap, error.spent, error.held) == (D("10"), D("8.50"), D("1"))
    assert error.title == "Today's Claude limit is reached"
    assert error.detail is not None and "An admin can raise the limit." in error.detail
    assert "DAILY_CAP_USD" not in error.detail  # settings and numbers go to the log only


async def test_the_exact_cap_is_allowed(log: Log, clock: Clock) -> None:
    log.total = D("9")
    async with cap(clock).reserve():  # 9 + 1 = 10, not more than 10
        pass


async def test_a_hold_is_given_back_when_the_request_fails_or_is_cancelled(
    log: Log, clock: Clock
) -> None:
    limit = cap(clock)
    with pytest.raises(RuntimeError):
        async with limit.reserve():
            raise RuntimeError("the request broke")
    assert limit.held_usd == 0

    started = asyncio.Event()

    async def hold_for_ever() -> None:
        async with limit.reserve():
            started.set()
            await asyncio.Event().wait()

    task = asyncio.create_task(hold_for_ever())
    await started.wait()
    task.cancel()
    await asyncio.wait({task})
    assert (limit.held_usd, limit.in_flight) == (D("0"), 0)


async def test_many_requests_at_once_never_hold_more_than_the_cap(log: Log, clock: Clock) -> None:
    limit = cap(clock, limit="5", reserve="1")
    inside = 0
    most = 0
    refused = 0
    gate = asyncio.Event()

    async def request() -> None:
        nonlocal inside, most, refused
        try:
            async with limit.reserve():
                inside += 1
                most = max(most, inside)
                await gate.wait()
                inside -= 1
        except DailyLimitReached:
            refused += 1

    tasks = [asyncio.create_task(request()) for _ in range(12)]
    await asyncio.sleep(0.05)
    gate.set()
    await asyncio.gather(*tasks)
    assert (most, refused) == (5, 7)


def test_the_daily_limit_is_a_cap_and_a_claude_error() -> None:
    error = DailyLimitReached(cap=D("50"), spent=D("49"), held=D("0.8"), needed=D("0.8"))
    assert isinstance(error, BudgetSpent)  # a run stops cleanly on it, like any cap
    assert isinstance(error, ClaudeError)  # /research and the command line show it plainly
    assert not isinstance(error, ClaudeUnavailable)  # it doesn't fail a run as "Claude is down"


# --- Runs and jobs may use 80%, people's own work all of it (PLAN-V36 choice 4, fast) -----------


@pytest.mark.parametrize("lane", ["runs", "jobs"])
async def test_runs_and_jobs_stop_at_80_percent_and_peoples_work_still_runs(
    log: Log, clock: Clock, lane: work.Lane
) -> None:
    log.total = D("7.50")
    limit = cap(clock, limit="10", reserve="1")  # runs and jobs may use US$8 of US$10
    with work.doing(work.Work(lane)):
        with pytest.raises(RunsShareReached) as refused:
            async with limit.reserve():  # 7.50 + 1 = 8.50: past the 80% line
                pytest.fail("it was let in")
        assert limit.held_usd == 0  # nothing was held
        assert await limit.remaining(lane=lane) == D("0.50")
    async with limit.reserve():  # a person's own work: 8.50 of 10 fits
        assert limit.held_usd == D("1")
    assert await limit.remaining() == D("2.50")

    error = refused.value
    assert isinstance(error, DailyLimitReached)  # a run or a job does what it does at the cap
    assert error.cap == D("8.00")
    assert error.title == "Runs have used their part of today's AI limit"
    assert error.detail == "Your own work still runs."
    assert stop_reason(error) == "Runs have used their part of today's AI limit"
    assert stop_reason(DailyLimitReached(cap=D(1), spent=D(1), held=D(0), needed=D(1))) == (
        DAILY_REASON
    )


async def test_a_run_under_the_80_percent_line_is_let_in(log: Log, clock: Clock) -> None:
    log.total = D("7")
    with work.doing(work.Work("runs")):
        async with cap(clock, limit="10", reserve="1").reserve():  # 7 + 1 = 8: just fits
            pass


def test_the_part_a_lane_may_use_is_80_percent_rounded_down_to_the_cent() -> None:
    assert cap_for(D("500"), "people") == D("500")
    assert cap_for(D("500"), "runs") == D("400.00")
    assert cap_for(D("500"), "jobs") == D("400.00")
    assert cap_for(D("0.99"), "runs") == D("0.79")  # never more than 80%


async def test_the_client_refuses_a_runs_request_past_the_line_before_it_sends(
    log: Log, clock: Clock
) -> None:
    log.total = D("39.50")
    sent: list[httpx2.Request] = []
    shared = cap(clock, limit="50", reserve="0.80")  # runs may use US$40
    claude = claude_that_answers(sent, FINAL, daily=shared)
    with work.doing(work.Work("runs")), pytest.raises(RunsShareReached):
        await claude.ask(system="s", prompt="p", form=Answer)
    assert sent == []  # refused before anything was sent (or billed)


# --- What was spent but not logged yet (fast) --------------------------------------------------


async def test_a_cost_counts_until_its_row_reaches_the_log_and_never_twice(
    log: Log, clock: Clock
) -> None:
    limit = cap(clock, cache_seconds=0)
    limit.note_spent(D("2"), "req_1")
    assert await limit.spent_usd() == D("2")  # not in the log yet: counted from memory

    log.total = D("2")
    log.ids.add("req_1")  # the caller wrote its row
    assert await limit.spent_usd() == D("2")  # now from the log only, not 4

    log.total = D("0")  # the row left the 24 hours
    assert await limit.spent_usd() == D("0")


async def test_a_cost_with_no_request_id_is_kept_for_a_while_then_dropped(
    log: Log, clock: Clock
) -> None:
    limit = cap(clock, cache_seconds=0)
    limit.note_spent(D("3"), None)
    assert await limit.spent_usd() == D("3")
    clock.now += NO_ID_SECONDS + 1
    assert await limit.spent_usd() == D("0")


async def test_nothing_is_kept_for_a_free_request(log: Log, clock: Clock) -> None:
    limit = cap(clock, cache_seconds=0)
    limit.note_spent(D("0"), "req_free")
    assert await limit.spent_usd() == D("0")


# --- Reading the log (fast) ---------------------------------------------------------------------


async def test_the_total_is_read_again_only_after_a_few_seconds(log: Log, clock: Clock) -> None:
    limit = cap(clock, cache_seconds=3)
    async with limit.reserve():
        pass
    async with limit.reserve():
        pass
    assert log.reads == 1
    await limit.remaining(fresh=True)  # the Settings page asks for a fresh number
    assert log.reads == 2
    clock.now += 3.1
    async with limit.reserve():
        pass
    assert log.reads == 3


async def test_a_log_that_cant_be_read_sends_nothing(log: Log, clock: Clock) -> None:
    log.down = True
    limit = cap(clock)
    with pytest.raises(ClaudeUnavailable) as caught:
        async with limit.reserve():
            pytest.fail("it was let in")
    assert caught.value.title == "Can't check today's Claude limit"
    assert "leadfinder" not in caught.value.detail  # the driver's text stays out
    assert limit.held_usd == 0


async def test_remaining_is_the_cap_less_spent_and_held_and_never_negative(
    log: Log, clock: Clock
) -> None:
    log.total = D("4.255")
    limit = cap(clock)
    async with limit.reserve():
        assert await limit.remaining() == D("4.745")
    log.total = D("12")
    assert await limit.remaining(fresh=True) == D("0")
    assert whole_cents(D("4.749")) == D("4.74")  # rounded down: never more than is left


async def test_configure_changes_the_cap_and_the_hold_for_the_next_request(
    log: Log, clock: Clock
) -> None:
    limit = cap(clock, limit="10", reserve="1")
    async with limit.reserve():
        limit.configure(daily_cap_usd=D("1.5"), request_reserve_usd=D("0.5"))
        assert limit.held_usd == D("1")  # a hold already taken keeps its amount
        async with limit.reserve():  # 1 held + 0.5 = 1.5: just fits
            with pytest.raises(DailyLimitReached):
                async with limit.reserve():  # 2.0: over
                    pass
    assert (limit.cap_usd, limit.request_reserve_usd) == (D("1.5"), D("0.5"))
    with pytest.raises(ValueError):
        limit.configure(daily_cap_usd=D("0"))
    with pytest.raises(ValueError):
        limit.configure(request_reserve_usd=D("-1"))


# --- The client and the limit together (fast) ---------------------------------------------------


async def test_the_client_checks_the_limit_before_it_sends(log: Log, clock: Clock) -> None:
    log.total = D("49.50")
    sent: list[httpx2.Request] = []
    shared = cap(clock, limit="50", reserve="0.80")
    claude = claude_that_answers(sent, FINAL, daily=shared)

    with pytest.raises(DailyLimitReached) as caught:
        await claude.ask(system="s", prompt="p", form=Answer)
    assert sent == []  # refused before anything was sent (or billed)
    assert shared.held_usd == 0
    assert (caught.value.title, caught.value.detail) == (
        "Today's Claude limit is reached",
        "Nothing was sent. It frees up as older spending passes 24 hours. An admin can raise "
        "the limit.",
    )


async def test_a_started_answer_finishes_even_when_the_daily_limit_fills_during_it(
    log: Log, clock: Clock
) -> None:
    """PLAN-V31 choice 8: a limit refuses a request before it starts, never half-way. Here other
    spending fills the day while a paused turn waits: the turn is still sent on and finishes, its
    cost is counted after, and the next request can't start, with the limit's words."""
    import anthropic

    from tests.core.test_claude import PAUSED, streamed

    sent: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        sent.append(request)
        if len(sent) == 1:
            log.total = D("60")  # someone else's research filled the US$50 day meanwhile
            return streamed(PAUSED, request_id="req_part_1")
        return streamed(FINAL, request_id="req_part_2")

    sdk = anthropic.AsyncAnthropic(
        api_key="test-key", http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
    )
    shared = cap(clock, limit="50", reserve="0.80", cache_seconds=0)
    claude = AnthropicClaude(client=sdk, daily=shared)

    reply = await claude.ask(
        system="s", prompt="p", form=Answer, web=WebTools(3, 2), max_continues=1
    )
    assert reply.parsed == Answer(city="Perth")
    assert len(sent) == 2  # the paused turn went on past the full limit
    assert await shared.spent_usd() == D("60") + reply.cost_usd  # and its cost is counted
    assert shared.held_usd == 0

    with pytest.raises(DailyLimitReached) as caught:
        await claude.ask(system="s", prompt="p", form=Answer)
    assert caught.value.title == "Today's Claude limit is reached"
    assert len(sent) == 2  # the next request never started


async def test_the_client_notes_what_a_request_cost_until_it_is_logged(
    log: Log, clock: Clock
) -> None:
    sent: list[httpx2.Request] = []
    shared = cap(clock, limit="50", reserve="0.80", cache_seconds=0)
    claude = claude_that_answers(sent, FINAL, daily=shared)

    reply = await claude.ask(system="s", prompt="p", form=Answer)

    assert len(sent) == 1
    assert reply.cost_usd > 0
    assert await shared.spent_usd() == reply.cost_usd
    assert shared.held_usd == 0


def sdk_answering(answers: list[httpx2.Response], calls: list[httpx2.Request]) -> Any:
    """An SDK client whose HTTP answers are `answers`, in turn (the last one repeats)."""
    import anthropic

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(request)
        return answers[min(len(calls), len(answers)) - 1]

    return anthropic.AsyncAnthropic(
        api_key="test-key",
        http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)),
        max_retries=5,  # whatever it is given, the engine turns the SDK's own retries off
    )


def busy(status: int = 529, retry_after: str | None = None) -> httpx2.Response:
    kind = "overloaded_error" if status == 529 else "rate_limit_error"
    headers = {"retry-after": retry_after} if retry_after is not None else None
    body = {"type": "error", "error": {"type": kind, "message": "busy"}}
    return httpx2.Response(status, json=body, headers=headers)


def answered(stop_reason: str = "end_turn") -> httpx2.Response:
    from tests.core.test_claude import SEARCH, message, streamed

    text = [{"type": "text", "text": '{"city": "Perth"}'}]
    content = SEARCH if stop_reason == "pause_turn" else text
    return streamed(message(content, stop_reason=stop_reason))


async def test_a_busy_answer_is_tried_twice_more_then_said_plainly(
    log: Log, clock: Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PLAN-V15 T1-6: 429 and 529 aren't billed, so the engine tries again (the SDK never does)."""
    from core.claude import client as client_module

    monkeypatch.setattr(client_module, "BUSY_WAIT_SECONDS", 0.0)
    calls: list[httpx2.Request] = []
    claude = AnthropicClaude(
        client=sdk_answering([busy()], calls), daily=cap(clock, limit="50", reserve="0.80")
    )
    with pytest.raises(ClaudeError) as caught:
        await claude.ask(system="s", prompt="p", form=Answer)
    assert len(calls) == 3  # the first try and 2 more
    assert (caught.value.title, caught.value.detail) == (
        "Claude is busy right now",
        "Try again in a minute.",
    )
    assert json.loads(calls[0].content)["model"] == get_settings().claude_model


async def test_a_busy_answer_then_a_good_one_is_a_good_answer(
    log: Log, clock: Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    from core.claude import client as client_module

    monkeypatch.setattr(client_module, "BUSY_WAIT_MAX_SECONDS", 0.0)
    calls: list[httpx2.Request] = []
    claude = AnthropicClaude(
        client=sdk_answering([busy(429, retry_after="60"), answered()], calls),
        daily=cap(clock, limit="50", reserve="0.80"),
    )
    reply = await claude.ask(system="s", prompt="p", form=Answer)
    assert reply.parsed == Answer(city="Perth") and len(calls) == 2


def test_the_wait_claude_asks_for_is_kept_within_limits() -> None:
    import anthropic

    from core.claude.client import BUSY_WAIT_MAX_SECONDS, BUSY_WAIT_SECONDS, _retry_after

    def error(retry_after: str | None) -> anthropic.APIStatusError:
        request = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
        headers = {"retry-after": retry_after} if retry_after is not None else None
        return anthropic.RateLimitError(
            "busy", response=httpx2.Response(429, headers=headers, request=request), body=None
        )

    assert _retry_after(error("3")) == 3.0
    assert _retry_after(error("60")) == BUSY_WAIT_MAX_SECONDS  # 20 s at most
    assert _retry_after(error(None)) == _retry_after(error("soon")) == BUSY_WAIT_SECONDS


async def test_any_other_error_is_never_sent_again(log: Log, clock: Clock) -> None:
    calls: list[httpx2.Request] = []
    bad = httpx2.Response(
        500, json={"type": "error", "error": {"type": "api_error", "message": "no"}}
    )
    claude = AnthropicClaude(client=sdk_answering([bad], calls))
    with pytest.raises(ClaudeError) as caught:
        await claude.ask(system="s", prompt="p", form=Answer)
    assert len(calls) == 1  # a retry could be billed again
    assert caught.value.title == "Claude couldn't answer"
    assert not isinstance(caught.value, ClaudeUnavailable)  # one failure doesn't stop the work
    assert "no" not in (caught.value.detail or "")  # what Claude said goes to the log only


async def test_a_request_claude_refuses_says_so_plainly_and_stops_the_work(
    log: Log, clock: Clock
) -> None:
    """16 Nov 2026: Claude answered 400 "The compiled grammar is too large" to every company form,
    and a run kept paying for the research of company after company. A 400 is our request being
    wrong: it is never sent again, and it is `ClaudeUnavailable`, which stops a run at once."""
    calls: list[httpx2.Request] = []
    bad = httpx2.Response(
        400,
        json={
            "type": "error",
            "error": {
                "type": "invalid_request_error",
                "message": "The compiled grammar is too large",
            },
        },
    )
    claude = AnthropicClaude(client=sdk_answering([bad], calls))
    with pytest.raises(ClaudeRefused) as caught:
        await claude.ask(system="s", prompt="p", form=Answer)
    assert len(calls) == 1
    assert isinstance(caught.value, ClaudeUnavailable)
    assert caught.value.title == "Claude refused the request"
    assert "trying again will not help" in caught.value.detail
    assert "grammar" not in caught.value.detail  # what Claude said goes to the log only


async def test_a_paused_turn_that_fails_later_still_counts_its_first_part(
    log: Log, clock: Clock
) -> None:
    calls: list[httpx2.Request] = []
    bad = httpx2.Response(
        400, json={"type": "error", "error": {"type": "invalid_request_error", "message": "no"}}
    )
    limit = cap(clock, limit="50", reserve="0.80")
    claude = AnthropicClaude(
        client=sdk_answering([answered("pause_turn"), bad], calls), daily=limit
    )
    with pytest.raises(ClaudeError):
        await claude.ask(system="s", prompt="p", form=Answer)
    assert len(calls) == 2
    # The paused first part was billed (10k in, 500 out, 2k cached, 1 search): it is noted.
    assert sum(item.cost for item in limit._unlogged) == Decimal("0.060400")
    assert limit.held_usd == 0


# --- The real log (integration) -----------------------------------------------------------------


def reply(cost: str, request_id: str) -> Reply[Any]:
    return Reply(
        model="claude-opus-5-5",
        stop_reason="end_turn",
        parsed=None,
        text="",
        sources=(),
        queries=(),
        usage=Usage(web_searches=1),
        cost_usd=D(cost),
        request_id=request_id,
    )


async def add_row(
    factory: async_sessionmaker[AsyncSession], cost: str, request_id: str, hours_ago: float
) -> None:
    async with factory() as session:
        row = log_reply(session, reply(cost, request_id), app="lead_finder", step="search")
        await session.flush()
        await session.execute(
            update(SearchLog)
            .where(SearchLog.id == row.id)
            .values(created_at=datetime.now(UTC) - timedelta(hours=hours_ago))
        )
        await session.commit()


@pytest.mark.integration
async def test_the_log_total_covers_the_last_24_hours_only(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await add_row(session_factory, "1.25", "req_a", hours_ago=1)
    await add_row(session_factory, "2.50", "req_b", hours_ago=23.5)
    await add_row(session_factory, "40.00", "req_old", hours_ago=24.5)
    async with session_factory() as session:
        total, seen = await read_spent(session, ["req_a", "req_old", "req_missing", ""])
        empty_total, nothing = await read_spent(session)
    assert total == empty_total == D("3.75")
    assert seen == {"req_a"}  # the old row is outside the 24 hours
    assert nothing == set()


@pytest.mark.integration
async def test_the_cap_reads_the_real_log_and_matches_a_noted_cost_by_its_request_id(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    limit = DailyCap(session_factory, D("10"), D("1"), cache_seconds=0)
    limit.note_spent(D("2"), f"req_{uuid.uuid4().hex}")
    noted = limit._unlogged[0].request_id
    assert noted is not None
    assert await limit.spent_usd() == D("2")
    await add_row(session_factory, "2", noted, hours_ago=0.01)  # the caller logs it
    assert await limit.spent_usd() == D("2")  # once, from the log
    assert limit._unlogged == []
    assert await limit.remaining() == D("8")
