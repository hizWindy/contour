"""Try again's routes (PLAN-V41 T3-1, choices 31 to 33), under /api/v1/companies/try-again.

Behind the Call logs tick, where the tab is. The list is always the signed-in person's own calls,
for an Admin too. A Viewer may read, but not press "Stop trying". It asks HubSpot and Claude
nothing, so it is free. The reads are in `try_again_store.py`, the rules in `try_again.py`.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, Response

from apps.companies import try_again_store as store
from apps.companies.try_again_store import (
    PAGE_MAX,
    PAGE_SIZE,
    StoppedTrying,
    StopTryingIn,
    TryAgain,
)
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.errors import Problem
from core.api.models import OFFSET_MAX
from core.api.signin import NowDep

router = APIRouter(prefix="/try-again")


def nobody_named() -> Problem:
    return Problem(
        422,
        "Nobody was named",
        "Say who to stop ringing: a contact, or a company.",
        code="try_again_who",
    )


def no_account() -> Problem:
    """Sign-in is off, so there is no list of anyone's own."""
    return Problem(409, "Nobody is signed in", store.SIGNED_OUT, code="try_again_signed_out")


@router.get(
    "",
    response_model=TryAgain,
    dependencies=[Depends(need("companies.call_logs"))],
    summary="Who to ring again",
    description=(
        "The people whose newest call from me was No answer, Left voicemail, Left live message or "
        "Busy in the last `try_again_days` days, and nobody got through since. Each comes with "
        "the part of the day to try next, in the client's own city, and one line that says why. "
        "First the ones that are good to ring right now (`good_now`), then people at a company "
        "with an open deal or on my newest My accounts list, then the newest call. Not on it: a "
        "wrong number, someone we meet or met since, someone rung in the last "
        "`try_again_gap_hours` hours, and someone I pressed Stop trying for. Nobody at a weekend "
        "(`weekend`). After `try_again_most` tries in a row it suggests an email. A call logged in "
        "Contour counts at once, also before it is sent; HubSpot's own calls are in it up to "
        "`copied_until`. `total` is the tab's count. Always my own calls, for an Admin too: with "
        "no linked HubSpot user, `state` and `sentence` say so. Free: our own tables only."
    ),
)
async def list_try_again(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    limit: Annotated[int, Query(ge=1, le=PAGE_MAX)] = PAGE_SIZE,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
) -> TryAgain:
    return await store.try_again(
        session,
        user=auth.user if auth is not None else None,
        specs=request.app.state.apps,
        settings=settings,
        now=now,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/stops",
    response_model=StoppedTrying,
    status_code=201,
    dependencies=[Depends(need("companies.call_logs", write=True))],
    summary="Stop trying",
    description=(
        "Takes someone off my Try again list: the row's contact, or its company when the row has "
        "no contact. Only my own list changes, and nothing goes to HubSpot. They come back when I "
        "ring them again and nobody answers. Pressed twice, it is one row. Undo is DELETE with the "
        "`id` it gives. 422 `try_again_who` with neither a contact nor a company; 409 "
        "`try_again_signed_out` while sign-in is off; 403 `viewer_read_only` for a Viewer."
    ),
)
async def stop_trying(
    body: StopTryingIn, session: SessionDep, auth: SignedInDep, now: NowDep
) -> StoppedTrying:
    if auth is None:
        raise no_account()
    if not body.contact_id and not body.company_key:
        raise nobody_named()
    rest_id = await store.stop_trying(session, auth.user.id, body, now)
    await session.commit()
    return StoppedTrying(id=rest_id)


@router.delete(
    "/stops/{stop_id}",
    status_code=204,
    dependencies=[Depends(need("companies.call_logs", write=True))],
    summary="Undo Stop trying",
    description="Puts them back on my list, when the rules still have them on it. Twice is fine.",
)
async def undo_stop_trying(
    stop_id: Annotated[uuid.UUID, Path(description="What Stop trying gave back")],
    session: SessionDep,
    auth: SignedInDep,
) -> Response:
    if auth is None:
        raise no_account()
    await store.undo_stop(session, auth.user.id, stop_id)
    await session.commit()
    return Response(status_code=204)
