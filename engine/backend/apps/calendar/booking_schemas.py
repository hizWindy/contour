"""What the booking routes send and take (PLAN-V35 T6-4, T6-7 and T6-8).

The guest's email is in one answer only: the booking card's draft, read from our HubSpot copy
on the server for the person about to send the invite. It is never taken from the browser, and
never in a booking, a list, a brief or a follow-up. Private notes have no field in a booking, so
an invite can't carry them. "What it's about" (PLAN-V41 T2-8) is the person's own words for the
meeting: it is in the invite only when they said so (`about_in_invite`).

A booking's link to join is in these answers because they are only ever for the person who booked.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from apps.calendar.booking import BookIn, CancelIn, MoveIn, OnlineIn, PlaceKind, Source
from apps.calendar.platforms import PLACE_SENT, OnlineWith, WarningCode
from apps.calendar.schemas import Clash, ConnectionState
from apps.calendar.tables import ABOUT_MAX_CHARS
from core.api.models import OutModel, SafeText, no_default_in_types, optional_in_types
from core.hubspot.activities import TaskKind

BookingStatus = Literal["sending", "booked", "moved", "cancelled", "failed"]
BookingHubSpotState = Literal["off", "waiting", "done", "failed"]
BookingFollowUpState = Literal["none", "asked", "done", "skipped"]
BookingWhen = Literal["upcoming", "past", "all"]
HUBSPOT_ID = r"^[0-9]+$"
KEY = r"^[A-Za-z0-9_.:-]+$"
MINUTES_MIN, MINUTES_MAX = 15, 480
WORDS_MAX = 120  # a day or a time as said
NAME_MAX = 240
FOLLOW_UP_MAX_CHARS = 6_000  # as a call note (`notes_max_chars`' default)
FOLLOW_UP_TASKS_MAX = 10
SUBJECT_MAX = 200
NEXT_STEP_MAX = 300


class BookingCompany(OutModel):
    id: str = Field(description="The company in HubSpot")
    name: str | None = Field(description="Its name, from our copy")


class BookingContact(OutModel):
    """The guest, by name. Never their email."""

    id: str = Field(description="The contact in HubSpot")
    name: str | None


class BookingOut(OutModel):
    """One meeting booked here, as it stands."""

    # Added with PLAN-V41 T2-8: the API always sends them; the website's types leave them optional.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types(
            "online_with", "join_url", "link_missing", "about", "about_in_invite"
        )
    )

    id: uuid.UUID
    status: BookingStatus = Field(
        description=(
            "sending: saved here, and Outlook hasn't confirmed the event (finish it). booked. "
            "moved: booked, at a later-chosen time. cancelled. failed: Outlook refused it, so "
            "no invite went (finish sends it again)"
        )
    )
    source: Source = Field(description="Where it was booked from")
    source_ref: str | None = Field(
        description=(
            "What it was booked from, when the caller said: the call note's id for a "
            "`call_note` booking. A note card reads it to show its meeting as booked on "
            "every device"
        )
    )
    title: str
    starts_at: datetime = Field(description="UTC")
    ends_at: datetime = Field(description="UTC")
    time_zone: str = Field(
        description="The zone it was booked in", examples=["Australia/Melbourne"]
    )
    when_label: str = Field(
        description="The start in that zone, ready to show", examples=["Tue 8 Dec, 10:00 am"]
    )
    place_kind: PlaceKind
    place: str | None = Field(
        description="The address, or a few words, as typed. For an online meeting show the "
        "platform's name first (`online_with`): this is null, or the words typed beside it"
    )
    online_with: OnlineWith | None = Field(
        None,
        description=(
            "An online meeting's platform: teams (Microsoft Teams), zoom or meet (Google Meet). "
            "null: it isn't online, or it named none, like a call on another service, which has "
            "only its link (`join_url`). A meeting that moved from online to an "
            "office keeps its platform and its link, because Outlook can't take a link off: "
            "`place_kind` says where it is now"
        ),
    )
    join_url: str | None = Field(
        None,
        description=(
            "The link to join it, https only. Show Join while `place_kind` is online. Only the "
            "person who booked ever gets it"
        ),
        examples=["https://teams.microsoft.com/l/meetup-join/19%3ameeting"],
    )
    link_missing: bool = Field(
        False,
        description=(
            'It is booked on Microsoft Teams, and Outlook gave no link. Say "Booked, but Outlook '
            'gave no Teams link." with Open in Outlook (`outlook_link`), where the person can add '
            "one"
        ),
        json_schema_extra=no_default_in_types,
    )
    about: str | None = Field(
        None,
        description="\"What it's about\", in the person's own words, on one or more lines",
    )
    about_in_invite: bool = Field(
        False,
        description=(
            "Those words are in the invite, so the client has them. false: only the team sees them"
        ),
        json_schema_extra=no_default_in_types,
    )
    company: BookingCompany | None
    contact: BookingContact | None
    deal_id: str | None = Field(description="The deal in HubSpot, if it has one")
    outlook_link: str | None = Field(
        description="The event's own page in Outlook on the web: an https address on one of "
        "Outlook's own hosts, else null"
    )
    hubspot_state: BookingHubSpotState = Field(
        description=(
            "Its copy in HubSpot. off: not logged there. waiting: still to be written. done. "
            "failed: HubSpot didn't take it (finish sends only that half again)"
        )
    )
    hubspot_meeting_id: str | None
    meeting_form_id: uuid.UUID | None = Field(description="Its pre-read, once one has started")
    follow_up: BookingFollowUpState = Field(
        description='"How did it go?": none (not asked), asked, done, or skipped'
    )
    needs_finish: bool = Field(
        description=(
            "Something is half-done: Outlook never answered, a move or a cancel is on its way, "
            "or HubSpot's half is missing. `POST /bookings/{id}/finish` does only what is "
            "missing, and never sends a second invite"
        )
    )
    error: str | None = Field(description="What went wrong last, in plain words")
    cancelled_at: datetime | None
    created_at: datetime


class BookingIn(BookIn):
    """A meeting to book, as the booking card sends it. The guest is a contact's id: their
    email is read from our copy of HubSpot on the server, and there is no field for one here.
    There is no field for notes either, so the invite can't carry any."""


class BookingMoveIn(MoveIn):
    """The new time for a booking, and the new place when it changes: for an online one with its
    platform, and its link for Zoom or Google Meet. A move never changes the invite's text, so it
    has no "What it's about"."""


class BookingCancelIn(CancelIn):
    """A cancel, under its own key: the same key again cancels nothing more."""


class BookingPage(OutModel):
    items: list[BookingOut]
    total: int = Field(description="How many match, on every page")
    limit: int
    offset: int


# --- The booking card's draft -------------------------------------------------------------------


class BookingDraftIn(OnlineIn):
    """Who, when and where, as the card knows them so far. Every part may be left out: the
    draft says what is still missing. The time is either exact (`starts_at`, like a free time
    that was clicked) or as it was said (`day` and `time`), which code reads in my own time
    zone."""

    model_config = ConfigDict(extra="forbid")

    company_id: str | None = Field(None, max_length=32, pattern=HUBSPOT_ID)
    contact_id: str | None = Field(None, max_length=32, pattern=HUBSPOT_ID)
    who: SafeText | None = Field(
        None,
        max_length=NAME_MAX,
        description="The person's name as said, when there is no `contact_id`: looked up among "
        "the company's people in our copy of HubSpot",
        examples=["Jo Sample"],
    )
    deal_id: str | None = Field(None, max_length=32, pattern=HUBSPOT_ID)
    starts_at: AwareDatetime | None = Field(
        None, description="The exact start, with its time zone. It wins over `day` and `time`"
    )
    day: SafeText | None = Field(
        None,
        max_length=WORDS_MAX,
        description='The day as said, in a simple form: "today", "tomorrow", "this tuesday", '
        '"next tuesday", "8 december", or 2026-12-08',
        examples=["next tuesday"],
    )
    time: SafeText | None = Field(
        None,
        max_length=WORDS_MAX,
        description='The time of day. A zero-padded 24-hour HH:MM, like "06:30" or "14:00" '
        "(what a time box sends), is the exact time on the clock. Anything else is the time "
        'as said: "10", "10am", "2:30 pm" or "noon", where with no am or pm 7 to 11 is the '
        "morning and 1 to 6 the afternoon",
        examples=["10:00"],
    )
    said_at: AwareDatetime | None = Field(
        None,
        description='When the day was said, like a call\'s time: "tuesday" counts from that '
        "day. Left out: now",
    )
    minutes: int | None = Field(
        None, ge=MINUTES_MIN, le=MINUTES_MAX, description="Left out: the Calendar setting"
    )
    place_kind: PlaceKind | None = Field(
        None,
        description="Left out: online when a platform is named (`online_with`), else their office. "
        "A move starts from where it is",
    )
    place: SafeText | None = Field(None, max_length=500, description=PLACE_SENT)
    title: SafeText | None = Field(None, max_length=300, description="Left out: code writes one")
    about: SafeText | None = Field(
        None,
        max_length=ABOUT_MAX_CHARS,
        description='"What it\'s about", so the invite can be shown with it. A move never reads '
        "it: the draft gives the booking's own",
    )
    about_in_invite: bool = Field(
        False,
        description='"Add it to the invite"',
        json_schema_extra=no_default_in_types,
    )
    booking_id: uuid.UUID | None = Field(
        None,
        description="A move: my booking this draft changes. Its people, place and title are "
        "kept unless sent",
    )


class BookingDraftContact(OutModel):
    """A person the invite can go to. `email` is from our copy of HubSpot, for the person about
    to send the invite to see: it is never sent back by the browser."""

    id: str
    name: str
    job_title: str | None
    email: str | None = Field(description="null: HubSpot has no email for them")
    has_email: bool


class BookingDraftDeal(OutModel):
    id: str
    name: str


class BookingDraftProblem(OutModel):
    code: str = Field(
        description=(
            "calendar_off, outlook_not_connected, outlook_reconnect, booking_not_found, "
            "booking_cancelled, booking_not_sent, contact_not_found, contact_unclear, "
            "contact_not_at_company, guest_no_email, "
            "day_missing, day_unreadable, time_missing, time_unreadable, in_past, "
            "link_missing (zoom or meet with no link pasted), link_unreadable (what was pasted "
            "isn't a whole https link, or is too long for an invite) or link_too_long (a move to a "
            "call on another service, whose link the move can't carry)"
        ),
        examples=["guest_no_email"],
    )
    words: str = Field(description="What to do about it, in plain words")


class BookingDraftWarning(OutModel):
    """Something to know before Book it, for a quiet line. It never stops the booking."""

    code: WarningCode = Field(
        description=(
            "teams_not_allowed: my account can't make Teams meetings. link_not_its_own: the "
            "pasted link isn't on Zoom's or Google Meet's own site. link_kept: the meeting moves, "
            "and its old link stays in Outlook or in the invite. contact_left_out: an email "
            'address or a phone number in "What it\'s about" is left out'
        )
    )
    words: str = Field(description="The line to show, in plain words")


class BookingDraftOut(OutModel):
    """The booking card, checked by code: who, when, where, the title and the invite's text.
    Nothing is saved or sent, and Outlook isn't asked."""

    # Added with PLAN-V41 T2-8: the API always sends them; the website's types leave them optional.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types(
            "warnings", "teams_ok", "online_with", "join_url", "about", "about_in_invite"
        )
    )

    ready: bool = Field(
        description="Nothing stops Book it. A clash never does: `POST /calendar/clash` says it"
    )
    problems: list[BookingDraftProblem] = Field(description="What stops Book it, if anything")
    warnings: list[BookingDraftWarning] = Field(
        default_factory=list,
        description="What to know before Book it, each a quiet line. None of them stops it",
        json_schema_extra=no_default_in_types,
    )
    teams_ok: bool | None = Field(
        None,
        description="As on `GET /calendar/connection`: false when my Outlook account can't make "
        "Teams meetings, null when that isn't known yet",
    )
    state: ConnectionState = Field(
        description="My Outlook calendar, as our own record of the connection has it: anything "
        "but connected means nothing can be booked yet"
    )
    time_zone: str = Field(description="My own, from Outlook, else Melbourne's")
    company: BookingCompany | None
    contact: BookingDraftContact | None = Field(description="The guest, when one is chosen")
    contact_choices: list[BookingDraftContact] = Field(
        description="The people to pick from (at most 5) when the name said fits none or more "
        "than one, or when nobody was named"
    )
    deal: BookingDraftDeal | None = Field(
        description="The deal the meeting is linked to: the one sent, else the company's only "
        "open deal"
    )
    starts_at: datetime | None = Field(description="UTC. null: the day or the time is missing")
    ends_at: datetime | None
    minutes: int
    when_label: str | None = Field(examples=["Tue 8 Dec, 10:00 am"])
    place_kind: PlaceKind
    place: str | None = Field(
        description="Where it will be, to send back as it is. A call on another service is `other` "
        "with its link, as it was typed"
    )
    online_with: OnlineWith | None = Field(
        None,
        description="The platform this books on, filled in with teams for an online meeting that "
        "names none. null for any other place, and for an online one whose place was typed. A move "
        "starts from the booking's own",
    )
    join_url: str | None = Field(
        None,
        description="The link this books with: the pasted one, tidied, or the one a move keeps. "
        "null for a new Teams meeting: Outlook makes its link when it is booked",
    )
    about: str | None = Field(
        None,
        description='"What it\'s about" as it will be kept, with any email address or phone '
        "number left out. A move has the booking's own, and can't change it",
    )
    about_in_invite: bool = Field(False, json_schema_extra=no_default_in_types)
    title: str
    invite_text: str = Field(
        description="The invite's text, as the guest will read it: the title, where (with the "
        'platform, and the pasted link), "What it\'s about" only with `about_in_invite`, and one '
        "fixed line. Built by code: never notes. Outlook adds a Teams link itself. A move doesn't "
        "send it: the guest keeps the text they have"
    )
    clashes: list[Clash] = Field(
        description="Always empty: ask `POST /calendar/clash`. It stays so a page opened before "
        "this changed still works"
    )
    outside_hours: bool = Field(description="The time is outside the working day")
    in_past: bool
    log_to_hubspot: bool = Field(description='"Also log in HubSpot", as the setting has it')


# --- Ready before the meeting (T6-7) ------------------------------------------------------------


class BookingBriefPerson(OutModel):
    name: str
    job_title: str | None


class BookingBriefTalk(OutModel):
    """The last contact with the company, from our copy of HubSpot."""

    kind: Literal["call", "meeting"]
    at: datetime
    by: str | None = Field(description="Who at Contour, when our copy knows")
    title: str | None
    outcome: str | None
    said: str | None = Field(
        description="What was said, cut short, with emails and phone numbers left out"
    )


class BookingBriefDeal(OutModel):
    id: str
    name: str
    stage: str | None
    amount_aud: Decimal | None
    close_date: date | None
    next_step: str | None


class BookingBriefNews(OutModel):
    words: str = Field(description="One big move, in plain words")
    on: date | None = Field(description="The day it happened, when known")
    found_at: datetime


class BookingBriefOut(OutModel):
    """The brief for a booked client meeting, built by code from saved data only: no AI and no
    HubSpot request."""

    booking: BookingOut = Field(
        description="The meeting itself, with what it's about, its platform and its link to join"
    )
    starts_in_minutes: int | None = Field(description="null once it has started")
    who: list[BookingBriefPerson] = Field(description="Who is coming from the client")
    last_contact: BookingBriefTalk | None
    deal: BookingBriefDeal | None
    news: list[BookingBriefNews] = Field(
        description="Big moves at the company since the last contact (or the last 31 days)"
    )
    news_since: datetime
    meeting_form_id: uuid.UUID | None = Field(description="The pre-read to open, if one started")
    line: str = Field(description="The brief in one line, as Today shows it")


# --- Followed up after (T6-8) -------------------------------------------------------------------

FollowUpWent = Literal["held", "no_show"]


class BookingFollowUpIn(BaseModel):
    """What the rep says or types when asked "How did it go?"."""

    model_config = ConfigDict(extra="forbid")

    text: SafeText = Field(min_length=1, max_length=FOLLOW_UP_MAX_CHARS)
    source: Literal["mic", "typed"] = "typed"


class BookingFollowUpTask(BaseModel):
    subject: SafeText = Field(min_length=1, max_length=SUBJECT_MAX)
    due: date
    due_words: str = Field("", max_length=WORDS_MAX, description="The rep's own words for when")
    kind: TaskKind = "todo"


class BookingFollowUpCard(OutModel):
    """The answer, sorted into one card for the rep to check. Nothing is saved or sent yet."""

    booking_id: uuid.UUID
    went: FollowUpWent = Field(description="held, or no_show: the client didn't come")
    notes: str = Field(description="What happened, in a few plain lines")
    tasks: list[BookingFollowUpTask]
    next_step: str | None = Field(description="The deal's next step, in a few words, if said")
    unsure: str | None = Field(description="One plain sentence when something needs a look")
    sorted_by: Literal["ai", "person"] = Field(
        description="person: the AI is off or couldn't sort it, so the notes are the rep's own "
        "words and the rest is added by hand"
    )


class BookingFollowUpSend(BaseModel):
    """The card as the rep confirmed it."""

    model_config = ConfigDict(extra="forbid")

    went: FollowUpWent = "held"
    notes: SafeText = Field("", max_length=FOLLOW_UP_MAX_CHARS)
    tasks: list[BookingFollowUpTask] = Field(default_factory=list, max_length=FOLLOW_UP_TASKS_MAX)
    next_step: SafeText | None = Field(None, max_length=NEXT_STEP_MAX)


class BookingFollowUpSent(OutModel):
    booking: BookingOut
    status: Literal["done", "partial", "failed", "waiting", "nothing"] = Field(
        description=(
            "done: HubSpot has it, and the Today item is gone. partial or failed: send it "
            "again, and only what is missing is written. waiting: HubSpot isn't taking writes "
            "yet. nothing: the meeting isn't in HubSpot and has no company, so the follow-up "
            "was only closed here"
        )
    )
    detail: str | None = Field(description="What went wrong, in plain words")
