"""The claims routes, under /api/v1/finance (PLAN-V35 T2-2, choices 12 to 19).

**Anyone signed in** (`open_page()`, a Viewer too), each for their own claims only:

- `GET /claims/form`: what the New claim sheet needs.
- `GET /jobs`: the client jobs to pick from.
- `POST /claims`: send a claim, as a form with an optional file.
- `GET /claims`: my claims.
- `GET /claims/{id}`, `PATCH /claims/{id}`, `POST /claims/{id}/withdraw`.
- `PUT /claims/{id}/receipt`, `DELETE /claims/{id}/receipt`, `GET /claims/{id}/receipt`.

**Approvers** (`need("finance.approve")`; the routes that change something refuse a Viewer):

- `GET /approver/claims`: everyone's claims, with filters and flags.
- `POST /approver/claims/approve`, `/undo-approve` and `/pay`: up to 100 claims at once.
- `POST /approver/claims/{id}/send-back`: with a note.
- Each of those four names a claim with the change mark (`updated_at`) the approver last read:
  a claim that changed since is left as it was.
- `GET /approver/pay-run.csv`: the pay run.

A route checks the request and calls `claims.py`, which holds the rules. The two routes that take
a file are made with `capped(...)`: a request over the limit is refused before it is read in.
No route here uses Claude or asks HubSpot.
"""

import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated, Final

from fastapi import APIRouter, Depends, File, Form, Path, Query, Request, Response, UploadFile

from apps.finance import claims, files, jobs, pay_run
from apps.finance.claim_store import Filters
from apps.finance.claims import Asker
from apps.finance.schemas import (
    AMOUNT_MAX,
    BATCH_MAX,
    PAGE_DEFAULT,
    PAGE_MAX,
    AgeFilter,
    ApproverClaimsOut,
    BatchOut,
    ClaimFormOut,
    ClaimOut,
    ClaimPatch,
    ClaimsOut,
    ClaimsSeenIn,
    ClaimStatus,
    FlagFilter,
    JobKind,
    JobPicksOut,
    ListOrder,
    MonthText,
    PayIn,
    SendBackIn,
)
from apps.finance.tables import CATEGORY_KEY_PATTERN, LIMITS
from core import demo
from core.api.access import SignedInDep, can_feature, need, open_page
from core.api.deps import SessionDep, SettingsDep
from core.api.models import NO_NUL_PATTERN, OFFSET_MAX
from core.api.signin import NowDep
from core.api.uploads import capped
from core.auth.features import is_viewer
from core.claim_flags import melbourne_day
from core.job_picks import PICKS_MAX

APPROVE: Final = "finance.approve"
OPEN: Final = [Depends(open_page())]  # anyone signed in: the route keeps to the person's own claims
LOOK: Final = [Depends(need(APPROVE))]  # an approver, a Viewer with the tick too
DECIDE: Final = [Depends(need(APPROVE, write=True))]  # an approver who may change things

router = APIRouter()
# The routes that take a file: the whole request is capped before it is read in.
uploads = APIRouter(route_class=capped(files.REQUEST_MAX_BYTES, files.too_big))


def asker_of(auth: SignedInDep) -> Asker:
    """Who asks. With sign-in off nobody is "me", and every list is open, as everywhere."""
    if auth is None:
        return Asker(user_id=None, approver=True)
    return Asker(
        user_id=auth.user.id,
        approver=can_feature(auth, APPROVE),
        viewer=is_viewer(auth.user.role),
    )


AskerDep = Annotated[Asker, Depends(asker_of)]
ClaimId = Annotated[uuid.UUID, Path(description="The claim's id")]
LimitQuery = Annotated[int, Query(ge=1, le=PAGE_MAX, description="How many claims a page")]
OffsetQuery = Annotated[int, Query(ge=0, le=OFFSET_MAX, description="How many to skip")]
ReceiptFile = Annotated[
    UploadFile,
    File(
        description=(
            "The receipt: a JPEG, a PNG or a PDF of 2 MB at most. Its type is read from its "
            "first bytes, never from its name"
        )
    ),
]

FILE_RULES: Final = (
    "The file is a JPEG, a PNG or a PDF, by its first bytes, of 2 MB at most: 413 "
    "`receipt_too_big` for a bigger one (refused before it is read in), 422 `receipt_type` for "
    "any other kind, 422 `receipt_empty` for an empty one."
)
OWN_ONLY: Final = (
    "403 `claim_not_yours` for someone else's claim: the same answer whether it exists or not, "
    "unless I am an approver (then 404 `claim_not_found` for one that isn't there). 409 "
    "`no_account` while sign-in is off."
)
LOCKED: Final = (
    "409 once it is Approved (`already_approved`), Paid (`already_paid`) or Withdrawn "
    "(`withdrawn`)."
)
SEEN: Final = (
    "Each claim goes with its `updated_at` as I last read it (the change mark in every claim's "
    "answer). A claim that changed since then, like a new amount or its receipt taken away, is "
    "left as it was with the reason `changed`: I decide only what I read. "
)
BATCH: Final = (
    f"Up to {BATCH_MAX} claims, as `claims`: an `id` and an `updated_at` each. "
    + SEEN
    + "Each claim is changed only if it is still in the right step, "
    "checked in the same statement, so a second click or a second approver changes nothing. "
    "`done` has the claims that changed; `skipped` has the rest, each with why in plain words "
    "(`own_claim`, `not_found`, `already_approved`, `already_paid`, `already_sent_back`, "
    "`withdrawn`, `not_approved`, `pay_date_before_claim`, `pay_date_before_sent`, `changed`). "
    "My own claims are always "
    "skipped: an approver never decides their own. With one claim asked for: 403 `own_claim` "
    "for my own, 404 `claim_not_found` for one that isn't there. 403 `viewer_read_only` for a "
    "Viewer, 403 `feature_not_allowed` without the Approve claims tick, 409 `no_account` while "
    "sign-in is off."
)


# --- Anyone signed in ----------------------------------------------------------------------------


@router.get(
    "/claims/form",
    response_model=ClaimFormOut,
    dependencies=OPEN,
    summary="What the New claim sheet needs",
    description=(
        "The categories that can be picked, the claim limit, the biggest file and the file "
        "types the server takes, and whether I can send a claim and approve claims. Open to "
        "anyone signed in."
    ),
)
async def read_form(session: SessionDep, settings: SettingsDep, asker: AskerDep) -> ClaimFormOut:
    return await claims.form(session, asker=asker, settings=settings)


@router.get(
    "/jobs",
    response_model=JobPicksOut,
    dependencies=OPEN,
    summary="The client jobs to pick from",
    description=(
        "For the claim's client job: Ops jobs first (once Ops is in), then HubSpot companies "
        "from our copy, both by `q` (never a HubSpot request), then 'No client (office cost)', "
        "always last. `q` needs 2 letters or more: with fewer, nothing is looked up and the "
        "answer is 'No client (office cost)' alone. `offset` gives the next HubSpot companies "
        "while `more` is true. Only a name and a city are sent. Open to anyone signed in."
    ),
)
async def list_job_picks(
    request: Request,
    session: SessionDep,
    q: Annotated[
        str, Query(max_length=120, pattern=NO_NUL_PATTERN, description="The search word")
    ] = "",
    limit: Annotated[int, Query(ge=1, le=PICKS_MAX, description="How many of each kind")] = 10,
    offset: OffsetQuery = 0,
) -> JobPicksOut:
    # None to pick while the demo site hides Ops (PLAN-V39 choice 11).
    return await jobs.picks(session, demo.shown_apps(request.app), q, limit, offset)


@uploads.post(
    "/claims",
    response_model=ClaimOut,
    status_code=201,
    responses={
        200: {
            "model": ClaimOut,
            "description": "The claim this same send made a moment ago: nothing new was made",
        }
    },
    dependencies=OPEN,
    summary="Send a claim",
    description=(
        "Sends a new claim for me, as a form (`multipart/form-data`) with the receipt beside it "
        "if there is one. A claim with no receipt is taken and flagged. "
        + FILE_RULES
        + " `gst` left out: the amount divided by 11. The client job is `job_kind` with "
        "`job_id` from `GET /finance/jobs`; its name is read from our own copy, never from the "
        "form (422 `job_not_found` for one that isn't in the list). 422 with the field for a "
        "day after today, a category that can't be picked, or GST over the amount. Words I "
        "typed are kept with any email address hidden. The same send again inside 10 minutes "
        "(the same receipt file and the same fields, while the first claim is still Sent, "
        "Approved or Paid) makes no second claim: it answers 200 with the first one. Open to "
        "anyone signed in, a Viewer too. 409 `no_account` while sign-in is off."
    ),
)
async def send_claim(
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    asker: AskerDep,
    now: NowDep,
    spent_on: Annotated[date, Form(description="The day of the spend: today or earlier")],
    what_for: Annotated[
        str,
        Form(
            min_length=1,
            max_length=LIMITS["claim.what_for"],
            pattern=NO_NUL_PATTERN,
            description="The shop, or what it was for",
            examples=["Taxi to site"],
        ),
    ],
    category: Annotated[
        str,
        Form(pattern=CATEGORY_KEY_PATTERN, description="A category's key", examples=["travel"]),
    ],
    amount: Annotated[
        Decimal,
        Form(
            gt=0,
            le=AMOUNT_MAX,
            max_digits=9,
            decimal_places=2,
            description="What was paid, in A$, GST included",
            examples=["84.50"],
        ),
    ],
    gst: Annotated[
        Decimal | None,
        Form(
            ge=0,
            max_digits=9,
            decimal_places=2,
            description="The GST inside the amount, in A$. Left out: the amount divided by 11",
            examples=["7.68"],
        ),
    ] = None,
    job_kind: Annotated[
        JobKind, Form(description="ops_job or hubspot_company with `job_id`, or none")
    ] = "none",
    job_id: Annotated[
        str | None,
        Form(max_length=LIMITS["claim.job_id"], pattern=NO_NUL_PATTERN, description="The job's id"),
    ] = None,
    note: Annotated[
        str | None, Form(max_length=LIMITS["claim.note"], pattern=NO_NUL_PATTERN)
    ] = None,
    file: Annotated[
        UploadFile | None,
        File(description="The receipt: a JPEG, a PNG or a PDF of 2 MB at most. Optional"),
    ] = None,
) -> ClaimOut:
    upload = await files.read_upload(file)
    made = await claims.send(
        session,
        asker=asker,
        specs=request.app.state.apps,
        settings=settings,
        now=now,
        spent_on=spent_on,
        what_for=what_for,
        category=category,
        amount=amount,
        gst=gst,
        job_kind=job_kind,
        job_id=job_id,
        note=note,
        upload=upload,
    )
    if made.again:
        response.status_code = 200  # the first claim again: nothing was created
    return made.claim


@router.get(
    "/claims",
    response_model=ClaimsOut,
    dependencies=OPEN,
    summary="My claims",
    description=(
        "My own claims, the newest sent first, each with its step, its flags and what I may do "
        "with it. Never anyone else's. Empty while sign-in is off. Open to anyone signed in."
    ),
)
async def list_my_claims(
    session: SessionDep,
    settings: SettingsDep,
    asker: AskerDep,
    now: NowDep,
    status: Annotated[ClaimStatus | None, Query(description="Only this step")] = None,
    limit: LimitQuery = PAGE_DEFAULT,
    offset: OffsetQuery = 0,
) -> ClaimsOut:
    return await claims.my_claims(
        session, asker=asker, settings=settings, now=now, status=status, limit=limit, offset=offset
    )


@router.get(
    "/claims/{claim_id}",
    response_model=ClaimOut,
    dependencies=OPEN,
    summary="One claim",
    description=(
        "One claim, for its own person or an approver. 403 `claim_not_yours` for anyone else, "
        "the same answer whether the claim exists or not. An approver gets 404 "
        "`claim_not_found` for one that isn't there."
    ),
)
async def read_claim(
    claim_id: ClaimId, session: SessionDep, settings: SettingsDep, asker: AskerDep, now: NowDep
) -> ClaimOut:
    return await claims.read(session, claim_id, asker=asker, settings=settings, now=now)


@router.patch(
    "/claims/{claim_id}",
    response_model=ClaimOut,
    dependencies=OPEN,
    summary="Change my claim",
    description=(
        "Changes my own claim while it is Sent or Sent back. Only the fields sent change; an "
        "empty `note` takes the note away. A new `amount` with no `gst` beside it sets GST to "
        "the amount divided by 11. A claim that was Sent back is sent again by any change, an "
        "empty one too: it is Sent from now. " + LOCKED + " " + OWN_ONLY
    ),
)
async def change_claim(
    claim_id: ClaimId,
    body: ClaimPatch,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    asker: AskerDep,
    now: NowDep,
) -> ClaimOut:
    return await claims.edit(
        session,
        claim_id,
        body,
        asker=asker,
        specs=request.app.state.apps,
        settings=settings,
        now=now,
    )


@router.post(
    "/claims/{claim_id}/withdraw",
    response_model=ClaimOut,
    dependencies=OPEN,
    summary="Withdraw my claim",
    description=(
        "Takes my own claim back while it is Sent or Sent back. It stays in my list as "
        "Withdrawn. " + LOCKED + " " + OWN_ONLY
    ),
)
async def withdraw_claim(
    claim_id: ClaimId, session: SessionDep, settings: SettingsDep, asker: AskerDep, now: NowDep
) -> ClaimOut:
    return await claims.withdraw(session, claim_id, asker=asker, settings=settings, now=now)


@uploads.put(
    "/claims/{claim_id}/receipt",
    response_model=ClaimOut,
    dependencies=OPEN,
    summary="Add or swap my claim's receipt",
    description=(
        "Keeps this file as my claim's receipt, in place of the one it had, while the claim is "
        "Sent or Sent back. A claim that was Sent back is sent again. "
        + FILE_RULES
        + " "
        + LOCKED
        + " "
        + OWN_ONLY
    ),
)
async def put_receipt(
    claim_id: ClaimId,
    file: ReceiptFile,
    session: SessionDep,
    settings: SettingsDep,
    asker: AskerDep,
    now: NowDep,
) -> ClaimOut:
    upload = await files.read_upload(file)
    if upload is None:
        raise files.empty()
    return await claims.put_receipt(
        session, claim_id, upload, asker=asker, settings=settings, now=now
    )


@router.delete(
    "/claims/{claim_id}/receipt",
    response_model=ClaimOut,
    dependencies=OPEN,
    summary="Take my claim's receipt away",
    description=(
        "Removes the receipt from my own claim while it is Sent or Sent back; the claim is then "
        "flagged No receipt. A claim that was Sent back is sent again. A claim with no receipt "
        "stays as it is. " + LOCKED + " " + OWN_ONLY
    ),
)
async def remove_receipt(
    claim_id: ClaimId, session: SessionDep, settings: SettingsDep, asker: AskerDep, now: NowDep
) -> ClaimOut:
    return await claims.remove_receipt(session, claim_id, asker=asker, settings=settings, now=now)


@router.get(
    "/claims/{claim_id}/receipt",
    response_class=Response,
    dependencies=OPEN,
    summary="A claim's receipt, the file",
    description=(
        "The receipt itself, for the claim's own person and the approvers only. It comes with "
        "the type that was stored, `X-Content-Type-Options: nosniff`, no caching "
        "(`Cache-Control: no-store`), and a `Content-Disposition` with a name the server made: "
        "a photo shows in the page, a PDF downloads. 403 `claim_not_yours` for anyone else, the "
        "same answer whether the claim exists or not. 404 `receipt_not_found` for a claim with "
        "no receipt."
    ),
    responses={
        200: {
            "description": "The file",
            "content": {
                "image/jpeg": {"schema": {"type": "string", "format": "binary"}},
                "image/png": {"schema": {"type": "string", "format": "binary"}},
                "application/pdf": {"schema": {"type": "string", "format": "binary"}},
            },
        }
    },
)
async def read_receipt(claim_id: ClaimId, session: SessionDep, asker: AskerDep) -> Response:
    found, spent_on = await claims.receipt_file(session, claim_id, asker=asker)
    return Response(
        content=found.content,
        media_type=found.content_type,
        headers=files.headers(found.content_type, spent_on),
    )


# --- Approvers -----------------------------------------------------------------------------------


@router.get(
    "/approver/claims",
    response_model=ApproverClaimsOut,
    dependencies=LOOK,
    summary="Everyone's claims, for an approver",
    description=(
        "Every claim that matches the filters, the longest wait first (`sort=newest` turns it "
        "round), each with its flags and what I may do with it: never anything for my own "
        "claim. With `total` and `amount_total` for everything that matches, not only this "
        "page, and the people who have claims for the person filter. The filters add up (all "
        "must hold): `status` (may repeat), `person`, `category`, `flag` (`no_receipt`, "
        "`over_limit`: over the claim limit, `waiting`: Sent or Approved and sent 8 or more "
        "Melbourne days ago, or `any` of the three), `month` (the day of the spend, YYYY-MM), "
        "`paid_month` (the pay date), `paid_days` (the pay date is in the last N Melbourne days) "
        "and `age` (Melbourne days since it was sent: `0-2`, `3-7` or `8+`). With no `status`, "
        "every step is listed, and the longest wait first then goes step by step: Sent, "
        "Approved, Sent back, then the rest. A Viewer with the tick may look. "
        "403 `feature_not_allowed` without the Approve claims tick."
    ),
)
async def list_claims(
    session: SessionDep,
    settings: SettingsDep,
    asker: AskerDep,
    now: NowDep,
    status: Annotated[
        list[ClaimStatus] | None,
        Query(max_length=5, description="Only these steps. It may repeat"),
    ] = None,
    person: Annotated[uuid.UUID | None, Query(description="Only this person's claims")] = None,
    flag: Annotated[FlagFilter | None, Query(description="Only claims with this flag")] = None,
    category: Annotated[
        str | None, Query(pattern=CATEGORY_KEY_PATTERN, description="Only this category, by key")
    ] = None,
    month: Annotated[
        MonthText | None, Query(description="The day of the spend's month", examples=["2026-12"])
    ] = None,
    paid_month: Annotated[
        MonthText | None, Query(description="The pay date's month", examples=["2026-12"])
    ] = None,
    paid_days: Annotated[
        int | None,
        Query(ge=1, le=366, description="The pay date is in the last N days, today included"),
    ] = None,
    age: Annotated[AgeFilter | None, Query(description="Melbourne days since it was sent")] = None,
    sort: Annotated[ListOrder, Query(description="oldest: the longest wait first")] = "oldest",
    limit: LimitQuery = PAGE_DEFAULT,
    offset: OffsetQuery = 0,
) -> ApproverClaimsOut:
    filters = Filters(
        statuses=tuple(dict.fromkeys(status or ())),
        person_id=person,
        flag=flag,
        category=category,
        month=month,
        paid_month=paid_month,
        paid_days=paid_days,
        age=age,
        newest_first=sort == "newest",
    )
    return await claims.approver_list(
        session, filters, asker=asker, settings=settings, now=now, limit=limit, offset=offset
    )


@router.post(
    "/approver/claims/approve",
    response_model=BatchOut,
    dependencies=DECIDE,
    summary="Approve claims",
    description="Approves the claims among these that are Sent. " + BATCH,
)
async def approve_claims(
    body: ClaimsSeenIn, session: SessionDep, settings: SettingsDep, asker: AskerDep, now: NowDep
) -> BatchOut:
    return await claims.approve(session, body.claims, asker=asker, settings=settings, now=now)


@router.post(
    "/approver/claims/undo-approve",
    response_model=BatchOut,
    dependencies=DECIDE,
    summary="Undo an approval",
    description=(
        "Takes the claims among these that are Approved back to Sent, only while they aren't "
        "paid. The time they were sent stays. " + BATCH
    ),
)
async def undo_approvals(
    body: ClaimsSeenIn, session: SessionDep, settings: SettingsDep, asker: AskerDep, now: NowDep
) -> BatchOut:
    return await claims.undo_approve(session, body.claims, asker=asker, settings=settings, now=now)


@router.post(
    "/approver/claims/pay",
    response_model=BatchOut,
    dependencies=DECIDE,
    summary="Mark claims paid",
    description=(
        "Marks the claims among these that are Approved as Paid, with the pay date: today in "
        "Melbourne unless `paid_on` is given. 422 for a pay date after today. A claim whose day "
        "of the spend is after the pay date is skipped (`pay_date_before_claim`), and so is one "
        "that was last sent after the pay date, by Melbourne's days (`pay_date_before_sent`). "
        + BATCH
    ),
)
async def pay_claims(
    body: PayIn, session: SessionDep, settings: SettingsDep, asker: AskerDep, now: NowDep
) -> BatchOut:
    return await claims.pay(
        session, body.claims, body.paid_on, asker=asker, settings=settings, now=now
    )


@router.post(
    "/approver/claims/{claim_id}/send-back",
    response_model=ClaimOut,
    dependencies=DECIDE,
    summary="Send a claim back",
    description=(
        "Sends a claim that is Sent back to its person with a note of what needs fixing; they "
        "fix it and it is sent again. It goes with the claim's `updated_at` as I last read it: "
        "409 `changed` when the claim changed since then, like a new amount or its receipt "
        "taken away, and nothing is sent back. 403 `own_claim` for my own claim. 404 "
        "`claim_not_found`. "
        "409 with why in plain words when it isn't Sent any more (`already_approved`, "
        "`already_paid`, `already_sent_back`, `withdrawn`): nothing changes on a second click. "
        "403 `viewer_read_only` for a Viewer, 403 `feature_not_allowed` without the Approve "
        "claims tick, 409 `no_account` while sign-in is off."
    ),
)
async def send_claim_back(
    claim_id: ClaimId,
    body: SendBackIn,
    session: SessionDep,
    settings: SettingsDep,
    asker: AskerDep,
    now: NowDep,
) -> ClaimOut:
    return await claims.send_back(
        session, claim_id, body.note, body.updated_at, asker=asker, settings=settings, now=now
    )


@router.get(
    "/approver/pay-run.csv",
    response_class=Response,
    dependencies=LOOK,
    summary="The pay run, as a CSV file",
    description=(
        "Every Approved claim that isn't paid yet, one line a claim (person, date, category, "
        "amount, GST, client job), by person and then by day; then a total for each person and "
        "one for everyone. Money is exact, like 84.50. A cell that a spreadsheet could read as "
        "a formula gets a ' in front. It downloads, and is never cached. My own approved claims "
        "are in it; another approver marks them paid. 403 `feature_not_allowed` without the "
        "Approve claims tick."
    ),
    responses={
        200: {
            "description": "The CSV file",
            "content": {"text/csv": {"schema": {"type": "string"}}},
        }
    },
)
async def read_pay_run(session: SessionDep, now: NowDep) -> Response:
    content = await pay_run.csv_file(session)
    return Response(
        content=content,
        media_type=pay_run.MEDIA_TYPE,
        headers=pay_run.headers(melbourne_day(now)),
    )


router.include_router(uploads)
