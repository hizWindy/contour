"""Status updates' routes (PLAN-V38 Part 3, lane U), under /api/v1/strategy-meeting/updates.

Reads, for either tick (the project's guard refuses anyone with neither):

- `GET /updates`: my cards for the next meeting, the tiles and where each field is saved.
  Another person's (`person_id`) for the Run tick only.
- `GET /updates/team`: a row for each person with a project on the list, and Remind.
- `GET /updates/count`: the side menu's count of my updates that wait for me.

Changes, for either tick and never a Viewer (403 `viewer_read_only`). A rep changes and saves
only their own projects; the Run tick anyone's (403 `update_not_yours`):

- `PATCH /updates/{project_id}`: a card's choices and Edit. Nothing goes to HubSpot.
- `POST /updates/preview`: what saving would change, and where. Nothing is saved.
- `POST /updates/save`: saves the previewed updates: HubSpot's fields through the replace
  writer, the rest in Contour HQ. A move from BD to CR starts the handover note, written after
  the response (Part 6, `handover.write_soon`).
- `POST /updates/remind`: today's one Remind email to a teammate.

A card on Key projects saves one field through the same preview and save (PLAN-V40 T6-7, with
`only` and the new `value`): the check writes nothing and seals what it saw (`card_check`), and
the save writes exactly that, once (`card_save.py`). The same people may, by the same checks.

A route checks the request and calls a service (`updates.py`, `saving.py`, `card_save.py`,
`remind.py`). The drafts are written ahead by the job (`jobs.py`), never when a page opens: no
route here asks AI.
"""

import uuid
from typing import Annotated, Final

from fastapi import APIRouter, Depends, Query, Request

from apps.strategy_meeting import card_save, handover, moves, remind, saving, updates
from apps.strategy_meeting.api import runs
from apps.strategy_meeting.now import JOIN, RUN
from apps.strategy_meeting.schemas import (
    StrategyRemindIn,
    StrategyRemindOut,
    StrategySaveIn,
    StrategySaveOut,
    StrategySavePreviewOut,
    StrategyTeamOut,
    StrategyUpdateCountOut,
    StrategyUpdateEditIn,
    StrategyUpdateOut,
    StrategyUpdatesOut,
    StrategyUpdatesPreviewIn,
)
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.signin import NowDep
from core.auth.features import is_viewer
from core.auth.sessions import AuthContext

router = APIRouter(prefix="/updates")

READ = Depends(need(JOIN, RUN))
WRITE = Depends(need(JOIN, RUN, write=True))

NO_TICK: Final = "403 `feature_not_allowed` without either Strategy meeting tick."
WRITES: Final = (
    "403 `viewer_read_only` for a Viewer. 403 `update_not_yours` for a project that isn't mine, "
    "without the Run tick. 404 `update_not_on_list` for a project that isn't on the list now. "
    + NO_TICK
)


def _user(auth: AuthContext | None) -> uuid.UUID | None:
    return auth.user.id if auth is not None else None


def _can_write(auth: AuthContext | None) -> bool:
    """Not a Viewer (the write routes' own guard says the same). Sign-in off: yes."""
    return auth is None or not is_viewer(auth.user.role)


@router.get(
    "",
    response_model=StrategyUpdatesOut,
    summary="My status updates for the next meeting",
    description=(
        "A card for each of my projects on the list: the draft (AI's, written ahead the day "
        "before, else code's own: the last update and what changed since), the status as it "
        "stands, AI's suggested fills, my changes, what a save keeps and whether it goes to "
        "HubSpot. Also the three tiles, where each field is saved, and whether AI's drafts are "
        "on. `person_id`: another person's cards, for the Run tick only (403 "
        "`updates_not_open`). With sign-in off, everyone's. From Contour HQ's own tables and its "
        "copy of HubSpot: no AI and no HubSpot request. " + NO_TICK
    ),
    dependencies=[READ],
)
async def strategy_updates(
    request: Request,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    person_id: Annotated[
        uuid.UUID | None, Query(description="Another person's cards (Run tick only)")
    ] = None,
) -> StrategyUpdatesOut:
    return await updates.page(
        db,
        settings,
        now,
        app=request.app,
        user_id=_user(auth),
        person_id=person_id,
        runs=runs(auth),
        can_write=_can_write(auth),
    )


@router.get(
    "/team",
    response_model=StrategyTeamOut,
    summary="The team's status updates",
    description=(
        "A row for each person who owns a project on the list: their role, how many are ready, "
        "a mark (ready, in progress or not started), when they last saved, whether they were "
        "reminded today, whether I may remind them, and their projects. My own row is marked. "
        "No AI and no HubSpot request. " + NO_TICK
    ),
    dependencies=[READ],
)
async def strategy_updates_team(
    db: SessionDep, settings: SettingsDep, auth: SignedInDep, now: NowDep
) -> StrategyTeamOut:
    return await updates.team(db, settings, now, user_id=_user(auth), can_write=_can_write(auth))


@router.get(
    "/count",
    response_model=StrategyUpdateCountOut,
    summary="How many of my updates wait for me",
    description=(
        "The side menu's count on Status updates: each of my projects that isn't ready, and each "
        "one HubSpot didn't take. The same count as the Now tile's `to_check`. " + NO_TICK
    ),
    dependencies=[READ],
)
async def strategy_updates_count(
    db: SessionDep, settings: SettingsDep, auth: SignedInDep, now: NowDep
) -> StrategyUpdateCountOut:
    return await updates.count_for(db, settings, now, user_id=_user(auth))


@router.patch(
    "/{project_id}",
    response_model=StrategyUpdateOut,
    summary="Change one status update",
    description=(
        'A card\'s choices and Edit: "Keep the old one" or "Use the draft", my own words, the '
        'next action (what, by when and who on the team), "Don\'t fill" or "Fill it" on AI\'s '
        "suggested values, the deal's own fields (its place on the list, take it off the list, "
        "strategy by, contract by, amount and rating) and taking a field change back. Send only "
        "what changed, with the card's `version`. Nothing goes to HubSpot: the changes wait for "
        "the save. Gives the card back. 409 `update_changed` when the card changed since; 409 "
        "`update_saving` while it is being saved; 422 `update_invalid` in plain words. " + WRITES
    ),
    dependencies=[WRITE],
)
async def change_strategy_update(
    project_id: uuid.UUID,
    body: StrategyUpdateEditIn,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyUpdateOut:
    return await saving.edit(
        db, settings, now, project_id, body, user_id=_user(auth), runs=runs(auth)
    )


@router.post(
    "/preview",
    response_model=StrategySavePreviewOut,
    summary="Check what saving these updates would change",
    description=(
        "For each update: every change, where it goes (HubSpot or Contour HQ), the value now and "
        "the new one, and whether it will be written. A field AI filled is written only into an "
        "empty field: one HubSpot filled since is kept, with the reason. The HubSpot part is a "
        "preview in HubSpot's write log (`write_id`): nothing is written. An update that can't "
        "be saved now says why, in plain words. Send each card's `version`. A card's change on "
        "Key projects (`only`, one project, no version): the new `value` of that one field, "
        "checked as a status update's save would and written nowhere, not even on the update. "
        "Its `card_check` seals what was checked, to send back with the save; null with a "
        "`problem` (nothing new, the update being saved, HubSpot off, down or refusing, or a "
        "value Key projects' rules refuse). 422 `update_invalid` for a next action with no "
        "words or an owner who isn't on the team. " + WRITES
    ),
    dependencies=[WRITE],
)
async def preview_strategy_updates(
    request: Request,
    body: StrategyUpdatesPreviewIn,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategySavePreviewOut:
    service = card_save.check if body.only is not None else saving.preview
    return await service(
        db, settings, now, body, app=request.app, user_id=_user(auth), runs=runs(auth)
    )


@router.post(
    "/save",
    response_model=StrategySaveOut,
    summary="Save these status updates",
    description=(
        "Saves each previewed update, one after the other, with the `version` and `write_id` "
        "the preview gave: HubSpot's fields through the replace writer (HubSpot is read again "
        "first, and its old value kept in the write log), then the fields kept in Contour HQ. "
        'One that can\'t be saved never stops the next: it is left "not saved", with the '
        "reason, and Try again previews and saves it again without writing anything twice. "
        "Gives each card back. A card's change on Key projects (`only` as the check had it, one "
        "project, its `card_check` and nothing else): writes exactly what was checked, once, "
        "and only for the person who checked it, with a line in the project's history saying "
        "who and when; `where` says where it went: hubspot or contour. The rep's own unsaved "
        "value for that field on the draft is replaced; every other unsaved edit, and the "
        "update's state, stay as they were. If it can't be written (a second save, the update "
        "or the value changed since, a check over 10 minutes old, HubSpot off, down, refusing "
        "or changed since), nothing changes and `problem` says why, in plain words. " + WRITES
    ),
    dependencies=[WRITE],
)
async def save_strategy_updates(
    request: Request,
    body: StrategySaveIn,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategySaveOut:
    service = card_save.save if body.only is not None else saving.save
    saved = await service(
        db, settings, now, body, app=request.app, user_id=_user(auth), runs=runs(auth)
    )
    if moves.waiting(db):  # a project moved from BD to CR: its handover note is written next
        handover.write_soon(request.app)
    return saved


@router.post(
    "/remind",
    response_model=StrategyRemindOut,
    summary="Remind a teammate to update their projects",
    description=(
        "Sends one email to a teammate with a project on the list that isn't ready: who asked, "
        "how many aren't ready, when the meeting is, and a link to their drafts. No client or "
        "project name is in it. At most once a day for each person, whoever presses it (409 "
        "`already_reminded`), and only to a Contour address (409 `remind_not_internal`). 409 "
        "`remind_yourself` for my own row, 409 `nothing_to_remind` when all of theirs are "
        "ready, 404 `remind_not_on_team`, 409 `email_not_set_up` and 502 `email_failed`, in "
        "plain words. 403 `viewer_read_only` for a Viewer. " + NO_TICK
    ),
    dependencies=[WRITE],
)
async def remind_strategy_teammate(
    request: Request,
    body: StrategyRemindIn,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyRemindOut:
    return await remind.remind(
        db, settings, now, body.person_id, app=request.app, user_id=_user(auth)
    )
