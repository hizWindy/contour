"""The Dashboards' routes' logic (PLAN-V30 T3-1, choices 18 to 23). The routes are in `api.py`.

- **Which modules** (`visible`): the built ones this person has the tick for, Overview first.
  While sign-in is off, every built module (as every route is open then).
- **The list** (`list_dashboards`): each module's status word, amber count and headline KPI's
  name and value (Home's Reporting card, PLAN-V31 choice 25), from its own answer for the scope
  asked (the whole team unless said); the person's star; the module the tab opens on (the star
  while it is in the list, else the first); and whether Just me can be used. A module whose
  count fails still shows, with no status and no headline, and the failure is logged.
- **One dashboard** (`read_dashboard`): 404 for a module that doesn't exist or isn't built yet,
  403 without its tick, then its answer from the 5-minute memory (`cache.py`), with only the
  buttons this person may use (`actions.for_person`), the links into Ops' Jobs only for someone
  who can open Jobs (`ops.for_reader`: the Ops tick), the links into Finance's claims only for
  an approver (`claims.for_reader`: the Approve claims tick), the links into Finance's Card
  coding page only for someone who codes the card (`card_coding.for_reader`: the "Code the card
  statement" tick), the links into the Strategy meeting tab only for someone who can open it
  (`strategy.for_reader`: either of its ticks, PLAN-V38 T7-1), and their own bar marked on the BD
  reps chart (`marked_for`: their account's HubSpot user; no owner id is sent for it).
- **The Overview** (`counted`) gathers the other modules this person may see, each through the
  same memory, so its own memory is kept for each set of modules, with their settings. Its big
  move (choice 15) is a lead's only with that project's tick (`projects_of`, as Today has them),
  so its memory is kept for each set of those projects too; for Just me it is kept for the
  person's HubSpot owner already.
- **Just me** (choice 23) is the person's own HubSpot owner (PLAN-V23's link): without one, a 409
  says why, and the whole team still works. Who may see the whole team is TBC with Levi (L3):
  until then anyone with a module's tick sees both scopes.
- **What changed** (PLAN-V35 T5-4, `notes.with_note`): this week's saved note is added to one
  dashboard after the memory and the person's own buttons: one small query, never a Claude
  request. The Overview's is gathered from the notes of the modules this person may see.
- **The star** (`save_star`): which module opens first, kept for each person in
  `core.user_prefs` (`dashboards.star`). A Viewer may star too: it changes only their own view.
  It needs someone signed in (409 while sign-in is off), and the module's tick.
"""

import logging
from collections.abc import Hashable, Sequence
from datetime import datetime
from typing import Final, cast, get_args

from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards import actions, card_coding, claims, notes, ops, strategy
from apps.dashboards.bd import REPS_KEY
from apps.dashboards.cache import DashboardCache
from apps.dashboards.modules import (
    MODULES,
    BuildContext,
    ModuleSpec,
    find,
    ordered,
)
from apps.dashboards.overview import headline_of
from apps.dashboards.schemas import (
    BarsChart,
    Chart,
    DashboardOut,
    DashboardsOut,
    ModuleKey,
    ModuleOut,
    Scope,
    StarOut,
)
from core.api.access import AppAccess, can_feature, can_use
from core.api.errors import Problem
from core.apps import AppSpec
from core.auth.sessions import AuthContext
from core.config import Settings
from core.hubspot.owners import hubspot_user
from core.prefs.personal import read_pref, save_pref

log = logging.getLogger(__name__)

STAR_KEY: Final = "dashboards.star"
MODULE_KEYS: Final[frozenset[str]] = frozenset(get_args(ModuleKey))

# The words (PLAN-V15 "Words for errors": what happened, then what to do). PLAN-V31 choice 22:
# people see "Reporting", and each module is a report; the API paths and ticks keep their names.
NOT_FOUND_TITLE: Final = "We can't find that report"
NOT_FOUND_DETAIL: Final = "It may not be built yet. Go back to Reporting and pick one there."
JUST_ME_TITLE: Final = "Just me needs your HubSpot user"
NO_ACCOUNT_WORDS: Final = (
    "Nobody is signed in, so there are no numbers of your own. Whole team shows everyone's."
)
NO_HUBSPOT_USER_WORDS: Final = (
    "Your account has no HubSpot user, so there are no numbers of your own. Whole team still shows."
)
SCOPE_TITLE: Final = "This report has no Just me"
SCOPE_DETAIL: Final = "It shows the whole team only. Pick Whole team."
STAR_TITLE: Final = "Nobody is signed in"
STAR_DETAIL: Final = (
    "A star is kept for each person, so it needs sign-in. The first report opens for now."
)


def not_linked_words(asker: str) -> str:
    return (
        "Your account isn't linked to a HubSpot user yet, so Just me can't pick out your "
        f"numbers. Ask {asker} to link it in People. Whole team still shows."
    )


def dashboard_not_found() -> Problem:
    return Problem(404, NOT_FOUND_TITLE, NOT_FOUND_DETAIL, code="dashboard_not_found")


def scope_not_offered() -> Problem:
    return Problem(409, SCOPE_TITLE, SCOPE_DETAIL, code="scope_not_offered")


def star_needs_sign_in() -> Problem:
    return Problem(409, STAR_TITLE, STAR_DETAIL, code="no_account")


# --- Who and what ------------------------------------------------------------------------------


def visible(auth: AuthContext | None, modules: Sequence[ModuleSpec] = MODULES) -> list[ModuleSpec]:
    """The built modules this person may see, Overview first (see the module text)."""
    return [module for module in ordered(modules) if can_feature(auth, module.feature)]


def just_me_note(access: AppAccess) -> str | None:
    """Why Just me can't be used, in plain words; None when it can."""
    auth = access.auth
    if auth is None:
        return NO_ACCOUNT_WORDS
    state = hubspot_user(auth.user)
    if state == "linked":
        return None
    if state == "none":
        return NO_HUBSPOT_USER_WORDS
    return not_linked_words(access.platform_admin_name or "the Platform admin")


def owner_for(scope: Scope, access: AppAccess) -> str | None:
    """The person's HubSpot owner for Just me (409 without one), or None for the whole team."""
    if scope == "team":
        return None
    note = just_me_note(access)
    if note is not None or access.auth is None:
        raise Problem(409, JUST_ME_TITLE, note or NO_ACCOUNT_WORDS, code="no_hubspot_link")
    return access.auth.user.hubspot_owner_id


def my_owner(access: AppAccess) -> str | None:
    """The person's own HubSpot owner, while their account is linked to one; else None."""
    auth = access.auth
    if auth is None or hubspot_user(auth.user) != "linked":
        return None
    return auth.user.hubspot_owner_id


def marked_for(dashboard: DashboardOut, owner_id: str | None) -> DashboardOut:
    """The dashboard with this person's own bar marked (`you`) on the BD reps chart. The chart
    is counted once for everyone (the 5-minute memory), so each person's mark is added here."""
    if owner_id is None:
        return dashboard
    charts: list[Chart] = []
    marked = False
    for chart in dashboard.charts:
        if (
            isinstance(chart, BarsChart)
            and chart.key == REPS_KEY
            and any(bar.key == owner_id for bar in chart.bars)
        ):
            bars = [bar.model_copy(update={"you": bar.key == owner_id}) for bar in chart.bars]
            chart = chart.model_copy(update={"bars": bars})
            marked = True
        charts.append(chart)
    return dashboard.model_copy(update={"charts": charts}) if marked else dashboard


def projects_of(auth: AuthContext | None, specs: Sequence[AppSpec]) -> tuple[str, ...]:
    """The projects whose own companies (not in HubSpot yet) this person may see: those that list
    companies on the Companies page, whose tick they have, as Today has them (the Companies
    project's `visible_leads`). Every one while sign-in is off."""
    return tuple(
        sorted(
            spec.company_leads.app
            for spec in specs
            if spec.company_leads is not None and can_use(auth, spec.name)
        )
    )


def opens_of(shown: Sequence[ModuleSpec], star: ModuleKey | None) -> ModuleKey | None:
    """The module the tab opens on: the star while it is shown, else the first."""
    keys = [module.key for module in shown]
    if star is not None and star in keys:
        return star
    return keys[0] if keys else None


async def read_star(session: AsyncSession, auth: AuthContext | None) -> ModuleKey | None:
    """The person's star, or None (none, nobody signed in, or a key no longer known)."""
    if auth is None:
        return None
    value = await read_pref(session, auth.user.id, STAR_KEY)
    return cast(ModuleKey, value) if isinstance(value, str) and value in MODULE_KEYS else None


# --- Counting, through the 5-minute memory ---------------------------------------------------


def gathered_by(
    module: ModuleSpec, visible: Sequence[str], scope: Scope, modules: Sequence[ModuleSpec]
) -> list[ModuleSpec]:
    """The modules a gathering module (the Overview) shows: those visible to the person that
    offer this scope, never another gathering one. None for any other module."""
    if not module.gathers:
        return []
    found = [find(key, modules) for key in visible]
    return [
        other
        for other in ordered([one for one in found if one is not None])
        if not other.gathers and scope in other.scopes
    ]


async def counted(
    module: ModuleSpec,
    *,
    cache: DashboardCache,
    session: AsyncSession,
    specs: Sequence[AppSpec],
    settings: Settings,
    now: datetime,
    scope: Scope,
    owner_id: str | None,
    visible: Sequence[str] = (),
    modules: Sequence[ModuleSpec] = MODULES,
    projects: Sequence[str] = (),
) -> DashboardOut:
    """The module's answer for this scope, counted at most once in 5 minutes. `visible`: the
    modules this person may see, which the Overview gathers; `projects`: those whose companies
    the person may see, for the Overview's big move (see the module text)."""
    parts = gathered_by(module, visible, scope, modules)
    used = [module.settings_used, *(part.settings_used for part in parts)]
    names = sorted({name for names in used for name in names})
    keys: tuple[ModuleKey, ...] = tuple(part.key for part in parts)
    seen = tuple(sorted(projects)) if module.gathers else ()
    key: tuple[Hashable, ...] = (
        module.key,
        scope,
        owner_id or "",
        tuple(getattr(settings, name) for name in names),
        keys,
        seen,
    )

    async def other(wanted: ModuleKey) -> DashboardOut:
        """Another module's answer, through the same memory."""
        part = next((part for part in parts if part.key == wanted), None)
        if part is None:
            raise ValueError(f"The {module.key} dashboard doesn't gather {wanted}")
        return await counted(
            part,
            cache=cache,
            session=session,
            specs=specs,
            settings=settings,
            now=now,
            scope=scope,
            owner_id=owner_id,
            modules=modules,
        )

    context = BuildContext(
        session=session,
        specs=specs,
        settings=settings,
        now=now,
        scope=scope,
        owner_id=owner_id,
        visible=keys,
        projects=seen,
        dashboard=other,
    )
    return await cache.get(key, now, lambda: module.build(context))


# --- The routes' work ------------------------------------------------------------------------


async def list_dashboards(
    *,
    access: AppAccess,
    session: AsyncSession,
    specs: Sequence[AppSpec],
    settings: Settings,
    now: datetime,
    scope: Scope,
    cache: DashboardCache,
    modules: Sequence[ModuleSpec] = MODULES,
    shown_specs: Sequence[AppSpec] | None = None,
) -> DashboardsOut:
    """The modules open to this person (see the module text). `shown_specs`: the projects a
    person's request may show (the demo site hides some, PLAN-V39 choice 11), for whose companies
    the Overview's big move may name. Left out: every one in `specs`."""
    owner_id = owner_for(scope, access)
    shown = visible(access.auth, modules)
    keys = [module.key for module in shown]
    projects = projects_of(access.auth, specs if shown_specs is None else shown_specs)
    star = await read_star(session, access.auth)
    listed: list[ModuleOut] = []
    for module in shown:
        dashboard: DashboardOut | None = None
        if scope in module.scopes:
            try:
                dashboard = await counted(
                    module,
                    cache=cache,
                    session=session,
                    specs=specs,
                    settings=settings,
                    now=now,
                    scope=scope,
                    owner_id=owner_id,
                    visible=keys,
                    modules=modules,
                    projects=projects,
                )
            except Exception:  # one module's failure leaves the list, and the others, working
                log.exception("dashboard_count_failed", extra={"dashboard": module.key})
                await session.rollback()
        headline = headline_of(dashboard) if dashboard else None
        listed.append(
            ModuleOut(
                key=module.key,
                title=module.title,
                question=module.question,
                status=dashboard.status if dashboard else None,
                status_word=dashboard.status_word if dashboard else None,
                amber=dashboard.amber if dashboard else 0,
                starred=module.key == star,
                headline_name=headline.name if headline else None,
                headline_value=headline.value_text if headline else None,
            )
        )
    kept_star = star if star in {module.key for module in shown} else None
    note = just_me_note(access)
    return DashboardsOut(
        modules=listed,
        opens=opens_of(shown, kept_star),
        star=kept_star,
        can_star=access.auth is not None,
        scope=scope,
        just_me=note is None,
        just_me_note=note,
    )


async def read_dashboard(
    key: str,
    *,
    access: AppAccess,
    session: AsyncSession,
    specs: Sequence[AppSpec],
    settings: Settings,
    now: datetime,
    scope: Scope,
    cache: DashboardCache,
    modules: Sequence[ModuleSpec] = MODULES,
    shown_specs: Sequence[AppSpec] | None = None,
    hidden: frozenset[str] = actions.NOTHING_HIDDEN,
) -> DashboardOut:
    """One dashboard (see the module text). `shown_specs`: as in `list_dashboards`. `hidden`:
    the projects of the menu the demo site hides now, whose row buttons go (PLAN-V39 T4-3)."""
    module = find(key, modules)
    if module is None or (module.hidden and not can_feature(access.auth, module.feature)):
        raise dashboard_not_found()
    access.check_feature(module.feature)
    if scope not in module.scopes:
        raise scope_not_offered()
    owner_id = owner_for(scope, access)
    seen = [shown.key for shown in visible(access.auth, modules)]
    dashboard = await counted(
        module,
        cache=cache,
        session=session,
        specs=specs,
        settings=settings,
        now=now,
        scope=scope,
        owner_id=owner_id,
        visible=seen,
        modules=modules,
        projects=projects_of(access.auth, specs if shown_specs is None else shown_specs),
    )
    fitted = ops.for_reader(
        actions.for_person(dashboard, access.auth, hidden),
        opens=can_feature(access.auth, ops.JOBS_TICK),
    )
    fitted = claims.for_reader(fitted, opens=can_feature(access.auth, claims.APPROVE_TICK))
    fitted = card_coding.for_reader(fitted, opens=can_feature(access.auth, card_coding.CODE_TICK))
    fitted = strategy.for_reader(
        fitted, opens=any(can_feature(access.auth, tick) for tick in strategy.TICKS)
    )
    mine = marked_for(fitted, my_owner(access))
    # This week's saved note, read after the 5-minute memory and the person's own buttons.
    return await notes.with_note(mine, session=session, scope=scope, now=now, visible=seen)


async def save_star(
    module_key: ModuleKey | None,
    *,
    access: AppAccess,
    session: AsyncSession,
    modules: Sequence[ModuleSpec] = MODULES,
) -> StarOut:
    """Keeps which module opens first for this person; None takes the star away."""
    if access.auth is None:
        raise star_needs_sign_in()
    if module_key is not None:
        module = find(module_key, modules)
        if module is None or (module.hidden and not can_feature(access.auth, module.feature)):
            raise dashboard_not_found()
        access.check_feature(module.feature)
    await save_pref(session, access.auth.user.id, STAR_KEY, module_key)
    shown = visible(access.auth, modules)
    return StarOut(star=module_key, opens=opens_of(shown, module_key))
