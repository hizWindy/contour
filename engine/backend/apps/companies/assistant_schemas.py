"""What the Assistant takes and gives (PLAN-V22): the command step (T1-1 and T1-2, the contract's
part 1), Today (T1-3, part 2), a task on its own (T1-4, part 3) and the team email (T1-5, part
4). PLAN-V23 adds the mic's hint list, learned names, a better company search and adding a
company (its contract's parts 1 to 4). The website's types come from these.

A command is one thing a rep says or types. The server turns it into one action and finds the
company, the person, the meeting and the teammates in our HubSpot copy. Each thing it looks for
comes back the same way: the words as `heard`, then `found` (exactly one match) or `choices` (two
or more, best first), or neither (no match: the card asks the rep to pick).
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from apps.companies.deals.checks import CheckId, Rating
from apps.companies.schemas import (
    MAX_RECIPIENTS,
    Address,
    CallType,
    CompanyHit,
    MeetingFormState,
    NoteTaskKind,
    Out,
    OutcomeName,
    OwnerId,
    PrepPerson,
    TeamMember,
)
from core.api.models import SafeText, no_default_in_types, optional_in_types
from core.coresignal.moves import MoveKind
from core.number_questions import NumbersAnswer
from core.today_items import TodayItemOut

# unclear (PLAN-V23 choice 4): the words are too unclear to make a command. The bar stops before
# the card, with the words in `read_back`. research (PLAN-V27 T4-1): "Research Northwind".
# open_deal (PLAN-V29 T5-6): "What's next on the Northwind deal?" opens the deal.
# book_meeting, move_meeting and cancel_meeting (PLAN-V35 T6-4): "Meeting with Jo at Northwind,
# Tuesday 10" fills the booking card. Calendar's own routes book, move and cancel.
AssistantAction = Literal[
    "pre_read",
    "log_call",
    "task",
    "email",
    "open",
    "research",
    "open_deal",
    "ask_numbers",
    "book_meeting",
    "move_meeting",
    "cancel_meeting",
    "change",
    "send",
    "cancel",
    "unknown",
    "unclear",
]
# The pages a command can open. `company` is one company's page, with `company_key`.
AssistantPageName = Literal[
    "home", "today", "tasks", "meetings", "call_logs", "companies", "company", "lead_finder"
]
CommandSource = Literal["mic", "typed"]
# How sure code is of what it found (PLAN-V25 choice 1). sure: the card uses it at once, with
# Change and Undo. likely: the card suggests the first choice, with its reason; Enter, "yes" or a
# tap takes it. unsure: up to 3 choices, plus Search.
Level = Literal["sure", "likely", "unsure"]
# The three meeting cards (PLAN-V35 T6-4) are review cards too: "send it" and "make it 3 pm" work
# on them as on the others.
CardAction = Literal[
    "pre_read", "log_call", "task", "email", "book_meeting", "move_meeting", "cancel_meeting"
]

COMMAND_MAX_CHARS = 2_000  # the longest command (choice 18): longer is 422 command_too_long
RESEARCH_NAME_MAX_CHARS = 120  # a research's name at the edge; the run allows 80 once cleaned
RESEARCH_CITY_MAX_CHARS = 120
# What a request may carry at all. More is refused at the edge, before any check reads it.
COMMAND_EDGE_CHARS = 20_000
BOX_PATTERN = r"^[A-Za-z][A-Za-z0-9 _-]{0,39}$"  # a card's box name: plain words only
MAX_BOXES = 20

BoxName = Annotated[str, StringConstraints(pattern=BOX_PATTERN)]


# --- In ----------------------------------------------------------------------------------------


class AssistantOnPage(BaseModel):
    """What is on screen when the rep speaks. A command that names no company uses this one."""

    model_config = ConfigDict(extra="forbid")

    company_key: SafeText | None = Field(
        None,
        max_length=64,
        description="The company on screen: a HubSpot id, or lead:<id>",
        examples=["201"],
    )
    meeting_id: str | None = Field(
        None, max_length=32, pattern=r"^[0-9]+$", description="The HubSpot meeting on screen"
    )
    form_id: uuid.UUID | None = Field(None, description="The pre-read on screen")
    note_id: uuid.UUID | None = Field(None, description="The call note on screen")


class AssistantCardIn(BaseModel):
    """The review card that is open, while the rep speaks a change to it."""

    model_config = ConfigDict(extra="forbid")

    action: CardAction = Field(description="What the card is for")
    boxes: list[BoxName] = Field(
        min_length=1,
        max_length=MAX_BOXES,
        description="The names of its boxes, like subject or due: letters, digits, spaces, _ "
        "and -, up to 40 characters each. Claude gets them, and a change names one of them",
        examples=[["subject", "due", "owner"]],
    )


LAST_HEARD_MAX_CHARS = 120


class AssistantLastTurn(BaseModel):
    """The conversation's last turn (PLAN-V25 T5-1, choice 21), as the bar keeps it until the
    conversation ends: its company and person, found and as heard. Code uses the found ones for
    "same company", "her" or "and Jo too". Claude gets only the names as heard."""

    model_config = ConfigDict(extra="forbid")

    action: CardAction | None = Field(None, description="What the last card was for")
    company_key: SafeText | None = Field(
        None,
        max_length=64,
        description="The last turn's company: a HubSpot id, or lead:<id>. Used only when this "
        "person may still open it",
        examples=["201"],
    )
    company_heard: SafeText = Field(
        "",
        max_length=LAST_HEARD_MAX_CHARS,
        description="The company's name as heard last turn. Claude gets it, scrubbed",
        examples=["Sample Logistics"],
    )
    person_id: str | None = Field(
        None,
        max_length=32,
        pattern=r"^[A-Za-z0-9_-]+$",
        description="The last turn's client person: HubSpot's contact id",
    )
    person_heard: SafeText = Field(
        "",
        max_length=LAST_HEARD_MAX_CHARS,
        description="The person's name as heard last turn. Claude gets it, scrubbed",
        examples=["Jo Sample"],
    )


class AssistantCommandIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: SafeText = Field(
        max_length=COMMAND_EDGE_CHARS,
        description="What was said or typed, 1 to 2,000 characters once trimmed. 422 "
        "`command_empty` or `command_too_long` otherwise",
        examples=["Log a call with James from Sample Logistics, follow up Friday"],
    )
    source: CommandSource = Field(description="mic (said out loud) or typed")
    on_page: AssistantOnPage | None = Field(None, description="What is on screen, if anything")
    card: AssistantCardIn | None = Field(
        None,
        description="The open review card, if any. Then the only actions are change, send and "
        "cancel, and anything else comes back as unknown",
    )
    last_turn: AssistantLastTurn | None = Field(
        None,
        description="The conversation's last turn, if any (PLAN-V25 T5-1): 'same company', "
        "'her' and 'and Jo too' use it. Left out when the conversation is new",
    )
    is_booking: bool = Field(
        False,
        description="True from the booking form's 'Speak it' (PLAN-V41 T2-9): the words are about "
        "one meeting to book, so the answer is `book_meeting`, whatever they say ('call Jo on "
        "Tuesday' is no call log), or `unclear`. A part that wasn't said is null, and `unsure` "
        "doesn't ask for it, because the form may hold it already. Nothing is sent: 'send it' "
        "fills in nothing. `card` isn't read then. Send the form's own company as `on_page`: it "
        "helps to find a person, and isn't in `booking` unless it was said. Left out: false",
        json_schema_extra=no_default_in_types,
    )


# --- Out ---------------------------------------------------------------------------------------


LEVEL_WORDS = (
    "How sure code is (PLAN-V25): sure (used at once, with Change and Undo), likely (the first "
    "choice is suggested, with its reason) or unsure (choose). None when nothing was found"
)
REASON_WORDS = (
    "Why, in a few plain words, like 'You meet them at 2 pm.': for sure, the one found; for "
    "likely, the first choice. None when there is nothing to say"
)


class AssistantChoice(CompanyHit):
    """One of several companies that match (PLAN-V25 T1-1)."""

    model_config = ConfigDict(json_schema_extra=optional_in_types("reason", "detail"))

    reason: str | None = Field(
        None,
        description="Its strongest signal in plain words, like 'Yours.' or 'Open deal.' None: none",
        json_schema_extra=no_default_in_types,
    )
    detail: str | None = Field(
        None,
        description="The one detail that tells it apart from the other choices: its city, its "
        "owner ('Owner: Sam Sample') or its last call ('Last call 12 Nov')",
        json_schema_extra=no_default_in_types,
    )


class AssistantPersonHit(PrepPerson):
    """A client person as a choice (PLAN-V25 T2-1). Found without the company, they bring it."""

    model_config = ConfigDict(
        json_schema_extra=optional_in_types("company_key", "company_name", "reason")
    )

    company_key: str | None = Field(
        None,
        description="Their company (a HubSpot id) when they were found without it. None when "
        "the company was already found",
        json_schema_extra=no_default_in_types,
    )
    company_name: str | None = Field(
        None, description="That company's name", json_schema_extra=no_default_in_types
    )
    reason: str | None = Field(
        None,
        description="Why they come first, like 'You called them on Tuesday.' None: nothing to say",
        json_schema_extra=no_default_in_types,
    )


class AssistantCompany(Out):
    # Added in PLAN-V23 and PLAN-V25: the API always sends them, and the website's types leave
    # them optional.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types("from_hubspot", "can_add", "level", "reason")
    )

    heard: str = Field(description="The company as heard. Empty when the command named none")
    from_page: bool = Field(
        description="True when it is the company on screen: none was named, or the one named "
        "is close to it, or it is one of several that match"
    )
    found: CompanyHit | None = Field(
        description="The company to use: the one that matches, or the sure one of several"
    )
    choices: list[AssistantChoice] = Field(
        description="Two or more that match, best first, at most 3. For likely, the first is the "
        "suggestion"
    )
    from_hubspot: bool = Field(
        False,
        description="True when our copy didn't have it and HubSpot's own search found it (or "
        "the choices): it is in our copy now (PLAN-V23 T1-3)",
        json_schema_extra=no_default_in_types,
    )
    can_add: bool = Field(
        False,
        description="True when neither our copy nor HubSpot's search has the company: the card "
        "may offer to add it to HubSpot, with the name as heard (PLAN-V23 T1-4). False when "
        "HubSpot couldn't be searched",
        json_schema_extra=no_default_in_types,
    )
    level: Level | None = Field(
        None, description=LEVEL_WORDS, json_schema_extra=no_default_in_types
    )
    reason: str | None = Field(
        None, description=REASON_WORDS, json_schema_extra=no_default_in_types
    )


class AssistantPerson(Out):
    model_config = ConfigDict(json_schema_extra=optional_in_types("level", "reason"))

    heard: str = Field(description="The client person as heard, like James. Empty if none")
    found: PrepPerson | None = Field(description="The one person at the company who matches")
    choices: list[AssistantPersonHit] = Field(
        description="Two or more at the company who match, best first, each with a job title, "
        "at most 3. Found without the company (PLAN-V25 T2-1), one or more, each with their "
        "company: taking one fills the company too"
    )
    level: Level | None = Field(
        None, description=LEVEL_WORDS, json_schema_extra=no_default_in_types
    )
    reason: str | None = Field(
        None, description=REASON_WORDS, json_schema_extra=no_default_in_types
    )


class AssistantMeetingHit(Out):
    id: str | None = Field(description="HubSpot's meeting id. None for a meeting typed in")
    title: str
    starts_at: datetime
    company_key: str
    company_name: str
    form: MeetingFormState | None = Field(description="Its pre-read, if it has one")


class AssistantMeeting(Out):
    model_config = ConfigDict(json_schema_extra=optional_in_types("level", "reason"))

    heard: str = Field(
        description="The words that named the meeting, like Thursday's meeting. Empty if none"
    )
    from_page: bool = Field(description="True when it is the meeting or pre-read on screen")
    found: AssistantMeetingHit | None = Field(description="The one meeting that matches")
    choices: list[AssistantMeetingHit] = Field(
        description="Two or more that match, soonest first, or the company's next ones when "
        "none is on the day said"
    )
    level: Level | None = Field(
        None, description=LEVEL_WORDS, json_schema_extra=no_default_in_types
    )
    reason: str | None = Field(
        None, description=REASON_WORDS, json_schema_extra=no_default_in_types
    )


class AssistantRecipient(Out):
    """A teammate or a Contour address, as a command named them."""

    model_config = ConfigDict(json_schema_extra=optional_in_types("level"))

    heard: str = Field(description="The name or address as heard")
    found: TeamMember | None = Field(description="The one teammate on the team list who matches")
    address: str | None = Field(description="A Contour address, typed in full")
    choices: list[TeamMember] = Field(description="Two or more teammates who match, best first")
    problem: str | None = Field(
        description="Why this one can't be sent to yet, in plain words: not on the team list, "
        "no Contour account, or not a Contour address. None when it can"
    )
    level: Level | None = Field(
        None, description=LEVEL_WORDS, json_schema_extra=no_default_in_types
    )


class AssistantTask(Out):
    model_config = ConfigDict(
        json_schema_extra=optional_in_types("due_level", "due_choices", "subject_suggested")
    )

    subject: str = Field(
        description="What to do, up to 200 characters. When none was said, a suggestion "
        "(`subject_suggested`), like 'Follow up with Sample Logistics Pty Ltd'"
    )
    due: date = Field(description="A Melbourne working day, today or later")
    due_words: str = Field(description="When, in the rep's own words. Empty when none was said")
    kind: NoteTaskKind
    owner_id: str | None = Field(
        description="The teammate's HubSpot owner id. None: the rep, or a teammate still to pick "
        "(see `owner`)"
    )
    owner: AssistantRecipient | None = Field(
        description="Who it is for, when the command named a teammate. None: the rep"
    )
    due_level: Level = Field(
        "sure",
        description="sure when the day was said and read. likely when it wasn't said or couldn't "
        "be read: `due` is then a suggestion, the next working day (PLAN-V25 choice 13, TBC)",
        json_schema_extra=no_default_in_types,
    )
    due_choices: list[date] = Field(
        default_factory=list,
        description="For likely: the suggested day first, then 'In a week' (a working day). "
        "'Pick a day' is the card's own. Empty for sure",
    )
    subject_suggested: bool = Field(
        False,
        description="True when no subject was said and `subject` is a suggestion: the card asks "
        "'Use it' or 'Type it'",
        json_schema_extra=no_default_in_types,
    )


class AssistantEmail(Out):
    to: list[AssistantRecipient] = Field(description="At most 20, in the order said")
    subject: str = Field(description="Up to 120 characters. Empty when none could be made")
    body: str = Field(description="The rep's words, tidied by Claude, up to 4,000 characters")


class AssistantOpen(Out):
    page: AssistantPageName
    company_key: str | None = Field(description="For the company page: the company, once found")


class AssistantChange(Out):
    # Added in PLAN-V35: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("time"))

    box: str = Field(description="One of the card's boxes, spelled as the card sent it")
    value: str = Field(description="The new value, as said")
    day: date | None = Field(description="The value as a day, when it reads as one")
    time: str | None = Field(
        None,
        description="The value as a time of day, HH:MM on the 24-hour clock, when a time was "
        "said, like 'make it 3 pm' on a meeting's card (PLAN-V35 T6-4). None: no time said",
        examples=["15:00"],
        json_schema_extra=no_default_in_types,
    )


# --- Research (PLAN-V27 Part 4, choices 17 to 20) ------------------------------------------------

# open_lead: a lead card from the last 30 days, opened at once, with no cost. open_prep: in HubSpot
# and not quiet, its call prep opens as Companies opens it. ask: new or quiet, so the card asks
# before spending ("Research Northwind? About US$0.40."). choose: more than one company may be
# meant, best guess first (PLAN-V25's suggestion form, in `company`). needs_name: no company named.
# open_report (PLAN-V29 choice 20): the company's fresh research report opens, first of all.
ResearchNext = Literal["open_report", "open_lead", "open_prep", "ask", "choose", "needs_name"]
# HubSpot's view of the company, from our copy: new (not there), in_hubspot, open_deal,
# dissolved_deal, quiet (nobody has worked it for `hubspot_quiet_months`) or possible_match.
ResearchHubSpot = Literal[
    "new", "in_hubspot", "open_deal", "dissolved_deal", "quiet", "possible_match"
]
# What a known line is about: HubSpot, the fresh research report (PLAN-V29), the last lead card, or
# a property tool's lease end or size.
ResearchFactKind = Literal["hubspot", "report", "lead", "lease_end", "size"]


class ResearchFact(Out):
    """One thing we already know, as the card's line, with its date and source."""

    kind: ResearchFactKind
    text: str = Field(
        description="The card's line, like 'Northwind: not in HubSpot.' or 'Property Daily, "
        "3 Oct: lease ends March 2028.'"
    )
    day: date | None = Field(description="The day it is from. None: no day (like not in HubSpot)")
    source: str = Field(
        description="Where it is from: HubSpot, Research, Lead Finder, Property Daily or Arealytics"
    )
    url: str | None = Field(description="The page it came from, for a property tool's fact")


class ResearchCard(Out):
    """The company's newest lead card from the last 30 days."""

    lead_id: uuid.UUID
    found_on: date = Field(description="The day it was made, Melbourne time")
    result: str = Field(description="Like pass, director_review, watch or drop")
    tier: str | None = Field(description="Levi's tier: A, B, C or discard. None: no tier yet")
    link: str = Field(description="The card's page, like /leads/<id>")


class ResearchReportLink(Out):
    """The company's fresh research report (PLAN-V29 choice 20), which the card opens."""

    id: uuid.UUID
    finished_on: date = Field(description="The day it was finished, Melbourne time")
    result: str | None = Field(description="Like pass, director_review, watch or drop")
    tier: str | None = Field(description="Levi's tier: A, B, C or discard. None: no tier")
    link: str = Field(description="Its page, like /research/<id>")


class AssistantResearch(Out):
    """A research command, settled from what we already know: free, with no Claude request
    (PLAN-V27 choice 17). Nothing is started: the card's Enter, 'yes' or tap does that, through
    POST /assistant/research."""

    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("report"),
    )

    company: str = Field(
        description="The name to research, as the card sends it to POST /assistant/research. "
        "Empty for needs_name and choose"
    )
    company_key: str | None = Field(
        description="The company, when found: a HubSpot id, or lead:<id>. None when it is new"
    )
    city: str | None = Field(description="Its city in our copy, when known")
    hubspot: ResearchHubSpot | None = Field(description="HubSpot's view of it. None for needs_name")
    last_activity: date | None = Field(
        description="The last day anyone worked it in HubSpot (its last activity, or the day its "
        "last deal dissolved). None: never, or not in HubSpot"
    )
    lead: ResearchCard | None = Field(
        description="Its lead card from the last 30 days. Only for people with a Lead Finder tick"
    )
    lease_end: date | None = Field(
        description="When its lease ends, from Property Daily or Arealytics in our copy. Only for "
        "people with a Lead Finder tick"
    )
    area_m2: int | None = Field(description="Its office size in square metres, from the same copy")
    known: list[ResearchFact] = Field(
        description="What we know, as the card's lines, in order: HubSpot, the research report, "
        "the lead card, the lease end, the size"
    )
    report: ResearchReportLink | None = Field(
        None,
        description="Its fresh research report (younger than the reuse days), which `open_report` "
        "opens. Only for people with the Research tick (PLAN-V29)",
    )
    next: ResearchNext
    question: str | None = Field(
        description="For ask, when it can start: 'Research Northwind? About US$0.40.' None "
        "otherwise"
    )
    cost_usd: Decimal | None = Field(
        description="For ask: about what one company's research costs (from past research, else "
        "US$0.40). None otherwise"
    )
    can_start: bool = Field(
        description="This person may start a research: the Lead Finder's Start a run tick, and "
        "not a Viewer"
    )
    blocked: str | None = Field(
        description="Why they can't, for ask: 'Researching a new company needs the Lead "
        "Finder. Ask your Platform admin.' None when they can"
    )


class AssistantResearchIn(BaseModel):
    """A research to start, as the card has it."""

    model_config = ConfigDict(extra="forbid")

    company: SafeText = Field(
        min_length=1,
        max_length=RESEARCH_NAME_MAX_CHARS,
        description="The name to research: the block's `research.company`, as it came. 2 to 80 "
        "characters and at most 8 words: letters, digits, spaces and & ' . , - ( ) / (422 "
        "`research_name` otherwise). For a company in our HubSpot copy while HubSpot names may "
        "not go to Claude, the server uses `said` instead",
        examples=["Northwind"],
    )
    company_key: SafeText | None = Field(
        None,
        max_length=64,
        description="The company, when found: a HubSpot id, or lead:<id>. Empty: a new company",
        examples=["201"],
    )
    said: SafeText | None = Field(
        None,
        max_length=RESEARCH_NAME_MAX_CHARS,
        description="The rep's words for the company, as heard (the command's `company.heard`). "
        "A HubSpot company is researched under these words while HubSpot names may not go to "
        "Claude; without them it is refused (422 `research_name`, \"Say the company's name to "
        'research it.")',
        examples=["North Wind"],
    )
    city: SafeText | None = Field(
        None,
        max_length=RESEARCH_CITY_MAX_CHARS,
        description="Its city, when known, like Perth (422 `research_name` when it isn't a "
        "place name)",
        examples=["Perth"],
    )


class AssistantResearchStarted(Out):
    """A research of one company, started in the background."""

    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("report_id"),
    )

    run_id: uuid.UUID = Field(
        description="The run: follow it with GET /runs/{run_id}/events (finding, company_done "
        "with the tier, then run_finished)"
    )
    company: str = Field(description="The name being researched")
    status: str = Field(description="The run's status now: queued or running")
    report_id: uuid.UUID | None = Field(
        None,
        description="Its report in the Research tab (PLAN-V29), filled when the run ends: "
        "/research/<id>, and its findings through GET /companies/research/reports/{id}/findings",
    )


class TodayCompany(Out):
    key: str = Field(description="The company's key: its HubSpot id", examples=["201"])
    name: str


class AssistantDealHit(Out):
    """One active deal a command may mean (PLAN-V29 T5-6), as the Deals tab rates it."""

    id: str = Field(description="HubSpot's deal id: its page on the Deals tab")
    name: str
    company: TodayCompany
    stage: str | None = Field(description="HubSpot's stage, like Qualified Deal")
    rating: Rating = Field(description="red, amber or green, as on the Deals tab")
    top_flag: str | None = Field(description="Its top check in words, if any")
    owner: str | None = Field(description="Its owner's name, from our copy of HubSpot")


class AssistantDeal(Out):
    """The deal a command means (PLAN-V29 T5-6, `open_deal`): an active deal (HubSpot doesn't mark
    its stage closed), found by its company or its own name."""

    heard: str = Field(
        description="The company's or the deal's name as heard. Empty when the command named "
        "none: the company on screen"
    )
    found: AssistantDealHit | None = Field(
        description="The deal to open: the one that matches. None when several do, or none"
    )
    choices: list[AssistantDealHit] = Field(
        description="Two or more that match, as the Deals tab orders them (red first), at most 5"
    )
    level: Level = Field(
        description="sure: open it at once. likely: suggest it (the company was a likely "
        "match). unsure: pick one of the choices, or none matched"
    )


# Whether this person can book now (PLAN-V35 T6-4). connected: yes. not_connected: they haven't
# connected their Outlook calendar. reconnect: Microsoft refused the saved sign-in. off: Calendar
# isn't set up, or isn't part of this server. no_access: no "Book meetings in Outlook" tick.
# failed: Calendar couldn't be read just now.
AssistantBookingState = Literal[
    "connected", "not_connected", "reconnect", "off", "no_access", "failed"
]
AssistantPlace = Literal["their_office", "our_office", "online", "other"]
# An online meeting's platform, as Calendar names it (PLAN-V41 T2-9): Microsoft Teams, Zoom or
# Google Meet.
AssistantPlatform = Literal["teams", "zoom", "meet"]


class AssistantBookingHit(Out):
    """One of my own upcoming meetings booked here, as a move or a cancel may mean it. By its
    title, its time, its place and names: never the guest's email."""

    id: uuid.UUID = Field(description="The booking: `booking_id` for Calendar's draft and routes")
    title: str
    starts_at: datetime = Field(description="UTC")
    ends_at: datetime = Field(description="UTC")
    time_zone: str = Field(
        description="The zone it was booked in", examples=["Australia/Melbourne"]
    )
    when_label: str = Field(
        description="The start in that zone, ready to show", examples=["Tue 8 Dec, 10:00 am"]
    )
    place_kind: AssistantPlace
    place: str | None = Field(description="The address, or a few words")
    company_id: str | None = Field(description="Its company in HubSpot")
    company_name: str | None
    contact_id: str | None = Field(description="Its guest in HubSpot")
    contact_name: str | None


class AssistantBooking(Out):
    """What a command to book, move or cancel a meeting found (PLAN-V35 T6-4), named as
    Calendar's draft (`POST /calendar/bookings/draft`) takes it. Nothing is booked, moved or
    cancelled here: the review card is the confirm, and it calls Calendar's own routes.

    The day and the time are read by code in my own time zone (from my Outlook calendar, else
    Melbourne's). Code never picks a day or a time that wasn't said: a part that is missing or
    can't be read is null, and the command's `unsure` says what to pick."""

    # Added in PLAN-V41 T2-9: the API always sends them, and the website's types leave them
    # optional.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types("online_with", "about", "unplaced")
    )

    state: AssistantBookingState = Field(
        description="connected: go on to the draft. Anything else: nothing can be booked now, "
        "the command's `read_back` says why in plain words, and every other part here is empty"
    )
    company_id: str | None = Field(
        description="The company's HubSpot id, once one company is found (the command's "
        "`company`). None: not found yet, or a lead that isn't in HubSpot. With `is_booking` also "
        "None when no company was said: the form keeps its own",
        examples=["201"],
    )
    contact_id: str | None = Field(
        description="The guest's HubSpot contact id, once one person is found (the command's "
        "`person`). Their email is read by Calendar's draft, never here",
        examples=["301"],
    )
    who: str | None = Field(
        description="The person's name as heard, while there is no `contact_id`: the draft "
        "looks them up among the company's people",
        examples=["Jo"],
    )
    day: date | None = Field(
        description="The day that was said. For a move, the new day. For a cancel, the day "
        "of the meeting meant. None: no day was said, or code couldn't read it"
    )
    day_words: str = Field(description="The rep's own words for the day, like Tuesday")
    time: str | None = Field(
        description="The time of day that was said, HH:MM on the 24-hour clock in `time_zone`. "
        "For a move, the new time. None: no clock time was said ('morning' isn't one). Code "
        "never picks one",
        examples=["14:00"],
    )
    time_words: str = Field(description="The rep's own words for the time, like at 2 or morning")
    starts_at: datetime | None = Field(
        description="The start in UTC, once both the day and the time are known. For a move "
        "with only one of them said it is null: the draft keeps the booking's own other half"
    )
    time_zone: str = Field(
        description="The time zone the day and the time are in: my own, from my Outlook "
        "calendar, else Melbourne's",
        examples=["Australia/Perth"],
    )
    minutes: int | None = Field(
        description="The length in minutes, when one was said (15 minutes to 8 hours). None: "
        "the draft uses the Calendar setting, or a moved booking's own length"
    )
    place_kind: AssistantPlace | None = Field(
        description="Where, when it was said. None: the draft uses their office, or a moved "
        "booking's own place"
    )
    place: str | None = Field(
        description="For `other`: the address or the place as said. For `online`: what it is held "
        "on when that is none of the three in `online_with`, as said, like Webex or by phone. None "
        "otherwise: the draft reads their office's address from our copy of HubSpot"
    )
    online_with: AssistantPlatform | None = Field(
        None,
        description="An online meeting's platform, when it was said: teams (Microsoft Teams), zoom "
        "or meet (Google Meet). `place_kind` is then online. None: none of the three was said, so "
        "Calendar picks Teams for an online meeting with no `place`",
        json_schema_extra=no_default_in_types,
    )
    about: str | None = Field(
        None,
        description="For book_meeting: \"What it's about\", in the rep's own words, on one or "
        "more lines. Never an email address or a phone number. None: it wasn't said, or this is "
        "a move or a cancel, which don't change it",
        json_schema_extra=no_default_in_types,
    )
    unplaced: str | None = Field(
        None,
        description='For book_meeting: what was heard and fits no other part, like "Time: '
        'morning", on one or more lines. Add it under what "What it\'s about" holds, so nothing '
        "is lost. None: everything fitted",
        json_schema_extra=no_default_in_types,
    )
    found: AssistantBookingHit | None = Field(
        description="For a move or a cancel: the one booking of mine the words mean. None "
        "when several fit or none does: code never picks between two. Always None for "
        "book_meeting"
    )
    choices: list[AssistantBookingHit] = Field(
        description="For a move or a cancel with no `found`: my upcoming bookings to pick "
        "from, the soonest first, at most 5. With a company found, its own; when it has none "
        "(or no company was found), my other ones"
    )


class AssistantCommand(Out):
    """What a command would do. Nothing is written or sent: the review card does that."""

    # Added in PLAN-V25 and PLAN-V27: the API always sends them, and the website's types leave
    # them optional.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types(
            "call_type",
            "outcome",
            "quick",
            "follow_up_day",
            "research",
            "deal",
            "numbers",
            "booking",
        )
    )

    action: AssistantAction
    read_back: str = Field(
        description="The card's first line, like 'Log a call with James Sample at Sample "
        "Logistics. Follow-up task on Fri 21 Nov.' For `unclear`, the words as heard, for the "
        "bar's text line"
    )
    company: AssistantCompany | None = Field(
        description="For a pre-read, a call, a task, a meeting to book, move or cancel, a "
        "company page, or an email that names one"
    )
    person: AssistantPerson | None = Field(description="For a call, and a meeting's guest")
    meeting: AssistantMeeting | None = Field(description="For a pre-read")
    note_text: str | None = Field(
        description="For a call: the note, word for word as said, without the command words at "
        "its start"
    )
    task: AssistantTask | None
    email: AssistantEmail | None
    open: AssistantOpen | None
    change: AssistantChange | None
    unsure: str | None = Field(
        description="A short line when something wasn't clear or wasn't found, or none"
    )
    call_type: CallType | None = Field(
        None,
        description="For a call: HubSpot's call type, Prospecting Call unless the command words "
        "said another, like 'log a follow-up call' (PLAN-V25 T3-1). None for other actions",
        json_schema_extra=no_default_in_types,
    )
    outcome: OutcomeName | None = Field(
        None,
        description="For a call that is only an outcome, like 'No answer, Jo Sample': that "
        "outcome. None when the words say more, or no outcome (the sort reads it from the note)",
        json_schema_extra=no_default_in_types,
    )
    quick: bool = Field(
        False,
        description="True for a quick log (PLAN-V25 T3-3): only No answer, Left voicemail, Busy "
        "or Wrong number, with a sure company and a sure person, and nothing unclear. The card "
        "may skip itself: the hold's toast says what goes, and Undo opens the card",
        json_schema_extra=no_default_in_types,
    )
    follow_up_day: date | None = Field(
        None,
        description="For a call: the day a follow-up nudge suggests ('No follow-up yet. Add one "
        "for Monday?'), the next working day (PLAN-V25 choice 14, TBC). The card shows the nudge "
        "only for a Connected call with no follow-up",
        json_schema_extra=no_default_in_types,
    )
    research: AssistantResearch | None = Field(
        None,
        description="For research (PLAN-V27 T4-1): what we know and what happens next. None for "
        "other actions",
        json_schema_extra=no_default_in_types,
    )
    deal: AssistantDeal | None = Field(
        None,
        description="For open_deal (PLAN-V29 T5-6): the deal to open, or the choices. None for "
        "other actions",
        json_schema_extra=no_default_in_types,
    )
    numbers: NumbersAnswer | None = Field(
        None,
        description="For ask_numbers (PLAN-V35 T5-5): Reporting's answer, as its own route "
        "gives it. Its `text` is the read-back too. None for other actions",
        json_schema_extra=no_default_in_types,
    )
    booking: AssistantBooking | None = Field(
        None,
        description="For book_meeting, move_meeting and cancel_meeting (PLAN-V35 T6-4): what "
        "Calendar's draft needs, and for a move or a cancel which booking. The company is in "
        "`company` and the guest in `person`. None for other actions",
        json_schema_extra=no_default_in_types,
    )


# --- Today (T1-3, the contract's part 2) ---------------------------------------------------------

# The parts Today shows this person, the most urgent first (choice 6). Tasks and deals: anyone with
# the Assistant. Meetings, and the pre-reads sent to me (PLAN-V23 T2-3): the Meetings tick, while
# pre-meeting forms are on. Calls: the Call logs tick, while call notes are on.
TodayPart = Literal["tasks", "meetings", "pre_reads", "calls", "deals"]
# ok: read (or kept from a read under 5 minutes old). no_owner: no HubSpot link (or nobody is
# signed in). no_access: the HubSpot key can't read tasks. off: HubSpot isn't connected. failed:
# HubSpot didn't answer, and no earlier read is kept. none (PLAN-V23 T3-3): my account has no
# HubSpot user, so I have no HubSpot tasks, and HubSpot isn't asked.
TasksState = Literal["ok", "no_owner", "no_access", "off", "failed", "none"]
TaskGroup = Literal["overdue", "today", "soon"]
TaskPriorityName = Literal["low", "medium", "high"]
MeetingDay = Literal["today", "tomorrow"]
DealReason = Literal["close_date_passed", "quiet"]
# Who is on a meeting (PLAN-V33 T4-1): contour, one of Contour's people (a HubSpot user); client,
# one of the client's people (a HubSpot contact).
AttendeeSide = Literal["contour", "client"]
# A meeting's pre-read (PLAN-V33 choice 21): ready (a draft to check, or sent), drafting (being
# written) or not_started (none yet, or its last try failed).
PreReadState = Literal["ready", "drafting", "not_started"]


class TodayAttendee(Out):
    """Someone on a meeting, by name only: never an email address or a phone number."""

    name: str
    side: AttendeeSide = Field(description="contour: a HubSpot user. client: a HubSpot contact")


class TodayLastCall(Out):
    """A company's newest call with a note, from our HubSpot copy (PLAN-V33 T4-1)."""

    called_at: datetime = Field(description="When the call was: it dates the note")
    note: str = Field(
        description="What was said: the call's note on one line, cut to 140 characters (TBC), "
        "with email addresses and phone numbers left out",
        examples=["Send the floor plan."],
    )


class TodayContextDeal(Out):
    """The deal an item is about (PLAN-V33 T4-1): a deal's own, or its company's active deal."""

    id: str = Field(description="HubSpot's deal id: its page on the Deals tab is /deals/<id>")
    name: str
    stage: str | None = Field(description="HubSpot's stage, like Proposal")
    amount_aud: Decimal | None = Field(description="Its amount in Australian dollars, if set")


class TodayContext(Out):
    """What Next up says under an item (PLAN-V33 choice 22): when anyone last talked to the
    company, what was said on its newest call, and the deal's value and stage, like "Last contact
    3 weeks ago: 'Send the floor plan.'" and "$250,000, Proposal". From our HubSpot copy, one
    query for all of Today's items; no AI."""

    last_contact: date | None = Field(
        description="When anyone last talked to the company, Melbourne time: the newest of its "
        "last activity and last contacted (for a deal, the deal's last contacted too). It may be "
        "newer than `last_call` (an email or a meeting). null: none on record"
    )
    last_call: TodayLastCall | None = Field(
        description="Its newest call with a note. null: no call with a note in our copy"
    )
    deal: TodayContextDeal | None = Field(
        description="For a deal or a deal step: the deal itself. For anything else: the "
        "company's active deal (HubSpot doesn't mark its stage closed), mine first, then the "
        "newest. null: none"
    )


class TodayTask(Out):
    # Added in PLAN-V33 T4-1: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("context"))

    id: str = Field(description="HubSpot's task id")
    subject: str = Field(
        description="One line, with email addresses and phone numbers left out", max_length=300
    )
    kind: NoteTaskKind
    priority: TaskPriorityName | None
    due: date = Field(description="The day it is due, Melbourne time")
    due_at: datetime = Field(description="HubSpot's due time")
    overdue: bool = Field(description="Due before today, Melbourne time")
    group: TaskGroup = Field(description="overdue, today, or soon (the next 7 days)")
    company: TodayCompany | None = Field(
        description="Its company, when it is linked to one in our HubSpot copy"
    )
    hubspot_url: str | None = Field(description="The task in HubSpot, when HubSpot gave it")
    context: TodayContext | None = Field(
        None,
        description="PLAN-V33 T4-1: its company's context for Next up. null: no company in our "
        "copy, or the context couldn't be read",
        json_schema_extra=no_default_in_types,
    )


class TodayMeeting(Out):
    # Added in PLAN-V33 T4-1: the API always sends them, and the website's types leave them
    # optional.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types("attendees", "pre_read", "context")
    )

    id: str | None = Field(
        description="HubSpot's meeting id. None for a meeting typed in for a pre-read"
    )
    title: str
    starts_at: datetime
    ends_at: datetime | None
    day: MeetingDay = Field(description="today or tomorrow, Melbourne time")
    company: TodayCompany
    form: MeetingFormState | None = Field(description="Its pre-read, if it has one")
    hubspot_url: str | None
    attendees: list[TodayAttendee] = Field(
        default_factory=list,
        description="PLAN-V33 T4-1: who is coming, by name: Contour's people first (the "
        "meeting's owner, then the other HubSpot users on it, never me), then the client's "
        "(HubSpot's contacts on it), each once, at most 20. Someone our copy has no name for is "
        "left out. Empty for a meeting typed in, or when the names couldn't be read",
        json_schema_extra=no_default_in_types,
    )
    pre_read: PreReadState = Field(
        "not_started",
        description="PLAN-V33 T4-1: its pre-read, from `form`: ready (a draft to check, or "
        "sent), drafting (being written), or not_started (none, or its last try failed)",
        json_schema_extra=no_default_in_types,
    )
    context: TodayContext | None = Field(
        None,
        description="PLAN-V33 T4-1: its company's context for Next up and Your day. Its deal's "
        "value is `context.deal.amount_aud`: our copy doesn't link a meeting to a deal, so it is "
        "the company's active deal, mine first. null: a company not in our HubSpot copy (a lead "
        "typed in), or the context couldn't be read",
        json_schema_extra=no_default_in_types,
    )


# Whether Today knows my next meeting (PLAN-V41 T1-4). found: `meeting` is it. none: I have no
# client meeting after today in the next 14 days. not_known: my account isn't linked to HubSpot
# yet, or HubSpot's meetings can't be read yet, so which meetings are mine can't be told.
NextMeetingState = Literal["found", "none", "not_known"]


class TodayMeetingAhead(Out):
    """One client meeting after today, in short (PLAN-V41 T1-4)."""

    title: str
    starts_at: datetime
    company: TodayCompany


class TodayNextMeeting(Out):
    """My next client meeting after today (PLAN-V41 T1-4), for "Your day" on a day with none."""

    state: NextMeetingState = Field(
        description="found, none (no client meeting in the next 14 days), or not_known (my "
        "account isn't linked to HubSpot yet, or HubSpot's meetings can't be read yet: say "
        "nothing of a next one)"
    )
    meeting: TodayMeetingAhead | None = Field(
        description="The first one after today. Only when `state` is found"
    )


class TodayPreRead(Out):
    """A pre-read sent to me (PLAN-V23 T2-3, choice 9), with or without a HubSpot user."""

    # Added in PLAN-V33 T4-1: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("context"))

    form_id: uuid.UUID = Field(
        description="The pre-read's id: its page is /assistant/meetings/<form_id>"
    )
    title: str = Field(description="The meeting's title")
    starts_at: datetime = Field(description="When the meeting starts")
    company: TodayCompany = Field(
        description="The meeting's company. Its key is lead:<id> for a Lead Finder company"
    )
    sent_by: str | None = Field(
        description="Who sent it, by name. None when that account is gone, or nobody signed in"
    )
    context: TodayContext | None = Field(
        None,
        description="PLAN-V33 T4-1: its company's context for Next up. null: a Lead Finder "
        "company, or the context couldn't be read",
        json_schema_extra=no_default_in_types,
    )


class TodayCalls(Out):
    to_confirm: int = Field(description="My call notes waiting for me to confirm them")
    needs_look: int = Field(description="My call notes that failed, were partly saved, or unsure")


class TodayDeal(Out):
    # Added in PLAN-V33 T4-1: the API always sends them, and the website's types leave them
    # optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("amount_aud", "context"))

    id: str = Field(description="HubSpot's deal id")
    name: str
    company: TodayCompany
    stage: str | None = Field(description="HubSpot's stage, like Qualified Deal")
    close_date: date | None
    last_contact: date | None = Field(
        description="The last time anyone talked to the company: the newest of its last activity "
        "and last contacted, and the deal's last contacted. None when there is none"
    )
    why: str = Field(
        description="Why it needs a nudge, like 'Close date passed, 12 Nov' or 'No contact for "
        "21 days'"
    )
    reasons: list[DealReason] = Field(description="close_date_passed, quiet, or both")
    hubspot_url: str | None
    amount_aud: Decimal | None = Field(
        None,
        description="PLAN-V33 T4-1: its amount in Australian dollars. null: not set",
        json_schema_extra=no_default_in_types,
    )
    context: TodayContext | None = Field(
        None,
        description="PLAN-V33 T4-1: its context (the deal itself as `deal`). null: it couldn't "
        "be read",
        json_schema_extra=no_default_in_types,
    )


# A deal line's rating (PLAN-V29 choice 37): only a deal with a check to act on has one. Green
# since PLAN-V40: a deal that only the engagement checks flag, which never count toward the rating.
DealStepRating = Literal["red", "amber", "green"]


class TodayDealStep(Out):
    """One of my active deals with its top check and one suggested action (PLAN-V29 T5-6,
    choice 37), for "Make it a task", "Open deal" and "Not now"."""

    # Added in PLAN-V33 T4-1: the API always sends them, and the website's types leave them
    # optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("amount_aud", "context"))

    id: str = Field(
        description="HubSpot's deal id: its page on the Deals tab, the task's `deal_id`, and "
        "Not now's"
    )
    name: str
    company: TodayCompany
    stage: str | None = Field(description="HubSpot's stage, like Qualified Deal")
    rating: DealStepRating = Field(
        description="red from 2 flags that count, amber from 1 (TBC). green: only checks that "
        "don't count toward the rating flag it (PLAN-V40)"
    )
    flags: int = Field(description="How many of the deal's checks flag it, counting or not")
    check: CheckId = Field(description="Its top check: the Deals tab's top flag")
    words: str = Field(description="The check in words, like 'Not contacted for 3 months: the CFO'")
    action: str = Field(
        description="The one suggested action, like 'Call the CFO: not contacted for 3 months'. "
        "Make it a task uses it as the task's subject"
    )
    task_kind: NoteTaskKind = Field(
        description="The task's kind for Make it a task: call when the action is a call to "
        "make, else todo"
    )
    hubspot_url: str | None
    amount_aud: Decimal | None = Field(
        None,
        description="PLAN-V33 T4-1: its amount in Australian dollars. null: not set",
        json_schema_extra=no_default_in_types,
    )
    context: TodayContext | None = Field(
        None,
        description="PLAN-V33 T4-1: its context for Next up (the deal itself as `deal`). null: "
        "it couldn't be read",
        json_schema_extra=no_default_in_types,
    )


class TodayMove(Out):
    """A big move Core Signal saw at one of my companies in the last 31 days (PLAN-V30 T2-3):
    "Jump on this now". From the monthly tracking's comparison of two reads, or a change alert."""

    # Added in PLAN-V33 T4-1: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("context"))

    id: int = Field(description="The saved change it is part of")
    name: str = Field(description="The company, as our HubSpot copy or its project has it")
    hubspot_id: str | None = Field(
        description="Its HubSpot id, to open its company page. Empty for a company only a "
        "project has, like a Lead Finder lead"
    )
    link: str | None = Field(
        description="Its project's page, like /leads/<id>, for a company that isn't in HubSpot"
    )
    kind: MoveKind = Field(
        description="headcount_jump, new_leader, new_office or capital_raise (TBC with Levi)"
    )
    words: str = Field(examples=["Jump on this now: a new COO"])
    on: date | None = Field(
        description="The move's day when known: a leader's arrival, a round's announcement, or "
        "the read that saw a jump"
    )
    found_at: datetime = Field(description="When Core Signal's read or alert saw it")
    context: TodayContext | None = Field(
        None,
        description="PLAN-V33 T4-1: its company's context. null: a company not in HubSpot (a "
        "lead), or the context couldn't be read",
        json_schema_extra=no_default_in_types,
    )


class SinceCount(Out):
    """One count in Since yesterday (PLAN-V33 choice 23), with the page it opens."""

    count: int = Field(ge=1, description="How many: 1 or more (none is left out)")
    link: str | None = Field(
        description="The website's page that shows them, like /assistant/meetings. null: no "
        "one page shows them all"
    )


class SinceDeal(Out):
    """A deal of mine that moved, for "Northwind moved to Proposal"."""

    id: str = Field(description="HubSpot's deal id: its page on the Deals tab is /deals/<id>")
    name: str = Field(description="The deal's name in HubSpot", examples=["Northwind - Fitout"])
    company: TodayCompany
    stage: str | None = Field(description="The stage it moved to, like Proposal")
    moved_at: datetime = Field(description="When it entered that stage")


class SinceDeals(Out):
    """My open deals that moved to a new stage in the window (PLAN-V33 choice 23)."""

    count: int = Field(ge=1, description="How many: 1 or more (none is left out)")
    deals: list[SinceDeal] = Field(description="The newest moves first, at most 3")
    link: str | None = Field(
        description="With the Deals tick: /deals/<id> for one deal, /deals for more. Without "
        "it: one deal's company page, /companies/<key>, with the Companies tick. Else null"
    )


class TodaySince(Out):
    """Since yesterday (PLAN-V33 choice 23): what changed since the last working day began,
    Melbourne time, as counts with links. A count with nothing to say is null; with nothing to
    say at all, Today's `since_yesterday` is null and the website leaves the line out."""

    start: datetime = Field(
        description="When the window starts: 00:00 Melbourne time on the last working day "
        "(yesterday; on a Sunday or a Monday, Friday). Public holidays aren't known (TBC)"
    )
    day: date = Field(description="That day, Melbourne time")
    words: str = Field(
        description="The line's start, without its colon: 'Since yesterday', or 'Since Friday' "
        "on a Sunday or a Monday",
        examples=["Since yesterday"],
    )
    new_leads: SinceCount | None = Field(
        description="The good leads the Lead Finder found in the window (pass or Director "
        "review, not sent to HubSpot or rejected, as the Companies page counts them), for "
        "everyone: leads have no owner. Only with the Lead Finder's Results tick. Its link is "
        "the Results page from that day"
    )
    deals_moved: SinceDeals | None = Field(
        description="My open deals (HubSpot doesn't mark the stage closed) that entered their "
        "stage in the window. With sign-in off, everyone's. null: none, or no HubSpot user"
    )
    news: SinceCount | None = Field(
        description="The companies with big moves Core Signal saw in the window, of those "
        "Jump on this now shows (`moves`). Its link: the company's page when there is one "
        "company, else null (the website may point at Jump on this now)"
    )
    pre_reads: SinceCount | None = Field(
        description="The pre-reads sent to me in the window (by when they were sent), but the "
        "ones I sent. Only with the Meetings tick. Its link: the pre-read for one, "
        "/assistant/meetings for more"
    )


class TodayWeek(Out):
    """My week (PLAN-V33 choice 24): my own numbers, counted as Reporting counts them (each call
    once across HubSpot and Contour, and first meetings with new leads), with no Reporting tick
    needed. Only I see them, and there is never a ranking. The targets come only to people in
    the BD team."""

    week_start: datetime = Field(
        description="00:00 on Monday this week, Melbourne time: calls count from here (TBC: "
        "Reporting counts the last 7 days)"
    )
    calls: int = Field(
        ge=0,
        description="My calls from week_start to now: our HubSpot copy's and the ones logged in "
        "Contour, a call in both counted once, a meeting's notes not counted",
    )
    calls_target: int | None = Field(
        description="Reporting's calls a week for each BD rep (14 to start, set in Admin), only "
        "for someone in the BD team. null: not in it, no BD team set, or no target set"
    )
    month_start: datetime = Field(description="00:00 on the 1st of this month, Melbourne time")
    first_meetings: int = Field(
        ge=0,
        description="My first meetings with new leads from month_start to now: each company's "
        "first meeting in our copy that wasn't cancelled, mine, with no deal opened before its "
        "day",
    )
    first_meetings_target: int | None = Field(
        description="Reporting's first meetings a month for each BD rep (4 to start, set in "
        "Admin), only for someone in the BD team. null: not in it, no BD team set, or no target "
        "set"
    )
    tasks_done_today: int | None = Field(
        description="My HubSpot tasks done since 00:00 today, Melbourne time: HubSpot counts "
        "them with each read of my tasks, and the count is kept with them (5 minutes; Sync reads "
        "again). null: my tasks can't be read now (`tasks_state` isn't ok, or the read failed), "
        "or HubSpot didn't count them"
    )


FirstCallKind = Literal["late_task", "deal", "account_pick", "new_lead"]


class TodayFirstCall(Out):
    """One of my three first calls today (PLAN-V35 T5-3)."""

    company: TodayCompany = Field(
        description="The company to call. Its key opens it on the Companies page, and call prep"
    )
    why_now: str = Field(
        description="Why this call matters today, in plain words: AI's, when it passed our "
        "checks, else code's own reasons",
        examples=["A task is late: it was due 2 Nov."],
    )
    first_line: str | None = Field(
        description="A first line to say when the call starts, written by AI. null: picked by "
        "our own rules, or AI's line didn't pass the checks"
    )
    reasons: list[str] = Field(
        description="What code found, in plain words: a late task, a deal that needs a nudge, a "
        "Worth a call reason, a new lead. Always code's"
    )
    kinds: list[FirstCallKind] = Field(
        description="Where the reasons are from: late_task, deal, account_pick (Worth a call), "
        "new_lead (a lead sent to HubSpot)"
    )
    ai_written: bool = Field(description="True when why now or the first line is AI's")


class TodayFirstCalls(Out):
    """My first calls today, as they were saved this morning. Free: no Claude request."""

    # Added in PLAN-V35 T5-7: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("tasks_note"))

    day: date = Field(description="The day they are for, Melbourne time")
    picks: list[TodayFirstCall] = Field(description="Up to 3, the best call first")
    ai_written: bool = Field(description="True when AI chose them and wrote their words")
    note: str | None = Field(
        description="One plain line when they are picked by our own rules, saying why (AI is "
        "switched off, it reached its limit, or it couldn't answer). null: AI chose them"
    )
    tasks_note: str | None = Field(
        None,
        description="One plain line when HubSpot was too slow for my late tasks this morning, "
        "so they aren't in the list (PLAN-V35 T5-7). null: they were read. An admin's 'Run "
        "now' of the job reads them again",
        json_schema_extra=no_default_in_types,
    )
    made_at: datetime = Field(description="When they were picked")


class Today(Out):
    """The Assistant's first page: my day, the most urgent first. Free: no Claude request."""

    # Added in PLAN-V23 T2-3, PLAN-V29 T5-6, PLAN-V30 T2-3, PLAN-V33 T4-1, PLAN-V35 T1-4 and T5-3,
    # and PLAN-V41 T1-4: the API always sends them, and the website's types leave them optional.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types(
            "next_meeting",
            "pre_reads",
            "deal_steps",
            "moves",
            "since_yesterday",
            "my_week",
            "items",
            "first_calls",
        )
    )

    parts: list[TodayPart] = Field(
        description="The parts this person sees, in order. A part left out also comes back empty"
    )
    tasks: list[TodayTask] = Field(
        description="My open HubSpot tasks: overdue first, then today's, then the next 7 days', "
        "each group soonest due first"
    )
    tasks_state: TasksState
    tasks_sentence: str | None = Field(
        description="Plain words when the tasks can't show, or show from an earlier read"
    )
    tasks_more: int = Field(
        description="Older overdue tasks HubSpot has beyond the ones listed (100 at most are read)"
    )
    meetings: list[TodayMeeting] = Field(
        description="My meetings today and tomorrow, soonest first"
    )
    next_meeting: TodayNextMeeting | None = Field(
        None,
        description="PLAN-V41 T1-4: my next client meeting after today, up to 14 days ahead "
        "(Melbourne days; tomorrow's counts): one I own or am on, not cancelled, or one typed in "
        "for a pre-read. From our own tables, with no HubSpot request. null: no `meetings` part",
        json_schema_extra=no_default_in_types,
    )
    pre_reads: list[TodayPreRead] = Field(
        description="The pre-reads sent to me, for meetings from today on (Melbourne), soonest "
        "first, at most 20: found by my HubSpot user, and by my own address"
    )
    calls: TodayCalls
    deals: list[TodayDeal] = Field(
        description="My open deals that need a nudge: close date passed first, then the longest "
        "without contact"
    )
    deals_more: int = Field(description="More such deals beyond the ones listed (50 at most)")
    deal_steps: list[TodayDealStep] = Field(
        default_factory=list,
        description="PLAN-V29 T5-6: my active deals (HubSpot doesn't mark the stage closed) with "
        "a check to act on, each with its top check and one suggested action: red first, as the "
        "Deals tab orders them, at most 10, without the ones I said Not now to in the last 7 "
        "days. Only with the Deals tick, never for a Viewer",
        json_schema_extra=no_default_in_types,
    )
    moves: list[TodayMove] = Field(
        default_factory=list,
        description="PLAN-V30 T2-3: the big moves Core Signal saw in the last 31 days at my "
        "HubSpot companies (I own the company, or an active deal on it) and, with the Lead "
        "Finder's tick, at its leads that aren't in HubSpot: newest first, at most 10. Each is "
        "Jump on this now. With sign-in off, every HubSpot company's. It has no part of its own "
        "in `parts`: show it when it isn't empty",
        json_schema_extra=no_default_in_types,
    )
    since_yesterday: TodaySince | None = Field(
        None,
        description="PLAN-V33 T4-1: Since yesterday, the line under the greeting. null: "
        "nothing to say, or it couldn't be read",
        json_schema_extra=no_default_in_types,
    )
    my_week: TodayWeek | None = Field(
        None,
        description="PLAN-V33 T4-1: My week, my own numbers. null: sign-in is off, my account "
        "has no HubSpot user (it counts by HubSpot user), or it couldn't be read",
        json_schema_extra=no_default_in_types,
    )
    items: list[TodayItemOut] = Field(
        default_factory=list,
        description="PLAN-V35 T1-4: what the other projects add to Today, like Finance's claims "
        "to approve (core/today_items.py), by fixed rules, with no AI and no HubSpot request. "
        "Each says where it goes (`place`): Next up's items first, then Waiting on you's, each "
        "the soonest due first, one with no due time after those, then the heaviest. At most 5 "
        "in each place, and 5 from one project: the heaviest stay. A project that can't be read "
        "is left out. It has no part of its own in `parts`: show them when there are some. "
        "Empty: no project added anything",
        json_schema_extra=no_default_in_types,
    )
    first_calls: TodayFirstCalls | None = Field(
        None,
        description="PLAN-V35 T5-3: my three first calls today, for the First calls tile, read "
        "from what the morning job saved (weekdays at 6:50): opening Today never asks AI. null: "
        "none were picked for me today (the job is off, it is the weekend, I am not on its "
        "list, sign-in is off, or it found nobody to call). It has no part of its own in "
        "`parts`: show the tile when it isn't null",
        json_schema_extra=no_default_in_types,
    )
    quiet_days: int = Field(description="The days without contact that make a deal quiet")
    checked_at: datetime = Field(
        description="When the tasks shown were read from HubSpot. When none could be read: when "
        "this answer was made"
    )


# --- A task on its own (T1-4, the contract's part 3) ---------------------------------------------

TASK_SUBJECT_MAX_CHARS = 200
TASK_BODY_MAX_CHARS = 2_000


class AssistantTaskIn(BaseModel):
    """One HubSpot task, as the review card sends it."""

    model_config = ConfigDict(extra="forbid")

    company_key: SafeText = Field(
        max_length=64,
        description="The company: its HubSpot id. A Lead Finder company that isn't in HubSpot "
        "yet (lead:<id>) can't have a task",
        examples=["201"],
    )
    subject: SafeText = Field(
        max_length=TASK_SUBJECT_MAX_CHARS,
        description="What to do, 1 to 200 characters once trimmed (422 `task_empty`). An email "
        "address or a phone number in it is sent as [email left out] or [number left out]",
        examples=["Send Sample Logistics the floor plan"],
    )
    body: SafeText = Field(
        "", max_length=TASK_BODY_MAX_CHARS, description="More words, if any, up to 2,000"
    )
    due: date = Field(description="The day it is due: today or later, Melbourne time")
    kind: NoteTaskKind = Field("todo", description="call, email or todo")
    owner_id: str | None = Field(
        None,
        max_length=32,
        pattern=r"^[A-Za-z0-9_-]+$",
        description="A teammate's HubSpot owner id, from GET /team. None: me",
    )
    deal_id: str | None = Field(
        None,
        max_length=32,
        pattern=r"^[0-9]+$",
        description=(
            "The deal the task is about (PLAN-V29 T5-4: the Deals tab's 'Make it a task'): the "
            "task is linked to the deal too. One of the company's deals in our HubSpot copy "
            "(422 `deal_not_on_company` otherwise). None: the company only, which needs the Call "
            "logs or the Meetings tick: with the Deals tick only, 403 `feature_not_allowed`"
        ),
        examples=["501"],
    )


# --- The team email (T1-5, the contract's part 4) -------------------------------------------------

EMAIL_SUBJECT_MAX_CHARS = 120
EMAIL_BODY_MAX_CHARS = 4_000


class AssistantEmailIn(BaseModel):
    """An email to teammates, as the review card sends it."""

    model_config = ConfigDict(extra="forbid")

    owner_ids: list[OwnerId] = Field(
        default_factory=list,
        max_length=MAX_RECIPIENTS,
        description="Teammates from GET /team, by HubSpot owner id. Each needs a Contour account "
        "(422 `no_account` otherwise, with why)",
    )
    emails: list[Address] = Field(
        default_factory=list,
        max_length=MAX_RECIPIENTS,
        description="Contour addresses typed in full. One outside address refuses the whole send "
        "(422 `outside_address`, naming it)",
    )
    subject: SafeText = Field(
        max_length=EMAIL_SUBJECT_MAX_CHARS,
        description="1 to 120 characters once trimmed (422 `subject_empty`)",
        examples=["The Sample Logistics floor plan"],
    )
    body: SafeText = Field(
        max_length=EMAIL_BODY_MAX_CHARS,
        description="1 to 4,000 characters once trimmed (422 `body_empty`). An email address or a "
        "phone number in it is sent as [email left out] or [number left out]",
    )
    company_key: SafeText | None = Field(
        None,
        max_length=64,
        description="A company in HubSpot (its id): the email links to it in Contour",
        examples=["201"],
    )


class TeamEmailPerson(Out):
    owner_id: str | None = Field(description="The teammate's HubSpot owner id. None: typed in")
    name: str | None = Field(description="Their name, when known")
    address: str = Field(description="The Contour address it goes to")


class TeamEmail(Out):
    """The team email as it goes (a preview), or as it went (a send)."""

    subject: str
    text: str = Field(description="The plain text, ending 'Sent by {name} from Contour HQ'")
    html: str = Field(description="The HTML version, with every value escaped")
    people: list[TeamEmailPerson] = Field(description="1 to 20 people, each once")
    reply_to_me: bool = Field(
        description="A reply goes to my own Contour address. False: to the sender's address"
    )
    company: TodayCompany | None = Field(description="The company it links to, if any")
    can_send: bool = Field(description="Email is set up, so it can be sent now")
    waiting_for: str | None = Field(description="Why it can't be sent now, in plain words")
    sends_left: int = Field(description="Team emails I may still send today (30 a day, TBC)")
    sent_at: datetime | None = Field(description="When it was sent. None for a preview")


# --- The hint list (PLAN-V23 T1-1, the contract's part 1) ---------------------------------------

# company: a company (or another name for it, like a deal's client); person: a client person;
# teammate: someone at Contour, by their HubSpot name; word: a fixed word, like fitout.
NameKind = Literal["company", "person", "teammate", "word"]


class AssistantName(Out):
    text: str = Field(
        description="The name as said: a company without Pty Ltd and the like, a person's full "
        "name, or a fixed word",
        examples=["Sample Logistics"],
    )
    kind: NameKind
    company_key: str | None = Field(
        description="The company it belongs to, for a company or a client person. None for a "
        "teammate or a word"
    )


class AssistantNames(Out):
    """The names this person is most likely to say, for the mic: the speech service's hints, and
    the list a misheard name is fixed against on every page. Free: no HubSpot request."""

    # Added in PLAN-V25: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("places"))

    names: list[AssistantName] = Field(
        description="At most the Settings page's number (50 to start), most likely first, each "
        "name once"
    )
    places: list[str] = Field(
        default_factory=list,
        description="The word list's places (PLAN-V25 T4-1): the cities and suburbs of the "
        "companies and offices in our copy, the most common first, at most 200, each once. For "
        "the name fix, and Chrome's hints when they are on. The office words are the website's own",
    )


# --- Learned names (PLAN-V23 T1-2, the contract's part 2) ---------------------------------------

HEARD_MAX_CHARS = 80


class LearnedNameIn(BaseModel):
    """A name the rep fixed on the card: the words as heard, and the company they picked."""

    model_config = ConfigDict(extra="forbid")

    heard: SafeText = Field(
        min_length=1,
        max_length=HEARD_MAX_CHARS,
        description="The words as heard, like North Wind: 1 to 80 characters. An email address "
        "or a phone number in them is refused (422 `contact_details`)",
        examples=["North Wind"],
    )
    company_key: SafeText = Field(
        min_length=1,
        max_length=64,
        description="The company the rep picked: a HubSpot id, or lead:<id>",
        examples=["201"],
    )


class LearnedNameOut(Out):
    id: uuid.UUID
    heard: str = Field(description="The words as heard, tidied")
    company_key: str
    company_name: str = Field(
        description="The company's name in our copy now, else its name when it was taught"
    )
    taught_by: str | None = Field(description="Who taught it. None: sign-in was off, or gone")
    created_at: datetime


class LearnedNamePage(Out):
    total: int
    items: list[LearnedNameOut] = Field(description="The newest first")


# --- Adding a company (PLAN-V23 T1-4, the contract's part 4) ------------------------------------

NEW_COMPANY_MAX_CHARS = 120
CITY_MAX_CHARS = 120


class AssistantCompanyIn(BaseModel):
    """A company to add to HubSpot, as the card has it."""

    model_config = ConfigDict(extra="forbid")

    name: SafeText = Field(
        min_length=1,
        max_length=NEW_COMPANY_MAX_CHARS,
        description="The company's name, 1 to 120 characters once its spaces are tidied (422 "
        "`company_name_empty` otherwise). No email address or phone number (422 "
        "`contact_details`)",
        examples=["Sample Logistics Pty Ltd"],
    )
    city: SafeText | None = Field(
        None,
        max_length=CITY_MAX_CHARS,
        description="Its city, when one was said, like Perth. Empty: none",
        examples=["Perth"],
    )


class AssistantCompanyPreview(Out):
    """What adding the company would do. Nothing is written to HubSpot."""

    name: str = Field(description="The name as it would be added, its spaces tidied")
    city: str | None
    similar: list[CompanyHit] = Field(
        description="HubSpot's companies with a close name, best first, at most 5, each read "
        "into our copy so the card can use it"
    )
    exists: CompanyHit | None = Field(
        description="A company HubSpot (or our copy) already has with this name: adding it again "
        "is refused (409 `company_exists`). Use this one"
    )
    can_write: bool = Field(description="Companies can be added to HubSpot now")
    waiting_for: str | None = Field(description="Why they can't, in plain words")
    sentence: str | None = Field(
        description="The card's line, in plain words: adding is off, the name is there already, "
        "or HubSpot has a company like it. None when there is nothing to say"
    )


class AssistantCompanyAdded(Out):
    company_key: str = Field(description="The company's HubSpot id: use it on the card")
    company: CompanyHit = Field(description="The company as our copy has it now")
    hubspot_url: str | None = Field(description="The company in HubSpot, when HubSpot gave it")


# --- The card's own company find (PLAN-V24 T3-2, choice 19) -------------------------------------

FIND_WORDS_MAX_CHARS = 120


class AssistantCompanyFind(Out):
    """A company said or typed again on the review card, found as a command finds it. Free: no
    Claude request."""

    company: AssistantCompany = Field(
        description="As a command's `company`: the words as heard, then `found` (one match) or "
        "`choices` (two or more, best first), with `from_hubspot`, and `can_add` when it is found "
        "nowhere. `from_page` is always false: the card sends no company on screen"
    )
    line: str | None = Field(
        description="The company's line, as a command gives it in `unsure`: like 'Northwind Pty "
        "Ltd is new in HubSpot. We'll use it.', 'Which North Wind?' or 'North Wind isn't in "
        "HubSpot. Add it, or pick another company.' None when one company was found in our copy "
        "or by a learned name"
    )


# --- The Tasks page (PLAN-V33 T3-2) ---------------------------------------------------------------

# mine: my own tasks (the default). team: the owners in my HubSpot teams, me included, as
# Meetings' My team. assigned: the tasks Contour made in my name for someone else.
TasksView = Literal["mine", "team", "assigned"]
# The five groups of open tasks, by Melbourne days (choice 16), and done (Done lately).
TaskListGroup = Literal["overdue", "today", "this_week", "later", "no_date", "done"]
# Whether My team can pick anything out, as Meetings says it (`schemas.TeamState`).
TasksTeamState = Literal["ready", "not_linked", "no_team", "none_in_hubspot"]


class TaskOwner(Out):
    id: str = Field(description="HubSpot's owner id")
    name: str = Field(
        description="Their name in our copy of HubSpot, else 'HubSpot owner <id>'. Never an "
        "email address"
    )


class AssistantTaskItem(Out):
    """One task on the Tasks page. Never an email address or a phone number."""

    id: str = Field(description="HubSpot's task id")
    subject: str = Field(
        description="One line, with email addresses and phone numbers left out", max_length=300
    )
    kind: NoteTaskKind = Field(
        description="HubSpot's task type: call, email or todo (the filters' Calls, Emails and "
        "To-dos)"
    )
    status: str = Field(
        description="HubSpot's status: NOT_STARTED, IN_PROGRESS, WAITING, DEFERRED, or "
        "COMPLETED in Done lately"
    )
    priority: TaskPriorityName | None
    group: TaskListGroup = Field(
        description="overdue (due before today), today, this_week (after today, to Sunday), "
        "later, no_date (no due date): Melbourne days. done: in Done lately"
    )
    due: date | None = Field(description="The day it is due, Melbourne time. null: no due date")
    due_at: datetime | None = Field(description="HubSpot's due time. null: no due date")
    done_at: datetime | None = Field(
        description="When it was ticked done, when HubSpot says (Done lately). null: open"
    )
    owner: TaskOwner | None = Field(description="Who the task is for. null: nobody in HubSpot")
    company: TodayCompany | None = Field(
        description="Its company, when it is linked to one in our HubSpot copy (Open the "
        "company: its page is /companies/<key>)"
    )
    hubspot_url: str | None = Field(
        description="The task in HubSpot, when HubSpot gave it (Write the email opens it)"
    )
    can_change: bool = Field(
        description="Done, Open again and Move it to work on it: it is my own task, and my "
        "account isn't a Viewer. false: read-only, like 'Only Jo Sample can change this task.'"
    )


class AssistantTasks(Out):
    """The Tasks page: one view's open tasks of any date, in five groups, then Done lately for
    Mine. Free: no Claude request."""

    view: TasksView
    state: TasksState = Field(
        description="As Today's `tasks_state`: ok; no_owner (my account isn't linked to "
        "HubSpot, or nobody is signed in); no_access (HubSpot won't let Contour read tasks); "
        "off (HubSpot isn't connected); failed (HubSpot didn't answer, and no earlier read is "
        "kept); none (my account has no HubSpot user, so Mine and My team aren't read, as "
        "Today). Assigned by me goes by my Contour account, so it reads even then"
    )
    sentence: str | None = Field(
        description="Plain words when the tasks can't show, show from an earlier read, or My "
        "team is empty. null: nothing to say"
    )
    team_state: TasksTeamState | None = Field(
        description="My team only, as Meetings says it: ready, not_linked, no_team or "
        "none_in_hubspot (both empty). null for Mine and Assigned by me"
    )
    tasks: list[AssistantTaskItem] = Field(
        description="The open tasks in their groups, in this order: overdue, today, this_week, "
        "later, no_date. Each group soonest due first; no_date newest made first. Every task up "
        "to the cap comes, so the type filter and the search work on the page"
    )
    more: int = Field(
        description="Open tasks HubSpot has past the cap, which aren't listed: those with no due "
        "date first, then the furthest ahead, and the oldest overdue only when the tasks due by "
        "Sunday fill the cap on their own. Assigned by me: the open tasks I gave past the cap "
        "(of my newest 1,000 given, TBC). Over 0: 'Showing the first 500 tasks.'"
    )
    cap: int = Field(description="The most open tasks a view lists: 500 (TBC)")
    done: list[AssistantTaskItem] = Field(
        description="Mine only: Done lately, my tasks done in the last `done_days` days, newest "
        "done first, each with Open again. Empty for My team and Assigned by me"
    )
    done_more: int = Field(description="Done lately: more past the cap, which aren't listed")
    done_days: int = Field(description="The days Done lately looks back: 14 (TBC)")
    checked_at: datetime = Field(
        description="When the tasks shown were read from HubSpot. When none could be read: when "
        "this answer was made"
    )


# --- One task, and Move it to (PLAN-V33 T3-3) -----------------------------------------------------


class TaskDeal(Out):
    id: str = Field(description="HubSpot's deal id: its page on the Deals tab")
    name: str
    stage: str | None = Field(description="Its stage, like 'Qualified Deal'")
    amount_aud: Decimal | None = Field(description="A$. null: HubSpot has no amount")
    hubspot_url: str | None


class AssistantTaskPanel(Out):
    """One task's side panel (choice 18). Free: no Claude request."""

    task: AssistantTaskItem = Field(description="The task as the list shows it, read just now")
    note: str | None = Field(
        description="The task's note from HubSpot, as plain text with email addresses and phone "
        "numbers left out, at most 1,000 characters (TBC). null: it has none"
    )
    last_contact: date | None = Field(
        description="The company's last contact (a Melbourne day), from our copy, as Today "
        "counts it. null: no company, or none known"
    )
    deal: TaskDeal | None = Field(
        description="From our copy: the deal the task is linked to in HubSpot, else the "
        "company's only open deal. null: neither"
    )
    made_by: str | None = Field(
        description="Who made the task in Contour, when Contour knows (an Assistant task, a "
        "pre-read sent, a call log's follow-up): their name. null: made in HubSpot, or not known"
    )
    made_at: datetime | None = Field(description="When Contour made it. null: not known")


class AssistantTaskMoveIn(BaseModel):
    """Move it to: a day (Tomorrow, Next Monday or Pick a day), or Undo's exact time."""

    model_config = ConfigDict(extra="forbid")

    day: date | None = Field(
        None,
        description="The day picked: the task is due at 9:00 am that day, Melbourne time, as a "
        "new task is. Today or later",
        examples=["2026-12-09"],
    )
    due_at: datetime | None = Field(
        None,
        description="Undo: the exact due time to put back, the move's `old_due_at`, with its time "
        "zone (one without is read as UTC). Send `day` or `due_at`, not both",
    )


class AssistantTaskMoved(Out):
    """A task moved to another day."""

    task: AssistantTaskItem = Field(description="The task as it is now, in its new group")
    old_due_at: datetime | None = Field(
        description="Its due time before the move: Undo sends it back as `due_at`. null: it had "
        "no due date, so there is no Undo"
    )
    sentence: str = Field(
        description="The toast's words, like 'Moved to Wednesday 9 Dec.', or 'It's due Wednesday "
        "9 Dec already.' when nothing was sent"
    )
    changed: bool = Field(
        description="false: HubSpot had that due time already, so nothing was sent"
    )
    write_id: uuid.UUID = Field(description="The move's row in HubSpot's write log")
