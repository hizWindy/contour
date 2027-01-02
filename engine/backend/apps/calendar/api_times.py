"""Free times, the week view and the clash check: the routes, under /api/v1/calendar (PLAN-V35
T6-3, choices 41 and 47).

- `GET /free-times`: the best 3 free times over the next 5 working days, picked by code. With
  `day`, that day's come first (PLAN-V41 T2-11).
- `GET /week`: the week's Outlook events (start, end, title, place, and whether each is a
  client meeting booked here), for the week view. `days` asks for a day or a month instead (1 to
  42, PLAN-V41 T2-1). Sync sends `fresh=true`.
- `POST /clash`: whether one time is free, for the booking card, which asks it on its own
  (PLAN-V41 T1-3).

The week and the clash check share what they read from Outlook for 30 seconds (`times.py`).

Each needs the "Book meetings in Outlook" tick. A person who hasn't connected gets a 200 with a
`state` and plain words ("Connect your Outlook calendar first."), so a box on another page can
show a Connect button without handling an error. Outlook not answering is 503
`outlook_unavailable`. Free: no AI.
"""

import uuid
from datetime import date
from typing import Annotated, Final, Literal

from fastapi import APIRouter, Depends, Query, Request

from apps.calendar import connect, times
from apps.calendar.deps import SIGN_IN_FIRST, outlook_of, outlook_problem
from apps.calendar.microsoft import MicrosoftError
from apps.calendar.schemas import ClashIn, ClashOut, FreeTimesOut, WeekOut
from core.api.access import need
from core.api.deps import SessionDep, SettingsDep
from core.api.errors import Problem
from core.api.models import FIRST_DAY, LAST_DAY
from core.api.signin import MaybeAuthDep, NowDep

router = APIRouter()

BOOK: Final = connect.BOOK_TICK
PlaceKind = Literal["their_office", "our_office", "online", "other"]


@router.get(
    "/free-times",
    response_model=FreeTimesOut,
    summary="My best 3 free times",
    description=(
        "The best 3 free times in my Outlook calendar over the next 5 working days, picked by "
        "code (no AI): within the working hours, never within the next hour, one on each of "
        "three different days, the slot nearest 10:00 or 14:00. A meeting somewhere else keeps "
        "the travel time free before and after it; with `place_kind` their_office or other, the "
        "new meeting needs that gap from every event. Tentative counts as busy; an all-day "
        "event blocks its day unless shown as free. Public holidays aren't known. With `day`, "
        "that day's best two come first, then one on the next working day. `state` says "
        "why there are none: off, not_connected or reconnect. 503 `outlook_unavailable` when "
        "Outlook doesn't answer."
    ),
    dependencies=[Depends(need(BOOK))],
)
async def free_times_for_me(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
    minutes: Annotated[
        int | None,
        Query(ge=15, le=240, description="The meeting's length. Left out: the Calendar setting"),
    ] = None,
    place_kind: Annotated[
        PlaceKind, Query(description="Where the new meeting would be")
    ] = "their_office",
    day: Annotated[
        date | None,
        Query(
            le=LAST_DAY,
            description=(
                "The day that was picked for it, in my time zone. Left out, or passed already: "
                "the next 5 working days"
            ),
            examples=["2026-12-16"],
        ),
    ] = None,
) -> FreeTimesOut:
    length = minutes or settings.calendar_meeting_minutes
    if auth is None:
        return FreeTimesOut(
            state="off",
            time_zone=times.DEFAULT_ZONE,
            minutes=length,
            slots=[],
            error=connect.OFF_WORDS if settings.calendar_missing else SIGN_IN_FIRST,
        )
    try:
        return await times.best(
            session,
            settings,
            outlook_of(request, settings),
            auth.user.id,
            now,
            minutes=minutes,
            place_kind=place_kind,
            day=day,
        )
    except MicrosoftError as error:
        raise outlook_problem(error) from None


@router.get(
    "/week",
    response_model=WeekOut,
    summary="My week in Outlook",
    description=(
        "My own Outlook events for a week, or for `days` days (1 to 42, for a day or a month), "
        "from `start` (a day in my time zone; left out: this week's Monday): each event's "
        "start, end, title and place, whether "
        "it holds the time, and whether it is a client meeting booked here (with its booking "
        "and the client's name). Never an event's text or its guests. What is read from Outlook "
        "is kept in memory for 30 seconds. A booking, a move, a cancel or a finish made here "
        "empties it, and so does `fresh=true` (Sync), which then reads Outlook again. A meeting "
        "booked here that was moved in Outlook itself moves its booking too, and waits for a "
        "Finish when it is in HubSpot; a Teams link that came late is kept. `state` "
        "says why there are none: off, not_connected or reconnect. 503 `outlook_unavailable` "
        "when Outlook doesn't answer."
    ),
    dependencies=[Depends(need(BOOK))],
)
async def my_week(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
    start: Annotated[
        date | None,
        Query(
            ge=FIRST_DAY,
            le=LAST_DAY,
            description="The first day, like 2026-12-07",
            examples=["2026-12-07"],
        ),
    ] = None,
    days: Annotated[
        int, Query(ge=1, le=times.MOST_DAYS, description="How many days, from 1 to 42")
    ] = times.WEEK_DAYS,
    fresh: Annotated[
        bool, Query(description="Sync: empty what is kept of my events, and read Outlook again")
    ] = False,
) -> WeekOut:
    try:
        if auth is None:
            found = await times.week(
                session, settings, None, uuid.UUID(int=0), now, start=start, days=days
            )
            words = connect.OFF_WORDS if settings.calendar_missing else SIGN_IN_FIRST
            return found.model_copy(update={"error": words})
        return await times.week(
            session,
            settings,
            outlook_of(request, settings),
            auth.user.id,
            now,
            start=start,
            days=days,
            fresh=fresh,
            app=request.app,
        )
    except MicrosoftError as error:
        raise outlook_problem(error) from None


@router.post(
    "/clash",
    response_model=ClashOut,
    summary="Is this time free?",
    description=(
        "Checks one time against my Outlook calendar, for the booking card: the events it "
        "overlaps, and the events whose travel time it cuts into (`travel`: true). Also says "
        "whether it is outside the working day, or in the past. Nothing is changed, and a clash "
        "never stops a booking. For a move, `booking_id` is my booking being moved: its own "
        "event is left out. The whole week that holds the time is read, and kept in memory for "
        "30 seconds, so trying a few times in one week reads Outlook once. `state` says why it "
        "couldn't check: off, not_connected or reconnect (Microsoft refused the saved sign-in). "
        "503 `outlook_unavailable` when Outlook doesn't answer."
    ),
    dependencies=[Depends(need(BOOK, write=True))],
)
async def check_clash(
    body: ClashIn,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
) -> ClashOut:
    if (
        body.starts_at.tzinfo is None
        or body.ends_at.tzinfo is None
        or (body.ends_at <= body.starts_at)
    ):
        raise Problem(
            422,
            "Check the times",
            "A meeting needs a start and an end with their time zone, and ends after it starts.",
        )
    if auth is None:
        return ClashOut(
            state="off",
            clashes=[],
            outside_hours=False,
            in_past=body.starts_at < now,
            error=connect.OFF_WORDS if settings.calendar_missing else SIGN_IN_FIRST,
        )
    try:
        return await times.clash(
            session, settings, outlook_of(request, settings), auth.user.id, now, body
        )
    except MicrosoftError as error:
        raise outlook_problem(error) from None
