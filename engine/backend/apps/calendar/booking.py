"""Booking, moving and cancelling a client meeting (PLAN-V35 T6-4's service, choices 42 to 44).

Every way to book calls this: the Assistant's booking card, call prep's free times, a call
note's meeting card and the Calendar tab. A caller builds a `Context` and calls `book`, `move`,
`cancel` or `finish`. Each gives back the `calendar.bookings` row as it is now.

**Book** (`book`), in this order (choice 43):

1. The row is saved first, as "sending", under the caller's **send key**. A second click with
   the same key finds the first row and makes nothing new. A key only ever means one meeting:
   - a send that never reached Outlook (not connected, a sign-in Microsoft refused, Calendar
     off) leaves no row, so the key is free for what the person sends next;
   - a row Outlook refused (`failed`: no invite went) sent again with other details is deleted
     and booked afresh, under a new id for Outlook;
   - a row still on its way (`sending`: it may be in Outlook) sent again with other details is
     refused (`booking_unfinished`), and never booked with the old details.

   And a meeting is booked once, whatever the key (PLAN-V41 T1-6): two tabs, or a card that came
   back after its tab was closed, each have their own. A booking from a call note whose meeting is
   booked or on its way, or with the same guest at the same start, is refused
   (`already_booked`). One Outlook refused makes room: its row goes.
2. **Outlook** makes the event, with the contact as a guest, so the invite comes from the rep.
   The guest's email is read from our HubSpot copy here, at the send, and goes to Microsoft
   only: it is never saved on the booking, never logged and never sent to Claude. The event
   carries the booking's own id (`transactionId`), so however often it is sent Microsoft makes
   one event and sends one invite. No answer from Outlook: the row stays "sending", and sending
   again (the same key, or `finish`) looks in the calendar first and posts only when the event
   isn't there.
3. **HubSpot** gets the meeting, linked to the contact, the company and the deal, through the
   activity writer (a `hubspot_writes` row, the never-twice rule), when "Also log in HubSpot" is
   on. If that fails, the booking stays booked and says so (`hubspot_state`: waiting or failed).
   `finish`, or the same key again, does only HubSpot's half: Outlook is never asked twice.
4. **The pre-read** starts through the core's hook (`core/booked_meetings.py`): Calendar never
   imports Companies. The id the hook answers is kept as `meeting_form_id`.

**Move** and **cancel** change Outlook first (Outlook tells the guest), then HubSpot, the same
way, each under its own key (`last_change_key`): a second click of one changes nothing. A move
asks "How did it go?" afresh, after the new time, and tells the pre-read's project the new time.
One Outlook never confirmed is kept (`pending_change`) until Outlook does, or the meeting is gone
from there: a retry that is refused doesn't show that the first one never landed. A meeting moved in
Outlook itself moves its booking too (`outlook_changes.py`, T2-11). Each of them starts under the
row's lock, so none works from a booking that another one has just changed.

A new meeting, or a move, to a time that has passed is refused, and so is a meeting longer than
8 hours. A booking with a contact and no company takes the contact's own company from our copy,
so HubSpot's half has a company to write on. A contact our copy links to a different company
than the one sent is refused (`contact_not_at_company`); a contact with no company in our copy
is let through, because a thin copy mustn't stop a real booking.

The invite's text is built by code from the title, the place and one fixed line. It never
carries notes. "What it's about" (`about`, PLAN-V41 T2-8) is added to it, and to HubSpot's meeting,
only when the person said so (`about_in_invite`): otherwise it stays inside Contour.

**Online** (PLAN-V41 T2-8; the rules are in `platforms.py`). An online meeting is on Microsoft
Teams, Zoom or Google Meet, and one that names none gets Teams:

- **A Teams link** comes from Outlook, with the event. None came back: the event is read once more.
  Still none, or the account can't make them: the meeting is booked all the same, with `join_url`
  empty, and the screen says so. So is one that Outlook takes only without Teams (`_written`).
- **A Zoom or Google Meet link** is pasted. It goes into Outlook's place and the invite's text, and
  never to HubSpot. So does the link of a call on another service, which is typed as the place.
- **A move** sends the time and the place, never the invite's text. Moved online to Teams, it asks
  for a link. Moved to an office, the meeting keeps the link it had. The change that waits
  (`pending_change`) holds the platform and the link too, so one that was cut off ends the same way.

Words a person reads are plain: no setting, file or command. A link and "What it's about" are never
logged.
"""

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Any, Final, Literal, Self
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking_store as store
from apps.calendar.connect import CalendarOff, NeedsReconnect, NotConnected, Outlook
from apps.calendar.free_times import label
from apps.calendar.microsoft import (
    Attempt,
    Event,
    Guest,
    Microsoft,
    MicrosoftError,
    MicrosoftNotFound,
    MicrosoftRejected,
    MicrosoftUncertain,
    NewEvent,
    cancel_once,
    create_once,
    move_once,
    read_link,
    zone_of,
)
from apps.calendar.platforms import (
    PLACE_SENT,
    OnlineWith,
    Where,
    about_text,
    as_typed,
    kind_said,
    tidy,
    where_for,
    where_it_is,
    where_text,
)
from apps.calendar.platforms import PlaceKind as PlaceKind  # these two also for who imports
from apps.calendar.platforms import place_text as place_text  # them from here
from apps.calendar.tables import ABOUT_MAX_CHARS, Booking
from core.api.models import SafeText, no_default_in_types
from core.apps import AppSpec
from core.booked_meetings import BookedMeeting, tell_projects
from core.config import Settings
from core.hubspot import activities
from core.hubspot.activities import ActivityRequest, MeetingBookIn, MeetingChangeIn
from core.hubspot.client import HubSpot, HubSpotError, HubSpotWritesOff
from core.hubspot.meetings import place_without_links
from core.hubspot.models import HubSpotCompany, HubSpotContact
from core.hubspot.writer import WriteInProgress, WriteOut
from core.scrub import scrub

log = logging.getLogger(__name__)

APP: Final = "calendar"
Source = Literal["assistant", "call_prep", "call_note", "calendar"]
Pause = Callable[[float], Awaitable[None]]

# The invite's fixed line (choice 42: the invite never carries private notes).
INVITE_LINE: Final = "If this time doesn't suit, reply to this invite and we'll find another."
ABOUT_LABEL: Final = "What it's about:"
CANCEL_COMMENT: Final = "This meeting has been cancelled."
LONGEST: Final = timedelta(hours=8)
LINK_WAIT_SECONDS: Final = 1.0  # Teams makes a meeting's link a moment after the meeting (TBC)
PASTED_MAX: Final = 2_000  # a longer one is no link. Plain words say when it is too long to use

# What a person reads.
UNSURE_WORDS: Final = "Outlook didn't answer in time. Send it again: it can't be booked twice."
CHANGE_UNSURE_WORDS: Final = (
    "Outlook didn't answer in time. Send it again: nothing is changed twice."
)
GONE_WORDS: Final = "This meeting isn't in the Outlook calendar any more."
HUBSPOT_WAITING: Final = "Booked in Outlook. HubSpot isn't ready to take the meeting yet."
HUBSPOT_FAILED: Final = "Booked in Outlook, but HubSpot didn't take the meeting. Send it again."
HUBSPOT_NO_COMPANY: Final = "Not logged in HubSpot: the meeting has no HubSpot company."


class BookingProblem(Exception):
    """A booking that can't go ahead. `title` and `detail` are safe to show; `code` is for the
    website."""

    def __init__(self, code: str, title: str, detail: str, status: int = 409) -> None:
        super().__init__(f"{title}: {detail}")
        self.code, self.title, self.detail, self.status = code, title, detail, status


def no_guest_email(name: str | None) -> BookingProblem:
    who = name or "This person"
    return BookingProblem(
        "guest_no_email",
        "No email for the guest",
        f"{who} has no email in HubSpot, so Outlook can't invite them. Add it in HubSpot first.",
    )


def no_such_contact() -> BookingProblem:
    return BookingProblem(
        "contact_not_found",
        "No such person",
        "This person isn't in our copy of HubSpot. Sync HubSpot, then try again.",
        404,
    )


def wrong_company_words(name: str | None, company: str | None) -> str:
    """One sentence, for the card's draft and for the refusal."""
    who, where = name or "This person", company or "this company"
    return (
        f"{who} is with another company in HubSpot, not {where}. Pick someone at {where}, or "
        "change the company."
    )


def contact_not_at_company(name: str | None, company: str | None) -> BookingProblem:
    return BookingProblem(
        "contact_not_at_company",
        "That person isn't at this company",
        wrong_company_words(name, company),
        422,
    )


def still_on_its_way() -> BookingProblem:
    """The key's first booking may be in Outlook already, and this send asks for another
    meeting: it is never booked with the old details, and never booked twice."""
    return BookingProblem(
        "booking_unfinished",
        "The first booking isn't finished",
        "Outlook hasn't confirmed this card's first booking yet, and the details have changed "
        "since. Finish it in Calendar, then move it.",
    )


def already_booked(row: Booking, note_id: str | None) -> BookingProblem:
    """This meeting is booked under another key, or being booked: `row`. A second invite would only
    confuse the client."""
    when = label(row.starts_at, ZoneInfo(zone_of(row.time_zone)))
    if row.status not in store.LIVE:
        words = f"The first booking, for {when}, isn't confirmed yet. Finish it in Calendar."
    elif note_id is not None and row.source_ref == note_id:
        words = f"This call note's meeting is booked for {when}. Move it in Calendar."
    else:
        who = row.contact_name or "this person"
        words = f"You have a meeting with {who} at that time already: {when}."
    return BookingProblem("already_booked", "Already booked", words)


def in_the_past() -> BookingProblem:
    return BookingProblem("in_past", "That time has passed", "Pick a later time.")


def checked(where: Where) -> Where:
    """Where the meeting is, or the refusal when its pasted link can't be used."""
    problem = where.problem
    if problem is None:
        return where
    title = "No link yet" if problem.code == "link_missing" else "That link can't be used"
    raise BookingProblem(problem.code, title, problem.words, 422)


def no_such_booking() -> BookingProblem:
    return BookingProblem(
        "booking_not_found", "No such booking", "This meeting wasn't booked here.", 404
    )


def not_changeable(row: Booking) -> BookingProblem:
    if row.status == "cancelled":
        return BookingProblem(
            "booking_cancelled", "Already cancelled", "This meeting was cancelled."
        )
    return BookingProblem(
        "booking_not_sent",
        "Not booked yet",
        "This meeting isn't in Outlook yet. Send the booking again first.",
    )


class OnlineIn(BaseModel):
    """Where an online meeting is held. Both parts may be left out, so a page opened before
    PLAN-V41 can still book."""

    online_with: OnlineWith | None = Field(
        None,
        description="The platform of an online meeting. With no `place_kind` it means online, and "
        "with any other kind it isn't read. teams: Outlook makes the link. zoom and meet (Google "
        "Meet): their link is pasted, in `join_url`. Left out, an online meeting gets teams, "
        "unless a `place` was typed: then it stays as typed",
    )
    join_url: SafeText | None = Field(
        None,
        max_length=PASTED_MAX,
        description="The pasted link for zoom or meet: it starts with https://. Never read for "
        "teams. Send it with `online_with`",
        examples=["https://zoom.us/j/81234567890"],
    )

    @model_validator(mode="after")
    def _link_has_its_platform(self) -> Self:
        if tidy(self.join_url) is not None and self.online_with is None:
            raise ValueError("a link needs its platform")
        return self


class BookIn(OnlineIn):
    """A meeting to book. The contact, company and deal are HubSpot's ids."""

    model_config = ConfigDict(extra="forbid")

    send_key: str = Field(
        min_length=8,
        max_length=80,
        pattern=r"^[A-Za-z0-9_.:-]+$",
        description="Made by the caller, once a card. The same key again books nothing new",
    )
    source: Source = "calendar"
    source_ref: str | None = Field(
        None, max_length=80, pattern=r"^[A-Za-z0-9_.:-]+$", description="Like the call note's id"
    )
    title: SafeText = Field(min_length=1, max_length=300)
    starts_at: datetime = Field(description="With its time zone")
    ends_at: datetime
    place_kind: PlaceKind = "their_office"
    place: SafeText | None = Field(None, max_length=500, description=PLACE_SENT)
    company_id: str | None = Field(None, max_length=32, pattern=r"^[0-9]+$")
    contact_id: str | None = Field(None, max_length=32, pattern=r"^[0-9]+$")
    deal_id: str | None = Field(None, max_length=32, pattern=r"^[0-9]+$")
    log_to_hubspot: bool | None = Field(
        None, description='"Also log in HubSpot". null: as the Calendar setting says'
    )
    about: SafeText | None = Field(
        None,
        max_length=ABOUT_MAX_CHARS,
        description="\"What it's about\". It stays inside Contour: the brief, the pre-read's draft "
        "and the week's summary. An email address or a phone number in it is left out",
    )
    about_in_invite: bool = Field(
        False,
        description="\"Add it to the invite\": then it is in the invite's text, and in HubSpot's "
        "meeting. Off, or left out, the client never sees it",
        json_schema_extra=no_default_in_types,
    )

    @model_validator(mode="after")
    def _a_platform_means_online(self) -> Self:
        if "place_kind" not in self.model_fields_set and self.online_with is not None:
            self.place_kind = "online"
        return self

    @model_validator(mode="after")
    def _checked(self) -> "BookIn":
        if self.starts_at.tzinfo is None or self.ends_at.tzinfo is None:
            raise ValueError("the times need their time zone")
        if self.ends_at <= self.starts_at:
            raise ValueError("a meeting ends after it starts")
        if self.ends_at - self.starts_at > LONGEST:
            raise ValueError("a meeting is at most 8 hours long")
        return self


class MoveIn(OnlineIn):
    model_config = ConfigDict(extra="forbid")

    change_key: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_.:-]+$")
    starts_at: datetime = Field(description="With its time zone")
    ends_at: datetime
    place_kind: PlaceKind | None = Field(
        None,
        description="null: the place stays, with its platform and its link. A platform "
        "(`online_with`) with no `place_kind` means online",
    )
    place: SafeText | None = Field(None, max_length=500, description=PLACE_SENT)

    @model_validator(mode="after")
    def _checked(self) -> "MoveIn":
        if self.starts_at.tzinfo is None or self.ends_at.tzinfo is None:
            raise ValueError("the times need their time zone")
        if self.ends_at <= self.starts_at:
            raise ValueError("a meeting ends after it starts")
        if self.ends_at - self.starts_at > LONGEST:
            raise ValueError("a meeting is at most 8 hours long")
        return self


class CancelIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    change_key: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_.:-]+$")


@dataclass
class Context:
    """What one booking call works with. `hubspot` is None while HubSpot isn't connected. `app`
    and `specs` are for the pre-read's hook (`request.app` and `request.app.state.apps`): left
    out, no pre-read starts. `pause` waits between HubSpot's looks (tests give one that
    doesn't)."""

    session: AsyncSession
    settings: Settings
    outlook: Outlook
    hubspot: HubSpot | None
    user_id: uuid.UUID
    now: datetime
    app: FastAPI | None = None
    specs: Sequence[AppSpec] = ()
    pause: Pause = asyncio.sleep


def invite_text(
    title: str,
    place_kind: str,
    place: str | None,
    *,
    online_with: str | None = None,
    join_url: str | None = None,
    about: str | None = None,
) -> str:
    """The invite's text: the title, where, and one fixed line. Built by code only. `about` is
    given only when the person adds "What it's about" to the invite, and `join_url` only for
    Outlook's copy."""
    gap = "\n" if "\n" in (about or "") else " "
    lines = [
        title.strip(),
        where_text(place_kind, place, online_with, join_url),
        f"{ABOUT_LABEL}{gap}{about}" if about else "",
        INVITE_LINE,
    ]
    return "\n\n".join(line for line in lines if line)


def hubspot_place(row: Booking) -> str | None:
    """The place as HubSpot has it: with no link, because everyone there reads it."""
    return place_text(row.place_kind, place_without_links(row.place), row.online_with)


def _text_of(row: Booking, *, link: bool) -> str:
    """The booking's invite text. `link`: with the links to join it, for Outlook only. One typed in
    "What it's about" stays out of HubSpot too."""
    about = row.about if row.about_in_invite else None
    return invite_text(
        row.title,
        row.place_kind,
        row.place if link else place_without_links(row.place),
        online_with=row.online_with,
        join_url=row.join_url if link else None,
        about=about if link or about is None else scrub(about),
    )


async def _guest(
    session: AsyncSession, contact_id: str | None, company_id: str | None = None
) -> tuple[Guest | None, str | None, str | None]:
    """The guest, from our HubSpot copy, their name and their own company. The email stays in
    this call. With a `company_id` (a new booking's), a contact our copy links to another
    company is refused. One with no company in our copy passes."""
    if contact_id is None:
        return None, None, None
    row = (
        await session.execute(
            select(
                HubSpotContact.name, HubSpotContact.email, HubSpotContact.hubspot_company_id
            ).where(HubSpotContact.hubspot_id == contact_id)
        )
    ).first()
    if row is None:
        raise no_such_contact()
    name, email, own_company = row
    if company_id and own_company and own_company != company_id:
        raise contact_not_at_company(name, await _company_name(session, company_id))
    if not email or "@" not in email:
        raise no_guest_email(name)
    return Guest(email=email.strip(), name=name), name, own_company


async def _company_name(session: AsyncSession, company_id: str | None) -> str | None:
    if company_id is None:
        return None
    found: str | None = await session.scalar(
        select(HubSpotCompany.name).where(HubSpotCompany.hubspot_id == company_id)
    )
    return found


def _new_event(row: Booking, guest: Guest | None, *, teams: bool) -> NewEvent:
    return NewEvent(
        transaction_id=str(row.id),
        title=row.title,
        start=row.starts_at,
        end=row.ends_at,
        body=_text_of(row, link=True),
        place=place_text(row.place_kind, row.place, row.online_with, row.join_url),
        guests=(guest,) if guest is not None else (),
        teams=teams,
    )


def _words(error: Exception) -> str:
    if isinstance(error, MicrosoftError):
        return f"{error.title}. {error.detail}"
    if isinstance(error, NeedsReconnect):
        return "Outlook needs reconnecting. Connect your Outlook calendar again."
    if isinstance(error, NotConnected):
        return "Connect your Outlook calendar first."
    return "Calendar isn't set up yet."


# --- Book ---------------------------------------------------------------------------------------


UNSENT: Final = ("sending", "failed")  # saved here, and not known to be in Outlook


def same_details(row: Booking, body: BookIn) -> bool:
    """Whether this send asks for the meeting the row already holds: the same time, title,
    place and people, on the same platform with the same link, about the same. A company left out
    matches (the row took the contact's own). So does a platform left out, when the row has none: it
    was saved before online meetings had one."""
    where = where_for(body.place_kind, body.place, body.online_with, body.join_url)
    about = about_text(body.about)
    unnamed = row.online_with is None and body.online_with is None
    return (
        row.starts_at == body.starts_at.astimezone(UTC)
        and row.ends_at == body.ends_at.astimezone(UTC)
        and row.title == body.title.strip()
        and row.place_kind == where.kind
        and row.place == where.place
        and (row.online_with == where.online_with or unnamed)
        and row.join_url == where.join_url
        and row.about == about
        and row.about_in_invite == (body.about_in_invite and about is not None)
        and row.hubspot_contact_id == body.contact_id
        and body.company_id in (None, row.hubspot_company_id)
        and row.hubspot_deal_id == body.deal_id
    )


async def book(ctx: Context, body: BookIn) -> Booking:
    """Books the meeting: Outlook, then HubSpot, then the pre-read. Gives the booking as it is
    now: `status` is booked, or sending (Outlook didn't answer: send again). Raises
    `BookingProblem` (plain words), `CalendarOff`, `NotConnected`, `NeedsReconnect`, or a
    `MicrosoftError` when Outlook refused: then nothing is booked."""
    session = ctx.session
    where = where_for(body.place_kind, body.place, body.online_with, body.join_url)
    row = await store.by_send_key(session, ctx.user_id, body.send_key)
    if row is None or row.status in UNSENT:
        checked(where)  # before the row of a refused send makes room for this one
    if row is not None and row.status == "failed" and not same_details(row, body):
        # Outlook refused the first send, so no invite went. Other details are another
        # meeting: the refused row goes, and this one starts afresh (a new id for Outlook).
        await store.drop(session, row)
        await session.commit()
        row = None
    if row is not None:
        return await _again(ctx, row, body)
    guest, contact_name, own_company = await _guest(session, body.contact_id, body.company_id)
    await ctx.outlook.token(session, ctx.settings, ctx.user_id, ctx.now)  # connected, or it raises
    if body.starts_at <= ctx.now:
        raise in_the_past()
    company_id = body.company_id or own_company
    logging_on = (
        body.log_to_hubspot
        if body.log_to_hubspot is not None
        else ctx.settings.calendar_log_to_hubspot
    )
    about = about_text(body.about)
    time_zone = await ctx.outlook.time_zone(session, ctx.user_id)
    company_name = await _company_name(session, company_id)
    await _only_once(
        ctx, body.send_key, body.source, body.source_ref, body.contact_id, body.starts_at
    )
    new_id = uuid.uuid4()
    row = await store.add(
        session,
        id=new_id,
        user_id=ctx.user_id,
        source=body.source,
        source_ref=body.source_ref,
        send_key=body.send_key,
        status="sending",
        title=body.title.strip(),
        starts_at=body.starts_at.astimezone(UTC),
        ends_at=body.ends_at.astimezone(UTC),
        time_zone=time_zone,
        place_kind=where.kind,
        place=where.place,
        online_with=where.online_with,
        join_url=where.join_url,
        about=about,
        about_in_invite=body.about_in_invite and about is not None,
        hubspot_company_id=company_id,
        hubspot_deal_id=body.deal_id,
        hubspot_contact_id=body.contact_id,
        company_name=company_name,
        contact_name=contact_name,
        hubspot_state="waiting" if logging_on and company_id else "off",
        created_at=ctx.now,
        updated_at=ctx.now,
    )
    await session.commit()
    if row.id != new_id:  # another click with this key got there first: its row
        return await _again(ctx, row, body)
    return await _send(ctx, row, guest, fresh=True)


async def _only_once(
    ctx: Context,
    send_key: str,
    source: str,
    source_ref: str | None,
    contact_id: str | None,
    starts_at: datetime,
) -> None:
    """Refuses a meeting this person has booked, or is booking, under another key. One that Outlook
    refused makes room: no invite went from it. The caller commits next, which lets this person's
    next booking in."""
    note_id = source_ref if source == "call_note" else None
    await store.take_turns(ctx.session, ctx.user_id)
    others = await store.same_meeting(
        ctx.session,
        ctx.user_id,
        ctx.now,
        send_key=send_key,
        note_id=note_id,
        contact_id=contact_id,
        starts_at=starts_at.astimezone(UTC),
    )
    stands = next((row for row in others if row.status != "failed"), None)
    if stands is not None:
        await ctx.session.commit()  # nothing was changed: the turn is over
        raise already_booked(stands, note_id)
    for refused in others:
        await store.drop(ctx.session, refused)


async def _again(ctx: Context, row: Booking, body: BookIn) -> Booking:
    """The same send key again. Booked before: only what is missing is done. Not in Outlook
    yet: the same meeting is sent again (it looks first); another meeting is refused."""
    if row.status not in UNSENT:
        return await _after_outlook(ctx, row)
    if not same_details(row, body):
        raise still_on_its_way()
    return await send_again(ctx, row)


async def send_again(ctx: Context, row: Booking) -> Booking:
    """Outlook's half once more, for a row that isn't known to be in Outlook (`sending` or
    `failed`), exactly as it was saved. The guest's email is read again from our copy. One that
    Outlook refused is on its way from here, so no other card books the meeting meanwhile."""
    guest, _, _ = await _guest(ctx.session, row.hubspot_contact_id)
    await ctx.outlook.token(ctx.session, ctx.settings, ctx.user_id, ctx.now)  # connected?
    before = row.status
    if before == "failed":
        await _only_once(
            ctx, row.send_key, row.source, row.source_ref, row.hubspot_contact_id, row.starts_at
        )
        if await store.get(ctx.session, row.id) is None:  # another card took its place meanwhile
            await ctx.session.commit()
            raise no_such_booking()
        await _save(ctx, row, status="sending")
    return await _send(ctx, row, guest, fresh=False, before=before)


async def _send(
    ctx: Context, row: Booking, guest: Guest | None, *, fresh: bool, before: str = "sending"
) -> Booking:
    """Makes the event in Outlook, then what follows. `fresh`: the row was made by this call,
    so nothing can be in Outlook yet. Otherwise an earlier send may have landed: the calendar
    is looked at first, and the event is posted only when it isn't there. `before`: how the row
    stood, for a send that never starts."""
    session = ctx.session
    where = where_it_is(row)
    teams = await _asks_for_a_link(ctx, where)
    new = _new_event(row, guest, teams=teams)
    attempt = Attempt()

    async def make(client: Microsoft, access: str) -> Event:
        async def write(asks: bool) -> Event:
            this = replace(new, teams=asks)
            return await create_once(client, access, this, look_first=not fresh, attempt=attempt)

        return await _written(ctx, client, access, write, teams=teams)

    try:
        event = await ctx.outlook.change(session, ctx.settings, ctx.user_id, ctx.now, make)
    except MicrosoftUncertain:
        await _save(ctx, row, status="sending", error=UNSURE_WORDS)
        log.warning("calendar_booking_unsure", extra={"booking_id": str(row.id)})
        return row
    except (CalendarOff, NotConnected, NeedsReconnect) as error:
        # The sign-in was refused before Outlook took anything. A row this call made is
        # deleted, so the same key books whatever the person sends next (the card opens again
        # for this refusal). A row that may be in Outlook from an earlier send is kept.
        if fresh and not attempt.unsure:
            await store.drop(session, row)
            await session.commit()
        else:
            status = "sending" if attempt.unsure else before
            await _save(ctx, row, status=status, error=_words(error))
        raise
    except MicrosoftError as error:
        await _save(ctx, row, status="failed", error=_words(error))
        raise
    await _save(
        ctx,
        row,
        status="booked",
        outlook_event_id=event.id,
        outlook_link=event.link,
        join_url=_link_of(row, where, event),
        error=None,
    )
    log.info("calendar_booked", extra={"booking_id": str(row.id), "source": row.source})
    return await _after_outlook(ctx, row)


async def _asks_for_a_link(ctx: Context, where: Where) -> bool:
    """Whether Outlook is asked for a Teams link: the meeting is on Teams with none yet, and the
    account can make them, as far as we know. One that can't is booked without asking, because
    Outlook could refuse the whole meeting."""
    return where.wants_teams_link and await ctx.outlook.makes_teams(ctx.session, ctx.user_id)


async def _written(
    ctx: Context,
    client: Microsoft,
    access: str,
    write: Callable[[bool], Awaitable[Event]],
    *,
    teams: bool,
) -> Event:
    """What Outlook made of a booking or a move. `write` sends it, told whether to ask for a Teams
    link, and lands once however often it is called.

    Refused while asking for one, nothing was made or changed, and it may be only about Teams (an
    account that lost it today). The meeting matters more than its link, so it is sent once more
    without. No link came with it: it is read once more, a moment later."""
    if not teams:
        return await write(False)
    try:
        event = await write(True)
    except MicrosoftRejected:
        return await write(False)
    if event.join_url is not None:
        return event
    await ctx.pause(LINK_WAIT_SECONDS)
    return await read_link(client, access, event)


def _link_of(row: Booking, where: Where, event: Event) -> str | None:
    """The link to join it from now on: the one it had, or the one Outlook made. A Teams meeting
    with none still stands, and the log counts it."""
    if not where.wants_teams_link:
        return where.join_url
    if event.join_url is None:
        log.warning("calendar_no_teams_link", extra={"booking_id": str(row.id)})
    return event.join_url


async def _save(ctx: Context, row: Booking, **values: Any) -> None:
    for name, value in values.items():
        setattr(row, name, value)
    row.updated_at = ctx.now
    await ctx.session.commit()


async def _after_outlook(ctx: Context, row: Booking, *, changed: bool = False) -> Booking:
    """What follows Outlook, each part only while it is missing: HubSpot's half, then the
    pre-read. The projects are told again when the meeting changed (`changed`: it moved or was
    cancelled) or when its HubSpot meeting arrived after the pre-read had started."""
    had_meeting = row.hubspot_meeting_id is not None
    if row.status in store.LIVE or row.status == "cancelled":
        await _hubspot_half(ctx, row)
    arrived = not had_meeting and row.hubspot_meeting_id is not None
    missing = row.status in store.LIVE and (row.meeting_form_id is None or arrived)
    if changed or missing:
        await _pre_read(ctx, row)
    return row


# --- HubSpot's half -------------------------------------------------------------------------------


def _meeting_id(out: WriteOut, step: str) -> str | None:
    for item in out.steps:
        if item.step == step and item.status == "done":
            return item.hubspot_id
    return None


def not_taken(out: WriteOut, otherwise: str) -> str:
    """Why HubSpot didn't take a write, in words for the screen: the step's own. `out.error` starts
    with the step's name ("book: ..."), which is for the log."""
    for step in out.steps:
        if step.status not in ("done", "skipped") and step.detail:
            return step.detail
    return out.error or otherwise


async def _write(ctx: Context, hubspot: HubSpot, request: ActivityRequest) -> WriteOut:
    """One activity write: previewed, then applied. A subject written before gives its write
    back, so nothing is written twice."""
    out = await activities.preview_activity(ctx.session, hubspot, request)
    if out.status == "done":
        return out
    return await activities.apply_activity(ctx.session, hubspot, out.id, pause=ctx.pause)


async def _hubspot_half(ctx: Context, row: Booking) -> None:
    """Puts the booking in HubSpot as it is now: the meeting, then its move or its cancel. It
    never raises: what went wrong is kept on the row (`hubspot_state`, `error`), and running it
    again does only what is missing."""
    if row.hubspot_state in ("off", "done"):
        return
    company, sent = row.hubspot_company_id, row.last_change_key
    if company is None:
        await _save(ctx, row, hubspot_state="off", error=HUBSPOT_NO_COMPANY)
        return
    hubspot = ctx.hubspot
    if hubspot is None:
        await _save(ctx, row, hubspot_state="waiting", error=HUBSPOT_WAITING)
        return
    owner = await activities.owner_of(ctx.session, row.user_id)
    base: dict[str, Any] = {
        "app": APP,
        "company_id": company,
        "contact_id": row.hubspot_contact_id,
        "deal_id": row.hubspot_deal_id,
        "owner_id": owner,
    }
    try:
        if row.hubspot_meeting_id is None:
            if row.status == "cancelled":  # never reached HubSpot, and now there is nothing to add
                await _save(ctx, row, hubspot_state="off")
                return
            request = ActivityRequest(
                **base,
                subject=f"booking:{row.id}",
                book=MeetingBookIn(
                    title=row.title,
                    start=row.starts_at,
                    end=row.ends_at,
                    place=hubspot_place(row),
                    body=_text_of(row, link=False),
                ),
            )
            out = await _write(ctx, hubspot, request)
            meeting_id = _meeting_id(out, activities.BOOK)
            if meeting_id is None:
                await _save(
                    ctx,
                    row,
                    hubspot_state="failed",
                    hubspot_write_id=out.id,
                    error=not_taken(out, HUBSPOT_FAILED),
                )
                return
            await _save(ctx, row, hubspot_meeting_id=meeting_id, hubspot_write_id=out.id)
        if row.status in ("moved", "cancelled") and row.last_change_key:
            kind: Literal["move", "cancel"] = "cancel" if row.status == "cancelled" else "move"
            change = MeetingChangeIn(
                meeting_id=row.hubspot_meeting_id or "",
                kind=kind,
                start=row.starts_at if kind == "move" else None,
                end=row.ends_at if kind == "move" else None,
                place=hubspot_place(row) if kind == "move" else None,
            )
            request = ActivityRequest(
                **base, subject=f"booking:{row.id}:{kind}:{row.last_change_key}", change=change
            )
            out = await _write(ctx, hubspot, request)
            if _meeting_id(out, kind) is None:
                await _save(ctx, row, hubspot_state="failed", error=not_taken(out, HUBSPOT_FAILED))
                return
    except (HubSpotWritesOff, WriteInProgress):
        await _save(ctx, row, hubspot_state="waiting", error=HUBSPOT_WAITING)
        return
    except HubSpotError as error:
        await ctx.session.rollback()
        await _save(ctx, row, hubspot_state="failed", error=f"{error.title}. {error.detail}")
        return
    except Exception as error:  # the booking stands whatever HubSpot's half did
        await ctx.session.rollback()
        log.warning(
            "calendar_hubspot_half_failed",
            extra={"booking_id": str(row.id), "error": type(error).__name__},
        )
        await _save(ctx, row, hubspot_state="failed", error=HUBSPOT_FAILED)
        return
    await store.get(ctx.session, row.id, lock=True)  # `row`, as it is now
    if row.last_change_key == sent:
        await _save(ctx, row, hubspot_state="done", error=None)
    else:  # it moved in Outlook while HubSpot was written: that move still waits for Finish
        await ctx.session.commit()


async def _pre_read(ctx: Context, row: Booking) -> None:
    """Tells the other projects what happened (Companies starts the pre-read, unless it was
    cancelled). Never raises."""
    if ctx.app is None or not ctx.specs or row.user_id is None:
        return
    booked = BookedMeeting(
        booking_id=row.id,
        user_id=row.user_id,
        title=row.title,
        starts_at=row.starts_at,
        ends_at=row.ends_at,
        place_kind=row.place_kind,
        place=row.place,
        company_id=row.hubspot_company_id,
        company_name=row.company_name,
        contact_id=row.hubspot_contact_id,
        deal_id=row.hubspot_deal_id,
        hubspot_meeting_id=row.hubspot_meeting_id,
        form_id=row.meeting_form_id,
        what=store.CONFIRMED[row.status],
        online_with=row.online_with,
    )
    form_id = await tell_projects(ctx.app, ctx.session, ctx.specs, booked)
    if form_id is not None and form_id != row.meeting_form_id:
        await _save(ctx, row, meeting_form_id=form_id)


# --- Move, cancel, finish -------------------------------------------------------------------------


async def _mine(ctx: Context, booking_id: uuid.UUID, *, lock: bool = False) -> Booking:
    row = await store.get(ctx.session, booking_id, lock=lock)
    if row is None or row.user_id != ctx.user_id:
        raise no_such_booking()
    return row


def moving_to(row: Booking, body: MoveIn, kind: PlaceKind | None) -> Where:
    """Where the meeting is once it has moved. With no new place it stays where it is."""
    if kind is None:
        return where_it_is(row)
    return where_for(kind, body.place, body.online_with, body.join_url, was=row)


async def move(ctx: Context, booking_id: uuid.UUID, body: MoveIn) -> Booking:
    """Moves the meeting: Outlook first (it tells the guest), then HubSpot. The same
    `change_key` again changes nothing. Raises as `book` does."""
    row = await _mine(ctx, booking_id, lock=True)
    if row.last_change_key == body.change_key:
        return await _after_outlook(ctx, row)
    if row.status not in store.LIVE or not row.outlook_event_id:
        raise not_changeable(row)
    start, end = body.starts_at.astimezone(UTC), body.ends_at.astimezone(UTC)
    # The same move on its way before (Outlook never answered): look before sending again.
    before = (row.pending_change or {}).get("key") == body.change_key
    if start <= ctx.now and not before:
        raise in_the_past()
    kind = kind_said(body.place_kind, body.online_with)
    where = checked(moving_to(row, body, kind))
    asked = as_typed(where)  # a finish asks for it again
    pending = {
        "key": body.change_key,
        "kind": "move",
        "starts_at": start.isoformat(),
        "ends_at": end.isoformat(),
        "place_kind": None if kind is None else asked.kind,  # None: it stays, for a finish too
        "place": asked.place,
        "online_with": asked.online_with,
        "join_url": asked.join_url,
    }
    await _save(ctx, row, pending_change=pending)
    event_id = row.outlook_event_id
    teams = kind is not None and await _asks_for_a_link(ctx, where)
    shown = (
        place_text(where.kind, where.place, where.online_with, where.join_url)
        if kind is not None
        else None
    )

    async def change(client: Microsoft, access: str) -> Event:
        async def write(asks: bool) -> Event:
            return await move_once(
                client, access, event_id, start, end, shown, teams=asks, look_first=before
            )

        return await _written(ctx, client, access, write, teams=teams)

    try:
        event = await ctx.outlook.change(ctx.session, ctx.settings, ctx.user_id, ctx.now, change)
    except MicrosoftUncertain:
        await _save(ctx, row, error=CHANGE_UNSURE_WORDS)
        return row
    except MicrosoftNotFound:
        await _save(ctx, row, pending_change=None, error=GONE_WORDS)
        raise
    except (MicrosoftError, CalendarOff, NotConnected, NeedsReconnect) as error:
        await _save(ctx, row, pending_change=pending if before else None, error=_words(error))
        raise
    await _save(
        ctx,
        row,
        status="moved",
        starts_at=start,
        ends_at=end,
        place_kind=where.kind,
        place=where.place,
        online_with=where.online_with,
        join_url=_link_of(row, where, event),
        pending_change=None,
        last_change_key=body.change_key,
        hubspot_state="off" if row.hubspot_state == "off" else "waiting",
        # "How did it go?" is asked afresh, once the new time has been.
        follow_up="done" if row.follow_up == "done" else "none",
        error=None,
    )
    log.info("calendar_moved", extra={"booking_id": str(row.id)})
    return await _after_outlook(ctx, row, changed=True)


async def cancel(ctx: Context, booking_id: uuid.UUID, body: CancelIn) -> Booking:
    """Cancels the meeting: Outlook first (it tells the guest, once), then HubSpot's meeting is
    marked cancelled. The same `change_key` again changes nothing."""
    row = await _mine(ctx, booking_id, lock=True)
    if row.last_change_key == body.change_key or row.status == "cancelled":
        return await _after_outlook(ctx, row)
    if row.status not in store.LIVE or not row.outlook_event_id:
        raise not_changeable(row)
    before = (row.pending_change or {}).get("key") == body.change_key
    pending = {"key": body.change_key, "kind": "cancel"}
    await _save(ctx, row, pending_change=pending)
    event_id = row.outlook_event_id

    async def change(client: Microsoft, access: str) -> None:
        await cancel_once(client, access, event_id, CANCEL_COMMENT)

    try:
        await ctx.outlook.change(ctx.session, ctx.settings, ctx.user_id, ctx.now, change)
    except MicrosoftUncertain:
        await _save(ctx, row, error=CHANGE_UNSURE_WORDS)
        return row
    except (MicrosoftError, CalendarOff, NotConnected, NeedsReconnect) as error:
        await _save(ctx, row, pending_change=pending if before else None, error=_words(error))
        raise
    await _save(
        ctx,
        row,
        status="cancelled",
        cancelled_at=ctx.now,
        pending_change=None,
        last_change_key=body.change_key,
        hubspot_state="off" if row.hubspot_state == "off" else "waiting",
        error=None,
    )
    log.info("calendar_cancelled", extra={"booking_id": str(row.id)})
    return await _after_outlook(ctx, row, changed=True)


async def finish(ctx: Context, booking_id: uuid.UUID) -> Booking:
    """Finishes a booking left half-way, doing only what is missing: Outlook's half when
    Outlook never answered (it looks first, so there is never a second invite), a move or a
    cancel that was on its way, then HubSpot's half and the pre-read. The person's kept events go
    even when only HubSpot's half is missing: what Outlook has was in doubt."""
    row = await _mine(ctx, booking_id)
    ctx.outlook.kept.drop(ctx.user_id)
    if row.status in UNSENT:
        return await send_again(ctx, row)
    pending = row.pending_change or {}
    key = pending.get("key")
    if isinstance(key, str) and pending.get("kind") == "cancel":
        return await cancel(ctx, booking_id, CancelIn(change_key=key))
    if isinstance(key, str) and pending.get("kind") == "move":
        return await move(ctx, booking_id, _as_asked(row, key, pending))
    return await _after_outlook(ctx, row)


def _as_asked(row: Booking, key: str, pending: dict[str, Any]) -> MoveIn:
    """The move that was cut off, as the person asked for it."""
    place_kind, place = pending.get("place_kind"), pending.get("place")
    if "online_with" not in pending and (place_kind, place) == (row.place_kind, row.place):
        place_kind = None  # saved before PLAN-V41, which wrote the old place for one that stays
    platform = pending.get("online_with") if place_kind is not None else None
    return MoveIn(
        change_key=key,
        starts_at=datetime.fromisoformat(pending["starts_at"]),
        ends_at=datetime.fromisoformat(pending["ends_at"]),
        place_kind=place_kind,
        place=place,
        online_with=platform,
        join_url=pending.get("join_url") if platform else None,  # a link needs its platform
    )
