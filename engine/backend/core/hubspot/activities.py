"""Writing activities to HubSpot (PLAN-V17 T1-5): a call, field changes, follow-up tasks and a note,
on one company, each written once only. The note can also go on a meeting (T1-9, the pre-read's
copy): see 6.

It is the Lead Finder's writer (`writer.py`) for activities, built on the same parts, not copies:
the one open write per subject, the claim (two clicks can't both write), the step log,
`note_html`, `choice_code`, `refresh_copy` and the `core.hubspot_writes` table. A project asks
with an `ActivityRequest`. The rep's HubSpot owner id comes from `owner_of` (T1-4: the account's
link to a HubSpot owner, or None, and HubSpot then shows the call as unassigned).

1. **Preview** (`preview_activity`): one open write per subject, as `preview_write` does. It reads
   the company now and says, for each field, what HubSpot has and what would be written. Not
   written, with the reason: a field HubSpot doesn't have, a value its pick list doesn't offer
   (a pick list takes HubSpot's code), a date that isn't YYYY-MM-DD, a number that isn't one, and
   the value HubSpot has already. Any other value is written, even over one HubSpot has (choice
   4: the rep sees the old and the new value, and confirms). `changed_since` says HubSpot's value
   isn't what the rep saw (`seen`; None means the rep saw the field empty). The request is kept
   in the plan, so the write sends exactly what was previewed. It works while writing is off.
2. **Write** (`apply_activity`), after a person confirms: `call`, `fields`, `task:1`, `task:2`
   ..., `note`, `book`, `move`, `cancel` or `outcome`, `meeting`, in that order, each saved as
   it lands.
   A failed step never stops the
   others (each record is separate), and the write's status comes from all of them. Applying a
   partial or uncertain write again redoes only the steps that aren't done. The note is the
   rep's: it carries the owner, as the call and the tasks do.
   - The fields: the company is read again right before writing. A field is written only while
     HubSpot still has the value the preview showed and the rep saw. Otherwise it is held: not
     written, named in the step's `held`, and its plan entry shows HubSpot's value now. The
     rest go in one change. A change that timed out is checked by reading the company: a change
     sent twice can't double anything.
3. **Never twice.** A create that timed out may have landed, so it is never sent again blind.
   The writer looks for it 3 times over about 30 seconds (search lags): by the exact
   `hs_timestamp` it sent, the owner, and a call's title or a task's subject. Only a record
   linked to this write's company counts: every task due on one day has the same time, so the
   rep's task for another company could match. One found: done. None, or more than one:
   "uncertain", until a person says whether it is in HubSpot (`resolve_step`). Only "it isn't"
   makes it sendable again. A look HubSpot doesn't answer (the search or the links) isn't an
   answer: it looks again.
4. **A write cut off part way** stays "writing". Every save keeps its claim fresh, so one not
   kept for 5 minutes (TBC) has stopped (the backend stopped). The save right before a send
   names the step on its way (`sending` in the plan), and the save of its answer clears it. The
   next `apply_activity` or `resolve_step` takes the write over: the create that was on its way
   may be in HubSpot, so it is "uncertain" and the look-first rule applies to it, even when it
   had failed before (a retry). The fields and the meeting read HubSpot before they send, so
   they are just run again (`RUN_AGAIN`). A row saved before the plan kept `sending`: the first
   step it didn't record is "uncertain". An apply stopped by a cancel (the backend shutting
   down) or an error settles its write at once, the same way.
5. **Our copy at once:** a call that lands goes into `core.hubspot_calls` and moves the company's
   `last_activity` (PLAN-V18), and changed fields refresh the company and its offices, so "Last
   talk", the Companies list's order and the company are right before the next sync. A failure
   there is logged and never fails the write. (A meeting's notes in our copy catch up at the
   next meetings refresh: the change moves the meeting's modified date.)
6. **The note on a meeting** (`meeting`, T1-9, choice 9): only for a request with a note and a
   `meeting_id`, and only while the switch `meeting_note_on_meeting` is on at the preview (off
   by default; the preview says what it will do). The note's text goes at the end of the
   meeting's `hs_internal_meeting_notes`, after an empty line. What is there is kept byte for
   byte (HubSpot keeps rich text), and no other field of the meeting is ever sent: never
   `hs_meeting_body` or the location, which the client sees. It reads the meeting first: notes
   that already hold the note's text (as plain text, spaces squeezed) are done, and nothing is
   sent, so running it again never adds it twice. A change that timed out is checked the same
   way: there is done; not there is failed, and sending it again is safe (it reads first). A
   switch turned off since the preview: skipped, and nothing is sent. A meeting not in HubSpot:
   failed, and the note on the company still counts. HubSpot doesn't document a note linked to
   a meeting, so the note itself is never linked to one.
7. **A reminder on every task** (PLAN-V23 T2-1, choice 7). HubSpot sends no "assigned to you"
   alert for a task made through its API, so each task carries one reminder
   (`hs_task_reminders`: milliseconds since 1970, as text), worked out in `task_reminders` only.
   A task for someone else (its owner isn't the rep's): 2 minutes after the send, in place of the
   alert HubSpot won't send. The rep's own task: 9:00 am on its due day, the time it is due. A
   reminder never falls in the past: once that time has passed (or is under 2 minutes away), 2
   minutes after the send. Whether HubSpot takes a second time, and whether it alerts at all, is
   S2's test (TBC). The send's time comes from `clock` (tests give a fixed one).
8. **The FYI task for the company's owner** (`fyi`, PLAN-V23 T2-2, choice 8). A project that wants
   it gives `fyi` with a call: a task for the company's owner, saying someone else logged a call.
   It is the write's last step, made only once the call is in HubSpot (a call that hasn't landed
   leaves it waiting, with no result, so applying the write again makes it once the call lands),
   linked to the company only, and due on its day with the 2 minute reminder. It is a courtesy:
   its result is kept in the step log and the log line, but never changes the write's status or
   its error, so the rep's call reads as sent. Being a step, it is written once only, like the
   others: a timed-out create is looked for, never sent again blind.

9. **A meeting booked, moved or cancelled** (PLAN-V35 T6-1, choice 43: Calendar's bookings).
   - `book` makes a meeting (`MeetingBookIn`: its title, start, end, place and the invite's
     text), linked to the company, the contact and the deal, with the rep as its owner. It is a
     create like the call: one that timed out is looked for by its start time, owner and title,
     and never sent again blind. More than one meeting can't be told apart by HubSpot's search,
     so then it is "uncertain" until a person says.
   - `move` and `cancel` change a meeting HubSpot has (`MeetingChangeIn`). They read the
     meeting first and send only what differs: a meeting already at the new time (or already
     cancelled) is done and nothing is sent, so running one again is safe (`RUN_AGAIN`). A
     change that timed out is read again: there is done, not there is failed. A cancel sets
     HubSpot's outcome to cancelled; the meeting is never deleted. Only the times, the place
     and the outcome are ever sent: never the notes or the text.
   - `outcome` (T6-8) says how a meeting went once it has been: held (COMPLETED) or a no-show.
     It is a change like the others: the meeting is read first, and only its outcome is sent.
   - **Our copy at once:** each of these that lands goes into `core.hubspot_meetings` in the
     same step (`_save_meeting_copy`), so Meetings, Today and the pre-read see the meeting
     before the next refresh. Only a meeting inside the window our copy keeps is added.
   HubSpot's field names are the ones the meetings copy reads (PLAN-V17 T1-2); writing them is
   **TBC** until the laptop's probe and one made-up meeting (PLAN-V35 A5).

Log lines hold ids, step names and states only: never a call's text, a field's value, an email
or a phone number.
"""

import asyncio
import contextlib
import copy
import logging
import re
import uuid
from collections.abc import Awaitable, Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from types import MappingProxyType
from typing import Any, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.config import get_settings
from core.hubspot import meetings as meetings_copy
from core.hubspot.client import (
    Filter,
    HubSpot,
    HubSpotError,
    HubSpotNotFound,
    HubSpotObject,
    HubSpotRejected,
    HubSpotWritesOff,
    HubSpotWriteUncertain,
    Link,
    ObjectType,
    PropertyInfo,
)
from core.hubspot.mapping import DEFAULT_TIME_ZONE
from core.hubspot.models import HubSpotCall, HubSpotCompany, HubSpotOwner, HubSpotWrite
from core.hubspot.owners import owner_id_of, shown_name
from core.hubspot.people import OUTCOMES, plain
from core.hubspot.writer import (
    OPEN,
    Claim,
    FieldChange,
    OnWritten,
    StepResult,
    WriteInProgress,
    WriteNotFound,
    WriteOut,
    WritePlan,
    WriteStatus,
    choice_code,
    claim_write,
    error_of,
    failed_step,
    get_write,
    is_activity,
    latest_write,
    note_html,
    refresh_copy,
    save_preview,
    status_of,
    steps_json,
    steps_of,
    take_over_write,
    write_out,
)

log = logging.getLogger(__name__)

Direction = Literal["outbound", "inbound"]
TaskKind = Literal["call", "email", "todo"]
TaskPriority = Literal["low", "medium", "high"]
FieldKind = Literal["choice", "date", "number", "text"]
Pause = Callable[[float], Awaitable[None]]
Clock = Callable[[], datetime]

# HubSpot's six standard call outcomes, by name (people.py has their ids).
OUTCOME_NAMES: tuple[str, ...] = tuple(OUTCOMES.values())
OUTCOME_IDS: Mapping[str, str] = MappingProxyType({name: key for key, name in OUTCOMES.items()})
BODY_MAX_CHARS = 60_000  # HubSpot's limit for a call or note body is 65,536
# HubSpot's "Call and meeting type" (`hs_activity_type`) for a call (PLAN-V25 T3-1), as the team
# uses them: 96% of calls are Prospecting Call and 2% Follow Up Call (22 Nov). Each is its own
# value in HubSpot (TBC: checked with the app's key before `deploy v25`).
CALL_TYPES: tuple[str, ...] = ("Prospecting Call", "Follow Up Call", "Agent/Networking Phone Call")
DEFAULT_CALL_TYPE = "Prospecting Call"

STALLED_AFTER = timedelta(minutes=5)  # TBC: a "writing" write not kept this long has stopped
# The plan's key for the step that may be on its way to HubSpot: its name from the save right
# before the send until the save of its answer, else None. Every activity row has it from its
# preview on, so a row without it was saved before the writer kept it.
SENDING = "sending"
MEETING = "meeting"  # the step that adds the note to the meeting's internal notes (T1-9)
FYI = "fyi"  # the FYI task for the company's owner (PLAN-V23 T2-2), after the call has landed
MEETING_NOTES = "hs_internal_meeting_notes"  # the only field of a meeting ever read or sent
# The plan's key for whether the note also goes on the meeting (the `meeting` step): decided at
# the preview, from the request and the switch (`meeting_note_on_meeting`) then.
ON_MEETING = "on_meeting"
# Between what a meeting's internal notes hold and the note added after them: an empty line
# (how HubSpot shows it is TBC, M2's test on a made-up meeting).
MEETING_BREAK = "<p><br></p>"
# Steps that read HubSpot before they send, so a write taken over just runs them again: a field
# change sent twice can't double anything, and the meeting step adds the note only when the
# meeting doesn't hold it yet.
BOOK = "book"  # a new meeting (PLAN-V35 T6-1)
MOVE = "move"  # a meeting moved to another time
CANCEL = "cancel"  # a meeting marked cancelled
OUTCOME = "outcome"  # how a meeting went, once it has been (PLAN-V35 T6-8)
MEETING_CHANGES = (MOVE, CANCEL, OUTCOME)
RUN_AGAIN = frozenset({"fields", MEETING, *MEETING_CHANGES})
# A meeting's fields a booking writes, by HubSpot's names (the ones the meetings copy reads).
MEETING_TITLE = "hs_meeting_title"
MEETING_START = "hs_meeting_start_time"
MEETING_END = "hs_meeting_end_time"
MEETING_PLACE = "hs_meeting_location"
MEETING_TEXT = "hs_meeting_body"
MEETING_OUTCOME = "hs_meeting_outcome"
MEETING_BOOKED = "SCHEDULED"  # HubSpot's outcomes (TBC at the laptop)
MEETING_MOVED = "RESCHEDULED"
MEETING_CANCELLED = "CANCELED"
MeetingOutcome = Literal["COMPLETED", "NO_SHOW"]  # how a meeting went (TBC at the laptop)
MEETING_MOMENTS = frozenset({"hs_timestamp", MEETING_START, MEETING_END})
LOOKS = 3  # a create that timed out is looked for this many times,
LOOK_GAP_SECONDS = 15.0  # this far apart: about 30 seconds in all, as HubSpot's search lags
SETTLE_SECONDS = 5.0  # the most a cut-off apply waits to settle its write
TASK_DUE_TIME = time(9, 0)  # TBC: a task is due at 9:00 am on its day, Contour's time
# A task for someone else alerts them this long after the send (PLAN-V23 choice 7, TBC: S2).
REMINDER_AFTER_SEND = timedelta(minutes=2)
TASK_REMINDERS = "hs_task_reminders"  # HubSpot's field for a task's reminder
CONTOUR_ZONE = ZoneInfo(DEFAULT_TIME_ZONE)
EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
DAY = re.compile(r"\d{4}-\d{2}-\d{2}")
NUMBER = re.compile(r"-?\d+(?:\.\d+)?")
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
KIND_WORDS: Mapping[str, str] = MappingProxyType(
    {"call": "a call", "email": "an email", "todo": "a to-do"}
)

# What a person reads (PLAN-V15 "Words for errors"): the plan, the steps and the errors.
NOT_IN_HUBSPOT_TITLE = "Not in HubSpot"
NOT_IN_HUBSPOT_DETAIL = "This company isn't in HubSpot. It may have been merged or deleted there."
NOT_HUBSPOT_IDS_TITLE = "HubSpot didn't accept the request"
NOT_HUBSPOT_IDS_DETAIL = "The person or the deal isn't one of HubSpot's records."
COMPANY_GONE_DETAIL = "The company is no longer in HubSpot."
NO_FIELD_DETAIL = "HubSpot has no such field."
NOT_A_CHOICE_DETAIL = "Not one of HubSpot's choices for this field."
NOT_A_DATE_DETAIL = "Not a date HubSpot takes. Use a date like 2028-03-31."
NOT_A_NUMBER_DETAIL = "Not a number HubSpot takes."
EMPTY_DETAIL = "An empty value would clear the field, so it isn't sent."
TWICE_DETAIL = "This field is changed twice here. Only the first change is sent."
ALREADY_DETAIL = "HubSpot already has this value."
HELD_DETAIL = (
    "Changed in HubSpot since the preview, so it wasn't written. Check it, then send it again."
)
NOTHING_DETAIL = "Nothing to change in HubSpot."
PATCH_UNSURE_DETAIL = "HubSpot didn't answer, and the change isn't there. Send it again."
LOOKED_UNSURE_DETAIL = "HubSpot may or may not have saved it. Check HubSpot, then tell us."
FOUND_DETAIL = "HubSpot didn't answer in time, but it has it. It was not sent again."
STOPPED_DETAIL = "Contour stopped while sending this. HubSpot may or may not have it."
LANDED_DETAIL = "A person checked: it is in HubSpot."
NOT_LANDED_DETAIL = "A person checked: it isn't in HubSpot. Send it again."
NO_OWNER_DETAIL = "No HubSpot owner is linked to this account, so HubSpot shows it as unassigned."
NOT_A_MEETING_DETAIL = "The meeting isn't one of HubSpot's records."
MEETING_PLAN_DETAIL = (
    "Also adds the note to the end of the meeting's internal notes, and keeps what is there. "
    "HubSpot leaves these notes out of the client's invite."
)
MEETING_DONE_DETAIL = "Added the note to the end of the meeting's internal notes."
MEETING_THERE_DETAIL = (
    "The meeting's internal notes already have this note, so it wasn't added again."
)
MEETING_OFF_DETAIL = (
    "Not added to the meeting: adding notes to meetings was switched off after the preview."
)
MEETING_GONE_DETAIL = (
    "This meeting isn't in HubSpot, so the note wasn't added to it. It may have been deleted there."
)
MEETING_UNREAD_DETAIL = (
    "HubSpot didn't answer. Send it again: the meeting is read first, so the note is never added "
    "twice."
)
MEETING_EMPTY_DETAIL = "The note has no text to add to the meeting."
BOOKED_DETAIL = "Added the meeting."
MOVED_DETAIL = "Moved the meeting."
CANCELLED_DETAIL = "Marked the meeting cancelled."
OUTCOME_DETAIL = "Saved how the meeting went."
CHANGE_THERE_DETAIL = "HubSpot already has this, so nothing was sent."
CHANGE_GONE_DETAIL = "This meeting isn't in HubSpot. It may have been deleted there."
CHANGE_UNREAD_DETAIL = (
    "HubSpot didn't answer. Send it again: the meeting is read first, so nothing is changed twice."
)
FYI_DONE_DETAIL = "Told the company's owner, with an FYI task."
UNNAMED = "This company"


class CallIn(BaseModel):
    """The call itself."""

    model_config = ConfigDict(frozen=True)

    at: datetime = Field(description="When the call was (HubSpot's hs_timestamp)")
    title: str = Field(min_length=1, max_length=300)
    body: str = Field(max_length=BODY_MAX_CHARS, description="Plain text")
    outcome: str | None = Field(None, description="One of HubSpot's outcome names, or none")
    direction: Direction = "outbound"
    call_type: str | None = Field(
        None, description="HubSpot's call type (hs_activity_type), one of CALL_TYPES, or none"
    )

    @field_validator("outcome")
    @classmethod
    def _known_outcome(cls, value: str | None) -> str | None:
        if value is not None and value not in OUTCOME_NAMES:
            raise ValueError(f"outcome must be one of: {', '.join(OUTCOME_NAMES)}")
        return value

    @field_validator("call_type")
    @classmethod
    def _known_call_type(cls, value: str | None) -> str | None:
        if value is not None and value not in CALL_TYPES:
            raise ValueError(f"call_type must be one of: {', '.join(CALL_TYPES)}")
        return value


class TaskIn(BaseModel):
    """A follow-up task."""

    model_config = ConfigDict(frozen=True)

    subject: str = Field(min_length=1, max_length=300)
    body: str = Field("", max_length=BODY_MAX_CHARS, description="Plain text")
    due: date = Field(description="The day it is due (HubSpot's hs_timestamp)")
    kind: TaskKind = "todo"
    priority: TaskPriority = "medium"
    owner_id: str | None = Field(None, description="Who it is for. None: the rep")
    made_by: uuid.UUID | None = Field(
        None,
        description=(
            "Who gave the task in Contour, when the project knows (PLAN-V33): their account. It "
            "stays in the write's log, so the Tasks page knows whose task it gave. Never sent to "
            "HubSpot"
        ),
    )


class FyiIn(BaseModel):
    """The FYI task for the company's owner (PLAN-V23 T2-2): someone else logged a call with their
    company. The project words it; the writer makes it once the call is in HubSpot."""

    model_config = ConfigDict(frozen=True)

    owner_id: str = Field(min_length=1, max_length=64, description="The company's owner")
    subject: str = Field(min_length=1, max_length=300)
    body: str = Field("", max_length=BODY_MAX_CHARS, description="Plain text")
    due: date = Field(description="The day it is due: the day of the send")


class FieldSet(BaseModel):
    """One company field to change. The writer reads the company again first: when HubSpot's
    value is no longer `seen`, the field is not written."""

    model_config = ConfigDict(frozen=True)

    property: str = Field(min_length=1, max_length=200, description="HubSpot's field name")
    label: str = Field(min_length=1, max_length=200)
    value: str = Field(min_length=1, max_length=2_000, description="Never empty: that clears")
    seen: str | None = Field(None, description="The value the rep saw, or none")


class NoteIn(BaseModel):
    """A note on the company (and the deal, if there is one)."""

    model_config = ConfigDict(frozen=True)

    body: str = Field(min_length=1, max_length=BODY_MAX_CHARS, description="Plain text")


class MeetingBookIn(BaseModel):
    """A meeting to put in HubSpot (PLAN-V35 T6-1): one booked in Outlook from Contour HQ."""

    model_config = ConfigDict(frozen=True)

    title: str = Field(min_length=1, max_length=300)
    start: datetime = Field(description="With its time zone")
    end: datetime
    place: str | None = Field(None, max_length=500, description="The address, or how it is held")
    body: str = Field(
        "", max_length=BODY_MAX_CHARS, description="The invite's text, plain. Never private notes"
    )

    @model_validator(mode="after")
    def _ends_after_it_starts(self) -> "MeetingBookIn":
        if _utc(self.end) <= _utc(self.start):
            raise ValueError("a meeting ends after it starts")
        return self


class MeetingChangeIn(BaseModel):
    """A change to a meeting HubSpot has (PLAN-V35 T6-1): moved to another time, or cancelled.
    Or, once it has been (T6-8), how it went: its outcome only."""

    model_config = ConfigDict(frozen=True)

    meeting_id: str = Field(min_length=1, max_length=64, description="The meeting in HubSpot")
    kind: Literal["move", "cancel", "outcome"]
    start: datetime | None = Field(None, description="A move: the new start, with its time zone")
    end: datetime | None = None
    place: str | None = Field(None, max_length=500, description="A move: the new place, if any")
    outcome: MeetingOutcome | None = Field(
        None, description="An outcome: HubSpot's value for how the meeting went"
    )

    @model_validator(mode="after")
    def _a_move_has_times(self) -> "MeetingChangeIn":
        if self.kind == "move":
            if self.start is None or self.end is None:
                raise ValueError("a move needs the new start and end")
            if _utc(self.end) <= _utc(self.start):
                raise ValueError("a meeting ends after it starts")
        if (self.kind == "outcome") != (self.outcome is not None):
            raise ValueError("an outcome change, and only that, says how the meeting went")
        return self


class ActivityRequest(BaseModel):
    """What one project asks to write on one company."""

    model_config = ConfigDict(frozen=True)

    app: str = Field(min_length=1, max_length=64)
    subject: str = Field(min_length=1, max_length=120, description="Like call_note:<id>")
    company_id: str = Field(min_length=1, max_length=64, description="The company in HubSpot")
    contact_id: str | None = None
    deal_id: str | None = None
    owner_id: str | None = Field(None, description="The rep's HubSpot owner id")
    call: CallIn | None = None
    tasks: list[TaskIn] = Field(default_factory=list, max_length=20)
    fields: list[FieldSet] = Field(default_factory=list, max_length=20)
    note: NoteIn | None = None
    meeting_id: str | None = Field(
        None,
        max_length=64,
        description=(
            "The HubSpot meeting the note is about. While the switch is on, the note also goes "
            "at the end of its internal notes. It never links the note to the meeting"
        ),
    )
    fyi: FyiIn | None = Field(
        None,
        description=(
            "PLAN-V23 T2-2: an FYI task for the company's owner, made once the call is in "
            "HubSpot. Only with a call"
        ),
    )

    book: MeetingBookIn | None = Field(
        None, description="PLAN-V35 T6-1: a new meeting, linked to the company, contact and deal"
    )
    change: MeetingChangeIn | None = Field(
        None, description="PLAN-V35 T6-1: a meeting HubSpot has, moved or cancelled"
    )

    @model_validator(mode="after")
    def _something_to_write(self) -> "ActivityRequest":
        if (
            self.call is None
            and not self.tasks
            and not self.fields
            and self.note is None
            and self.book is None
            and self.change is None
        ):
            raise ValueError("an activity needs a call, a task, a field, a note or a meeting")
        return self

    @model_validator(mode="after")
    def _a_meeting_needs_a_note(self) -> "ActivityRequest":
        """Only a note goes on a meeting, so a meeting with no note is the caller's mistake:
        dropping it quietly would hide that nothing reached the meeting."""
        if self.meeting_id is not None and self.note is None:
            raise ValueError("a meeting_id needs a note: only the note is added to a meeting")
        return self

    @model_validator(mode="after")
    def _an_fyi_needs_a_call(self) -> "ActivityRequest":
        """An FYI task tells the owner about a call, so one with no call is the caller's mistake."""
        if self.fyi is not None and self.call is None:
            raise ValueError("an fyi needs a call: it tells the owner about the call")
        return self


class StepNotUncertain(Exception):
    """`resolve_step` was asked about a step that isn't uncertain: HubSpot answered it clearly,
    or the write has no such step. Only an uncertain step needs a person's word."""

    def __init__(self, step: str) -> None:
        super().__init__(f"{step[:40]} isn't a step HubSpot may or may not have")
        self.step = step


def planned_steps(request: ActivityRequest, *, on_meeting: bool = False) -> list[str]:
    """The steps a request makes, in the order they are written. `on_meeting`: the switch that
    adds the note to the meeting was on at the preview (the plan keeps it as `ON_MEETING`)."""
    names = ["call"] if request.call is not None else []
    names += ["fields"] if request.fields else []
    names += [f"task:{number}" for number in range(1, len(request.tasks) + 1)]
    names += ["note"] if request.note is not None else []
    names += [BOOK] if request.book is not None else []
    names += [request.change.kind] if request.change is not None else []
    if on_meeting and request.note is not None and request.meeting_id is not None:
        names.append(MEETING)
    if request.fyi is not None and request.call is not None:
        names.append(FYI)  # last: it waits for the call
    return names


def activity_status(planned: Sequence[str], steps: Mapping[str, StepResult]) -> WriteStatus:
    """A write's status from its steps, as `status_of` says, with three more rules: a planned step
    with no result yet isn't finished; a write whose every step had nothing to send (or held its
    fields) is done; and the FYI task for the owner (`fyi`) never counts: it is a courtesy, so the
    rep's call reads as sent whatever happens to it."""
    planned = [name for name in planned if name != FYI]
    results = [steps[name] for name in planned if name in steps]
    status = status_of(results)
    missing = len(results) < len(planned)
    if missing and status == "done":
        return "partial"
    if not missing and results and all(step.status == "skipped" for step in results):
        return "done"
    return status


# --- Preview ---------------------------------------------------------------------------------


async def preview_activity(
    session: AsyncSession, hubspot: HubSpot, request: ActivityRequest
) -> WriteOut:
    """What would be written, with HubSpot's value now for each field. Saved as "previewed";
    nothing is written, and it works while writing is off. A subject already done, being
    written, part written or uncertain gets that write back unchanged. Whether the note also
    goes on the meeting is decided here, from the switch now (the plan's `meeting` says so).

    Raises `HubSpotNotFound` (plain words) when the company isn't in HubSpot, `HubSpotRejected`
    for a person, deal or meeting id that isn't HubSpot's, and any other `HubSpotError` from
    reading the company."""
    _check_ids(request)
    existing = await latest_write(session, request.app, request.subject)
    if existing is not None and existing.status not in OPEN:
        return write_out(existing)
    existing_id = existing.id if existing is not None else None
    owners = await _owner_names(
        session, [request.owner_id, *(task.owner_id for task in request.tasks)]
    )
    await session.commit()  # no database connection is held while HubSpot answers

    definitions = (
        {item.name: item for item in await hubspot.properties("companies")}
        if request.fields
        else {}
    )
    asked = ["name", "domain", *(f.property for f in request.fields if f.property in definitions)]
    found = await hubspot.get_object(
        "companies", request.company_id, properties=list(dict.fromkeys(asked))
    )
    if found is None:
        raise HubSpotNotFound(NOT_IN_HUBSPOT_TITLE, NOT_IN_HUBSPOT_DETAIL)

    changes: list[FieldChange] = []
    kinds: dict[str, FieldKind] = {}
    for item in request.fields:
        info = definitions.get(item.property)
        if any(earlier.property == item.property for earlier in changes):
            change = FieldChange(
                property=item.property,
                label=item.label,
                value=item.value.strip(),
                write=False,
                reason=TWICE_DETAIL,
            )
        else:
            change = _field_change(item, info, found)
        changes.append(change)
        if info is not None:
            kinds[item.property] = field_kind(info)

    unassigned = request.owner_id is None and (
        request.call is not None or bool(request.tasks) or request.book is not None
    )
    on_meeting = MEETING in planned_steps(
        request, on_meeting=get_settings().meeting_note_on_meeting
    )
    plan = WritePlan(
        kind="activity",
        action="update",
        company_id=found.id,
        company_name=found.text("name") or UNNAMED,
        company_url=found.url,
        domain=found.text("domain"),
        fields=changes,
        note=request.note.body if request.note is not None else None,
        list_name=None,
        list_id=None,
        warnings=[NO_OWNER_DETAIL] if unassigned else [],
        contact_id=request.contact_id,
        deal_id=request.deal_id,
        owner_id=request.owner_id,
        call=_call_words(request.call) if request.call is not None else None,
        tasks=[_task_words(task, owners, request.owner_id) for task in request.tasks],
        meeting_id=request.meeting_id or (request.change.meeting_id if request.change else None),
        meeting=MEETING_PLAN_DETAIL if on_meeting else None,
        booking=_booking_words(request),
    )
    # The request rides along in the plan (WritePlan doesn't read it), so the write sends exactly
    # what was previewed, with each field's kind for comparing values, and whether the note goes
    # on the meeting. Nothing is on its way yet.
    saved = plan.model_dump(mode="json") | {
        "request": request.model_dump(mode="json"),
        "kinds": kinds,
        ON_MEETING: on_meeting,
        SENDING: None,
    }
    row = await save_preview(
        session,
        existing_id,
        app=request.app,
        subject=request.subject,
        plan=saved,
        company_id=found.id,
        url=found.url,
    )
    return write_out(row)


def _check_ids(request: ActivityRequest) -> None:
    """HubSpot's record ids are digits. The client refuses any other id before sending, so a
    request with one is answered in plain words here instead."""
    if not _digits(request.company_id):
        raise HubSpotNotFound(NOT_IN_HUBSPOT_TITLE, NOT_IN_HUBSPOT_DETAIL)
    for other in (request.contact_id, request.deal_id):
        if other is not None and not _digits(other):
            raise HubSpotRejected(NOT_HUBSPOT_IDS_TITLE, NOT_HUBSPOT_IDS_DETAIL)
    if request.meeting_id is not None and not _digits(request.meeting_id):
        raise HubSpotRejected(NOT_HUBSPOT_IDS_TITLE, NOT_A_MEETING_DETAIL)
    if request.change is not None and not _digits(request.change.meeting_id):
        raise HubSpotRejected(NOT_HUBSPOT_IDS_TITLE, NOT_A_MEETING_DETAIL)


def _digits(value: str) -> bool:
    text = value.strip()
    return text.isascii() and text.isdigit()


def _field_change(item: FieldSet, info: PropertyInfo | None, found: HubSpotObject) -> FieldChange:
    """What one field change would do, from HubSpot's field definition and its value now."""
    value = item.value.strip()
    seen = (item.seen or "").strip() or None
    if info is None:
        return FieldChange(
            property=item.property,
            label=item.label,
            value=value,
            write=False,
            reason=NO_FIELD_DETAIL,
            seen=seen,
        )
    kind = field_kind(info)
    current = found.text(item.property)
    problem: str | None = None
    if kind == "choice":
        code = choice_code(info, value) if value else None
        if code is None:
            problem = NOT_A_CHOICE_DETAIL if value else EMPTY_DETAIL
        else:
            value = code
        if seen is not None:
            seen = choice_code(info, seen) or seen  # what the rep saw, as HubSpot's code
    else:
        problem = value_problem(kind, value)
    if problem is None and same_value(kind, value, current):
        problem = ALREADY_DETAIL
    return FieldChange(
        property=item.property,
        label=item.label,
        value=value,
        current=current,
        write=problem is None,
        reason=problem,
        seen=seen,
        changed_since=not same_value(kind, seen, current),
    )


# --- A field's kind and values: shared with the deal fill (PLAN-V29 T5-4, `fills.py`) ----------


def field_kind(info: PropertyInfo) -> FieldKind:
    """How a field's values are read and compared: a pick list, a date, a number or text."""
    if info.choices:
        return "choice"
    if info.type == "date":
        return "date"
    if info.type == "number":
        return "number"
    return "text"


def value_problem(kind: FieldKind, value: str) -> str | None:
    """Why HubSpot can't take this value, checked by code (never guessed), or None."""
    if not value:
        return EMPTY_DETAIL
    if kind == "date" and not (DAY.fullmatch(value) and _day(value) is not None):
        return NOT_A_DATE_DETAIL
    if kind == "number" and _number(value) is None:
        return NOT_A_NUMBER_DETAIL
    return None


def same_value(kind: str, first: str | None, second: str | None) -> bool:
    """Whether two of a field's values are the same: as days, numbers or HubSpot's codes. An
    empty value is only the same as another empty one."""
    a, b = (first or "").strip(), (second or "").strip()
    if not a or not b:
        return a == b
    if kind == "date":
        day_a, day_b = _day(a), _day(b)
        if day_a is not None and day_b is not None:
            return day_a == day_b
    elif kind == "number":
        number_a, number_b = _number(a), _number(b)
        if number_a is not None and number_b is not None:
            return number_a == number_b
    return a == b


def _day(text: str) -> date | None:
    """A day from HubSpot's forms: YYYY-MM-DD, an ISO time, or milliseconds (UTC midnight)."""
    value = text.strip()
    try:
        if DAY.fullmatch(value):
            return date.fromisoformat(value)
        if value.isascii() and value.isdigit():
            return datetime.fromtimestamp(int(value) / 1000, tz=UTC).date()
        moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (ValueError, OverflowError, OSError):
        return None
    return _utc(moment).date()


def _number(text: str) -> Decimal | None:
    value = text.strip()
    if not NUMBER.fullmatch(value):
        return None
    try:
        return Decimal(value)
    except InvalidOperation:  # pragma: no cover - the pattern lets only numbers through
        return None


async def _owner_names(session: AsyncSession, ids: Iterable[str | None]) -> dict[str, str | None]:
    """Owner id -> name, from our copy of HubSpot's owners."""
    wanted = {owner for owner in ids if owner}
    if not wanted:
        return {}
    rows = await session.execute(
        select(HubSpotOwner.owner_id, HubSpotOwner.name).where(HubSpotOwner.owner_id.in_(wanted))
    )
    return {owner_id: name for owner_id, name in rows.all()}


def _utc(moment: datetime) -> datetime:
    """A time in UTC. A time with no zone is taken as UTC."""
    return moment.astimezone(UTC) if moment.tzinfo is not None else moment.replace(tzinfo=UTC)


def _ms(moment: datetime) -> str:
    """HubSpot's form of a time: milliseconds since 1970, as text. Exact, with no float."""
    return str((_utc(moment) - EPOCH) // timedelta(milliseconds=1))


def _due_at(day: date) -> datetime:
    return datetime.combine(day, TASK_DUE_TIME, tzinfo=CONTOUR_ZONE)


def _utc_now() -> datetime:
    return datetime.now(UTC)


def task_reminders(due: date, *, someone_else: bool, sent_at: datetime) -> tuple[datetime, ...]:
    """When HubSpot alerts a task's owner (PLAN-V23 choice 7): the one place that decides, so
    S2's answer (a second time, or none) changes only this. Each time is in UTC.

    - For someone else (a pre-read's task, a teammate's follow-up, "add a task for Sam", an FYI
      task): 2 minutes after the send, in place of the "you have a task" alert HubSpot won't send.
    - For the rep: 9:00 am on its due day (the time it is due), Contour's time.

    Never in the past: once 9:00 am on the due day has passed (or is under 2 minutes away), 2
    minutes after the send."""
    soon = _utc(sent_at) + REMINDER_AFTER_SEND
    if someone_else:
        return (soon,)
    return (max(_due_at(due).astimezone(UTC), soon),)


def _reminders_text(times: Sequence[datetime]) -> str | None:
    """`hs_task_reminders` as HubSpot takes it: milliseconds since 1970, as text. Two or more
    are joined with ";" (TBC: S2 checks whether HubSpot takes more than one). None for none."""
    return ";".join(_ms(moment) for moment in times) or None


def _day_words(day: date) -> str:
    return f"{WEEKDAYS[day.weekday()]} {day.day} {MONTHS[day.month - 1]} {day.year}"


def _time_words(moment: datetime) -> str:
    """Like "16 Nov 2026, 9:30 am", in Contour's time."""
    local = _utc(moment).astimezone(CONTOUR_ZONE)
    hour = local.hour % 12 or 12
    half = "am" if local.hour < 12 else "pm"
    return f"{local.day} {MONTHS[local.month - 1]} {local.year}, {hour}:{local.minute:02d} {half}"


def _call_words(call: CallIn) -> str:
    """The call in words: its title, outcome and time."""
    parts = [call.title.strip().rstrip(".")]
    if call.direction == "inbound":
        parts.append("They called")
    if call.call_type:
        parts.append(call.call_type)
    if call.outcome:
        parts.append(call.outcome)
    parts.append(_time_words(call.at))
    return ". ".join(parts) + "."


def _booking_words(request: ActivityRequest) -> str | None:
    """A booking's meeting in words, for the preview: added, moved or cancelled. None: the
    request has none."""
    parts: list[str] = []
    if request.book is not None:
        title = request.book.title.strip().rstrip(".")
        parts.append(f"Adds the meeting: {title}. {_time_words(request.book.start)}.")
    change = request.change
    if change is not None and change.kind == "move" and change.start is not None:
        parts.append(f"Moves the meeting to {_time_words(change.start)}.")
    elif change is not None and change.kind == "cancel":
        parts.append("Marks the meeting cancelled.")
    elif change is not None and change.kind == "outcome":
        went = "as a no-show" if change.outcome == "NO_SHOW" else "as held"
        parts.append(f"Marks the meeting {went}.")
    return " ".join(parts) or None


def _task_words(task: TaskIn, owners: Mapping[str, str | None], rep: str | None) -> str:
    """A task in words: what, when it is due, and for whom."""
    owner = task.owner_id or rep
    whom = "no one yet (unassigned)"
    if owner is not None:
        whom = shown_name(owner, owners.get(owner))
    return (
        f"{task.subject.strip().rstrip('.')}: {KIND_WORDS[task.kind]}, {task.priority} priority, "
        f"due {_day_words(task.due)}, for {whom}."
    )


# --- Write -----------------------------------------------------------------------------------


@dataclass
class _Run:
    """One write being written (or answered by a person): its request, its plan as saved (a
    held field changes it), each step's result, and the claim that lets it save."""

    write_id: uuid.UUID
    request: ActivityRequest
    plan: dict[str, Any]
    steps: dict[str, StepResult]
    url: str | None
    claim: Claim | None = None
    # The step whose create or change may be on its way to HubSpot. Each save keeps it in the
    # plan (`SENDING`), so a takeover knows it too.
    sending: str | None = None
    clock: Clock = _utc_now  # the send's time, for a task's reminder (tests give a fixed one)

    @classmethod
    def of(cls, row: HubSpotWrite) -> "_Run":
        plan = copy.deepcopy(row.plan or {})
        return cls(
            write_id=row.id,
            request=ActivityRequest.model_validate(plan.get("request") or {}),
            plan=plan,
            steps={step.step: step for step in steps_of(row)},
            url=row.hubspot_url,
        )

    @property
    def company_id(self) -> str:
        found = self.plan.get("company_id")
        return found if isinstance(found, str) and found else self.request.company_id

    @property
    def planned(self) -> list[str]:
        return planned_steps(self.request, on_meeting=self.plan.get(ON_MEETING) is True)

    def ordered(self) -> list[StepResult]:
        planned = self.planned
        known = [self.steps[name] for name in planned if name in self.steps]
        return known + [step for name, step in self.steps.items() if name not in planned]

    async def prepare(self, session: AsyncSession, *, taken_over: bool) -> None:
        """Before any step: the note's time is fixed, so a note that timed out can be looked for
        by it; and a write taken over marks the create its stopped apply may have sent as
        uncertain (`stopped_step`)."""
        if self.request.note is not None and not self.plan.get("note_at"):
            self.plan["note_at"] = _ms(datetime.now(UTC))
        if taken_over:
            stopped = self.stopped_step()
            if stopped is not None:
                self.steps[stopped] = StepResult(
                    step=stopped, status="uncertain", detail=STOPPED_DETAIL
                )
            log.warning(
                "hubspot_activity_taken_over",
                extra={"write_id": str(self.write_id), "step": stopped},
            )
        await self.save(session)

    def stopped_step(self) -> str | None:
        """A write taken over: the step its stopped apply may have sent, or None. That is the
        create the plan names as on its way (`SENDING`), unless it is done: even one that failed
        before may have landed this time. The fields and the meeting read HubSpot before they
        send, so they are just run again (`RUN_AGAIN`), and None means nothing was on its way.
        A row saved before the plan kept `SENDING`: the first planned step with no result, as
        before."""
        if SENDING not in self.plan:
            return next((name for name in self.planned if name not in self.steps), None)
        name = self.plan[SENDING]
        if not isinstance(name, str) or name in RUN_AGAIN or name not in self.planned:
            return None
        before = self.steps.get(name)
        if before is not None and before.status in ("done", "skipped"):
            return None
        return name

    async def save(self, session: AsyncSession, **final: Any) -> None:
        """Saves the step log, the plan (with the step on its way, if any) and the link, and
        keeps the claim. Raises `WriteInProgress` when another apply took the write over."""
        if self.claim is None:
            raise WriteInProgress(str(self.write_id))
        values = {
            "result": steps_json(self.ordered()),
            "plan": {**self.plan, SENDING: self.sending},
            "hubspot_url": self.url,
            **final,
        }
        await self.claim.save(session, values)

    async def finish(self, session: AsyncSession) -> WriteStatus:
        status = activity_status(self.planned, self.steps)
        counted = [step for step in self.ordered() if step.step != FYI]  # never the FYI task's
        await self.save(
            session, status=status, error=error_of(counted), finished_at=datetime.now(UTC)
        )
        return status


@dataclass(frozen=True)
class _Create:
    """One record to make: what is sent, and how to find it again if HubSpot doesn't answer."""

    kind: ObjectType
    properties: dict[str, str]
    links: list[Link]
    filters: list[Filter]
    done: str


async def apply_activity(
    session: AsyncSession,
    hubspot: HubSpot,
    write_id: uuid.UUID,
    *,
    on_written: OnWritten | None = None,
    pause: Pause = asyncio.sleep,
    clock: Clock = _utc_now,
) -> WriteOut:
    """Writes a previewed activity, step by step (`call`, `fields`, `task:1` ..., `note`,
    `meeting`), each step saved as it lands. A finished write is returned as it is. Raises
    `WriteInProgress` while it is being written (unless that stopped 5 minutes ago: then it is
    taken over), and `HubSpotWritesOff` while writing is off, before anything is claimed.
    `pause` waits between the looks for a create that timed out (tests give one that doesn't
    wait). `clock` gives the send's time, for a task's reminder (tests give a fixed one).
    `on_written` runs when the write is done."""
    row = await get_write(session, write_id)
    if not is_activity(row):  # a Lead Finder write: `writer.apply_write` writes it
        raise WriteNotFound(str(write_id))
    if row.status == "done":
        return write_out(row)
    taken_over = row.status == "writing"
    if taken_over and not _stalled(row):
        raise WriteInProgress(str(write_id))
    if not getattr(hubspot, "writes_allowed", False):
        raise HubSpotWritesOff
    _Run.of(row)  # a plan that can't be read stops here, before anything is claimed
    run = await _claim(session, row, taken_over=taken_over)
    run.clock = clock
    try:
        await run.prepare(session, taken_over=taken_over)
        await _write_steps(session, hubspot, run, pause)
        status = await run.finish(session)
    except (Exception, asyncio.CancelledError):
        await _settle(session, run)
        raise
    out = await _out(session, write_id)
    if on_written is not None and status == "done":
        await on_written(session, out)
    return out


async def resolve_step(
    session: AsyncSession, write_id: uuid.UUID, step: str, landed: bool
) -> WriteOut:
    """A person says whether an uncertain step is in HubSpot. `landed`: it is done. Not landed:
    it failed, so the next apply sends it again. The write's status is worked out again and
    saved. HubSpot is never called.

    Raises `StepNotUncertain` for a step that isn't uncertain, `WriteInProgress` while the write
    is being written (one that stopped 5 minutes ago is taken over first), and `WriteNotFound`."""
    row = await get_write(session, write_id)
    if not is_activity(row):
        raise WriteNotFound(str(write_id))
    taken_over = row.status == "writing"
    if taken_over and not _stalled(row):
        raise WriteInProgress(str(write_id))
    if not taken_over:
        before = next((item for item in steps_of(row) if item.step == step), None)
        if row.status != "uncertain" or before is None or before.status != "uncertain":
            raise StepNotUncertain(step)
    _Run.of(row)
    run = await _claim(session, row, taken_over=taken_over)
    answered = False
    try:
        await run.prepare(session, taken_over=taken_over)
        target = run.steps.get(step)
        if target is not None and target.status == "uncertain":
            run.steps[step] = (
                StepResult(
                    step=step, status="done", detail=LANDED_DETAIL, hubspot_id=target.hubspot_id
                )
                if landed
                else StepResult(step=step, status="failed", detail=NOT_LANDED_DETAIL)
            )
            answered = True
        await run.finish(session)
    except (Exception, asyncio.CancelledError):
        await _settle(session, run)
        raise
    log.info(
        "hubspot_activity_resolved",
        extra={"write_id": str(write_id), "step": step[:40], "landed": landed, "done": answered},
    )
    if not answered:  # a write taken over is settled all the same
        raise StepNotUncertain(step)
    return await _out(session, write_id)


async def owner_of(session: AsyncSession, user_id: uuid.UUID | None) -> str | None:
    """The rep's HubSpot owner id (PLAN-V17 T1-4), or None: sign-in is off (no user), or the
    account has no owner linked. With None, HubSpot shows the call as unassigned."""
    if user_id is None:
        return None
    return await owner_id_of(session, user_id)


def _stalled(row: HubSpotWrite) -> bool:
    """A "writing" write whose claim hasn't been kept for STALLED_AFTER: its apply stopped."""
    kept = row.applied_at or row.created_at
    return kept < datetime.now(UTC) - STALLED_AFTER


async def _claim(session: AsyncSession, row: HubSpotWrite, *, taken_over: bool) -> _Run:
    if taken_over:
        stalled_before = datetime.now(UTC) - STALLED_AFTER
        claimed = await take_over_write(session, row, stalled_before=stalled_before)
    else:
        claimed = await claim_write(session, row)
    run = _Run.of(claimed)
    run.claim = Claim.of(claimed)
    return run


async def _out(session: AsyncSession, write_id: uuid.UUID) -> WriteOut:
    row = await session.get(HubSpotWrite, write_id, populate_existing=True)
    if row is None:  # pragma: no cover - a write is never removed
        raise WriteNotFound(str(write_id))
    return write_out(row)


async def _write_steps(session: AsyncSession, hubspot: HubSpot, run: _Run, pause: Pause) -> None:
    """Each planned step that isn't done, in order. A step's failure never stops the next."""
    for name in run.planned:
        before = run.steps.get(name)
        if before is not None and before.status in ("done", "skipped"):
            continue
        if name == FYI and not _call_landed(run):
            continue  # it tells the owner about the call: it waits, with no result, for it to land
        record: HubSpotObject | None = None
        if name == "fields":
            result = await _fields_step(session, hubspot, run)
        elif name == MEETING:
            result = await _meeting_step(session, hubspot, run)
        elif name in MEETING_CHANGES:
            result = await _meeting_change_step(session, hubspot, run, name)
        else:
            result, record = await _create_step(session, hubspot, run, name, before, pause)
        run.steps[name] = result
        run.sending = None
        if name == "call" and record is not None and record.url:
            run.url = record.url  # "Open in HubSpot" opens the call from now on
        await run.save(session)
        log.info(
            "hubspot_activity_step",
            extra={"write_id": str(run.write_id), "step": name, "status": result.status},
        )
        if result.status != "done":
            continue
        if name == "call" and record is not None:
            await _save_call_copy(session, run, record)
        elif name == "fields":
            await refresh_copy(session, hubspot, run.company_id)
        elif name == BOOK or name in MEETING_CHANGES:
            await _save_meeting_copy(session, run, name, result, record)


def _call_landed(run: _Run) -> bool:
    call = run.steps.get("call")
    return call is not None and call.status == "done"


async def _create_step(
    session: AsyncSession,
    hubspot: HubSpot,
    run: _Run,
    name: str,
    before: StepResult | None,
    pause: Pause,
) -> tuple[StepResult, HubSpotObject | None]:
    """Makes the call, a task or the note. One that may have landed before is looked for and
    never sent again."""
    create = _create_of(run, name)
    if before is not None and before.status == "uncertain":
        return await _look(session, hubspot, run, name, create, pause)
    run.sending = name
    await run.save(session)  # still this apply's: nothing is sent once another holds the write
    try:
        made = await hubspot.create_object(create.kind, create.properties, links=create.links)
    except HubSpotWriteUncertain:
        return await _look(session, hubspot, run, name, create, pause)
    except HubSpotError as error:
        return failed_step(name, error), None
    except ValueError:  # the client refused a link before sending: an id that isn't HubSpot's
        return StepResult(step=name, status="failed", detail=NOT_HUBSPOT_IDS_DETAIL), None
    return StepResult(step=name, status="done", detail=create.done, hubspot_id=made.id), made


def _create_of(run: _Run, name: str) -> _Create:
    """The record a step makes, as HubSpot's API wants it (PLAN-V17 "HubSpot's API, checked")."""
    request = run.request
    company = run.company_id
    if name == "call" and request.call is not None:
        call = request.call
        at = _ms(call.at)
        properties = {
            "hs_timestamp": at,
            "hs_call_title": call.title,
            "hs_call_direction": call.direction.upper(),
            "hs_call_status": "COMPLETED",
        }
        _put(properties, "hs_call_body", note_html(call.body))
        if call.outcome is not None:
            properties["hs_call_disposition"] = OUTCOME_IDS[call.outcome]
        _put(properties, "hs_activity_type", call.call_type)
        _put(properties, "hubspot_owner_id", request.owner_id)
        links = _links(request, company, person=True)
        # The title too: with no owner known, the time alone could match another rep's call.
        filters = [*_found_by(at, request.owner_id), Filter("hs_call_title", "EQ", call.title)]
        return _Create("calls", properties, links, filters, "Logged the call.")
    if name.startswith("task:"):
        task = request.tasks[int(name.removeprefix("task:")) - 1]
        owner = task.owner_id or request.owner_id
        at = _ms(_due_at(task.due))
        properties = {
            "hs_timestamp": at,
            "hs_task_subject": task.subject,
            "hs_task_status": "NOT_STARTED",
            "hs_task_priority": task.priority.upper(),
            "hs_task_type": task.kind.upper(),
        }
        _put(properties, "hs_task_body", note_html(task.body))
        _put(properties, "hubspot_owner_id", owner)
        someone_else = task.owner_id is not None and task.owner_id != request.owner_id
        reminders = task_reminders(task.due, someone_else=someone_else, sent_at=run.clock())
        _put(properties, TASK_REMINDERS, _reminders_text(reminders))
        filters = [*_found_by(at, owner), Filter("hs_task_subject", "EQ", task.subject)]
        links = _links(request, company, person=True)
        return _Create("tasks", properties, links, filters, "Added the task.")
    if name == FYI and request.fyi is not None:
        fyi = request.fyi
        at = _ms(_due_at(fyi.due))
        properties = {
            "hs_timestamp": at,
            "hs_task_subject": fyi.subject,
            "hs_task_status": "NOT_STARTED",
            "hs_task_priority": "LOW",  # ticking it done is all it asks (TBC)
            "hs_task_type": "TODO",
        }
        _put(properties, "hs_task_body", note_html(fyi.body))
        _put(properties, "hubspot_owner_id", fyi.owner_id)
        reminders = task_reminders(fyi.due, someone_else=True, sent_at=run.clock())
        _put(properties, TASK_REMINDERS, _reminders_text(reminders))
        filters = [*_found_by(at, fyi.owner_id), Filter("hs_task_subject", "EQ", fyi.subject)]
        links = [Link("companies", company)]  # the company only: the task is the owner's
        return _Create("tasks", properties, links, filters, FYI_DONE_DETAIL)
    if name == BOOK and request.book is not None:
        book = request.book
        at = _ms(book.start)
        properties = {
            "hs_timestamp": at,
            MEETING_TITLE: book.title,
            MEETING_START: at,
            MEETING_END: _ms(book.end),
            MEETING_OUTCOME: MEETING_BOOKED,
        }
        _put(properties, MEETING_PLACE, book.place)
        _put(properties, MEETING_TEXT, note_html(book.body))
        _put(properties, "hubspot_owner_id", request.owner_id)
        links = _links(request, company, person=True)
        # The title too: the rep may have another meeting at the same time.
        filters = [*_found_by(at, request.owner_id), Filter(MEETING_TITLE, "EQ", book.title)]
        return _Create("meetings", properties, links, filters, BOOKED_DETAIL)
    if name == "note" and request.note is not None:
        at = str(run.plan.get("note_at") or _ms(datetime.now(UTC)))
        properties = {"hs_timestamp": at, "hs_note_body": note_html(request.note.body)}
        _put(properties, "hubspot_owner_id", request.owner_id)  # the rep's note (T1-9)
        links = _links(request, company, person=False)
        filters = _found_by(at, request.owner_id)
        return _Create("notes", properties, links, filters, "Added the note.")
    raise ValueError(f"this write has no step {name[:40]!r}")


def _put(properties: dict[str, str], name: str, value: str | None) -> None:
    """Adds a value that isn't empty: an empty text clears a field in HubSpot."""
    if value and value.strip():
        properties[name] = value


def _links(request: ActivityRequest, company: str, *, person: bool) -> list[Link]:
    """The company, the person (a call or a task) and the deal, when there is one."""
    links = [Link("companies", company)]
    if person and request.contact_id:
        links.append(Link("contacts", request.contact_id))
    if request.deal_id:
        links.append(Link("deals", request.deal_id))
    return links


def _found_by(at: str, owner: str | None) -> list[Filter]:
    found = [Filter("hs_timestamp", "EQ", at)]
    if owner:
        found.append(Filter("hubspot_owner_id", "EQ", owner))
    return found


async def _look(
    session: AsyncSession,
    hubspot: HubSpot,
    run: _Run,
    name: str,
    create: _Create,
    pause: Pause,
) -> tuple[StepResult, HubSpotObject | None]:
    """A create that may have landed is looked for, LOOKS times, LOOK_GAP_SECONDS apart, and
    never sent. Exactly one found: done, with its id. None, or more than one: uncertain. A look
    HubSpot doesn't answer (the search or the links) counts as no answer: it looks again."""
    taken = {step.hubspot_id for other, step in run.steps.items() if other != name}
    found: list[HubSpotObject] = []
    for attempt in range(LOOKS):
        if attempt:
            await pause(LOOK_GAP_SECONDS)
            await run.save(session)  # keeps the claim while it waits
        try:
            found = await _ours(hubspot, create, run.company_id, taken)
        except HubSpotError:
            continue  # HubSpot didn't answer this time: look again
        if found:
            break
    if len(found) == 1:
        record = found[0]
        return StepResult(
            step=name, status="done", detail=FOUND_DETAIL, hubspot_id=record.id
        ), record
    detail = LOOKED_UNSURE_DETAIL
    if found:
        detail = f"HubSpot has {len(found)} that match it. Check HubSpot, then tell us."
    return StepResult(step=name, status="uncertain", detail=detail), None


async def _ours(
    hubspot: HubSpot, create: _Create, company_id: str, taken: set[str | None]
) -> list[HubSpotObject]:
    """The records that match what a create sent, aren't another step's, and are linked to this
    write's company: every task due on one day has the same time, so the rep's task for another
    company can match the rest. Raises `HubSpotError` when HubSpot doesn't answer the search or
    the read of the links."""
    page = await hubspot.search_objects(
        create.kind, filters=create.filters, properties=["hs_timestamp"], limit=10
    )
    found = [record for record in page.results if record.id not in taken]
    if not found:
        return []
    links = await hubspot.linked(create.kind, "companies", [record.id for record in found])
    return [
        record
        for record in found
        if any(link.id == company_id for link in links.get(record.id, ()))
    ]


async def _fields_step(session: AsyncSession, hubspot: HubSpot, run: _Run) -> StepResult:
    """The field changes, in one change to the company. Each is checked against HubSpot right
    before: one HubSpot changed since the preview (or the rep saw otherwise) is held."""
    changes = [FieldChange.model_validate(item) for item in run.plan.get("fields") or []]
    wanted = [change for change in changes if change.write and change.value.strip()]
    if not wanted:
        return StepResult(step="fields", status="skipped", detail=NOTHING_DETAIL)
    kinds: Mapping[str, Any] = run.plan.get("kinds") or {}
    try:
        found = await hubspot.get_object(
            "companies", run.company_id, properties=[change.property for change in wanted]
        )
    except HubSpotError as error:
        return failed_step("fields", error)
    if found is None:
        return StepResult(step="fields", status="failed", detail=COMPANY_GONE_DETAIL)

    send: dict[str, str] = {}
    there: list[str] = []
    held: list[FieldChange] = []
    for index, change in enumerate(changes):
        if not (change.write and change.value.strip()):
            continue
        kind = str(kinds.get(change.property, "text"))
        now = found.text(change.property)
        if same_value(kind, now, change.value):
            there.append(change.property)  # HubSpot has it already: an earlier try landed
        elif same_value(kind, now, change.current) and same_value(kind, now, change.seen):
            send[change.property] = change.value
        else:
            held.append(change)
            changes[index] = change.model_copy(
                update={
                    "write": False,
                    "current": now,
                    "changed_since": True,
                    "reason": HELD_DETAIL,
                }
            )
    held_names = [change.property for change in held]
    held_words = _held_words(held)
    if held:
        run.plan["fields"] = [change.model_dump(mode="json") for change in changes]
    if not send:
        if there:
            return StepResult(
                step="fields",
                status="done",
                detail=_join(f"HubSpot already has {_count(len(there))}.", held_words),
                held=held_names,
            )
        return StepResult(
            step="fields", status="skipped", detail=held_words or NOTHING_DETAIL, held=held_names
        )

    run.sending = "fields"
    await run.save(session)  # still this apply's: nothing is sent once another holds the write
    try:
        await hubspot.update_object("companies", run.company_id, send)
    except HubSpotWriteUncertain:
        if not await _patched(hubspot, run.company_id, send, kinds):
            return StepResult(
                step="fields",
                status="failed",
                detail=_join(PATCH_UNSURE_DETAIL, held_words),
                held=held_names,
            )
    except HubSpotError as error:
        failed = failed_step("fields", error)
        return failed.model_copy(
            update={"detail": _join(failed.detail or "", held_words), "held": held_names}
        )
    return StepResult(
        step="fields",
        status="done",
        detail=_join(f"Changed {_count(len(send) + len(there))}.", held_words),
        held=held_names,
    )


async def _patched(
    hubspot: HubSpot, company_id: str, sent: Mapping[str, str], kinds: Mapping[str, Any]
) -> bool:
    """After a change that timed out: whether the company has every value sent."""
    try:
        found = await hubspot.get_object("companies", company_id, properties=list(sent))
    except HubSpotError:
        return False
    if found is None:
        return False
    return all(
        same_value(str(kinds.get(name, "text")), found.text(name), value)
        for name, value in sent.items()
    )


def _count(fields: int) -> str:
    return f"{fields} field" if fields == 1 else f"{fields} fields"


def _held_words(held: Sequence[FieldChange]) -> str:
    if not held:
        return ""
    labels = ", ".join(change.label for change in held)
    return f"Changed in HubSpot since the preview, so not written: {labels}."


def _join(*parts: str) -> str:
    return " ".join(part for part in parts if part)


async def _meeting_step(session: AsyncSession, hubspot: HubSpot, run: _Run) -> StepResult:
    """The note, added to the end of the meeting's internal notes (T1-9). It reads the meeting
    first: notes that already hold the note's text are done, and nothing is sent, so running it
    again never adds it twice. Only `hs_internal_meeting_notes` is read or sent, and what it
    holds is kept byte for byte. A switch turned off since the preview sends nothing."""
    if not get_settings().meeting_note_on_meeting:
        return StepResult(step=MEETING, status="skipped", detail=MEETING_OFF_DETAIL)
    note, meeting_id = run.request.note, (run.request.meeting_id or "").strip()
    added = note_html(note.body) if note is not None else ""
    wanted = _squeezed(added)
    if not wanted or not meeting_id:
        return StepResult(step=MEETING, status="skipped", detail=MEETING_EMPTY_DETAIL)
    try:
        found = await hubspot.get_object("meetings", meeting_id, properties=[MEETING_NOTES])
    except HubSpotError as error:
        return failed_step(MEETING, error)
    except ValueError:  # the client refused an id that isn't HubSpot's, before sending
        return StepResult(step=MEETING, status="failed", detail=NOT_A_MEETING_DETAIL)
    if found is None:
        return StepResult(step=MEETING, status="failed", detail=MEETING_GONE_DETAIL)
    there = found.properties.get(MEETING_NOTES) or ""
    if wanted in _squeezed(there):
        return StepResult(step=MEETING, status="done", detail=MEETING_THERE_DETAIL)

    value = f"{there}{MEETING_BREAK}{added}" if there.strip() else f"{there}{added}"
    run.sending = MEETING
    await run.save(session)  # still this apply's: nothing is sent once another holds the write
    try:
        await hubspot.update_object("meetings", meeting_id, {MEETING_NOTES: value})
    except HubSpotWriteUncertain:
        return await _meeting_checked(hubspot, meeting_id, wanted)
    except HubSpotNotFound:
        return StepResult(step=MEETING, status="failed", detail=MEETING_GONE_DETAIL)
    except HubSpotError as error:
        return failed_step(MEETING, error)
    return StepResult(step=MEETING, status="done", detail=MEETING_DONE_DETAIL)


def _change_values(change: MeetingChangeIn) -> dict[str, str]:
    """What a move, a cancel or an outcome sets on the meeting: the times, the place and the
    outcome only."""
    if change.kind == "outcome" and change.outcome is not None:
        return {MEETING_OUTCOME: change.outcome}
    if change.kind == "cancel" or change.start is None or change.end is None:
        return {MEETING_OUTCOME: MEETING_CANCELLED}
    at = _ms(change.start)
    values = {
        "hs_timestamp": at,
        MEETING_START: at,
        MEETING_END: _ms(change.end),
        MEETING_OUTCOME: MEETING_MOVED,
    }
    _put(values, MEETING_PLACE, change.place)
    return values


def _moment_of(value: str | None) -> datetime | None:
    """HubSpot gives a moment as ISO text or as milliseconds."""
    text = (value or "").strip()
    if not text:
        return None
    try:
        if text.isdigit():
            return EPOCH + timedelta(milliseconds=int(text))
        return _utc(datetime.fromisoformat(text.replace("Z", "+00:00")))
    except (ValueError, OverflowError):
        return None


def _has(found: HubSpotObject, wanted: Mapping[str, str]) -> bool:
    """Whether the meeting already holds every value a change sets. A time is compared as a
    moment: HubSpot may give back ISO text for the milliseconds it was sent."""
    for name, value in wanted.items():
        there = found.properties.get(name)
        if name in MEETING_MOMENTS:
            if _moment_of(there) != _moment_of(value):
                return False
        elif (there or "").strip() != value.strip():
            return False
    return True


async def _meeting_change_step(
    session: AsyncSession, hubspot: HubSpot, run: _Run, name: str
) -> StepResult:
    """A meeting moved or cancelled (PLAN-V35 T6-1), or its outcome once it has been (T6-8).
    It reads the meeting first: one that already holds the change is done, and nothing is sent,
    so running it again changes nothing twice. Only the times, the place and the outcome are
    sent."""
    change = run.request.change
    if change is None:
        return StepResult(step=name, status="skipped", detail=NOTHING_DETAIL)
    meeting_id = change.meeting_id.strip()
    wanted = _change_values(change)
    done = {CANCEL: CANCELLED_DETAIL, OUTCOME: OUTCOME_DETAIL}.get(name, MOVED_DETAIL)
    try:
        found = await hubspot.get_object("meetings", meeting_id, properties=list(wanted))
    except HubSpotError as error:
        return failed_step(name, error)
    except ValueError:  # the client refused an id that isn't HubSpot's, before sending
        return StepResult(step=name, status="failed", detail=NOT_A_MEETING_DETAIL)
    if found is None:
        return StepResult(step=name, status="failed", detail=CHANGE_GONE_DETAIL)
    if _has(found, wanted):
        return StepResult(
            step=name, status="done", detail=CHANGE_THERE_DETAIL, hubspot_id=meeting_id
        )
    run.sending = name
    await run.save(session)  # still this apply's: nothing is sent once another holds the write
    try:
        await hubspot.update_object("meetings", meeting_id, wanted)
    except HubSpotWriteUncertain:
        return await _change_checked(hubspot, name, meeting_id, wanted)
    except HubSpotNotFound:
        return StepResult(step=name, status="failed", detail=CHANGE_GONE_DETAIL)
    except HubSpotError as error:
        return failed_step(name, error)
    return StepResult(step=name, status="done", detail=done, hubspot_id=meeting_id)


async def _change_checked(
    hubspot: HubSpot, name: str, meeting_id: str, wanted: Mapping[str, str]
) -> StepResult:
    """After a change that timed out: the meeting is read again. It holds the change: done.
    It doesn't: failed, as a change that didn't land changed nothing, and sending it again reads
    the meeting first."""
    try:
        found = await hubspot.get_object("meetings", meeting_id, properties=list(wanted))
    except HubSpotError:
        return StepResult(step=name, status="failed", detail=CHANGE_UNREAD_DETAIL)
    if found is None:
        return StepResult(step=name, status="failed", detail=CHANGE_GONE_DETAIL)
    if _has(found, wanted):
        return StepResult(step=name, status="done", detail=FOUND_DETAIL, hubspot_id=meeting_id)
    return StepResult(step=name, status="failed", detail=PATCH_UNSURE_DETAIL)


async def _meeting_checked(hubspot: HubSpot, meeting_id: str, wanted: str) -> StepResult:
    """After a change to the meeting that timed out: it is read again. The note's text there:
    done. Not there: failed, as a change that didn't land changed nothing, and sending it again
    reads the meeting first."""
    try:
        found = await hubspot.get_object("meetings", meeting_id, properties=[MEETING_NOTES])
    except HubSpotError:
        return StepResult(step=MEETING, status="failed", detail=MEETING_UNREAD_DETAIL)
    if found is None:
        return StepResult(step=MEETING, status="failed", detail=MEETING_GONE_DETAIL)
    if wanted in _squeezed(found.properties.get(MEETING_NOTES)):
        return StepResult(step=MEETING, status="done", detail=FOUND_DETAIL)
    return StepResult(step=MEETING, status="failed", detail=PATCH_UNSURE_DETAIL)


def _squeezed(text: str | None) -> str:
    """HTML as plain text, each run of spaces and line breaks made one space, so a note reads the
    same however HubSpot lays out its paragraphs."""
    return " ".join((plain(text) or "").split())


async def _save_call_copy(session: AsyncSession, run: _Run, record: HubSpotObject) -> None:
    """The call goes into our copy at once, so "Last talk" is right before the next sync, and so
    does the company's last activity, so the Companies list puts it first (PLAN-V18 T1-3; never
    moved back by an older call). A failure is logged (its kind only: the text could quote the
    call) and never fails the write."""
    call = run.request.call
    if call is None:
        return
    owner_id = run.request.owner_id
    try:
        owner: str | None = None
        if owner_id is not None:
            owner = await session.scalar(
                select(HubSpotOwner.name).where(HubSpotOwner.owner_id == owner_id)
            )
        values: dict[str, Any] = {
            "hubspot_id": record.id,
            "hubspot_company_id": run.company_id,
            "hubspot_contact_id": run.request.contact_id,
            "called_at": _utc(call.at),
            "duration_seconds": None,
            "outcome": call.outcome,
            "title": call.title[:300],
            "note": plain(note_html(call.body)),  # as the sync will read it back from HubSpot
            "owner": owner[:120] if owner else None,
            "owner_id": owner_id,
            "hubspot_url": record.url,
            "imported_at": datetime.now(UTC),
        }
        statement = insert(HubSpotCall).values(values)
        await session.execute(
            statement.on_conflict_do_update(
                index_elements=[HubSpotCall.hubspot_id],
                set_={name: statement.excluded[name] for name in values if name != "hubspot_id"},
            )
        )
        called_at = values["called_at"]
        await session.execute(
            update(HubSpotCompany)
            .where(HubSpotCompany.hubspot_id == run.company_id)
            .values(last_activity=func.greatest(HubSpotCompany.last_activity, called_at))
            .execution_options(synchronize_session=False)
        )
        await session.commit()
    except Exception as error:
        log.warning(
            "hubspot_call_copy_failed",
            extra={"write_id": str(run.write_id), "error": type(error).__name__},
        )
        with contextlib.suppress(Exception):
            await session.rollback()


async def _save_meeting_copy(
    session: AsyncSession,
    run: _Run,
    name: str,
    result: StepResult,
    record: HubSpotObject | None,
) -> None:
    """A meeting we booked, moved, cancelled or closed goes into our copy at once (PLAN-V35
    T6-4), so Meetings, Today and the pre-read see it before the next refresh, which then
    writes HubSpot's own values over it. A failure is logged (its kind only) and never fails
    the write."""
    request = run.request
    try:
        if name == BOOK and request.book is not None and result.hubspot_id:
            book = request.book
            await meetings_copy.keep_booked(
                session,
                meeting_id=result.hubspot_id,
                company_id=run.company_id,
                contact_id=request.contact_id,
                owner_id=request.owner_id,
                title=book.title,
                starts_at=_utc(book.start),
                ends_at=_utc(book.end),
                place=book.place,
                outcome=MEETING_BOOKED,
                url=record.url if record is not None else None,
                now=run.clock(),
            )
        elif request.change is not None and name == request.change.kind:
            change = request.change
            moved = name == MOVE and change.start is not None and change.end is not None
            await meetings_copy.keep_changed(
                session,
                change.meeting_id.strip(),
                outcome=_change_values(change)[MEETING_OUTCOME],
                starts_at=_utc(change.start) if moved and change.start else None,
                ends_at=_utc(change.end) if moved and change.end else None,
                place=change.place if moved else None,
            )
        await session.commit()
    except Exception as error:
        log.warning(
            "hubspot_meeting_copy_failed",
            extra={"write_id": str(run.write_id), "error": type(error).__name__},
        )
        with contextlib.suppress(Exception):
            await session.rollback()


async def _settle(session: AsyncSession, run: _Run) -> None:
    """An apply stopped part way (a cancel as the backend stops, or an error) settles its write
    at once, while it still holds it: the step on its way may or may not be in HubSpot, so it is
    uncertain, and the write stops being "writing". If even that fails, the write is taken over
    once STALLED_AFTER has passed."""
    if run.sending is not None:
        run.steps[run.sending] = StepResult(
            step=run.sending, status="uncertain", detail=STOPPED_DETAIL
        )
        run.sending = None

    async def settle() -> None:
        with contextlib.suppress(Exception):
            await session.rollback()  # a failed statement leaves the transaction unusable
            await run.finish(session)

    log.warning("hubspot_activity_cut_off", extra={"write_id": str(run.write_id)})
    with contextlib.suppress(Exception, asyncio.CancelledError):
        await asyncio.shield(asyncio.wait_for(settle(), SETTLE_SECONDS))
