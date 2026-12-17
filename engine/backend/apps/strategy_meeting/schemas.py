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
from core.api.models import OutModel, optional_in_types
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
        "from. It must fall on `day`, today or later. null: the weeks as they are, when it was "
        "every two weeks on the same day already; else the next one on the calendar",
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


# --- Part 3: Status updates (choices 19 to 22) ---------------------------------------------------

UpdateState = Literal["draft", "saving", "saved", "not_saved"]
UpdateChoice = Literal["draft", "own", "keep_old"]
DealFieldName = Literal[
    "close_date", "strategy_on", "amount", "rating", "group", "focus", "take_off"
]
FillName = Literal["close_date", "strategy_on", "amount"]
SaveFieldName = Literal[
    "status",
    "next_action",
    "close_date",
    "strategy_on",
    "amount",
    "rating",
    "group",
    "focus",
    "take_off",
]
SavedWhere = Literal["hubspot", "contour"]
PlaceField = Literal[
    "status", "next_action", "close_date", "amount", "strategy_on", "rating", "list"
]
ReadyReason = Literal["updated", "nothing_new"]
TeamMark = Literal["ready", "in_progress", "not_started"]
TeamProjectState = Literal["up_to_date", "draft_waiting", "not_saved"]
STATUS_TEXT_MAX: Final = 4_000  # tables.TEXT_MAX
NEXT_ACTION_MAX: Final = 500  # tables.ACTION_MAX
AMOUNT_CENTS_MAX: Final = 100_000_000_000  # tables.CENTS_MAX: A$1 billion
SAVE_MOST: Final = 50  # updates in one preview or save


class StrategyNextActionOut(OutModel):
    """A next action: what, by when and who."""

    what: str = Field(examples=["Send the revised test fit"])
    due_on: date | None = Field(description="By when, a Melbourne day. null: no day")
    owner: StrategyPersonOut | None = Field(description="Who does it. null: nobody named")


class StrategyUpdateDraftOut(OutModel):
    """The draft a card shows: AI's when it wrote one, else code's own (choice 19)."""

    text: str = Field(description="The draft's words. Never empty")
    by: Literal["ai", "code"] = Field(
        description="ai: AI's draft. code: code's own, the last update and what changed since"
    )
    source: str | None = Field(
        description="AI's draft only: what it is mostly from, to follow \"AI's draft from\". "
        "null: AI named no one source",
        examples=["the call with their CFO on 12 Dec"],
    )
    next_action: StrategyNextActionOut | None = Field(
        description="AI's next action. null: none, so the current one stays"
    )
    note: str | None = Field(
        description="Why AI's draft isn't there, in plain words (switched off, its limit, "
        "nothing new, or AI failed). null when it is, or no draft was written yet"
    )
    made_at: datetime | None = Field(description="When AI wrote it. null: code's draft")


class StrategyUpdateNowOut(OutModel):
    """The status update as it stands, under the draft ("In HubSpot now, updated 10 Dec")."""

    model_config = ConfigDict(json_schema_extra=optional_in_types("action"))

    text: str | None = Field(description="The status as it stands. null: never updated")
    next_action: str | None = Field(description="The next action as it stands, in words")
    action: StrategyNextActionOut | None = Field(
        description="The same next action in parts. Send it back as Edit's next_action to keep "
        "it as it is (T3-5). Its day and owner are the last save's; one changed in HubSpot since "
        "has its words only. null: none, or one too long to keep here (HubSpot keeps it)"
    )
    saved_at: datetime | None = Field(description="When it was last saved from Contour HQ")
    where: SavedWhere = Field(
        description="hubspot: the status lives in a HubSpot field (the field map). contour: it "
        'is kept in Contour HQ, so the page never says "In HubSpot"'
    )


class StrategyUpdateFieldOut(OutModel):
    """A suggested fill (AI) or the rep's own change to one of the deal's fields (Edit)."""

    field: DealFieldName
    label: str = Field(examples=["Contract by"])
    source: Literal["ai", "rep"]
    value_on: date | None = Field(description="close_date and strategy_on")
    value_cents: int | None = Field(description="amount, in whole cents")
    value_int: int | None = Field(description="rating, 1 to 5")
    value_text: str | None = Field(description="group: bd or cr")
    value_flag: bool | None = Field(description="focus and take_off")
    clears: bool = Field(description="The rep's change empties the field")
    why: str | None = Field(
        description="A fill's source", examples=["from the 9 Dec meeting notes"]
    )
    fill: bool = Field(description='A fill only: false after "Don\'t fill"')
    where: SavedWhere = Field(description="Where saving it writes it")


class StrategyUpdateOut(OutModel):
    """One card of Status updates: a key project's update for the next meeting."""

    model_config = ConfigDict(json_schema_extra=optional_in_types("no_next_action"))

    project_id: uuid.UUID
    update_id: uuid.UUID | None = Field(description="null: no draft saved yet (code's, shown live)")
    version: int = Field(ge=0, description="Send it back with a change. 0: no draft saved yet")
    deal_id: str = Field(description="The deal in HubSpot")
    deal_name: str
    company_name: str | None
    hubspot_url: str | None
    group: Literal["bd", "cr"]
    focus: bool = Field(description="Focus follow-up (BD only)")
    amount_cents: int | None = Field(description="The deal's amount in whole cents, from HubSpot")
    close_on: date | None = Field(description="Contract by: HubSpot's close date")
    strategy_on: date | None = Field(description="Strategy by")
    rating: int | None = Field(description="1 to 5")
    owners: list[StrategyPersonOut] = Field(description="Who owns its update (choice 3)")
    ready: bool
    ready_reason: ReadyReason | None = Field(
        description="updated: saved since the last meeting. nothing_new: nothing new since its "
        "last update. null: not ready"
    )
    state: UpdateState = Field(
        description="draft, saving, saved, or not_saved (HubSpot didn't take it: Try again)"
    )
    error: str | None = Field(description="Why it wasn't saved, in plain words")
    choice: UpdateChoice = Field(
        description='draft ("Will be saved"), own (the rep\'s words) or keep_old ("Keep the old '
        'one")'
    )
    draft: StrategyUpdateDraftOut
    own_text: str | None = Field(description="The rep's own words, from Edit")
    next_action: StrategyNextActionOut | None = Field(
        description="The rep's own next action. null: the draft's, or none (no_next_action)"
    )
    no_next_action: bool = Field(
        description="The rep chose no next action in Edit: a save keeps none, never the draft's"
    )
    now: StrategyUpdateNowOut
    fields: list[StrategyUpdateFieldOut] = Field(
        description="AI's suggested fills and the rep's own changes (\"Also changes:\")"
    )
    will_save: str = Field(description="The status words a save keeps now, by the choice")
    goes_to_hubspot: bool = Field(
        description="Saving it now writes to HubSpot. false: it is saved in Contour HQ only, so "
        'the page never says "to HubSpot" for it'
    )
    saved_at: datetime | None = Field(description="When this meeting's update was saved")
    saved_by: StrategyPersonOut | None
    can_edit: bool = Field(
        description="I may change and save it: mine, or the Run tick, and not a Viewer"
    )


class StrategyUpdatePlaceOut(OutModel):
    """Where saving writes one of a card's fields (choice 5), for the page's words."""

    field: PlaceField
    label: str = Field(examples=["Status update"])
    where: SavedWhere
    hubspot_field: str | None = Field(
        description="The HubSpot field, in words. null: kept in Contour HQ",
        examples=["Sales Meeting Notes"],
    )


class StrategyNotStartedOut(OutModel):
    """Someone who hasn't started their updates, for the tile with Remind."""

    person: StrategyPersonOut
    total: int = Field(ge=0, description="Their projects on the list")
    drafted: int = Field(ge=0, description="Of those, the ones with AI's draft waiting")
    reminded_today: bool


class StrategyUpToDateOut(OutModel):
    """One of my projects that is ready already."""

    project_id: uuid.UUID
    deal_name: str
    company_name: str | None
    reason: ReadyReason
    saved_at: datetime | None = Field(description="Its last update")


class StrategyUpdateTilesOut(OutModel):
    """The page's three tiles (choice 21)."""

    projects: int = Field(ge=0, description="Projects on the list")
    ready: int = Field(ge=0, description='Of those, the ready ones ("16 of 18 projects ready")')
    not_started: list[StrategyNotStartedOut] = Field(description="Others who haven't started")
    mine_up_to_date: list[StrategyUpToDateOut] = Field(description="Mine that are ready already")


class StrategyUpdatesOut(OutModel):
    """Status updates: one person's cards for the next meeting, and the tiles."""

    meeting_on: date
    meeting_at: datetime
    person: StrategyPersonOut | None = Field(
        description="Whose updates these are. null with sign-in off: everyone's"
    )
    is_me: bool
    can_save: bool = Field(description="I may save these: mine, or the Run tick; not a Viewer")
    ai_on: bool = Field(description="AI's drafts are switched on")
    hubspot_ready: bool = Field(
        description="HubSpot is set up and writing is on, so a save can write to HubSpot"
    )
    ready_words: str = Field(
        examples=["Ready means updated, or nothing new since the last update."]
    )
    places: list[StrategyUpdatePlaceOut]
    tiles: StrategyUpdateTilesOut
    items: list[StrategyUpdateOut] = Field(description="The cards, by deal name")


class StrategyTeamProjectOut(OutModel):
    """One project under a person's row in The team."""

    project_id: uuid.UUID
    deal_name: str
    company_name: str | None
    group: Literal["bd", "cr"]
    focus: bool
    status: str | None = Field(description="The status as it stands")
    saved_at: datetime | None = Field(description="Its last update")
    ready: bool
    ready_reason: ReadyReason | None
    state: TeamProjectState = Field(
        description="up_to_date (ready), draft_waiting, or not_saved (HubSpot didn't take it)"
    )


class StrategyTeamRowOut(OutModel):
    """One person in The team (choice 21)."""

    person: StrategyPersonOut
    role: str = Field(examples=["BD rep"], description="BD rep, CR rep, or BD and CR rep")
    total: int = Field(ge=0)
    ready: int = Field(ge=0, description='"2 of 4 ready"')
    mark: TeamMark
    last_saved_at: datetime | None
    reminded_today: bool = Field(description='Remind was pressed for them today: "Reminded"')
    is_me: bool = Field(description='My own row: "Check yours"')
    can_remind: bool = Field(
        description="I may press Remind: not me, not ready, not reminded today, not a Viewer"
    )
    projects: list[StrategyTeamProjectOut]


class StrategyTeamOut(OutModel):
    """The team tab: a row for each person who owns a project on the list."""

    meeting_on: date
    rows: list[StrategyTeamRowOut] = Field(description="By name")


class StrategyUpdateCountOut(OutModel):
    """The side menu's count on Status updates (choice 1)."""

    meeting_on: date
    to_check: int = Field(ge=0, description="My updates for the next meeting that wait for me")


class StrategyNextActionIn(BaseModel):
    """The rep's own next action."""

    model_config = ConfigDict(extra="forbid")

    what: str = Field(min_length=1, max_length=NEXT_ACTION_MAX)
    due_on: date | None = None
    owner_id: uuid.UUID | None = Field(None, description="Someone on the team. null: nobody")


class StrategyFillIn(BaseModel):
    """ "Don't fill" (false) or "Fill it" (true) on AI's suggestion."""

    model_config = ConfigDict(extra="forbid")

    field: FillName
    fill: StrictBool


class StrategyDealFieldsIn(BaseModel):
    """Edit's deal fields. Only the fields sent change. null clears the strategy date or the
    rating; the others need a value."""

    model_config = ConfigDict(extra="forbid")

    group: Literal["bd", "cr"] | None = None
    focus: StrictBool | None = None
    take_off: StrictBool | None = Field(None, description='"Take it off the list"')
    strategy_on: date | None = None
    close_on: date | None = Field(None, description="Contract by: HubSpot's close date")
    amount_cents: int | None = Field(None, ge=1, le=AMOUNT_CENTS_MAX)
    rating: int | None = Field(None, ge=1, le=5)


class StrategyUpdateEditIn(BaseModel):
    """A change to one card. Only what is sent changes. Nothing goes to HubSpot until it is
    saved."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(ge=0, description="The card's version. 0: no draft saved yet")
    choice: UpdateChoice | None = None
    own_text: str | None = Field(None, min_length=1, max_length=STATUS_TEXT_MAX)
    next_action: StrategyNextActionIn | None = Field(
        None,
        description="The rep's own. To keep the one there now, send now.action. Sent as null: "
        "back to the draft's",
    )
    no_next_action: StrictBool | None = Field(
        None,
        description="true: no next action. A save keeps none and never the draft's; one there "
        "now is emptied (a HubSpot field can't be). Not with next_action. false: as next_action "
        "says",
    )
    fills: list[StrategyFillIn] = Field(default_factory=list, max_length=3)
    fields: StrategyDealFieldsIn | None = None
    undo_fields: list[DealFieldName] = Field(
        default_factory=list,
        max_length=7,
        description="The rep's own changes to drop, so the fields stay as they are",
    )


class StrategyUpdatePickIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: uuid.UUID
    version: int = Field(ge=0, description="The card's version, as the page has it")


class StrategyUpdatesPreviewIn(BaseModel):
    """The updates to save: one, or every ready one."""

    model_config = ConfigDict(extra="forbid")

    items: list[StrategyUpdatePickIn] = Field(min_length=1, max_length=SAVE_MOST)


class StrategySaveChangeOut(OutModel):
    """One thing a save changes, and where."""

    field: SaveFieldName
    label: str = Field(examples=["Contract by"])
    where: SavedWhere
    before: str | None = Field(
        description="As it stands: HubSpot's value now for a HubSpot field. In HubSpot's own "
        "form: a day as YYYY-MM-DD, an amount in dollars, a rating as a digit, a group as bd or cr"
    )
    after: str | None = Field(description="What it becomes, in the same form. null: emptied")
    written: bool = Field(description="false: it stays as it is, with the reason")
    reason: str | None = Field(description="Why it isn't written, in plain words")
    fill: bool = Field(description="AI's fill of an empty field")


class StrategySavePreviewItemOut(OutModel):
    """What saving one update would do. Nothing is saved yet."""

    project_id: uuid.UUID
    update_id: uuid.UUID
    version: int = Field(ge=1, description="Send it back with the save")
    write_id: uuid.UUID | None = Field(
        description="HubSpot's preview, to send with the save. null: nothing goes to HubSpot"
    )
    changes: list[StrategySaveChangeOut]
    problem: str | None = Field(description="Why it can't be saved now, in plain words")


class StrategySavePreviewOut(OutModel):
    items: list[StrategySavePreviewItemOut]


class StrategySaveItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: uuid.UUID
    version: int = Field(ge=1, description="The version the preview gave")
    write_id: uuid.UUID | None = Field(None, description="The preview's, when it gave one")


class StrategySaveIn(BaseModel):
    """The previewed updates to save, after the website's 5-second hold."""

    model_config = ConfigDict(extra="forbid")

    items: list[StrategySaveItemIn] = Field(min_length=1, max_length=SAVE_MOST)


class StrategySaveResultOut(OutModel):
    """One update after its save."""

    project_id: uuid.UUID
    saved: bool
    problem: str | None = Field(
        description="Why it wasn't saved, in plain words. The card's state says whether HubSpot "
        "didn't take it (not_saved: Try again) or nothing was tried (it changed since the check)"
    )
    card: StrategyUpdateOut


class StrategySaveOut(OutModel):
    items: list[StrategySaveResultOut]


class StrategyRemindIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    person_id: uuid.UUID


class StrategyRemindOut(OutModel):
    person: StrategyPersonOut
    reminded_on: date = Field(description="Today, in Melbourne: the next Remind is tomorrow")
