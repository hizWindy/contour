"""The Deals tab's routes (PLAN-V29), under /api/v1/companies/deals.

Behind the Deals tick (`companies.deals`): a Viewer may read, but never updates HubSpot. T5-4's
are "Update HubSpot" for a review's fills (the service is deals/update.py): the preview, the send
after the website's 5-second hold with Undo, and the review's write as our log has it. "Make it a
task" is Today's task route (`POST /companies/assistant/tasks`, with the deal's `deal_id`).

The deal review's runner is made here on first use (`deal_review_runner`), for the review routes
that come with the tab (T5-5); the backend stops it when it stops (`stop_deal_reviews`).
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request

from apps.companies.deals.review import ReviewRunner
from apps.companies.deals.update import (
    DealFillIn,
    DealFillOut,
    DealFillSend,
    fills_of,
    preview_fills,
    send_fills,
)
from core.api.access import SignedInDep, can_feature, need
from core.api.deps import SessionDep, SettingsDep
from core.claude.client import get_claude
from core.db.engine import get_sessionmaker

router = APIRouter(prefix="/deals")

DealId = Annotated[
    str, Path(min_length=1, max_length=32, pattern=r"^[0-9]+$", description="HubSpot's deal id")
]
READS = need("companies.deals")
CHANGES = need("companies.deals", write=True)
RESEARCH = "companies.research"  # a review made with a research report needs this tick too


def deal_review_runner(request: Request) -> ReviewRunner:
    """The app's deal review runner, made on first use, for the review routes (T5-5). The backend
    stops it when it stops (`stop_deal_reviews`). A test puts its own in app.state."""
    runner: ReviewRunner | None = getattr(request.app.state, "deal_review_runner", None)
    if runner is None:
        sessions = getattr(request.app.state, "session_factory", None) or get_sessionmaker()
        runner = ReviewRunner(sessions=sessions, claude=get_claude)
        request.app.state.deal_review_runner = runner
    return runner


@router.get(
    "/{deal_id}/fills",
    response_model=DealFillOut | None,
    dependencies=[Depends(READS)],
    summary="A deal review's update to HubSpot, if there is one",
    description=(
        "The review's write as our log has it: previewed, sent, part sent or failed, with each "
        "fill's `state`. Null when its fills were never previewed. It reads our log only, never "
        "HubSpot, so it is free, and a Viewer may read it. `can_write` says whether Update "
        "HubSpot can be pressed now, as far as the backend knows; `waiting_for` has the card's "
        "words when updating deals isn't on yet. 404 `deal_not_found` (not in our HubSpot copy) "
        "or `review_not_found` (not this deal's, or made with a research report and this "
        "person has no Research tick). Behind the Deals tick (403 `feature_not_allowed`)."
    ),
)
async def read_deal_fills(
    deal_id: DealId,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    review_id: Annotated[uuid.UUID, Query(description="The deal's review")],
) -> DealFillOut | None:
    return await fills_of(
        session,
        deal_id,
        review_id,
        app=request.app,
        settings=settings,
        reports=can_feature(auth, RESEARCH),
    )


@router.post(
    "/{deal_id}/fills/preview",
    response_model=DealFillOut,
    dependencies=[Depends(CHANGES)],
    summary="Check a deal review's fields before updating HubSpot",
    description=(
        "Update HubSpot's first step (PLAN-V29 choice 34): the review's fills (every one, or "
        "`fields`), each with the field, the new value and its source call, as HubSpot has the "
        "deal now (two free reads): `state` `new` (empty in HubSpot, so it will be written), "
        "`kept` (HubSpot has a value, which stays: Contour never changes a filled field) or "
        "`refused` (HubSpot can't take the value, with `reason`). Saved as a preview "
        "(`write_id`, `status` `previewed`); nothing is written. Then the website holds for 5 "
        "seconds with Undo, then sends it (POST /deals/{deal_id}/fills). A review whose fills "
        "were sent gives that write back, and HubSpot isn't asked: a review's fills are written "
        "once. Updating deals needs the key's deals write scope and HubSpot writing on; until "
        "then `can_write` is false, `waiting_for` is 'Updating deals isn't on yet. Ask your "
        "Platform admin.', each fill is `unchecked`, `write_id` is null and nothing is sent "
        "(the scope is known from the connection check, else one free probe that writes "
        "nothing): the card offers Copy. 404 `deal_not_found`, `review_not_found` or "
        "`deal_not_in_hubspot`. 409 `review_not_ready`. 422 `nothing_to_fill`, "
        "`fill_not_in_review`. 503 `hubspot_unavailable`, with `Retry-After`. Behind the Deals "
        "tick; a Viewer gets 403 `viewer_read_only`."
    ),
)
async def preview_deal_fills(
    deal_id: DealId,
    body: DealFillIn,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
) -> DealFillOut:
    return await preview_fills(
        session,
        deal_id,
        body,
        app=request.app,
        settings=settings,
        reports=can_feature(auth, RESEARCH),
    )


@router.post(
    "/{deal_id}/fills",
    response_model=DealFillOut,
    dependencies=[Depends(CHANGES)],
    summary="Update HubSpot with a deal review's fields",
    description=(
        "Writes the preview with this `write_id`, after the website's 5-second hold: empty "
        "fields only, in one change, each write logged. HubSpot is read again first: a field "
        "someone filled since the preview is `held`, not written, and `detail` says so. Each "
        "fill's `state` says what happened (`written`, `held`, `kept`, `refused` or `failed`). "
        "Once only: a preview that was sent gives its write back, and nothing is sent again; a "
        "failed one may be sent again (HubSpot is read first, so nothing is written twice). "
        "409 `deal_updates_off` while updating deals isn't on yet ('Updating deals isn't on "
        "yet. Ask your Platform admin.'): nothing is sent. If HubSpot refuses for a missing "
        "permission, nothing is written, `status` is `failed`, and `waiting_for` has the same "
        "words. 409 `fill_sending` while it is being sent. 404 `fill_preview_not_found` (not "
        "this deal's preview), `deal_not_found` or `review_not_found`. 503 "
        "`hubspot_unavailable`, with `Retry-After`. Behind the Deals tick; a Viewer gets 403 "
        "`viewer_read_only`."
    ),
)
async def send_deal_fills(
    deal_id: DealId,
    body: DealFillSend,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
) -> DealFillOut:
    return await send_fills(
        session,
        deal_id,
        body,
        app=request.app,
        settings=settings,
        reports=can_feature(auth, RESEARCH),
    )
