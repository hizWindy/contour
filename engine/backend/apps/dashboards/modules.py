"""The Dashboards' modules (PLAN-V30 choices 1, 2 and 18 to 20): each one's tick, title, question,
place, scopes, and how it is counted.

- **The order:** Overview first, then BD pipeline, then Sales pipeline, then Claims (`ORDER`,
  choice 2).
- **Only built modules are listed** (`MODULES`): Overview (T4-3), BD pipeline (T4-1), Sales
  pipeline (T4-2) and Claims (PLAN-V35 T2-5). Card coding and Ops join with PLAN-V35's Parts 3
  and 4, each with a `ModuleSpec` like `BD`. Their ticks are in core already
  (`dashboards.card_coding`, `dashboards.ops`, PLAN-V35 T1-1): a tick whose module isn't built
  opens nothing yet.
- **Claims** has the whole team only (`scopes`): Just me leaves it out of the Overview, and its
  own page answers 409 `scope_not_offered` for it.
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
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards import bd, claims, gather, overview, sales
from apps.dashboards.facts import BigMove, Who, me_who, team_who, whole_team
from apps.dashboards.schemas import DashboardOut, ModuleKey, Scope
from core.apps import AppSpec
from core.auth.features import Feature
from core.config import Settings

log = logging.getLogger(__name__)

ORDER: Final[tuple[ModuleKey, ...]] = ("overview", "bd", "sales", "claims")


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


# The modules the Overview may gather, by key, for a card that couldn't be counted.
TITLES: Final[dict[ModuleKey, str]] = {
    "bd": bd.TITLE,
    "sales": sales.TITLE,
    "claims": claims.TITLE,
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
MODULES: Final[tuple[ModuleSpec, ...]] = (OVERVIEW, BD, SALES, CLAIMS)


def ordered(modules: Sequence[ModuleSpec]) -> list[ModuleSpec]:
    """Overview first, then BD pipeline, then Sales pipeline, then Claims."""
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
