"""Part 1's routes of the Strategy meeting, under /api/v1/strategy-meeting (PLAN-V38 T1-3, T1-5).

The project's own guard refuses anyone with neither of its two ticks, by the tab's own name
("You don't have access to Strategy meeting."). Each route names its ticks again:

- `GET /now`: the Now tile and Home's card, for either tick.
- `GET /settings`: Meeting settings, for either tick. It says where the status update is saved.
- `PUT /settings`: the meeting's own settings, and nothing else, for the Run tick. A Viewer with
  the tick changes nothing (403 `viewer_read_only`).
- `GET /settings/people`: who can get the minutes, to pick from, for the Run tick (a Viewer with
  it reads).

A route checks the request and calls a service (`now.py`, `meeting_settings.py`).
"""

from typing import Final

from fastapi import APIRouter, Depends

from apps.strategy_meeting import meeting_settings
from apps.strategy_meeting.now import JOIN, RUN, now_for
from apps.strategy_meeting.schemas import (
    StrategyMeetingSettingsIn,
    StrategyMeetingSettingsOut,
    StrategyMinutesPeopleOut,
    StrategyNowOut,
)
from core.api.access import SignedInDep, can_feature, need
from core.api.deps import SessionDep, SettingsDep
from core.api.signin import NowDep
from core.auth.features import is_viewer
from core.auth.sessions import AuthContext

router = APIRouter()

READ = Depends(need(JOIN, RUN))
RUN_READ = Depends(need(RUN))
RUN_WRITE = Depends(need(RUN, write=True))

NO_TICK: Final = "403 `feature_not_allowed` without either Strategy meeting tick."


def runs(auth: AuthContext | None) -> bool:
    """Whether the person runs the meeting: the Run tick, and not a Viewer. Sign-in off: yes."""
    if auth is None:
        return True
    return can_feature(auth, RUN) and not is_viewer(auth.user.role)


@router.get(
    "/now",
    response_model=StrategyNowOut,
    summary="Where the meeting's week is for me",
    description=(
        "The Now tile and Home's card: the next meeting and when it starts, where today is "
        "(the day before, the day, after until the minutes are sent, or otherwise), how many "
        "projects and people are ready, my projects and the updates I have to check, the "
        "minutes waiting (Run tick only) and my actions this week. Counts only, from Contour "
        "HQ's own tables and its copy of HubSpot: no AI and no HubSpot request. " + NO_TICK
    ),
    dependencies=[READ],
)
async def strategy_meeting_now(
    db: SessionDep, settings: SettingsDep, auth: SignedInDep, now: NowDep
) -> StrategyNowOut:
    user_id = auth.user.id if auth is not None else None
    return await now_for(db, settings, now, user_id=user_id, runs=runs(auth))


@router.get(
    "/settings",
    response_model=StrategyMeetingSettingsOut,
    summary="The meeting's settings",
    description=(
        "The day, the time (Melbourne's), how often, the reminder the day before, and who also "
        "gets the minutes, by name. Also where the status update is saved, in words: the field "
        "map is changed by the Platform admin in Admin → Settings, never here. `can_change` "
        "says whether I may save them. " + NO_TICK
    ),
    dependencies=[READ],
)
async def strategy_meeting_settings(
    db: SessionDep, settings: SettingsDep, auth: SignedInDep, now: NowDep
) -> StrategyMeetingSettingsOut:
    return await meeting_settings.read(db, settings, now, can_change=runs(auth))


@router.put(
    "/settings",
    response_model=StrategyMeetingSettingsOut,
    summary="Save the meeting's settings",
    description=(
        "Saves the meeting's own settings, all or none, and nothing else: every field is sent "
        "each time. Who also gets the minutes is picked by account, and each must have a Contour "
        "address. Every two weeks counts from `first_meeting_on`, or the next meeting. 422 "
        "`meeting_settings_invalid` in plain words. 403 `viewer_read_only` for a Viewer. 403 "
        "`feature_not_allowed` without the Run tick."
    ),
    dependencies=[RUN_WRITE],
)
async def save_strategy_meeting_settings(
    body: StrategyMeetingSettingsIn, db: SessionDep, settings: SettingsDep, now: NowDep
) -> StrategyMeetingSettingsOut:
    return await meeting_settings.save(db, settings, body, now)


@router.get(
    "/settings/people",
    response_model=StrategyMinutesPeopleOut,
    summary="Who can get the minutes",
    description=(
        "Who also gets the minutes, to pick from in Meeting settings: every active account with "
        "a Contour address, by name, with that address and nothing else about them. Pick them "
        "by `id` in `PUT /settings`. A Viewer with the Run tick reads it. 403 "
        "`feature_not_allowed` without the Run tick."
    ),
    dependencies=[RUN_READ],
)
async def strategy_meeting_minutes_people(
    db: SessionDep, settings: SettingsDep
) -> StrategyMinutesPeopleOut:
    return await meeting_settings.people(db, settings)
