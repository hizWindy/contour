"""One way to ask Claude: instructions in, a checked answer form out, with optional web tools.

Projects depend on the `Claude` protocol, not on the Anthropic SDK, so tests can swap in a
fake that returns saved answers and costs nothing.

The real client (`AnthropicClaude`) is shared by the whole process, so its limits hold for every
run and request at once: the Claude lanes (how many requests run together in each) and the daily
cap (how much Claude may cost in 24 hours, every lane together). `claude_holder` keeps the shared
one.

Every request is streamed and read whole, so a big output limit is safe from the HTTP time-outs
(PLAN-V31 T1-1). The output limit follows the effort (`OUTPUT_LIMITS`), and a caller can choose
its own (`max_tokens`).
"""

import asyncio
import logging
import time
from contextlib import AbstractAsyncContextManager, nullcontext
from dataclasses import dataclass
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Final, Literal, Protocol

import anthropic
import httpx2
from anthropic.types.beta import BetaMessage
from pydantic import BaseModel, ValidationError

from core.claude.forms import form_schema
from core.claude.limiter import ClaudeLanes
from core.claude.place import user_location
from core.claude.pricing import Usage, cost_usd
from core.config import Settings, get_settings

if TYPE_CHECKING:
    # Only for the type. daily.py imports budget.py, which imports this file, so the real import
    # happens inside ClaudeHolder.daily, after this module is loaded.
    from core.claude.daily import DailyCap

log = logging.getLogger(__name__)

# Server-side fallback: if the model declines, the API retries on the model Anthropic
# recommends for that kind of decline, inside the same request.
FALLBACK_BETA = "server-side-fallback-2026-07-01"
# The most Claude may write in one answer at each effort, thinking included (PLAN-V31 choice 6,
# TBC A3). Thinking counts toward it, so a harder think needs more room. Before PLAN-V31 every
# request had 16,000.
OUTPUT_LIMITS: Final[dict[str, int]] = {
    "low": 16_000,
    "medium": 32_000,
    "high": 48_000,
    "xhigh": 64_000,
    "max": 64_000,
}
LOW: Final = "low"
MAX_OUTPUT_TOKENS: Final = 128_000  # the most Opus, Sonnet and Haiku 5.5 write in one answer
# The output limit `claude_timeout_seconds` is set for. A request with a bigger limit gets more
# time in step (48,000 tokens: half as much again), so a long answer at high effort can finish
# (about 139 tokens a second: 48,000 take some 345 seconds). TBC with Al-khair (A3).
DEADLINE_TOKENS: Final = 32_000
# How Claude thinks (PLAN-V31 choice 11): adaptive (it decides when and how much; the default) or
# between_tools (no thinking before it answers, only short notes between tool calls). The API
# takes between_tools from Claude Sonnet 5.5 only, at high effort or below; Opus 5.5 can't turn
# thinking off. So anything else stays adaptive.
Thinking = Literal["adaptive", "between_tools"]
BETWEEN_TOOLS_MODEL: Final = "claude-sonnet-5-5"
BETWEEN_TOOLS_EFFORTS: Final = frozenset({"low", "medium", "high"})
MAX_CONTINUES = 3  # a long web-tool turn can pause; we resume it at most this many times
# A busy answer (429 rate limit, 529 overloaded) is tried again at most this many times, after the
# wait Claude asks for (`retry-after`), within limits. A busy answer isn't billed (PLAN-V15 T1-6).
BUSY_RETRIES = 2
BUSY_WAIT_SECONDS = 5.0  # when Claude names no wait
BUSY_WAIT_MAX_SECONDS = 20.0
FETCH_MAX_CONTENT_TOKENS = 20_000  # a fetched page is cut to this size before Claude reads it


class ClaudeError(Exception):
    """Claude couldn't answer. `title` and `detail` are safe to show to a person."""

    def __init__(self, title: str, detail: str) -> None:
        super().__init__(f"{title}: {detail}")
        self.title = title
        self.detail = detail


class ClaudeUnavailable(ClaudeError):
    """No key, a bad key, or no connection. Retrying won't help until someone fixes it."""


class ClaudeRefused(ClaudeUnavailable):
    """Claude says our request itself is wrong (HTTP 400): an answer form it can't compile, a
    setting it doesn't accept, an account with no credit. Asking again changes nothing, and the
    next request of that kind fails the same way, so work that meets it stops at once, as it does
    when Claude is unavailable. (16 Nov 2026: every company answer form was refused, and a run
    kept paying for the research of company after company.)"""


@dataclass(frozen=True)
class WebTools:
    """Turns on web search and web fetch. The caps are enforced by the API itself.

    `blocked_domains` are sites the tools never read, so they are never billed either.

    `place` is where the request searches (PLAN-V34 T2-1): a city, or the national run's
    "Australia". The search tool always says it is in Australia, and a capital city's state and
    time zone too (`core/claude/place.py`). None: Australia only.
    """

    max_searches: int
    max_fetches: int
    blocked_domains: tuple[str, ...] = ()
    place: str | None = None


@dataclass(frozen=True)
class Source:
    url: str
    title: str | None = None
    page_age: str | None = None


@dataclass(frozen=True)
class Reply[T: BaseModel]:
    model: str  # the model that really answered, which the cost and the search log use
    stop_reason: str | None  # "max_tokens" is a cut-off: the answer hit its output limit
    parsed: T | None  # None when the answer didn't fit the form
    text: str
    sources: tuple[Source, ...]  # every page the web tools returned
    queries: tuple[str, ...]  # what Claude searched for
    usage: Usage
    cost_usd: Decimal
    request_id: str | None = None
    # What the request was sent with, and how long it took (PLAN-V31 T1-1): the effort and the
    # output limit really used, and the time from the first send to the answer, paused turns and
    # busy waits included, never the wait for a lane place. The search log keeps the effort and
    # the time. The real client always fills them; a test's fake may not.
    effort: str | None = None
    max_tokens: int | None = None
    duration_ms: int | None = None


class Claude(Protocol):
    """`model`, `effort`, `max_continues`, `max_tokens` (the output limit) and `thinking` are per
    call. None means the default: the settings' model and effort, an output limit that follows
    the effort (`OUTPUT_LIMITS`), and adaptive thinking."""

    async def ask[T: BaseModel](
        self,
        *,
        system: str,
        prompt: str,
        form: type[T],
        web: WebTools | None = None,
        model: str | None = None,
        effort: str | None = None,
        max_continues: int | None = None,
        max_tokens: int | None = None,
        thinking: Thinking | None = None,
    ) -> Reply[T]: ...


def deadline_seconds(timeout: float, max_tokens: int) -> float:
    """The most one streamed request may take: `timeout` (`claude_timeout_seconds`) up to an
    output limit of `DEADLINE_TOKENS`, and more in step above it. 300 seconds stay 300 at low
    and medium effort, and become 450 at high and 600 at xhigh and max."""
    return timeout * max(1.0, max_tokens / DEADLINE_TOKENS)


def output_limit(effort: str) -> int:
    """The output limit for this effort. An effort the table doesn't know gets low's limit."""
    return OUTPUT_LIMITS.get(effort, OUTPUT_LIMITS[LOW])


def thinking_for(model: str, effort: str, wanted: Thinking | None) -> dict[str, str]:
    """What the request's `thinking` says: between_tools only where the API takes it (see
    `Thinking`), and adaptive everywhere else."""
    if (
        wanted == "between_tools"
        and model == BETWEEN_TOOLS_MODEL
        and effort in BETWEEN_TOOLS_EFFORTS
    ):
        return {"type": "between_tools"}
    return {"type": "adaptive"}


def next_limit_up(limit: int) -> int:
    """The next output limit above `limit` in the table, or the most a model may write."""
    return min((size for size in OUTPUT_LIMITS.values() if size > limit), default=MAX_OUTPUT_TOKENS)


def search_tool(web: WebTools) -> dict[str, Any]:
    """The web search tool as a request sends it: its limit, the sites it never reads, and where
    it searches from (PLAN-V34 T2-1): Australia every time, with a capital city's state and time
    zone when the request is about one (`user_location`)."""
    tool: dict[str, Any] = {
        "type": "web_search_20260209",
        "name": "web_search",
        "max_uses": web.max_searches,
        "user_location": user_location(web.place),
    }
    if web.blocked_domains:
        tool["blocked_domains"] = list(web.blocked_domains)
    return tool


def fetch_tool(web: WebTools) -> dict[str, Any] | None:
    """The web fetch tool as a request sends it, with no location (the API takes none for it).

    None for a request that may read no page (the rivals search): the API refuses a limit of 0
    (a 400, "max_uses: Input should be greater than 0", 18 Nov), and since PLAN-V20 a refusal
    stops the whole run."""
    if web.max_fetches <= 0:
        return None
    tool: dict[str, Any] = {
        "type": "web_fetch_20260209",
        "name": "web_fetch",
        "max_uses": web.max_fetches,
        "max_content_tokens": FETCH_MAX_CONTENT_TOKENS,
    }
    if web.blocked_domains:
        tool["blocked_domains"] = list(web.blocked_domains)
    return tool


@dataclass(frozen=True)
class SecondTry:
    """The settings of one more try after a cut-off answer (PLAN-V31 choice 7)."""

    effort: str
    max_tokens: int | None  # None: the effort's own limit (a first try the reply says nothing of)


def after_cut_off(reply: Reply[Any]) -> SecondTry | None:
    """How to try a cut-off answer again, or None when the answer wasn't cut off.

    A cut-off hit its output limit (`stop_reason` max_tokens), mostly by thinking, so the same
    request would be cut off again. It is tried once more at low effort, which thinks less, with
    the same output limit. A first try already at low effort gets the next limit up instead (TBC),
    so the second try differs from the first unless it already had the most a model writes. A
    form miss or a refusal (None here) keeps each task's own second try.

    The log keeps both tries' settings: the search log has each request's effort, and this logs
    the second try's output limit next to the first's (`claude_second_try`).
    """
    if reply.stop_reason != "max_tokens":
        return None
    if reply.effort == LOW:
        again = SecondTry(LOW, next_limit_up(reply.max_tokens or output_limit(LOW)))
    else:
        again = SecondTry(LOW, reply.max_tokens)
    log.info(
        "claude_second_try",
        extra={
            "claude_request_id": reply.request_id,
            "model": reply.model,
            "effort": reply.effort,
            "max_tokens": reply.max_tokens,
            "again_effort": again.effort,
            "again_max_tokens": again.max_tokens or output_limit(again.effort),
        },
    )
    return again


class AnthropicClaude:
    """The real Claude, through the official SDK.

    One instance is shared by the whole process (`claude_holder`). It uses the process-wide
    `ClaudeGate` (how many requests run at once) and `DailyCap` (the 24-hour limit), and holds the
    SDK client, which is made once and closed by `aclose()`.

    The model and effort are per call (`ask(model=..., effort=...)`). When a call names none, the
    ones from the last `configure(settings)` are used, so a change on the Settings page applies
    to the next request without a restart.

    The SDK never retries here (`max_retries=0`): a retried request is billed again. A failure
    that might pass (a time-out, a busy server, a rate limit) comes back as a `ClaudeError`, and
    the caller decides what to do.

    On the demo site (`DEMO_MODE`) no SDK client is made at all (PLAN-V39 T4-3). The SDK signs in
    by itself from its own environment names and from an `ant` login saved on the computer, so
    one that is never made can read neither. `ask` then says Claude isn't set up, as it does with
    no key, and a feature with a stand-in never comes here.
    """

    def __init__(
        self,
        client: anthropic.AsyncAnthropic | None = None,
        *,
        settings: Settings | None = None,
        lanes: ClaudeLanes | None = None,
        daily: "DailyCap | None" = None,
    ) -> None:
        """`client` is for tests. Normally the SDK client is made from settings. A client that is
        passed in is used with retries off too. `lanes` and `daily` are the shared ones; without
        them this instance has its own lanes and no daily limit."""
        settings = settings or get_settings()
        key = settings.anthropic_api_key.get_secret_value() if settings.anthropic_api_key else None
        # With no key in .env, the SDK looks for ANTHROPIC_API_KEY or an `ant` login when it
        # sends. If it finds none, _send says so. The demo site makes none (see the class).
        if client is not None:
            client = client.with_options(max_retries=0)  # shares the same connection pool
        elif not (settings.demo_mode or get_settings().demo_mode):
            client = anthropic.AsyncAnthropic(
                api_key=key or None, timeout=settings.claude_timeout_seconds, max_retries=0
            )
        self._client: anthropic.AsyncAnthropic | None = client
        self._model = settings.claude_model
        self._effort = settings.claude_effort
        # The most one streamed request may take, from the send to the end of its answer. The SDK
        # client's own time-out (the same number) ends one that goes quiet for that long.
        self._timeout_seconds = settings.claude_timeout_seconds
        self._lanes = lanes or ClaudeLanes(**lane_sizes(settings))
        self._daily = daily

    @property
    def lanes(self) -> ClaudeLanes:
        return self._lanes

    def configure(self, settings: Settings) -> None:
        """Uses these (effective) settings from the next request on: the default model and
        effort, how many requests run at once, and the daily cap and the hold for each request.

        It is quick and safe to call as often as you like. Requests that are running keep going.
        """
        self._model = settings.claude_model
        self._effort = settings.claude_effort
        self._lanes.set_limits(**lane_sizes(settings))
        if self._daily is not None:
            self._daily.configure(
                daily_cap_usd=settings.daily_cap_usd,
                request_reserve_usd=settings.request_reserve_usd,
            )

    async def aclose(self) -> None:
        """Closes the SDK client's connections. The app's shut-down code calls this."""
        if self._client is not None:
            await self._client.close()

    def _sdk(self) -> anthropic.AsyncAnthropic:
        """The SDK client. The demo site has none, and says what a missing key says: the caller
        already has plain words for it."""
        if self._client is None:
            log.info("claude_not_on_the_demo")
            raise ClaudeUnavailable(
                "Claude isn't set up yet", "An admin needs to add the Claude key."
            )
        return self._client

    async def ask[T: BaseModel](
        self,
        *,
        system: str,
        prompt: str,
        form: type[T],
        web: WebTools | None = None,
        model: str | None = None,
        effort: str | None = None,
        max_continues: int | None = None,
        max_tokens: int | None = None,
        thinking: Thinking | None = None,
    ) -> Reply[T]:
        """One question, one checked answer.

        The request waits for a place in its lane, then the daily limit is checked and money is
        held (`DailyLimitReached` if it would pass the cap, before anything is sent). A paused
        turn is sent again at most `max_continues` times, and each time with the searches and
        page reads left (the paused turn's own use is taken off). Once the request has started,
        its paused turns finish even if the daily limit fills meanwhile, and what they cost is
        counted after (PLAN-V31 choice 8): a limit refuses a request before it starts, and never
        stops one half-way, which would throw away what was already paid for.

        `max_tokens` is the output limit (1 to 128,000), and None follows the effort. `thinking`
        between_tools is sent only where the API takes it (see `Thinking`).
        """
        self._sdk()  # the demo site stops here: nothing waits for a lane, nothing is held
        chosen = model or self._model
        level = effort or self._effort
        limit = output_limit(level) if max_tokens is None else max_tokens
        if not 1 <= limit <= MAX_OUTPUT_TOKENS:
            raise ValueError(f"max_tokens must be 1 to {MAX_OUTPUT_TOKENS}, not {limit}")
        tools: list[Any] = []
        search: dict[str, Any] = {}
        fetch: dict[str, Any] | None = None
        if web is not None:
            search = search_tool(web)
            fetch = fetch_tool(web)  # None: a request that may read no page sends no page tool
            tools = [search] if fetch is None else [search, fetch]
        messages: list[Any] = [{"role": "user", "content": prompt}]
        params: dict[str, Any] = {
            "model": chosen,
            "max_tokens": limit,
            # The fixed instructions come first and are cached. Too-short ones just aren't.
            "system": [{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
            "thinking": thinking_for(chosen, level, thinking),
            "output_config": {
                "effort": level,
                "format": {
                    "type": "json_schema",
                    "schema": form_schema(form),
                },
            },
            "betas": [FALLBACK_BETA],
            "fallbacks": "default",
        }
        if tools:
            params["tools"] = tools

        continues = MAX_CONTINUES if max_continues is None else max(0, max_continues)
        responses: list[BetaMessage] = []
        request_id: str | None = None
        async with self._lanes.acquire(), self._hold():
            started = time.monotonic()  # the wait for a lane place is not the request's time
            try:
                for attempt in range(continues + 1):
                    if attempt > 0 and web is not None:
                        # The turn's earlier searches count against the request's limits.
                        # The API wants at least 1, so the last round may search once more.
                        used = sum((_usage(r) for r in responses), Usage())
                        search["max_uses"] = max(1, web.max_searches - used.web_searches)
                        if fetch is not None:
                            fetch["max_uses"] = max(1, web.max_fetches - used.web_fetches)
                    response, request_id = await self._send(messages=messages, **params)
                    responses.append(response)
                    if response.stop_reason != "pause_turn":
                        break
                    # Resume the paused turn: send it back as it is, with no new message.
                    messages = [*messages, {"role": "assistant", "content": response.content}]
            except BaseException:
                # The parts already answered were billed: note them before the error goes up,
                # so the daily limit never counts less than was spent (PLAN-V15 T1-6).
                self._note_parts(responses)
                raise
            reply = build_reply(
                responses,
                form,
                request_id=request_id,
                effort=level,
                max_tokens=limit,
                duration_ms=round((time.monotonic() - started) * 1000),
            )
            if self._daily is not None:
                self._daily.note_spent(reply.cost_usd, reply.request_id)
        if reply.model != chosen:
            # The API switched models inside the request (the server-side fallback). The reply,
            # its cost and the search log all carry the model that really answered.
            log.info("claude_other_model", extra={"asked": chosen, "answered": reply.model})
        return reply

    def _note_parts(self, responses: list[BetaMessage]) -> None:
        if self._daily is None or not responses:
            return
        spent = sum((cost_usd(r.model, _usage(r)) for r in responses), Decimal(0))
        self._daily.note_spent(spent, responses[0].id)

    def _hold(self) -> AbstractAsyncContextManager[None]:
        """The daily limit's check and hold for one request, or nothing without a daily limit."""
        return self._daily.reserve() if self._daily is not None else nullcontext()

    async def _send(self, **params: Any) -> tuple[BetaMessage, str | None]:
        """One request, streamed and read whole, and its request id.

        Streaming keeps a long answer safe from the HTTP time-outs (PLAN-V31 choice 6). Two limits
        end a request that stalls: nothing at all arrives for `claude_timeout_seconds` (300 by
        default; the SDK's own time-out, and the API sends a ping now and then while Claude
        thinks), or the answer isn't finished by its deadline after the send: the same 300
        seconds, and more for an output limit above 32,000 (`deadline_seconds`). Either way it
        ends as "Claude took too long to answer", like a request that timed out before streaming.

        A busy answer (429, or 529 overloaded) is tried again `BUSY_RETRIES` times after the wait
        Claude asks for: it isn't billed (PLAN-V15 T1-6). Every other error becomes a plain
        `ClaudeError`, and what Claude said goes to the log. An error in the middle of an answer is
        never sent again, since what was written so far may be billed.
        """
        client = self._sdk()
        for retry in range(BUSY_RETRIES + 1):
            try:
                async with (
                    asyncio.timeout(
                        deadline_seconds(self._timeout_seconds, int(params["max_tokens"]))
                    ),
                    client.beta.messages.stream(**params) as stream,
                ):
                    response: BetaMessage = await stream.get_final_message()
                    # A streamed answer doesn't carry its request id: the response's header has it.
                    return response, stream.request_id
            except anthropic.APIStatusError as error:
                busy = isinstance(error, anthropic.RateLimitError) or error.status_code == 529
                if not busy or retry == BUSY_RETRIES:
                    raise plain_error(error) from error
                wait = _retry_after(error)
                log.warning(
                    "claude_busy_retry", extra={"status": error.status_code, "wait_seconds": wait}
                )
                await asyncio.sleep(wait)
            except anthropic.APIError as error:
                raise plain_error(error) from error
            except (TimeoutError, httpx2.TransportError) as error:
                # The SDK turns a time-out or a lost connection into its own error only before the
                # answer starts. The same happens here when one comes later, or at the deadline.
                failed = _sdk_error(error, client.base_url)
                raise plain_error(failed) from failed
            except TypeError as error:
                # The SDK finds no key only when it sends, and says so with a TypeError.
                if "authentication" not in str(error):
                    raise
                log.error("claude_key_missing")
                raise ClaudeUnavailable(
                    "Claude isn't set up yet", "An admin needs to add the Claude key."
                ) from error
        raise AssertionError("unreachable")  # pragma: no cover - the loop returns or raises


def _sdk_error(error: Exception, base_url: httpx2.URL) -> anthropic.APIConnectionError:
    """A stream that stalled or broke, as the SDK's own error, so the plain words and every
    caller that reads the cause (like call prep's `claude_words`) treat it as before streaming:
    a time-out is `APITimeoutError`, anything else a lost connection."""
    request: httpx2.Request | None = None
    if isinstance(error, httpx2.RequestError):
        try:
            request = error.request
        except RuntimeError:  # httpx2 says so when the error has no request
            request = None
    request = request or httpx2.Request("POST", base_url)
    log.warning("claude_stream_stopped", extra={"kind": type(error).__name__})
    timed_out = isinstance(error, TimeoutError | httpx2.TimeoutException)
    made = (
        anthropic.APITimeoutError(request=request)
        if timed_out
        else anthropic.APIConnectionError(request=request)
    )
    made.__cause__ = error
    return made


def _retry_after(error: anthropic.APIStatusError) -> float:
    """How long Claude asks us to wait, within limits."""
    try:
        asked = float(error.response.headers.get("retry-after", ""))
    except (TypeError, ValueError):
        return BUSY_WAIT_SECONDS
    return min(max(asked, 0.0), BUSY_WAIT_MAX_SECONDS)


def plain_error(error: anthropic.APIError) -> ClaudeError:
    """The error a person sees, in plain words (PLAN-V15 "Words for errors"). What Claude said
    goes to the log, never to the screen."""
    status = getattr(error, "status_code", None)
    log.warning(
        "claude_error",
        extra={"kind": type(error).__name__, "status": status, "reason": str(error)[:300]},
    )
    if isinstance(error, anthropic.AuthenticationError):
        return ClaudeUnavailable(
            "Claude isn't set up correctly", "An admin needs to check the Claude key."
        )
    if isinstance(error, anthropic.PermissionDeniedError):
        return ClaudeUnavailable(
            "Claude isn't set up correctly", "An admin needs to check the Claude key and model."
        )
    if isinstance(error, anthropic.RateLimitError) or status == 529:
        return ClaudeError("Claude is busy right now", "Try again in a minute.")
    if isinstance(error, anthropic.APITimeoutError):
        # Not "unavailable": one slow request is no reason to stop a whole run.
        return ClaudeError("Claude took too long to answer", "Nothing was lost. Try again.")
    if isinstance(error, anthropic.APIConnectionError):
        return ClaudeUnavailable("Our server can't reach Claude", "Try again in a few minutes.")
    if isinstance(error, anthropic.BadRequestError):
        return ClaudeRefused(
            "Claude refused the request",
            "Something we send is not accepted, so trying again will not help. "
            "An admin needs to check the server log.",
        )
    return ClaudeError("Claude couldn't answer", "Try again in a minute.")


def build_reply[T: BaseModel](
    responses: list[BetaMessage],
    form: type[T],
    *,
    request_id: str | None = None,
    effort: str | None = None,
    max_tokens: int | None = None,
    duration_ms: int | None = None,
) -> Reply[T]:
    """Adds up a request's responses, and reads the answer only if Claude finished.

    `request_id` is the last response's (a message read whole carries its own). The effort, the
    output limit and the time go on the reply as they are."""
    last = responses[-1]
    request_id = request_id or getattr(last, "_request_id", None)
    usage = sum((_usage(r) for r in responses), Usage())
    cost = sum((cost_usd(r.model, _usage(r)) for r in responses), Decimal(0))
    sources: dict[str, Source] = {}
    queries: list[str] = []
    texts: list[str] = []
    for response in responses:
        for block in response.content:
            if block.type == "server_tool_use" and block.name == "web_search":
                query = block.input.get("query")
                if isinstance(query, str):
                    queries.append(query)
            elif block.type == "web_search_tool_result" and isinstance(block.content, list):
                for result in block.content:  # an error comes back as an object, not a list
                    sources.setdefault(
                        result.url, Source(result.url, result.title, result.page_age)
                    )
            elif block.type == "web_fetch_tool_result" and block.content.type == "web_fetch_result":
                title = block.content.content.title
                sources[block.content.url] = Source(block.content.url, title)
            elif block.type == "text":
                texts.append(block.text)

    parsed: T | None = None
    # Check why Claude stopped before reading the answer.
    if last.stop_reason == "refusal":
        # Not `request_id`: inside a request every log line already has the app's own, and a
        # second one would raise (PLAN-V15 T1-2's record factory).
        log.warning("claude_declined", extra={"model": last.model, "claude_request_id": request_id})
    elif last.stop_reason in ("end_turn", "stop_sequence") and texts:
        try:
            parsed = form.model_validate_json(texts[-1])  # the answer is the last text block
        except ValidationError:
            log.warning("claude_answer_off_form", extra={"form": form.__name__})
    else:
        log.warning(
            "claude_stopped_early",
            extra={"stop_reason": last.stop_reason, "max_tokens": max_tokens, "effort": effort},
        )
    return Reply(
        model=last.model,
        stop_reason=last.stop_reason,
        parsed=parsed,
        text="\n".join(texts),
        sources=tuple(sources.values()),
        queries=tuple(queries),
        usage=usage,
        cost_usd=cost,
        request_id=request_id,
        effort=effort,
        max_tokens=max_tokens,
        duration_ms=duration_ms,
    )


def _usage(response: BetaMessage) -> Usage:
    u = response.usage
    tools = u.server_tool_use
    return Usage(
        input_tokens=u.input_tokens,
        output_tokens=u.output_tokens,
        cache_read_tokens=u.cache_read_input_tokens or 0,
        cache_write_tokens=u.cache_creation_input_tokens or 0,
        web_searches=tools.web_search_requests if tools else 0,
        web_fetches=tools.web_fetch_requests if tools else 0,
    )


# --- The shared client ----------------------------------------------------------------------


def lane_sizes(settings: Settings) -> dict[str, int]:
    """How many requests may run at once in each lane (PLAN-V26 T1-1)."""
    return {
        "people": settings.claude_people_concurrency,
        "runs": settings.claude_runs_concurrency,
        "jobs": settings.claude_jobs_concurrency,
    }


class ClaudeHolder:
    """The one shared Claude of the process, with its lanes and its daily limit.

    A plain object, not a cache, so a test can start clean with `reset()`. The app builds the
    Claude client when it is first asked for, and the lifespan closes it with `aclose()`.
    `configure(settings)` can come before the client exists: the settings are kept and used when
    it is made.
    """

    def __init__(self) -> None:
        self._lanes = ClaudeLanes()
        self._daily: DailyCap | None = None
        self._claude: AnthropicClaude | None = None
        self._settings: Settings | None = None

    @property
    def lanes(self) -> ClaudeLanes:
        return self._lanes

    @property
    def daily(self) -> "DailyCap":
        """The shared daily limit. It needs no API key, so the Settings page can ask it."""
        if self._daily is None:
            from core.claude.daily import DailyCap
            from core.db.engine import get_sessionmaker

            settings = self._settings or get_settings()
            self._daily = DailyCap(
                lambda: get_sessionmaker()(), settings.daily_cap_usd, settings.request_reserve_usd
            )
        return self._daily

    def get(self) -> AnthropicClaude:
        """The shared client. Raises ClaudeUnavailable when it can't be made."""
        if self._claude is None:
            settings = self._settings or get_settings()
            self._lanes.set_limits(**lane_sizes(settings))
            try:
                self._claude = AnthropicClaude(
                    settings=settings, lanes=self._lanes, daily=self.daily
                )
            except anthropic.AnthropicError as error:
                log.error("claude_not_started", extra={"reason": type(error).__name__})
                raise ClaudeUnavailable(
                    "Claude isn't set up correctly", "An admin needs to check the Claude key."
                ) from error
        return self._claude

    def configure(self, settings: Settings) -> None:
        """Makes the shared Claude use these effective settings from the next request on."""
        self._settings = settings
        self._lanes.set_limits(**lane_sizes(settings))
        if self._daily is not None:
            self._daily.configure(
                daily_cap_usd=settings.daily_cap_usd,
                request_reserve_usd=settings.request_reserve_usd,
            )
        if self._claude is not None:
            self._claude.configure(settings)

    async def aclose(self) -> None:
        """Closes the SDK client. The next `get()` makes a new one."""
        claude, self._claude = self._claude, None
        if claude is not None:
            await claude.aclose()

    def reset(self) -> None:
        """Forgets everything, for a test that wants a clean start. It closes nothing."""
        self._lanes = ClaudeLanes()
        self._daily = None
        self._claude = None
        self._settings = None


claude_holder = ClaudeHolder()


def get_claude() -> AnthropicClaude:
    """FastAPI dependency. Tests replace it with a fake."""
    return claude_holder.get()


def configure_claude(settings: Settings) -> None:
    """Gives the shared Claude the effective settings (see `ClaudeHolder.configure`).

    Call it with `effective_settings(...)` at the start of a run, and for each web request that
    uses Claude. Safe to call often.
    """
    claude_holder.configure(settings)


async def close_claude() -> None:
    """Closes the shared Claude's connections. The app's shut-down code calls this."""
    await claude_holder.aclose()
