""" "Meeting with Jo at Northwind, Tuesday 10, at their office" (PLAN-V35 T6-4, choices 42 to
44): the Assistant's `book_meeting`, `move_meeting` and `cancel_meeting`, typed or said on any
page.

The Assistant only fills the review card. **Nothing here books, moves or cancels a meeting:**
the card is the only confirm, and the website then calls Calendar's own routes (the draft, then
book, move or cancel). Calendar is another project, so what the card needs from it comes through
core's hooks, and nothing here imports it:

- `core/own_bookings.py`: whether this person can book now, and their own upcoming bookings;
- `core/person_zone.py`: their own time zone, from their Outlook calendar (choice 44).

**What the card carries** (`AssistantCommand.booking`), named as Calendar's draft takes it:

- **Who:** the company and the person, found as a call finds them (`find_company_and_person`),
  as HubSpot ids. The guest's email is never read here: Calendar's draft reads it from our copy.
- **When:** the day and the time as said, read by `core/said_when.py` in the person's own time
  zone. Code never picks a day or a time: "next Tuesday morning" gives the day and no time, and
  the card asks for the time.
- **The length and the place,** when said, and an online meeting's platform (PLAN-V41 T2-9):
  Teams, Zoom or Google Meet. Another app, or a phone call, is the place as said, so Calendar
  gives it no Teams link.
- **What it's about** (PLAN-V41 T2-9), for a meeting to book, in the rep's own words. What was heard
  and fits no part, like "morning" for a time, comes beside it (`unplaced`): the card adds it
  under what "What it's about" holds, so nothing is lost.
- **Which booking,** for a move or a cancel: the person's own upcoming booking with the company
  named. Several, or none: the card says so and lists the choices. Code never picks between
  two, and never takes one the words didn't name.

**Said to the booking form** ("Speak it", `is_booking`, PLAN-V41 T2-9) it is always one meeting to
book. The form may hold the other parts already, so a part that wasn't said is null, and no line
asks for it. When Claude read another action all the same, the words come back whole in
`unplaced`. "Book it" and "send it" fill in nothing: the form's own button books.

**When it can't book** (no "Book meetings in Outlook" tick, Calendar off, Outlook not connected
or needing a new sign-in), the card says so in plain words and carries nothing else.

No name of a company, a person or a meeting goes to a log line here.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, time
from typing import Final, cast, get_args
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.assistant_find import (
    NO_COMPANY,
    Context,
    clean_line,
    day_words,
    find_company,
    find_company_and_person,
    on_screen,
)
from apps.companies.assistant_form import CommandAnswer
from apps.companies.assistant_schemas import (
    AssistantAction,
    AssistantBooking,
    AssistantBookingHit,
    AssistantBookingState,
    AssistantCommand,
    AssistantCompany,
    AssistantPerson,
    AssistantPlace,
    AssistantPlatform,
)
from apps.companies.meeting_form import BOOKED_ON
from apps.companies.notes import MELBOURNE
from apps.companies.tables import ABOUT_MAX_CHARS
from core import demo
from core.api.access import can_feature, feature_not_allowed
from core.apps import AppSpec
from core.auth import users
from core.own_bookings import FAILED_WORDS, OwnBooking, can_book, desk_of, upcoming
from core.person_zone import zone_for
from core.said_when import Unreadable, clock_text, meeting_day, moment, read_time, read_when

BOOK: Final = "calendar.book"  # the "Book meetings in Outlook" tick
ACTIONS: Final[tuple[AssistantAction, ...]] = ("book_meeting", "move_meeting", "cancel_meeting")
MOST_CHOICES: Final = 5  # the most bookings the card lists
POOL: Final = 50  # the most of a person's upcoming bookings looked through
MINUTES_MIN, MINUTES_MAX = 15, 480  # a meeting's length, as Calendar's draft takes it
SAID_CHARS: Final = 120
PLACE_CHARS: Final = 300
UNSURE_MAX: Final = 600  # every line together, as on the other cards
PLACES: Final = frozenset(get_args(AssistantPlace))
VERBS: Final = {"move_meeting": "move", "cancel_meeting": "cancel"}

# --- The words (PLAN-V15 "Words for errors": what happened, then what to do) ---------------------

NOT_LOADED: Final = "Calendar isn't part of this Contour, so a meeting can't be booked from here."
NO_SIGN_IN: Final = (
    "Sign-in is off on this computer, so Contour can't tell whose calendar it is. Book from "
    "the live site."
)
NO_GUEST: Final = "Nobody was named. Pick who to invite."
PICK_DAY_AND_TIME: Final = "Pick the day and the time."
PICK_DAY: Final = "Pick the day."
PICK_TIME: Final = "Pick the time."
PICK_NEW_TIME: Final = "Pick the new day or time."
TIME_UNREAD: Final = "Pick the time: it couldn't be read."
IN_PAST: Final = "That time has passed. Pick a later one."
NO_BOOKINGS: Final = (
    "You have no upcoming meetings booked here. A meeting made in Outlook or HubSpot is changed "
    "there."
)
ONLY_FILLS: Final = (
    "Speaking only fills in the form. Press Book it to send the invite, or Cancel to close it."
)
PLACE_WORDS: Final = {
    "their_office": "at their office",
    "our_office": "at our office",
    "online": "online",
}
# A platform's name among the place's words is the platform, never a place.
PLATFORM_SAID: Final[dict[str, AssistantPlatform]] = {
    "teams": "teams",
    "microsoft teams": "teams",
    "zoom": "zoom",
    "meet": "meet",
    "google meet": "meet",
}
# The actions whose parts are a meeting's own. Any other one said to the booking form is a misread.
A_MEETING: Final = ("book_meeting", "move_meeting")


def day_unread(why: str) -> str:
    return f"Pick the day: {why}."


def not_in_hubspot_yet(name: str) -> str:
    return f"{name} isn't in HubSpot yet, so there is nobody to invite. Add it to HubSpot first."


def none_with(name: str, *, others: bool) -> str:
    words = f"You have no upcoming meeting with {name} booked here."
    return f"{words} Pick one of your other meetings." if others else words


def pick_one(verb: str) -> str:
    return f"Pick the meeting to {verb}."


def several(count: int, name: str | None, verb: str) -> str:
    whose = f" with {name}" if name else ""
    return f"You have {count} upcoming meetings{whose} booked here. {pick_one(verb)}"


def none_then(whose: str, when: str, verb: str) -> str:
    """'No upcoming meeting with Northwind booked here is on Thu 5 Nov at 2:00 pm. Pick...'"""
    return f"No upcoming meeting{whose} booked here is {when}. {pick_one(verb)}"


def clock_words(at: time) -> str:
    """'2:00 pm'."""
    return f"{at.hour % 12 or 12}:{at.minute:02d} {'am' if at.hour < 12 else 'pm'}"


def joined(*parts: str | None) -> str | None:
    """The unsure lines, the first ones first, in one short paragraph."""
    text = " ".join(part for part in parts if part)
    return text[:UNSURE_MAX] if text else None


# --- Who may, and whether they can now -----------------------------------------------------------


def specs_of(ctx: Context) -> list[AppSpec]:
    """The projects this backend has loaded, less one the demo site hides now: a command is a
    person's request, so Calendar books nothing from here while it is hidden."""
    return list(demo.shown_apps(ctx.app)) if ctx.app is not None else []


def may_book(ctx: Context) -> bool:
    """This person is signed in with the "Book meetings in Outlook" tick, and a loaded project
    books meetings. Whether their Outlook is connected is asked when they book."""
    return (
        ctx.auth is not None and can_feature(ctx.auth, BOOK) and desk_of(specs_of(ctx)) is not None
    )


def part(
    state: AssistantBookingState,
    zone: ZoneInfo = MELBOURNE,
    *,
    company_id: str | None = None,
    contact_id: str | None = None,
    who: str | None = None,
    said: "Said | None" = None,
    minutes: int | None = None,
    place_kind: AssistantPlace | None = None,
    place: str | None = None,
    online_with: AssistantPlatform | None = None,
    about: str | None = None,
    unplaced: str | None = None,
    found: AssistantBookingHit | None = None,
    choices: Sequence[AssistantBookingHit] = (),
) -> AssistantBooking:
    day = said.day if said is not None else None
    at = said.at if said is not None else None
    return AssistantBooking(
        state=state,
        company_id=company_id,
        contact_id=contact_id,
        who=who,
        day=day,
        day_words=said.day_words if said is not None else "",
        time=clock_text(at) if at is not None else None,
        time_words=said.time_words if said is not None else "",
        starts_at=moment(day, at, zone) if day is not None and at is not None else None,
        time_zone=zone.key,
        minutes=minutes,
        place_kind=place_kind,
        place=place,
        online_with=online_with,
        about=about,
        unplaced=unplaced,
        found=found,
        choices=list(choices),
    )


def card(
    action: AssistantAction,
    read_back: str,
    booking: AssistantBooking,
    *,
    company: AssistantCompany | None = None,
    person: AssistantPerson | None = None,
    unsure: str | None = None,
) -> AssistantCommand:
    return AssistantCommand(
        action=action,
        read_back=read_back,
        company=company,
        person=person,
        meeting=None,
        note_text=None,
        task=None,
        email=None,
        open=None,
        change=None,
        unsure=unsure,
        booking=booking,
    )


def stopped(action: AssistantAction, state: AssistantBookingState, words: str) -> AssistantCommand:
    """Nothing can be booked now: the card says why, and carries nothing else."""
    return card(action, words, part(state))


# --- The day, the time, the length and the place, as said ---------------------------------------


@dataclass(frozen=True)
class Said:
    """The day and the time the words say, read by code. A part that wasn't said is None with
    no reason; one that was said but can't be used is None with why."""

    said_on: date  # today in the person's own time zone
    day: date | None
    day_words: str
    day_why: str | None  # why the day that was said can't be used
    at: time | None
    time_words: str
    time_unread: bool  # a time was given that code can't read

    @property
    def no_day(self) -> bool:
        return self.day is None and self.day_why is None

    @property
    def no_time(self) -> bool:
        return self.at is None and not self.time_unread


def said_when(answer: CommandAnswer, said_on: date) -> Said:
    """`said_on`: today in the person's own time zone, so "Thursday" counts from their day. A
    meeting's day is never moved: one that has passed, or only a month, is no day, with why."""
    day: date | None = None
    day_why: str | None = None
    try:
        found = read_when(answer.when, said_on)
    except Unreadable:
        day_why = "it couldn't be read"
    else:
        if found is not None:
            day, day_why = meeting_day(found, said_on)
    at: time | None = None
    time_unread = False
    try:
        at = read_time(answer.time)
    except Unreadable:
        time_unread = True
    return Said(
        said_on=said_on,
        day=day,
        day_words=clean_line(answer.when_said, SAID_CHARS),
        day_why=day_why,
        at=at,
        time_words=clean_line(answer.time_said, SAID_CHARS),
        time_unread=time_unread,
    )


def length_of(answer: CommandAnswer) -> int | None:
    """The length said, when it is one a meeting can have."""
    return answer.minutes if MINUTES_MIN <= answer.minutes <= MINUTES_MAX else None


def place_of(answer: CommandAnswer) -> tuple[AssistantPlace | None, str | None]:
    """Where, when it was said. An address or another place comes with its words; with no words
    it is as if no place was said. A platform means online (PLAN-V41 T2-9), and another app or "by
    phone" comes as the place's words."""
    words = place_words(answer)
    if answer.place in ("their_office", "our_office"):
        return answer.place, None
    if answer.place == "other" and words is not None:
        return "other", words
    if platform_said(answer) is not None:
        return "online", None
    return ("online", words) if answer.place == "online" else (None, None)


def platform_said(answer: CommandAnswer) -> AssistantPlatform | None:
    """Which of the three platforms was said, if one was."""
    if answer.online_with != "unknown":
        return answer.online_with
    return PLATFORM_SAID.get(" ".join(answer.place_said.casefold().split()))


def place_words(answer: CommandAnswer) -> str | None:
    """The place's own words, when they say more than a platform's name."""
    words = clean_line(answer.place_said, PLACE_CHARS)
    return words if words and words.casefold() not in PLATFORM_SAID else None


def about_words(text: str) -> str | None:
    """Words for "What it's about", on one or more lines, as the other parts are tidied. Calendar
    takes an email address or a phone number out again, and keeps as many letters."""
    lines = [clean_line(line, ABOUT_MAX_CHARS) for line in text.splitlines()]
    return "\n".join(line for line in lines if line)[:ABOUT_MAX_CHARS].rstrip() or None


def unplaced_words(answer: CommandAnswer, said: Said, whole: str) -> str | None:
    """What was heard and fits no part of the booking, a line each, like "Time: morning". When
    Claude read another action, its parts were never meant for a meeting: the `whole` words come."""
    if answer.action not in A_MEETING:
        return about_words(whole)
    place_kind, place = place_of(answer)
    platform = platform_said(answer)
    day = said.day_words or (answer.when if said.day_why else "")
    at = said.time_words or (answer.time if said.time_unread else "")
    unread = {
        "Day": day if said.day is None else "",
        "Time": at if said.at is None else "",
        "Length": f"{answer.minutes} minutes"
        if answer.minutes > 0 and length_of(answer) is None
        else "",
        "Place": (place_words(answer) or "") if place is None else "",
        "Platform": BOOKED_ON[platform] if platform is not None and place_kind != "online" else "",
    }
    lines = [f"{part}: {words}" for part, words in unread.items() if words.strip()]
    return about_words("\n".join([*lines, answer.subject, answer.body]))


def when_words(said: Said, *, lead: str) -> str:
    """' on Thu 5 Nov at 2:00 pm' for a booking (`lead` "on"), ' to Thu 5 Nov' for a move."""
    day = day_words(said.day, said.said_on) if said.day is not None else None
    at = clock_words(said.at) if said.at is not None else None
    if day and at:
        return f" {lead} {day} at {at}"
    if day:
        return f" {lead} {day}"
    if at:
        return f" at {at}" if lead == "on" else f" {lead} {at}"
    return ""


def extra_words(
    minutes: int | None,
    place_kind: AssistantPlace | None,
    place: str | None,
    online_with: AssistantPlatform | None = None,
) -> str:
    """', at their office, for 30 minutes', or ', on Microsoft Teams'."""
    extras = []
    if place_kind == "other" and place:
        extras.append(f"at {place}")
    elif online_with is not None:
        extras.append(f"on {BOOKED_ON[online_with]}")
    elif place_kind == "online" and place:
        extras.append(f"online, {place}")
    elif place_kind is not None and place_kind in PLACE_WORDS:
        extras.append(PLACE_WORDS[place_kind])
    if minutes is not None:
        extras.append(f"for {minutes} minutes")
    return "".join(f", {extra}" for extra in extras)


def time_lines(
    said: Said, starts_at: datetime | None, now: datetime, *, missing: str | None
) -> str | None:
    """What still needs a pick: a day or a time that was said but couldn't be used, a time that
    has passed, or `missing` when a part wasn't said at all."""
    return joined(
        day_unread(said.day_why) if said.day_why else None,
        TIME_UNREAD if said.time_unread else None,
        IN_PAST if starts_at is not None and starts_at <= now else None,
        missing,
    )


# --- The three cards -----------------------------------------------------------------------------


async def booking_command(
    session: AsyncSession, answer: CommandAnswer, ctx: Context, claude: str | None
) -> AssistantCommand:
    """The review card for a meeting to book, move or cancel (see the module text). It reads
    our copy, and Calendar's own tables through core's hooks: nothing is written or sent."""
    action: AssistantAction = "book_meeting" if ctx.is_booking else answer.action
    if not can_feature(ctx.auth, BOOK):
        asker = await users.platform_admin_name(session)
        refused = feature_not_allowed(BOOK, asker)
        return stopped(action, "no_access", refused.detail or refused.title)
    specs = specs_of(ctx)
    if desk_of(specs) is None:
        return stopped(action, "off", NOT_LOADED)
    if ctx.auth is None:
        return stopped(action, "off", NO_SIGN_IN)
    user_id = ctx.auth.user.id
    able = await can_book(session, specs, ctx.settings, user_id)
    if able is None:  # pragma: no cover - a project with the hook was just found
        return stopped(action, "off", NOT_LOADED)
    if able.state != "connected":
        return stopped(action, able.state, able.words or FAILED_WORDS)
    zone = await zone_for(session, specs, user_id)
    if ctx.is_booking and answer.action in ("send", "cancel"):
        return card(action, "Book a meeting.", part("connected", zone), unsure=ONLY_FILLS)
    said = said_when(answer, ctx.now.astimezone(zone).date())
    if action == "book_meeting":
        return await book(session, answer, ctx, claude, zone, said)
    return await change(session, answer, ctx, claude, zone, said, specs, user_id)


def hubspot_id(company: AssistantCompany) -> str | None:
    """The company's HubSpot id, when one company is found and it is in HubSpot."""
    hit = company.found
    return hit.key if hit is not None and hit.source == "hubspot" else None


def missing_for_a_booking(said: Said, *, on_form: bool = False) -> str | None:
    """Which of the day and the time weren't said at all. Code never picks one. The booking form
    may hold them already (`on_form`), so it asks only when there were words for one, like
    "morning"."""
    no_day = said.no_day and (not on_form or said.day_words != "")
    no_time = said.no_time and (not on_form or said.time_words != "")
    if no_day and no_time:
        return PICK_DAY_AND_TIME
    if no_day:
        return PICK_DAY
    return PICK_TIME if no_time else None


async def book(
    session: AsyncSession,
    answer: CommandAnswer,
    ctx: Context,
    claude: str | None,
    zone: ZoneInfo,
    said: Said,
) -> AssistantCommand:
    """A new meeting: who, when, how long, where and what about, as far as the words say. Said to
    the booking form, a part that wasn't said isn't asked for: the form may hold it already."""
    company, company_line, person, person_line = await find_company_and_person(
        session, answer.company, answer.person, ctx
    )
    hit = company.found
    company_id = hubspot_id(company)
    if ctx.is_booking and not company.heard:
        company_id = None  # the form's own company (`on_page`): it only helps to find the person
    elif hit is not None and company_id is None:  # a lead has no people to invite yet
        company_line = not_in_hubspot_yet(hit.name)
    elif hit is None and not person.heard and not company_line:
        company_line = NO_COMPANY
    if company_id is not None and not person.heard and not ctx.is_booking:
        person_line = NO_GUEST
    minutes = length_of(answer)
    place_kind, place = place_of(answer)
    online_with = platform_said(answer) if place_kind == "online" else None
    contact = person.found
    booking = part(
        "connected",
        zone,
        company_id=company_id,
        contact_id=contact.id if contact is not None else None,
        who=None if contact is not None else (person.heard or None),
        said=said,
        minutes=minutes,
        place_kind=place_kind,
        place=place,
        online_with=online_with,
        about=about_words(answer.about),
        unplaced=unplaced_words(answer, said, ctx.said),
    )
    who = contact.name if contact is not None else person.heard
    where = hit.name if hit is not None else company.heard
    with_whom = " at ".join(name for name in (who, where) if name)
    read_back = (
        f"Book a meeting{f' with {with_whom}' if with_whom else ''}"
        f"{when_words(said, lead='on')}{extra_words(minutes, place_kind, place, online_with)}."
    )
    missing = missing_for_a_booking(said, on_form=ctx.is_booking)
    lines = time_lines(said, booking.starts_at, ctx.now, missing=missing)
    return card(
        "book_meeting",
        read_back,
        booking,
        company=company,
        person=person,
        unsure=joined(company_line, person_line, lines, claude),
    )


def hit_of(booking: OwnBooking) -> AssistantBookingHit:
    kind = booking.place_kind if booking.place_kind in PLACES else "other"
    return AssistantBookingHit(
        id=booking.id,
        title=booking.title,
        starts_at=booking.starts_at,
        ends_at=booking.ends_at,
        time_zone=booking.time_zone,
        when_label=booking.when_label,
        place_kind=cast(AssistantPlace, kind),
        place=booking.place,
        company_id=booking.company_id,
        company_name=booking.company_name,
        contact_id=booking.contact_id,
        contact_name=booking.contact_name,
    )


def meeting_words(booking: OwnBooking) -> str:
    """'the meeting with Northwind on Tue 8 Dec, 10:00 am'."""
    name = booking.company_name or booking.contact_name
    what = f"the meeting with {name}" if name else f"the meeting '{booking.title}'"
    return f"{what} on {booking.when_label}"


def on_the_day(booking: OwnBooking, day: date, zone: ZoneInfo) -> bool:
    return booking.starts_at.astimezone(zone).date() == day


def at_the_time(booking: OwnBooking, at: time, zone: ZoneInfo) -> bool:
    local = booking.starts_at.astimezone(zone)
    return (local.hour, local.minute) == (at.hour, at.minute)


async def change(
    session: AsyncSession,
    answer: CommandAnswer,
    ctx: Context,
    claude: str | None,
    zone: ZoneInfo,
    said: Said,
    specs: Sequence[AppSpec],
    user_id: uuid.UUID,
) -> AssistantCommand:
    """A move or a cancel: which of the person's own upcoming bookings the words mean.

    With a company found, its bookings; with none, all of the person's. For a cancel, a day or
    a time that was said narrows them (for a move they are the new day and time). One booking
    is taken only when the words named it: by a company code is sure of, or by its day or
    time. Otherwise the card lists the bookings and asks."""
    action = answer.action
    verb = VERBS[action]
    screen = await on_screen(session, ctx)
    company, _ = await find_company(session, answer.company, screen.company, ctx)
    company_id = hubspot_id(company)
    name = company.found.name if company.found is not None and company_id is not None else None
    pool = await upcoming(session, specs, user_id, ctx.now, company_id=company_id, limit=POOL)
    if pool is None:
        return stopped(action, "failed", FAILED_WORDS)
    others: list[OwnBooking] = []
    if company_id is not None and not pool:  # none with this company: the person's other ones
        others = await upcoming(session, specs, user_id, ctx.now, limit=MOST_CHOICES) or []

    by_day = said.day if action == "cancel_meeting" else None
    by_time = said.at if action == "cancel_meeting" else None
    fits = pool
    if by_day is not None:
        fits = [booking for booking in fits if on_the_day(booking, by_day, zone)]
    if by_time is not None:
        fits = [booking for booking in fits if at_the_time(booking, by_time, zone)]
    told = (company_id is not None and company.level == "sure") or bool(by_day or by_time)

    found: OwnBooking | None = None
    choices: list[OwnBooking] = []
    line: str | None = None
    whose = f" with {name}" if name else ""
    if not pool:
        line = none_with(name, others=bool(others)) if name else NO_BOOKINGS
        choices = others
    elif not fits:  # a cancel named a day or a time that none of them is on
        when = when_words(Said(said.said_on, by_day, "", None, by_time, "", False), lead="on")
        line = none_then(whose, when.strip(), verb)
        choices = pool
    elif len(fits) == 1 and told:
        found = fits[0]
    elif len(fits) == 1:  # the only one, but the words didn't name it
        line = pick_one(verb)
        choices = fits
    else:
        line = several(len(fits), name, verb)
        choices = fits

    minutes = length_of(answer) if action == "move_meeting" else None
    place_kind, place = place_of(answer) if action == "move_meeting" else (None, None)
    online_with = platform_said(answer) if place_kind == "online" else None
    booking = part(
        "connected",
        zone,
        company_id=company_id,
        said=said,
        minutes=minutes,
        place_kind=place_kind,
        place=place,
        online_with=online_with,
        found=hit_of(found) if found is not None else None,
        choices=[hit_of(choice) for choice in choices[:MOST_CHOICES]],
    )
    which = meeting_words(found) if found is not None else f"a meeting{whose}"
    lines: str | None = None
    if action == "move_meeting":
        extras = extra_words(minutes, place_kind, place, online_with)
        read_back = f"Move {which}{when_words(said, lead='to')}{extras}."
        # Nothing new was said, and there is a meeting to move: the card asks for the new time.
        nothing_new = said.no_day and said.no_time and minutes is None and place_kind is None
        lines = time_lines(
            said,
            booking.starts_at,
            ctx.now,
            missing=PICK_NEW_TIME if nothing_new and pool else None,
        )
    else:
        read_back = f"Cancel {which}."
    return card(action, read_back, booking, company=company, unsure=joined(line, lines, claude))
