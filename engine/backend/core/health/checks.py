"""One check for each system (PLAN-V13 T1-2). See `core.health` for the rules they keep.

Each check is two parts: an async part that gathers the facts (the database, a free call), and a
pure part (`*_finding`) that turns them into a state and a sentence. The tests drive the pure parts
with made-up facts, and the async parts with fakes.

Times in a sentence are Melbourne time, like "6:02 am", or "8 Nov, 6:02 am" when not today.
"""

import asyncio
import functools
import logging
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from decimal import ROUND_UP, Decimal
from typing import Any
from zoneinfo import ZoneInfo

import anthropic
import httpx2
from fastapi import FastAPI
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.config import BACKEND_DIR, Settings
from core.coresignal.calls import DbLedger, out_of_credits
from core.coresignal.client import get_coresignal
from core.coresignal.errors import CoreSignalError, CoreSignalTimeout, CoreSignalUnavailable
from core.coresignal.ledger import month_of
from core.coresignal.usage import CoreSignalUsage, usage_of
from core.health.outlook import OutlookFacts
from core.health.run import Check, Finding
from core.health.traffic import ApiTraffic, EndpointTraffic, Traffic
from core.hubspot.check import ConnectionCheck
from core.hubspot.sync import SyncOut
from core.runs.lifecycle import EngineState, engine_state
from core.runs.manager import MAX_RESUMES
from core.runs.models import Run
from core.runs.schemas import RunCounts
from core.schedules.calc import DEFAULT_ZONE
from core.schedules.models import Schedule
from core.signalhire.client import SignalHireError, get_signalhire

log = logging.getLogger(__name__)

ZONE = DEFAULT_ZONE
CLAUDE_TIMEOUT_SECONDS = 5.0
OVERDUE = timedelta(minutes=5)  # a schedule this late was not picked up: the loop isn't running
STUCK = timedelta(minutes=10)  # "starting" this long: the start never finished
SEE_THE_LOG = "The details are in the backend log."


# --- Words ------------------------------------------------------------------------------------


def clock_text(moment: datetime) -> str:
    """ "6:02 am" in Melbourne time."""
    local = moment.astimezone(ZoneInfo(ZONE))
    return local.strftime("%I:%M %p").lstrip("0").replace("AM", "am").replace("PM", "pm")


def when_text(moment: datetime, now: datetime) -> str:
    """ "6:02 am" today, else "8 Nov, 6:02 am" (Melbourne days)."""
    zone = ZoneInfo(ZONE)
    day = moment.astimezone(zone).date()
    if day == now.astimezone(zone).date():
        return clock_text(moment)
    return f"{day.day} {day.strftime('%b')}, {clock_text(moment)}"


def usd(amount: Decimal) -> str:
    return f"US${amount.quantize(Decimal('0.01'), ROUND_UP):,.2f}"


def plural(count: int, word: str, many: str | None = None) -> str:
    return f"{count:,} {word if count == 1 else (many or word + 's')}"


def between_text(first: datetime, last: datetime, now: datetime) -> str:
    """ "at 2:02 pm" when both fall in the same minute, else "between 2:02 pm and 2:03 pm"."""
    start, end = when_text(first, now), when_text(last, now)
    return f"at {start}" if start == end else f"between {start} and {end}"


# --- What the checks are given ----------------------------------------------------------------


async def claude_models(key: str, *, http_client: httpx2.AsyncClient | None = None) -> None:
    """Asks Anthropic for its model list: free, and proves the key works. Never an answer from a
    model, so it never costs money. `http_client` is for the tests."""
    client = anthropic.AsyncAnthropic(
        api_key=key, max_retries=0, timeout=CLAUDE_TIMEOUT_SECONDS, http_client=http_client
    )
    try:
        await client.models.list(limit=1)
    finally:
        await client.close()


async def signalhire_credits(settings: Settings) -> int:
    """The Signal Hire account's credit balance: free, and proves the key works."""
    client = get_signalhire(settings)
    if client is None:
        raise LookupError("no key")
    async with client:
        return await client.credits()


async def coresignal_check(settings: Settings, sessions: async_sessionmaker[AsyncSession]) -> int:
    """Core Signal's free check: one narrow search, which costs no credits. It is written in the
    call log, as every call is, with the purpose `check`."""
    ledger = DbLedger(sessions, monthly_credits=settings.coresignal_monthly_credits)
    client = get_coresignal(settings, ledger=ledger)
    if client is None:
        raise LookupError("no key")
    async with client:
        return await client.check()


def coresignal_listed(app: FastAPI) -> bool:
    """Whether a project has Core Signal switched on now (`AppSpec.uses_coresignal`: the Lead
    Finder's rules list it). The core can't read a project's rules itself."""
    for spec in getattr(app.state, "apps", None) or ():
        uses = getattr(spec, "uses_coresignal", None)
        if uses is None:
            continue
        try:
            if uses():
                return True
        except Exception:
            log.warning("health_coresignal_hook_failed", extra={"app": spec.name})
    return False


@dataclass(frozen=True)
class Migrations:
    """The migrations this code knows: the newest (`heads`) and every one (`known`)."""

    heads: frozenset[str]
    known: frozenset[str]


@functools.cache
def code_migrations() -> Migrations:
    """From the migration files."""
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    script = ScriptDirectory.from_config(Config(str(BACKEND_DIR / "alembic.ini")))
    known = frozenset(revision.revision for revision in script.walk_revisions())
    return Migrations(heads=frozenset(script.get_heads()), known=known)


async def code_migrations_async() -> Migrations:
    return await asyncio.to_thread(code_migrations)


@dataclass(frozen=True)
class Probes:
    """The calls to the outside, swapped for fakes in the tests."""

    claude_models: Callable[[str], Awaitable[None]] = claude_models
    signalhire_credits: Callable[[Settings], Awaitable[int]] = signalhire_credits
    migrations: Callable[[], Awaitable[Migrations]] = code_migrations_async
    hubspot_check: Callable[[FastAPI, bool], Awaitable[ConnectionCheck]] | None = None
    coresignal_check: Callable[[Settings, async_sessionmaker[AsyncSession]], Awaitable[int]] = (
        coresignal_check
    )
    coresignal_listed: Callable[[FastAPI], bool] = coresignal_listed


@dataclass(frozen=True)
class Context:
    app: FastAPI
    settings: Settings
    sessions: async_sessionmaker[AsyncSession]
    now: datetime
    refresh: bool = False
    probes: Probes = field(default_factory=Probes)


# --- Database ---------------------------------------------------------------------------------


def database_finding(
    pgvector: str | None, database_heads: Sequence[str], code: Migrations
) -> Finding:
    found = sorted(database_heads)
    if pgvector is None:
        return Finding(
            "problem", "It answers, but pgvector isn't turned on.", "Run: engine migrate"
        )
    at = ", ".join(found) or "none"
    if set(found) == set(code.heads):
        return Finding("ok", f"It answers. pgvector {pgvector}, migration {at}.")
    if any(head not in code.known for head in found):
        return Finding(
            "problem",
            f"The database is at migration {at}, which this code doesn't know.",
            "This backend is older than its database. Run the newer code.",
        )
    needed = ", ".join(sorted(code.heads))
    return Finding(
        "problem",
        f"The database is at migration {at}, and the code needs {needed}.",
        "Run: engine migrate",
    )


async def check_database(ctx: Context) -> Finding:
    try:
        async with ctx.sessions() as session:
            pgvector = await session.scalar(
                text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")
            )
            database_heads = list(
                await session.scalars(text("SELECT version_num FROM alembic_version"))
            )
    except (DBAPIError, SQLAlchemyError, OSError):
        log.warning("health_database_unreachable", exc_info=True)
        return Finding(
            "problem",
            "The database can't be reached.",
            "Start it (on the laptop: docker compose up -d in engine/), then check again.",
        )
    return database_finding(
        None if pgvector is None else str(pgvector),
        database_heads,
        await ctx.probes.migrations(),
    )


# --- Claude -----------------------------------------------------------------------------------


NO_CLAUDE_KEY = Finding(
    "off",
    "No Claude key is set, so research and call prep can't run.",
    "Add ANTHROPIC_API_KEY to engine/.env and restart the backend.",
)


def claude_error_finding(error: Exception) -> Finding:
    """What a failed model-list call means. Only our own words: never the error's text."""
    if isinstance(error, anthropic.AuthenticationError):
        return Finding(
            "problem",
            "Anthropic refused the key.",
            "Make a new key in the Anthropic Console, put it in ANTHROPIC_API_KEY and restart.",
        )
    if isinstance(error, anthropic.PermissionDeniedError):
        return Finding(
            "problem",
            "Anthropic accepted the key but won't let it do this.",
            "Check the key's workspace in the Anthropic Console.",
        )
    if isinstance(error, anthropic.RateLimitError):
        return Finding(
            "problem",
            "Anthropic says the key is over its rate limit right now.",
            "Wait a minute and check again. A run in progress slows down on its own.",
        )
    if isinstance(error, anthropic.APIStatusError):
        return Finding(
            "problem",
            f"Anthropic had a problem (error {error.status_code}).",
            "Check status.anthropic.com, then check again.",
        )
    if isinstance(error, anthropic.APIConnectionError):  # a timeout is one of these
        return Finding(
            "problem",
            "Anthropic can't be reached.",
            "Check this computer's internet connection, then check again.",
        )
    return Finding("problem", "The check of Claude failed.", SEE_THE_LOG)


def claude_ok(spent_usd: Decimal, daily_cap_usd: Decimal) -> Finding:
    return Finding(
        "ok",
        f"Key works. {usd(spent_usd)} spent in the last 24 hours, of the "
        f"{usd(daily_cap_usd)} daily limit.",
    )


async def check_claude(ctx: Context) -> Finding:
    key = ctx.settings.anthropic_api_key
    if key is None or not key.get_secret_value():
        return NO_CLAUDE_KEY
    try:
        await ctx.probes.claude_models(key.get_secret_value())
    except Exception as error:
        log.warning("health_claude_failed", extra={"kind": type(error).__name__})
        return claude_error_finding(error)
    from core.claude.daily import read_spent
    from core.prefs.service import effective_settings

    async with ctx.sessions() as session:
        spent, _ = await read_spent(session)
        settings = await effective_settings(session, base=ctx.settings)
    return claude_ok(spent, settings.daily_cap_usd)


# --- HubSpot ----------------------------------------------------------------------------------


def hubspot_finding(
    check: ConnectionCheck,
    newest: SyncOut | None,
    good: SyncOut | None,
    companies: int,
    now: datetime,
    stale_after: timedelta,
) -> Finding:
    if not check.key_set:
        return Finding(
            "off",
            "No HubSpot key is set, so nothing is copied from HubSpot.",
            "Add HUBSPOT_SERVICE_KEY to engine/.env and restart the backend.",
        )
    if not check.connected:
        return Finding(
            "problem",
            "HubSpot didn't accept the key, or can't be reached.",
            check.problem or SEE_THE_LOG,
        )
    reads = [scope for scope in check.scopes if scope.access == "read"]
    missing = [scope.label for scope in reads if scope.state == "no"]
    if missing:
        have = sum(scope.state == "yes" for scope in reads)
        return Finding(
            "problem",
            f"{have} of {len(reads)} read permissions. Missing: {', '.join(missing)}.",
            f"Add {'it' if len(missing) == 1 else 'them'} to the key in HubSpot (Settings, "
            "Integrations, Private apps).",
        )
    if any(scope.state == "unknown" for scope in reads):
        return Finding(
            "problem",
            "HubSpot didn't answer every permission check.",
            "Check again in a minute.",
        )
    if newest is not None and newest.status == "failed":
        return Finding(
            "problem",
            f"The last sync failed ({when_text(newest.started_at, now)}).",
            "Start one again on the HubSpot tab. " + SEE_THE_LOG,
        )
    running = " A sync is running now." if newest is not None and newest.status == "running" else ""
    if good is None or good.finished_at is None:
        return Finding(
            "problem",
            "No sync has finished yet." + running,
            "Start one on the HubSpot tab.",
        )
    if now - good.finished_at > stale_after:
        return Finding(
            "problem",
            f"The last good sync was {when_text(good.finished_at, now)}.{running}",
            "The daily copy may be off: check Schedules, or start a sync on the HubSpot tab.",
        )
    return Finding(
        "ok",
        f"Last sync {when_text(good.finished_at, now)}, "
        f"{plural(companies, 'company', 'companies')}.{running}",
    )


async def check_hubspot(ctx: Context) -> Finding:
    from core.hubspot import connection
    from core.hubspot.service import summary
    from core.hubspot.sync import last_good, recent_syncs

    if ctx.probes.hubspot_check is not None:
        check = await ctx.probes.hubspot_check(ctx.app, ctx.refresh)
    else:
        check = await connection.connection_check(ctx.app, refresh=ctx.refresh)
    async with ctx.sessions() as session:
        syncs = await recent_syncs(session, limit=1)
        newest = syncs[0] if syncs else None
        good_row = await last_good(session)
        counts = await summary(session)
    good = SyncOut.model_validate(good_row) if good_row is not None else None
    hours = ctx.settings.hubspot_sync_max_age_hours
    stale_after = timedelta(hours=2 * hours if hours > 0 else 48)
    return hubspot_finding(check, newest, good, counts.companies, ctx.now, stale_after)


# --- Signal Hire ------------------------------------------------------------------------------


def signalhire_finding(credits: int | None, error: Exception | None) -> Finding:
    if error is None and credits is not None:
        return Finding("ok", f"Key works. The account has {plural(credits, 'credit')}.")
    if isinstance(error, SignalHireError):  # its title and detail are our own words
        return Finding("problem", f"{error.title}.", error.detail)
    return Finding("problem", "The check of Signal Hire failed.", SEE_THE_LOG)


async def check_signalhire(ctx: Context) -> Finding:
    key = ctx.settings.signalhire_api_key
    if key is None or not key.get_secret_value():
        return Finding(
            "off",
            "No Signal Hire key is set. Staff counts come from HubSpot and Claude.",
            "Add SIGNALHIRE_API_KEY to engine/.env and restart the backend.",
        )
    try:
        credits = await ctx.probes.signalhire_credits(ctx.settings)
    except Exception as error:
        log.warning("health_signalhire_failed", extra={"kind": type(error).__name__})
        return signalhire_finding(None, error)
    return signalhire_finding(credits, None)


# --- Core Signal (PLAN-V30 T1-2) --------------------------------------------------------------

# What each answer to the free check means (PLAN-V30 choice 11): (the sentence, the next step).
CORESIGNAL_PROBLEMS: dict[int, tuple[str, str]] = {
    401: (
        "The key is wrong.",
        "Make a new key in Core Signal's dashboard, put it in the server's settings and restart "
        "the backend.",
    ),
    402: (
        "Out of credits until the plan's next month or a top-up.",
        "Top up in Core Signal's dashboard, or wait for the plan's next month. Searches still "
        "work: they are free.",
    ),
    403: (
        "The plan can't use this.",
        "Check the plan in Core Signal's dashboard: it must allow company searches.",
    ),
    429: ("Too many requests.", "Wait a minute, then check again."),
    503: ("Core Signal is busy.", "Check again in a few minutes."),
}
RAISE_BUDGET = (
    "To read more this month, raise the month's Core Signal budget in the server's settings "
    "and restart the backend."
)


@dataclass(frozen=True)
class CoreSignalFacts:
    key_set: bool
    listed: bool  # a project lists Core Signal as a source
    error: Exception | None  # the free check's failure
    usage: CoreSignalUsage | None  # this month, from the call log
    # Core Signal said the plan's credits are used up: this month's newest paid call got a 402,
    # or the newest balance was 0 (PLAN-V30's review). The free check, a search, never says so.
    out_of_credits: bool = False


def _coresignal_error_words(error: Exception) -> tuple[str, str]:
    """A failed check in plain words: never the error's own text."""
    if isinstance(error, CoreSignalTimeout):
        return "Core Signal didn't answer in time.", "Check again in a minute."
    if isinstance(error, CoreSignalError):
        if error.status in CORESIGNAL_PROBLEMS:
            return CORESIGNAL_PROBLEMS[error.status]
        if error.status is not None:
            return (
                f"Core Signal had a problem (error {error.status}).",
                "Check again in a few minutes. " + SEE_THE_LOG,
            )
        if isinstance(error, CoreSignalUnavailable):
            return (
                "Core Signal can't be reached.",
                "Check this computer's internet connection, then check again.",
            )
        return f"{error.title}.", error.detail  # our own words, like an answer we couldn't read
    return "The check of Core Signal failed.", SEE_THE_LOG


def _credits_left_words(usage: CoreSignalUsage) -> str:
    """ "1,840 credits left. ", from Core Signal's newest answer that said; empty before one."""
    if usage.credits_left is None:
        return ""
    return f"{plural(usage.credits_left, 'credit')} left. "


def _coresignal_usage_words(usage: CoreSignalUsage) -> str:
    """ "1,840 credits left. 660 used of 2,000 this month." """
    return _credits_left_words(usage) + usage.words


def coresignal_finding(facts: CoreSignalFacts, now: datetime) -> Finding:
    """Off without a key or with no project listing it; a problem for a failed free check, when
    Core Signal said the plan's credits are used up (a paid read's 402, or a balance of 0, until
    a paid read works again), and once paid reads stop for the month (or the budget is 0); watch,
    the tab's amber (PLAN-V30), from 80% of the month's budget until then; else OK, with the
    credits left, the month's use and the month's newest error."""
    if not facts.key_set and not facts.listed:
        return Finding(
            "off",
            "No Core Signal key is set, and no project lists Core Signal as a source.",
            "Once Levi agrees to its cost: add the Core Signal key to the server's settings, "
            "list Core Signal in the Lead Finder's rules, and restart the backend.",
        )
    if not facts.key_set:
        return Finding(
            "off",
            "No Core Signal key is set, so nothing is read from Core Signal.",
            "Add the Core Signal key to the server's settings and restart the backend.",
        )
    if not facts.listed:
        return Finding(
            "off",
            "The Core Signal key is set, but no project lists Core Signal as a source, so "
            "nothing is read from it.",
            "Once Levi agrees to its cost, list Core Signal in the Lead Finder's rules (its "
            "growth sources) and restart the backend.",
        )
    usage = facts.usage
    used = f" {_coresignal_usage_words(usage)}" if usage is not None else ""
    if facts.error is not None:
        sentence, next_step = _coresignal_error_words(facts.error)
        return Finding("problem", sentence + used, next_step)
    if facts.out_of_credits:  # a paid read was refused: a problem until one works again
        sentence, next_step = CORESIGNAL_PROBLEMS[402]
        return Finding("problem", sentence + used, next_step)
    if usage is None:
        return Finding("ok", "Working.")
    if usage.budget == 0:
        return Finding(
            "problem",
            "Working, but paid reads are off: the month's budget is 0 credits.",
            "To read companies, set a month's Core Signal budget in the server's settings and "
            "restart the backend.",
        )
    again = f"{usage.starts_again.day} {usage.starts_again:%b}"
    if usage.level == "stopped":
        return Finding(
            "problem",
            f"Working, but paid reads wait until {again}: {usage.used:,} of this month's "
            f"{usage.budget:,} credits are used. {_credits_left_words(usage)}".rstrip(),
            RAISE_BUDGET,
        )
    if usage.level == "amber":
        return Finding(
            "watch",
            f"Working. {_credits_left_words(usage)}{usage.used:,} used of {usage.budget:,} this "
            f"month: {usage.used_per_cent}% of the month's budget.",
            f"Paid reads stop at {usage.budget:,} credits until {again}. {RAISE_BUDGET}",
        )
    last = ""
    if usage.last_error is not None and usage.last_error_at is not None:
        last = f" Last error: {usage.last_error}, {when_text(usage.last_error_at, now)}."
    return Finding("ok", f"Working.{used}{last}")


async def check_coresignal(ctx: Context) -> Finding:
    key = ctx.settings.coresignal_api_key
    key_set = key is not None and bool(key.get_secret_value().strip())
    listed = ctx.probes.coresignal_listed(ctx.app)
    if not key_set or not listed:
        return coresignal_finding(CoreSignalFacts(key_set, listed, None, None), ctx.now)
    error: Exception | None = None
    try:
        await ctx.probes.coresignal_check(ctx.settings, ctx.sessions)
    except Exception as failure:
        log.warning("health_coresignal_failed", extra={"kind": type(failure).__name__})
        error = failure
    async with ctx.sessions() as session:
        usage = await usage_of(
            session, budget=ctx.settings.coresignal_monthly_credits, now=ctx.now, months=1
        )
        out = await out_of_credits(session, month_of(ctx.now))
    return coresignal_finding(CoreSignalFacts(True, True, error, usage, out), ctx.now)


# --- Email ------------------------------------------------------------------------------------


def email_finding(settings: Settings) -> Finding:
    """From the settings only: nothing is sent."""
    from core.email.sender import masked

    people = len(settings.lead_finder_notify_emails)
    who = (
        f" The run email goes to {plural(people, 'person', 'people')}."
        if people
        else " No one gets the run email yet: add people in Settings, Runs."
    )
    if settings.email_provider == "log":
        return Finding(
            "off",
            "Emails are written to the backend log, not sent." + who,
            "To send them, set EMAIL_PROVIDER=resend with EMAIL_API_KEY and EMAIL_FROM.",
        )
    missing = [
        name
        for name, value in (
            ("EMAIL_API_KEY", settings.email_api_key and settings.email_api_key.get_secret_value()),
            ("EMAIL_FROM", settings.email_from),
        )
        if not value
    ]
    if missing:
        return Finding(
            "problem",
            f"Email is set to Resend, but {' and '.join(missing)} "
            f"{'is' if len(missing) == 1 else 'are'} missing, so no email can go out.",
            "Add them to the server's settings and restart the backend.",
        )
    address = settings.email_from or ""
    if "<" in address:  # "Contour HQ <leads@...>": the part in the brackets
        address = address.split("<", 1)[1].rstrip("> ")
    domain = masked(address).removeprefix("***@")
    return Finding("ok", f"Sends through Resend, from an address at {domain}." + who)


async def check_email(ctx: Context) -> Finding:
    """Who gets the run email is a setting since PLAN-V37 (choice 20): the list in use counts."""
    from core.prefs.service import effective_settings

    async with ctx.sessions() as session:
        settings = await effective_settings(session, base=ctx.settings)
    return email_finding(settings)


# --- The tools (PLAN-V16 T2-8) ---------------------------------------------------------------

AREALYTICS_OFF = "Arealytics isn't connected: its site refused automated access (15 Nov)."
AREALYTICS_NEXT = "It waits on an API or written approval from Arealytics."


@dataclass(frozen=True)
class SourceFacts:
    on: bool
    has_login: bool
    paused_until: datetime | None
    pause_words: str | None
    problem_words: str | None
    problem_at: datetime | None
    last_read: datetime | None
    pages_today: int
    pages_limit: int
    records: int


def property_daily_finding(facts: SourceFacts, now: datetime) -> Finding:
    if not facts.on:
        return Finding(
            "off",
            "Property Daily is switched off, so nothing is read from it.",
            "Switch it on in Settings once its login is ready.",
        )
    if not facts.has_login:
        return Finding(
            "problem",
            "Property Daily is on, but no login is set, so nothing can be read.",
            "Add PROPERTY_DAILY_USERNAME and PROPERTY_DAILY_PASSWORD to the server's settings "
            "and restart the backend.",
        )
    if facts.paused_until is not None and facts.paused_until > now:
        return Finding(
            "problem",
            f"Paused until {when_text(facts.paused_until, now)}. {facts.pause_words or ''}".strip(),
            "Check the site by hand, then press Resume on the Sources tab.",
        )
    usage = f"{facts.pages_today:,} of {facts.pages_limit:,} pages today, "
    usage += f"{plural(facts.records, 'fact')} in our copy."
    if facts.problem_at is not None and (
        facts.last_read is None or facts.problem_at > facts.last_read
    ):
        return Finding(
            "problem",
            f"{facts.problem_words or 'The last page had a problem.'} {usage}",
            "Press Check now on the Sources tab. " + SEE_THE_LOG,
        )
    if facts.last_read is None:
        return Finding("ok", f"On, and not read yet. {usage}")
    return Finding("ok", f"Last read {when_text(facts.last_read, now)}. {usage}")


async def check_property_daily(ctx: Context) -> Finding:
    from core.api.sources import PROBLEM_WORDS
    from core.browser.reader import start_of_day
    from core.prefs.service import effective_settings
    from core.sources import store

    async with ctx.sessions() as session:
        settings = await effective_settings(session)
        state = await store.get_state(session, "property_daily")
        facts = SourceFacts(
            on=settings.property_daily_enabled,
            has_login=settings.property_daily_username is not None
            and settings.property_daily_password is not None,
            paused_until=state.paused_until if state else None,
            pause_words=PROBLEM_WORDS.get(state.pause_reason or "") if state else None,
            problem_words=PROBLEM_WORDS.get(state.last_problem or "") if state else None,
            problem_at=state.last_problem_at if state and state.last_problem else None,
            last_read=await store.last_good_read(session, "property_daily"),
            pages_today=await store.pages_since(session, "property_daily", start_of_day(ctx.now)),
            pages_limit=settings.source_pages_per_day,
            records=await store.count_records(session, "property_daily"),
        )
    return property_daily_finding(facts, ctx.now)


async def check_arealytics(ctx: Context) -> Finding:
    return Finding("off", AREALYTICS_OFF, AREALYTICS_NEXT)


# --- Outlook calendar (PLAN-V35 T6-2) -----------------------------------------------------------

OUTLOOK_NOT_LOADED = "Calendar isn't switched on for this backend."
OUTLOOK_KEYS_NEXT = "Add them to the server's settings and restart the backend."
OUTLOOK_RECONNECT_NEXT = "Each of them connects again from the profile menu."


def outlook_finding(missing: Sequence[str], facts: OutlookFacts | None, now: datetime) -> Finding:
    """From the settings and Calendar's own counts: Microsoft is never called. It names the
    missing keys (only an admin reads this), how many people are connected, and the last error
    in the plain words the person saw. Never a token, and never anyone's address."""
    if facts is None:
        return Finding("off", OUTLOOK_NOT_LOADED)
    if missing:
        names = " and ".join(missing)
        return Finding(
            "off",
            f"Calendar is off: {names} {'is' if len(missing) == 1 else 'are'} not set, so "
            "nobody can connect their Outlook calendar.",
            OUTLOOK_KEYS_NEXT,
        )
    people = plural(facts.connected, "person has", "people have")
    sentence = f"The Microsoft app's keys are set. {people} connected their Outlook calendar."
    last = ""
    if facts.last_error:
        when = f" ({when_text(facts.last_error_at, now)})" if facts.last_error_at else ""
        last = f" Last error{when}: {facts.last_error}"
    if facts.reconnect:
        again = plural(facts.reconnect, "person needs", "people need")
        return Finding(
            "watch", f"{sentence} {again} to connect again.{last}", OUTLOOK_RECONNECT_NEXT
        )
    return Finding("ok", sentence + last)


async def check_outlook(ctx: Context) -> Finding:
    reader = next(
        (spec.outlook_health for spec in ctx.app.state.apps if spec.outlook_health is not None),
        None,
    )
    if reader is None:
        return outlook_finding((), None, ctx.now)
    async with ctx.sessions() as session:
        facts = await reader(session)
    return outlook_finding(ctx.settings.calendar_missing, facts, ctx.now)


# --- Schedules --------------------------------------------------------------------------------


@dataclass(frozen=True)
class ScheduleState:
    id: Any
    job: str
    name: str
    enabled: bool
    state: str  # ok, problem or off
    next_run_at: datetime | None
    last_run_at: datetime | None
    last_status: str | None
    note: str | None  # why it is a problem, in plain words


def schedule_state(row: Schedule, now: datetime) -> ScheduleState:
    note: str | None = None
    if row.enabled:
        if row.last_status == "failed":
            note = f"It failed last time. {row.last_error or SEE_THE_LOG}"
        elif row.last_status == "skipped":
            note = f"It didn't start last time. {row.last_error or ''}".strip()
        elif (
            row.last_status == "starting"
            and row.last_run_at is not None
            and now - row.last_run_at > STUCK
        ):
            note = "It began starting and never finished."
        elif row.next_run_at is not None and now - row.next_run_at > OVERDUE:
            note = f"It was due at {when_text(row.next_run_at, now)} and hasn't started."
    state = "off" if not row.enabled else ("problem" if note else "ok")
    return ScheduleState(
        id=row.id,
        job=row.job,
        name=row.name,
        enabled=row.enabled,
        state=state,
        next_run_at=row.next_run_at,
        last_run_at=row.last_run_at,
        last_status=row.last_status,
        note=note,
    )


def schedules_finding(rows: Sequence[Schedule], now: datetime, loop_running: bool) -> Finding:
    states = [schedule_state(row, now) for row in rows]
    on = [item for item in states if item.enabled]
    if not on:
        return Finding("off", "Every schedule is off.", None, states)
    if not loop_running:
        return Finding(
            "problem",
            f"{plural(len(on), 'schedule is', 'schedules are')} on, but the scheduler isn't "
            "running in this backend, so none will start.",
            "Restart the backend. If the database was down when it started, start that first.",
            states,
        )
    bad = [item for item in on if item.state == "problem"]
    if bad:
        first = bad[0]
        more = f" And {plural(len(bad) - 1, 'other')}." if len(bad) > 1 else ""
        return Finding(
            "problem",
            f"{first.name}: {first.note}{more}",
            "Open Schedules to see why, then run it again or wait for its next time.",
            states,
        )
    upcoming = sorted(
        (item for item in on if item.next_run_at is not None),
        key=lambda item: item.next_run_at or now,
    )
    nxt = (
        f" Next: {upcoming[0].name}, {when_text(upcoming[0].next_run_at, now)}."
        if upcoming and upcoming[0].next_run_at is not None
        else ""
    )
    return Finding("ok", f"{plural(len(on), 'schedule')} on.{nxt}", None, states)


async def check_schedules(ctx: Context) -> Finding:
    from core.schedules.service import all_schedules

    async with ctx.sessions() as session:
        rows = await all_schedules(session)
    scheduler = getattr(ctx.app.state, "scheduler", None)
    loop_running = bool(scheduler is not None and getattr(scheduler, "running", False))
    return schedules_finding(rows, ctx.now, loop_running)


# --- Runs -------------------------------------------------------------------------------------

TAKE_OVER_SLOW = timedelta(minutes=10)  # a deploy's hand-over takes a minute or two
CUT_OFF_SHOWN = timedelta(hours=24)  # a run a restart cut off is shown for a day, then left be


@dataclass(frozen=True)
class CutOff:
    """A run a restart cut off (`interrupted`) that Resume can still continue."""

    id: uuid.UUID
    mode: str
    stopped_at: datetime | None


def _run_words(run: CutOff, now: datetime) -> str:
    stopped = f", stopped {when_text(run.stopped_at, now)}" if run.stopped_at else ""
    return f"run {str(run.id)[:8]} ({run.mode.replace('_', ' ')}{stopped})"


def runs_finding(
    engine: EngineState, going: int, cut_off: Sequence[CutOff], now: datetime
) -> Finding:
    """Can runs start in this backend, and did a restart cut one off that waits for Resume?"""
    if engine.mode == "waiting":
        since = engine.since or now
        if now - since < TAKE_OVER_SLOW:
            return Finding(
                "ok",
                f"Starting: since {when_text(since, now)} this backend waits for the one before "
                "it to stop, as it does after a deploy. Runs work again by themselves within a "
                "few minutes.",
            )
        return Finding(
            "problem",
            f"Runs can't start or be read: since {when_text(since, now)} this backend has "
            "waited for the one before it to stop.",
            "Check the deploy on DigitalOcean (the app's Activity tab). If it has finished and "
            "this stays, restart the backend.",
        )
    if engine.mode == "stopping":
        return Finding(
            "problem",
            "This backend is stopping, so runs can't start here.",
            "It comes back by itself after a restart or a deploy. Check again in a minute.",
        )
    if engine.mode == "off":
        return Finding(
            "problem",
            "The run engine didn't start in this backend, so runs can't start or be read.",
            "The database was out of reach when the backend started. Once the Database row is "
            "OK, restart the backend.",
        )
    ready = "Ready"
    if engine.since is not None:
        ready += f" since {when_text(engine.since, now)}"
        if engine.took_over:
            ready += ", when this backend took over from the one before it"
    going_words = f"{plural(going, 'run')} going" if going else "No run going"
    if cut_off:
        more = f" and {plural(len(cut_off) - 1, 'other')}" if len(cut_off) > 1 else ""
        return Finding(
            "problem",
            f"{ready}. {going_words}. A restart cut off {_run_words(cut_off[0], now)}{more}.",
            "Open it on the Runs page and press Resume: nothing resumes by itself. If it isn't "
            "needed, leave it; it drops off here a day after it stopped.",
        )
    return Finding("ok", f"{ready}. {going_words}.")


async def check_runs(ctx: Context) -> Finding:
    engine = engine_state(ctx.app)
    if engine.mode != "ready":
        return runs_finding(engine, 0, [], ctx.now)
    going = len(ctx.app.state.run_manager.active_run_ids)
    async with ctx.sessions() as session:
        rows = (
            await session.execute(
                select(Run.id, Run.mode, Run.counts, Run.finished_at)
                .where(Run.status == "interrupted", Run.finished_at >= ctx.now - CUT_OFF_SHOWN)
                .order_by(Run.finished_at.desc())
                .limit(20)
            )
        ).all()
    cut_off = [
        CutOff(row.id, row.mode, row.finished_at)
        for row in rows
        if RunCounts.model_validate(row.counts or {}).resumes < MAX_RESUMES
    ]
    return runs_finding(engine, going, cut_off, ctx.now)


# --- API --------------------------------------------------------------------------------------


def _moment(value: float | None) -> datetime | None:
    return None if value is None else datetime.fromtimestamp(value, tz=UTC)


def _log_hint(worst: EndpointTraffic, last: datetime | None, now: datetime, server: bool) -> str:
    """Where to read about a failed request: the log names the path and the cause."""
    where = "on DigitalOcean, the app's Runtime Logs" if server else "the backend's terminal"
    near = f" near {when_text(last, now)}" if last else ""
    if worst.last_error_status == 500:
        return f'Search the backend log ({where}) for "Unexpected error"{near}.'
    return f"Look in the backend log ({where}){near}."


def _not_ready_words(traffic: Traffic, engine: EngineState | None, now: datetime) -> str:
    """Why the backend answered 503 to some requests: on purpose, while a part wasn't ready."""
    first = _moment(traffic.first_unavailable_at)
    last = _moment(traffic.last_unavailable_at)
    when = f" {between_text(first, last, now)}" if first is not None and last is not None else ""
    count = f"{traffic.unavailable:,} of them"
    if engine is not None and engine.mode == "waiting":
        return (
            f'The backend answered "not ready yet" to {count}{when}, while it waits to take '
            "over the runs (see Runs)."
        )
    if (
        engine is not None
        and engine.took_over
        and engine.since is not None
        and last is not None
        and last <= engine.since
    ):
        return (
            f'The backend answered "not ready yet" to {count}{when}, while it took over the '
            "runs from the one before it."
        )
    return (
        f'The backend answered "not available" to {count}{when}, while a part it needs was out '
        "of reach. The other rows say if one still is."
    )


def api_finding(
    traffic: Traffic, now: datetime, engine: EngineState | None = None, *, server: bool = False
) -> Finding:
    """A problem only for real failures (500 and up, but not 503). A 503 is the backend saying
    on purpose that a part isn't ready (the run engine during a deploy, a database that is
    down): told in the sentence, never a problem here. The other rows cover those parts."""
    started = datetime.fromtimestamp(traffic.since, tz=UTC)
    span = (
        "in the last hour"
        if traffic.taken - traffic.since >= 59 * 60
        else f"since {when_text(started, now)}"
    )
    if traffic.errors:
        failed = [item for item in traffic.endpoints if item.errors]
        worst = failed[0]
        where = (
            f"all on {worst.method} {worst.path}"
            if len(failed) == 1
            else f"on {plural(len(failed), 'endpoint')}, most on {worst.method} {worst.path}"
        )
        last = _moment(worst.last_error_at)
        about = [f"error {worst.last_error_status}"] if worst.last_error_status else []
        if last is not None:
            about.append(f"the last at {when_text(last, now)}")
        tail = f" ({', '.join(about)})" if about else ""
        return Finding(
            "problem",
            f"{plural(traffic.errors, 'request')} failed {span}, {where}{tail}.",
            _log_hint(worst, last, now, server),
            traffic,
        )
    if not traffic.endpoints:
        return Finding("ok", f"No requests {span}.", None, traffic)
    sentence = f"{plural(traffic.requests, 'request')} {span}, none failed."
    if traffic.unavailable:
        sentence += " " + _not_ready_words(traffic, engine, now)
    return Finding("ok", sentence, None, traffic)


async def check_api(ctx: Context) -> Finding:
    traffic: ApiTraffic | None = getattr(ctx.app.state, "api_traffic", None)
    if traffic is None:
        return Finding("off", "This backend doesn't count its requests.", None, None)
    return api_finding(
        traffic.snapshot(), ctx.now, engine_state(ctx.app), server=ctx.settings.server_mode
    )


# --- The demo site (PLAN-V39 T3-1) -----------------------------------------------------------

# On the demo site no outside service is set up, on purpose: Claude, HubSpot and Outlook are
# stand-ins, and the rest is off. So no row tells anyone to add a key or a login: each says what
# the demo does in its place, with nothing to do next. The rows about our own parts (the
# database, the runs, the schedules and the API) are checked as on live.
DEMO_NO_KEY = "The demo needs no key."
DEMO_OFF_WORDS = "Off on the demo site: nothing here reaches {name}. " + DEMO_NO_KEY
DEMO_FINDINGS: dict[str, Finding] = {
    "claude": Finding(
        "ok",
        "A stand-in answers for Claude here, with made-up results. Nothing reaches Claude, and "
        "nothing is spent. " + DEMO_NO_KEY,
    ),
    "hubspot": Finding(
        "ok",
        "A stand-in answers for HubSpot here, with made-up companies. Nothing reaches HubSpot. "
        + DEMO_NO_KEY,
    ),
    "outlook": Finding(
        "ok",
        "A stand-in answers for Outlook here, with a made-up calendar. Nothing reaches "
        "Microsoft. " + DEMO_NO_KEY,
    ),
    "email": Finding(
        "off",
        "The demo sends no email: each one is written to the backend log instead. " + DEMO_NO_KEY,
    ),
    "signalhire": Finding("off", DEMO_OFF_WORDS.format(name="Signal Hire")),
    "coresignal": Finding("off", DEMO_OFF_WORDS.format(name="Core Signal")),
    "property_daily": Finding(
        "off", "Off on the demo site, which reads no real pages. The demo needs no login."
    ),
    "arealytics": Finding(
        "off", "Off on the demo site, which reads no real pages. The demo needs no login."
    ),
}


def for_the_demo(check: Check) -> Check:
    """The same row on the demo site: an outside service's check is never run, and says what the
    demo does in its place."""
    finding = DEMO_FINDINGS.get(check.id)
    if finding is None:
        return check

    async def said() -> Finding:
        return finding

    return Check(check.id, check.name, said)


# --- All of them ------------------------------------------------------------------------------


def all_checks(ctx: Context) -> list[Check]:
    """Every check, in the order the page lists them when all are well. On the demo site the
    outside services' rows say what stands in for them (`for_the_demo`)."""
    checks = every_check(ctx)
    return [for_the_demo(check) for check in checks] if ctx.settings.demo_mode else checks


def every_check(ctx: Context) -> list[Check]:
    """Live's checks."""
    return [
        Check("database", "Database", lambda: check_database(ctx)),
        Check("claude", "Claude", lambda: check_claude(ctx)),
        Check("hubspot", "HubSpot", lambda: check_hubspot(ctx)),
        Check("signalhire", "Signal Hire", lambda: check_signalhire(ctx)),
        Check("coresignal", "Core Signal", lambda: check_coresignal(ctx)),
        Check("email", "Email", lambda: check_email(ctx)),
        Check("outlook", "Outlook calendar", lambda: check_outlook(ctx)),
        Check("property_daily", "Property Daily", lambda: check_property_daily(ctx)),
        Check("arealytics", "Arealytics", lambda: check_arealytics(ctx)),
        Check("runs", "Runs", lambda: check_runs(ctx)),
        Check("schedules", "Schedules", lambda: check_schedules(ctx)),
        Check("api", "API", lambda: check_api(ctx)),
    ]
