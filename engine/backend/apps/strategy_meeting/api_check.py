"""The monthly check's routes (PLAN-V38 T6-3, lane L), under /api/v1/strategy-meeting:

- `GET /list-check`: the newest check, for "Keep the list right": the five rules, each
  suggestion with its reason and its rules, and whether it is done. The Run tick's.
- `POST /list-check/{hubspot_deal_id}/take`: does one suggestion: Add puts the deal on the list,
  Drop takes its project off. The list's history names the monthly check.
- `POST /list-check/{hubspot_deal_id}/undo`: takes one done suggestion back.

Nothing joins or leaves the list without one of these clicks. A Viewer with the Run tick reads
only (403 `viewer_read_only`). No route here asks AI or HubSpot, and none writes to HubSpot. A
route checks the request and calls a service (`list_check.py`).
"""

from typing import Annotated, Final

from fastapi import APIRouter, Depends, Path

from apps.strategy_meeting import list_check
from apps.strategy_meeting.api_projects import person_of
from apps.strategy_meeting.now import RUN
from apps.strategy_meeting.schemas import (
    DEAL_ID_PATTERN,
    StrategyListCheckDoIn,
    StrategyListCheckOut,
    StrategyProjectStateOut,
)
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.signin import NowDep

router = APIRouter()

RUN_READ = Depends(need(RUN))
RUN_WRITE = Depends(need(RUN, write=True))

CHECK: Final = "/list-check"
ONE: Final = "/list-check/{hubspot_deal_id}"
NO_RUN: Final = "403 `feature_not_allowed` without the Run tick."
VIEWER: Final = "403 `viewer_read_only` for a Viewer."
NOT_FOUND: Final = (
    "404 `no_list_check` before the first check, 404 `not_suggested` for a deal that isn't one "
    "of its suggestions."
)
DealId = Annotated[
    str,
    Path(pattern=DEAL_ID_PATTERN, max_length=32, description="The suggestion's HubSpot deal"),
]


@router.get(
    CHECK,
    response_model=StrategyListCheckOut,
    summary="Keep the list right",
    description=(
        "The newest monthly check: the five rules (code checks the value and the timing, AI the "
        "other three while AI task 7 is on), and its suggestions, adds the biggest first, then "
        "drops the surest first, 10 of each at most. Each has its reason (AI's, checked, else "
        "code's), its rules, and `done` once the list says so. Names, values and places are read "
        "again as it opens. No AI request. 404 `no_list_check` before the first check. " + NO_RUN
    ),
    dependencies=[RUN_READ],
)
async def strategy_list_check(
    db: SessionDep, settings: SettingsDep, now: NowDep
) -> StrategyListCheckOut:
    return await list_check.read_check(db, settings, now)


@router.post(
    f"{ONE}/take",
    response_model=StrategyProjectStateOut,
    summary="Take a suggestion",
    description=(
        "Add puts the deal on the list in its group (no version needed); Drop takes its "
        "project off, with the version last read. The list's history says the monthly check did "
        "it. Nothing is written to HubSpot. 409 `already_on_list`, 409 `already_off_list`, 409 "
        "`list_full`, 409 `project_changed`, 404 `deal_not_found` when the deal isn't open any "
        "more, 422 `version_needed`. " + NOT_FOUND + " " + VIEWER + " " + NO_RUN
    ),
    dependencies=[RUN_WRITE],
)
async def strategy_list_check_take(
    hubspot_deal_id: DealId,
    body: StrategyListCheckDoIn,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyProjectStateOut:
    return await list_check.take(db, settings, now, hubspot_deal_id, body, person_of(auth))


@router.post(
    f"{ONE}/undo",
    response_model=StrategyProjectStateOut,
    summary="Undo a suggestion",
    description=(
        "Takes one done suggestion back, with the project's version last read: an add's project "
        "comes off the list, a drop's goes back on as it was (its deal may have closed since). "
        "The list's history says the monthly check did it. 409 `nothing_to_undo` when it isn't "
        "done, 409 `project_changed`, 409 `list_full`, 422 `version_needed`. "
        + NOT_FOUND
        + " "
        + VIEWER
        + " "
        + NO_RUN
    ),
    dependencies=[RUN_WRITE],
)
async def strategy_list_check_undo(
    hubspot_deal_id: DealId,
    body: StrategyListCheckDoIn,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyProjectStateOut:
    return await list_check.undo(db, settings, now, hubspot_deal_id, body, person_of(auth))
