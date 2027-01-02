"""What we promised: its routes (PLAN-V41 T3-3, choice 35), under /api/v1/companies/promises.

Behind the Meetings tick, for a meeting's row, its pre-read and its brief. Everyone with the tick
sees the same promises, whoever made them. A Viewer may read them, and not press a button. None of
these asks HubSpot or Claude anything, so they are free. The rules are in `promises_service.py`.
"""

import uuid
from typing import Annotated, Final

from fastapi import APIRouter, Depends, Path, Query, Request

from apps.companies import promises_service as service
from apps.companies.promises_service import (
    PAGE_MAX,
    PAGE_SIZE,
    CompanyPromises,
    PromiseDecisionIn,
    PromiseOut,
    PromiseTaskIn,
)
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.models import SafeText
from core.api.signin import NowDep

router = APIRouter(prefix="/promises")
TICK: Final = "companies.meetings"
PromiseId = Annotated[uuid.UUID, Path(description="The promise's `id`")]


@router.get(
    "",
    response_model=CompanyPromises,
    dependencies=[Depends(need(TICK))],
    summary="What we promised a company",
    description=(
        "What Contour said it would do for this company in the last 90 days and nobody ticked off "
        "yet, for a meeting's row, the top of its pre-read and its brief (`limit=3` there). Each "
        "was found by AI in the note of a call somebody picked up or a meeting that was held, and "
        "checked by code: its quoted words are in the note, and its day was worked out from them. "
        "`on` is false while the helper is switched off: show nothing then. A company nobody "
        "promised anything has an empty list: show nothing either. Everyone with the Meetings "
        "tick sees the same ones. They are for Contour's own people: never in what goes to a "
        "client. Free: our own tables only."
    ),
)
async def list_promises(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    company_key: Annotated[
        SafeText,
        Query(min_length=1, max_length=64, description="The meeting's company: its HubSpot id"),
    ],
    limit: Annotated[int, Query(ge=1, le=PAGE_MAX, description="At most this many")] = PAGE_SIZE,
) -> CompanyPromises:
    return await service.company_promises(
        session,
        request.app,
        auth.user if auth is not None else None,
        settings,
        company_key,
        limit=limit,
        now=now,
    )


@router.patch(
    "/{promise_id}",
    response_model=PromiseOut,
    dependencies=[Depends(need(TICK, write=True))],
    summary="Done, Not a promise, or Undo",
    description=(
        "`done` and `not_a_promise` take it off the list for everyone; `open` is Undo, and puts it "
        "back. Nothing goes to HubSpot: a task it has stays as it is. Pressed twice, it changes "
        "nothing. 404 `promise_not_found`; 403 `viewer_read_only` for a Viewer."
    ),
)
async def decide_promise(
    promise_id: PromiseId,
    body: PromiseDecisionIn,
    session: SessionDep,
    auth: SignedInDep,
    now: NowDep,
) -> PromiseOut:
    user = auth.user if auth is not None else None
    shown = await service.decide(session, user, promise_id, body.state, now)
    await session.commit()
    return shown


@router.put(
    "/{promise_id}/task",
    response_model=PromiseOut,
    dependencies=[Depends(need(TICK, write=True))],
    summary="Join a promise to the task I made for it",
    description=(
        "The last step of 'Make it a task'. The app's own task form opens with the company, the "
        "promise's words and its day, has its 5 seconds to undo, and makes the task (POST "
        "/companies/assistant/tasks). Then send the `id` of that answer here as `write_id`. The "
        "promise stays on the list, with `task_state` open, until its task is done. This sends "
        "nothing to HubSpot, and twice is fine. If it fails, say nothing: the morning's look finds "
        "the task by its words. 404 `promise_not_found`; 422 `promise_task_unknown` when it isn't "
        "a task I made for this company; 403 `viewer_read_only` for a Viewer."
    ),
)
async def join_promise_task(
    promise_id: PromiseId,
    body: PromiseTaskIn,
    session: SessionDep,
    auth: SignedInDep,
    now: NowDep,
) -> PromiseOut:
    shown = await service.join_task(session, auth, promise_id, body.write_id, now)
    await session.commit()
    return shown
