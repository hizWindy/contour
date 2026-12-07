"""Ops' routes, under /api/v1/ops (PLAN-V35 Part 4).

Every route needs the Ops tick, `ops.jobs` ("See and update jobs"): the project's own guard
refuses anyone with no Ops tick, and each route names the tick again. A Viewer with the tick can
look but not change: every route that writes says `write=True`.
"""

from fastapi import APIRouter, Depends

from apps.ops.rules import STAGE_LABELS, STAGES, is_open
from apps.ops.schemas import StageOut, StagesOut
from core.api.access import need

router = APIRouter()

READ = Depends(need("ops.jobs"))


@router.get(
    "/stages",
    response_model=StagesOut,
    summary="The stages a job moves through",
    description=(
        "Design and approvals, Ordering, On site, Handover and Done, in that order, each with "
        "its key and the words on screen, for the list's filter and a job's stage picker. Free: "
        "fixed by code. 403 `feature_not_allowed` without the Ops tick."
    ),
    dependencies=[READ],
)
async def list_stages() -> StagesOut:
    return StagesOut(
        stages=[
            StageOut(key=stage, label=STAGE_LABELS[stage], open=is_open(stage)) for stage in STAGES
        ]
    )
