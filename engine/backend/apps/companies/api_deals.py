"""The Deals tab's routes (PLAN-V29 T5-4 and T5-5), under /api/v1/companies/deals.

Behind the Deals tick (`companies.deals`): a Viewer may read, but never starts a review or
updates HubSpot. Whose deals a person may see is one check, `deals/visibility.may_see_deal`
(everyone's for now, TBC with Levi, L10).

- T5-5, the tab (deals/service.py): the owner picker, the list (newest first, or by rating:
  PLAN-V31 T5-1), one deal's page (free, so the website may fetch it ahead), and its review:
  started once the page is open (POST), then read every 2 seconds until it is ready (GET).
- PLAN-V41 T2-10, "Deals with no next meeting" on Calendar (deals_no_meeting.py): my own open
  deals that nothing is coming up for, each with a free time from my Outlook calendar.
- T5-4, "Update HubSpot" for a review's fills (deals/update.py): the preview, the send after the
  website's 5-second hold with Undo, and the review's write as our log has it. "Make it a task" is
  Today's task route (`POST /companies/assistant/tasks`, with the deal's `deal_id`).

The deal review's runner is made here on first use (`deal_review_runner`); the backend stops it
when it stops (`stop_deal_reviews`).
"""

import uuid
from typing import Annotated, cast

from fastapi import APIRouter, Depends, FastAPI, Path, Query, Request, Response

from apps.companies.api_assistant import CardKey, TaskCopyDep, TaskLimitDep, TasksCopyDep
from apps.companies.api_meetings import SourceDep, WriterDep
from apps.companies.deals import send as gap_send
from apps.companies.deals import service
from apps.companies.deals.checks import Rating
from apps.companies.deals.review import DealReviewOut, ReviewRunner
from apps.companies.deals.schemas import (
    PAGE_MAX,
    PAGE_SIZE,
    DealOut,
    DealOwners,
    DealPage,
    DealReviewIn,
    DealSort,
    FlagKey,
    GapsSendOut,
    OwnerKey,
    Search,
)
from apps.companies.deals.update import (
    DealFillIn,
    DealFillOut,
    DealFillSend,
    fills_of,
    preview_fills,
    send_fills,
)
from apps.companies.deals.visibility import DealAccess
from apps.companies.deals_no_meeting import NoNextMeeting, no_next_meeting
from core import demo
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.models import OFFSET_MAX
from core.api.signin import NowDep
from core.claude.client import Claude, get_claude
from core.db.engine import get_sessionmaker
from core.hubspot.writer import WriteOut

router = APIRouter(prefix="/deals")

DealId = Annotated[
    str, Path(min_length=1, max_length=32, pattern=r"^[0-9]+$", description="HubSpot's deal id")
]
ReviewId = Annotated[uuid.UUID, Path(description="The review's id, from its start")]
Owner = Annotated[
    OwnerKey,
    Query(description="me (the default), everyone, or one owner's HubSpot id from /deals/owners"),
]
RatingFilter = Annotated[Rating | None, Query(description="Only red, amber or green deals")]
Words = Annotated[Search | None, Query(description="Words in the deal's or company's name")]
Sort = Annotated[
    DealSort,
    Query(
        description=(
            "newest (the default, left out of the address): HubSpot's created date, newest "
            "first, deals with none last. rating: red, then amber, then green. admin: the "
            "lowest Admin score first. engagement: the lowest Engagement score first, a deal "
            "whose engagement isn't known yet last. Newest first inside each. Then the name and "
            "the id"
        )
    ),
]
Flag = Annotated[
    FlagKey | None,
    Query(
        description=(
            "Only deals with this flag among their flags, like close_date_passed (Reporting's "
            "Fix close dates). One of the deal checks' ids: close_date_passed, no_next_step, "
            "no_contact, stuck_in_stage, senior_not_contacted, no_decision_maker, "
            "incumbent_or_competitor, few_contacts, no_meeting, one_person, close_after_lease. "
            "Any other is a 422 `unknown_flag`"
        )
    ),
]
READS = need("companies.deals")
CHANGES = need("companies.deals", write=True)


def deal_access(auth: SignedInDep) -> DealAccess:
    """Who is looking: their HubSpot owner, the Research tick, and whether they only read."""
    return DealAccess.of(auth)


AccessDep = Annotated[DealAccess, Depends(deal_access)]


def _claude_of(app: FastAPI) -> Claude:
    """The app's own Claude when it has one (the fake backend's), else the shared one, looked up
    each time, as the run engine does."""
    own = getattr(app.state, "claude_provider", None)
    return cast(Claude, own()) if own is not None else get_claude()


def deal_review_runner(request: Request) -> ReviewRunner:
    """The app's deal review runner, made on first use. The backend stops it when it stops
    (`stop_deal_reviews`). A test puts its own in app.state."""
    runner: ReviewRunner | None = getattr(request.app.state, "deal_review_runner", None)
    if runner is None:
        app = request.app
        sessions = getattr(app.state, "session_factory", None) or get_sessionmaker()
        runner = ReviewRunner(sessions=sessions, claude=lambda: _claude_of(app))
        app.state.deal_review_runner = runner
    return runner


RunnerDep = Annotated[ReviewRunner, Depends(deal_review_runner)]


# --- The tab (T5-5) ------------------------------------------------------------------------------


@router.get(
    "",
    response_model=DealPage,
    dependencies=[Depends(READS)],
    summary="The active deals, newest first",
    description=(
        "The active deals (HubSpot doesn't mark their stage closed) of one owner: `me` (the "
        "default), `everyone`, or an owner id from /deals/owners. Each row has the deal, its "
        "company, stage, days in stage and the day it entered it, amount, close date, last "
        "contact, HubSpot's created date, its rating from the free checks, its flags, its top "
        "flag, its next-step button (`next_step`) and its two scores (`scores`: Admin and "
        "Engagement, each a number from 0 to 100 and a word, PLAN-V40). `sort`: `newest` (the "
        "default) is HubSpot's created date, newest first, deals with none last; `rating` is "
        "red, then amber, then green; `admin` is the lowest Admin score first; `engagement` is "
        "the lowest Engagement score first, a deal whose engagement isn't known yet last; "
        "newest first inside each; then the name and the id: the order Next "
        "deal (J and K) follows. `q` (words in the deal's or company's name), `flag` (one of the "
        "checks' ids, like close_date_passed) and `rating` narrow it. `groups` are each rating "
        "group's count and open value for the whole list after `q` and `flag`, before `rating`; "
        "`counts` are this owner's before all three. Paged with `limit` (1 to 200) and `offset`. "
        "With `me` and an account not linked to a HubSpot owner, the list is empty and "
        "`sentence` says why. With sign-in off, `me` is everyone. It reads our HubSpot copy "
        "only, so it is free. 422 `unknown_flag` for a flag the checks don't have. Behind the "
        "Deals tick (403 `feature_not_allowed`); a Viewer may read it."
    ),
)
async def list_deals(
    session: SessionDep,
    settings: SettingsDep,
    access: AccessDep,
    now: NowDep,
    owner: Owner = "me",
    rating: RatingFilter = None,
    q: Words = None,
    sort: Sort = "newest",
    flag: Flag = None,
    limit: Annotated[int, Query(ge=1, le=PAGE_MAX)] = PAGE_SIZE,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
) -> DealPage:
    return await service.deal_list(
        session,
        access,
        owner=owner,
        rating=rating,
        q=q,
        limit=limit,
        offset=offset,
        settings=settings,
        now=now,
        sort=sort,
        flag=service.known_flag(flag),
    )


@router.get(
    "/owners",
    response_model=DealOwners,
    dependencies=[Depends(READS)],
    summary="Whose deals: Me, a teammate or everyone",
    description=(
        "The Deals tab's owner picker: `me` (my HubSpot owner, when my account is linked) first, "
        "then every other owner with active deals by name, each with how many active deals they "
        "have, and `everyone` (all the active deals this person may see). Names only, never an "
        "email. Not linked yet, or no HubSpot user: `me` is null and `me_sentence` says why. It "
        "reads our copy only, so it is free. Behind the Deals tick; a Viewer may read it."
    ),
)
async def list_deal_owners(session: SessionDep, access: AccessDep) -> DealOwners:
    return await service.deal_owners(session, access)


@router.get(
    "/no-next-meeting",
    response_model=NoNextMeeting,
    dependencies=[Depends(READS)],
    summary="My deals with no next meeting",
    description=(
        "My own open deals whose company has no meeting ahead, and that have no booking and no "
        "next activity in HubSpot: how many (`total`), and the first 5, the soonest close date "
        "first (a date that has passed comes after the ones to come, and no date comes last). A "
        "meeting counts when it hasn't started and isn't cancelled, whoever at Contour it is "
        "with, from our copy of HubSpot (`days_ahead` days) or booked in Contour HQ. So a deal "
        "leaves the list as soon as its meeting is booked. Each deal has one free time from my own "
        "Outlook calendar (`time`), none at a time that another one has. Outlook is read once at "
        "most, and not at all for an empty list. Without it the deals still come, and `times` says "
        "why there are no times: not_connected, reconnect, off, no_access or failed (it gets 10 "
        "seconds). With no deals that can be mine the list is empty, and `state` and `sentence` "
        "say why. No AI, and HubSpot is never asked. Behind the Deals tick (403 "
        "`feature_not_allowed`); a Viewer may read it, and gets no times."
    ),
)
async def deals_with_no_next_meeting(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    access: AccessDep,
    source: SourceDep,
    now: NowDep,
) -> NoNextMeeting:
    return await no_next_meeting(
        session,
        demo.shown_apps(request.app),  # no bookings and no times while the demo hides Calendar
        request.app,
        access,
        source=source,
        settings=settings,
        now=now,
    )


@router.get(
    "/{deal_id}",
    response_model=DealOut,
    dependencies=[Depends(READS)],
    summary="One deal",
    description=(
        "One active deal's page: its row as the list has it, its next step and dates, Contour's "
        "own fields with a value, the contacts on it with each one's last call and its outcome "
        "(null while our copy has no HubSpot contacts), every check (most important first), the "
        "stage's missing fields and good next steps (from the playbook), its review and the "
        "review's fills. `scores` (PLAN-V40): the Admin and the Engagement score, each with its "
        "number, its word and the points it lost in words. `stale`: when the next step, the "
        "overview, the amount and the close date last changed in HubSpot, each with its limit. "
        "Both are free, made by code, and the same for a Viewer. "
        "`since_last_contact` (PLAN-V32): the company's news since the deal's "
        "last contact, from its fresh research report, only with the Research tick, else null. "
        "Free: it never starts a review and never asks Claude, so the website may fetch it "
        "ahead. `review` is the one a person started while it runs, else a "
        "ready one from the last 7 days, else one made in the background (made ahead, or made "
        "again after a change, PLAN-V40) while it runs, else one that failed then, else null: "
        "a review made in the background leaves the last ready one on the page until it is "
        "ready. "
        "`review_can_start` says whether POST /deals/{deal_id}/review may start one now, and "
        "`review_note` why not. `owner`, `rating`, `q`, `sort` and `flag` are the list's: "
        "`position`, `total`, `previous` (K) and `next` (J, Next deal) say where the deal sits "
        "in it. A deal not in that list still opens, with `position` null. 404 `deal_not_found` "
        "(not in our HubSpot copy) or `deal_not_active` (HubSpot marks its stage closed now). "
        "422 `unknown_flag` for a flag the checks don't have. Behind the Deals tick; a Viewer "
        "may read it."
    ),
)
async def read_deal(
    deal_id: DealId,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    access: AccessDep,
    runner: RunnerDep,
    now: NowDep,
    owner: Owner = "me",
    rating: RatingFilter = None,
    q: Words = None,
    sort: Sort = "newest",
    flag: Flag = None,
) -> DealOut:
    return await service.deal_page(
        session,
        access,
        deal_id,
        owner=owner,
        rating=rating,
        q=q,
        app=request.app,
        settings=settings,
        runner=runner,
        now=now,
        sort=sort,
        flag=service.known_flag(flag),
    )


@router.post(
    "/{deal_id}/review",
    response_model=DealReviewOut,
    status_code=202,
    dependencies=[Depends(CHANGES)],
    summary="Review a deal",
    description=(
        "The deal's review, once its page is open (PLAN-V29 choice 33): a ready one from the "
        "last `deal_review_reuse_days` (7) comes back free, with 200. Otherwise the one running "
        "comes back, or a new one starts in the background: 202, `status` `reviewing`, with "
        "`waiting_ahead` (requests ahead of it at Claude) while it waits. Read it every 2 "
        "seconds with GET /deals/{deal_id}/reviews/{review_id} until `status` is `ready` (with "
        "`review` and `sources`) or `failed` (with `error` in plain words). `again` (Review "
        "again) starts a new one even when one is ready, unless nothing the review reads has "
        "changed since it (PLAN-V40 choice 29): then the ready one comes back at once with 200 "
        "and `unchanged` true, free. `anyway` (Review anyway) starts a new one even then. One "
        "small Claude request, about "
        "US$0.02 (TBC), within the day cap, the daily limit and the lanes. 409 `deal_review_off` "
        "while deal reviews are off, `deal_review_day_cap` once today's reviews reach the day "
        "cap, `deal_review_running` when someone else's review (made with a research report) is "
        "running. 404 `deal_not_found` or `deal_not_active`. Behind the Deals tick; a Viewer gets "
        "403 `viewer_read_only`: a Viewer's open never starts a paid review."
    ),
    responses={200: {"model": DealReviewOut, "description": "A ready review, shown again free"}},
)
async def start_deal_review(
    deal_id: DealId,
    body: DealReviewIn,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    access: AccessDep,
    runner: RunnerDep,
    now: NowDep,
) -> DealReviewOut:
    review, ready = await service.open_review(
        session,
        access,
        deal_id,
        again=body.again,
        anyway=body.anyway,
        settings=settings,
        runner=runner,
        now=now,
    )
    if ready:
        response.status_code = 200
    return review


@router.get(
    "/{deal_id}/reviews/{review_id}",
    response_model=DealReviewOut,
    dependencies=[Depends(READS)],
    summary="One review of a deal, as it is now",
    description=(
        "The review a start answered, read again: the page asks every 2 seconds while `status` "
        "is `reviewing`, until it is `ready` or `failed`. A review a restart left running fails "
        "here, in plain words. 404 `deal_not_found` or `review_not_found` (not this deal's, or "
        "made with a research report and this person has no Research tick). Behind the Deals "
        "tick; a Viewer may read it."
    ),
)
async def read_deal_review(
    deal_id: DealId,
    review_id: ReviewId,
    session: SessionDep,
    access: AccessDep,
    runner: RunnerDep,
    now: NowDep,
) -> DealReviewOut:
    return await service.read_review(session, access, deal_id, review_id, runner=runner, now=now)


# --- Update HubSpot (T5-4) -----------------------------------------------------------------------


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
    access: AccessDep,
    review_id: Annotated[uuid.UUID, Query(description="The deal's review")],
) -> DealFillOut | None:
    return await fills_of(
        session,
        deal_id,
        review_id,
        app=request.app,
        settings=settings,
        access=access,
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
    access: AccessDep,
) -> DealFillOut:
    return await preview_fills(
        session,
        deal_id,
        body,
        app=request.app,
        settings=settings,
        access=access,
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
    access: AccessDep,
) -> DealFillOut:
    return await send_fills(
        session,
        deal_id,
        body,
        app=request.app,
        settings=settings,
        access=access,
    )


# --- Send to {owner} (PLAN-V40 T2-3) -------------------------------------------------------------


@router.post(
    "/{deal_id}/gaps/preview",
    response_model=GapsSendOut,
    dependencies=[Depends(CHANGES)],
    summary="Check Send to {owner} before it is sent",
    description=(
        "Send to {owner}'s first step (PLAN-V40 choice 18): every gap on the deal as it is now "
        "(`gaps`), the task in words made by code (`task`: 'Fix 4 things on {deal} in HubSpot', "
        "one line a gap, for the deal's owner, due in 2 working days, TBC), and the task's "
        "write saved as previewed (`write`, one free read of the company in HubSpot). Nothing "
        "is sent. The request has no body: the words are never the website's. Send a new "
        "`Idempotency-Key` for each check; then the website holds for 5 seconds with Undo, then "
        "sends with the same key (POST /deals/{deal_id}/gaps), which sends exactly what this "
        "check showed, or nothing. While HubSpot can't be written, or the owner "
        "isn't an active HubSpot user, `task.can_write` is false, `task.waiting_for` says why, "
        "`write` is null and HubSpot isn't asked: the card offers Copy. 404 `deal_not_found`, "
        "`deal_not_active` or `company_not_found`. 409 `nothing_to_fix` (HubSpot is up to "
        "date), `deal_has_no_owner` or `no_hubspot_user` (an account marked No HubSpot user). "
        "503 `hubspot_not_connected` or `hubspot_unavailable`. Behind the Deals tick; a Viewer "
        "gets 403 `viewer_read_only`."
    ),
)
async def preview_deal_gaps(
    deal_id: DealId,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    access: AccessDep,
    runner: RunnerDep,
    writer: WriterDep,
    now: NowDep,
    idempotency_key: CardKey,
) -> GapsSendOut:
    return await gap_send.preview_send(
        session,
        access,
        deal_id,
        app=request.app,
        settings=settings,
        runner=runner,
        writer=writer,
        key=idempotency_key,
        now=now,
    )


@router.post(
    "/{deal_id}/gaps",
    response_model=WriteOut,
    status_code=201,
    dependencies=[Depends(CHANGES)],
    summary="Send to {owner}: one task with the deal's gaps",
    description=(
        "Adds one HubSpot task for the deal's owner, linked to the deal and its company, "
        "listing every gap on the deal as it is now, in words made by code. It goes through "
        "the same code as POST /assistant/tasks, and answers the same way: the write, `status` "
        "`done` once it is in HubSpot (`failed` or `uncertain` otherwise), and its step "
        "`task:1`. The request has no body. Send the same `Idempotency-Key` as the check: the "
        "same key from the same person gives back the first write (200), so a double press "
        "adds one task, and a key whose task is in HubSpot is answered without asking HubSpot "
        "again. A send that timed out is never sent again blind. It sends exactly what the "
        "check under this key showed (the deal and its company, who it is for, the subject, "
        "the words and the day), or nothing: 409 `gaps_changed` ('The list changed since you "
        "checked it. Check it again, then send.') when any of them changed since the check "
        "(a review landed, or the owner changed), when there is no check under this key, or "
        "when the key's write is for another deal. Then check again with a new key. A send "
        "that is on its way, part written or uncertain isn't checked again: it carries on. 409 "
        "`hubspot_writing_off` while HubSpot can't be written (nothing is sent: the card offers "
        "Copy), `owner_not_active`, `nothing_to_fix`, `deal_has_no_owner`, `no_hubspot_user`, "
        "or `task_sending` while the same task is being sent. 429 `too_many_tasks` over 20 new "
        "tasks in a minute for one person, with `Retry-After`. 404 `deal_not_found`, "
        "`deal_not_active` or `company_not_found`. 503 `hubspot_unavailable`. Behind the Deals "
        "tick; a Viewer gets 403 `viewer_read_only`."
    ),
    responses={200: {"model": WriteOut, "description": "The first task added with this key"}},
)
async def send_deal_gaps(
    deal_id: DealId,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    access: AccessDep,
    runner: RunnerDep,
    writer: WriterDep,
    copy: TaskCopyDep,
    tasks: TasksCopyDep,
    limit: TaskLimitDep,
    now: NowDep,
    idempotency_key: CardKey,
) -> WriteOut:
    written, new = await gap_send.send(
        session,
        access,
        deal_id,
        app=request.app,
        settings=settings,
        runner=runner,
        writer=writer,
        copy=copy,
        limit=limit,
        key=idempotency_key,
        now=now,
        tasks=tasks,
    )
    if not new:
        response.status_code = 200
    return written
