"""The Dashboards' routes, under /api/v1/dashboards (PLAN-V30 T3-1, choice 19).

- `GET ""`: the modules open to me, each with its status word and amber count, my star, the module
  the tab opens on, and whether Just me can be used.
- `GET "/{module}"`: one dashboard: the question, today's answer, the KPIs, the charts with their
  click lists, and Do next.
- `PUT "/star"`: the module that opens first for me.

Every route needs at least one Dashboards tick (the project's guard, `require_app`); each module
needs its own (`dashboards.overview`, `dashboards.bd`, `dashboards.sales`, `dashboards.claims`).
The logic is in
`service.py`; the numbers are counted from our copies only, never a live HubSpot call.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request

from apps.dashboards import service, weekly
from apps.dashboards.cache import DashboardCache
from apps.dashboards.schemas import DashboardOut, DashboardsOut, Scope, StarIn, StarOut
from core.api.access import AppAccessDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.models import OFFSET_MAX
from core.api.signin import NowDep

router = APIRouter()

ScopeQuery = Annotated[
    Scope,
    Query(
        description=(
            "team: the whole team (the BD reps in HubSpot's BD team, or everyone while it isn't "
            "found). me: just my own numbers, through my account's HubSpot user (409 "
            "`no_hubspot_link` without one)"
        )
    ),
]
ModulePath = Annotated[
    str,
    Path(
        min_length=1,
        max_length=32,
        pattern=r"^[A-Za-z0-9_-]+$",
        description="The module: overview, bd, sales or claims",
        examples=["sales"],
    ),
]


def cache_of(request: Request) -> DashboardCache:
    """The app's 5-minute memory of the dashboards, made on first use."""
    state = request.app.state
    cache: DashboardCache | None = getattr(state, "dashboard_cache", None)
    if cache is None:
        cache = DashboardCache()
        state.dashboard_cache = cache
    return cache


@router.get(
    "",
    response_model=DashboardsOut,
    summary="The dashboards open to me",
    description=(
        "The built modules I have the tick for, Overview first, then BD pipeline, then Sales "
        "pipeline, then Claims, each with its status word and how many of its KPIs are Behind "
        "or Needs you, "
        "for the scope asked. One module: no switcher. Two or more: a switcher. `opens` is the "
        "module the tab opens on: my star while it is listed, else the first. `just_me` says "
        "whether Just me can be used (my account needs a HubSpot user). Free: counted from our "
        "copies, kept for 5 minutes. 403 `feature_not_allowed` without any Dashboards tick. 409 "
        "`no_hubspot_link` for `scope=me` without a HubSpot user."
    ),
)
async def list_dashboards(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    access: AppAccessDep,
    now: NowDep,
    scope: ScopeQuery = "team",
) -> DashboardsOut:
    return await service.list_dashboards(
        access=access,
        session=session,
        specs=request.app.state.apps,
        settings=settings,
        now=now,
        scope=scope,
        cache=cache_of(request),
    )


@router.put(
    "/star",
    response_model=StarOut,
    summary="Pick the dashboard that opens first",
    description=(
        "Keeps which module opens first for me (`module`), or none (null): then the first "
        "module opens. It changes only my own view, so a Viewer may star too. 404 "
        "`dashboard_not_found` for a module not built yet. 403 `feature_not_allowed` without "
        "its tick. 409 `no_account` while sign-in is off: a star is kept for each person."
    ),
)
async def star_dashboard(body: StarIn, session: SessionDep, access: AppAccessDep) -> StarOut:
    return await service.save_star(body.module, access=access, session=session)


@router.get(
    "/{module}",
    response_model=DashboardOut,
    summary="One dashboard",
    description=(
        "The module's question, today's answer (written by code, never Claude), its KPI cards "
        "(each with its target line, change, 8-week trend and status), its charts with the "
        "lists behind them (25 rows a group at most, with the full count, so one request is "
        "enough), and Do next (8 rows at most, each with the buttons I may use: nothing is sent "
        "on its own). BD pipeline's charts are `funnel` and `bars`; Sales pipeline's are `pace` "
        "(won against the target's pace, with the forecast) and `stages` (open deals by stage). "
        "Claims' are two `bars` charts (money waiting by how long, and spend by category this "
        "month beside last); its cards and bars each carry a `link` that opens Finance's list "
        "with the same filter, its Do next is the claims I may approve (never my own, none "
        "without the Approve claims tick), and it has the whole team only. "
        "The Overview has no chart: its KPI cards are each module I may see, by its headline "
        "KPI with `module` and `why`, the one to look at first first, and its Do next is Needs "
        "you today, each module's most urgent row with `module`. Free: counted from our copies, "
        "never a live HubSpot call, and kept for 5 minutes for each module, scope and person "
        "(the Overview's for each set of modules a person may see). 404 "
        "`dashboard_not_found` for a module that "
        "doesn't exist or isn't built yet. 403 `feature_not_allowed` without its tick. 409 "
        "`no_hubspot_link` for `scope=me` without a HubSpot user, and `scope_not_offered` for a "
        "scope the module doesn't have."
    ),
)
async def read_dashboard(
    module: ModulePath,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    access: AppAccessDep,
    now: NowDep,
    scope: ScopeQuery = "team",
) -> DashboardOut:
    return await service.read_dashboard(
        module,
        access=access,
        session=session,
        specs=request.app.state.apps,
        settings=settings,
        now=now,
        scope=scope,
        cache=cache_of(request),
    )


@router.get(
    "/bd/weekly-reports",
    response_model=weekly.TeamWeeksOut,
    dependencies=[Depends(need("dashboards.bd"))],
    summary="Everyone's weekly reports, by week",
    description=(
        "For the past weeks under BD pipeline (PLAN-V35): each week that has a weekly report, "
        "the newest first (this week too), paged by week with `limit` (1 to 26) and `offset`. "
        "Each week lists each person's name, code's four numbers (calls, first meetings, "
        "pre-reads sent, deals moved) and whether they sent it. A report's answers show only "
        "once it is sent; before that `answers` is empty. Free: saved rows only, never Claude "
        "or HubSpot. 403 `feature_not_allowed` without the BD pipeline tick."
    ),
)
async def list_team_weekly_reports(
    request: Request,
    session: SessionDep,
    now: NowDep,
    limit: Annotated[int, Query(ge=1, le=weekly.WEEKS_MAX)] = weekly.WEEKS,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
) -> weekly.TeamWeeksOut:
    return await weekly.team_weeks(
        session, request.app.state.apps, now=now, limit=limit, offset=offset
    )
