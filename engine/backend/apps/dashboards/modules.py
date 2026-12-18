"""The Dashboards' modules (PLAN-V30 choices 1, 2 and 18 to 20): each one's tick, title, question,
place, scopes, and how it is counted.

- **The order:** Overview first, then BD pipeline, Sales pipeline, Claims, Card coding, Ops and
  the Strategy meeting (`ORDER`, choice 2).
- **Only built modules are listed** (`MODULES`): Overview (T4-3), BD pipeline (T4-1), Sales
  pipeline (T4-2), Claims (PLAN-V35 T2-5), Card coding (PLAN-V35 T3-5, `card_coding.py`: counted
  from what Finance says about its card lines through core's hook), Ops (PLAN-V35 T4-4,
  `ops.py`: counted from what Ops says about its jobs through core's hook) and the Strategy
  meeting (PLAN-V38 T7-1, `strategy.py`: counted from what that project says about its key
  projects and meetings through core's hook).
- **Claims, Card coding, Ops and the Strategy meeting** have the whole team only (`scopes`): Just
  me leaves them out of the Overview, and their own pages answer 409 `scope_not_offered` for it.
- **Building one** (`ModuleSpec.build`, with a `BuildContext`): the module reads its facts, the
  read ends (no database connection is held while counting), and the numbers are counted in a
  thread. The answer is the same for everyone in a scope, so it is kept for 5 minutes
  (`cache.py`), keyed by `settings_used` too.
- **Overview** (`gathers`) builds from the other modules' own answers (each one's headline KPI
  and its first Do next row) through `BuildContext.dashboard`, which goes through the same
  5-minute memory, so it shows only the modules the person may see (`BuildContext.visible`).
  Its memory is kept for each set of those modules, and holds their settings (`service.counted`).
  One that fails leaves the others, and the Overview says so. It also reads the newest big move
  Core Signal saw at a company the person may see (`gather.big_move`, choice 15), so its memory is
  kept for each set of projects whose companies the person may see too (`BuildContext.projects`).
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards import bd, card_coding, claims, gather, ops, overview, sales, strategy
from apps.dashboards.facts import BigMove, Who, me_who, team_who, whole_team
from apps.dashboards.schemas import DashboardOut, ModuleKey, Scope
from core import demo
from core.apps import AppSpec
from core.auth.features import Feature
from core.config import Settings

log = logging.getLogger(__name__)

ORDER: Final[tuple[ModuleKey, ...]] = (
    "overview",
    "bd",
    "sales",
    "claims",
    "card_coding",
    "ops",
    "strategy",
)


@dataclass(frozen=True)
class BuildContext:
    """What a module needs to count itself."""

    session: AsyncSession
    specs: Sequence[AppSpec]  # every project, for core's hook
    settings: Settings
    now: datetime
    scope: Scope
    owner_id: str | None  # the person's HubSpot owner, for Just me
    visible: tuple[ModuleKey, ...] = ()  # the modules this person may see (for Overview)
    # The projects whose own companies (not in HubSpot) this person may see, by their ticks, as
    # Today has them: the Overview's big moves at a lead need its project's tick (choice 15).
    projects: tuple[str, ...] = ()
    # Another module's answer, through the 5-minute memory (for Overview, T4-3).
    dashboard: Callable[[ModuleKey], Awaitable[DashboardOut]] | None = field(
        default=None, compare=False
    )


@dataclass(frozen=True)
class ModuleSpec:
    """One module (see the module text)."""

    key: ModuleKey
    title: str
    question: str
    feature: Feature  # the tick that shows it
    scopes: tuple[Scope, ...]
    settings_used: tuple[str, ...]  # its numbers change with these settings
    build: Callable[[BuildContext], Awaitable[DashboardOut]]
    gathers: bool = False  # built from the other modules' answers (Overview)
    # Without its tick it answers as a report that isn't there (404), not as one that is refused
    # (403): PLAN-V35's reports (T2-5's "Done when"). BD and Sales keep their 403.
    hidden: bool = False


def _me(context: BuildContext) -> Who:
    if context.owner_id is None:
        raise ValueError("Just me needs the person's HubSpot owner")
    return me_who(context.owner_id)


async def build_bd(context: BuildContext) -> DashboardOut:
    """The BD pipeline (`bd.py`)."""
    facts = await gather.bd_facts(context.session, context.specs, context.settings, context.now)
    await context.session.rollback()  # the read is over: no connection is held while counting
    who = _me(context) if context.scope == "me" else team_who(facts)
    return await asyncio.to_thread(bd.build, facts, who, context.scope, context.settings)


async def build_sales(context: BuildContext) -> DashboardOut:
    """The Sales pipeline (`sales.py`)."""
    facts = await gather.sales_facts(context.session, context.now)
    await context.session.rollback()  # the read is over: no connection is held while counting
    who = _me(context) if context.scope == "me" else whole_team()
    return await asyncio.to_thread(sales.build, facts, who, context.scope, context.settings)


async def build_claims(context: BuildContext) -> DashboardOut:
    """Claims (`claims.py`, PLAN-V35 T2-5): Finance's claims, through core's hook."""
    facts = await gather.claims_facts(context.session, context.specs, context.now)
    await context.session.rollback()  # the read is over: no connection is held while counting
    return await asyncio.to_thread(claims.build, facts, context.scope, context.settings)


async def build_card_coding(context: BuildContext) -> DashboardOut:
    """Card coding (`card_coding.py`, PLAN-V35 T3-5): Finance's card lines, through core's hook."""
    facts = await gather.card_facts(context.session, context.specs, context.now)
    await context.session.rollback()  # the read is over: no connection is held while counting
    return await asyncio.to_thread(
        card_coding.build, facts, context.scope, context.settings, context.now
    )


async def build_ops(context: BuildContext) -> DashboardOut:
    """The Ops report (`ops.py`)."""
    facts = await gather.job_facts(context.session, context.specs, context.now)
    await context.session.rollback()  # the read is over: no connection is held while counting
    return await asyncio.to_thread(ops.build, facts, context.scope, context.settings, context.now)


async def build_strategy(context: BuildContext) -> DashboardOut:
    """The Strategy meeting report (`strategy.py`, PLAN-V38 T7-1): the key projects and their
    meetings, through core's hook."""
    facts = await gather.strategy_facts(
        context.session, context.specs, context.settings, context.now
    )
    await context.session.rollback()  # the read is over: no connection is held while counting
    return await asyncio.to_thread(strategy.build, facts, context.scope, context.now)


# The modules the Overview may gather, by key, for a card that couldn't be counted.
TITLES: Final[dict[ModuleKey, str]] = {
    "bd": bd.TITLE,
    "sales": sales.TITLE,
    "claims": claims.TITLE,
    "card_coding": card_coding.TITLE,
    "ops": ops.TITLE,
    "strategy": strategy.TITLE,
}


async def build_overview(context: BuildContext) -> DashboardOut:
    """The Overview (`overview.py`), from the other modules' answers in the 5-minute memory."""
    if context.dashboard is None:
        raise ValueError("The Overview needs the other modules' answers")
    parts: list[overview.Part] = []
    for key in context.visible:
        title = TITLES.get(key, key)
        try:
            parts.append(overview.Part(key, title, await context.dashboard(key)))
        except Exception:  # one module's failure leaves the others on the Overview
            log.exception("overview_module_failed", extra={"dashboard": key})
            await context.session.rollback()
            parts.append(overview.Part(key, title, None))
    move: BigMove | None = None
    moves_failed = False
    try:
        move = await gather.big_move(
            context.session,
            scope=context.scope,
            owner_id=context.owner_id,
            projects=context.projects,
            now=context.now,
        )
    except Exception:  # the Overview still shows the modules
        log.exception("overview_moves_failed")
        moves_failed = True
    await context.session.rollback()  # the read is over: no connection is held
    return overview.build(parts, context.scope, context.now, move=move, moves_failed=moves_failed)


BD: Final = ModuleSpec(
    key="bd",
    title=bd.TITLE,
    question=bd.QUESTION,
    feature="dashboards.bd",
    scopes=bd.SCOPES,
    settings_used=(
        "bd_team_name",
        "bd_target_first_meetings",
        "bd_target_calls",
        "bd_target_call_to_meeting_pct",
        "bd_show_days_to_first_meeting",
    ),
    build=build_bd,
)

SALES: Final = ModuleSpec(
    key="sales",
    title=sales.TITLE,
    question=sales.QUESTION,
    feature="dashboards.sales",
    scopes=sales.SCOPES,
    settings_used=(
        "sales_target_quarter_aud",
        "sales_target_cover",
        "sales_target_win_rate_pct",
        "sales_weight_early_pct",
        "sales_weight_proposal_pct",
        "sales_weight_negotiation_pct",
        "today_quiet_days",
        "sales_show_value_at_risk",
    ),
    build=build_sales,
)

CLAIMS: Final = ModuleSpec(
    key="claims",
    title=claims.TITLE,
    question=claims.QUESTION,
    feature="dashboards.claims",
    scopes=claims.SCOPES,  # the whole team only: a claim has no HubSpot owner
    settings_used=("claims_days_to_repay_target", "claim_limit_aud"),
    build=build_claims,
)

CARD_CODING: Final = ModuleSpec(
    key="card_coding",
    title=card_coding.TITLE,
    question=card_coding.QUESTION,
    feature="dashboards.card_coding",
    scopes=card_coding.SCOPES,  # the whole team only: a card line has no HubSpot owner
    settings_used=("card_export_working_day",),  # the due day
    build=build_card_coding,
    hidden=True,
)

OPS: Final = ModuleSpec(
    key="ops",
    title=ops.TITLE,
    question=ops.QUESTION,
    feature="dashboards.ops",
    scopes=ops.SCOPES,
    settings_used=("ops_variation_waiting_days",),
    build=build_ops,
    hidden=True,
)

STRATEGY: Final = ModuleSpec(
    key="strategy",
    title=strategy.TITLE,
    question=strategy.QUESTION,
    feature="dashboards.strategy",
    scopes=strategy.SCOPES,  # the whole team only (TBC: Just me would be the account's projects)
    # Where a project sits (its group, Focus follow-up and strategy date, by the field map), and
    # who to ask about a Client relations project.
    settings_used=(
        "strategy_meeting_field_group",
        "strategy_meeting_field_focus",
        "strategy_meeting_field_strategy_date",
        "strategy_meeting_field_cr_rep",
    ),
    build=build_strategy,
    hidden=True,
)

OVERVIEW: Final = ModuleSpec(
    key="overview",
    title=overview.TITLE,
    question=overview.QUESTION,
    feature="dashboards.overview",
    scopes=overview.SCOPES,
    settings_used=(),  # its memory holds the settings of the modules it gathers
    build=build_overview,
    gathers=True,
)

# The built modules, in any order: `ordered` puts them in `ORDER`.
MODULES: Final[tuple[ModuleSpec, ...]] = (
    OVERVIEW,
    BD,
    SALES,
    CLAIMS,
    CARD_CODING,
    OPS,
    STRATEGY,
)


# The reports that are another project's page in Reporting (PLAN-V39 choice 11): on the demo
# site each is hidden while that project is switched off in Settings → Demo, and the Overview
# then gathers one tile less. BD pipeline and Sales pipeline are Reporting's own.
REPORT_OF: Final[dict[str, str]] = {
    "claims": "finance",
    "card_coding": "finance",
    "ops": "ops",
    "strategy": "strategy_meeting",
}


def shown_modules(app: Any, modules: Sequence[ModuleSpec] = MODULES) -> Sequence[ModuleSpec]:
    """The modules a person's request may show: all of them on live. On the demo site, less the
    reports of a project that is hidden now."""
    return [
        module
        for module in modules
        if module.key not in REPORT_OF or demo.shows(app, REPORT_OF[module.key])
    ]


def ordered(modules: Sequence[ModuleSpec]) -> list[ModuleSpec]:
    """Overview first, then BD pipeline, Sales pipeline, Claims, Card coding, Ops and the Strategy
    meeting."""
    return sorted(modules, key=lambda module: ORDER.index(module.key))


def find(key: str, modules: Sequence[ModuleSpec]) -> ModuleSpec | None:
    return next((module for module in modules if module.key == key), None)


def check_modules(modules: Sequence[ModuleSpec] = MODULES) -> None:
    """The backend won't start with two modules of one key, a module behind another project's
    tick, or one that uses a setting `Settings` doesn't have. (Two modules may share a tick,
    though each has its own now: PLAN-V35 gave Claims and Card coding one each.)"""
    keys = [module.key for module in modules]
    if len(set(keys)) != len(keys):
        raise RuntimeError("Two dashboard modules share a key")
    for module in modules:
        if not module.feature.startswith("dashboards."):
            raise RuntimeError(f"The {module.key} dashboard needs a Dashboards tick")
        missing = [name for name in module.settings_used if name not in Settings.model_fields]
        if missing:
            raise RuntimeError(f"The {module.key} dashboard uses unknown settings: {missing}")
        if not module.scopes:
            raise RuntimeError(f"The {module.key} dashboard offers no scope")
