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

from apps.strategy_meeting.cycle import Phase
from apps.strategy_meeting.rules import ChangeKind, DateKind, GroupKey, ReasonKind, SectionKey
from core.api.models import INT32_MAX, OutModel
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


class StrategySourceOut(OutModel):
    """Where one of the panel's facts is from."""

    fact: StrategyFact
    where: Literal["hubspot", "contour", "nowhere"]
    words: str = Field(examples=["From HubSpot's Amount."])


class StrategyHistoryOut(OutModel):
    """One line of a project's history (choice 8)."""

    at: datetime
    field: str = Field(
        description="added, taken_off, group, focus, rating, strategy_on, cr_rep or talk_first"
    )
    from_value: str | None
    to_value: str | None
    via: str = Field(description="hand, set_up, update, hubspot, list_check or meeting")
    by: StrategyPersonOut | None = Field(description="null: HubSpot, a job, or sign-in is off")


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
