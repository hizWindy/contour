"""What the Strategy meeting's routes take and give (PLAN-V38). Every answer field is always sent
(`OutModel`). Days are Melbourne dates, and moments are UTC with their zone. Money, when a later
part adds it, is whole cents as integers: never a float.

Shared by the lanes (PLAN-V38 "How to work this plan"): Part 1 has the person, the meeting's
settings and the Now tile. Each lane adds its own models under its own heading.
"""

import uuid
from datetime import date, datetime
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool

from apps.strategy_meeting.cycle import Phase
from core.api.models import OutModel, SafeText
from core.config import CLOCK_PATTERN, MeetingDay, MeetingEvery

MINUTES_TO_MAX: Final = 20  # the email sender's limit for one email


class StrategyPersonOut(OutModel):
    """An account, by name: never an email address."""

    id: uuid.UUID
    name: str = Field(examples=["Jo Sample"])


# --- Part 1: the meeting's settings (choice 6) ---------------------------------------------------


class StrategyMeetingSettingsOut(OutModel):
    """The meeting's own settings, as Meeting settings shows them, and where the status update is
    saved (read only: the field map is the Platform admin's)."""

    day: MeetingDay = Field(description="The meeting's day, in Melbourne")
    time: str = Field(description="Its start, 24-hour, in Melbourne", examples=["09:00"])
    every: MeetingEvery = Field(description="weekly, or every_two_weeks")
    time_zone: str = Field(description="Always Melbourne's", examples=["Australia/Melbourne"])
    next_meeting_on: date = Field(description="The next meeting's day by these settings")
    next_meeting_at: datetime = Field(description="When it starts, in UTC")
    remind: bool = Field(description="Remind everyone the day before, on Today")
    minutes_to: list[StrategyPersonOut] = Field(
        description="Who also gets the minutes, by name. A person whose account is gone is left out"
    )
    saved_to: str = Field(
        description="Where the status update is saved, in words. Read only: the field map is "
        "changed in Admin → Settings",
        examples=["The status update is saved to HubSpot's Sales Meeting Notes."],
    )
    can_change: bool = Field(
        description="Whether I may change these: the Run tick, and not a Viewer"
    )


class StrategyMeetingSettingsIn(BaseModel):
    """The meeting's own settings, and nothing else (choice 6). Every field is sent each time."""

    model_config = ConfigDict(extra="forbid")

    day: MeetingDay
    time: str = Field(pattern=CLOCK_PATTERN, max_length=5, examples=["09:00"])
    every: MeetingEvery
    remind: StrictBool
    minutes_to: list[uuid.UUID] = Field(
        max_length=MINUTES_TO_MAX,
        description="Who also gets the minutes: accounts on the team, picked by name",
    )
    first_meeting_on: date | None = Field(
        None,
        description="Every two weeks only: the day of the next meeting, which the weeks count "
        "from. It must fall on `day`, today or later. null: the next one on the calendar",
    )


# --- Part 1: the Now tile and Home's card (choices 15 and 41) ------------------------------------


class StrategyNowOut(OutModel):
    """Where the meeting's week is for me, for the Now tile and Home's card. Counts only, from
    Contour HQ's own tables and its copy of HubSpot: no AI, no HubSpot request."""

    phase: Phase = Field(
        description="day_before: tomorrow is a meeting day. day: a meeting is open, or today is "
        "a meeting day and its meeting hasn't ended. after: the last meeting's minutes wait to be "
        "sent (for the Run tick only). otherwise: my actions this week"
    )
    meeting_on: date = Field(description="The meeting the week is heading to: its day")
    meeting_at: datetime = Field(description="When it starts by the settings, in UTC")
    meeting_open: bool = Field(description="A meeting is open now: Start was pressed")
    projects: int = Field(ge=0, description="Projects on the list")
    ready: int = Field(ge=0, description="Of those, the ready ones")
    people: int = Field(ge=0, description="People who own a project on the list")
    people_ready: int = Field(ge=0, description="Of those, the ones whose projects are all ready")
    mine: int = Field(ge=0, description="My projects on the list")
    mine_ready: int = Field(ge=0, description="Of those, the ready ones")
    to_check: int = Field(
        ge=0, description="My updates for this meeting that wait for my check (drafts)"
    )
    minutes_to_send: bool = Field(
        description="The last meeting ended and its minutes aren't sent. Always false without "
        "the Run tick"
    )
    my_actions_this_week: int = Field(
        ge=0, description="My open actions due this week, Monday to Sunday"
    )
    can_run: bool = Field(description="I may start the meeting: the Run tick, and not a Viewer")
    ready_words: str = Field(
        description="What ready means, for the page",
        examples=["Ready means updated, or nothing new since the last update."],
    )


# --- Part 4: Start meeting and the minutes (choices 7 and 22 to 28) ------------------------------

StrategyMeetingState = Literal["open", "ended"]
StrategySection = Literal["bd_now", "bd_next", "bd_focus", "cr_now", "cr_next"]
StrategyGroup = Literal["last", "first", "bd_now", "bd_next", "bd_focus", "cr_now", "cr_next"]
StrategyMark = Literal["discussed", "nothing_to_discuss", "not_yet"]
StrategyChangeField = Literal["close_date", "amount", "strategy_date", "rating"]
StrategyChangeKind = Literal["deal", "task_due", "task_close"]
StrategyProposalState = Literal["new", "added", "not_now"]
StrategyNoteState = Literal["waiting", "done", "kept", "failed"]
StrategyActionStatus = Literal["open", "done", "closed"]
StrategyPartState = Literal["waiting", "sending", "sent", "failed"]
StrategyWhere = Literal["hubspot", "contour"]
StrategySummaryBy = Literal["ai", "code", "you"]
StrategyFindingKind = Literal["missed", "recommend"]
StrategyRecommendKind = Literal["action", "change", "talk_first", "other"]
StrategyFindingState = Literal["new", "added", "not_now"]
StrategyTranscriptSource = Literal["teams", "zoom", "meet", "other", "pasted"]

NOTE_MAX: Final = 4000  # a note's words, as the table keeps them
ACTION_WORDS_MAX: Final = 500
SUMMARY_MAX: Final = 8000
CLIENT_KEY_PATTERN: Final = r"^[A-Za-z0-9_.:-]{1,64}$"


class StrategyActionOut(OutModel):
    """An action: what, who and by when."""

    id: uuid.UUID
    meeting_id: uuid.UUID
    project_id: uuid.UUID | None
    deal_name: str | None = Field(description="Its project's deal, as the meeting's copy names it")
    what: str
    owner: StrategyPersonOut | None = Field(description="null: the account is gone")
    due_on: date
    status: StrategyActionStatus
    late: bool = Field(description="Open, and due before today (Melbourne's)")
    in_hubspot: bool = Field(description="Its HubSpot task was made: the minutes sent it")
    replaces: uuid.UUID | None = Field(description="The older action this one replaces, if any")
    can_remove: bool = Field(
        description="It is this meeting's own and its task hasn't gone to HubSpot, so the chair "
        "may take it back"
    )


class StrategyLastActionsOut(OutModel):
    """Step 0 of the meeting: what the last meeting agreed, ticked from HubSpot's copy."""

    meeting_on: date | None = Field(description="The last meeting's day. null: none yet")
    words: str = Field(
        examples=["Agreed on Tue 9 Dec · 5 of 7 done", "No actions from the last meeting."]
    )
    done: int = Field(ge=0)
    total: int = Field(ge=0)
    actions: list[StrategyActionOut]


class StrategyMeetingItemOut(OutModel):
    """One project in the meeting, as the list stood when it started (its copy)."""

    project_id: uuid.UUID | None
    step: int = Field(ge=1, description="Its step on screen: step 0 is Last meeting's actions")
    group: StrategyGroup = Field(description="Where it is shown: first, or its own section")
    section: StrategySection = Field(description="Its own section, even when it is shown first")
    deal_name: str
    company_name: str | None
    hubspot_deal_id: str
    amount_cents: int | None = Field(description="Its value in whole cents (A$)")
    close_on: date | None = Field(description="Contract by")
    strategy_on: date | None = Field(description="Strategy by")
    rating: int | None = Field(description="1 to 5")
    status_text: str | None = Field(description="Its last saved status update")
    next_action: str | None
    next_action_on: date | None
    next_action_late: bool
    owner: StrategyPersonOut | None = Field(description="The BD rep, where they have an account")
    owner_name: str | None = Field(description="The BD rep's name, as HubSpot has it")
    cr_rep_name: str | None
    flags: list[str] = Field(
        description="Why it is talked about first, in code's words. Empty: it isn't",
        examples=[["Contract by passed 12 days ago."]],
    )
    ready: bool = Field(description="Its update was ready when the meeting started")
    discussed: bool
    nothing_to_discuss: bool
    open_actions: list[StrategyActionOut] = Field(
        description="Its open actions from earlier meetings, soonest due first"
    )


class StrategyGroupOut(OutModel):
    """A heading on the meeting's list, and the steps under it."""

    key: StrategyGroup
    title: str = Field(examples=["Talk about these first", "BD this quarter"])
    first_step: int = Field(ge=0)
    count: int = Field(ge=0, description="Its projects (Last meeting's actions: its actions)")


class StrategyAgreedChangeOut(OutModel):
    """A HubSpot change the meeting agreed: a deal's field, a task's new date, or an old task
    closed."""

    id: uuid.UUID
    kind: StrategyChangeKind
    project_id: uuid.UUID | None
    deal_name: str | None
    field: str | None = Field(description="A deal change's field, like close_date")
    field_label: str = Field(examples=["Close date", "Task's due date", "Close the task"])
    from_value: str | None = Field(description="As the card shows it")
    to_value: str | None
    action_id: uuid.UUID | None = Field(description="A task change's action")
    action_what: str | None
    where: StrategyWhere = Field(
        description="hubspot: it goes to HubSpot when the minutes are sent. contour: the field is "
        "kept in Contour HQ, and it is saved there when the minutes are sent"
    )
    can_remove: bool = Field(description="Not sent yet, so the chair may take it back")


class StrategySoFarOut(OutModel):
    """The meeting's "So far" panel."""

    projects: int = Field(ge=0)
    discussed: int = Field(ge=0)
    nothing_to_discuss: int = Field(ge=0)
    actions: int = Field(ge=0, description="Actions agreed in this meeting")
    changes: int = Field(ge=0, description="HubSpot changes agreed in this meeting")
    words: str = Field(examples=["4 of 18 discussed · 3 actions"])
    bd_now_cents: int = Field(description="BD this quarter now, with the changes agreed")
    bd_now_start_cents: int = Field(description="BD this quarter when the meeting started")
    cr_now_cents: int
    cr_now_start_cents: int
    hubspot_words: str = Field(
        examples=["Nothing goes to HubSpot until you check the minutes and send."]
    )


class StrategyActionRefOut(OutModel):
    id: uuid.UUID
    what: str


class StrategyProposedActionOut(OutModel):
    """An action AI heard in a note, for the chair to add or leave."""

    key: str = Field(examples=["a1"])
    state: StrategyProposalState
    project_id: uuid.UUID | None
    what: str
    owner: StrategyPersonOut | None = Field(description='null: ask "Who owns this?"')
    owner_heard: str | None = Field(description="The name as it was said, when it is unsure")
    ask_owner: bool = Field(description="Nobody on the team was named for sure: ask, never guess")
    due_on: date
    due_reason: str | None = Field(
        description="Why code chose the day, when the words didn't give one",
        examples=["No day was said, so it is due by the next meeting."],
    )
    replaces: StrategyActionRefOut | None = Field(
        description="An open action this new one replaces: adding it closes that task"
    )
    action_id: uuid.UUID | None = Field(description="The action it became, once added")


class StrategyProposedChangeOut(OutModel):
    """A HubSpot change AI heard in a note, for the chair to add or leave."""

    key: str = Field(examples=["c1"])
    state: StrategyProposalState
    kind: StrategyChangeKind
    project_id: uuid.UUID | None
    field: StrategyChangeField | None
    field_label: str
    from_value: str | None
    to_value: str | None
    action_id: uuid.UUID | None = Field(description="A task change's action")
    action_what: str | None
    change_id: uuid.UUID | None = Field(description="The change it became, once added")


class StrategyAlreadyOpenOut(OutModel):
    """Something said that an open action already covers, so no new action."""

    key: str = Field(examples=["o1"])
    state: StrategyProposalState
    action_id: uuid.UUID
    words: str = Field(
        examples=["Already open: Send the test fit, Jo Sample, by Tue 16 Dec. So no new action."]
    )


class StrategyNoteOut(OutModel):
    """A note said or typed in the meeting, saved as it was made, with what AI heard in it."""

    id: uuid.UUID
    client_key: str
    project_id: uuid.UUID | None
    author: StrategyPersonOut | None
    body: str = Field(description="As saved: email addresses and phone numbers are cut out")
    created_at: datetime
    ai_state: StrategyNoteState = Field(
        description="waiting: AI is reading it. done: read. kept: kept as it is (AI is off or at "
        "its limit): the chair adds actions by hand. failed: AI couldn't read it"
    )
    ai_words: str | None = Field(description="Why AI didn't read it, in plain words")
    actions: list[StrategyProposedActionOut]
    changes: list[StrategyProposedChangeOut]
    already_open: list[StrategyAlreadyOpenOut]
    dropped: int = Field(
        ge=0,
        description="What AI heard that code threw out: a made-up number or a field it "
        "may not change",
    )


class StrategyMeetingOut(OutModel):
    """A meeting, as the meeting's screen shows it."""

    id: uuid.UUID
    meeting_on: date
    state: StrategyMeetingState
    chair: StrategyPersonOut | None
    started_at: datetime
    ended_at: datetime | None
    started_words: str = Field(examples=["Started 9:00 am"])
    at_step: int = Field(ge=0, description="The step on screen: 0 is Last meeting's actions")
    steps: int = Field(ge=1, description="Every step, Last meeting's actions included")
    step_words: str = Field(examples=["2 of 19"])
    version: int
    can_run: bool = Field(description="I may move it on, take notes and end it: the Run tick")
    ai_on: bool = Field(description="AI reads the notes now. Off: a typed note is kept as it is")
    came: list[StrategyPersonOut]
    team: list[StrategyPersonOut] = Field(description="Who an action can go to")
    last: StrategyLastActionsOut
    groups: list[StrategyGroupOut]
    items: list[StrategyMeetingItemOut]
    notes: list[StrategyNoteOut]
    actions: list[StrategyActionOut] = Field(description="The actions this meeting agreed")
    changes: list[StrategyAgreedChangeOut] = Field(description="The changes this meeting agreed")
    so_far: StrategySoFarOut


class StrategyMeetingCurrentOut(OutModel):
    """The open meeting, if there is one."""

    meeting: StrategyMeetingOut | None
    can_run: bool = Field(description="I may start or run a meeting: the Run tick")


class StrategyStepIn(BaseModel):
    """Next, Back or Nothing to discuss. Next marks the project on screen discussed; Nothing to
    discuss moves on without the mark."""

    model_config = ConfigDict(extra="forbid")

    at_step: int = Field(ge=0, le=1000, description="The step to show")
    project_id: uuid.UUID | None = Field(None, description="The project to mark, with `mark`")
    mark: StrategyMark | None = Field(None, description="not_yet takes a mark back")


class StrategyCameIn(BaseModel):
    """Who came, by account."""

    model_config = ConfigDict(extra="forbid")

    came: list[uuid.UUID] = Field(max_length=100)


class StrategyNoteIn(BaseModel):
    """A note, spoken or typed. `client_key` is the browser's own: a note sent twice saves once."""

    model_config = ConfigDict(extra="forbid")

    client_key: str = Field(pattern=CLIENT_KEY_PATTERN, examples=["n-1734312000-1"])
    body: SafeText = Field(min_length=1, max_length=NOTE_MAX)
    project_id: uuid.UUID | None = Field(None, description="The project on screen")


class StrategyPickIn(BaseModel):
    """One of a note's proposals, to add, with the chair's own edits."""

    model_config = ConfigDict(extra="forbid")

    key: str = Field(min_length=1, max_length=16)
    project_id: uuid.UUID | None = Field(
        None, description="Needed for an action AI heard in a note with no project"
    )
    what: SafeText | None = Field(None, min_length=1, max_length=ACTION_WORDS_MAX)
    owner_id: uuid.UUID | None = Field(None, description="Needed when AI asked who owns it")
    due_on: date | None = None
    to_value: SafeText | None = Field(None, min_length=1, max_length=100)


class StrategyNoteAddIn(BaseModel):
    """Add, or Add both."""

    model_config = ConfigDict(extra="forbid")

    picks: list[StrategyPickIn] = Field(min_length=1, max_length=20)


class StrategyKeysIn(BaseModel):
    """Not now: the proposals to leave."""

    model_config = ConfigDict(extra="forbid")

    keys: list[str] = Field(min_length=1, max_length=20)


class StrategyActionIn(BaseModel):
    """An action the chair adds by hand."""

    model_config = ConfigDict(extra="forbid")

    project_id: uuid.UUID
    what: SafeText = Field(min_length=1, max_length=ACTION_WORDS_MAX)
    owner_id: uuid.UUID
    due_on: date


class StrategyChangeIn(BaseModel):
    """A change the chair adds by hand. A deal's field: `project_id`, `field` and `to_value`
    (a day as YYYY-MM-DD, an amount in whole dollars, a rating 1 to 5). A task's new date:
    `action_id` and `to_value` (YYYY-MM-DD). An old task closed: `action_id`."""

    model_config = ConfigDict(extra="forbid")

    kind: StrategyChangeKind
    project_id: uuid.UUID | None = None
    field: StrategyChangeField | None = None
    to_value: SafeText | None = Field(None, min_length=1, max_length=100)
    action_id: uuid.UUID | None = None


class StrategySummaryIn(BaseModel):
    """The summary as the chair edited it, one point a line. null: back to the AI's summary."""

    model_config = ConfigDict(extra="forbid")

    text: SafeText | None = Field(max_length=SUMMARY_MAX)


class StrategySummaryOut(OutModel):
    lines: list[str] = Field(description="One point a line")
    by: StrategySummaryBy = Field(
        description="ai: written by AI. code: code's own lines (AI is off, or didn't finish). "
        "you: edited by a person"
    )
    note: str | None = Field(description="Why AI didn't write it, in plain words")
    edited_by: StrategyPersonOut | None
    edited_at: datetime | None
    can_go_back: bool = Field(description='Edited, so "Back to the AI\'s summary" works')


class StrategyOutTaskOut(OutModel):
    """A HubSpot task the minutes send: one for each action, on its deal, for its owner."""

    key: str = Field(examples=["task:5c0e…"])
    action_id: uuid.UUID
    project_id: uuid.UUID | None
    deal_name: str | None
    what: str
    owner: StrategyPersonOut | None
    due_on: date
    tag: str | None = Field(examples=["From the transcript · 09:24", "AI recommended"])
    state: StrategyPartState
    error: str | None = Field(description="Why it didn't send, in plain words: Try again")
    problem: str | None = Field(description="Why it can't be sent now, in plain words")


class StrategyOutChangeOut(OutModel):
    """A deal change, or a task change, the minutes send."""

    key: str = Field(examples=["change:5c0e…"])
    change_id: uuid.UUID
    kind: StrategyChangeKind
    project_id: uuid.UUID | None
    deal_name: str | None
    field_label: str
    from_value: str | None
    to_value: str | None
    where: StrategyWhere
    state: StrategyPartState
    error: str | None
    problem: str | None


class StrategyOutNoteOut(OutModel):
    """The note on one deal discussed: only that deal's lines."""

    key: str = Field(examples=["note:5c0e…"])
    project_id: uuid.UUID
    deal_name: str
    lines: list[str]
    state: StrategyPartState
    error: str | None
    problem: str | None


class StrategyOutEmailOut(OutModel):
    """The email to one person: their own actions first, then the summary."""

    key: str = Field(examples=["email:5c0e…"])
    person: StrategyPersonOut
    came: bool
    actions: int = Field(ge=0)
    words: str = Field(examples=["1 action, then the summary", "Didn't come · gets the summary"])
    state: StrategyPartState
    error: str | None
    problem: str | None = Field(examples=["Not a Contour address, so it isn't sent."])


class StrategyOutgoingOut(OutModel):
    """What goes out, in four groups. Each part has its own key for Send."""

    tasks: list[StrategyOutTaskOut]
    changes: list[StrategyOutChangeOut]
    notes: list[StrategyOutNoteOut]
    emails: list[StrategyOutEmailOut]
    hubspot_words: str | None = Field(
        description="Why HubSpot's parts can't be sent now, in plain words. null: they can"
    )


class StrategyFindingOut(OutModel):
    """Something AI found in the transcript: what the live notes missed, or a recommendation."""

    id: uuid.UUID
    kind: StrategyFindingKind
    recommend_kind: StrategyRecommendKind | None
    project_id: uuid.UUID | None
    deal_name: str | None
    what: str
    why: str | None
    quote: str | None = Field(description="The words it heard, short")
    said_by: str | None
    said_at_seconds: int | None = Field(description="When, from the meeting's start")
    said_at_words: str | None = Field(examples=["09:24"])
    state: StrategyFindingState
    button: str = Field(examples=["Add to the minutes", "Put it first next week"])
    done_words: str = Field(
        examples=["Added to the minutes", "On next week's Talk about these first"]
    )
    action_id: uuid.UUID | None = Field(description="The action it became, once added")
    owner: StrategyPersonOut | None = Field(description="An action's owner, when it is sure")
    ask_owner: bool = Field(description="An action with nobody on the team named: ask")
    due_on: date | None = Field(description="An action's day")
    due_reason: str | None = Field(examples=["No day was said, so it is due by the next meeting."])
    field_label: str | None = Field(description="A change's field", examples=["Close date"])
    to_value: str | None = Field(description="A change's new value, as the card shows it")


class StrategyMinutesOut(OutModel):
    """The minutes of one meeting."""

    id: uuid.UUID
    meeting_on: date
    state: StrategyMeetingState
    chair: StrategyPersonOut | None
    started_at: datetime
    ended_at: datetime | None
    minutes_long: int = Field(ge=0, description="How long it ran, in minutes")
    came: list[StrategyPersonOut]
    projects: int = Field(ge=0)
    discussed: int = Field(ge=0)
    not_discussed: list[str] = Field(description="The projects that didn't come up, by deal")
    actions: int = Field(ge=0)
    changes: int = Field(ge=0)
    last_words: str = Field(examples=["5 of 7 actions from 9 Dec done"])
    bd_now_cents: int
    bd_now_start_cents: int
    summary: StrategySummaryOut
    outgoing: StrategyOutgoingOut
    findings: list[StrategyFindingOut]
    transcript_source: StrategyTranscriptSource | None
    transcript_read_at: datetime | None
    source_words: str = Field(
        examples=["From the live notes", "Live notes and Microsoft Teams transcript"]
    )
    minutes_sent_at: datetime | None
    summary_sent_at: datetime | None
    sent_words: str | None = Field(examples=["Sent to 7 people at 10:02 am"])
    goes_to: int = Field(ge=0, description="The people the emails go to")
    can_send: bool = Field(description="I may send them: the Run tick, and not a Viewer")
    version: int


class StrategySendIn(BaseModel):
    """The parts to send, by key: the ticked ones. Send the summary sends the emails only."""

    model_config = ConfigDict(extra="forbid")

    keys: list[str] = Field(min_length=1, max_length=400)


class StrategyPartFailedOut(OutModel):
    key: str
    words: str


class StrategySendOut(OutModel):
    words: str = Field(
        examples=[
            "Sent: 6 tasks, 3 changes and a note on 14 deals in HubSpot, and 7 emails to the team."
        ]
    )
    sent: int = Field(ge=0)
    failed: list[StrategyPartFailedOut]
    minutes: StrategyMinutesOut


class StrategyEmailPreviewOut(OutModel):
    """One person's email, as it would go."""

    person: StrategyPersonOut
    subject: str
    preview: str
    text: str
    html: str
    problem: str | None = Field(description="Why it won't be sent, in plain words")


class StrategyMeetingListItemOut(OutModel):
    id: uuid.UUID
    meeting_on: date
    state: StrategyMeetingState
    came: int = Field(ge=0)
    projects: int = Field(ge=0)
    discussed: int = Field(ge=0)
    actions: int = Field(ge=0)
    actions_done: int = Field(ge=0)
    actions_on_time: int = Field(ge=0, description="Done by their day")
    bd_now_cents: int = Field(description="BD this quarter, with the changes it agreed")
    points: list[str] = Field(description="The summary's first points")
    minutes_sent_at: datetime | None


class StrategyMeetingListOut(OutModel):
    meetings: list[StrategyMeetingListItemOut] = Field(description="The latest first")
    words: str = Field(
        examples=["5 since 11 Nov · 26 of 32 actions on time", "No meetings yet."],
        description="The earlier meetings, in a line: the ones before the latest",
    )
    can_run: bool


class StrategyFindingAddIn(BaseModel):
    """Add to the minutes, with the chair's own edits."""

    model_config = ConfigDict(extra="forbid")

    project_id: uuid.UUID | None = Field(
        None, description="Needed when AI couldn't tell which project it is for"
    )
    what: SafeText | None = Field(None, min_length=1, max_length=ACTION_WORDS_MAX)
    owner_id: uuid.UUID | None = None
    due_on: date | None = None
    to_value: SafeText | None = Field(None, min_length=1, max_length=100)
