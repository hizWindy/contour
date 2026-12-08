"""My accounts' monthly scan as a schedule (PLAN-V29 choice 23): `companies.account_scan`.

- **When:** a schedule can say "every N days or weeks", not "the first Monday of the month". So it
  is every Monday at 7:00 am Melbourne time (TBC), and a start on time skips a month whose scan is
  done. It runs on the first Monday of each month, or on the first Monday after it is switched on
  or after a scan that was cut short: stopped, failed, or whose news checks stopped at the daily
  limit or without Claude.
- **Off by default,** because its news checks cost money: a Platform admin switches it on in
  Admin, Schedules. "Run now" starts it at any time, also while it is off, and pays only for
  companies not checked yet that month. The scheduler says which it is (`JobContext.by_hand`),
  also with sign-in off, where nobody is signed in either way (PLAN-V29 T4-4).
- **The estimate** for the Schedules page: about US$0.05 a news check (TBC), within what is left
  of the month's cap. Free while HubSpot names may not go to Claude.

The work itself is `scan.py`.
"""

from datetime import time
from decimal import ROUND_DOWN, Decimal
from typing import Any, Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.accounts import store, words
from apps.companies.accounts.news import STEP
from apps.companies.accounts.scan import APP, AccountScanner, month_of
from core.apps import AppSpec
from core.claude.client import configure_claude, get_claude
from core.config import Settings
from core.coresignal.growth import GrowthMarks
from core.db.engine import get_sessionmaker
from core.prefs.service import effective_settings
from core.runs.estimate import spent_last_24h
from core.schedules.calc import Cadence
from core.schedules.jobs import (
    DefaultSchedule,
    JobContext,
    JobEstimate,
    JobPage,
    JobResult,
    JobSettingsError,
    JobSpec,
)

ACCOUNT_SCAN: Final = "companies.account_scan"
TYPICAL_CHECK_USD: Final = Decimal("0.05")  # choice 28, TBC: T4-3 measures it
CENT: Final = Decimal("0.01")
DEFAULT: Final = DefaultSchedule(
    cadence=Cadence(every=1, unit="weeks", weekday=0, at=time(7, 0)), enabled=False
)


def _sessions(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    found: async_sessionmaker[AsyncSession] | None = getattr(app.state, "session_factory", None)
    return found or get_sessionmaker()


def lead_projects(app: FastAPI) -> list[str]:
    """The projects that bring companies of their own (the Lead Finder)."""
    return [spec.name for spec in getattr(app.state, "apps", []) if spec.company_leads]


def growth_marks_of(app: FastAPI) -> GrowthMarks | None:
    """When saved growth numbers count (PLAN-V30 T1-3): the first project that says, like the
    Lead Finder from its rules (`AppSpec.growth_marks`). None while no project does."""
    specs: list[AppSpec] = getattr(app.state, "apps", [])
    for spec in specs:
        if spec.growth_marks is not None:
            return spec.growth_marks()
    return None


def scanner_of(app: FastAPI) -> AccountScanner:
    """The app's scanner, made on first use. A test puts its own in app.state."""
    scanner: AccountScanner | None = getattr(app.state, "account_scanner", None)
    if scanner is None:
        scanner = AccountScanner(
            sessions=_sessions(app),
            claude=get_claude,
            lead_projects=lead_projects(app),
            growth_marks=lambda: growth_marks_of(app),
        )
        app.state.account_scanner = scanner
    return scanner


async def _settings(app: FastAPI) -> Settings:
    async with _sessions(app)() as session:
        return await effective_settings(session)


async def start_account_scan(context: JobContext) -> JobResult:
    settings = await _settings(context.app)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    on_time = not context.by_hand
    ref = await scanner_of(context.app).begin(settings, context.now, on_time=on_time)
    return JobResult(ref=ref)


async def account_scan_running(context: JobContext) -> bool:
    return scanner_of(context.app).running()


async def estimate_account_scan(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    month = month_of(context.now)
    async with _sessions(context.app)() as session:
        daily_left = max(Decimal(0), settings.daily_cap_usd - await spent_last_24h(session))
        spent = await store.month_spent(
            session, app=APP, step=STEP, start=month.start, end=month.end
        )
        people = await store.owners(session, lead_projects(context.app))
        owned = await store.count_owned(session, [owner.owner_id for owner in people])
        checked = len(await store.checked_this_month(session, month.first))
    cap = settings.account_scan_cap_usd
    left = max(Decimal(0), cap - spent)
    planned = sum(min(settings.account_news_per_owner, count) for count in owned.values())
    to_check = max(0, planned - checked)
    names_ok = settings.hubspot_names_to_claude_ok
    typical = min(left, TYPICAL_CHECK_USD * to_check) if names_ok else Decimal(0)
    problem = words.STILL_RUNNING if scanner_of(context.app).running() else None
    if not names_ok:
        basis = (
            f"Free: {len(people)} people's HubSpot companies are ranked from our own data. The "
            "news isn't checked while HubSpot names may not go to Claude."
        )
    else:
        basis = (
            f"About US${TYPICAL_CHECK_USD:.2f} a news check (TBC), for up to {to_check} "
            f"companies of {len(people)} people, within the month's US${cap:.2f}: "
            f"US${left.quantize(CENT, ROUND_DOWN):.2f} is left."
        )
    return JobEstimate(
        valid=True,
        problem=problem,
        typical_usd=typical,
        worst_usd=left if names_ok else Decimal(0),
        cap_usd=cap,
        daily_left_usd=daily_left,
        basis=basis,
    )


def describe_account_scan(settings: dict[str, Any]) -> str:
    return words.DESCRIBE


def check_account_scan_settings(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(words.NO_CHOICES)
    return {}


JOB: Final = JobSpec(
    key=ACCOUNT_SCAN,
    project="companies",
    title="My accounts: the monthly scan",
    start=start_account_scan,
    running=account_scan_running,
    default=DEFAULT,
    estimate=estimate_account_scan,
    describe=describe_account_scan,
    check_settings=check_account_scan_settings,
    ticks=("companies.research",),  # who sees it run (PLAN-V36 choice 18)
    pages=(JobPage("/research?view=accounts", ("companies.research",)),),  # My accounts
)


async def stop_account_scan(app: FastAPI) -> None:
    """When the backend stops: the scan running here is marked stopped (its next start carries
    on)."""
    scanner: AccountScanner | None = getattr(app.state, "account_scanner", None)
    if scanner is not None:
        await scanner.stop()
