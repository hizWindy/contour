"""What the Strategy meeting's routes take and give (PLAN-V38). Every answer field is always sent
(`OutModel`). Days are Melbourne dates, and moments are UTC with their zone. Money, when a later
part adds it, is whole cents as integers: never a float.

Shared by the lanes (PLAN-V38 "How to work this plan"): Part 1 has the person, the meeting's
settings and the Now tile. Each lane adds its own models under its own heading.
"""

import uuid
from datetime import date, datetime
from typing import Final, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StrictBool, model_validator

from apps.strategy_meeting.action_rules import (
    ChangeKind as ActionChangeKind,
)
from apps.strategy_meeting.action_rules import (
    Group,
    MarkKind,
    Status,
    Tab,
    TaskState,
    View,
    Where,
)
from apps.strategy_meeting.check_rules import RuleBy, RuleKey, SuggestKind, Verdict
from apps.strategy_meeting.cycle import Phase
from apps.strategy_meeting.rules import ChangeKind, DateKind, GroupKey, ReasonKind, SectionKey
from core.api.models import (
    INT32_MAX,
    OutModel,
    SafeText,
    no_default_in_types,
    optional_in_types,
)
from core.config import CLOCK_PATTERN, MeetingDay, MeetingEvery, VoiceTool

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


class StrategyMinutesPersonOut(OutModel):
    """Someone who can get the minutes: an active account with a Contour address."""

    id: uuid.UUID = Field(description="Pick them by this in `minutes_to`")
    name: str
    email: str = Field(
        description="Their Contour address: the one Meeting settings saves",
        examples=["jo.sample@example.test"],
    )


class StrategyMinutesPeopleOut(OutModel):
    """Who can get the minutes: Meeting settings' "Who also gets the minutes" to pick from."""

    people: list[StrategyMinutesPersonOut] = Field(
        description="Every active account with a Contour address, by name"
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
    quarter_cents: int = Field(
        ge=0,
        description="This quarter's total of the key projects, BD and Client relations together, "
        "in whole cents: Key projects' This quarter tile (PLAN-V38 T7-2)",
    )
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


# --- Part 2: Key projects (choices 8 to 17) ------------------------------------------------------

SET_UP_MAX: Final = 200  # deals in one "Set up Key projects"
DEAL_ID_PATTERN: Final = r"^[0-9A-Za-z_-]{1,32}$"
FIRST_DAY: Final = date(2000, 1, 1)
LAST_DAY: Final = date(2100, 12, 31)

StrategyFact = Literal[
    "value",
    "close_on",
    "strategy_on",
    "rating",
    "group",
    "focus",
    "status",
    "next_action",
    "bd_rep",
    "cr_rep",
    "location",
    "description",
]


class StrategyRepOut(OutModel):
    """A rep or an action's owner, by name: the account when the person has one here."""

    account_id: uuid.UUID | None = Field(description="Their Contour HQ account. null: none")
    name: str = Field(examples=["Jo Sample"])


class StrategyNextActionOut(OutModel):
    """A project's next action: an open action from a meeting (the one due first), else the next
    action of the last status update, else the deal's next step in HubSpot."""

    what: str
    due_on: date | None
    owner: StrategyRepOut | None
    late: bool = Field(description="Its due day is before today")
    source: Literal["action", "update", "hubspot"]


class StrategyChangeOut(OutModel):
    """One change since the last meeting's copy of the list. Money in whole cents."""

    kind: ChangeKind = Field(
        description="new: not on the last meeting's list. value, strategy_on, close_on, section: "
        "that changed, from and to"
    )
    from_cents: int | None
    to_cents: int | None
    from_on: date | None
    to_on: date | None
    from_section: SectionKey | None
    to_section: SectionKey | None


class StrategyProjectOut(OutModel):
    """One row of the grid: the prototype's seven columns, its marks and what changed. Money is
    whole cents. Every name is from Contour HQ's copy of HubSpot or its own tables."""

    id: uuid.UUID
    hubspot_deal_id: str
    deal_name: str = Field(description="The project")
    company_name: str | None
    location: str | None = Field(
        description="The mapped location field, else the company's city (TBC)"
    )
    stage: str | None = Field(description="The deal's stage in HubSpot")
    group: GroupKey
    section: SectionKey
    focus: bool = Field(description="Focus follow-up (BD only)")
    amount_cents: int | None = Field(
        description="The deal's value. null: none, or one that can't be read: it adds nothing to "
        "a total"
    )
    strategy_on: date | None = Field(description="Strategy by")
    close_on: date | None = Field(description="Contract by: the deal's close date")
    date_kind: DateKind = Field(
        description="Which date places it: strategy (BD with a strategy date) or close"
    )
    date_on: date | None = Field(description="That date")
    date_passed: bool = Field(description="That date is before today: it stays this quarter")
    date_moves: int = Field(ge=0, description="How often that date moved over recent meetings")
    date_moved: bool = Field(description="It moved as often as the rule's number or more")
    after_next_quarter: bool = Field(
        description="Its date is after next quarter: it shows in next quarter with its date"
    )
    rating: int | None = Field(ge=1, le=5)
    status: str | None = Field(description="The status update")
    status_on: date | None = Field(description="When the last status update was saved")
    my_draft: bool = Field(description="My update for the next meeting waits for my check")
    ready: bool = Field(description="Updated, or nothing new since the last update (choice 19)")
    bd_rep: StrategyRepOut | None = Field(description="The deal's owner in HubSpot")
    cr_rep: StrategyRepOut | None = Field(description="The Client relations rep")
    mine: bool = Field(description="I own its update: its BD rep or its Client relations rep")
    can_change: bool = Field(
        description="I may move it or take it off: the Run tick, or it is mine (never a Viewer)"
    )
    next_action: StrategyNextActionOut | None
    new: bool = Field(description="Not on the last meeting's list")
    talk_first: bool = Field(description="It has a Talk about these first card")
    value_change_cents: int | None = Field(
        description="The value's change since the last meeting, when known then and now"
    )
    changes: list[StrategyChangeOut] = Field(description="Since the last meeting. Empty: none")
    in_the_news: bool = Field(description="News that matters is written for it (Part 6)")
    in_copy: bool = Field(description="Its deal is in Contour HQ's copy of HubSpot now")
    hubspot_url: str | None
    version: int = Field(ge=1, description="Send it back with a change")


class StrategySectionOut(OutModel):
    """One section of a group, with its count and total: the sum of its rows."""

    key: SectionKey
    name: str = Field(examples=["To contract this quarter"])
    quarter: Literal["this", "next"] | None = Field(description="null: Focus follow-up")
    count: int = Field(ge=0)
    total_cents: int = Field(ge=0)
    no_value: int = Field(ge=0, description="Rows with no value, left out of the total")
    projects: list[StrategyProjectOut] = Field(
        description="By date, the soonest first, then the biggest value"
    )


class StrategyGroupOut(OutModel):
    """A tab: Business development or Client relations. Its total is the sum of its sections."""

    key: GroupKey
    name: str = Field(examples=["Business development"])
    count: int = Field(ge=0)
    total_cents: int = Field(ge=0)
    no_value: int = Field(ge=0)
    sections: list[StrategySectionOut]


class StrategyQuarterOut(OutModel):
    """A quarter, BD and CR together: its sections' rows."""

    first_day: date
    last_day: date
    words: str = Field(description="By its months", examples=["Oct to Dec 2026"])
    count: int = Field(ge=0)
    total_cents: int = Field(ge=0)
    no_value: int = Field(ge=0)
    change_cents: int | None = Field(
        description="This quarter only: the change since the last meeting's copy. null: no "
        "meeting yet, or it was in another quarter"
    )


class StrategyReasonOut(OutModel):
    kind: ReasonKind
    words: str = Field(examples=["Contract by passed 12 days ago."])
    source: str = Field(
        description="Where its fact is from", examples=["HubSpot: contract by 3 Dec"]
    )


class StrategyCardOut(OutModel):
    """A "Talk about these first" card: code's reasons, and AI's question when it is written."""

    project_id: uuid.UUID
    company_name: str | None
    deal_name: str
    group: GroupKey
    section: SectionKey
    reasons: list[StrategyReasonOut] = Field(description="The strongest first")
    ask: StrategyRepOut | None = Field(
        description="Who to ask: the BD rep, or the Client relations rep for CR"
    )
    question: str | None = Field(
        description="AI's question, written ahead after a HubSpot copy and checked. null: off, "
        "not written, or not for these facts",
        examples=["What is the new strategy date?"],
    )
    # PLAN-V40 T6-5 (choice 45): what the card's button needs. A card's save needs no version:
    # the server reads the project's update itself at the check and the save (T6-7).
    company_key: str | None = Field(
        description="The company's key, as /companies/<key> uses it, for Prep a call. null: the "
        "deal isn't in the copy, or it has no company there",
        examples=["101"],
    )

    model_config = ConfigDict(json_schema_extra=optional_in_types("company_key"))


class StrategyDroppedOut(OutModel):
    """A project on the last meeting's list that isn't on it now."""

    hubspot_deal_id: str
    deal_name: str
    company_name: str | None
    section: SectionKey
    amount_cents: int | None


class StrategyChangesOut(OutModel):
    """What changed since the last meeting's copy (choice 13)."""

    since_on: date = Field(description="The last meeting's day")
    projects: int = Field(ge=0, description="Rows on the list now with a change")
    new: int = Field(ge=0)
    taken_off: int = Field(ge=0)
    values_up: int = Field(ge=0)
    values_down: int = Field(ge=0)
    dates_moved: int = Field(ge=0)
    sections_moved: int = Field(ge=0)
    words: str = Field(examples=["2 new, 2 values up and 2 dates moved."])
    dropped: list[StrategyDroppedOut]


class StrategyNotShownOut(OutModel):
    """Deals the list can't show: they have no company in HubSpot (choice 10)."""

    count: int = Field(ge=0)
    as_of: datetime = Field(description="The full HubSpot copy that counted them")


class StrategyProjectsOut(OutModel):
    """Key projects' page: the tiles' numbers, the cards, the two tabs and their sections. From
    Contour HQ's own tables and its copy of HubSpot: no AI request and no HubSpot request.
    Search, Everyone or Mine and "Show only these" are the website's: each row carries what they
    need (names, place, reps, `mine` and `changes`)."""

    today: date
    meeting_on: date = Field(description="The meeting the week is heading to")
    meeting_at: datetime
    this_quarter: StrategyQuarterOut
    next_quarter: StrategyQuarterOut
    groups: list[StrategyGroupOut] = Field(description="BD, then CR")
    cards: list[StrategyCardOut] = Field(description="Talk about these first, in order")
    changes: StrategyChangesOut | None = Field(description="null: no meeting yet")
    count: int = Field(ge=0, description="Projects on the list")
    copied_at: datetime | None = Field(description="The last good HubSpot copy. null: none yet")
    not_shown: StrategyNotShownOut | None = Field(description="null: no full copy yet")
    can_run: bool = Field(description="The Run tick, and not a Viewer: Add, Set up, Edit")
    moved_times: int = Field(ge=2, description="The rule's number for Moved")
    # Part 6 (lane L): the monthly check's tile and the realistic total, defined under its heading.
    list_check: "StrategyListCheckTileOut | None" = Field(
        description="The monthly check's tile (Keep the list right), for the Run tick. null: no "
        "check yet, or not the Run tick: the row has three tiles"
    )
    realistic_total: "StrategyRealisticTotalOut | None" = Field(
        description="This quarter's likely range and its Why?. null: AI's realistic total is "
        "switched off: nothing shows, and no gap"
    )


class StrategySourceOut(OutModel):
    """Where one of the panel's facts is from."""

    fact: StrategyFact
    where: Literal["hubspot", "contour", "nowhere"]
    words: str = Field(examples=["From HubSpot's Amount."])


class StrategyHistoryOut(OutModel):
    """One line of a project's history (choice 8)."""

    at: datetime
    field: str = Field(
        description="added, taken_off, group, focus, rating, strategy_on, cr_rep, talk_first, "
        "close_date (Contract by) or next_action (the last two from a card's save, PLAN-V40 T6-7)"
    )
    from_value: str | None
    to_value: str | None
    via: str = Field(description="hand, set_up, update, hubspot, list_check or meeting")
    by: StrategyPersonOut | None = Field(description="null: HubSpot, a job, or sign-in is off")


# --- Part 6: the win plan, the handover note and news (T6-1, T6-2, T6-4) -------------------------

WinPlanState = Literal["ready", "waiting", "failed", "off", "no_report", "unavailable"]
WinPlanLineKind = Literal["who_decides", "what_to_pitch", "main_risk"]
WinPlanSourceKind = Literal["report", "call", "meeting", "news"]
HandoverState = Literal["writing", "ready"]
NewsKind = Literal["lease", "move", "hiring", "funding", "new_leader"]
HANDOVER_PART_MAX: Final = 2_600  # characters of one part a person writes


class StrategyResearchOut(OutModel):
    """The company's Research report, and what Research needs to start one: the website opens
    Research with these."""

    company_name: str = Field(examples=["Northwind"])
    city: str | None
    domain: str | None = Field(description="Its website's domain", examples=["northwind.com.au"])
    hubspot_id: str | None = Field(description="The company's id in HubSpot")
    report_id: uuid.UUID | None = Field(description="Its current report. null: none yet")
    report_on: date | None = Field(description="The day that report was finished")


class StrategyWinPlanLineOut(OutModel):
    """One line of the win plan, with what it rests on."""

    kind: WinPlanLineKind
    label: str = Field(examples=["Who decides"])
    text: str = Field(examples=["Their CFO, then the board."])
    source: str = Field(description="What it rests on", examples=["Research report, 3 Dec"])
    source_kind: WinPlanSourceKind
    source_url: str | None = Field(
        description="The news page, or the call in HubSpot. null: the report (by report_id)"
    )


class StrategyWinPlanOut(OutModel):
    """A project's win plan (T6-1), written ahead by AI from the company's Research report, its
    calls and its news. The page only reads it."""

    state: WinPlanState = Field(
        description="ready: the lines and questions. waiting: AI writes it at the next morning's "
        "run. failed: AI couldn't, and tries again then. off: AI's win plan is switched off. "
        "no_report: the company has no Research report yet. unavailable: Research can't be read"
    )
    words: str | None = Field(
        description="What to show instead of the lines, in plain words. null when ready",
        examples=["No Research report yet."],
    )
    lines: list[StrategyWinPlanLineOut] = Field(
        description="Who decides, what to pitch and the main risk, in that order. A line that "
        "didn't pass the checks is left out. Empty unless ready"
    )
    questions: list[str] = Field(description="Up to 2 questions to ask in the meeting")
    ai_written: bool
    made_at: datetime | None
    research: StrategyResearchOut | None = Field(
        description="The company for Research. null: there is none to research"
    )
    can_research: bool = Field(
        description="I may start a research: the Research tick, and not a Viewer"
    )


class StrategyHandoverOut(OutModel):
    """A project's handover note (T6-2): written when it moved from BD to CR, from its history,
    in three parts. A draft a person edits."""

    state: HandoverState = Field(
        description="writing: it is being written, in a few seconds (the parts are empty; read "
        "the panel again). ready: the parts"
    )
    who: str = Field(description="Who's who")
    promised: str = Field(description="What we promised")
    watch: str = Field(description="Watch out for")
    ai_written: bool = Field(
        description="AI wrote it, or some of it. False: code's own draft from its history"
    )
    ai_writing: bool = Field(
        description="It is being written, by AI (AI's handover note is on): the page shows AI at "
        "work. False: it is ready, or code is drafting it from its history"
    )
    edited: bool = Field(description="A person edited it since: Edited by you")
    edited_by: StrategyPersonOut | None
    edited_at: datetime | None
    moved_on: date = Field(description="The day it moved from BD to CR")
    line: str = Field(
        description="Ready to show above the parts: who handed it to whom, and how it was written",
        examples=["Written by AI when Jo handed it to Sam on 2 Dec."],
    )
    can_edit: bool = Field(description="The Run tick, or the project is mine (never a Viewer)")
    version: int = Field(ge=1, description="Send it back with an edit")


class StrategyHandoverIn(BaseModel):
    """The handover note as a person edited it, with the version they saw."""

    model_config = ConfigDict(extra="forbid")

    who: SafeText = Field(max_length=HANDOVER_PART_MAX, description="Who's who")
    promised: SafeText = Field(max_length=HANDOVER_PART_MAX, description="What we promised")
    watch: SafeText = Field(max_length=HANDOVER_PART_MAX, description="Watch out for")
    version: int = Field(ge=1, le=INT32_MAX)

    @model_validator(mode="after")
    def check_some_words(self) -> Self:
        if not (self.who.strip() or self.promised.strip() or self.watch.strip()):
            raise ValueError("Write something in at least one part.")
        return self


class StrategyNewsItemOut(OutModel):
    """One piece of news that matters, with its page."""

    kind: NewsKind
    kind_label: str = Field(examples=["Lease"])
    what: str = Field(examples=["Northwind signed a lease for two floors in Docklands."])
    why_it_matters: str = Field(
        description="One line on why it matters",
        examples=["A new lease often comes with a fit-out."],
    )
    happened_on: date
    url: str
    site: str = Field(examples=["afr.com"])


class StrategyNewsOut(OutModel):
    """News that matters at a project's company (T6-4), searched weekly by AI. The page only
    reads it."""

    items: list[StrategyNewsItemOut] = Field(description="The newest first, 3 at most")
    searched_at: datetime
    ai_written: bool


class StrategyProjectPanelOut(OutModel):
    """A project's panel: its row, the section's name, its card, where each fact is from, the
    description and its history."""

    project: StrategyProjectOut
    group_name: str
    section_name: str
    card: StrategyCardOut | None
    since_on: date | None = Field(description="The last meeting's day. null: none yet")
    description: str | None = Field(description="The mapped description field")
    sources: list[StrategySourceOut]
    history: list[StrategyHistoryOut] = Field(description="The newest 20, newest first")
    # Part 6: the Win plan tab, the handover note and news, written ahead (no AI when it opens).
    # Optional in the website's types only, so its test data written before them still type-checks.
    win_plan: StrategyWinPlanOut | None = Field(
        None, description="null: none for this project (Research isn't part of this Contour)"
    )
    handover: StrategyHandoverOut | None = Field(
        None, description="null: it hasn't moved from BD to CR"
    )
    news: StrategyNewsOut | None = Field(
        None, description="null: no news that matters, or AI's news is switched off"
    )
    # PLAN-V40 Part 6: the Actions and Meetings tabs' counts. Their rows are two reads of their
    # own (`/projects/{project_id}/actions` and `/meetings`), so this read stays quick.
    action_count: int = Field(
        0,
        ge=0,
        description='Its actions from every meeting, open and done: "Actions 2"',
        json_schema_extra=no_default_in_types,
    )
    meeting_count: int = Field(
        0,
        ge=0,
        description='The meetings that had a note, an action or a change for it: "Meetings 2"',
        json_schema_extra=no_default_in_types,
    )

    model_config = ConfigDict(
        json_schema_extra=optional_in_types(
            "win_plan", "handover", "news", "action_count", "meeting_count"
        )
    )


class StrategyProjectStateOut(OutModel):
    """A project after a change: its list fields and its new version."""

    id: uuid.UUID
    hubspot_deal_id: str
    deal_name: str
    company_name: str | None
    group: GroupKey
    focus: bool
    rating: int | None
    strategy_on: date | None
    on_list: bool
    version: int


class StrategyDealOut(OutModel):
    """An open deal that isn't on the list, for "Set up Key projects" and "Add to Key projects"."""

    hubspot_deal_id: str
    deal_name: str
    company_name: str | None
    amount_cents: int | None
    close_on: date | None
    pipeline: str | None
    stage: str | None
    owner: str | None = Field(description="The deal's owner in HubSpot, by name")
    group: GroupKey = Field(description="Its starting group: a guess from its pipeline (TBC)")
    taken_off_on: date | None = Field(
        description="When it was taken off the list. Set up leaves these unticked"
    )


class StrategySuggestedOut(OutModel):
    """The suggested first list (choice 9): open deals of the rule's value or more, by rules."""

    min_value_cents: int = Field(ge=0, examples=[200000000])
    deals: list[StrategyDealOut] = Field(description="The biggest first")
    more: bool = Field(description="More deals qualify than the list shows")


class StrategyDealsOut(OutModel):
    deals: list[StrategyDealOut]


class StrategySetUpOut(OutModel):
    added: int = Field(ge=0)
    already: int = Field(ge=0, description="On the list already")
    not_found: list[str] = Field(description="Deal ids that aren't open in the copy")


class StrategyProjectAddIn(BaseModel):
    """A deal to add to the list."""

    model_config = ConfigDict(extra="forbid")

    hubspot_deal_id: str = Field(pattern=DEAL_ID_PATTERN, max_length=32, examples=["9"])
    group: GroupKey | None = Field(None, description="null: the guess from its pipeline")
    focus: StrictBool = Field(False, description="Focus follow-up (BD only)")


class StrategySetUpIn(BaseModel):
    """The deals to put on the list, from "Set up Key projects"."""

    model_config = ConfigDict(extra="forbid")

    deals: list[StrategyProjectAddIn] = Field(min_length=1, max_length=SET_UP_MAX)


class StrategyProjectRestoreIn(BaseModel):
    """Undo of "Take it off the list" (PLAN-V40 T6-7)."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(ge=1, le=INT32_MAX, description="The version the take off gave")


class StrategyProjectMoveIn(BaseModel):
    """A move: send only what changes, with the version you saw. `rating` or `strategy_on` sent
    as null clears it."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(ge=1, le=INT32_MAX)
    group: GroupKey | None = None
    focus: StrictBool | None = None
    rating: int | None = Field(None, ge=1, le=5)
    strategy_on: date | None = Field(None, ge=FIRST_DAY, le=LAST_DAY)

    @model_validator(mode="after")
    def _no_blank_group(self) -> Self:
        for name in ("group", "focus"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} can't be empty")
        return self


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
# The field a card on Key projects saves, and nothing else (PLAN-V40 T6-5 and T6-7): its date or
# its next action.
OnlyField = Literal["strategy_on", "close_date", "next_action"]
ONLY_WORDS: Final = (
    "A card's change on Key projects: the one field it saves, and nothing else: strategy_on "
    "(Strategy by), close_date (Contract by) or next_action. Never the status words, the choice, "
    "AI's fills or the update's other changes. Left out: the whole update"
)
CARD_CHECK_MAX: Final = 4_000  # characters of a sealed card check (`card_check.py`)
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


class StrategyUpdateNextActionOut(OutModel):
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
    next_action: StrategyUpdateNextActionOut | None = Field(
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
    action: StrategyUpdateNextActionOut | None = Field(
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
    section: SectionKey = Field(
        description="Its section on Key projects, as the grid has it: the card's colour mark"
    )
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
    next_action: StrategyUpdateNextActionOut | None = Field(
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
    section: SectionKey = Field(
        description="Its section on Key projects, as the grid has it: the row's colour mark"
    )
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
    version: int | None = Field(
        None,
        ge=0,
        description="The card's version, as the page has it. A whole update's: left out for a "
        "card's change (`only`), as the server reads the update itself",
    )


class StrategyCardValueIn(BaseModel):
    """A card's new value on Key projects (PLAN-V40 T6-7): only the field `only` names."""

    model_config = ConfigDict(extra="forbid")

    strategy_on: date | None = Field(
        None, ge=FIRST_DAY, le=LAST_DAY, description="Strategy by: the new date"
    )
    close_on: date | None = Field(
        None, ge=FIRST_DAY, le=LAST_DAY, description="Contract by: HubSpot's close date"
    )
    next_action: StrategyNextActionIn | None = Field(
        None, description="The next action: what, by when and who on the team"
    )


# The value each card field takes (`StrategyCardValueIn`).
CARD_VALUES: Final[dict[OnlyField, str]] = {
    "strategy_on": "strategy_on",
    "close_date": "close_on",
    "next_action": "next_action",
}


class StrategyUpdatesPreviewIn(BaseModel):
    """The updates to save: one, or every ready one. With `only` and `value`: one card's change on
    Key projects, checked and not written anywhere (PLAN-V40 T6-7)."""

    model_config = ConfigDict(extra="forbid")

    items: list[StrategyUpdatePickIn] = Field(min_length=1, max_length=SAVE_MOST)
    only: list[OnlyField] | None = Field(None, min_length=1, max_length=1, description=ONLY_WORDS)
    value: StrategyCardValueIn | None = Field(
        None, description="A card's change (`only`): the new value of that one field"
    )

    @model_validator(mode="after")
    def _a_card_or_whole_updates(self) -> Self:
        if self.only is None:
            if self.value is not None:
                raise ValueError("Send a value only with a card's change.")
            if any(item.version is None for item in self.items):
                raise ValueError("Send each card's version.")
            return self
        if len(self.items) != 1:
            raise ValueError("A card's change is for one project.")
        if self.items[0].version is not None:
            raise ValueError("Leave out the version for a card's change.")
        wanted = CARD_VALUES[self.only[0]]
        given = (
            {name for name in CARD_VALUES.values() if getattr(self.value, name) is not None}
            if self.value is not None
            else set()
        )
        if given != {wanted}:
            raise ValueError("Send the new value of that one field, and nothing else.")
        return self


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

    model_config = ConfigDict(json_schema_extra=optional_in_types("card_check"))

    project_id: uuid.UUID
    update_id: uuid.UUID | None = Field(
        description="null: a card's check on a project with no update yet (a check makes none)"
    )
    version: int = Field(
        ge=0,
        description="A whole update's: send it back with the save. A card's check: the update's "
        "version now, for information (0: none yet)",
    )
    write_id: uuid.UUID | None = Field(
        description="A whole update's: HubSpot's preview, to send with the save. null: nothing "
        "goes to HubSpot, or a card's check (its card_check holds HubSpot's preview)"
    )
    card_check: str | None = Field(
        None,
        description="A card's check (`only`): what it checked, sealed. Send it back with the "
        "save, as it is: the save writes exactly that. null: a whole update's check, or one "
        "that can't be saved (problem says why)",
    )
    changes: list[StrategySaveChangeOut]
    problem: str | None = Field(description="Why it can't be saved now, in plain words")


class StrategySavePreviewOut(OutModel):
    items: list[StrategySavePreviewItemOut]


class StrategySaveItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: uuid.UUID
    version: int | None = Field(
        None, ge=1, description="A whole update's: the version the preview gave"
    )
    write_id: uuid.UUID | None = Field(
        None, description="A whole update's: the preview's, when it gave one"
    )
    card_check: str | None = Field(
        None,
        min_length=1,
        max_length=CARD_CHECK_MAX,
        description="A card's save (`only`): the check's card_check, as it came",
    )


class StrategySaveIn(BaseModel):
    """The previewed updates to save, after the website's 5-second hold. With `only`: one card's
    change, as its check sealed it (PLAN-V40 T6-7): send the same `only` the check had."""

    model_config = ConfigDict(extra="forbid")

    items: list[StrategySaveItemIn] = Field(min_length=1, max_length=SAVE_MOST)
    only: list[OnlyField] | None = Field(None, min_length=1, max_length=1, description=ONLY_WORDS)

    @model_validator(mode="after")
    def _a_card_or_whole_updates(self) -> Self:
        if self.only is None:
            if any(item.version is None or item.card_check is not None for item in self.items):
                raise ValueError("Send each card's version, and no card check.")
            return self
        if len(self.items) != 1:
            raise ValueError("A card's change is for one project.")
        (item,) = self.items
        if item.card_check is None or item.version is not None or item.write_id is not None:
            raise ValueError("Send the card's check as it came, and nothing else.")
        return self


class StrategySaveResultOut(OutModel):
    """One update after its save."""

    project_id: uuid.UUID
    saved: bool
    problem: str | None = Field(
        description="Why it wasn't saved, in plain words. The card's state says whether HubSpot "
        "didn't take it (not_saved: Try again) or nothing was tried (it changed since the check)"
    )
    card: StrategyUpdateOut
    where: SavedWhere | None = Field(
        description="A save of named fields (`only`) that was saved: hubspot when any of it "
        'went to HubSpot ("Saved to HubSpot."), else contour ("Saved in Contour HQ."). null: a '
        "whole update's save, or it wasn't saved"
    )

    model_config = ConfigDict(json_schema_extra=optional_in_types("where"))


class StrategySaveOut(OutModel):
    items: list[StrategySaveResultOut]


class StrategyRemindIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    person_id: uuid.UUID


class StrategyRemindOut(OutModel):
    person: StrategyPersonOut
    reminded_on: date = Field(description="Today, in Melbourne: the next Remind is tomorrow")


# --- Part 5: Actions (choice 29) -----------------------------------------------------------------

ACTIONS_PAGE_MAX: Final = 200  # the most rows one page of Actions holds
ACTIONS_CHANGE_MAX: Final = 25  # the most actions one "Mark 2 done" or "Close both" changes

StrategyActionView = View
StrategyActionTab = Tab
StrategyActionStatus = Status
StrategyActionGroup = Group
StrategyActionMarkKind = MarkKind
StrategyTaskState = TaskState
StrategyChangeWhere = Where
StrategyActionChange = ActionChangeKind  # what several at once may do


class StrategyActionMarkOut(OutModel):
    """The mark beside a row's date."""

    kind: StrategyActionMarkKind = Field(description="For its colour")
    words: str = Field(examples=["Late · due Fri 5 Dec", "Tomorrow", "Done · in HubSpot"])


class StrategyLooksDoneOut(OutModel):
    """AI task 5's proof that an open action looks done. Nothing is ticked until a person clicks
    Mark done."""

    proof: str = Field(
        description="Code's line around a quote AI found in a call log, a meeting or a deal "
        "change in Contour HQ's copy of HubSpot",
        examples=['Sam Sample\'s call note from Wed 16 Dec, 11:40 am says "the letter was sent".'],
    )
    found_at: datetime = Field(description="When the morning job found it, in UTC")


class StrategyReplacedByOut(OutModel):
    """The newer action that replaces this one."""

    id: uuid.UUID
    what: str
    meeting_on: date = Field(description="The meeting the newer action is from")
    words: str = Field(
        examples=["A newer action from 16 Dec replaces this: Send the second layout option."]
    )


# --- Part 6: a head start on each action (T6-5, AI task 9) ---------------------------------------

StrategyHeadStartKind = Literal["email", "call", "times"]


class StrategyHeadStartEmailOut(OutModel):
    """An email AI drafted, for the owner to copy into their own email. Contour HQ never sends
    it."""

    to: str = Field(
        description="Who it's to: their name, job title and company. Never an address",
        examples=["Lena Sample, CFO, Northwind"],
    )
    subject: str = Field(examples=["Workshop dates for January"])
    body: str = Field(
        description="The greeting, the paragraphs and the sign-off, a blank line between each",
        examples=["Hi Lena,\n\nThank you for the good news from the board.\n\nKind regards,\nSam"],
    )


class StrategyHeadStartCallOut(OutModel):
    """What to say on the call, and the full call prep."""

    open_with: str = Field(examples=["Ask how the board meeting went."])
    ask: str = Field(examples=["Who leads the strategy on their side, and when can we start?"])
    have_ready: str = Field(examples=["The workshop dates and the proposal."])
    prep_link: str | None = Field(
        description="The full call prep, on the company's page. None: I don't have the "
        "Companies and Call prep ticks",
        examples=["/companies/101?prep=1"],
    )


class StrategyFreeTimeOut(OutModel):
    """One free time in the owner's own Outlook calendar, found by code."""

    starts_at: datetime = Field(description="In UTC: send it back as it is to book it")
    ends_at: datetime
    label: str = Field(examples=["Thu 18 Dec, 10:00 am"])


class StrategyHeadStartTimesOut(OutModel):
    """Free times to book a meeting with the client, from the owner's own Outlook calendar."""

    legend: str = Field(examples=["Free in your Outlook", "Free in Jo's Outlook"])
    slots: list[StrategyFreeTimeOut] = Field(
        description="1 to 3, the soonest first: still an hour away at least, and clear of the "
        "meetings the owner booked since. Empty once booked (see booked)"
    )
    minutes: int = Field(ge=1, description="How long the meeting is")
    title: str = Field(
        description="The meeting's title, as the invite says it",
        examples=["Northwind and Contour: Site walk"],
    )
    invite_words: str = Field(
        examples=[
            "The invite goes to their CFO, Lena Sample: a 1-hour site walk at their Melbourne "
            "office. Sending it marks the action done."
        ]
    )
    then_words: str | None = Field(
        description="What else sending it does, after Calendar's own words: the meeting is "
        "logged in HubSpot (while Calendar logs meetings there), and AI drafts its pre-read "
        "(while pre-reads are on and it has a HubSpot company). None: nothing else",
        examples=["The meeting is logged in HubSpot too, and AI drafts its pre-read."],
    )
    can_send: bool = Field(
        description="I may send the invite: it's my own action, from my own Outlook, with the "
        "Book meetings in Outlook tick, and I'm not a Viewer. False once booked"
    )
    why_not: str | None = Field(
        description="Why I can't send it, in plain words. None: I can, or it's booked",
        examples=["Only Jo can send it, from their own Outlook."],
    )
    booked: str | None = Field(
        description="The invite went from here, but the action isn't ticked yet (sending to "
        "HubSpot was off, or it didn't answer): the row shows these words instead of free "
        "times, and the action's own tick finishes it. None: not booked from here",
        examples=["Booked for Thu 18 Dec, 10:00 am. The action isn't ticked yet."],
    )


class StrategyHeadStartOut(OutModel):
    """AI task 9's head start on an open action, written ahead once the minutes were sent. The
    page shows it as AI wrote it, with "Written by AI"."""

    kind: StrategyHeadStartKind = Field(description="email, call or times")
    label: str = Field(
        description="The row's line",
        examples=["Email drafted", "Call prep ready", "3 free times to book", "Meeting booked"],
    )
    kind_words: str = Field(
        description="The pop-up's first line",
        examples=["Email drafted by AI", "Call prep by AI", "Free times found by AI"],
    )
    made_at: datetime | None = Field(description="When AI wrote it, in UTC")
    note: str | None = Field(
        description="AI's one line for the owner. None: nothing to add",
        examples=["Attach the second layout option before you send."],
    )
    email: StrategyHeadStartEmailOut | None = Field(description="The email kind's. Else None")
    call: StrategyHeadStartCallOut | None = Field(description="The call kind's. Else None")
    times: StrategyHeadStartTimesOut | None = Field(description="The times kind's. Else None")


class StrategyActionOut(OutModel):
    """One action on the Actions page."""

    id: uuid.UUID
    what: str = Field(examples=["Send the engagement letter"])
    company: str | None = Field(description="Its deal's company, as the copy has it")
    project: str | None = Field(description="Its deal's name")
    project_id: uuid.UUID | None
    hubspot_deal_id: str | None
    meeting_id: uuid.UUID
    meeting_on: date = Field(description="The meeting it was agreed at")
    from_words: str = Field(examples=["Northwind · from the 9 Dec meeting"])
    owner: StrategyPersonOut | None = Field(description="Who does it. None: the account is gone")
    mine: bool = Field(description="It is my action")
    due_on: date
    status: StrategyActionStatus = Field(
        description="open, done, or closed (a newer action replaces it)"
    )
    group: StrategyActionGroup = Field(
        description="late, this_week (today to Sunday), later, or done (done or closed)"
    )
    mark: StrategyActionMarkOut
    done_at: datetime | None = Field(description="When it was done or closed, in UTC")
    done_by: StrategyPersonOut | None = Field(
        description="Who ticked it. None: HubSpot's copy, or sign-in is off"
    )
    on_time: bool | None = Field(description="Done on or before its day. None: not done")
    task: StrategyTaskState = Field(
        description="Its HubSpot task: none (not sent yet: the minutes send it), sent, or gone "
        "(deleted in HubSpot)"
    )
    task_words: str | None = Field(
        description="What happens to its task, in plain words, when it isn't plain sent",
        examples=["When the minutes are sent, its HubSpot task is made and ticked done."],
    )
    looks_done: StrategyLooksDoneOut | None = Field(
        description="AI found proof it was done. None: no proof, Not yet was pressed, or it "
        "isn't open"
    )
    replaced_by: StrategyReplacedByOut | None = Field(
        description="A newer action replaces it: Close this one. Also on a closed one, for its "
        "history"
    )
    can_change: bool = Field(
        description="I may tick it, Undo it or close it: my own action, or the Run tick, and "
        "never a Viewer"
    )
    head_start: StrategyHeadStartOut | None = Field(
        description="AI task 9's head start (Part 6). None: AI task 9 is off, or the action has "
        "none to show now"
    )


class StrategyLateTileOut(OutModel):
    """Late: open actions past their day."""

    count: int = Field(ge=0)
    words: str = Field(examples=["Jo: 2 from 9 Dec. Newer actions replace both."])
    replaced: int = Field(ge=0, description="Of the late ones, those a newer action replaces")
    close_ids: list[uuid.UUID] = Field(
        description="The late ones a newer action replaces that I may close: the button's"
    )
    button: str | None = Field(
        description="Close it, Close both or Close all 3. None: nothing I may close",
        examples=["Close both"],
    )


class StrategyWeekTileOut(OutModel):
    """Due this week: open actions due from today to Sunday."""

    count: int = Field(ge=0)
    due_tomorrow: int = Field(ge=0)
    tomorrow_on: date
    words: str = Field(examples=["3 due tomorrow, Wed 17 Dec. AI has a head start on 4."])
    head_starts: int = Field(
        ge=0, description="Of these, the ones with a head start to show (AI task 9, Part 6)"
    )


class StrategyLooksDoneTileOut(OutModel):
    """Looks done: open actions AI found proof for, waiting for a person's click."""

    count: int = Field(ge=0)
    count_words: str = Field(examples=["None", "2 actions"])
    words: str = Field(
        examples=["Quillstone and Coastline: AI found proof in a call note or HubSpot."]
    )
    mark_ids: list[uuid.UUID] = Field(description="The ones I may mark done: the button's")
    button: str | None = Field(
        description="Mark it done or Mark 2 done. None: nothing I may mark",
        examples=["Mark 2 done"],
    )
    ai_on: bool = Field(description="AI task 5 (Keep Actions honest) is switched on")


class StrategyOnTimeOut(OutModel):
    """Done on time, of the done ones and the open ones past their day: "26 of 32"."""

    on_time: int = Field(ge=0)
    of: int = Field(ge=0)


class StrategyOnTimeTileOut(OutModel):
    """Done on time: since the first meeting, and from the last one."""

    since_first: StrategyOnTimeOut
    since: date | None = Field(description="The first meeting with actions. None: none yet")
    last_meeting: StrategyOnTimeOut
    last_meeting_on: date | None = Field(
        description="The newest meeting with actions held before today, else the newest"
    )
    words: str = Field(examples=["Since 11 Nov. From the last meeting: 5 of 7."])


class StrategyActionTilesOut(OutModel):
    late: StrategyLateTileOut
    due_this_week: StrategyWeekTileOut
    looks_done: StrategyLooksDoneTileOut
    done_on_time: StrategyOnTimeTileOut


class StrategyActionTabOut(OutModel):
    tab: StrategyActionTab
    count: int = Field(ge=0, description="Open ones (To do now, Later), or done ones (Done)")
    late: int = Field(ge=0, description="To do now only: the late ones. Else 0")
    words: str = Field(examples=["10 open · 2 late", "12 open · after this week", "5 since 9 Dec"])
    found: int | None = Field(
        ge=0,
        description="With a search (`q`): how many of this tab's rows it finds. None: no search. "
        "`count`, `late` and `words` count every row, searched or not",
    )

    model_config = ConfigDict(json_schema_extra=optional_in_types("found"))


class StrategyActionsOut(OutModel):
    """The Actions page: Mine or Everyone, the four tiles, the three tabs and one tab's rows.
    From Contour HQ's own tables only: no AI and no HubSpot request. A search (`q`) narrows the
    rows only: the counts and the tiles keep counting every action."""

    view: StrategyActionView
    tab: StrategyActionTab
    today: date = Field(description="Melbourne's day")
    mine: int = Field(ge=0, description="My open actions: Mine · 3")
    everyone: int = Field(ge=0, description="Everyone's open actions: Everyone · 24")
    tiles: StrategyActionTilesOut = Field(description="For this view")
    tabs: list[StrategyActionTabOut] = Field(description="To do now, Later and Done, in order")
    items: list[StrategyActionOut] = Field(
        description="This tab's rows. To do now: the late ones first, then by day. Done: the "
        "newest first"
    )
    total: int = Field(
        ge=0,
        description="Rows in this tab, past this page too. With a search (`q`): the rows it "
        "finds in this tab",
    )
    limit: int
    offset: int
    done_since: date | None = Field(description="The Done tab lists what was done since this day")
    can_run: bool = Field(description="The Run tick, and not a Viewer: I may change anyone's")
    words: str = Field(
        examples=[
            "Everything agreed in strategy meetings. Each one is a HubSpot task, so ticking it "
            "here also ticks it on Tasks."
        ]
    )
    # PLAN-V40 T6-4 (choice 44): the search.
    q: str | None = Field(
        description="The search as it was read, its words one space apart. None: no search",
        examples=["jo northwind"],
    )
    tab_total: int = Field(
        ge=0,
        description="Rows in this tab with no search. With `total`: Showing 3 of 24 actions.",
    )

    model_config = ConfigDict(json_schema_extra=optional_in_types("q", "tab_total"))


class StrategyActionChangeOut(OutModel):
    """One action after a tick, an Undo, a close or Not yet."""

    action: StrategyActionOut
    where: StrategyChangeWhere = Field(
        description="hubspot: its task changed too. here_only: Contour HQ only (no task yet, "
        "or it was deleted in HubSpot). nothing: it was so already"
    )
    words: str = Field(
        examples=[
            "Done, and its HubSpot task too.",
            "Done. When the minutes are sent, its HubSpot task is made and ticked done.",
        ]
    )


class StrategyActionsChangeIn(BaseModel):
    """Several at once: "Mark 2 done" (done), "Close both" (close), or their Undo (reopen)."""

    model_config = ConfigDict(extra="forbid")

    change: StrategyActionChange
    ids: list[uuid.UUID] = Field(min_length=1, max_length=ACTIONS_CHANGE_MAX)


class StrategyActionChangeItemOut(OutModel):
    """One action of several: changed, or why not, in plain words."""

    id: uuid.UUID
    ok: bool
    where: StrategyChangeWhere | None = Field(description="None: it wasn't changed")
    words: str
    action: StrategyActionOut | None = Field(description="None: there's no such action")


class StrategyActionsChangeOut(OutModel):
    changed: int = Field(ge=0, description="Changed now, or so already")
    failed: int = Field(ge=0)
    items: list[StrategyActionChangeItemOut] = Field(description="In the order asked")
    words: str = Field(examples=["Closed both.", "Marked 1 of 2 done. HubSpot didn't answer."])


class StrategyActionsCheckOut(OutModel):
    """The actions' tasks, read from HubSpot: a task done there shows done here."""

    checked: bool = Field(description="HubSpot was read now. False: read less than a minute ago")
    checked_at: datetime | None = Field(description="When it was last read, in UTC")
    done: int = Field(ge=0, description="Actions now done, because their task is done in HubSpot")
    gone: int = Field(ge=0, description="Actions whose task was deleted in HubSpot")
    words: str | None = Field(description="Why HubSpot wasn't read, in plain words")


# --- Part 6: Send the invite, from a head start's free times (T6-5) ------------------------------


class StrategyInviteIn(BaseModel):
    """Send the invite: one of the head start's free times, as the page offered it."""

    model_config = ConfigDict(extra="forbid")

    starts_at: datetime = Field(description="The free time's start, with its time zone")


class StrategyInviteOut(OutModel):
    """The action after Send the invite."""

    action: StrategyActionOut
    booked: bool = Field(description="The meeting is in the owner's Outlook, and the invite went")
    where: StrategyChangeWhere | None = Field(
        description="Where the action was ticked done: hubspot, here_only or nothing (done "
        "already). None: it wasn't ticked, and `words` says why"
    )
    words: str = Field(
        examples=[
            "Booked for Thu 18 Dec, 10:00 am, and the invite went to Lena Sample. Done, and its "
            "HubSpot task too."
        ]
    )


# --- Part 4: Start meeting and the minutes (choices 7 and 22 to 28) ------------------------------

StrategyMeetingState = Literal["open", "ended"]
StrategySection = SectionKey  # Key projects' sections (Part 2's rules)
StrategyGroup = Literal["last", "first", "bd_now", "bd_next", "bd_focus", "cr_now", "cr_next"]
StrategyMark = Literal["discussed", "nothing_to_discuss", "not_yet"]
StrategyChangeField = Literal["close_date", "amount", "strategy_date", "rating"]
StrategyChangeKind = Literal["deal", "task_due", "task_close"]
StrategyProposalState = Literal["new", "added", "not_now"]
StrategyNoteState = Literal["waiting", "done", "kept", "failed"]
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


class StrategyMeetingActionOut(OutModel):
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
    actions: list[StrategyMeetingActionOut]


class StrategyMeetingItemOut(OutModel):
    """One project in the meeting, as the list stood when it started (its copy)."""

    project_id: uuid.UUID | None
    step: int = Field(ge=1, description="Its step on screen: step 0 is Last meeting's actions")
    group: StrategyGroup = Field(description="Where it is shown: first, or its own section")
    section: StrategySection = Field(description="Its own section, even when it is shown first")
    deal_name: str
    company_name: str | None
    hubspot_deal_id: str
    location: str | None = Field(
        description="As Key projects has it now: the mapped location field, else the company's "
        "city (TBC)"
    )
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
    open_actions: list[StrategyMeetingActionOut] = Field(
        description="Its open actions from earlier meetings, soonest due first"
    )
    in_the_news: bool = Field(description="News that matters is written for it (Part 6)")
    new: bool = Field(description="Not on the list of the meeting before this one")
    value_change_cents: int | None = Field(
        description="The value's change since the meeting before this one, when known then and "
        "on this meeting's copy"
    )
    changes: list[StrategyChangeOut] = Field(
        description="Since the meeting before this one, as Key projects counts them: this "
        "meeting's copy of the list against that meeting's. Empty: none, or no meeting before"
    )
    # Part 6: the win plan's lines and news that matters, written ahead (no AI when it opens).
    # Optional in the website's types only, so its test data written before them still type-checks.
    win_plan: StrategyWinPlanOut | None = Field(
        None,
        description="Who decides, what to pitch and the main risk, with the questions. null: none "
        "written, or AI's win plan is switched off",
    )
    news: StrategyNewsOut | None = Field(
        None, description="null: no news that matters, or AI's news is switched off"
    )

    model_config = ConfigDict(json_schema_extra=optional_in_types("win_plan", "news"))


class StrategyMeetingGroupOut(OutModel):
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
    voice_tool: VoiceTool = Field(
        description="Which voice to text tool Talk uses: the same setting as Log call's mic, here "
        "for the Strategy meeting ticks. browser_service (the browser's own speech service), "
        "browser_model (a free model on the device) or typing (no mic). browser_service comes "
        "only once the server allows it: until then it comes as browser_model"
    )
    came: list[StrategyPersonOut]
    team: list[StrategyPersonOut] = Field(description="Who an action can go to")
    last: StrategyLastActionsOut
    groups: list[StrategyMeetingGroupOut]
    items: list[StrategyMeetingItemOut]
    notes: list[StrategyNoteOut]
    actions: list[StrategyMeetingActionOut] = Field(description="The actions this meeting agreed")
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
    can_go_back: bool = Field(
        description='Edited, and the summary not sent yet, so "Back to the AI\'s summary" works'
    )
    added: list[str] = Field(
        description="The points Add to the minutes added from the transcript. They follow the "
        "summary's own points in `lines`, apart from them: Edit and Back to the AI's summary leave "
        "them, and the finding's Undo takes one off"
    )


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
    done: bool = Field(
        description="Ticked done before the minutes went: its task is made, then ticked done in "
        "HubSpot in the same send, so HubSpot keeps the record"
    )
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


# --- Part 6: keep the list right (T6-3) and the realistic total (T6-6), lane L -------------------


class StrategyListRuleOut(OutModel):
    """One of the five key project rules, and who checks it: code (the value and the timing) or
    AI (the other three)."""

    key: RuleKey
    name: str = Field(examples=["A$2M or more", "a good connection"])
    by: RuleBy


class StrategyListVerdictOut(OutModel):
    """One rule for one deal."""

    rule: RuleKey
    verdict: Verdict = Field(description="met, not_met, or unknown (not known, or not checked)")
    words: str | None = Field(
        description="Why it isn't met, or why it isn't known. null: met, or no words",
        examples=["no warm connection yet", "under A$2M"],
    )
    by: RuleBy


class StrategyListSuggestionOut(OutModel):
    """One suggestion of the monthly check: a deal to add, or a project to take off. Its names,
    value and place are read again as it opens; its reason is the check's."""

    hubspot_deal_id: str
    project_id: uuid.UUID | None = Field(description="Its project. null: never on the list")
    version: int | None = Field(
        description="Its project's version now: send it back to take a project off, and to undo "
        "an add. null: never on the list"
    )
    kind: SuggestKind = Field(description="add: put it on the list. drop: take it off")
    deal_name: str = Field(description="The project")
    company_name: str | None
    location: str | None = Field(description="The company's city in HubSpot")
    amount_cents: int | None = Field(description="Its value now. null: none")
    group: GroupKey = Field(description="Its group, or the one it would join (a guess, TBC)")
    section: SectionKey = Field(description="Where it sits now, or would sit once added")
    quarter: Literal["this", "next"] | None = Field(
        description="Its section's quarter, for the button: Add to this quarter, or Add to next "
        "quarter. null: Focus follow-up"
    )
    why: str = Field(
        description="One sentence: AI's reason when it passed our checks, else code's",
        examples=["Their lease ends in 2027, and they hired 80 people this year."],
    )
    ai_written: bool = Field(description="AI wrote `why`: show AiMadeMark")
    rules: list[StrategyListVerdictOut] = Field(description="The five rules, in the sheet's order")
    met: int = Field(ge=0, le=5)
    rules_words: str = Field(examples=["Meets 4 of 5: no warm connection yet."])
    done: bool = Field(
        description="An add whose deal is on the list now, or a drop whose project is off it: "
        "Undo puts it back"
    )


class StrategyListCheckOut(OutModel):
    """The newest monthly check (Keep the list right), for the Run tick. Nothing joins or leaves
    the list until a person clicks Take or Undo."""

    checked_on: date = Field(description="The day it was checked, in Melbourne")
    ai: bool = Field(description="AI judged its three rules. false: code's two only")
    ai_note: str | None = Field(
        description="Why AI's part isn't there, in plain words, when AI was switched on"
    )
    rules: list[StrategyListRuleOut] = Field(description="The five rules, in the sheet's order")
    deals_checked: int = Field(ge=0, description="Open deals and projects code looked at")
    to_add: int = Field(ge=0, description="Adds not done yet")
    to_drop: int = Field(ge=0, description="Drops not done yet")
    words: str = Field(examples=["2 to add, 1 to drop", "All done"])
    suggestions: list[StrategyListSuggestionOut] = Field(
        description="Adds, the biggest first, then drops, the surest first. 10 of each at most"
    )


class StrategyListCheckTileOut(OutModel):
    """The fourth tile of Key projects: what is still to do from the newest monthly check."""

    checked_on: date
    to_add: int = Field(ge=0)
    to_drop: int = Field(ge=0)
    words: str = Field(examples=["2 to add, 1 to drop", "All done"])
    ai: bool = Field(description="AI judged its three rules")


class StrategyListCheckDoIn(BaseModel):
    """Take a suggestion, or undo it, with the project's version last read."""

    model_config = ConfigDict(extra="forbid")

    version: int | None = Field(
        None,
        ge=1,
        le=INT32_MAX,
        description="The project's version last read. Needed to take a project off, to undo an "
        "add, and to put a project back",
    )


class StrategyAtRiskOut(OutModel):
    """A project the realistic total counts as most at risk, with code's sign."""

    project_id: uuid.UUID
    company_name: str | None
    deal_name: str
    words: str = Field(examples=["date moved 2 times", "quiet for 20 days"])


class StrategyRealisticTotalOut(OutModel):
    """This quarter's likely range (AI task 10): code's maths, from how often dates slipped
    between past meetings, and the lines under its Why?. Money in whole cents."""

    meetings: int = Field(ge=0, description="Meetings that ended, that it learns from: 26 at most")
    meetings_needed: int = Field(ge=1, examples=[12], description="It shows after this many")
    low_cents: int | None = Field(
        description="The likely range's low end. null: before 12 meetings, with too little to "
        "learn from, or no value this quarter"
    )
    high_cents: int | None = Field(description="Its high end, never more than the total")
    why: list[str] = Field(
        description="The lines under Why?: AI's, checked, else code's own. Empty without a range"
    )
    ai_written: bool = Field(description="AI wrote `why`: show AiMadeMark")
    at_risk: list[StrategyAtRiskOut] = Field(description="Code's 3 at most, the riskiest first")


# --- PLAN-V40 Part 6: one project's actions and meetings (T6-2, choice 41) -----------------------

PROJECT_ACTIONS_MAX: Final = 200  # the most rows one read of a project's actions holds
PROJECT_MEETINGS_MAX: Final = 100  # the most meetings one read of a project's meetings holds


class StrategyProjectRefOut(OutModel):
    """The project a read is about, on the list or taken off it, by its names now."""

    id: uuid.UUID
    hubspot_deal_id: str
    deal_name: str = Field(examples=["Head office fit-out"])
    company_name: str | None = Field(examples=["Northwind"])
    on_list: bool = Field(description="false: it was taken off the list. Its past still reads")


class StrategyProjectActionsOut(OutModel):
    """One project's actions from every meeting, for its panel's Actions tab. Each row is the
    Actions page's own, so a tick works the same way, with the same rule for whose it is."""

    project: StrategyProjectRefOut
    today: date = Field(description="Melbourne's day")
    items: list[StrategyActionOut] = Field(
        description="The open ones first, the soonest due on top (so the late ones lead), then "
        "the done and closed ones, the newest first. `head_start` is always null here: the "
        "Actions page shows it"
    )
    total: int = Field(ge=0, description="Every action it has, past this page too")
    open: int = Field(ge=0, description="Of those, the open ones")
    late: int = Field(ge=0, description="Of the open ones, those due before today")
    done: int = Field(ge=0, description="The done and closed ones")
    limit: int
    offset: int


class StrategyProjectNoteOut(OutModel):
    """What was said about the project in a meeting, as the note was saved."""

    id: uuid.UUID
    body: str = Field(description="As saved: email addresses and phone numbers are cut out")
    author: StrategyPersonOut | None = Field(description="null: the account is gone")
    created_at: datetime


class StrategyProjectAgreedActionOut(OutModel):
    """An action a meeting agreed for the project, as it stands now."""

    id: uuid.UUID
    what: str = Field(examples=["Call their CFO about the new strategy date"])
    owner: StrategyPersonOut | None = Field(description="null: the account is gone")
    due_on: date
    status: StrategyActionStatus = Field(description="As it is now: open, done or closed")
    late: bool = Field(description="Open, and due before today (Melbourne's)")


class StrategyProjectAgreedChangeOut(OutModel):
    """A change a meeting agreed for the project: one of its deal's fields, or one of its
    actions' task (a new due day, or closed)."""

    id: uuid.UUID
    kind: StrategyChangeKind
    field: str | None = Field(description="A deal change's field, like close_date. Else null")
    field_label: str = Field(examples=["Close date", "Task's due date", "Close the task"])
    from_value: str | None = Field(
        description="As the card shows it", examples=["Wed 9 Dec 2026", "A$2,400,000"]
    )
    to_value: str | None = Field(examples=["Fri 15 Jan 2027"])
    action_what: str | None = Field(description="A task change's action, in its words. Else null")
    where: StrategyWhere = Field(
        description="hubspot: it goes to HubSpot with the minutes. contour: the field is kept in "
        "Contour HQ, and it is saved there with the minutes"
    )


class StrategyProjectMeetingOut(OutModel):
    """One meeting, as far as it was about the project."""

    meeting_id: uuid.UUID
    meeting_on: date = Field(description="The Melbourne day it was held")
    state: StrategyMeetingState = Field(description="open: it is under way now")
    minutes_sent_at: datetime | None = Field(
        description="When its minutes were sent: what it agreed went out then. null: not yet"
    )
    notes: list[StrategyProjectNoteOut] = Field(description="What was said about it, oldest first")
    actions: list[StrategyProjectAgreedActionOut] = Field(
        description="The actions agreed for it, in the order they were added"
    )
    changes: list[StrategyProjectAgreedChangeOut] = Field(
        description="The changes agreed for it, in the order they were added"
    )


class StrategyProjectMeetingsOut(OutModel):
    """The meetings that had a note, an action or a change for one project, for its panel's
    Meetings tab."""

    project: StrategyProjectRefOut
    today: date = Field(description="Melbourne's day")
    items: list[StrategyProjectMeetingOut] = Field(description="The newest meeting first")
    total: int = Field(ge=0, description="Every such meeting, past this page too")
    limit: int
    offset: int


StrategyProjectsOut.model_rebuild()
