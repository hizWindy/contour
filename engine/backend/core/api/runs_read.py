"""Run endpoints that only read: the estimate, the list, the cost by day, one run, and its log.

They are split from `core/api/runs.py` (start, watch, stop, resume) so the package that builds
these and the package that builds those never edit the same file. The two routers share the
`/runs` prefix and the `runs` tag. Each route calls the matching `RunManager` method, which calls
`core/runs/reads.py` or `core/runs/estimate.py`. None of them uses `SessionDep`: the reads open
their own short sessions.

`/runs/summary` and `/runs/estimate` are declared before `/runs/{run_id}`, so the id route can't
swallow them. This router is included before the other one in `create_app`.
"""

import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query

from core.api.access import APP_DEFAULT_FEATURES, AppAccessDep, check_include_deleted
from core.api.deps import RunManagerDep
from core.api.models import INT32_MAX, OFFSET_MAX, SafeText
from core.runs.schemas import (
    EventLog,
    RunCreate,
    RunEstimate,
    RunOut,
    RunPage,
    RunStatus,
    RunSummary,
)

router = APIRouter(prefix="/runs", tags=["runs"])

_LEAD_FINDER_RUN_FEATURES = ("lead_finder.results", "lead_finder.start_run")
_RUN_READ_FEATURES: dict[str, tuple[str, ...]] = {
    **APP_DEFAULT_FEATURES,
    "lead_finder": _LEAD_FINDER_RUN_FEATURES,
}


def _check_run_read(access: AppAccessDep, app: str) -> None:
    if app == "lead_finder":
        access.check_feature(*_LEAD_FINDER_RUN_FEATURES)
    else:
        access.check(app)


@router.post(
    "/estimate",
    response_model=RunEstimate,
    summary="What would this run cost?",
    description=(
        "Takes the same body as `POST /runs` but never starts anything and never calls Claude. "
        "A body that isn't valid is a normal answer with `valid: false` and the fields in "
        "`errors`. `blocked` says why a valid run can't start."
    ),
)
async def estimate_run(
    access: AppAccessDep, body: RunCreate, manager: RunManagerDep
) -> RunEstimate:
    access.check_not_viewer()
    if body.mode == "testset":
        access.check_platform_admin()
    if body.app == "lead_finder":
        access.check_feature("lead_finder.start_run", write=True)
    else:
        access.check(body.app, write=True)
    return await manager.estimate(body)


@router.get(
    "",
    response_model=RunPage,
    summary="List runs, newest first",
    description=(
        "`since` and `until` are dates in Australia/Melbourne, the same kind of date as `since` "
        "of `GET /runs/summary`. A run is in when the Melbourne day it was created on is on or "
        "after `since` and on or before `until`. `offset` can't pass 1000000. A deleted run "
        "(PLAN-V34) is left out unless `include_deleted`, which only an Admin may ask for: anyone "
        "else gets 403 `admin_only`. `reset_only` lists only the runs that are reset now, and "
        "`reset_total` counts them with the same filters either way (the Reset tab's badge)."
    ),
)
async def list_runs(
    access: AppAccessDep,
    manager: RunManagerDep,
    app: Annotated[SafeText | None, Query(max_length=64, examples=["lead_finder"])] = None,
    mode: Annotated[SafeText | None, Query(max_length=32, examples=["discovery"])] = None,
    status: Annotated[
        list[RunStatus] | None, Query(description="Repeat the key to match several")
    ] = None,
    since: Annotated[
        date | None, Query(description="Created on or after this day (Australia/Melbourne)")
    ] = None,
    until: Annotated[
        date | None, Query(description="Created on or before this day (Australia/Melbourne)")
    ] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
    include_deleted: Annotated[
        bool, Query(description="Admins only: include the runs in the recycle bin")
    ] = False,
    reset_only: Annotated[bool, Query(description="Only the runs that are reset now")] = False,
) -> RunPage:
    check_include_deleted(access.auth, include_deleted)
    apps: list[str] | None = None
    if app is not None:
        _check_run_read(access, app)
    else:
        # Only the projects this person may use.
        apps = access.allowed(feature_by_app=_RUN_READ_FEATURES)
    return await manager.list_runs(
        app=app,
        apps=apps,
        mode=mode,
        status=status,
        since=since,
        until=until,
        limit=limit,
        offset=offset,
        include_deleted=include_deleted,
        reset_only=reset_only,
    )


@router.get(
    "/summary",
    response_model=RunSummary,
    summary="Cost and runs by day",
    description=(
        "For the cost chart. Days without a run are left out. Each day is a date in "
        "Australia/Melbourne, by the time the run was created. Every run counts, a deleted one "
        "too: its cost was spent."
    ),
)
async def run_summary(
    access: AppAccessDep,
    manager: RunManagerDep,
    since: Annotated[
        date | None,
        Query(description="First day (Australia/Melbourne). Default: 30 days ago"),
    ] = None,
) -> RunSummary:
    apps = access.allowed()  # first: the check comes before the run engine is asked
    return await manager.summary(since, apps=apps)


@router.get("/{run_id}", response_model=RunOut, summary="One run")
async def get_run(run_id: uuid.UUID, manager: RunManagerDep, access: AppAccessDep) -> RunOut:
    run = await manager.get_run(run_id)
    _check_run_read(access, run.app)
    return run


@router.get(
    "/{run_id}/log",
    response_model=EventLog,
    summary="The events of a run, oldest first",
    description=(
        "The same events the live stream sends, from the saved copy. Read the next page with "
        "`after` set to the last `seq` you have. `last_seq` is the highest `seq` the run has."
    ),
)
async def get_run_log(
    run_id: uuid.UUID,
    manager: RunManagerDep,
    access: AppAccessDep,
    after: Annotated[
        int, Query(ge=0, le=INT32_MAX, description="Only events with a higher seq")
    ] = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 200,
) -> EventLog:
    if not access.open:
        _check_run_read(access, (await manager.get_run(run_id)).app)
    return await manager.event_log(run_id, after, limit)
