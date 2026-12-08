"""The Lead Finder's scheduled runs: one job for each city, like `lead_finder.discovery.melbourne`.
PLAN-V6 D2, and PLAN-V9 C4 (Levi, 5 Nov: Perth, Adelaide, Melbourne and Sydney, every 2 weeks).

A schedule starts a discovery run on its own, from the choices saved in the schedule (its
`settings`). They are the Start page's choices: `cities`, `triggers` (the signs), `area` and
`caps`. What a schedule leaves out gets the Start page's starting value. Each default saves its city
and the signs.

**How far back it looks** (PLAN-V29 T2-1, choice 11, TBC) is decided when the run starts, never
saved: `look_back_days`, from the rules' `automatic_look_back`. A place's first look goes back 180
days, when it has had no finished automatic run in the last 60 days. After that, 30 days: Levi's
"four weeks". A look-back saved with a schedule (`since_days`, before PLAN-V29) no longer counts. A
run a person starts keeps the look-back they chose on the Start page.

**Levi's top industries** (PLAN-V29 T2-2, TBC with Levi, L4): an automatic run searches all of them
(queries.yaml `industries`), whatever its schedule saved. Each is one more search request in each
place, and the run's search cap still holds (`steps.plan.within_search_cap`).

**The four default schedules:** one for each city, every 2 weeks at 7:00 am Melbourne time, on
different days of the same fortnight: Melbourne on Monday, Adelaide on Tuesday, Perth on Wednesday
and Sydney on Thursday (a secondary city, so its leads can pass). All are **off**: each run costs
money, so Al-khair switches them on. Each searches its city for the 8 main signs (8 searches).
**TBC** with Levi (the days, the time and the signs).

**An automatic run's limits** (9 Nov, Al-khair). It has no company limit of its own: it stops at its
share of the goal (`goal.py`: 100 good leads a round by default), or when no company is left. Its
money limit is `scheduled_run_cap_usd` (US$150), a brake against a fault; a city run usually costs
about US$25 to US$30 (TBC). Both are on the Settings page, under ceilings in .env. A run a person
starts keeps its own limits (US$20 and 20 companies).

**The round's budget** (PLAN-V13 T1-3, `goal.py`). All of a round's city runs together may spend
`lead_finder_round_cap_usd` (US$150). Just before a run starts, its money limit becomes the smaller
of `scheduled_run_cap_usd` and what is left of the round's budget, saved with the run as its own
lower cap (`caps.run_cap_usd`, which can only lower a limit). When nothing is left, it doesn't
start: "This round's budget (US$150) is spent. Next round: 30 Nov."

**Why separate days.** The server's memory is small, and each email stays short. Runs no longer
wait for each other (PLAN-V36 choice 1), so the days are for the server and the emails only.

**The schedule before PLAN-V9.** It was one job, `lead_finder.discovery` (Mondays, 3 cities). Its
job stays known here with no default, so an old schedule that someone switched on still starts
runs; migration 0013 removes it where it was still off and had never run.

**Money, before it starts.** The run's estimate is checked, the same one the Start page shows. The
run doesn't start when a typical run (`cost_usd_low`, never the worst case) costs more than the run
limit or more than what is left of today's limit; the schedule says why, in plain words, and waits
for its next time. The worst case isn't used: it is above the run limit for every discovery run, and
the run limit and the daily limit still stop the run while it works, whatever this check said.

**Another run going never stops it** (PLAN-V36 choice 1). A schedule whose own last run is still
going is skipped (`running`: the Schedules page's "Still running"). Only the run engine's safety net
can skip a start: `max_concurrent_runs` (20) runs at once, said in plain words (`too_many`).
"""

import uuid
from collections.abc import Sequence
from datetime import datetime, time, timedelta
from decimal import ROUND_UP, Decimal
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.params import DiscoveryParams, default_triggers
from apps.lead_finder.rules import LeadFinderRules, load_rules
from core.api.errors import Problem
from core.auth.features import APP_FEATURES
from core.runs.manager import TOO_MANY_RUNS, RunManager
from core.runs.models import TERMINAL_RUN_STATUSES, Run
from core.runs.schemas import RunCreate, RunEstimate
from core.schedules.calc import DEFAULT_ZONE, Cadence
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

APP = "lead_finder"
MODE = "discovery"
DISCOVERY = "lead_finder.discovery"  # the job's key, and the `job` of its schedule

# The default choices, kept here in full so a change in the rules can't change a schedule without
# a decision. A test keeps the signs the same as the main signs, and each city inside the default
# limits.
CITY_DAYS: tuple[tuple[str, int], ...] = (
    ("Melbourne", 0),  # 0 is Monday
    ("Adelaide", 1),
    ("Perth", 2),
    ("Sydney", 3),  # a secondary city: its leads can pass (PLAN-V16 T1-2)
    # PLAN-V16 T1-11: Brisbane, and "Rest of Australia" (the national search: one search for each
    # sign, `cities: ["Australia"]`). After Sydney, and off until picked, like the others.
    ("Brisbane", 4),
    ("Australia", 5),
)
# What a person reads for a schedule's place. The national search is "Rest of Australia".
CITY_WORDS: dict[str, str] = {"Australia": "Rest of Australia"}


def city_words(city: str) -> str:
    return CITY_WORDS.get(city, city)


SCHEDULED_CITIES = tuple(city for city, _ in CITY_DAYS)
SCHEDULED_SIGNS = (
    "lease_ending",
    "merger_or_takeover",
    "big_new_contract",
    "fast_growth",
    "new_to_australia",
    "hot_industry_growth",
    # PLAN-V16 T1-4: the two new high signs of Levi's section 4 are main signs now, so each city's
    # run searches 8 signs, not 6 (about US$0.8 more for the searches, TBC)
    "capital_raise",
    "tenant_advisor",
)
AT = time(7, 0)
LEGACY_DISCOVERY = "lead_finder.discovery"  # the one schedule before PLAN-V9 C4


def job_key(city: str) -> str:
    """The job of one city's schedule, like `lead_finder.discovery.melbourne`."""
    return f"{LEGACY_DISCOVERY}.{city.lower()}"


def cadence_for(weekday: int) -> Cadence:
    return Cadence(every=2, unit="weeks", weekday=weekday, at=AT)


def settings_for(city: str) -> dict[str, Any]:
    """What one city's default schedule saves: no limits of its own, so the automatic run's limits
    on the Settings page apply (`make_caps(..., scheduled=True)`), and no look-back, which is
    decided when a run starts (`look_back_days`)."""
    return {
        "cities": [city],
        "triggers": list(SCHEDULED_SIGNS),
    }


DISCOVERY = job_key("Melbourne")  # the first city's job
DISCOVERY_KEYS = tuple(job_key(city) for city in SCHEDULED_CITIES)
DEFAULT_CADENCE = cadence_for(0)  # Melbourne's
DEFAULT_SETTINGS: dict[str, Any] = settings_for("Melbourne")

CENT = Decimal("0.01")
ZONE = ZoneInfo(DEFAULT_ZONE)  # the days in a schedule's reason, like "Next round: 30 Nov"


def too_many(most: object) -> str:
    """The skip when the run engine's safety net is full (PLAN-V36 choice 1): "Too many runs were
    going at once (20), so this time was skipped." """
    count = f" ({most})" if isinstance(most, int) else ""
    return f"Too many runs were going at once{count}, so this time was skipped."


NOT_READY = "The run engine isn't ready, so this time was skipped."
BODY_PARAMS = "body.params."


def usd(amount: Decimal) -> str:
    """Money in a sentence. Rounded up, so it never shows less than it is."""
    return f"US${amount.quantize(CENT, ROUND_UP):.2f}"


def _problems(estimate: RunEstimate) -> str:
    """The first 3 problems with the saved choices. Fields with the same words are joined, so
    "cities, triggers: 16 searches is too many" is said once."""
    fields_by_message: dict[str, list[str]] = {}
    for error in estimate.errors:
        where = error.field.removeprefix(BODY_PARAMS)
        fields_by_message.setdefault(error.message, []).append(where)
    return "; ".join(
        f"{', '.join(fields)}: {message}" for message, fields in list(fields_by_message.items())[:3]
    )


def doesnt_fit(estimate: RunEstimate) -> str | None:
    """Why this run shouldn't start, in plain words, or None when it fits.

    Pure: it reads only the estimate. A run that is blocked or can't be read is refused first; then
    the typical cost must be within the run limit, then within what is left of today's limit.
    """
    if not estimate.valid:
        return f"The saved choices can't be used. {_problems(estimate)}".rstrip()
    if estimate.blocked is not None:
        return estimate.blocked.message
    typical = estimate.cost_usd_low
    if typical > estimate.cap_usd:
        prices = f" Prices used: {estimate.basis}." if estimate.basis else ""
        return (
            f"A typical run costs about {usd(typical)}, which is more than the run limit of "
            f"{usd(estimate.cap_usd)}.{prices} Pick fewer cities or signs, or raise the run "
            "limit in Settings."
        )
    if typical > estimate.daily_left_usd:
        return (
            f"A typical run costs about {usd(typical)}, but only {usd(estimate.daily_left_usd)} "
            "is left of today's limit."
        )
    return None


def _manager(app: FastAPI) -> RunManager:
    manager: RunManager | None = getattr(app.state, "run_manager", None)
    if manager is None:
        raise JobSkipped(NOT_READY)
    return manager


def _refusal(problem: Problem) -> str:
    """What the run manager's refusal means for a schedule, in plain words."""
    if problem.code == TOO_MANY_RUNS:
        return too_many(problem.extra.get("most"))
    return problem.detail or problem.title


def scheduled_params(settings: dict[str, Any], since_days: int) -> dict[str, Any]:
    """A schedule's saved choices as a run's params, looking back `since_days`: the automatic
    run's look-back (`look_back_days`), whatever look-back the schedule saved (PLAN-V29 T2-1). It
    searches every one of Levi's top industries, whatever the schedule saved (PLAN-V29 T2-2)."""
    industries = load_rules().queries.industries.ids
    return {**settings, "since_days": since_days, "industries": industries}


def places_of(settings: dict[str, Any]) -> list[str]:
    """The places a schedule searches, spelled as a run spells them. Empty when its choices can't
    be read: such a run is refused anyway."""
    choices = {key: value for key, value in settings.items() if key != "since_days"}
    try:
        return DiscoveryParams.model_validate(choices).cities
    except ValidationError:
        return []


async def look_back_days(
    session: AsyncSession, places: Sequence[str], now: datetime, rules: LeadFinderRules
) -> int:
    """How far back an automatic run looks (PLAN-V29 T2-1, choice 11, TBC): `first_days` (180)
    when one of its places has had no finished automatic run in the last `new_after_days` (60),
    its first look, else `then_days` (30), Levi's "four weeks". A finished automatic run is a Find
    new leads run a schedule started that ended done. A run a person starts doesn't count, and
    neither does one that failed, was stopped or was cut off."""
    setting = rules.criteria.automatic_look_back
    since = now - timedelta(days=setting.new_after_days)
    finished = await session.scalars(
        select(Run.params["cities"]).where(
            Run.app == APP,
            Run.mode == MODE,
            Run.schedule_id.is_not(None),
            Run.status == "done",
            Run.finished_at >= since,
        )
    )
    seen = {place for cities in finished if isinstance(cities, list) for place in cities}
    if all(place in seen for place in places):
        return setting.then_days
    return setting.first_days


async def automatic_params(manager: RunManager, context: JobContext) -> dict[str, Any]:
    """The run's params: the schedule's saved choices, with the automatic run's look-back."""
    async with manager.session_factory() as session:
        since = await look_back_days(
            session, places_of(context.settings), context.now, load_rules()
        )
    return scheduled_params(context.settings, since)


async def _estimate(manager: RunManager, params: dict[str, Any]) -> RunEstimate:
    """The run's estimate for these params: the one the Start page shows."""
    return await manager.estimate(RunCreate(app=APP, mode=MODE, params=params), scheduled=True)


async def within_round_budget(
    manager: RunManager, context: JobContext, params: dict[str, Any]
) -> dict[str, Any]:
    """The run's `params` with the round's budget applied: its money limit lowered to what is left
    of the budget when that is less than its own cap. Raises `JobSkipped` when nothing is left."""
    from apps.lead_finder.goal import round_so_far, run_cap_in_round, spent_reason

    settings = await manager.settings_provider()
    async with manager.session_factory() as session:
        state = await round_so_far(
            session,
            settings.lead_finder_goal_good_leads,
            context.now,
            schedule_id=context.schedule_id,
        )
    budget = settings.lead_finder_round_cap_usd
    cap = run_cap_in_round(settings.scheduled_run_cap_usd, budget, state.spent_usd)
    if cap <= 0:
        raise JobSkipped(spent_reason(budget, state.next_round_at, ZONE))
    if cap >= settings.scheduled_run_cap_usd:
        return params
    caps = dict(params.get("caps") or {})
    own = caps.get("run_cap_usd")
    caps["run_cap_usd"] = str(cap if own is None else min(cap, Decimal(str(own))))
    return {**params, "caps": caps}


async def start_discovery(context: JobContext) -> JobResult:
    """Starts a discovery run from the schedule's saved choices and the automatic look-back, if it
    fits the limits and what is left of the round's budget."""
    manager = _manager(context.app)
    params = await automatic_params(manager, context)
    reason = doesnt_fit(await _estimate(manager, params))
    if reason is not None:
        raise JobSkipped(reason)
    params = await within_round_budget(manager, context, params)
    try:
        run = await manager.start(APP, MODE, params, schedule_id=context.schedule_id)
    except Problem as problem:
        lowered = (params.get("caps") or {}) != (context.settings.get("caps") or {})
        if problem.code == "discovery_too_large" and lowered:
            raise JobSkipped(await _too_little(manager, context)) from None
        if problem.status in (409, 422):  # not a fault: the choices or the safety net, said plainly
            raise JobSkipped(_refusal(problem)) from None
        raise
    return JobResult(ref=str(run.id))


async def _too_little(manager: RunManager, context: JobContext) -> str:
    """The reason when a little of the round's budget is left, but too little for the searches."""
    from apps.lead_finder.goal import budget_left, round_so_far, too_little_reason

    settings = await manager.settings_provider()
    async with manager.session_factory() as session:
        state = await round_so_far(
            session,
            settings.lead_finder_goal_good_leads,
            context.now,
            schedule_id=context.schedule_id,
        )
    budget = settings.lead_finder_round_cap_usd
    left = budget_left(budget, state.spent_usd)
    return too_little_reason(left, budget, state.next_round_at, ZONE)


async def estimate_discovery_job(context: JobContext) -> JobEstimate:
    """What a run costs, for the Schedules page: typical, and the most it can (its limit)."""
    manager = _manager(context.app)
    estimate = await _estimate(manager, await automatic_params(manager, context))
    cap = estimate.cap_usd
    return JobEstimate(
        valid=estimate.valid,
        problem=doesnt_fit(estimate),
        typical_usd=estimate.cost_usd_low,
        worst_usd=min(estimate.cost_usd_high, cap) if cap > 0 else estimate.cost_usd_high,
        cap_usd=cap,
        daily_left_usd=estimate.daily_left_usd,
        basis=estimate.basis,
    )


def _and_list(words: list[str]) -> str:
    """ "Melbourne, Adelaide and Perth"."""
    if len(words) <= 1:
        return "".join(words)
    return f"{', '.join(words[:-1])} and {words[-1]}"


def describe_discovery(settings: dict[str, Any]) -> str:
    """The saved choices in a sentence, for the Schedules page, with the automatic look-back
    (PLAN-V29 T2-1) and the top industries (T2-2): "Searches Perth for the 8 main signs and the 5
    top industries, looking back 180 days on its first run in 60 days, then 30 days." A
    look-back saved with the schedule doesn't count, so it isn't said."""
    look_back = load_rules().criteria.automatic_look_back
    try:
        params = DiscoveryParams.model_validate(scheduled_params(settings, look_back.then_days))
    except ValidationError:
        return "The saved choices can't be read."
    if params.triggers == default_triggers():
        signs = f"the {len(params.triggers)} main signs"
    else:
        signs = f"{len(params.triggers)} {'sign' if len(params.triggers) == 1 else 'signs'}"
    count = len(params.industries)
    industries = f" and the {count} top {'industry' if count == 1 else 'industries'}"
    return (
        f"Searches {_and_list(params.cities)} for {signs}{industries}, looking back "
        f"{look_back.first_days} days on its first run in {look_back.new_after_days} days, then "
        f"{look_back.then_days} days."
    )


def check_discovery_settings(settings: dict[str, Any]) -> dict[str, Any]:
    """The choices a person saved, cleaned (like the spelling of a city), or a plain message."""
    try:
        params = DiscoveryParams.model_validate(settings)
    except ValidationError as error:
        found = "; ".join(
            f"{'.'.join(str(part) for part in problem['loc'])}: {problem['msg']}"
            for problem in error.errors()[:3]
        )
        raise JobSettingsError(found) from None
    return params.model_dump(mode="json", exclude_unset=True)


async def discovery_running(context: JobContext) -> bool:
    """True while a run this schedule started is queued or going."""
    manager = _manager(context.app)
    async with manager.session_factory() as session:
        return bool(
            await session.scalar(
                select(
                    exists().where(
                        Run.schedule_id == context.schedule_id,
                        Run.status.not_in(TERMINAL_RUN_STATUSES),
                    )
                )
            )
        )


async def discovery_running_many(
    session: AsyncSession, schedule_ids: Sequence[uuid.UUID]
) -> set[uuid.UUID]:
    """`discovery_running` for every city's schedule in one read of the caller's session, for the
    top bar's Running list (PLAN-V36 T5-3): it asks every few seconds."""
    found = await session.scalars(
        select(Run.schedule_id)
        .where(Run.schedule_id.in_(schedule_ids), Run.status.not_in(TERMINAL_RUN_STATUSES))
        .distinct()
    )
    return {schedule_id for schedule_id in found if schedule_id is not None}


def run_page(ref: str | None) -> str:
    """The page a Find new leads row opens in the top bar's Running list (PLAN-V36 T5-1): the run
    its last start made, else the Runs list."""
    try:
        return f"/runs/{uuid.UUID(ref or '')}"
    except ValueError:
        return "/runs"


def _discovery_job(key: str, title: str, default: DefaultSchedule | None) -> JobSpec:
    return JobSpec(
        key=key,
        project=APP,
        title=title,
        start=start_discovery,
        running=discovery_running,
        estimate=estimate_discovery_job,
        describe=describe_discovery,
        check_settings=check_discovery_settings,
        default=default,
        ticks=APP_FEATURES[APP],  # any Lead Finder tick (PLAN-V36 choice 18)
        running_many=discovery_running_many,
        # Its run, for someone who may open Runs (PLAN-V36 T5-3)
        pages=(JobPage(run_page, ("lead_finder.start_run", "lead_finder.results")),),
    )


JOBS = (
    *(
        _discovery_job(
            job_key(city),
            f"Find new leads: {city_words(city)}",
            DefaultSchedule(cadence=cadence_for(day), enabled=False, settings=settings_for(city)),
        )
        for city, day in CITY_DAYS
    ),
    _discovery_job(LEGACY_DISCOVERY, "Find new leads", None),
)
