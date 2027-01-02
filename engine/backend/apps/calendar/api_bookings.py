"""Booking a client meeting: the routes, under /api/v1/calendar (PLAN-V35 T6-4, T6-7 and T6-8,
choices 42 to 46).

- `POST /bookings/draft`: the booking card, checked by code. Nothing is saved or sent.
- `POST /bookings`: book it. Outlook, then HubSpot, then the pre-read.
- `GET /bookings` and `GET /bookings/{id}`: my bookings.
- `POST /bookings/{id}/move`, `/cancel` and `/finish`.
- `GET /bookings/{id}/brief`: the brief before the meeting, from saved data only.
- `POST /bookings/{id}/follow-up/sort`, `/send` and `/skip`: "How did it go?".

Each needs the "Book meetings in Outlook" tick, and a Viewer can't use the ones that change
anything. A person sees and changes only the meetings they booked themselves, an Admin too: the
invite went from the booker's own Outlook. Someone else's booking answers 404, as if it weren't
there.

The guest is a contact's id. Their email is read from our copy of HubSpot on the server: no
route takes one from the browser, and only the draft shows it. No route has a field for notes
on the invite. "What it's about" (PLAN-V41 T2-8) is on the invite only with `about_in_invite`.

An online meeting names its platform (`online_with`): Outlook makes a Teams link, and a Zoom or
Google Meet link is pasted (`platforms.py`). A page opened before that deploy names none, and
books and moves as before.
"""

import asyncio
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Annotated, Final

from fastapi import APIRouter, Depends, Path, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking, bookings, brief, connect, draft, follow_up
from apps.calendar import booking_store as store
from apps.calendar.booking import GONE_WORDS, BookingProblem, Context
from apps.calendar.booking_schemas import (
    BookingBriefOut,
    BookingCancelIn,
    BookingDraftIn,
    BookingDraftOut,
    BookingFollowUpCard,
    BookingFollowUpIn,
    BookingFollowUpSend,
    BookingFollowUpSent,
    BookingIn,
    BookingMoveIn,
    BookingOut,
    BookingPage,
    BookingWhen,
)
from apps.calendar.deps import calendar_off, needs_sign_in, outlook_of, outlook_problem
from apps.calendar.follow_up import FollowUpSorter
from apps.calendar.microsoft import MicrosoftError, MicrosoftNotFound
from apps.calendar.tables import Booking
from core.api.access import need
from core.api.deps import SessionDep, SettingsDep
from core.api.errors import Problem
from core.api.models import OFFSET_MAX
from core.api.signin import MaybeAuthDep, NowDep
from core.auth.sessions import AuthContext
from core.claude.client import get_claude
from core.config import Settings
from core.hubspot.connection import open_hubspot

router = APIRouter()

BOOK: Final = connect.BOOK_TICK
READ = [Depends(need(BOOK))]
WRITE = [Depends(need(BOOK, write=True))]
BookingId = Annotated[uuid.UUID, Path(description="The booking")]
MINE: Final = "Only for a meeting I booked myself: anyone else's answers 404."
OUTLOOK_ERRORS: Final = (
    "409 `calendar_off`, `outlook_not_connected` or `outlook_reconnect` when my calendar can't "
    "be used, and 503 `outlook_unavailable` when Outlook doesn't answer or refuses."
)
# What a refusal says of a move or a cancel (PLAN-V41 T1-2).
CHANGE_REFUSED: Final = (
    " A change Outlook never confirmed is a 200 whose `needs_finish` is true. One it refuses "
    "isn't kept: the meeting stays as it was. Only a refused retry of a change Outlook never "
    "confirmed carries `booking_id`: that one still waits in Calendar."
)
# The 503 of a booking that is sent (PLAN-V41 T1-2).
OUTLOOK_DOWN: Final = (
    "Outlook didn't answer, or refused (`outlook_unavailable`). `booking_id` is there only when "
    "the booking is kept here and waits in Calendar"
)


def _me(auth: AuthContext | None) -> uuid.UUID:
    """Who is asking. With sign-in off nobody is "me", so there is no calendar to book in."""
    if auth is None:
        raise needs_sign_in()
    return auth.user.id


def _problem(error: BookingProblem) -> Problem:
    return Problem(error.status, error.title, error.detail, code=error.code)


def no_such_booking() -> Problem:
    return _problem(booking.no_such_booking())


async def _mine(session: AsyncSession, user_id: uuid.UUID, booking_id: uuid.UUID) -> Booking:
    row = await bookings.one(session, user_id, booking_id)
    if row is None:
        raise no_such_booking()
    return row


@asynccontextmanager
async def _context(
    request: Request,
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    now: datetime,
) -> AsyncIterator[Context]:
    """What one booking call works with: my Outlook, a HubSpot client for this request (closed
    after), and the loaded projects for the pre-read's hook."""
    outlook = outlook_of(request, settings)
    if outlook is None:
        raise calendar_off()
    async with open_hubspot(request.app) as hubspot:
        yield Context(
            session=session,
            settings=settings,
            outlook=outlook,
            hubspot=hubspot,
            user_id=user_id,
            now=now,
            app=request.app,
            specs=request.app.state.apps,
            pause=getattr(request.app.state, "calendar_pause", asyncio.sleep),
        )


async def _done(
    call: Awaitable[Booking], kept: Callable[[], Awaitable[Booking | None]]
) -> BookingOut:
    """Runs one booking call and gives the booking as it is now. What went wrong is answered
    in plain words: never Microsoft's or HubSpot's own. When Outlook said no, `kept` reads the
    booking again. The answer carries its id only if it is kept here and still waits for Outlook,
    so the screen says "It waits in Calendar" only when it does (PLAN-V41 T1-2)."""
    try:
        return bookings.booking_out(await call)
    except BookingProblem as error:
        raise _problem(error) from None
    except MicrosoftNotFound:
        refused = Problem(409, "Not in Outlook", GONE_WORDS, code="outlook_event_gone")
    except (connect.CalendarOff, connect.NotConnected, connect.NeedsReconnect) as error:
        refused = outlook_problem(error)
    except MicrosoftError as error:
        refused = outlook_problem(error)
    row = await kept()
    if row is not None and bookings.waits_for_outlook(row):
        refused.extra["booking_id"] = row.id
    raise refused


def follow_up_sorter(request: Request) -> FollowUpSorter:
    """The app's follow-up sorter, made on first use. A test puts its own in app.state."""
    sorter: FollowUpSorter | None = getattr(request.app.state, "follow_up_sorter", None)
    if sorter is None:
        sorter = request.app.state.follow_up_sorter = FollowUpSorter(claude=get_claude)
    return sorter


# --- The draft, book, and my bookings -------------------------------------------------------------


@router.post(
    "/bookings/draft",
    response_model=BookingDraftOut,
    summary="Check a booking before it is sent",
    description=(
        "The booking card, checked by code (no AI, and nothing is saved or sent): who, when, "
        "where, the title and the invite's text, and what still stops Book it (`problems`). "
        "Send what the card knows so far: ids, or words as they were said (`who`, `day`, "
        "`time`), which code reads in my own time zone against `said_at`. The guest comes from "
        "our copy of HubSpot, with their email for me to see: the browser never sends an email "
        "back. A name that fits nobody, or more than one person, gives up to 5 people to pick "
        "from. A day with no time is `time_missing`: code never picks one. With `booking_id` it "
        "is a move, which keeps what isn't sent. Outlook isn't asked, so the answer never waits "
        "for it: whether my calendar is connected (`state`) comes from our own record, and "
        "`clashes` is always empty. `POST /calendar/clash` says what the time clashes with; a "
        "clash never stops a booking. An online meeting is on a platform (`online_with`), Teams "
        "when none is named. Zoom and Google Meet need their link pasted (`join_url`): without "
        "one, or with one that can't be read, it is a problem. `warnings` are quiet lines that "
        "stop nothing, like an Outlook account that can't make Teams meetings."
    ),
    dependencies=WRITE,
)
async def draft_a_booking(
    body: BookingDraftIn,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
) -> BookingDraftOut:
    return await draft.build(session, settings, _me(auth), now, body)


@router.post(
    "/bookings",
    response_model=BookingOut,
    status_code=201,
    summary="Book a meeting",
    description=(
        "Books a client meeting: my Outlook makes the event and sends the invite to the "
        'contact, HubSpot gets the meeting (while "Also log in HubSpot" is on), and the '
        "pre-read starts. `send_key` is made by the card, once: a key whose meeting is "
        "booked books nothing new and answers 200 with that booking, doing only what was "
        "missing. A key means one meeting. A send that never reached Outlook (409 "
        "`outlook_not_connected`, `outlook_reconnect` or `calendar_off`) keeps nothing, so "
        "the key can be sent again with other details. A send Outlook refused (`failed`) "
        "sent again as it was is tried again (it looks in the calendar first); with other "
        "details it is a new booking. A send Outlook never confirmed (`sending`) sent again "
        "with other details is 409 `booking_unfinished`: finish it, then move it. A meeting is "
        "booked once, whatever the key: 409 `already_booked` when I have booked, or am "
        "booking, the same call note's meeting, or one with the same guest at the same start. "
        "The answer's `status` is booked, or sending when Outlook didn't answer in time "
        "(finish it: there is never a second invite). `hubspot_state` says how HubSpot's half "
        "went: the booking stands either way. 404 `contact_not_found`, 409 `guest_no_email` "
        "(nothing is booked) or `in_past`, 422 `contact_not_at_company` when our copy of "
        "HubSpot links the contact to a different company (a contact with no company in our "
        "copy is taken), 422 `link_missing` or `link_unreadable` when Zoom or Google Meet is named "
        "with no link, or with one that can't be read (nothing is booked). An online meeting on "
        "Teams gets its link from Outlook: when Outlook gives none, the meeting is booked and "
        "`link_missing` is true. The link is in my answers only: HubSpot and the team see the "
        "platform's name. \"What it's about\" (`about`) is in the invite and in HubSpot only with "
        "`about_in_invite`. "
        + OUTLOOK_ERRORS
        + " Any of these four carries `booking_id` only when "
        "the booking is kept here: it waits in Calendar, and the same key or finish sends it "
        "again. Without one, nothing was kept."
    ),
    responses={
        200: {"model": BookingOut, "description": "This key booked it before"},
        503: {"description": OUTLOOK_DOWN},
    },
    dependencies=WRITE,
)
async def book_a_meeting(
    body: BookingIn,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
) -> BookingOut:
    user_id = _me(auth)
    before = await store.by_send_key(session, user_id, body.send_key)
    if before is not None and before.status not in booking.UNSENT:
        response.status_code = 200  # this key's meeting was in Outlook before this send
    async with _context(request, session, settings, user_id, now) as ctx:
        return await _done(
            booking.book(ctx, body), lambda: store.by_send_key(session, user_id, body.send_key)
        )


@router.get(
    "/bookings",
    response_model=BookingPage,
    summary="My bookings",
    description=(
        "The meetings I booked here. `when`: upcoming (not ended, not cancelled, the soonest "
        "first), past (ended or cancelled, the newest first) or all. Never anyone else's, and "
        "never a guest's email."
    ),
    dependencies=READ,
)
async def my_bookings(
    session: SessionDep,
    auth: MaybeAuthDep,
    now: NowDep,
    when: Annotated[BookingWhen, Query(description="Which ones")] = "upcoming",
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
) -> BookingPage:
    if auth is None:
        return BookingPage(items=[], total=0, limit=limit, offset=offset)
    return await bookings.mine(session, auth.user.id, now, when=when, limit=limit, offset=offset)


@router.get(
    "/bookings/{booking_id}",
    response_model=BookingOut,
    summary="One booking",
    description="One meeting I booked, as it stands. " + MINE,
    dependencies=READ,
)
async def one_booking(booking_id: BookingId, session: SessionDep, auth: MaybeAuthDep) -> BookingOut:
    return bookings.booking_out(await _mine(session, _me(auth), booking_id))


# --- Move, cancel, finish -------------------------------------------------------------------------


@router.post(
    "/bookings/{booking_id}/move",
    response_model=BookingOut,
    summary="Move a booking",
    description=(
        "Moves the meeting to another time: Outlook first (it tells the guest), then HubSpot. "
        '`change_key` is made by the card, once: the same key again changes nothing. "How did '
        'it go?" is asked afresh after the new time. With no `place_kind` it stays where it is, '
        "with its platform and its link. A move to online names its platform (`online_with`), and "
        "the same time in another place is a move too. Outlook can't take a Teams link off, so a "
        "meeting that moves to an office keeps its old link there. "
        + MINE
        + " 409 `booking_cancelled`, `booking_not_sent`, `in_past` or `outlook_event_gone`, 422 "
        "`link_missing`, `link_unreadable` or `link_too_long`. " + OUTLOOK_ERRORS + CHANGE_REFUSED
    ),
    dependencies=WRITE,
)
async def move_a_booking(
    booking_id: BookingId,
    body: BookingMoveIn,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
) -> BookingOut:
    user_id = _me(auth)
    async with _context(request, session, settings, user_id, now) as ctx:
        return await _done(
            booking.move(ctx, booking_id, body), lambda: bookings.one(session, user_id, booking_id)
        )


@router.post(
    "/bookings/{booking_id}/cancel",
    response_model=BookingOut,
    summary="Cancel a booking",
    description=(
        "Cancels the meeting: Outlook first (it tells the guest, once), then HubSpot's meeting "
        "is marked cancelled. A second cancel changes nothing. A cancelled meeting gets no "
        'brief and no "How did it go?". '
        + MINE
        + " 409 `booking_not_sent`. "
        + OUTLOOK_ERRORS
        + CHANGE_REFUSED
    ),
    dependencies=WRITE,
)
async def cancel_a_booking(
    booking_id: BookingId,
    body: BookingCancelIn,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
) -> BookingOut:
    user_id = _me(auth)
    async with _context(request, session, settings, user_id, now) as ctx:
        return await _done(
            booking.cancel(ctx, booking_id, body),
            lambda: bookings.one(session, user_id, booking_id),
        )


@router.post(
    "/bookings/{booking_id}/finish",
    response_model=BookingOut,
    summary="Finish a half-sent booking",
    description=(
        "Does only what is missing for a booking whose `needs_finish` is true: Outlook's half "
        "when Outlook never answered (it looks in the calendar first, so there is never a "
        "second invite), a move or a cancel that was on its way, then HubSpot's half and the "
        "pre-read. It ends as it was asked, on the same platform with the same link. Safe to press "
        "twice. " + MINE + " " + OUTLOOK_ERRORS + " Any of these four "
        "carries `booking_id` when the booking still waits in Calendar."
    ),
    responses={503: {"description": OUTLOOK_DOWN}},
    dependencies=WRITE,
)
async def finish_a_booking(
    booking_id: BookingId,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
) -> BookingOut:
    user_id = _me(auth)
    async with _context(request, session, settings, user_id, now) as ctx:
        return await _done(
            booking.finish(ctx, booking_id), lambda: bookings.one(session, user_id, booking_id)
        )


# --- Ready before the meeting (T6-7) --------------------------------------------------------------


@router.get(
    "/bookings/{booking_id}/brief",
    response_model=BookingBriefOut,
    summary="The brief before a meeting",
    description=(
        "The brief for a meeting I booked, built by code from saved data only (no AI, and no "
        "HubSpot request): what it's about, who is coming, the last contact and what was said, "
        "the deal, the news since, and the pre-read to open. `booking` has the link to join an "
        "online meeting (`join_url`). Emails and phone numbers are left out of every "
        "text. Today links here an hour before the meeting. " + MINE
    ),
    dependencies=READ,
)
async def brief_for_a_booking(
    booking_id: BookingId, session: SessionDep, auth: MaybeAuthDep, now: NowDep
) -> BookingBriefOut:
    row = await _mine(session, _me(auth), booking_id)
    return await brief.build(session, row, bookings.booking_out(row), now)


# --- Followed up after (T6-8) --------------------------------------------------------------------


@router.post(
    "/bookings/{booking_id}/follow-up/sort",
    response_model=BookingFollowUpCard,
    summary='Sort my answer to "How did it go?"',
    description=(
        "Sorts what I say or type after a meeting into one card to check: how it went, the "
        "notes, the follow-up tasks (each with its day, worked out by code) and the deal's "
        "next step. Nothing is saved or sent. One Claude request, with emails and phone "
        "numbers removed and no company or person named, under call notes' own switch and "
        "cap. With the AI off, or when the sort fails, the card is my own words to finish by "
        "hand (`sorted_by`: person). The same words again within 10 minutes cost nothing. "
        + MINE
        + " 409 `meeting_not_past`, `booking_cancelled`, `booking_not_sent` or "
        "`follow_up_done`."
    ),
    dependencies=WRITE,
)
async def sort_a_follow_up(
    booking_id: BookingId,
    body: BookingFollowUpIn,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
) -> BookingFollowUpCard:
    row = await _mine(session, _me(auth), booking_id)
    try:
        follow_up.check_answerable(row, now)
    except BookingProblem as error:
        raise _problem(error) from None
    return await follow_up_sorter(request).sort(
        session, settings, row, body.text, source=body.source, now=now
    )


@router.post(
    "/bookings/{booking_id}/follow-up/send",
    response_model=BookingFollowUpSent,
    summary="Send the follow-up to HubSpot",
    description=(
        "Sends the card as I confirmed it to HubSpot, once: the meeting's outcome (held or a "
        "no-show), the notes as a note on the company (with the next step as a line), and the "
        "follow-up tasks. A second click, or a retry, writes only what is missing: nothing "
        "lands twice. `status` done: the Today item is gone. partial, failed or waiting: send "
        "it again. The deal's own Next step field is not changed. "
        + MINE
        + " 409 `meeting_not_past`, `booking_cancelled` or `booking_not_sent`. 409 "
        '`no_hubspot_user`: the card has follow-up tasks and I\'m marked "No HubSpot user", '
        "so they would have no owner. Nothing is written: take the tasks off and send again."
    ),
    dependencies=WRITE,
)
async def send_a_follow_up(
    booking_id: BookingId,
    body: BookingFollowUpSend,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
) -> BookingFollowUpSent:
    user_id, sorter = _me(auth), follow_up_sorter(request)
    row = await _mine(session, user_id, booking_id)
    async with _context(request, session, settings, user_id, now) as ctx:
        try:
            sent = await follow_up.send(ctx, row, body, sorted_from=sorter.sorted_from(booking_id))
        except BookingProblem as error:
            raise _problem(error) from None
    if sent.status in ("done", "nothing"):
        sorter.forget(booking_id)
    return BookingFollowUpSent(
        booking=bookings.booking_out(sent.row), status=sent.status, detail=sent.detail
    )


@router.post(
    "/bookings/{booking_id}/follow-up/skip",
    response_model=BookingOut,
    summary="Don't ask how it went",
    description=(
        'Closes "How did it go?" for this meeting without sending anything: the Today item '
        "goes. A follow-up that is already in HubSpot stays as it is. " + MINE + " 409 "
        "`meeting_not_past`, `booking_cancelled` or `booking_not_sent`."
    ),
    dependencies=WRITE,
)
async def skip_a_follow_up(
    booking_id: BookingId, request: Request, session: SessionDep, auth: MaybeAuthDep, now: NowDep
) -> BookingOut:
    row = await _mine(session, _me(auth), booking_id)
    try:
        await follow_up.skip(session, row, now)
    except BookingProblem as error:
        raise _problem(error) from None
    follow_up_sorter(request).forget(booking_id)
    return bookings.booking_out(row)
