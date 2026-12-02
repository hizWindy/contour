"""The Dashboards' modules (PLAN-V30 choices 1, 2 and 18 to 20): each one's tick, title, question,
place, scopes, and how it is counted.

- **The order:** Overview first, then BD pipeline, then Sales pipeline (`ORDER`, choice 2).
- **Only built modules are listed** (`MODULES`): BD pipeline now. Sales pipeline (T4-2) and
  Overview (T4-3) join here when they are built, each with a `ModuleSpec` like `BD`; Claims, Card
  coding and Ops join with Parts 5 and 6, each with its own new tick. A tick whose module isn't
  built opens nothing yet.
- **Building one** (`ModuleSpec.build`, with a `BuildContext`): the module reads its facts, the
  read ends (no database connection is held while counting), and the numbers are counted in a
  thread. The answer is the same for everyone in a scope, so it is kept for 5 minutes
  (`cache.py`), keyed by `settings_used` too.
- **Overview** (T4-3) will build from the other modules' own answers (their headline KPI and
  their first Do next row) through `BuildContext.dashboard`, so it shows only the modules the
  person may see (`BuildContext.visible`), which its cache key must then hold.
"""

import asyncio
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards import bd, gather
from apps.dashboards.facts import me_who, team_who
from apps.dashboards.schemas import DashboardOut, ModuleKey, Scope
from core.apps import AppSpec
from core.auth.features import Feature
from core.config import Settings

ORDER: Final[tuple[ModuleKey, ...]] = ("overview", "bd", "sales")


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


async def build_bd(context: BuildContext) -> DashboardOut:
    """The BD pipeline (`bd.py`)."""
    facts = await gather.bd_facts(context.session, context.specs, context.settings, context.now)
    await context.session.rollback()  # the read is over: no connection is held while counting
    if context.scope == "me":
        if context.owner_id is None:
            raise ValueError("Just me needs the person's HubSpot owner")
        who = me_who(context.owner_id)
    else:
        who = team_who(facts)
    return await asyncio.to_thread(bd.build, facts, who, context.scope, context.settings)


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
    ),
    build=build_bd,
)

# The built modules, in any order: `ordered` puts them in `ORDER`.
MODULES: Final[tuple[ModuleSpec, ...]] = (BD,)


def ordered(modules: Sequence[ModuleSpec]) -> list[ModuleSpec]:
    """Overview first, then BD pipeline, then Sales pipeline."""
    return sorted(modules, key=lambda module: ORDER.index(module.key))


def find(key: str, modules: Sequence[ModuleSpec]) -> ModuleSpec | None:
    return next((module for module in modules if module.key == key), None)


def check_modules(modules: Sequence[ModuleSpec] = MODULES) -> None:
    """The backend won't start with two modules of one key, a module behind another project's
    tick, or one that uses a setting `Settings` doesn't have. (Two modules may share a tick:
    Claims and Card coding will share `dashboards.finance`, Part 5.)"""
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
