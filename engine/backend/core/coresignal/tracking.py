"""Core Signal's monthly tracking (PLAN-V30 choice 15, T2-3): read again the companies we follow,
keep each month's numbers, and turn a big move into "Jump on this now".

- **Which companies** (TBC with Levi, L4): each project's own through `AppSpec.coresignal_tracked`
  (core/coresignal/tracked.py): the Lead Finder's open leads (A, B and Watch) with a website, and
  Companies' My accounts picks (each owner's newest list); and the companies with an active deal,
  from our HubSpot copy. One company is one website: listed twice, it is read once.
- **Privacy:** while `coresignal_hubspot_ok` is off (the default; PLAN-V29's L5 is still open
  with Levi), nothing that is in our HubSpot copy goes to Core Signal: no pick, no deal, no
  watchlist lead, and no lead whose website is a HubSpot company's. Only the website's domain or
  Core Signal's own id is sent, never a name.
- **The budget:** its own credits this month (purpose `tracking`, from the call log) stay within
  `coresignal_tracking_share` of `coresignal_monthly_credits` (half to start, TBC, A2); the
  month's budget still holds every call together (core/coresignal/ledger.py). The order: A
  leads, then B, Watch, picks and deals, and within each the oldest snapshot first (one never
  read first). It stops at the share, when the month's budget is spent, when Core Signal refuses
  the key or the plan, or after `MOST_FAILURES` failed reads in a row.
- **Each read** is by Core Signal's id when the company's snapshot has one, else by its website,
  with the purpose `tracking`. It becomes the company's snapshot for the month
  (core/coresignal/growth.py). A company read this month for any purpose (a research's read, a
  trigger's) isn't read again.
- **Big moves:** each new read is compared with the company's last snapshot (core/coresignal/
  moves.py), unless the record is another company's (a website our copy has wrong). Its new moves
  are saved in `core.coresignal_changes` (core/coresignal/changes.py), the one place My accounts,
  Today and the Overview read.

**The schedule** (`core.coresignal_tracking`, a job of the core's own): every Monday at 6:30 am
Melbourne time, after the HubSpot copy (6:00) and before My accounts' scan (7:00), **off** until a
Platform admin switches it on (it costs credits). A company is read at most once a month, so the
first Monday reads the month's list and the later Mondays only companies new to it. It skips
itself while Core Signal is off (no key, or no project lists it) or its share is used. One start
runs at a time in this backend, in the background; when the backend stops it is cancelled, and
the next start carries on with the companies not read yet. A key alone reads nothing: the live
app has one before Levi's OK, so both the start and the work itself check that a project has Core
Signal switched on (`AppSpec.uses_coresignal`, the test Admin's Health row uses for Off).

Log lines hold counts only: never a website, a name or a number of a company.
"""

import asyncio
import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, time
from decimal import ROUND_FLOOR, Decimal
from typing import Any, Final

from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.auth.features import APP_FEATURES
from core.config import Settings, get_settings
from core.coresignal import calls
from core.coresignal.alerts import alerts_address, subscribe_due, subscribe_tracked
from core.coresignal.changes import ChangeCompany, save_change
from core.coresignal.client import CREDITS_PER_COMPANY, CoreSignal, get_coresignal
from core.coresignal.errors import (
    CoreSignalError,
    CoreSignalMonthSpent,
    CoreSignalOutOfCredits,
    CoreSignalUnavailable,
)
from core.coresignal.growth import (
    GrowthSnapshot,
    domain_key,
    newest_by_domains,
    same_company,
    save_snapshot,
)
from core.coresignal.ledger import MONTH_ZONE, Month, month_of
from core.coresignal.moves import Move, moves_between
from core.coresignal.privacy import hubspot_domains, is_hubspot_company, may_send
from core.coresignal.record import GrowthRecord
from core.coresignal.tracked import TRACKED_ORDER, TrackedCompany, TrackedSource
from core.db.engine import get_sessionmaker
from core.hubspot.deals import active_deals
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from core.schedules.calc import Cadence
from core.schedules.jobs import (
    DefaultSchedule,
    JobContext,
    JobEstimate,
    JobPage,
    JobResult,
    JobSettingsError,
    JobSkipped,
    JobSpec,
)

log = logging.getLogger(__name__)

TRACKING_JOB: Final = "core.coresignal_tracking"
DEFAULT: Final = DefaultSchedule(
    cadence=Cadence(every=1, unit="weeks", weekday=0, at=time(6, 30)), enabled=False
)
MOST_FAILURES: Final = 3  # failed reads in a row: Core Signal is probably down, so it stops
# Failures that stop a start at once: the month is spent, the plan's credits are, or Core Signal
# refuses the key or the plan, or can't be reached.
STOPS: Final = (CoreSignalMonthSpent, CoreSignalOutOfCredits, CoreSignalUnavailable)

# --- The words (PLAN-V15's words for errors: what happened, then what to do) --------------------

NO_KEY: Final = "Core Signal isn't set up yet, so the tracking waits. Ask your Platform admin."
SWITCHED_OFF: Final = "Core Signal is switched off for now, so the tracking waits."
NO_SHARE: Final = "The tracking's share of Core Signal's credits is 0, so it reads nothing."
STILL_RUNNING: Final = "The tracking is still reading. It carries on by itself."
DESCRIBE: Final = (
    "Reads again, once a month each, the open leads (A, B and Watch), the My accounts picks and "
    "the companies with an active deal, within its share of the month's Core Signal credits. A "
    "big move becomes Jump on this now."
)
HUBSPOT_OFF: Final = (
    " Companies in our HubSpot copy wait for Levi's OK, so only leads that aren't in HubSpot are "
    "read for now."
)


def share_used_words(used: int, share: int, again: date) -> str:
    return (
        f"This month's tracking share is used ({used:,} of {share:,} credits). It reads again "
        f"from {again.day} {again:%b}."
    )


# --- Which companies, in which order --------------------------------------------------------------


def share_credits(settings: Settings) -> int:
    """The tracking's credits for a month: its share of the month's budget, rounded down."""
    share = Decimal(str(settings.coresignal_tracking_share))
    whole = Decimal(settings.coresignal_monthly_credits) * share
    return int(whole.to_integral_value(rounding=ROUND_FLOOR))


async def deal_companies(session: AsyncSession) -> list[TrackedCompany]:
    """The companies with an active deal, from our HubSpot copy: each once."""
    with_deal = active_deals().with_only_columns(HubSpotDeal.hubspot_company_id)
    rows = await session.execute(
        select(HubSpotCompany.hubspot_id, HubSpotCompany.domain, HubSpotCompany.name)
        .where(HubSpotCompany.hubspot_id.in_(with_deal))
        .order_by(HubSpotCompany.hubspot_id)
    )
    return [
        TrackedCompany(
            kind="deal",
            domain=row.domain,
            hubspot_id=row.hubspot_id,
            from_hubspot=True,
            name=row.name,
        )
        for row in rows
    ]


@dataclass(frozen=True)
class Planned:
    """One company to read: its website's key, what we know of it, and its newest snapshot."""

    domain: str
    company: TrackedCompany
    last: GrowthSnapshot | None


@dataclass(frozen=True)
class Plan:
    """What a start reads, in order, and why the rest isn't read."""

    to_read: list[Planned]
    allowed: list[str]  # every website the privacy rule lets go to Core Signal (for alerts)
    tracked: int  # companies on the lists, each website once
    no_website: int  # listed without a website we can read
    held_back: int  # in our HubSpot copy while HubSpot companies may not go to Core Signal
    read_already: int  # read this month already, for any purpose


def _order(company: TrackedCompany) -> int:
    return TRACKED_ORDER.index(company.kind)


async def plan_reads(
    session: AsyncSession,
    tracked: Sequence[TrackedCompany],
    *,
    settings: Settings,
    month: Month,
) -> Plan:
    """The companies to read this month, in order (see the module text). Free: our own tables
    only."""
    by_domain: dict[str, TrackedCompany] = {}
    no_website = 0
    for company in sorted(tracked, key=_order):
        key = domain_key(company.domain)
        if key is None:
            no_website += 1
            continue
        known = by_domain.get(key)
        if known is None:
            by_domain[key] = company
        elif company.from_hubspot or company.hubspot_id:
            # The first (most important) list keeps its place; it learns it is a HubSpot company.
            by_domain[key] = replace(
                known,
                hubspot_id=known.hubspot_id or company.hubspot_id,
                from_hubspot=True,
            )
    in_copy = await hubspot_domains(session, by_domain)
    allowed: dict[str, TrackedCompany] = {}
    held_back = 0
    for key, company in by_domain.items():
        hubspot_id = company.hubspot_id or in_copy.get(key)
        hubspot_company = is_hubspot_company(
            from_hubspot=company.from_hubspot, hubspot_id=hubspot_id
        )
        if not may_send(settings, hubspot_company=hubspot_company):
            held_back += 1
            continue
        allowed[key] = replace(company, hubspot_id=hubspot_id)
    snapshots = await newest_by_domains(session, allowed)
    planned: list[Planned] = []
    read_already = 0
    for key, company in allowed.items():
        last = snapshots.get(key)
        if last is not None and last.month >= month.first:
            read_already += 1
            continue
        planned.append(Planned(key, company, last))
    oldest = datetime.min.replace(tzinfo=UTC)
    planned.sort(
        key=lambda item: (_order(item.company), item.last.read_at if item.last else oldest)
    )
    return Plan(planned, list(allowed), len(by_domain), no_website, held_back, read_already)


# --- One start ---------------------------------------------------------------------------------


@dataclass
class Outcome:
    """What one start did: counts only."""

    month: str
    share: int = 0  # the tracking's credits for the month
    used_before: int = 0  # its credits this month before this start
    tracked: int = 0
    no_website: int = 0
    held_back: int = 0
    read_already: int = 0
    read: int = 0  # reads that found the company (paid)
    unknown: int = 0  # Core Signal didn't know it (free)
    failed: int = 0
    left: int = 0  # not read: the share was used, or it stopped
    moves: int = 0  # new big moves saved
    credits: int = 0  # this start's credits, by our count (a timeout counts: it may be charged)
    stopped: str | None = None  # why it stopped early, in plain words
    subscribed: int = 0  # companies subscribed to change alerts (T2-5; off by default)
    subscribe_problem: str | None = None
    done: list[str] = field(default_factory=list)  # the domains read (tests only; never logged)

    def log_fields(self) -> dict[str, Any]:
        return {
            "month": self.month,
            "tracked": self.tracked,
            "held_back": self.held_back,
            "read_already": self.read_already,
            "read": self.read,
            "unknown": self.unknown,
            "failed": self.failed,
            "left": self.left,
            "moves": self.moves,
            "credits": self.credits,
            "stopped": self.stopped is not None,
            "subscribed": self.subscribed,
        }


type ClientSource = Callable[[Settings], CoreSignal | None]
type Clock = Callable[[], datetime]


def _utcnow() -> datetime:
    return datetime.now(UTC)


class Tracker:
    """Runs the month's tracking in the background, one start at a time (see the module text).
    The app keeps one (`tracker_of`); a test makes its own with a fake Core Signal."""

    def __init__(
        self,
        *,
        sessions: async_sessionmaker[AsyncSession],
        sources: Callable[[], Sequence[TrackedSource]],
        switched_on: Callable[[], bool],
        coresignal: ClientSource | None = None,
        clock: Clock = _utcnow,
    ) -> None:
        self.sessions = sessions
        self.sources = sources
        # Whether a project has Core Signal switched on now (`AppSpec.uses_coresignal`, the same
        # test as Health's Off). A key alone reads nothing: the live app has one before Levi's OK.
        self.switched_on = switched_on
        self._given = coresignal  # a test's fake, never closed here
        self.clock = clock
        self.last: Outcome | None = None
        self._task: asyncio.Task[None] | None = None
        self._starting = asyncio.Lock()

    def running(self) -> bool:
        return self._task is not None and not self._task.done()

    async def begin(self, settings: Settings, now: datetime) -> str:
        """Starts a start in the background; its ref for the Schedules page. `JobSkipped` while
        one runs here, and when the month's share is used."""
        async with self._starting:
            if self.running():
                raise JobSkipped(STILL_RUNNING)
            if not self.switched_on():
                raise JobSkipped(SWITCHED_OFF)
            month = month_of(now)
            share = share_credits(settings)
            if share < CREDITS_PER_COMPANY:
                raise JobSkipped(NO_SHARE)
            async with self.sessions() as session:
                used = await calls.month_credits(session, month, purpose="tracking")
            if used + CREDITS_PER_COMPANY > share:
                raise JobSkipped(share_used_words(used, share, month.next_first))
            self._task = asyncio.create_task(
                self._guarded(settings, now), name="coresignal-tracking"
            )
        return f"coresignal-tracking:{month.name}"

    async def stop(self) -> None:
        """When the backend stops: the start is cancelled. The next one carries on."""
        task, self._task = self._task, None
        if task is not None and not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def wait(self) -> None:
        """Until the start begun last has ended (for tests)."""
        if self._task is not None:
            await asyncio.gather(self._task, return_exceptions=True)

    async def _guarded(self, settings: Settings, now: datetime) -> None:
        try:
            await self.run(settings, now)
        except asyncio.CancelledError:
            log.info("coresignal_tracking_stopped")
            raise
        except Exception as error:
            log.exception("coresignal_tracking_failed", extra={"kind": type(error).__name__})

    def _client(self, settings: Settings) -> tuple[CoreSignal | None, bool]:
        """The client, and whether it is ours to close."""
        if self._given is not None:
            return self._given(settings), False
        return get_coresignal(settings), True

    async def gather(self) -> list[TrackedCompany]:
        """Every project's tracked companies, and the companies with an active deal. A project
        whose hook fails is left out, with a log line: the others are still read."""
        found: list[TrackedCompany] = []
        for source in self.sources():
            try:
                async with self.sessions() as session:
                    found.extend(await source(session))
            except Exception as error:
                log.warning("coresignal_tracked_hook_failed", extra={"kind": type(error).__name__})
        async with self.sessions() as session:
            found.extend(await deal_companies(session))
        return found

    async def run(self, settings: Settings, now: datetime) -> Outcome:
        """One start (see the module text). Tests await it."""
        month = month_of(now)
        outcome = Outcome(month=month.name, share=share_credits(settings))
        self.last = outcome
        if not self.switched_on():  # checked again: nothing is read or paid while it is off
            outcome.stopped = SWITCHED_OFF
            log.info("coresignal_tracking_done", extra=outcome.log_fields())
            return outcome
        tracked = await self.gather()
        async with self.sessions() as session:
            outcome.used_before = await calls.month_credits(session, month, purpose="tracking")
            plan = await plan_reads(session, tracked, settings=settings, month=month)
        outcome.tracked, outcome.no_website = plan.tracked, plan.no_website
        outcome.held_back, outcome.read_already = plan.held_back, plan.read_already
        client, owned = self._client(settings)
        if client is None:
            outcome.stopped = NO_KEY
            outcome.left = len(plan.to_read)
        else:
            try:
                await self._read_all(client, plan.to_read, outcome, month)
                await self._subscribe(client, settings, plan.allowed, outcome)
            finally:
                if owned:
                    close = getattr(client, "aclose", None)
                    if close is not None:
                        await close()
        log.info("coresignal_tracking_done", extra=outcome.log_fields())
        return outcome

    async def _subscribe(
        self, client: CoreSignal, settings: Settings, allowed: Sequence[str], outcome: Outcome
    ) -> None:
        """Change alerts (T2-5), only while they are on: the Core Signal ids of the companies
        the privacy rule lets go, when a subscription is due. Nothing is sent otherwise."""
        if alerts_address(settings) is None:
            return
        async with self.sessions() as session:
            due = await subscribe_due(session, self.clock())
            snapshots = await newest_by_domains(session, allowed) if due else {}
        ids = sorted(
            {item.coresignal_id for item in snapshots.values() if item.coresignal_id is not None}
        )
        done = await subscribe_tracked(client, settings, ids, due=due)
        outcome.subscribed, outcome.subscribe_problem = done.ids, done.problem

    async def _read_all(
        self, client: CoreSignal, planned: Sequence[Planned], outcome: Outcome, month: Month
    ) -> None:
        failures = 0
        for place, item in enumerate(planned):
            if outcome.used_before + outcome.credits + CREDITS_PER_COMPANY > outcome.share:
                outcome.stopped = share_used_words(
                    outcome.used_before + outcome.credits, outcome.share, month.next_first
                )
                outcome.left = len(planned) - place
                return
            try:
                record = await self._read_one(client, item)
            except CoreSignalError as error:
                if error.maybe_charged:  # a timeout, a 5xx, or lost after it was sent
                    outcome.credits += CREDITS_PER_COMPANY
                if isinstance(error, STOPS):
                    outcome.stopped = f"{error.title}. {error.detail}"
                    outcome.left = len(planned) - place
                    return
                outcome.failed += 1
                failures += 1
            else:
                failures = 0
                if record is None:
                    outcome.unknown += 1
                else:
                    outcome.credits += CREDITS_PER_COMPANY
                    outcome.read += 1
                    outcome.done.append(item.domain)
                    outcome.moves += await self._keep(item, record)
            if failures >= MOST_FAILURES:
                outcome.stopped = "Core Signal failed several times in a row, so it stopped."
                outcome.left = len(planned) - place - 1
                return

    async def _read_one(self, client: CoreSignal, item: Planned) -> GrowthRecord | None:
        last = item.last
        if last is not None and last.coresignal_id is not None:
            return await client.company_by_id(last.coresignal_id, purpose="tracking")
        return await client.company_by_website(item.domain, purpose="tracking")

    async def _keep(self, item: Planned, record: GrowthRecord) -> int:
        """Saves the read as the month's snapshot, and its new big moves. Gives how many."""
        read_at = self.clock()
        last = item.last
        company = item.company
        moves: tuple[Move, ...] = ()
        if company.name is None or not record.name or same_company(company.name, record.name):
            moves = moves_between(
                last.record if last is not None else None,
                record,
                older_read_on=last.read_at.astimezone(MONTH_ZONE).date() if last else None,
                newer_read_on=read_at.astimezone(MONTH_ZONE).date(),
            )
        async with self.sessions() as session:
            await save_snapshot(
                session,
                domain=item.domain,
                record=record,
                purpose="tracking",
                read_at=read_at,
                hubspot_company_id=company.hubspot_id,
            )
            saved = 0
            if moves:
                where = ChangeCompany(
                    domain=item.domain,
                    hubspot_id=company.hubspot_id,
                    app=None if company.hubspot_id else company.app,
                    name=company.name or record.name,
                    link=company.link,
                )
                kept = await save_change(
                    session,
                    source="tracking",
                    at=read_at,
                    company=where,
                    moves=moves,
                    coresignal_id=record.coresignal_id,
                    numbers=numbers_of(record),
                )
                saved = 0 if kept is None else len(kept.moves)
            await session.commit()
        return saved


def numbers_of(record: GrowthRecord) -> dict[str, Any]:
    """The headline numbers a change keeps: company numbers only."""
    return {
        "headcount": record.headcount_now,
        "headcount_12m_ago": record.headcount_year_ago,
        "headcount_au": record.headcount_au,
        "au_scope": record.au_scope,
        "open_jobs": record.open_jobs,
    }


# --- The schedule ------------------------------------------------------------------------------


def _sessions(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    found: async_sessionmaker[AsyncSession] | None = getattr(app.state, "session_factory", None)
    return found or get_sessionmaker()


def tracked_sources(app: FastAPI) -> list[TrackedSource]:
    """Each project's `AppSpec.coresignal_tracked`, in the order the projects are listed."""
    return [
        source
        for spec in getattr(app.state, "apps", [])
        if (source := getattr(spec, "coresignal_tracked", None)) is not None
    ]


def tracker_of(app: FastAPI) -> Tracker:
    """The app's tracker, made on first use. A test puts its own in app.state."""
    tracker: Tracker | None = getattr(app.state, "coresignal_tracker", None)
    if tracker is None:
        tracker = Tracker(
            sessions=_sessions(app),
            sources=lambda: tracked_sources(app),
            switched_on=lambda: coresignal_on(app),
        )
        app.state.coresignal_tracker = tracker
    return tracker


def coresignal_on(app: FastAPI) -> bool:
    """Whether a project has Core Signal switched on now: Health's own test (its Off)."""
    from core.health.checks import coresignal_listed

    return coresignal_listed(app)


async def _settings(app: FastAPI) -> Settings:
    from core.prefs.service import effective_settings

    async with _sessions(app)() as session:
        return await effective_settings(session)


def _off_reason(app: FastAPI, settings: Settings) -> str | None:
    """Why the tracking can't read now: no key, or no project has Core Signal switched on. Both
    must be there: the live app has a key before Levi's OK, and a key alone reads nothing."""
    secret = settings.coresignal_api_key
    if secret is None or not secret.get_secret_value().strip():
        return NO_KEY
    if not coresignal_on(app):
        return SWITCHED_OFF
    return None


async def start_tracking(context: JobContext) -> JobResult:
    settings = await _settings(context.app)
    reason = _off_reason(context.app, settings)
    if reason is not None:
        raise JobSkipped(reason)
    return JobResult(ref=await tracker_of(context.app).begin(settings, context.now))


async def tracking_running(context: JobContext) -> bool:
    return tracker_of(context.app).running()


async def estimate_tracking(context: JobContext) -> JobEstimate:
    """No Claude money: it spends Core Signal credits, said in words."""
    settings = await _settings(context.app)
    month = month_of(context.now)
    share = share_credits(settings)
    async with _sessions(context.app)() as session:
        used = await calls.month_credits(session, month, purpose="tracking")
    problem = _off_reason(context.app, settings)
    if problem is None and tracker_of(context.app).running():
        problem = STILL_RUNNING
    if problem is None and used + CREDITS_PER_COMPANY > share:
        problem = (
            NO_SHARE
            if share < CREDITS_PER_COMPANY
            else share_used_words(used, share, month.next_first)
        )
    room = max(0, share - used) // CREDITS_PER_COMPANY
    zero = Decimal(0)
    return JobEstimate(
        valid=True,
        problem=problem,
        typical_usd=zero,
        worst_usd=zero,
        cap_usd=zero,
        daily_left_usd=zero,
        basis=(
            f"No Claude money. Core Signal credits: {CREDITS_PER_COMPANY} a company read, within "
            f"its share of {share:,} this month ({used:,} used), so up to {room:,} more companies."
        ),
    )


def describe_tracking(settings: dict[str, Any]) -> str:
    if get_settings().coresignal_hubspot_ok:
        return DESCRIBE
    return DESCRIBE + HUBSPOT_OFF


def check_tracking_settings(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError("The tracking has no choices of its own.")
    return {}


JOB: Final = JobSpec(
    key=TRACKING_JOB,
    project="core",
    title="Core Signal: the monthly tracking",
    start=start_tracking,
    running=tracking_running,
    default=DEFAULT,
    estimate=estimate_tracking,
    describe=describe_tracking,
    check_settings=check_tracking_settings,
    # Who sees it run (PLAN-V36 choice 18): Companies or any Lead Finder tick. Its growth signs
    # show on Companies.
    ticks=("companies.companies", *APP_FEATURES["lead_finder"]),
    # Companies, or else Results for someone with the Lead Finder only (PLAN-V36 T5-3)
    pages=(
        JobPage("/companies", ("companies.companies",)),
        JobPage("/results", ("lead_finder.results",)),
    ),
)


async def stop_tracking(app: FastAPI) -> None:
    """When the backend stops: a start running here is cancelled (the next carries on)."""
    tracker: Tracker | None = getattr(app.state, "coresignal_tracker", None)
    if tracker is not None:
        await tracker.stop()
