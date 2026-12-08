"""The Lead Finder run as a LangGraph graph, so a run saves its progress after every step and a
resume continues where it stopped instead of paying twice.

    plan -> (discover, one per slice | merge | choose) -> merge -> choose
    choose -> next_sweep -> (discover, one per slice) -> merge -> choose ...   (PLAN-V21 T1-4)
    choose -> settle -> (research, one per company | finish) -> finish

- `plan`: an automatic discovery run (one a schedule started) works out its share of the round's
  goal in good leads first (`goal.py`), to report against. A run a person started has no goal
  (PLAN-V20). Discovery makes its slices (cities x triggers), and
  adds up to `rivals.per_run` pending rivals of booming companies in its cities, with the weak
  sign `rival_growth`, and the
  new items of each property tool it picked, each with its sign (PLAN-V16 T1-8,
  `run_sources.py`), and, while the rules list Core Signal as a trigger, the growing companies its
  search finds, the top few read and paid for (PLAN-V30 T2-2, `coresignal_trigger.py`). A
  discovery run that leaves out the web has no slices, and goes straight to
  `merge`. The other modes already know their companies (`State.known`): the watchlist, the
  typed list, the test set.
- `discover`: one Claude request per slice, side by side (the run's discover gate). It holds the
  slice reserve in the run budget. Only the search log is written; what it finds travels in the
  state.
- `merge`: the same company found twice becomes one (pure). A discovery run merges after every
  sweep, so "companies after merging" grows as the searches go.
- `choose`: the rules that skip a company (HubSpot deals, fresh or decided leads), then the best
  first, up to the run's company limit. A discovery run also leaves out every company HubSpot
  surely has, unless nobody has worked it for `hubspot_quiet_months` (PLAN-V27 choice 3; 0 since
  PLAN-V36, so none), so the places those used go to new companies and a run searches on until it
  has its target of them.
  The watchlist keeps its own order. Typed companies and
  the test set are researched as asked, up to the limit. It only decides: `settle` says who was
  left out, once.
- `next_sweep` (PLAN-V21 T1-4): a discovery run a person started that has fewer companies than its
  target searches its signs again in a new way (`plan.sweep_searches`), up to
  `discovery_max_sweeps` (8 since PLAN-V36 choice 8), while discovery's share of the money lasts.
  The feed says why: "Sweep 5 of 8: looking for 6 more new companies." It stops sweeping once it
  has its target. The target never ends a run early: a run that meets it in sweep 1 researches
  everything it chose, up to its limit. A near-match (a maybe) counts toward the target: it is
  researched, and waits under Results' "In HubSpot" until someone clicks "It's new".
- `settle`: says who was left out and why (the companies already in HubSpot in one line, PLAN-V27
  choice 7), and marks the rivals. A short discovery run says so; it is no longer topped up from
  the HubSpot watchlist (PLAN-V27 choice 5).
- `research`: one company (steps/company.py), side by side (the run's research gate). Every
  company the run chose is researched, up to its limits: a goal never stops a run.
- `finish`: nothing. The run's outcome is worked out after the graph, from the database: its
  good leads, and where they came from.

Every router returns its `Send`s or a plain node name, so a fan-out with nothing in it never ends
the graph early. There is no `max_concurrency` and no retry policy: the run's own gates set the
pace, and a Claude request is never repeated by the graph (a repeat is billed).

The thread id is the run id. On a resume with a checkpoint the graph continues (`ainvoke(None)`);
without one (the run stopped before the first step was saved) it starts again from the beginning,
and the research step finds any lead that was already saved.
"""

from core.runtime import disable_tracing

disable_tracing()  # before LangGraph is imported (importing it could read the tracing switches)

import logging  # noqa: E402
from datetime import UTC, date, datetime  # noqa: E402
from typing import Any, cast  # noqa: E402
from zoneinfo import ZoneInfo  # noqa: E402

from langchain_core.runnables import RunnableConfig  # noqa: E402
from langgraph.graph import END, START, StateGraph  # noqa: E402
from langgraph.runtime import Runtime  # noqa: E402
from langgraph.types import Send  # noqa: E402
from sqlalchemy import and_, func, or_, select  # noqa: E402

from apps.lead_finder.context import CreditMeter  # noqa: E402
from apps.lead_finder.coresignal_company import is_core_signal_link  # noqa: E402
from apps.lead_finder.coresignal_trigger import (  # noqa: E402
    NO_KEY,
    feed_events,
    find_growing,
    skipped_of,
    trigger_on,
)
from apps.lead_finder.goal import goal_for_run, good_of  # noqa: E402
from apps.lead_finder.hubspot_live import LIVE_REASON, LiveCheck  # noqa: E402
from apps.lead_finder.new_signs import LeftOut, keep_signs  # noqa: E402
from apps.lead_finder.params import DiscoveryParams  # noqa: E402
from apps.lead_finder.prompts import discover_prompt  # noqa: E402
from apps.lead_finder.quiet import CAN_BE_QUIET, last_activity_of  # noqa: E402
from apps.lead_finder.rivals import (  # noqa: E402
    mark_rivals,
    pending_for_run,
    rival_found,
)
from apps.lead_finder.rules import PAST_STAGE_ID, LeadFinderRules, load_rules  # noqa: E402
from apps.lead_finder.run_sources import (  # noqa: E402
    feed_candidates,
    picked_tools,
    read_new_emails,
)
from apps.lead_finder.scoring import PAST_STAGE_CHECK  # noqa: E402
from apps.lead_finder.sources import tool_of  # noqa: E402
from apps.lead_finder.steps.choose import (  # noqa: E402
    IN_HUBSPOT_REASON,
    OVER_LIMIT_REASON,
    PAST_STAGE_REASON,
    ExistingLead,
    decide,
)
from apps.lead_finder.steps.company import research_one  # noqa: E402
from apps.lead_finder.steps.discover import Found, discover_slice  # noqa: E402
from apps.lead_finder.steps.merge import Merged, merge  # noqa: E402
from apps.lead_finder.steps.plan import (  # noqa: E402
    Slice,
    is_national,
    left_out_words,
    make_slices,
    run_cities,
    slice_job_id,
    sweep_label,
    sweeps_for,
    web_picked,
    within_search_cap,
)
from apps.lead_finder.steps.state import (  # noqa: E402
    CompanyTask,
    RunCtx,
    SliceTask,
    State,
    day_of,
)
from apps.lead_finder.tables import Lead, company_key, of_run  # noqa: E402
from core.claude.budget import BudgetSpent  # noqa: E402
from core.claude.daily import DAILY_REASON, stop_reason  # noqa: E402
from core.coresignal.client import get_coresignal  # noqa: E402
from core.hubspot.matching import HubSpotMatch, match_company  # noqa: E402
from core.runs.schemas import (  # noqa: E402
    LEAD_SOURCES,
    CompanySkippedData,
    MergedData,
    PlanReadyData,
    RunCounts,
    RunProblemData,
    SliceDoneData,
    SliceFailedData,
    SliceStartedData,
    SweepDoneData,
    SweepStartedData,
)
from core.runs.types import RunContext, RunOutcome  # noqa: E402
from core.searches.service import log_reply  # noqa: E402

log = logging.getLogger(__name__)

APP = "lead_finder"
MELBOURNE = ZoneInfo("Australia/Melbourne")
SLICE_CAP_REACHED = "the run's money for discovery is used up"


def run_day() -> str:
    """Today in Melbourne, YYYY-MM-DD. A run keeps the day it started with."""
    return datetime.now(UTC).astimezone(MELBOURNE).date().isoformat()


def _ctx(runtime: Runtime[RunCtx]) -> RunCtx:
    return runtime.context


def person_discovery(ctx: RunContext[Any]) -> bool:
    """A discovery run a person started. Only these get a target, the sweeps and the top up: an
    automatic run keeps one search for each sign, until Al-khair says otherwise after M2."""
    return ctx.mode == "discovery" and ctx.schedule_id is None


def target_of(ctx: RunContext[Any]) -> int | None:
    """How many companies the run tries to research (PLAN-V21 T1-4): what the person picked, else
    `target_companies_default`, never above the company limit. None for every other run."""
    if not person_discovery(ctx) or not isinstance(ctx.params, DiscoveryParams):
        return None
    asked = ctx.params.target_companies
    wanted = asked if asked is not None else ctx.settings.target_companies_default
    return max(1, min(wanted, ctx.caps.max_companies))


def sweeps_of(ctx: RunContext[Any]) -> int:
    """The most sweeps the run may make: the setting for a discovery run a person started that
    searches the web, else 1."""
    if not person_discovery(ctx) or not web_picked(ctx.params):
        return 1
    return sweeps_for(ctx.settings.discovery_max_sweeps)


# --- plan ------------------------------------------------------------------------------------


async def plan(state: State, runtime: Runtime[RunCtx]) -> dict[str, Any]:
    run = _ctx(runtime)
    ctx = run.run
    if state["mode"] != "discovery":
        await ctx.emit_event(PlanReadyData(slices=0, companies=len(state["known"]), labels=[]))
        return {}
    # Levi's top industries that fit the run's search cap (PLAN-V29 T2-2): the feed says which
    # were left out
    fitted, left_out = within_search_cap(ctx.params, ctx.settings, ctx.caps, run.rules)
    if left_out:
        words = left_out_words(left_out, len(ctx.params.industries), run.rules)
        await ctx.emit_event(RunProblemData(message=words))
    slices = make_slices(fitted, run.rules)
    counts = ctx.totals.counts
    counts.slices = len(slices)
    counts.target = target_of(ctx)
    counts.sweeps = sweeps_of(ctx) if slices else 0
    setup = run.rules.criteria.rivals
    rivals = []
    if setup.enabled and setup.per_run > 0:
        async with ctx.session() as session:
            pending = await pending_for_run(
                session, run_cities(ctx.params, run.rules), setup.per_run
            )
        rivals = [rival_found(item, setup.sign) for item in pending]
    # The new items of the property tools the run picked (PLAN-V16 T1-8): free, from our copy
    tools = picked_tools(ctx.params, ctx.settings)
    feed: list[Found] = []
    if "property_daily" in tools:  # its new emails first, so the run needn't wait for the job
        problem = await read_new_emails(ctx.session_factory, ctx.settings, datetime.now(UTC))
        if problem is not None:
            await ctx.emit_event(RunProblemData(message=problem))
    if tools or ctx.settings.newsletters_find_companies:  # and the newsletters (PLAN-V34)
        async with ctx.session() as session:
            feed = await feed_candidates(
                session, ctx.params, run.rules, tools, datetime.now(UTC), settings=ctx.settings
            )
    # Core Signal as a trigger (PLAN-V30 T2-2): growing companies from its free search, the top
    # few read and paid for. Off unless the rules list it
    numbers = await _found_by_numbers(run) if trigger_on(run.rules) else []
    extra = [*rivals, *feed, *numbers]
    await ctx.emit_event(
        PlanReadyData(slices=len(slices), companies=len(extra), labels=[s.label for s in slices])
    )
    if counts.sweeps > 1:
        await ctx.emit_event(
            SweepStartedData(sweep=1, of=counts.sweeps, label=sweep_label(run.rules, 1))
        )
    found: dict[str, Any] = {"slices": [s.model_dump(mode="json") for s in slices], "sweep": 1}
    if extra:
        found["candidates"] = [company.model_dump(mode="json") for company in extra]
    if ctx.schedule_id is not None:  # an automatic run reports against its round's share
        async with ctx.session() as session:
            found["goal"] = await goal_for_run(
                session,
                ctx.settings.lead_finder_goal_good_leads,
                datetime.now(UTC),
                ctx.run_id,
                ctx.schedule_id,
            )
        ctx.totals.counts.goal = found["goal"]
    return found


async def _found_by_numbers(run: RunCtx) -> list[Found]:
    """The growing companies Core Signal finds for this run (`coresignal_trigger.py`), and its
    lines in the feed: "Found by Core Signal: 6", and who it left out and why. Without a key the
    feed says so once, and the run goes on with the web."""
    ctx = run.run
    client = get_coresignal(ctx.settings)
    if client is None:
        await ctx.emit_event(RunProblemData(message=NO_KEY))
        return []
    try:
        result = await find_growing(
            client,
            ctx.session_factory,
            run.rules,
            ctx.settings,
            run_cities(ctx.params, run.rules),
            run.coresignal_credits,
            datetime.now(UTC),
            national=is_national(ctx.params, run.rules),
            run_id=ctx.run_id,
        )
    finally:
        await client.aclose()
    events = feed_events(result, ctx.settings)
    ctx.totals.counts.skipped += skipped_of(events)
    for event in events:
        await ctx.emit_event(event)
    return result.found


def after_plan(state: State) -> list[Send] | str:
    slices = state.get("slices") or []
    sends = [Send("discover", SliceTask(slice=slice_, today=state["today"])) for slice_ in slices]
    if sends:
        return sends
    # A discovery run with no slices (it left out the web, PLAN-V16 T1-8) still merges what the
    # tools and the rivals found
    return "merge" if state["mode"] == "discovery" else "choose"


# --- discover --------------------------------------------------------------------------------


async def discover(task: SliceTask, runtime: Runtime[RunCtx]) -> dict[str, Any]:
    run = _ctx(runtime)
    ctx = run.run
    slice_ = Slice.model_validate(task["slice"])
    counts = ctx.totals.counts
    nothing: dict[str, Any] = {"candidates": []}
    async with ctx.discover_gate:
        if run.stop_reason is not None:
            counts.slices_failed += 1
            await ctx.emit_event(
                SliceFailedData(slice_id=slice_.id, label=slice_.label, reason=run.stop_reason)
            )
            return nothing
        # Discovery's share first (PLAN-V21 T1-4): a later sweep stops at it and leaves the rest
        # of the run's money for the research. The size check at the start makes sweep 1 fit.
        share = await (await run.discovery_budget()).acquire(ctx.settings.slice_reserve_usd)
        if not share:
            counts.slices_failed += 1
            await ctx.emit_event(
                SliceFailedData(slice_id=slice_.id, label=slice_.label, reason=SLICE_CAP_REACHED)
            )
            return nothing
        hold = await ctx.budget.acquire(ctx.settings.slice_reserve_usd)
        if not hold:
            share.release()
            await run.stop(
                "run_cost", f"The run reached its limit of US${ctx.caps.run_cap_usd:.2f}"
            )
            counts.slices_failed += 1
            await ctx.emit_event(
                SliceFailedData(slice_id=slice_.id, label=slice_.label, reason=SLICE_CAP_REACHED)
            )
            return nothing
        try:
            await ctx.emit_event(SliceStartedData(slice_id=slice_.id, label=slice_.label))
            params = ctx.params
            try:
                result = await discover_slice(
                    ctx.claude,
                    run.rules,
                    ctx.settings,
                    slice_,
                    params.since_days,
                    day_of(task["today"]),
                    blocked_domains=run.rules.criteria.source_domains.blocked,
                    on_reply=ctx.totals.add_reply,
                    cities=run_cities(params, run.rules),
                )
            except BudgetSpent as stop:  # the daily limit, or runs' part of it (PLAN-V36)
                reason = stop_reason(stop)
                await run.stop("daily", str(stop) or reason)
                counts.slices_failed += 1
                why = (  # "runs have used their part of today's AI limit"
                    "the daily limit is reached"
                    if reason == DAILY_REASON
                    else reason[:1].lower() + reason[1:]
                )
                await ctx.emit_event(
                    SliceFailedData(slice_id=slice_.id, label=slice_.label, reason=why)
                )
                return nothing
            job_id = slice_job_id(ctx.run_id, slice_)
            if result.reply is not None:
                hold.actual = result.reply.cost_usd
                async with ctx.session() as session:
                    log_reply(
                        session,
                        result.reply,
                        app=APP,
                        step="discover",
                        job_id=job_id,
                        run_id=ctx.run_id,
                        subject=slice_.label,
                        prompt_version=discover_prompt().version,
                    )
                    await session.commit()
            for name, reason in result.skipped:
                counts.skipped += 1
                await ctx.emit_event(CompanySkippedData(name=name, reason=reason))
            for problem in result.problems:
                if result.failure is None or not problem.endswith(result.failure):
                    await ctx.emit_event(RunProblemData(message=problem))
            if result.failure is not None:
                counts.slices_failed += 1
                await ctx.emit_event(
                    SliceFailedData(slice_id=slice_.id, label=slice_.label, reason=result.failure)
                )
                return nothing
            counts.slices_done += 1
            counts.candidates += len(result.candidates)
            reply = result.reply
            await ctx.emit_event(
                SliceDoneData(
                    slice_id=slice_.id,
                    label=slice_.label,
                    found=len(result.candidates),
                    cost_usd=reply.cost_usd if reply else 0,
                    searches=reply.usage.web_searches if reply else 0,
                )
            )
            # Each keeps the search log's job id of the request that found it (PLAN-V34 T2-4)
            found = [c.model_copy(update={"job_id": str(job_id)}) for c in result.candidates]
            return {"candidates": [company.model_dump(mode="json") for company in found]}
        finally:
            hold.release()
            share.release(hold.actual)


# --- merge -----------------------------------------------------------------------------------


async def merge_step(state: State, runtime: Runtime[RunCtx]) -> dict[str, Any]:
    ctx = _ctx(runtime).run
    found = [Found.model_validate(item) for item in state.get("candidates") or []]
    merged = merge(found, ctx.settings.match_fuzzy_min)
    ctx.totals.counts.unique = len(merged)
    await ctx.emit_event(MergedData(candidates=len(found), unique=len(merged)))
    return {"merged": [company.model_dump(mode="json") for company in merged]}


# --- choose ----------------------------------------------------------------------------------


def _task_of_merged(company: Merged, today: str, recheck: bool) -> CompanyTask:
    task = CompanyTask(
        name=company.name,
        city=company.city,
        website=company.website,
        origin="web",
        hubspot_id=None,
        is_test=False,
        recheck=recheck,
        signals=[
            {
                "trigger_id": s.trigger_id,
                "what_happened": s.what_happened,
                "url": s.url,
                "date": s.date,
                "published": s.published,
                "office_news_only": s.office_news_only,
            }
            for s in company.signals
        ],
        today=today,
    )
    if company.found_by is not None:  # what found it (PLAN-V34 T2-4)
        task["found_by"] = company.found_by.model_dump(mode="json")
    return task


def _merged_of_task(task: CompanyTask) -> Merged:
    return Merged(
        name=task["name"],
        key=company_key(task["name"]),
        website=task["website"],
        city=task["city"],
        names=[task["name"]],
        signals=[],
    )


async def _matches_and_leads(
    ctx: RunContext[Any], companies: list[Merged], tasks: dict[str, CompanyTask]
) -> tuple[dict[str, HubSpotMatch], list[ExistingLead], dict[str, date | None]]:
    """What `decide` needs from the database: each company's HubSpot match (names and websites
    only, no Claude), the leads already saved under any of their names, and the last activity day
    of each HubSpot company matched (PLAN-V27). The same name counts only in the same city
    (choice 26), so a different company with the same name is a maybe, never left out."""
    matches: dict[str, HubSpotMatch] = {}
    keys = sorted({key for company in companies for key in company.keys})
    async with ctx.session() as session:
        for company in companies:
            task = tasks.get(company.key)
            matches[company.key] = await match_company(
                session,
                company.name,
                website=company.website,
                city=company.city,
                hubspot_id=task["hubspot_id"] if task else None,
                found_name=company.names[1] if len(company.names) > 1 else None,
                fuzzy_min=ctx.settings.match_fuzzy_min,
                name_needs_city=True,
            )
        activity = await last_activity_of(
            session,
            [
                match.hubspot_id
                for match in matches.values()
                if match.hubspot_id and match.status in CAN_BE_QUIET
            ],
        )
        rows = (
            await session.execute(
                select(
                    Lead.company_key,
                    Lead.status,
                    Lead.created_at,
                    Lead.updated_at,
                    Lead.is_test,
                    Lead.trigger_ids,
                ).where(Lead.company_key.in_(keys), Lead.run_id.is_distinct_from(ctx.run_id))
            )
        ).all()
    leads = [
        ExistingLead(
            company_key=row.company_key,
            status=row.status,
            created_at=row.created_at,
            updated_at=row.updated_at if row.updated_at != row.created_at else None,
            is_test=row.is_test,
            trigger_ids=tuple(row.trigger_ids or ()),
        )
        for row in rows
    ]
    return matches, leads, activity


async def choose(state: State, runtime: Runtime[RunCtx]) -> dict[str, Any]:
    """Decides who is researched. A discovery run then says how its sweep went, and whether it
    searches again (`more`). Who was left out is said once, in `settle`."""
    run = _ctx(runtime)
    ctx = run.run
    mode = state["mode"]
    today = state["today"]
    limit = ctx.caps.max_companies
    recheck = bool(getattr(ctx.params, "recheck", False))
    skipped: list[tuple[str, str]] = []
    in_hubspot: list[str] = []
    past_stage: list[str] = []
    chosen_keys: list[str] = []
    new_signs: list[list[str]] = []
    if mode in ("company", "testset"):  # researched as asked, up to the limit
        chosen = list(state["known"][:limit])
        over = max(0, len(state["known"]) - limit)
    else:
        if mode == "discovery":
            merged = [Merged.model_validate(item) for item in state.get("merged") or []]
            tasks: dict[str, CompanyTask] = {}
        else:  # the watchlist: HubSpot companies, already in their own order
            tasks = {_merged_of_task(task).key: task for task in state["known"]}
            merged = [_merged_of_task(task) for task in state["known"]]
        matches, leads, activity = await _matches_and_leads(ctx, merged, tasks)
        decision = decide(
            merged,
            matches,
            leads,
            run.rules,
            ctx.params,
            day_of(today),
            limit,
            ctx.settings,
            ranked=mode == "discovery",
            new_only=mode == "discovery",
            activity=activity,
        )
        skipped = decision.skipped
        in_hubspot = decision.left_out_hubspot
        if mode == "discovery":
            new_signs = _left_out_with_signs(merged, matches, in_hubspot)
        past_stage = decision.left_out_past_stage
        over = decision.over_limit_count
        chosen_keys = [company.key for company in decision.chosen]
        chosen = [
            tasks[company.key] if company.key in tasks else _task_of_merged(company, today, recheck)
            for company in decision.chosen
        ]
    # `counts.chosen` is set once, in `settle`, after any top up: the run page reads a count
    # above 0 as "researching", so a sweep shows its own progress until then
    found: dict[str, Any] = {
        "chosen": chosen,
        "decision": {
            "skipped": [[name, reason] for name, reason in skipped],
            "in_hubspot": in_hubspot,
            "past_stage": past_stage,
            "over": over,
            "chosen_keys": chosen_keys,
            "new_signs": new_signs,
        },
        "more": False,
    }
    if mode == "discovery":
        found["more"] = await _end_of_sweep(run, state, len(chosen))
    return found


def _left_out_with_signs(
    merged: list[Merged], matches: dict[str, HubSpotMatch], in_hubspot: list[str]
) -> list[list[str]]:
    """[key, HubSpot id, HubSpot name] of each company left out as in HubSpot that discovery found
    news about, for `settle` to keep its fresh signs (PLAN-V36 T2-4)."""
    left = set(in_hubspot)
    kept = []
    for company in merged:
        match = matches.get(company.key)
        if company.name in left and company.signals and match and match.hubspot_id:
            kept.append([company.key, match.hubspot_id, match.name or company.name])
    return kept


async def _end_of_sweep(run: RunCtx, state: State, companies: int) -> bool:
    """Says how the sweep went (`sweep_done`), and whether the run searches again: it has fewer
    companies than its target, a sweep is left, nothing stopped it, and discovery's share of the
    money still holds one more search. Out of money, it says so in the feed (PLAN-V21 T1-4)."""
    ctx = run.run
    counts = ctx.totals.counts
    if counts.sweeps <= 1 or not state.get("slices"):
        return False
    sweep = state.get("sweep", 1)
    ids = {Slice.model_validate(item).id for item in state.get("slices") or []}
    found = sum(1 for item in state.get("candidates") or [] if item.get("slice_id") in ids)
    counts.sweeps_done = max(counts.sweeps_done, sweep)
    target = counts.target
    await ctx.emit_event(
        SweepDoneData(sweep=sweep, found=found, companies=companies, target=target)
    )
    if target is None or companies >= target or sweep >= counts.sweeps:
        return False
    if run.stop_reason is not None or ctx.cancelled.is_set():
        return False
    share = await run.discovery_budget()
    if not share.fits(ctx.settings.slice_reserve_usd):
        await ctx.emit_event(
            RunProblemData(
                message=(
                    f"Discovery's share of the money (US${ctx.caps.discovery_cap_usd:.2f}) is "
                    f"used up, so the run stops searching after sweep {sweep}, with {companies} "
                    f"of its {target} companies."
                )
            )
        )
        return False
    return True


def after_choose(state: State) -> str:
    return "next_sweep" if state.get("more") else "settle"


async def next_sweep(state: State, runtime: Runtime[RunCtx]) -> dict[str, Any]:
    """The next sweep's slices: the same cities and signs, searched in a new way (T1-3)."""
    run = _ctx(runtime)
    ctx = run.run
    sweep = state.get("sweep", 1) + 1
    slices = make_slices(ctx.params, run.rules, sweep)
    counts = ctx.totals.counts
    counts.slices += len(slices)
    # Why it sweeps on (PLAN-V36 choice 8): the new companies it still looks for
    target = counts.target
    wanted = max(0, target - len(state.get("chosen") or [])) if target is not None else None
    await ctx.emit_event(
        SweepStartedData(
            sweep=sweep, of=counts.sweeps, label=sweep_label(run.rules, sweep), wanted=wanted
        )
    )
    return {"sweep": sweep, "slices": [s.model_dump(mode="json") for s in slices], "more": False}


def after_next_sweep(state: State) -> list[Send] | str:
    sends = [
        Send("discover", SliceTask(slice=slice_, today=state["today"]))
        for slice_ in state.get("slices") or []
    ]
    return sends or "settle"


async def settle(state: State, runtime: Runtime[RunCtx]) -> dict[str, Any]:
    """Says once who was left out and why, and marks the rivals. A short discovery run says it came
    up short (PLAN-V27 choice 5). Then the research starts."""
    run = _ctx(runtime)
    ctx = run.run
    counts = ctx.totals.counts
    chosen = list(state.get("chosen") or [])
    decision = state.get("decision") or {}
    for name, reason in decision.get("skipped") or []:
        counts.skipped += 1
        await ctx.emit_event(CompanySkippedData(name=name, reason=reason))
    in_hubspot = [str(name) for name in decision.get("in_hubspot") or []]
    if in_hubspot:  # one line for all of them (PLAN-V27 choice 7)
        counts.skipped += len(in_hubspot)
        word = "company" if len(in_hubspot) == 1 else "companies"
        await ctx.emit_event(
            CompanySkippedData(
                name=f"{len(in_hubspot)} {word}",
                reason=IN_HUBSPOT_REASON,
                count=len(in_hubspot),
            )
        )
    # The companies whose only news is a signed lease or a move, in one line (PLAN-V29 T1-1)
    past_stage = [str(name) for name in decision.get("past_stage") or []]
    counts.past_stage_before = len(past_stage)
    if past_stage:
        counts.skipped += len(past_stage)
        word = "company" if len(past_stage) == 1 else "companies"
        await ctx.emit_event(
            CompanySkippedData(
                name=f"{len(past_stage)} {word}",
                reason=PAST_STAGE_REASON,
                count=len(past_stage),
            )
        )
    over = int(decision.get("over") or 0)
    if over:
        counts.skipped += over
        await ctx.emit_event(
            CompanySkippedData(name=f"{over} more", reason=OVER_LIMIT_REASON, count=over)
        )
    if state["mode"] == "discovery":
        merged = [Merged.model_validate(item) for item in state.get("merged") or []]
        await _mark_rivals(
            ctx,
            run.rules.criteria.rivals.sign,
            merged,
            list(decision.get("chosen_keys") or []),
            [
                *(str(pair[0]) for pair in decision.get("skipped") or []),
                *in_hubspot,
                *past_stage,
            ],
            run_cities(ctx.params, run.rules),
        )
        await _keep_new_signs(run, merged, decision.get("new_signs") or [], state["today"])
        await _say_if_short(run, len(chosen))
    counts.chosen = len(chosen)
    # One line that adds up (PLAN-V36 T3-3): `decide` puts every company in one of these, so the
    # companies decided on are the chosen and the left out. The research adds its own (`_skip`).
    left_out = len(decision.get("skipped") or []) + len(in_hubspot) + len(past_stage) + over
    counts.found = len(chosen) + left_out
    counts.left_out = left_out
    return {"chosen": chosen}


async def _keep_new_signs(
    run: RunCtx, merged: list[Merged], left_out: list[list[str]], today: str
) -> None:
    """The fresh signs of the HubSpot companies left out stay on each company, so Companies shows
    "New sign" on its row (PLAN-V36 T2-4, choice 9). Free: a memory write, no Claude."""
    by_key = {company.key: company for company in merged}
    companies = [
        LeftOut(hubspot_id=str(hubspot_id), name=str(name), signals=tuple(by_key[key].signals))
        for key, hubspot_id, name in left_out
        if key in by_key
    ]
    ctx = run.run
    await keep_signs(
        ctx.session,
        ctx.embedder,
        companies,
        rules=run.rules,
        today=day_of(today),
        run_id=ctx.run_id,
    )


async def _say_if_short(run: RunCtx, chosen: int) -> None:
    """A run a person started that found fewer new companies than its target says so, with what to
    try (PLAN-V27 choice 5): "Found 31 of 50. Try a longer look-back or more places." It is no
    longer topped up from the HubSpot watchlist."""
    ctx = run.run
    target = ctx.totals.counts.target
    if target is None or not person_discovery(ctx) or ctx.cancelled.is_set():
        return
    wanted = min(target, ctx.caps.max_companies)
    if chosen >= wanted:
        return
    await ctx.emit_event(
        RunProblemData(
            message=f"Found {chosen} of {wanted}. Try a longer look-back or more places."
        )
    )


async def _mark_rivals(
    ctx: RunContext[Any],
    sign: str,
    merged: list[Merged],
    chosen_keys: list[str],
    skipped_names: list[str],
    cities: list[str],
) -> None:
    """The rivals this run chose are used; the ones a rule skipped are skipped. The ones the company
    limit left out stay pending for the next run (PLAN-V9 B5). `cities` are the run's places."""
    rivals = {
        company.key for company in merged if any(s.trigger_id == sign for s in company.signals)
    }
    if not rivals:
        return
    used = [key for key in chosen_keys if key in rivals]
    skipped = [key for name in skipped_names if (key := company_key(name)) in rivals]
    async with ctx.session() as session:
        await mark_rivals(
            session,
            ctx.run_id,
            used_keys=used,
            skipped_keys=skipped,
            cities=cities,
        )
        await session.commit()


def after_settle(state: State) -> list[Send] | str:
    sends = [Send("research", task) for task in state.get("chosen") or []]
    return sends or "finish"


# --- research and finish --------------------------------------------------------------------


async def research(task: CompanyTask, runtime: Runtime[RunCtx]) -> dict[str, Any]:
    return {"outcomes": [await research_one(_ctx(runtime), task)]}


async def finish(state: State) -> dict[str, Any]:
    return {}


def build_graph() -> Any:
    """The graph, not yet compiled. (Typed as Any: LangGraph's overloads don't fit a node that
    takes a TypedDict payload under mypy.)"""
    builder: Any = StateGraph(State, context_schema=RunCtx)
    builder.add_node("plan", plan)
    builder.add_node("discover", discover, input_schema=SliceTask)
    builder.add_node("merge", merge_step)
    builder.add_node("choose", choose)
    builder.add_node("next_sweep", next_sweep)
    builder.add_node("settle", settle)
    builder.add_node("research", research, input_schema=CompanyTask)
    builder.add_node("finish", finish)
    builder.add_edge(START, "plan")
    builder.add_conditional_edges("plan", after_plan, ["discover", "merge", "choose"])
    builder.add_edge("discover", "merge")
    builder.add_edge("merge", "choose")
    builder.add_conditional_edges("choose", after_choose, ["next_sweep", "settle"])
    builder.add_conditional_edges("next_sweep", after_next_sweep, ["discover", "settle"])
    builder.add_conditional_edges("settle", after_settle, ["research", "finish"])
    builder.add_edge("research", "finish")
    builder.add_edge("finish", END)
    return builder


# --- Running it -------------------------------------------------------------------------------


# A lead the rules left out, or held at Watch, as past the lead stage (PLAN-V29 T1-1): its card's
# exclusion is that one and nobody overrode it, or a check says so (`scoring.is_past_stage`)
_CARD: Any = Lead.card  # `Mapped[dict]`, but here it is indexed like JSON
PAST_STAGE_LEAD: Any = or_(
    and_(
        _CARD[("excluded", "reason_id")].as_string() == PAST_STAGE_ID,
        _CARD[("excluded", "overridden_by")].as_string().is_(None),
    ),
    _CARD["checks"].contains([{"rule": PAST_STAGE_CHECK}]),
)


async def _counts_from_leads(ctx: RunContext[Any]) -> None:
    """Researched and by_result from the run's own leads: the truth after a crash or a resume.
    So is how many of them the research found past the lead stage (PLAN-V29 T1-1). A lead another
    run researched for this one a moment before counts as researched here too (PLAN-V36 choice 2):
    the run lists it with its own."""
    async with ctx.session() as session:
        rows = (
            await session.execute(
                select(Lead.result, func.count()).where(of_run(ctx.run_id)).group_by(Lead.result)
            )
        ).all()
        past_stage = await session.scalar(
            select(func.count()).where(of_run(ctx.run_id), PAST_STAGE_LEAD)
        )
    by_result = {str(result): int(count) for result, count in rows}
    counts: RunCounts = ctx.totals.counts
    counts.by_result = by_result
    counts.researched = sum(by_result.values())
    counts.good = good_of({"by_result": by_result})
    counts.past_stage_after = int(past_stage or 0)


async def _leads_by_source(
    ctx: RunContext[Any], chosen: list[CompanyTask], rules: LeadFinderRules
) -> dict[str, int]:
    """How many of the run's leads each source found (PLAN-V16 T1-8): a company discovery found
    through a property tool's feed counts for that tool, one Core Signal's numbers found for
    `core_signal` (PLAN-V30 T2-2, only when it found one), and one it found on the web for the web.
    A company two sources found counts for each."""
    async with ctx.session() as session:
        saved = set(
            (await session.scalars(select(Lead.company_key).where(of_run(ctx.run_id)))).all()
        )
    found = dict.fromkeys(LEAD_SOURCES, 0)
    for task in chosen:
        if company_key(task["name"]) not in saved:
            continue
        sources = {
            "core_signal"
            if is_core_signal_link(signal["url"])
            else tool_of(signal["url"], rules.criteria) or "web"
            for signal in task["signals"]
        }
        for source in sources:
            found[source] = found.get(source, 0) + 1
    return found


async def run_graph(
    ctx: RunContext[Any],
    known: list[CompanyTask],
    rules: LeadFinderRules | None = None,
) -> RunOutcome:
    """Runs (or resumes) the graph for one run. `known` is the companies of a watchlist, company
    or testset run (empty for discovery). On a resume the saved state wins over `known`."""
    run = RunCtx(
        run=ctx,
        rules=rules or load_rules(),
        signalhire_credits=CreditMeter(ctx.settings.signalhire_max_credits_per_run),
        coresignal_credits=CreditMeter(ctx.settings.coresignal_max_credits_per_run),
        live=(
            LiveCheck(hubspot=ctx.hubspot, sessions=ctx.session, emit=ctx.emit_event)
            if ctx.mode == "discovery"
            else None
        ),
    )
    graph = build_graph().compile(checkpointer=ctx.checkpointer)
    config = cast(RunnableConfig, {"configurable": {"thread_id": str(ctx.run_id)}})
    started = False
    try:
        if ctx.resume:
            await _counts_from_leads(ctx)
            snapshot = await graph.aget_state(config)
            if snapshot.values:
                await graph.ainvoke(None, config, context=run)
                started = True
        if not started:
            today = known[0]["today"] if known else run_day()
            initial: State = {"mode": ctx.mode, "today": today, "known": known}
            await graph.ainvoke(initial, config, context=run)
    finally:
        if run.live is not None:
            await run.live.aclose()
    await _counts_from_leads(ctx)
    values = (await graph.aget_state(config)).values or {}
    counts = ctx.totals.counts
    if ctx.mode == "discovery":
        counts.goal = values.get("goal")  # only an automatic run has one
        counts.by_source = await _leads_by_source(ctx, values.get("chosen") or [], run.rules)
        await _say_live_hits(ctx, values.get("outcomes") or [])
        await _say_past_stage(ctx, run.rules)
    return RunOutcome(stop_reason=run.stop_reason)


async def _say_live_hits(ctx: RunContext[Any], outcomes: list[dict[str, Any]]) -> None:
    """The companies the live HubSpot check left out, in one line (PLAN-V36 T2-2): "Checked
    HubSpot live: 2 more left out." Counted from the saved outcomes, so a resume counts them all."""
    hits = sum(1 for item in outcomes if item.get("reason") == LIVE_REASON)
    if not hits:
        return
    word = "company" if hits == 1 else "companies"
    await ctx.emit_event(CompanySkippedData(name=f"{hits} {word}", reason=LIVE_REASON, count=hits))


async def _say_past_stage(ctx: RunContext[Any], rules: LeadFinderRules) -> None:
    """How many leads the research still found past the lead stage, in one line (PLAN-V29 T1-1):
    "Left out after research: 2, past the lead stage." T1-5 reads it to see whether more must be
    caught before research."""
    found = ctx.totals.counts.past_stage_after
    if not found:
        return
    what = "Left out" if rules.criteria.move_stage.past_stage == "drop" else "Held at Watch"
    await ctx.emit_event(
        RunProblemData(message=f"{what} after research: {found}, past the lead stage.")
    )
