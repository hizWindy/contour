"""Deal reviews made ahead each morning (PLAN-V31 T1-4, choice 10): `companies.deal_reviews_ahead`.

- **When:** every day at 6:15 am Melbourne time (TBC, A3), after the 6:00 HubSpot sync and before
  search ahead (6:30) and the pre-reads (6:40). On a Saturday or a Sunday it skips itself. It is off
  until a person switches it on (Admin, Schedules), and it runs only while deal reviews are on.
- **Which deals:** each active deal (`core.hubspot.deals.active_deals`) whose saved review is
  stale, the most recently changed first. The saved review is the deal's newest ready review made
  without a research report, which everyone with the Deals tick may see. It is stale when:
  - there is none;
  - it is older than the deal's last change in our HubSpot copy (`hubspot_updated_at`, HubSpot's
    "Last modified date", read by the sync);
  - or it would be older than `deal_review_reuse_days` (7) before today ends in Melbourne. The
    deal page shows a ready review only that long, so last Monday's morning review is made again
    this Monday morning, not left to run out a few minutes after the job looked.
- **How:** with the deal review's own code (`review.py`): `start_review` saves it, and the Deals
  tab's runner writes it. So a deal opened after the job shows its review at once, free, as a ready
  review from the last 7 days. Each is made without a research report and with nobody behind it
  (`ReviewContext.made_ahead`).
- **At once:** up to `deal_reviews_ahead_at_once` (3, TBC A3) reviews at a time. Each Claude
  request still waits for a place in Claude's Jobs lane (`claude_jobs_concurrency`, 1 today), so
  3 at once needs that lane at 3 too.
- **Its cap:** `deal_reviews_ahead_cap_usd` (US$5 a day, TBC A3), apart from the cap for the
  reviews people start: neither counts the other's (the search log's note "made ahead"). Before
  each review it holds what a review costs (today's average for the morning's reviews, or US$0.05
  before one has cost anything, TBC) for each review still running and for the next one. When
  that would pass the cap, it stops. The daily limit for all Claude spending stops it too.

Its ref is `deal-reviews-ahead:<date>`, not a run. When the backend stops, the job starts no more
reviews, and the ones running stop with the deal review runner (`stop_deal_reviews` in app.py).
No name of a deal, a company or a person goes to a log line here.
"""

import asyncio
import contextlib
import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from typing import Any, Final, cast

from fastapi import FastAPI
from sqlalchemy import Select, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.deals import review as reviews
from apps.companies.deals.checks import MELBOURNE
from apps.companies.deals.models import DealReview
from apps.companies.deals.review import ReviewContext, ReviewRefused, ReviewRunner
from core.claude.client import Claude, configure_claude, get_claude
from core.config import Settings
from core.db.engine import get_sessionmaker
from core.hubspot.deals import active_deals
from core.hubspot.models import HubSpotDeal
from core.prefs.service import effective_settings
from core.runs.estimate import jobs_left
from core.schedules.calc import Cadence
from core.schedules.jobs import (
    DefaultSchedule,
    JobContext,
    JobEstimate,
    JobResult,
    JobSettingsError,
    JobSkipped,
)

log = logging.getLogger(__name__)

DEAL_REVIEWS_AHEAD: Final = "companies.deal_reviews_ahead"
DEFAULT: Final = DefaultSchedule(
    cadence=Cadence(every=1, unit="days", at=time(6, 15)), enabled=False
)
MAX_DEALS: Final = 300  # the most one morning looks at; its cap usually stops it first
TYPICAL_REVIEW_USD: Final = Decimal("0.05")  # TBC: T1-6 measures what a review costs

WEEKEND: Final = "It's the weekend. The morning deal reviews run on weekdays."
REVIEWS_OFF: Final = "Deal reviews are switched off in Admin, Settings."
STILL_RUNNING: Final = "This morning's deal reviews are still running."
CAP_SPENT: Final = "Today's morning deal reviews have already spent their cap."
DAILY_LIMIT: Final = "The daily limit for all Claude spending is used up."
NO_CHOICES: Final = (
    "The morning deal reviews have no choices here. Their cap and how many run at once are on "
    "Admin, Settings."
)
# Why a morning stopped early, for its log line and the tests.
STOP_CAP: Final = "It stopped at its cap for the day."
STOP_DAILY: Final = "It stopped at the daily limit for all Claude spending."
STOP_CLAUDE: Final = "It stopped because Claude isn't set up."
STOP_FAULT: Final = "It stopped because something went wrong on our side."
STOPS: Final = {"day_cap": STOP_CAP, "daily_limit": STOP_DAILY, "claude_setup": STOP_CLAUDE}


# --- The app's parts ---------------------------------------------------------------------------


def _state(app: FastAPI) -> dict[str, Any]:
    state: dict[str, Any] | None = getattr(app.state, "deal_reviews_ahead", None)
    if state is None:
        state = {"task": None}
        app.state.deal_reviews_ahead = state
    return state


def _sessions(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    found: async_sessionmaker[AsyncSession] | None = getattr(app.state, "session_factory", None)
    return found or get_sessionmaker()


def _claude_of(app: FastAPI) -> Claude:
    """The app's own Claude when it has one (the fake backend's), else the shared one."""
    own = getattr(app.state, "claude_provider", None)
    return cast(Claude, own()) if own is not None else get_claude()


def runner_of(app: FastAPI) -> ReviewRunner:
    """The Deals tab's runner (`api_deals.deal_review_runner`), made by whichever asks first, so
    the backend stops the morning's reviews with the others (`stop_deal_reviews`)."""
    runner: ReviewRunner | None = getattr(app.state, "deal_review_runner", None)
    if runner is None:
        runner = ReviewRunner(sessions=_sessions(app), claude=lambda: _claude_of(app))
        app.state.deal_review_runner = runner
    return runner


# --- Which deals ---------------------------------------------------------------------------------


def stale_before(settings: Settings, now: datetime) -> datetime:
    """A saved review made before this is stale: it would be older than `deal_review_reuse_days`
    before today ends in Melbourne, so the deal page would stop showing it during the day."""
    tomorrow = now.astimezone(MELBOURNE).date() + timedelta(days=1)
    day_end = datetime.combine(tomorrow, time(0), tzinfo=MELBOURNE)
    return (day_end - timedelta(days=settings.deal_review_reuse_days)).astimezone(UTC)


def _stale(since: datetime) -> Select[str]:
    """The active deals whose saved review is stale (see the module text)."""
    saved = (
        select(DealReview.hubspot_deal_id, func.max(DealReview.created_at).label("made_at"))
        .where(DealReview.status == "ready", DealReview.report_used.is_(False))
        .group_by(DealReview.hubspot_deal_id)
        .subquery("saved")
    )
    deal = HubSpotDeal
    return (
        active_deals()
        .with_only_columns(deal.hubspot_deal_id)
        .outerjoin(saved, saved.c.hubspot_deal_id == deal.hubspot_deal_id)
        .where(
            or_(
                saved.c.made_at.is_(None),
                saved.c.made_at < since,
                saved.c.made_at < deal.hubspot_updated_at,
            )
        )
    )


async def stale_deals(
    session: AsyncSession, since: datetime, *, limit: int = MAX_DEALS
) -> list[str]:
    """The deals to review this morning, the most recently changed first."""
    deal = HubSpotDeal
    rows = await session.scalars(
        _stale(since)
        .order_by(deal.hubspot_updated_at.desc().nulls_last(), deal.hubspot_deal_id)
        .limit(limit)
    )
    return list(rows)


async def still_stale(session: AsyncSession, deal_id: str, since: datetime) -> bool:
    """Whether the deal still needs a review: someone may have opened it since the list was made."""
    found = await session.scalar(_stale(since).where(HubSpotDeal.hubspot_deal_id == deal_id))
    return found is not None


# --- One morning ---------------------------------------------------------------------------------


@dataclass
class Morning:
    """What one morning did, for its log line and the tests."""

    reviewed: int = 0
    failed: int = 0
    skipped: int = 0  # reviewed by someone since the list was made, or gone from our copy
    spent_usd: Decimal = Decimal(0)
    stopped: str | None = None

    def log_extra(self) -> dict[str, Any]:
        return {
            "reviewed": self.reviewed,
            "failed": self.failed,
            "skipped": self.skipped,
            "spent_usd": str(self.spent_usd),
            "stopped": self.stopped,
        }


async def _settle(
    sessions: async_sessionmaker[AsyncSession],
    going: dict[asyncio.Task[None], uuid.UUID],
    morning: Morning,
    *,
    every: bool,
) -> None:
    """Waits for a review to end (every one, with `every`), and counts how each ended."""
    done, _ = await asyncio.wait(
        list(going), return_when=asyncio.ALL_COMPLETED if every else asyncio.FIRST_COMPLETED
    )
    async with sessions() as session:
        for task in done:
            row = await session.get(DealReview, going.pop(task))
            if row is None:
                continue
            morning.spent_usd += row.cost_usd
            if row.status == "ready":
                morning.reviewed += 1
                continue
            morning.failed += 1
            stop = STOPS.get(str((row.facts or {}).get("error_code")))
            if stop is not None:
                morning.stopped = stop


async def review_ahead(app: FastAPI, settings: Settings, now: datetime | None = None) -> Morning:
    """One morning's deal reviews, to the end, up to `deal_reviews_ahead_at_once` at a time."""
    now = now or datetime.now(UTC)
    sessions = _sessions(app)
    runner = runner_of(app)
    context = ReviewContext.made_ahead(settings)
    cap = settings.deal_reviews_ahead_cap_usd
    since = stale_before(settings, now)
    morning = Morning()
    going: dict[asyncio.Task[None], uuid.UUID] = {}
    try:
        async with sessions() as session:
            deals = await stale_deals(session, since)
        for deal_id in deals:
            while len(going) >= settings.deal_reviews_ahead_at_once:
                await _settle(sessions, going, morning, every=False)
            if morning.stopped is not None:
                break
            async with sessions() as session:
                # What is spent, and a hold for each review still running and for this one: what
                # one cost today on average, or the usual cost before one has cost anything.
                spent, paid_for = await reviews.reviewed_today(session, now, ahead=True)
                each = spent / paid_for if paid_for and spent > 0 else TYPICAL_REVIEW_USD
                if spent + each * (len(going) + 1) > cap:
                    morning.stopped = STOP_CAP
                    break
                if not await still_stale(session, deal_id, since):
                    morning.skipped += 1
                    continue
                try:
                    started = await reviews.start_review(
                        session,
                        deal_id,
                        settings=settings,
                        reports=False,
                        made_by=None,
                        again=True,  # the list says it is stale, even while it is reused
                        ahead=True,
                        running=runner.running,
                        now=now,
                    )
                except ReviewRefused as refused:
                    if refused.code == "deal_not_found":  # gone from our copy since the list
                        morning.skipped += 1
                        continue
                    morning.stopped = refused.detail  # switched off, or its cap is spent
                    break
            if not started.new:  # someone's review of it is running
                morning.skipped += 1
                continue
            going[runner.start(started.review.id, context)] = started.review.id
        while going:
            await _settle(sessions, going, morning, every=True)
    except asyncio.CancelledError:
        log.info("deal_reviews_ahead_stopped", extra=morning.log_extra())
        raise
    except Exception:
        # The reviews already started finish on their own, in the runner.
        morning.stopped = STOP_FAULT
        log.exception("deal_reviews_ahead_failed", extra=morning.log_extra())
        return morning
    log.info("deal_reviews_ahead_done", extra=morning.log_extra())
    return morning


# --- The schedule --------------------------------------------------------------------------------


async def _settings(app: FastAPI) -> Settings:
    async with _sessions(app)() as session:
        return await effective_settings(session)


async def start_deal_reviews_ahead(context: JobContext) -> JobResult:
    local = context.now.astimezone(MELBOURNE)
    if local.weekday() >= 5:
        raise JobSkipped(WEEKEND)
    settings = await _settings(context.app)
    if not settings.deal_review_enabled:
        raise JobSkipped(REVIEWS_OFF)
    state = _state(context.app)
    task: asyncio.Task[Morning] | None = state["task"]
    if task is not None and not task.done():
        raise JobSkipped(STILL_RUNNING)
    async with _sessions(context.app)() as session:
        spent = await reviews.spent_today(session, context.now, ahead=True)
    if spent >= settings.deal_reviews_ahead_cap_usd:
        raise JobSkipped(CAP_SPENT)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    state["task"] = asyncio.create_task(
        review_ahead(context.app, settings, context.now), name="deal-reviews-ahead"
    )
    return JobResult(ref=f"deal-reviews-ahead:{local.date().isoformat()}")


async def deal_reviews_ahead_running(context: JobContext) -> bool:
    task: asyncio.Task[Morning] | None = _state(context.app)["task"]
    return task is not None and not task.done()


async def estimate_deal_reviews_ahead(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    cap = settings.deal_reviews_ahead_cap_usd
    async with _sessions(context.app)() as session:
        room = await jobs_left(session, settings)  # jobs' part of the daily limit (PLAN-V36)
        spent = await reviews.spent_today(session, context.now, ahead=True)
        due = len(await stale_deals(session, stale_before(settings, context.now)))
    problem = None
    if not settings.deal_review_enabled:
        problem = REVIEWS_OFF
    elif spent >= cap:
        problem = CAP_SPENT
    elif room.usd <= 0:
        problem = room.words(DAILY_LIMIT)
    return JobEstimate(
        valid=True,
        problem=problem,
        typical_usd=min(cap, TYPICAL_REVIEW_USD * due),
        worst_usd=cap,
        cap_usd=cap,
        daily_left_usd=room.usd,
        basis=(
            f"About US${TYPICAL_REVIEW_USD:.2f} a review (TBC), for {due} open deals whose "
            "review is out of date."
        ),
    )


def describe_deal_reviews_ahead(settings: dict[str, Any]) -> str:
    return (
        "Reviews each open deal whose saved review is out of date, the most recently changed "
        "first, on weekdays, within its own daily cap."
    )


def check_deal_reviews_ahead_settings(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


async def stop_reviews_ahead(app: FastAPI) -> None:
    """When the backend stops: the morning job starts no more reviews. The ones it started stop
    with the deal review runner (`stop_deal_reviews`), each failed in plain words, with what it
    had spent logged."""
    state: dict[str, Any] | None = getattr(app.state, "deal_reviews_ahead", None)
    task: asyncio.Task[Morning] | None = state["task"] if state is not None else None
    if task is not None and not task.done():
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task
