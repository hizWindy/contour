"""Key projects' routes (PLAN-V38 Part 2, lane K), under /api/v1/strategy-meeting:

- `GET /projects`: the page, for either tick: the tiles' numbers, "Talk about these first", the
  two tabs and their sections, what changed, how fresh the copy is, and the deals not shown.
- `GET /projects/export`: the list as an Excel file, for either tick (PLAN-V40 T6-6).
- `GET /projects/suggested`: the suggested first list, for the Run tick (choice 9).
- `GET /projects/deals`: open deals to add, by name, for the Run tick.
- `POST /projects/set-up`: puts the picked deals on the list, for the Run tick.
- `POST /projects`: adds one deal, for the Run tick ("Add to Key projects").
- `GET /projects/{project_id}`: a project's panel, for either tick, with Part 6's win plan,
  handover note and news, as they were written ahead (`project_texts.py`), and how many actions
  and meetings it has.
- `GET /projects/{project_id}/actions` and `GET /projects/{project_id}/meetings`: the panel's
  Actions and Meetings tabs, for either tick (PLAN-V40 T6-2, `project_past.py`). A project that
  was taken off the list still reads its past here.
- `PATCH /projects/{project_id}`: moves a project, and `DELETE /projects/{project_id}` takes it
  off: the Run tick on any project, a rep on their own (choice 8). A move from BD to CR starts the
  handover note, written after the response (`handover.write_soon`).
- `POST /projects/{project_id}/restore`: the take off's Undo puts the same row back, for the same
  people (PLAN-V40 T6-7).
- `PUT /projects/{project_id}/handover`: saves a person's edit of the handover note (Part 6): the
  Run tick on any project, a rep on their own.

A Viewer with a tick reads only: every change is a 403 `viewer_read_only`. No route here asks AI
or HubSpot. A route checks the request and calls a service (`project_list.py`, `project_edit.py`,
`project_texts.py`, `project_past.py`, `handover.py`, `export.py`).
"""

import asyncio
import uuid
from collections.abc import Callable
from typing import Annotated, Final

from fastapi import APIRouter, Depends, Path, Query, Request, Response, status

from apps.strategy_meeting import (
    export,
    handover,
    moves,
    project_edit,
    project_list,
    project_past,
    project_texts,
)
from apps.strategy_meeting.api import runs
from apps.strategy_meeting.api_actions import viewer_of
from apps.strategy_meeting.deal_store import SEARCH_MAX
from apps.strategy_meeting.now import JOIN, RUN
from apps.strategy_meeting.project_list import Person
from apps.strategy_meeting.schemas import (
    PROJECT_ACTIONS_MAX,
    PROJECT_MEETINGS_MAX,
    StrategyDealsOut,
    StrategyHandoverIn,
    StrategyHandoverOut,
    StrategyProjectActionsOut,
    StrategyProjectAddIn,
    StrategyProjectMeetingsOut,
    StrategyProjectMoveIn,
    StrategyProjectPanelOut,
    StrategyProjectRestoreIn,
    StrategyProjectsOut,
    StrategyProjectStateOut,
    StrategySetUpIn,
    StrategySetUpOut,
    StrategySuggestedOut,
)
from core import demo
from core.api.access import SignedInDep, can_feature, need
from core.api.deps import SessionDep, SettingsDep
from core.api.models import INT32_MAX, NO_NUL_PATTERN
from core.api.signin import NowDep
from core.auth.features import is_viewer
from core.auth.sessions import AuthContext

router = APIRouter()

READ = Depends(need(JOIN, RUN))
CHANGE = Depends(need(JOIN, RUN, write=True))
RUN_READ = Depends(need(RUN))
RUN_WRITE = Depends(need(RUN, write=True))

NO_TICK: Final = "403 `feature_not_allowed` without either Strategy meeting tick."
NO_RUN: Final = "403 `feature_not_allowed` without the Run tick."
VIEWER: Final = "403 `viewer_read_only` for a Viewer."
ProjectId = Annotated[uuid.UUID, Path(description="The project's id")]


def person_of(auth: AuthContext | None) -> Person:
    """Who is asking. Sign-in off: nobody in particular, who may run the meeting."""
    if auth is None:
        return Person(user_id=None, runs=True, read_only=False)
    return Person(user_id=auth.user.id, runs=runs(auth), read_only=is_viewer(auth.user.role))


def may_of(auth: AuthContext | None) -> Callable[[str], bool]:
    """Whether the person has a tick and may change things with it (never a Viewer). Sign-in
    off: yes."""

    def may(feature: str) -> bool:
        if auth is None:
            return True
        return can_feature(auth, feature) and not is_viewer(auth.user.role)

    return may


@router.get(
    "/projects",
    response_model=StrategyProjectsOut,
    summary="Key projects",
    description=(
        "The list as it stands: this quarter's and next quarter's totals (with the change since "
        "the last meeting), Talk about these first (code's reasons, and AI's question when it "
        "is on and written), the two tabs with their sections and totals, what changed since "
        "the last meeting, how fresh the HubSpot copy is, and how many deals aren't shown "
        "because they have no company in HubSpot. Every total is the sum of its rows. Search, "
        "Everyone or Mine and Show only these are the website's: each row carries what they "
        "need. No AI request and no HubSpot request. " + NO_TICK
    ),
    dependencies=[READ],
)
async def strategy_projects(
    db: SessionDep, settings: SettingsDep, auth: SignedInDep, now: NowDep
) -> StrategyProjectsOut:
    listing = await project_list.read_list(db, settings, now, person_of(auth))
    return listing.page


@router.get(
    "/projects/export",
    response_class=Response,
    summary="Export to Excel",
    description=(
        "The whole list as an Excel file (`key-projects-2026-12-21.xlsx`) with two sheets. "
        '"Key projects", to read and print: the title, the next meeting, when HubSpot was '
        "copied and who exported it, four totals, then each group and section with its rows "
        'and a Total, in 13 columns. "Data": one plain table in the sheet\'s 14 columns, one '
        "row a project, for filters and pivot tables. Money is a number and a day is a date. A "
        "Total is a number, the same sum the page shows, never a formula. Text that a "
        "spreadsheet could read as a formula is written as text. It prints on A4, on its side, "
        "one page wide. It downloads and is never cached. " + NO_TICK
    ),
    dependencies=[READ],
    responses={
        200: {
            "description": "The Excel file",
            "content": {export.MEDIA_TYPE: {"schema": {"type": "string", "format": "binary"}}},
        }
    },
)
async def strategy_projects_export(
    db: SessionDep, settings: SettingsDep, auth: SignedInDep, now: NowDep
) -> Response:
    listing = await project_list.read_list(db, settings, now, person_of(auth))
    await db.commit()  # the read is done: no database connection waits on the file
    made = await asyncio.to_thread(
        export.content, listing.page, exported_by=auth.user.name if auth is not None else None
    )
    return Response(
        content=made, media_type=export.MEDIA_TYPE, headers=export.headers(listing.page.today)
    )


@router.get(
    "/projects/suggested",
    response_model=StrategySuggestedOut,
    summary="The suggested first list",
    description=(
        "For Set up Key projects: open deals of the rule's value or more that aren't on the "
        "list, the biggest first. A deal taken off before says when, to leave it unticked. "
        "Rules only, no AI. " + NO_RUN
    ),
    dependencies=[RUN_READ],
)
async def strategy_projects_suggested(
    db: SessionDep, settings: SettingsDep
) -> StrategySuggestedOut:
    return await project_edit.suggested(db, settings)


@router.get(
    "/projects/deals",
    response_model=StrategyDealsOut,
    summary="Open deals to add",
    description=(
        "For Add to Key projects: open deals that aren't on the list, whose deal or company "
        "name has the words, the biggest first, 20 at most. No words: the biggest. " + NO_RUN
    ),
    dependencies=[RUN_READ],
)
async def strategy_projects_deals(
    db: SessionDep,
    q: Annotated[
        str | None,
        Query(max_length=SEARCH_MAX, pattern=NO_NUL_PATTERN, description="Words to look for"),
    ] = None,
) -> StrategyDealsOut:
    return await project_edit.find(db, q)


@router.post(
    "/projects/set-up",
    response_model=StrategySetUpOut,
    summary="Set up Key projects",
    description=(
        "Puts the picked deals on the list, all or none. A deal on the list already is "
        "counted; one that isn't open in the copy is named back. 409 `list_full` past 200 "
        "projects. 422 `focus_bd_only` for a CR deal marked Focus follow-up. "
        + VIEWER
        + " "
        + NO_RUN
    ),
    dependencies=[RUN_WRITE],
)
async def strategy_projects_set_up(
    body: StrategySetUpIn, db: SessionDep, auth: SignedInDep, now: NowDep
) -> StrategySetUpOut:
    return await project_edit.set_up(db, body, by=person_of(auth).user_id, now=now)


@router.post(
    "/projects",
    response_model=StrategyProjectStateOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add to Key projects",
    description=(
        "Adds an open deal to the list, in the group picked, else the guess from its pipeline "
        "(Whales Pipeline: BD, Sales Pipeline: CR, TBC). A deal taken off before comes back "
        "with its history. 404 `deal_not_found` when it isn't open in the copy. 409 "
        "`already_on_list`, 409 `list_full`, 422 `focus_bd_only`. " + VIEWER + " " + NO_RUN
    ),
    dependencies=[RUN_WRITE],
)
async def strategy_projects_add(
    body: StrategyProjectAddIn, db: SessionDep, auth: SignedInDep, now: NowDep
) -> StrategyProjectStateOut:
    return await project_edit.add(db, body, by=person_of(auth).user_id, now=now)


@router.get(
    "/projects/{project_id}",
    response_model=StrategyProjectPanelOut,
    summary="A project's panel",
    description=(
        "A project's row, its section, its Talk about it first card, where each fact is from, "
        "the description and its history, newest first. Its win plan, its handover note (a CR "
        "project, once it moved from BD) and its news that matters, as they were written ahead: "
        "no AI request. `action_count` and `meeting_count` are the Actions and Meetings tabs' "
        "counts; their rows are `/projects/{project_id}/actions` and `/meetings`. 404 "
        "`project_off_list` once it was taken off the list, and `project_not_found` when it never "
        "was a project. " + NO_TICK
    ),
    dependencies=[READ],
)
async def strategy_project(
    request: Request,
    project_id: ProjectId,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyProjectPanelOut:
    return await project_texts.panel(
        db,
        settings,
        demo.shown_apps(request.app),  # Research's report: none while the demo hides Companies
        now,
        person_of(auth),
        project_id,
        may=may_of(auth),
    )


@router.get(
    "/projects/{project_id}/actions",
    response_model=StrategyProjectActionsOut,
    summary="A project's actions",
    description=(
        "The panel's Actions tab: this project's actions from every meeting. The open ones come "
        "first, the soonest due on top (so the late ones lead), then the done and closed ones, "
        "the newest first. Each row is the Actions page's own, so its tick, Undo and close are "
        "the Actions routes, with the same rule for whose action it is (`can_change`); a row "
        "has no head start here (`head_start` null: the Actions page shows those). A project "
        "that was taken off the list still reads its actions (`project.on_list` false). From "
        "Contour HQ's own tables: no AI request and no HubSpot request. 404 `project_not_found` "
        "for an id that never was a project. " + NO_TICK
    ),
    dependencies=[READ],
)
async def strategy_project_actions(
    project_id: ProjectId,
    db: SessionDep,
    auth: SignedInDep,
    now: NowDep,
    limit: Annotated[int, Query(ge=1, le=PROJECT_ACTIONS_MAX)] = 100,
    offset: Annotated[int, Query(ge=0, le=INT32_MAX)] = 0,
) -> StrategyProjectActionsOut:
    return await project_past.actions(
        db, now, project_id, viewer=viewer_of(auth), limit=limit, offset=offset
    )


@router.get(
    "/projects/{project_id}/meetings",
    response_model=StrategyProjectMeetingsOut,
    summary="A project's meetings",
    description=(
        "The panel's Meetings tab: each meeting that had a note, an action or a change for this "
        "project, the newest first, with its day, what was said about it (oldest first), the "
        "actions agreed for it (as they stand now) and the changes agreed for it (as the minutes "
        "say them). A meeting under way is listed too (`state` open). A project that was taken "
        "off the list still reads its meetings (`project.on_list` false). From Contour HQ's own "
        "tables: no AI request and no HubSpot request. 404 `project_not_found` for an id that "
        "never was a project. " + NO_TICK
    ),
    dependencies=[READ],
)
async def strategy_project_meetings(
    project_id: ProjectId,
    db: SessionDep,
    settings: SettingsDep,
    now: NowDep,
    limit: Annotated[int, Query(ge=1, le=PROJECT_MEETINGS_MAX)] = 50,
    offset: Annotated[int, Query(ge=0, le=INT32_MAX)] = 0,
) -> StrategyProjectMeetingsOut:
    return await project_past.meetings(db, settings, now, project_id, limit=limit, offset=offset)


@router.patch(
    "/projects/{project_id}",
    response_model=StrategyProjectStateOut,
    summary="Move a project",
    description=(
        "Changes what is sent of the group, Focus follow-up, the rating and the strategy date, "
        "with the version last read. A move to CR ends Focus follow-up. The Run tick may move "
        "any project; a rep only their own (403 `not_your_project`). 409 `project_changed` when "
        "someone changed it since. 409 `field_in_hubspot` for a field kept in HubSpot. 422 "
        "`focus_bd_only`. 404 `project_not_found`. " + VIEWER + " " + NO_TICK
    ),
    dependencies=[CHANGE],
)
async def strategy_project_move(
    request: Request,
    project_id: ProjectId,
    body: StrategyProjectMoveIn,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyProjectStateOut:
    moved = await project_edit.move(db, settings, now, project_id, body, person_of(auth))
    if moves.waiting(db):  # it moved from BD to CR: its handover note is written next
        handover.write_soon(request.app)
    return moved


@router.delete(
    "/projects/{project_id}",
    response_model=StrategyProjectStateOut,
    summary="Take a project off the list",
    description=(
        "Takes it off, with the version last read. Its history, updates and the meetings' "
        "copies stay, and adding the deal again brings it back. The Run tick may take off any "
        "project; a rep only their own (403 `not_your_project`). 409 `project_changed`. 404 "
        "`project_not_found`. " + VIEWER + " " + NO_TICK
    ),
    dependencies=[CHANGE],
)
async def strategy_project_take_off(
    project_id: ProjectId,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    version: Annotated[int, Query(ge=1, le=INT32_MAX, description="The version last read")],
) -> StrategyProjectStateOut:
    return await project_edit.take_off(db, settings, now, project_id, version, person_of(auth))


@router.post(
    "/projects/{project_id}/restore",
    response_model=StrategyProjectStateOut,
    summary="Put a project back on the list",
    description=(
        "Undo of Take it off the list: the same row comes back as it was, with its group, Focus "
        "follow-up, rating, strategy date, who added it and when, and its history, even when its "
        "deal is no longer open in the copy. Send the version the take off gave. A project that "
        "is on the list already (Undo pressed twice, or someone added it back) is done: the "
        "answer is the project as it is, with nothing changed. The Run tick may put back any "
        "project; a rep only their own (403 `not_your_project`). 409 `project_changed` when "
        "someone changed it since. 409 `list_full`. 404 `project_not_found` for an id that never "
        "was a project. " + VIEWER + " " + NO_TICK
    ),
    dependencies=[CHANGE],
)
async def strategy_project_restore(
    project_id: ProjectId,
    body: StrategyProjectRestoreIn,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyProjectStateOut:
    return await project_edit.restore(db, settings, now, project_id, body.version, person_of(auth))


@router.put(
    "/projects/{project_id}/handover",
    response_model=StrategyHandoverOut,
    summary="Edit the handover note",
    description=(
        "Saves the three parts of a project's handover note as a person edited them, with the "
        "version last read. The note then says it was edited, and AI never writes over it. "
        "Email addresses and phone numbers are cut out. The Run tick may edit any project's note; "
        "a rep only their own (403 `not_your_project`). 409 `handover_changed` when it changed "
        "since. 404 `handover_not_found` before the project ever moved from BD to CR. 404 "
        "`project_not_found`. " + VIEWER + " " + NO_TICK
    ),
    dependencies=[CHANGE],
)
async def strategy_project_handover(
    project_id: ProjectId,
    body: StrategyHandoverIn,
    db: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
) -> StrategyHandoverOut:
    return await handover.edit(db, settings, now, project_id, body, person_of(auth))
