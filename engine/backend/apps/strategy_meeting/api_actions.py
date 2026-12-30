"""Actions' routes (PLAN-V38 Part 5, T5-1 and T5-2), under /api/v1/strategy-meeting/actions: the
page, the tick and its Undo, Close this one, Not yet, several at once, and the task check. Part 6
(T6-5) adds each action's head start to its row, and Send the invite (`invite.py`). PLAN-V40
T6-4 adds the page's search (`q`).

Actions come only from meetings (Part 4 makes them), so there is no route that adds one. Each
route names its ticks: either Strategy meeting tick reads, and a change needs one of them and
never a Viewer (403 `viewer_read_only`). A person changes their own actions; the Run tick
changes anyone's (403 `not_your_action`).

A route checks the request and calls a service (`actions.py`, `action_changes.py`).
"""

import uuid
from typing import Annotated, Final

from fastapi import APIRouter, Depends, Path, Query, Request

from apps.strategy_meeting import action_changes, actions, invite
from apps.strategy_meeting.action_changes import Refused
from apps.strategy_meeting.actions import Viewer
from apps.strategy_meeting.api import NO_TICK, READ, runs
from apps.strategy_meeting.deal_store import SEARCH_MAX
from apps.strategy_meeting.head_start_view import BOOK_TICK, PREP_TICKS, HeadStartLook
from apps.strategy_meeting.now import JOIN, RUN
from apps.strategy_meeting.schemas import (
    ACTIONS_PAGE_MAX,
    StrategyActionChangeOut,
    StrategyActionsChangeIn,
    StrategyActionsChangeOut,
    StrategyActionsCheckOut,
    StrategyActionsOut,
    StrategyActionTab,
    StrategyActionView,
    StrategyInviteIn,
    StrategyInviteOut,
)
from core import demo
from core.api.access import SignedInDep, can_feature, need
from core.api.deps import SessionDep, SettingsDep
from core.api.models import NO_NUL_PATTERN
from core.api.signin import NowDep
from core.auth.features import is_viewer
from core.auth.sessions import AuthContext
from core.config import Settings

router = APIRouter(prefix="/actions")

CHANGE = Depends(need(JOIN, RUN, write=True))
ActionId = Annotated[uuid.UUID, Path(description="The action's id")]

WHO: Final = (
    "My own action, or anyone's with the Run tick (403 `not_your_action`), checked before "
    "HubSpot is asked anything. A Viewer gets 403 `viewer_read_only`. 404 `action_not_found`."
)
HUBSPOT: Final = (
    "With a HubSpot task, the task changes first, through HubSpot's write log: 409 "
    "`hubspot_writing_off` while sending to HubSpot is off, 503 `hubspot_unavailable` (with "
    "Retry-After), 502 `task_not_changed` when HubSpot didn't take it (trying again is safe), 409 "
    "`task_changed` when the task changed in HubSpot at the same time. With no task yet (the "
    "minutes aren't sent), or a task deleted in HubSpot, it changes in Contour HQ only, and "
    "`where` and `words` say so. 409 `action_changed` when someone changed it at the same time. "
    "Safe to repeat: each route names the status it wants, never a toggle, so one sent again "
    "changes nothing (`where` nothing), and two at once take turns."
)


def look_of(auth: AuthContext | None, settings: Settings, request: Request) -> HeadStartLook:
    """What the rows need to show their head starts (Part 6): AI task 9's switch, the call prep
    link's ticks, and whether I may send an invite from my own Outlook."""
    return HeadStartLook(
        on=settings.ai_strategy_head_start_enabled,
        settings=settings,
        specs=demo.shown_apps(request.app),  # less one the demo site hides now
        prep=all(can_feature(auth, tick) for tick in PREP_TICKS),
        books=auth is not None and can_feature(auth, BOOK_TICK) and not is_viewer(auth.user.role),
    )


def viewer_of(auth: AuthContext | None, look: HeadStartLook | None = None) -> Viewer:
    """Who is asking, and what they may change. Sign-in off: anything."""
    if auth is None:
        return Viewer(user_id=None, runs=True, may_own=True, head_starts=look)
    ticked = can_feature(auth, JOIN) or can_feature(auth, RUN)
    return Viewer(
        user_id=auth.user.id,
        runs=runs(auth),
        may_own=ticked and not is_viewer(auth.user.role),
        head_starts=look,
    )


@router.get(
    "",
    response_model=StrategyActionsOut,
    summary="The Actions page",
    description=(
        "Mine or Everyone (with each one's open count), the four tiles for that view (Late, Due "
        "this week, Looks done and Done on time), the three tabs' counts, and one tab's rows, a "
        "page at a time. To do now: the late ones first, then the ones due by Sunday. Later: "
        "after this week. Done: done or closed since the older of the last two meetings, the "
        "newest first. From Contour HQ's own tables and its copy of HubSpot: no AI and no "
        "HubSpot request. With sign-in off nothing is mine. While AI task 9 is on, an open "
        "action's row has its head start (`head_start`), written ahead when the minutes were "
        "sent, and the Due this week tile counts them. With a search (`q`), the rows are the "
        "ones where each word is in the action's words, its project's name, its company's name "
        "or its owner's name, on every page of the tab: `total` is how many it finds in this "
        "tab, `tab_total` how many the tab has, and each tab's `found` how many it finds there. "
        "The tiles and the tabs' counts keep counting every action. " + NO_TICK
    ),
    dependencies=[READ],
)
async def strategy_actions(
    request: Request,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    view: Annotated[StrategyActionView, Query(description="mine or everyone")] = "mine",
    tab: Annotated[StrategyActionTab, Query(description="now, later or done")] = "now",
    limit: Annotated[int, Query(ge=1, le=ACTIONS_PAGE_MAX)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
    q: Annotated[
        str | None,
        Query(
            max_length=SEARCH_MAX,
            pattern=NO_NUL_PATTERN,
            description="Words to look for in an action's words, project, company and owner",
        ),
    ] = None,
) -> StrategyActionsOut:
    return await actions.page(
        db,
        now,
        viewer=viewer_of(auth, look_of(auth, settings, request)),
        view=view,
        tab=tab,
        limit=limit,
        offset=offset,
        ai_on=settings.ai_strategy_honest_enabled,
        q=q,
    )


@router.post(
    "/check",
    response_model=StrategyActionsCheckOut,
    summary="Check the actions' tasks in HubSpot",
    description=(
        "Reads each open action's HubSpot task, read only: a task done in HubSpot makes its "
        "action done here, as of when HubSpot says, and a task deleted there is marked so. The "
        "page asks when it opens; HubSpot is read at most once a minute (`checked` false: read "
        "a moment ago). When HubSpot isn't connected or doesn't answer, `words` says so, in "
        "plain words, and nothing changes. Never opens an action again. It changes Contour "
        "HQ's actions, so a Viewer gets 403 `viewer_read_only` (their page shows the last "
        "check, and the morning job's). " + NO_TICK
    ),
    dependencies=[CHANGE],
)
async def check_strategy_action_tasks(
    request: Request, db: SessionDep, now: NowDep
) -> StrategyActionsCheckOut:
    return await action_changes.check_from_page(db, request.app, now)


@router.post(
    "/bulk",
    response_model=StrategyActionsChangeOut,
    summary="Change several actions at once",
    description=(
        "Mark 2 done (`done`), Close both (`close`), or their Undo (`reopen`), up to 25 at once, "
        "one after the other. Each item says whether it changed, where, and why not in plain "
        "words; the answer is 200 either way. When HubSpot doesn't answer or sending to it is "
        "off, the rest aren't tried. Close needs a newer action that replaces each one. Each "
        "item follows the single change's rules. A Viewer gets 403 `viewer_read_only`."
    ),
    dependencies=[CHANGE],
)
async def change_strategy_actions(
    body: StrategyActionsChangeIn,
    request: Request,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyActionsChangeOut:
    return await action_changes.change_many(
        db,
        request.app,
        settings,
        ids=body.ids,
        change=body.change,
        viewer=viewer_of(auth, look_of(auth, settings, request)),
        now=now,
    )


async def _one(
    db: SessionDep,
    request: Request,
    settings: SettingsDep,
    auth: AuthContext | None,
    now: NowDep,
    *,
    action_id: uuid.UUID,
    change: action_changes.Change,
) -> StrategyActionChangeOut:
    viewer = viewer_of(auth, look_of(auth, settings, request))
    try:
        if change == "not_yet":
            made = await action_changes.not_yet(db, action_id=action_id, viewer=viewer, now=now)
        else:
            made = await action_changes.change_one(
                db,
                request.app,
                settings,
                action_id=action_id,
                change=change,
                viewer=viewer,
                now=now,
            )
    except Refused as refused:
        raise refused.problem from None
    return await action_changes.one_out(db, made, viewer=viewer, now=now)


@router.post(
    "/{action_id}/done",
    response_model=StrategyActionChangeOut,
    summary="Tick an action done",
    description=(
        "Ticks the action done, and its HubSpot task too. Done already: nothing is sent "
        "(`where` nothing). 409 `action_closed` for a closed one (Undo the close first). "
        + HUBSPOT
        + " "
        + WHO
    ),
    dependencies=[CHANGE],
)
async def tick_strategy_action(
    action_id: ActionId,
    request: Request,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyActionChangeOut:
    return await _one(db, request, settings, auth, now, action_id=action_id, change="done")


@router.post(
    "/{action_id}/reopen",
    response_model=StrategyActionChangeOut,
    summary="Undo: open an action again",
    description=(
        "Undo for a tick or a close: the action is open again, and its HubSpot task too, with "
        "the status it had before its tick (like In progress). Open already: nothing is sent. "
        + HUBSPOT
        + " "
        + WHO
    ),
    dependencies=[CHANGE],
)
async def reopen_strategy_action(
    action_id: ActionId,
    request: Request,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyActionChangeOut:
    return await _one(db, request, settings, auth, now, action_id=action_id, change="reopen")


@router.post(
    "/{action_id}/close",
    response_model=StrategyActionChangeOut,
    summary="Close this one: a newer action replaces it",
    description=(
        "Closes an open action that a newer one replaces, and marks its HubSpot task done. The "
        "newer action is the one its row names (`replaced_by`). 409 `nothing_replaces_it` when "
        "none does, 409 `action_done` for a done one. Undo is reopen. " + HUBSPOT + " " + WHO
    ),
    dependencies=[CHANGE],
)
async def close_strategy_action(
    action_id: ActionId,
    request: Request,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyActionChangeOut:
    return await _one(db, request, settings, auth, now, action_id=action_id, change="close")


@router.post(
    "/{action_id}/not-yet",
    response_model=StrategyActionChangeOut,
    summary="Not yet: it isn't done",
    description=(
        "Hides the action's Looks done: it stays open, and Looks done comes back only when the "
        "morning job finds newer proof. Nothing is sent to HubSpot. No Looks done showing: "
        "nothing changes (`where` nothing). " + WHO
    ),
    dependencies=[CHANGE],
)
async def not_yet_strategy_action(
    action_id: ActionId,
    request: Request,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyActionChangeOut:
    return await _one(db, request, settings, auth, now, action_id=action_id, change="not_yet")


@router.post(
    "/{action_id}/invite",
    response_model=StrategyInviteOut,
    summary="Send the invite: book one of the head start's free times",
    description=(
        "Books one of the free times an action's head start offers (AI task 9, Part 6) in my own "
        "Outlook calendar, through Calendar's one booking path (Outlook sends the invite to the "
        "person at the company, then HubSpot gets the meeting), and then ticks the action done, "
        "with its HubSpot task, as the tick does. The website asks me to confirm first. Only "
        "the action's owner sends it (403 `not_your_invite`), with the Book meetings in Outlook "
        "tick (403 `booking_not_allowed`); a Viewer gets 403 `viewer_read_only`. One meeting an "
        "action: sending again books nothing new, and finishes the tick (safe to repeat). 409 "
        "`no_free_times` when the action has no free times to book (AI task 9 is off, or none "
        "is left), 422 `time_not_offered` for a time it didn't offer, 409 `time_passed` for one "
        "that has passed or starts within the hour, 409 `time_taken` for one I booked another "
        "meeting at since, 409 `action_not_open` when it is done or closed. Calendar's own "
        "answers come back as they are, in plain words: like 409 `outlook_not_connected`, 409 "
        "`calendar_off`, or 503 `outlook_unsure` (with Retry-After: nothing is ticked, and "
        "sending again looks in the calendar first). Booked but not ticked (HubSpot didn't "
        "answer, or sending to it is off): 200 with `where` null, and `words` says so. 404 "
        "`action_not_found`."
    ),
    dependencies=[CHANGE],
)
async def invite_strategy_action(
    action_id: ActionId,
    body: StrategyInviteIn,
    request: Request,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyInviteOut:
    viewer = viewer_of(auth, look_of(auth, settings, request))
    sent = await invite.send_invite(
        db,
        request.app,
        settings,
        action_id=action_id,
        starts_at=body.starts_at,
        viewer=viewer,
        now=now,
    )
    found = await actions.outs(db, [action_id], now=now, viewer=viewer)
    if action_id not in found:  # pragma: no cover - it was there a moment ago
        raise action_changes.not_found().problem
    return StrategyInviteOut(
        action=found[action_id], booked=sent.booked, where=sent.where, words=sent.words
    )
