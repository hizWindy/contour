"""What the Companies routes take and give (PLAN-V10). The website's types come from these."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, model_validator

from apps.companies.deals.stages import DealState, StageKind
from core.ai_work import StageCount
from core.api.models import SafeText, no_default_in_types, optional_in_types
from core.config import VoiceTool
from core.coresignal.growth import GrowthPart, no_growth
from core.hubspot.meetings import Meeting, MeetingsState, MeetingWhere

Source = Literal["hubspot", "lead"]
# For a field named `date` with a default: in the class body the name `date` is the field by the
# time the annotation is read, so the type needs a name of its own.
DayOrNone = date | None
# last_activity is the default (PLAN-V18 T1-6): the newest activity first.
SortKey = Literal["last_activity", "name", "staff", "lease", "last_talk"]
SortOrder = Literal["asc", "desc"]
PeopleStatus = Literal["ready", "waiting"]
ToneKey = Literal["friendly", "direct", "consultative", "formal"]  # the tone presets (PLAN-V15)


class Out(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


# --- The list ----------------------------------------------------------------------------------


class CompanySign(Out):
    """A fresh sign about a HubSpot company a project left out (PLAN-V36 choice 9)."""

    text: str = Field(description="What the news said, in a summary (not a quote)")
    url: str | None = Field(description="The news link")
    date: Annotated[date | None, Field(description="The page's date, else the event's")]


class CompanyRow(Out):
    # Added in PLAN-V18 and PLAN-V36: the API always sends them, and the website's types leave
    # them optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("last_activity", "new_sign"))

    key: str = Field(description="The HubSpot id, or lead:<id> for a lead not in HubSpot yet")
    name: str
    domain: str | None
    city: str | None
    industry: str | None
    staff: int | None = Field(description="Staff, as HubSpot has it (the whole company)")
    owner: str | None = Field(description="The HubSpot owner's name")
    last_talk: date | None = Field(description="When someone last talked to them, per HubSpot")
    last_activity: date | None = Field(
        None,
        description="The newest of HubSpot's Last activity date and Last contacted, as a "
        "Melbourne date. None for a company with neither, and for a Lead Finder row",
    )
    next_lease_end: date | None = Field(description="The nearest lease end still to come")
    deal: DealState
    source: Source = Field(description="hubspot, or lead: found by the Lead Finder, not in HubSpot")
    lead_result: str | None = Field(
        None, description="The Lead Finder's newest result. Only with the Lead Finder tick."
    )
    lead_score: int | None = Field(None, description="Only with the Lead Finder tick")
    new_sign: CompanySign | None = Field(
        None,
        description="The newest fresh sign a project kept about this HubSpot company when it left "
        'it out (PLAN-V36): the row shows "New sign". Under 30 days old. None for most '
        "companies, and for a lead",
    )


class CompanyPage(Out):
    total: int
    items: list[CompanyRow]
    leads_shown: bool = Field(
        description="True when this person sees the Lead Finder's rows and fields (its tick)"
    )


class CompanyFacetValue(Out):
    value: str
    count: int


class CompanyFacets(Out):
    cities: list[CompanyFacetValue]
    owners: list[CompanyFacetValue] = Field(description="Owners with the most companies first")
    leads_shown: bool


# --- One company -------------------------------------------------------------------------------


class CompanyOffice(Out):
    label: str
    city: str | None
    street: str | None
    level: str | None
    lease_end: date | None
    moved_in: date | None
    office_m2: Decimal | None
    linkedin_staff: int | None
    quality: str | None


class CompanyDeal(Out):
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("deal_id"),
    )

    name: str
    stage: str | None
    state: StageKind
    pipeline: str | None
    amount_aud: Decimal | None
    close_date: date | None
    owner: str | None
    next_step: str | None
    hubspot_url: str | None
    deal_id: str | None = Field(
        None,
        description="HubSpot's deal id when Contour's own deal page opens it: HubSpot marks its "
        "stage open, as GET /deals/{deal_id} needs (PLAN-V40 T4-5). Null for a closed deal and "
        "for one whose stage our copy doesn't know: that page answers 404 for both. Null by "
        "default",
        json_schema_extra=no_default_in_types,
    )


class CompanyNote(Out):
    text: str = Field(description="What a page said, in a summary (not a quote)")
    url: str | None
    date: date | None
    found_by: str = Field(description="The project that saved it, like lead_finder")


class CompanyPerson(Out):
    id: str = Field(description="HubSpot's contact id")
    name: str
    title: str | None
    phone: str | None
    last_activity: datetime | None


class CompanyCall(Out):
    id: str
    called_at: datetime | None
    person: str | None
    owner: str | None
    minutes: int | None
    outcome: str | None
    note: str | None
    hubspot_url: str | None


class CompanyLead(Out):
    title: str = Field(description="The project's name, like Lead Finder")
    lead_id: uuid.UUID
    result: str
    result_label: str
    score: int
    score_checked: int | None
    summary: str
    best_sign: str | None
    sign_date: date | None
    status: str
    found_at: datetime
    link: str


RelationshipStage = Literal[
    "open_deal", "customer", "past_customer", "lost_deal", "contacted", "cold"
]


class Relationship(Out):
    """Where we stand with the company (PLAN-V15 T3-3). Both call scripts open from it."""

    stage: RelationshipStage
    since: DayOrNone = Field(
        description=(
            "The date the stage rests on: the last talk, or the won or lost deal's close date. "
            "None when there is none, as for an open deal or a cold call"
        )
    )
    reason: str = Field(
        description="One plain sentence, like 'Open deal: Perth fitout, at Proposal.'"
    )
    source: str = Field(
        description="Where it shows, like 'HubSpot deal' or 'HubSpot call, 3 Mar 2026'"
    )


class CompanyDetail(Out):
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types(
            "relationship", "meetings", "growth", "calls_more", "meetings_more"
        ),
    )

    key: str
    source: Source
    name: str
    domain: str | None
    website: str | None
    city: str | None
    state: str | None
    industry: str | None
    staff: int | None
    linkedin_staff: int | None
    description: str | None
    owner: str | None
    lifecycle_stage: str | None
    last_talk: date | None
    last_talk_note: str | None = Field(description="The newest call note, once calls are copied")
    next_lease_end: date | None
    deal: DealState
    hubspot_url: str | None
    offices: list[CompanyOffice]
    deals: list[CompanyDeal]
    notes: list[CompanyNote] = Field(description="Saved notes under 30 days old, newest first")
    people: list[CompanyPerson]
    calls: list[CompanyCall] = Field(description="The newest calls first, at most 20")
    calls_more: bool = Field(
        False,
        description="True when it has more calls in our copy than the 20 in `calls` "
        "(PLAN-V40 T4-5): its record then says the older ones are in HubSpot. False by default",
        json_schema_extra=no_default_in_types,
    )
    people_status: PeopleStatus = Field(
        description="waiting: HubSpot can't give contacts and calls yet (its scopes)"
    )
    lead: CompanyLead | None = Field(description="Only with the Lead Finder tick")
    relationship: Relationship = Field(
        description="Where we stand: open deal, customer, past customer, lost deal, contacted "
        "before, or cold (PLAN-V15). The API always sends it"
    )
    meetings: list["MeetingItem"] = Field(
        default_factory=list,
        description="Its next three meetings, soonest first, then its last 20, newest first "
        "(PLAN-V17; 20 since PLAN-V40 T4-5). A past one has no group. Each says whether the "
        "Meetings page lists it (`in_meetings`). Empty while meetings are off or not read yet",
    )
    meetings_more: bool = Field(
        False,
        description="True when it has older past meetings in our copy than the 20 in `meetings` "
        "(PLAN-V40 T4-5). False by default",
        json_schema_extra=no_default_in_types,
    )
    growth: GrowthPart = Field(
        default_factory=no_growth,
        description="Its Growth part (PLAN-V30 choice 10): the newest saved Core Signal numbers, "
        "read free, by its website or HubSpot id: numbers, none, or failed with why. The API "
        "always sends it",
    )


# --- The prep box ------------------------------------------------------------------------------


class CompanyHit(Out):
    key: str
    name: str
    city: str | None
    industry: str | None
    source: Source


class PersonHit(Out):
    id: str
    name: str
    title: str | None
    company_key: str | None
    company_name: str | None


class CompanySearch(Out):
    people: list[PersonHit]
    companies: list[CompanyHit]


# --- Call prep (PLAN-V10 D2 to D4) ---------------------------------------------------------------

SourceKind = Literal["hubspot", "call", "memory", "lead", "report", "web"]
PrepStatus = Literal["searching", "ready", "failed"]
PrepKind = Literal["person", "cold"]
PrepTrigger = Literal["person", "search_ahead"]
StillThere = Literal["yes", "no", "unknown", "not_checked"]


class PrepSource(Out):
    id: str = Field(
        description="F1, F2 ... for a fact from the pack, R1, R2 ... for one from the company's "
        "research report (PLAN-V29), W1, W2 ... for a web page"
    )
    kind: SourceKind = Field(description="`report`: from the company's research report")
    label: str = Field(description="Where it came from, like 'HubSpot: Perth office'")
    url: str | None
    date: date | None


class PrepFact(Out):
    id: str
    text: str
    source: PrepSource


class PrepPerson(Out):
    id: str
    name: str
    title: str | None


class PrepFacts(Out):
    """Everything we already know, each fact with its source. Free: no Claude request."""

    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types(
            "copy_at", "my_last_note", "report_id", "growth", "first_call"
        ),
    )

    company_key: str
    company_name: str
    city: str | None
    industry: str | None
    staff: int | None
    owner: str | None
    deal: DealState
    next_lease_end: date | None
    last_talk: date | None
    hubspot_url: str | None
    person: PrepPerson | None
    phone: str | None = Field(description="The number to ring: the person's, else the company's")
    last_call: CompanyCall | None
    facts: list[PrepFact]
    people: list[CompanyPerson] = Field(description="For 'Who are you calling?'")
    people_status: PeopleStatus
    prep_enabled: bool = Field(description="False: call scripts are switched off (Settings)")
    names_ok: bool = Field(
        description="False: no names go to Claude (Levi's OK pending), so there is no web check"
    )
    prep_cap_usd: Decimal = Field(
        Decimal("0.25"),
        description="The most one prep may cost: what 'Research again' costs at most (PLAN-V14)",
    )
    copy_at: datetime | None = Field(
        None,
        description="When the last HubSpot sync finished, so the card can say an old copy is old "
        "(PLAN-V15). None before the first sync",
    )
    my_last_note: "MyLastNote | None" = Field(
        None,
        description="My newest call note on this company that isn't in HubSpot yet, for Last talk "
        "(PLAN-V17). None when there is none, or while call notes are off",
    )
    report_id: uuid.UUID | None = Field(
        None,
        description="The company's fresh research report whose facts are in the pack, R1, R2 ... "
        "(PLAN-V29): open it at /research/<id>. None: no fresh report, or no Research tick",
    )
    growth: GrowthPart = Field(
        default_factory=no_growth,
        description="The company's Growth part, as its page has it (PLAN-V30 choice 10): the "
        "newest saved Core Signal numbers, read free. Shown only: it isn't one of the facts "
        "Claude gets. The API always sends it",
    )
    first_call: "PrepFirstCall | None" = Field(
        None,
        description="PLAN-V35 T5-7: set when this company is one of my three first calls today, "
        "with Today's first line, so call prep shows it while call scripts are switched off "
        "too. Read from what the morning job saved: no Claude request. The asker's own. null: "
        "it isn't one of my first calls today",
        json_schema_extra=no_default_in_types,
    )


class ScriptLine(Out):
    text: str
    sources: list[str] = Field(description="The ids of the sources this line rests on")


class Objection(Out):
    they_say: str
    answer: ScriptLine


class FollowUp(Out):
    """What to ask next, after one likely answer (PLAN-V10 F1)."""

    if_they_say: str = Field(description="A likely answer, in a few words, like 'We'll move'")
    ask: str = Field(description="The question to ask next")


class GuidedQuestion(ScriptLine):
    """A question to ask on the call, with what to ask next for each likely answer."""

    follow_ups: list[FollowUp] = Field(
        default_factory=list, description="Empty for a prep made before 9 Nov"
    )


class NewsLine(ScriptLine):
    """A news item, with the date of the newest dated source it cites (PLAN-V14 T1-2)."""

    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("date"),
    )

    date: DayOrNone = Field(
        None,
        description=(
            "When it happened: the newest date of the web pages and saved notes it cites. "
            "None when none of them has a date, or for a prep made before 11 Nov"
        ),
    )


class PrepScript(Out):
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("tone_line"),
    )

    still_there: StillThere
    still_there_note: ScriptLine | None
    news: list[NewsLine] = Field(description="Newest first, with undated items last")
    opener: list[ScriptLine]
    why_now: list[ScriptLine]
    questions: list[GuidedQuestion]
    if_they_say: list[Objection]
    goal: ScriptLine | None
    dropped: int = Field(description="Lines left out because they had no source")
    tone_line: str | None = Field(
        None,
        description="Claude's own line on how to sound, in the chosen tone (PLAN-V15). Advice, "
        "not said aloud. None for a prep made before 12 Nov",
    )


class StyleUsed(Out):
    """Which style notes a script was written with (PLAN-V14). A free script uses none."""

    mine: bool = Field(False, description="True when the asker's own style went in")
    team_notes: int = Field(0, description="How many team style notes went in")


class PrepFirstCall(Out):
    """Today's first line for this company (PLAN-V35 T5-3): it is one of the three first calls
    picked for the person asking, this morning."""

    first_line: str | None = Field(
        description="Today's first line: what to say when the call starts, written by AI this "
        "morning. null: the company was picked by our own rules, so there is no line"
    )
    why_now: str = Field(description="Why this call matters today, in plain words")
    ai_written: bool = Field(description="True when the words are AI's")


class PrepOut(Out):
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types(
            "style_used",
            "tone_used",
            "stage_used",
            "waiting_ahead",
            "report_used",
            "stage_count",
            "usual_seconds",
            "first_call",
        ),
    )

    id: uuid.UUID
    company_key: str
    company_name: str
    person: PrepPerson | None
    kind: PrepKind
    trigger: PrepTrigger
    status: PrepStatus
    stage: int = Field(
        description="How many of its 3 steps are done: reading HubSpot, checking the web, writing "
        "the script. The step after them is under way: 1 while the web is checked, 2 while the "
        "script is written without the web. A failed prep stops at the step it failed at"
    )
    error: str | None = Field(description="Why it failed, in plain words")
    script: PrepScript | None
    sources: list[PrepSource]
    web_checked: bool = Field(description="True when this prep searched the web itself")
    reused: bool = Field(description="True when a ready prep from the last days came back")
    made_by: str | None = Field(description="Who asked, or None for the morning search ahead")
    created_at: datetime
    finished_at: datetime | None
    style_used: StyleUsed = Field(
        default_factory=StyleUsed,
        description="The style notes the script was written with. None for a prep before 11 Nov "
        "or one made with no notes",
    )
    tone_used: ToneKey | None = Field(
        None,
        description="The tone it was written in (PLAN-V15). None for a prep before 12 Nov. When "
        "it differs from mine, the card offers Research again; a tone change spends nothing",
    )
    stage_used: RelationshipStage | None = Field(
        None, description="The relationship stage it was written for. None before 12 Nov"
    )
    waiting_ahead: int | None = Field(
        None,
        description="While it waits over a second for Claude: how many requests are ahead of it "
        "in its lane (PLAN-V26). None when it isn't waiting",
        json_schema_extra=no_default_in_types,
    )
    report_used: bool = Field(
        False,
        description="It was written with the company's research report (R1, R2 ...). Shown only "
        "to people with the Research tick (PLAN-V29). False for a prep before 30 Nov",
        json_schema_extra=no_default_in_types,
    )
    stage_count: StageCount | None = Field(
        None,
        description="While it runs, from the web check on: the saved news it reads, for 'Reading "
        "12 news items' (PLAN-V31). None otherwise, or with no saved news",
        json_schema_extra=no_default_in_types,
    )
    usual_seconds: int | None = Field(
        None,
        description="While it runs: how long a prep usually takes, in seconds (the median of the "
        "last 30 days). None with fewer than 5 timed preps, and once it ends",
        json_schema_extra=no_default_in_types,
    )
    first_call: PrepFirstCall | None = Field(
        None,
        description="PLAN-V35 T5-3: set when this company is one of my three first calls today, "
        "with Today's first line. Read from what the morning job saved: no Claude request. It "
        "is the asker's own, whoever made the prep. null: it isn't one of my first calls today",
        json_schema_extra=no_default_in_types,
    )


class PrepAsk(BaseModel):
    company_key: str = Field(min_length=1, max_length=64)
    contact_id: str | None = Field(None, max_length=32, description="HubSpot's contact id")
    cold: bool = Field(False, description="A cold call to the switchboard: no person")
    refresh: bool = Field(False, description="Make a new one, even if one is fresh")


class PrepChip(Out):
    """One of my preps from today, for the chips under the prep box."""

    id: uuid.UUID
    company_key: str
    company_name: str
    person_name: str | None
    kind: PrepKind
    status: PrepStatus
    created_at: datetime


# --- Script edits and style notes (PLAN-V14 T1-3) ------------------------------------------------

# opener.0, why_now.2, question.4, if_they_say.1 or goal. A list slot goes up to its longest list
# (5 questions), so an edit past the end of a shorter new draft is kept.
SLOT_PATTERN = r"^(?:(?:opener|why_now|question|if_they_say)\.[0-4]|goal)$"
LINE_MAX_CHARS = 400
MINE_MAX_CHARS = 600
TEAM_MAX_CHARS = 200
TEAM_MAX_NOTES = 8
StyleStatus = Literal["active", "suggested", "rejected", "retired"]


class ScriptEditIn(BaseModel):
    company_key: str = Field(min_length=1, max_length=64)
    contact_id: str | None = Field(None, max_length=32, description="None for a cold call")
    slot: str = Field(pattern=SLOT_PATTERN, description="opener.0, why_now.1, question.2 ... goal")
    text: str = Field(min_length=1, max_length=LINE_MAX_CHARS)


class ScriptEditOut(Out):
    """One line of one call in my own words. Only I see it."""

    slot: str
    text: str
    updated_at: datetime


class StyleNoteOut(Out):
    id: uuid.UUID
    text: str
    status: StyleStatus
    suggested_by: str | None = Field(description="Who wrote it, or None if they are gone")
    decided_by: str | None = Field(description="The Admin who approved, rejected or retired it")
    decided_at: datetime | None
    created_at: datetime


class ToneChoice(Out):
    key: ToneKey
    label: str = Field(description="Its name on screen, like Direct")
    line: str = Field(description="What it means, like 'Short sentences, the reason first.'")


class ToneView(Out):
    """The tone presets (PLAN-V15 T3-5): mine, the team's default, and the four to pick from."""

    mine: ToneKey | None = Field(description="My own tone, or None to follow the team")
    team: ToneKey = Field(description="The team's default: Friendly until an Admin picks another")
    choices: list[ToneChoice]


class ToneIn(BaseModel):
    tone: ToneKey | None = Field(description="My tone, or None to follow the team's default")


class TeamToneIn(BaseModel):
    tone: ToneKey


class ScriptStyleOut(Out):
    """My style and the team's: what the next script is written with."""

    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("tone"),
    )

    mine: str = Field(description="Your style, or an empty string")
    mine_updated_at: datetime | None
    team: list[StyleNoteOut] = Field(description="The active team notes, oldest first")
    suggestions: list[StyleNoteOut] = Field(
        description=(
            "Notes not active: an Admin gets every waiting one; anyone else gets their own, "
            "waiting or rejected. Newest first"
        )
    )
    can_decide: bool = Field(description="True for an Admin: may approve, reject and retire")
    mine_max_chars: int = MINE_MAX_CHARS
    team_max_chars: int = TEAM_MAX_CHARS
    team_max_notes: int = TEAM_MAX_NOTES
    tone: ToneView = Field(description="The tone presets (PLAN-V15). The API always sends it")


class StyleMineIn(BaseModel):
    text: str = Field(max_length=MINE_MAX_CHARS, description="An empty text clears it")


class StyleNoteIn(BaseModel):
    text: str = Field(min_length=1, max_length=TEAM_MAX_CHARS)


# --- Call notes (PLAN-V17 T2-5) -------------------------------------------------------------------

NoteSource = Literal["mic", "typed", "transcript"]
# needs_company (PLAN-V24 T3-1): saved before its company was found. It is never sorted or sent
# until the rep picks the company.
NoteStatus = Literal[
    "needs_company", "sorting", "to_confirm", "sending", "logged", "partial", "failed", "uncertain"
]
NoteSortedBy = Literal["ai", "person"]
# history (PLAN-V18 T1-7): every one of my notes, in any status. needs_company (PLAN-V24): my calls
# waiting for me to pick their company.
NoteState = Literal["to_confirm", "logged", "needs_look", "history", "needs_company"]
# HubSpot's six standard call outcomes (core.hubspot.activities.OUTCOME_NAMES; a test checks).
OutcomeName = Literal[
    "Connected", "No answer", "Left voicemail", "Left live message", "Busy", "Wrong number"
]
# A list's outcome filter (PLAN-V18 T1-7): one of the six, or none (no outcome picked).
OutcomeFilter = Literal[
    "Connected", "No answer", "Left voicemail", "Left live message", "Busy", "Wrong number", "none"
]
NoteTaskKind = Literal["call", "email", "todo"]
# HubSpot's call types (core.hubspot.activities.CALL_TYPES; a test checks), PLAN-V25 T3-1.
CallType = Literal["Prospecting Call", "Follow Up Call", "Agent/Networking Phone Call"]
NoteFieldKind = Literal["date", "number"]
StepStatus = Literal["pending", "done", "failed", "uncertain", "skipped"]
NOTE_MAX_CHARS = 60_000  # the most a note can ever hold; the setting notes_max_chars is less
NOTE_SUMMARY_MAX_CHARS = 600
NOTE_SUBJECT_MAX_CHARS = 200
NOTE_VALUE_MAX_CHARS = 120
NOTE_HEARD_MAX_CHARS = 120  # a company's name as heard (PLAN-V24), as the table keeps it
NOTE_BATCH_MAX = 50
CARD_ID_PATTERN = r"^[ct][0-9]{1,3}$"  # c1 for a change, t2 for a task
STEP_PATTERN = r"^(?:call|fields|note|task:[0-9]{1,2})$"


class NoteFieldOption(Out):
    id: str = Field(description="Like lease_end")
    label: str = Field(description="Like Lease end")
    kind: NoteFieldKind


SENDING_READY = "True when confirmed notes can be sent to HubSpot now"
WAITING_FOR = (
    "What sending waits for, in plain words, like 'Waiting for HubSpot write access.' None when "
    "ready"
)


class CallNoteOptions(Out):
    model_config = ConfigDict(
        json_schema_extra=optional_in_types("transcript_max_chars", "voice_tool", "call_types")
    )

    enabled: bool = Field(description="True when Log call and Call logs show")
    ai_enabled: bool = Field(
        description="True when Claude sorts a note: its switch is on and Claude is set up. "
        "False: the rep picks the outcome and adds follow-ups by hand"
    )
    sending_ready: bool = Field(description=SENDING_READY)
    waiting_for: str | None = Field(description=WAITING_FOR)
    outcomes: list[OutcomeName] = Field(description="HubSpot's call outcomes, for the chips")
    call_types: list[CallType] = Field(
        description="HubSpot's call types, the default (Prospecting Call) first (PLAN-V25)"
    )
    fields: list[NoteFieldOption] = Field(description="The fields a call may change")
    soft_seconds: int = Field(description="When the timer turns Ochre (it never cuts the rep off)")
    max_chars: int = Field(description="The longest note, in characters")
    transcript_max_chars: int = Field(
        description="The longest meeting transcript, in characters, once a .vtt file's times are "
        "taken out. A longer one answers 422 `transcript_too_long`"
    )
    voice_tool: VoiceTool = Field(
        "browser_service",
        description="Which voice to text tool the mic uses: browser_service (the browser's own "
        "speech service, the default since PLAN-V22, which sends the voice to Google or "
        "Microsoft), browser_model (a free model on the device: the voice never leaves the "
        "device) or typing (no mic). browser_service comes only once the server allows it, "
        "after Levi's OK: until then a saved or server value of it comes as browser_model",
    )


class CallNoteIn(BaseModel):
    company_key: str | None = Field(
        None,
        min_length=1,
        max_length=64,
        description="A HubSpot company id, or lead:<id>. Left out when the company isn't found "
        "yet: then `company_heard` is needed, and the call is saved `needs_company`, unsorted, "
        "until the rep picks its company (PLAN-V24)",
    )
    company_heard: SafeText | None = Field(
        None,
        min_length=1,
        max_length=NOTE_HEARD_MAX_CHARS,
        description="The company's name as heard or typed, like North Wind: 1 to 120 characters. "
        "Needed when `company_key` is left out (422 `company_needed` otherwise). Kept with the "
        "call. An email address or a phone number in it is kept as [email left out] or [number "
        "left out]",
        examples=["North Wind"],
    )
    contact_id: SafeText | None = Field(
        None, max_length=32, description="HubSpot's contact id: who the call was with, if known"
    )
    prep_id: uuid.UUID | None = Field(None, description="The call prep it came from, if any")
    text: SafeText = Field(
        max_length=NOTE_MAX_CHARS,
        description="The note as typed or said. It may be empty when an outcome is picked (No "
        "answer needs no words). An email address or a phone number in it is saved as "
        "[email left out] or [number left out]",
    )
    source: NoteSource
    called_at: AwareDatetime = Field(description="When the call was, with its time zone")
    outcome: OutcomeName | None = Field(None, description="How the call went, if the rep picked it")
    call_type: CallType | None = Field(
        None,
        description="HubSpot's call type (PLAN-V25). Left out: Prospecting Call. Another value "
        "is refused (422)",
    )


class CallNoteCall(Out):
    model_config = ConfigDict(json_schema_extra=optional_in_types("in_hubspot", "call_type"))

    summary: str = Field(description="Two short lines, or empty until sorted or written")
    outcome: OutcomeName | None
    call_type: CallType = Field(
        "Prospecting Call",
        description="HubSpot's call type it goes with (PLAN-V25): Prospecting Call unless the rep "
        "picked another",
        json_schema_extra=no_default_in_types,
    )
    in_hubspot: bool = Field(
        False, description="True once it is in HubSpot: it can't change here any more"
    )


class CallNoteChange(Out):
    model_config = ConfigDict(json_schema_extra=optional_in_types("in_hubspot"))

    id: str = Field(description="Like c1")
    field: str = Field(description="Like lease_end")
    label: str = Field(description="Like Lease end")
    office: str = Field(description="Like Perth, or the city of a group like Other Office 2")
    current: str | None = Field(description="What HubSpot has now: a date, or the text")
    value: str = Field(description="The new value: a date as YYYY-MM-DD, or a whole number")
    current_changed: bool = Field(description="True when HubSpot's value changed since you saw it")
    in_hubspot: bool = Field(
        False, description="True once it is in HubSpot: it can't change here any more"
    )


class CallNoteTask(Out):
    # owner_id was added in PLAN-V23: the API always sends it, and the website's types leave it
    # optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("in_hubspot", "owner_id"))

    id: str = Field(description="Like t1")
    subject: str
    due: date
    due_words: str = Field(description="When, in the rep's own words. Empty when a date was typed")
    kind: NoteTaskKind
    owner: str | None = Field(description="Who it is for. None: the rep who logged the call")
    owner_id: str | None = Field(
        None,
        description="Their HubSpot owner id, so two people with one name stay apart. Send it "
        "back with the follow-up when the list changes: a follow-up sent without it goes to the "
        "rep. None: the rep who logged the call",
    )
    in_hubspot: bool = Field(
        False, description="True once it is in HubSpot: it can't change here any more"
    )


class CallNoteStep(Out):
    step: str = Field(
        description="call (note for a logged meeting's notes), fields or task:1 ..., as the "
        "newest send to HubSpot names it. The name to send back when saying whether HubSpot has "
        "an unsure step"
    )
    status: StepStatus = Field(
        description="pending (waiting to be sent), done, failed, uncertain (HubSpot didn't "
        "answer), or skipped (not written: a field HubSpot changed since you saw it is held)"
    )
    words: str = Field(description="What happened, in plain words, like 'Call logged.'")


class CallNoteMeeting(Out):
    """A meeting the client agreed to on the call (PLAN-V35 T6-6), for the meeting card beside
    the call. Nothing is booked from the note: the card opens Calendar's booking card
    (`POST /calendar/bookings/draft`), which checks the guest, the clash and the time again."""

    day: date | None = Field(
        description="The day it is on, read by code in my own time zone against the day of the "
        "call. None: no day was said, or code couldn't read it"
    )
    day_words: str = Field(description="The rep's own words for the day, like Tuesday")
    time: str | None = Field(
        description="The time of day as HH:MM on the 24-hour clock, in `time_zone`. None: no "
        "time was said. Code never picks one",
        examples=["10:00"],
    )
    time_words: str = Field(description="The rep's own words for the time, like at 10")
    starts_at: datetime | None = Field(
        description="The start in UTC, once both the day and the time are known"
    )
    time_zone: str = Field(
        description="The time zone the day and the time are in: the rep's own, from their "
        "Outlook calendar, else Melbourne's",
        examples=["Australia/Perth"],
    )
    minutes: int | None = Field(description="The length, when one was said")
    place_kind: Literal["their_office", "our_office", "online"] | None = Field(
        description="Where, when it was said"
    )
    why: str | None = Field(
        description="What still needs a pick before it can be booked, in plain words"
    )


class CallNoteOut(Out):
    # company_heard was added in PLAN-V24, stage and usual_seconds in PLAN-V31, and meeting in
    # PLAN-V35: the API always sends them, and the website's types leave them optional.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types("company_heard", "stage", "usual_seconds", "meeting")
    )

    id: uuid.UUID
    company_key: str | None = Field(
        description="A HubSpot company id, or lead:<id>. None while the call needs its company "
        "(`needs_company`)"
    )
    company_name: str | None = Field(
        description="The company's name. None while the call needs its company"
    )
    company_heard: str | None = Field(
        None,
        description="The company's name as heard or typed when the call was saved without its "
        "company, like North Wind. It stays once the company is picked. None when the company was "
        "known",
    )
    person: PrepPerson | None
    text: str
    source: NoteSource
    called_at: datetime
    status: NoteStatus
    sorted_by: NoteSortedBy
    unsure: str | None = Field(
        description="When something needs a look before sending, in plain words. These notes "
        "sort first"
    )
    call: CallNoteCall
    changes: list[CallNoteChange]
    tasks: list[CallNoteTask]
    meeting: CallNoteMeeting | None = Field(
        None,
        description="A meeting the client agreed to on the call (PLAN-V35 T6-6), for a meeting "
        "card next to the call. None: no meeting was agreed, or the AI didn't sort the note",
        json_schema_extra=no_default_in_types,
    )
    left_out: bool = Field(description="True when it is left out of the next send")
    steps: list[CallNoteStep] = Field(description="Each step of the send, empty until it is sent")
    hubspot_url: str | None = Field(description="The call in HubSpot, once it is logged")
    made_by: str | None = Field(description="Who logged it. None with sign-in off")
    created_at: datetime
    confirmed_at: datetime | None
    stage: int | None = Field(
        None,
        description="How many of Claude's 2 steps are done (PLAN-V31): reading the note, sorting "
        "it. The step after them is under way, while the status is `sorting`. A failed sort stops "
        "at the step it failed at, with why in `unsure`. None when Claude never sorted it: the AI "
        "was off, or the call has no company yet",
        json_schema_extra=no_default_in_types,
    )
    usual_seconds: int | None = Field(
        None,
        description="While it is sorted: how long a sort usually takes, in seconds (the median of "
        "the last 30 days). None with fewer than 5 timed sorts, and once it ends",
        json_schema_extra=no_default_in_types,
    )


class CallNotePage(Out):
    total: int
    items: list[CallNoteOut]


class CallNoteChangeIn(BaseModel):
    id: str | None = Field(
        None, pattern=CARD_ID_PATTERN, description="Its id on the card, or none for a new change"
    )
    field: str = Field(
        min_length=1, max_length=32, pattern=r"^[a-z][a-z0-9_]*$", description="Like lease_end"
    )
    office: SafeText | None = Field(
        max_length=64, description="One of the company's offices, as the card names it"
    )
    value: SafeText = Field(
        min_length=1,
        max_length=NOTE_VALUE_MAX_CHARS,
        description="A date as YYYY-MM-DD, or a whole number of staff",
    )


class CallNoteTaskIn(BaseModel):
    id: str | None = Field(
        None, pattern=CARD_ID_PATTERN, description="Its id on the card, or none for a new task"
    )
    subject: SafeText = Field(min_length=1, max_length=NOTE_SUBJECT_MAX_CHARS)
    due: date = Field(description="Not before today, Melbourne time")
    due_words: SafeText | None = Field(
        None,
        max_length=NOTE_VALUE_MAX_CHARS,
        description="The words the date came from, like 'next Tuesday'. Empty when a date was "
        "picked. Left out: kept as they were while the day is the same",
    )
    kind: NoteTaskKind = "todo"
    owner_id: SafeText | None = Field(
        None,
        max_length=32,
        description="The HubSpot owner it is for: the follow-up's `owner_id` as it came, or a "
        "teammate's from GET /companies/team. Left out or None: the rep",
    )


class CallNotePatch(BaseModel):
    """The rep's edits. Only the parts sent change: `outcome` or `contact_id` sent as null clears
    it, and `changes` or `tasks` replace the card's whole list. `company_key` picks the company of
    a call that needs one (PLAN-V24), and `teach` says whether that pick teaches the mic."""

    company_key: str | None = Field(
        None,
        min_length=1,
        max_length=64,
        description="The company, for a call saved before it was found (`needs_company`): a "
        "HubSpot company id, or lead:<id>. Taken only then: 409 `company_set` for a call that "
        "has its company. Only `contact_id`, `outcome`, `call_type` and `teach` may come with "
        "it. Once it is set, the call is sorted as a new call is, then waits in To confirm. Left "
        "out or None: the company stays as it is",
    )
    # The default isn't written in the contract, so the website's types leave `teach` optional
    # and every other edit can leave it out.
    teach: bool = Field(
        True,
        description="For a pick (`company_key`): whether the words heard teach the mic, as a "
        "learned name. True, or left out: they do, as before. Send false when the rep picked "
        "the company from the command's own choices ('Which Sample?'), which shouldn't teach "
        "(PLAN-V23). The call is sorted the same either way. Read only with `company_key`: on "
        "its own it changes nothing",
        json_schema_extra=no_default_in_types,
    )
    summary: SafeText | None = Field(None, max_length=NOTE_SUMMARY_MAX_CHARS)
    outcome: OutcomeName | None = None
    call_type: CallType | None = Field(
        None,
        description="HubSpot's call type (PLAN-V25). Sent as null: back to Prospecting Call. "
        "Another value is refused (422)",
    )
    contact_id: SafeText | None = Field(
        None, max_length=32, description="Who the call was with: one of the company's people"
    )
    changes: list[CallNoteChangeIn] | None = Field(None, max_length=10)
    tasks: list[CallNoteTaskIn] | None = Field(None, max_length=10)
    left_out: bool | None = Field(None, description="True leaves it out of the next send")


class CallNoteIds(BaseModel):
    ids: list[uuid.UUID] = Field(
        min_length=1, max_length=NOTE_BATCH_MAX, description="The notes, in the order to send them"
    )


class CallNoteSkipped(Out):
    id: uuid.UUID
    why: str = Field(description="Why it was left out, in plain words")


class CallNoteTotals(Out):
    model_config = ConfigDict(json_schema_extra=optional_in_types("meeting_notes"))

    calls: int = Field(description="The calls not yet in HubSpot")
    meeting_notes: int = Field(
        description="The logged meetings' notes not yet in HubSpot. Each goes as a note, not a call"
    )
    tasks: int = Field(description="The follow-ups not yet in HubSpot")
    changes: int = Field(description="The field changes not yet in HubSpot, and not held")


class CallNotePreview(Out):
    model_config = ConfigDict(json_schema_extra=optional_in_types("skipped"))

    items: list[CallNoteOut] = Field(description="Each note, with what HubSpot has now")
    sending_ready: bool = Field(description=SENDING_READY)
    waiting_for: str | None = Field(description=WAITING_FOR)
    totals: CallNoteTotals = Field(description="What sending these notes would add, in all")
    skipped: list[CallNoteSkipped] = Field(description="The notes that can't be sent, with why")


class CallNoteConfirm(Out):
    model_config = ConfigDict(json_schema_extra=optional_in_types("batch_id", "notes", "skipped"))

    sending: int = Field(description="How many notes started sending. 0 when one was already")
    already_sending: bool = Field(
        description="True when a batch was being sent already: nothing new started"
    )
    batch_id: uuid.UUID | None = Field(description="The batch being sent")
    notes: list[CallNoteOut] = Field(description="The notes that started sending, in order")
    skipped: list[CallNoteSkipped] = Field(description="The notes left out, with why")


class CallNoteResolve(BaseModel):
    step: str = Field(
        pattern=STEP_PATTERN, description="The step to settle: call, fields, task:1 ... or note"
    )
    landed: bool = Field(
        description="True: it is in HubSpot. False: it isn't, so sending again adds it"
    )


class CallNoteSummary(Out):
    # needs_company was added in PLAN-V24: the API always sends it, and the website's types leave
    # it optional. It has no default: the types would make a field with one required.
    model_config = ConfigDict(json_schema_extra=optional_in_types("needs_company"))

    to_confirm: int = Field(description="My notes waiting for me to confirm them")
    needs_look: int = Field(description="My notes that failed, were partly saved, or are unsure")
    logged_today: int = Field(description="My notes logged in HubSpot today, Melbourne time")
    needs_company: int = Field(
        description="My calls saved before their company was found, waiting for me to pick it"
    )


class MyLastNote(Out):
    """The asking person's newest note on a company that isn't in HubSpot yet (PLAN-V17 T2-7)."""

    model_config = ConfigDict(json_schema_extra=optional_in_types("status"))

    id: uuid.UUID
    summary: str = Field(description="The card's summary, or the note's first 200 characters")
    called_at: datetime
    outcome: OutcomeName | None
    status: NoteStatus = Field(description="Where it is: any status but logged")


PrepFacts.model_rebuild()  # it names MyLastNote, which comes after it


# --- Meetings and the pre-read (PLAN-V17 T2-11) --------------------------------------------------

MeetingWhen = Literal["upcoming", "past"]
# Whose meetings (PLAN-V18 T1-4): everyone's, mine, or my HubSpot team's.
MeetingWho = Literal["all", "mine", "team"]
# Whether "My team" can pick anything out (PLAN-V18 T1-4).
TeamState = Literal["ready", "not_linked", "no_team", "none_in_hubspot"]
# What Sync on Meetings did (PLAN-V18 T1-5).
MeetingsSyncState = Literal["started", "running", "fresh"]
# By the Melbourne date: today, tomorrow, the rest of this week (to Sunday), or later.
MeetingGroup = Literal["today", "tomorrow", "this_week", "later"]
FormStatus = Literal["drafting", "draft", "sent", "failed"]
SummaryBy = Literal["ai", "person"]
HubSpotCopyState = Literal["saved", "waiting", "off", "failed"]


class MeetingFormState(Out):
    """A meeting's pre-read, in short, for a list."""

    id: uuid.UUID
    status: FormStatus = Field(
        description="drafting (being written), draft (ready to check), sent, or failed"
    )
    sent_at: datetime | None = None
    sent_count: int = 0
    sent_names: list[str] = Field(default_factory=list)


class TeamMember(Out):
    """One active HubSpot owner: someone a pre-read can go to, or a call's follow-up can be for
    (never exposes emails)."""

    owner_id: str = Field(description="Active HubSpot owner id")
    name: str = Field(description="Display name from HubSpot, never an email")
    has_account: bool = Field(description="True when linked to an active Contour account")
    is_me: bool = Field(description="True when linked to the signed-in user")


# Where a meeting's notes wait while HubSpot has nothing of them (PLAN-V41 T3-9): a tab of my own
# Call logs, or a teammate's.
NotesTab = Literal["to_confirm", "needs_look"]
NotesWait = Literal["to_confirm", "needs_look", "teammate"]


class MeetingItem(Out):
    """One client meeting in a list: the meeting as HubSpot has it, and where its pre-read is."""

    model_config = ConfigDict(
        json_schema_extra=optional_in_types(
            "owner_name",
            "mine",
            "booked_here",
            "notes_wait",
            "answered",
            "in_meetings",
            "promises",
            "thank_you",
        )
    )

    meeting: Meeting
    company_name: str = Field(description="The company it is linked to, from our copy")
    owner_name: str | None = Field(
        None,
        description="Whose meeting it is: its owner in HubSpot, from our copy of owners. None for "
        "a typed one (always mine) or an owner we don't know",
    )
    group: MeetingGroup | None = Field(
        description="An upcoming meeting's day, by the Melbourne date: today, tomorrow, "
        "this_week (to Sunday) or later. None for a past one"
    )
    form: MeetingFormState | None = Field(description="Its pre-read, or none yet")
    notes_logged: bool = Field(description="A call note is linked to it (Log meeting)")
    typed: bool = Field(
        False,
        description="True for a meeting typed in for New pre-read: it isn't in HubSpot, its "
        "`meeting.id` is empty, and `form` is its pre-read",
    )
    mine: bool = Field(
        False,
        description="True when I own the meeting or am on it as a Contour person in HubSpot. A "
        "typed one is always mine. False for everyone with sign-in off",
    )
    booked_here: bool = Field(
        False,
        description="True when the meeting was booked in Contour HQ's Calendar (PLAN-V35 T6-7): "
        'the list shows a "Booked here" mark. False for a typed one, and in the Assistant\'s '
        "lists",
        json_schema_extra=no_default_in_types,
    )
    notes_wait: NotesWait | None = Field(
        None,
        description="Notes are linked to it (`notes_logged`), and HubSpot has nothing of them yet "
        "(PLAN-V41 T3-9): where they wait. `to_confirm` or `needs_look`: mine, in that tab of Call "
        'logs. `teammate`: theirs. The row then says "Notes not sent yet" in place of "Notes '
        'logged". None: nothing of them waits',
        json_schema_extra=no_default_in_types,
    )
    answered: bool = Field(
        False,
        description='True when "How did it go?" was answered for it in Calendar (PLAN-V41 T3-9), '
        'so HubSpot has how it went: the row says "Answered" in place of "No notes yet". Only for '
        "one that is `booked_here`",
        json_schema_extra=no_default_in_types,
    )
    in_meetings: bool = Field(
        True,
        description="True when the Meetings page lists it: it starts in the next 7 days or the "
        "last 30 (PLAN-V40 T4-5). True by default, and always in Meetings' own lists. A "
        "company's record can carry one from outside those days: then its row has no link to "
        "Meetings",
        json_schema_extra=no_default_in_types,
    )
    promises: int = Field(
        0,
        description="What we promised this meeting's company and nobody ticked off yet "
        '(PLAN-V41 T3-3): the row says "2 promises" when it is more than 0, and opening it '
        "lists them (GET /companies/promises). 0 while the helper is off, and outside Meetings' "
        "own lists",
        json_schema_extra=no_default_in_types,
    )
    thank_you: bool = Field(
        False,
        description="True when this meeting has a thank-you email of mine (PLAN-V41 T3-4): the row "
        'says "Thank-you email", and opening it asks for it (GET /companies/meetings/thank-you), '
        "which says whether it is ready, still being written, or couldn't be written. False for "
        "anyone else's, while the helper is off, and outside Meetings' own lists",
        json_schema_extra=no_default_in_types,
    )


class MeetingOwner(Out):
    """A person who owns at least one meeting in the list's window (Improvements 1, #5)."""

    id: str = Field(description="Their HubSpot owner id, to send back as `owner`")
    name: str = Field(description="Their name, from our copy of HubSpot's owners")


class MeetingPage(Out):
    # Added in PLAN-V18 and Improvements 1: the API always sends them, and the website's types
    # leave them optional.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types(
            "who",
            "linked",
            "team_state",
            "team_names",
            "checked_at",
            "syncing",
            "sync_problem",
            "owners",
        )
    )

    items: list[MeetingItem]
    total: int = Field(description="How many match, on every page")
    meetings_state: MeetingsState = Field(
        description="ready, waiting (HubSpot's meetings aren't read yet) or off"
    )
    sentence: str | None = Field(
        description="One plain sentence when the list can't show what was asked: meetings "
        "aren't ready, or My meetings or My team can't pick anything out (not linked to a "
        "HubSpot owner, in no HubSpot team, or nobody signed in). Never for All once meetings "
        "are ready"
    )
    who: MeetingWho = Field("all", description="The filter used: all, mine or team")
    linked: bool = Field(
        False,
        description="True when my account is linked to a HubSpot owner. False with sign-in off",
    )
    team_state: TeamState = Field(
        "none_in_hubspot",
        description="ready (I'm in a HubSpot team), not_linked (my account has no HubSpot owner, "
        "or nobody is signed in), no_team (I'm in none) or none_in_hubspot (HubSpot has no "
        "teams: the website hides My team)",
    )
    team_names: list[str] = Field(
        default_factory=list, description="My HubSpot teams' names, by name, or an empty list"
    )
    owners: list[MeetingOwner] = Field(
        default_factory=list,
        description="The people who own a meeting in this window (upcoming or past), by name, "
        "for the website's Owner filter. Only owners our copy of HubSpot has a name for. It "
        "follows `who`, but never `owner` or `q`, so the filter keeps its choices",
    )
    checked_at: datetime | None = Field(
        None, description="When the last good read of HubSpot's meetings finished, or none"
    )
    syncing: bool = Field(
        False,
        description="True while a read of HubSpot's meetings is running (a Sync, the daily one, "
        "or a refresh). The website asks again until it is false",
    )
    sync_problem: str | None = Field(
        None,
        description="One plain sentence when the newest read of HubSpot's meetings failed or is "
        "waiting for a permission, or none. The list stays as the last good read left it",
    )


class MeetingsSyncOut(Out):
    """What Sync on Meetings did (PLAN-V18 T1-5)."""

    state: MeetingsSyncState = Field(
        description="started (a read of HubSpot's meetings began now, in the background), "
        "running (one was going already: nothing new started) or fresh (a good read finished "
        "under a minute ago, so HubSpot isn't asked again)"
    )
    checked_at: datetime | None = Field(
        description="When the last good read of HubSpot's meetings finished, or none"
    )


class MeetingSummary(Out):
    need_pre_read: int = Field(
        description="My upcoming meetings (the next 7 days) with no pre-read, or one that failed"
    )
    draft_ready: int = Field(description="My upcoming meetings whose pre-read waits for me")


# --- Client meetings for any days (PLAN-V41 T2-1) ------------------------------------------------

# A client meeting's one step (choice 14). `meeting_step.py` has the rules, and nothing else does.
MeetingStep = Literal["to_prepare", "ready", "needs_follow_up", "done", "no_notes", "cancelled"]
MeetingFollowUp = Literal[
    "not_yet",
    "waiting",
    "not_sent",
    "notes",
    "answered",
    "held",
    "no_show",
    "skipped",
    "missed",
    "none",
]
MeetingButton = Literal["draft_it", "open_pre_read", "how_did_it_go", "log_meeting", "send_notes"]
MeetingPlatform = Literal["teams", "zoom", "meet"]


class MeetingPreRead(Out):
    """A meeting's pre-read, in short. Who got it is left out."""

    id: uuid.UUID = Field(description="Opens it: GET /companies/meetings/forms/{form_id}")
    status: FormStatus = Field(
        description="drafting (being written now), draft (ready to check), sent, or failed"
    )
    sent_at: datetime | None = Field(description="When it was last sent, or none")


class MeetingRangeItem(Out):
    """One client meeting, once, wherever it comes from: our copy of HubSpot, a booking made in
    Contour HQ, or a pre-read typed by hand. No email address and no phone number is ever in it."""

    model_config = ConfigDict(json_schema_extra=optional_in_types("notes_wait"))

    key: str = Field(
        description="Names the meeting on the page: one key, one meeting. A booking keeps its key "
        "when it moves, is cancelled or gets its HubSpot copy. Not for showing"
    )
    meeting_id: str | None = Field(
        description="HubSpot's id for it, to start its pre-read or log it. None: it isn't in "
        "HubSpot, isn't there yet, or has no client company there"
    )
    booking_id: uuid.UUID | None = Field(
        description="My own booking of it: the same id as `booking_id` in GET /calendar/week, and "
        "the one a brief, a move, a cancel and 'How did it go?' take. None when someone else "
        "booked it, or when it wasn't booked in Contour HQ"
    )
    title: str
    starts_at: datetime
    ends_at: datetime | None = Field(
        description="None: no end time was given. Its step counts it as one hour long"
    )
    company_key: str | None = Field(
        description="The company's HubSpot id, or lead:<id> for a typed pre-read on a lead. None: "
        "my own booking with no company"
    )
    company_name: str | None = Field(description="The company's name. None with no company")
    where: MeetingWhere = Field(
        description="online (a video call), in_person (an office or another address), or unknown"
    )
    platform: MeetingPlatform | None = Field(
        description="For an online one: teams, zoom or meet. None for any other, and for an online "
        "booking that doesn't say which: show 'Online'"
    )
    place: str | None = Field(
        description="Where, in words: the address, or what was typed. Never a link. None for an "
        "online one (`platform` says it), and when nobody said"
    )
    people: list[str] = Field(
        description="The client's people on it, by name: 3 at most, in HubSpot's order"
    )
    more_people: int = Field(
        description="How many more of the client's people are on it, for '+2 more'. It also counts "
        "those whose name we don't have"
    )
    pre_read: MeetingPreRead | None = Field(description="Its pre-read, or none yet")
    follow_up: MeetingFollowUp = Field(
        description="What was written about it. not_yet: it hasn't ended. waiting: it ended in the "
        "last 7 days, and nothing is written. not_sent: notes are written, and HubSpot has nothing "
        "of them yet (`notes_wait`). notes: notes are in HubSpot. answered: 'How "
        "did it go?' was answered. held or no_show: HubSpot says so. skipped: 'How did it go?' was "
        "skipped. "
        "missed: it ended more than 7 days ago, and nothing was written. none: there is nothing "
        "to follow up (cancelled, typed by hand, or a booking with no company)"
    )
    step: MeetingStep = Field(
        description="Its one step, decided here only. to_prepare: still to come or under way, and "
        "its pre-read isn't ready. ready: still to come or under way, with a pre-read that is "
        "ready or sent. needs_follow_up: it ended in the last 7 days, and HubSpot has nothing "
        "about how it went; or longer ago, with notes that wait to be sent. "
        "done: it ended, and it is written up. no_notes: it ended more than 7 days ago, with "
        "nothing written. cancelled: in Contour HQ or in HubSpot. It can change as time passes, "
        "so ask again"
    )
    button: MeetingButton | None = Field(
        description="The one button, for a person who may make changes. draft_it: POST "
        "/companies/meetings/forms with `meeting_id`, or when that is none with `company_key`, "
        "`title`, `starts_at`, `ends_at` and `where` from here. open_pre_read: its page. "
        "how_did_it_go: with `booking_id`. log_meeting: 'Log meeting', with `meeting_id`. "
        "send_notes: my notes of it aren't in HubSpot yet: open Call logs on `notes_wait`. None: "
        "there is nothing to do, or only a teammate can (they know how it went)"
    )
    owner_name: str | None = Field(
        description="Whose it is: its owner in HubSpot, or who booked it. None when we don't know"
    )
    mine: bool = Field(
        description="I own it or am on it in HubSpot, I booked it, or I typed its pre-read"
    )
    booked_here: bool = Field(description="It was booked in Contour HQ, by me or by a teammate")
    typed: bool = Field(
        description="A pre-read typed by hand, with no meeting in HubSpot and no booking. Only my "
        "own are here"
    )
    join_url: str | None = Field(
        description="The link that joins it, https only. Only on my own online booking that isn't "
        "cancelled, and only when it has a link"
    )
    notes_wait: NotesWait | None = Field(
        None,
        description="Where its notes wait while HubSpot has nothing of them (`follow_up` is "
        "`not_sent`, T3-9): `to_confirm` or `needs_look`, a tab of my own Call logs, or a "
        "`teammate`'s. None: nothing of them waits",
        json_schema_extra=no_default_in_types,
    )


class MeetingTopLine(Out):
    """The line at the top of Calendar (choice 17): always about me and about now, whatever days
    or people were asked for. Each number is the one Board and Table show for this week and My
    meetings."""

    # Added in PLAN-V41 T2-10: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("deals_no_meeting"))

    week_start: date = Field(description="This week's Monday, in my time zone")
    next: MeetingRangeItem | None = Field(
        description="My next meeting that hasn't started and isn't cancelled, or none"
    )
    this_week: int = Field(description="My client meetings this week, without the cancelled ones")
    pre_reads_missing: int = Field(description="My meetings this week whose step is to_prepare")
    follow_ups_waiting: int = Field(
        description="My meetings of the last 7 days whose step is needs_follow_up"
    )
    deals_no_meeting: int | None = Field(
        None,
        description="The fifth fact: how many of my open deals have no next meeting, the `total` "
        "of GET /companies/deals/no-next-meeting. null: leave the fact out (I have no Deals tick, "
        "no deals can be mine, or HubSpot's meetings aren't read yet)",
        json_schema_extra=no_default_in_types,
    )


class MeetingRange(Out):
    """Client meetings for any days, with each one's step, and the line at the top."""

    start: date = Field(description="The first day")
    days: int = Field(description="How many days, from 1 to 42")
    time_zone: str = Field(description="The time zone the days are in: mine, like Australia/Perth")
    starts_at: datetime = Field(description="When the first day begins")
    ends_at: datetime = Field(description="When the last day ends")
    who: MeetingWho = Field(description="Whose meetings: mine, team or all")
    items: list[MeetingRangeItem] = Field(
        description="The client meetings that start in these days, the soonest first, the "
        "cancelled ones too"
    )
    follow_ups: list[MeetingRangeItem] = Field(
        description="Every meeting that needs a follow-up, for the same `who`: the last 7 days, "
        "whatever days were asked for. The soonest first. Board's third list"
    )
    done_this_week: int = Field(
        description="How many of this week's meetings are done, for the same `who`, whatever days "
        "were asked for. Under Board's third list: '3 done this week.'"
    )
    top: MeetingTopLine
    held_from: date = Field(
        description="The first day our copy of HubSpot holds: 90 days back. Before it, only "
        "bookings and typed pre-reads can show"
    )
    held_to: date = Field(
        description="The last day our copy of HubSpot holds: 60 days ahead. After it, only "
        "bookings and typed pre-reads can show"
    )
    meetings_state: MeetingsState = Field(
        description="ready, waiting (HubSpot's meetings aren't read yet) or off. The ones booked "
        "or typed in Contour HQ show in any state"
    )
    sentence: str | None = Field(
        description="One plain sentence when this can't show everything asked for: HubSpot's "
        "meetings aren't ready, or My meetings or My team can't pick them out (my account isn't "
        "linked to a HubSpot owner, I'm in no HubSpot team, or nobody is signed in)"
    )
    linked: bool = Field(
        description="My account is linked to a HubSpot owner. False with sign-in off"
    )
    team_state: TeamState = Field(
        description="ready (I'm in a HubSpot team), not_linked (my account has no HubSpot owner, "
        "or nobody is signed in), no_team (I'm in none) or none_in_hubspot (HubSpot has no "
        "teams: hide My team)"
    )
    team_names: list[str] = Field(description="My HubSpot teams' names, by name, or an empty list")
    checked_at: datetime | None = Field(
        description="When the last good read of HubSpot's meetings finished, or none"
    )
    syncing: bool = Field(
        description="A read of HubSpot's meetings is running: ask again until it is false"
    )
    sync_problem: str | None = Field(
        description="One plain sentence when the newest read of HubSpot's meetings failed or is "
        "waiting for a permission, or none"
    )


class FormMeeting(Out):
    """The meeting a pre-read is for, as it was when the form was made: from HubSpot, or typed
    in for "New pre-read"."""

    meeting_id: str | None = Field(description="HubSpot's meeting, or none for a typed one")
    company_key: str
    company_name: str
    title: str
    starts_at: datetime
    ends_at: datetime | None
    where: MeetingWhere = Field(description="online (Teams), in_person, or unknown")


class FormFact(Out):
    """A fact on the pre-read, with no AI."""

    label: str = Field(description="Like When, Where, Who we meet, Staff, Lease end")
    value: str
    source: str = Field(description="Where it comes from, like HubSpot meeting")


class FormSummary(Out):
    text: str = Field(description="Empty until it is written")
    by: SummaryBy = Field(description="ai: written by AI. person: the rep wrote or changed it")
    sources: list[PrepSource] = Field(description="The facts it rests on")


class FormSummaries(Out):
    what_they_do: FormSummary
    what_we_know: FormSummary = Field(description="What we know about the project")
    talks_so_far: FormSummary


TaskSendState = Literal["none", "sent", "waiting", "failed"]


class FormRecipient(Out):
    owner_id: str | None = Field(None, description="The HubSpot owner id, if linked to an owner")
    name: str | None = Field(None, description="Their name, when known")
    address: str | None = Field(None, description="A Contour email address, if emailed")
    at: datetime | None = Field(None, description="When this person got it")
    task: TaskSendState = Field(
        "none", description="HubSpot task outcome: none, sent, waiting, or failed"
    )
    email: bool = Field(False, description="True when an email was sent to them")

    @model_validator(mode="before")
    @classmethod
    def _legacy_email_row(cls, data: Any) -> Any:
        if isinstance(data, dict) and isinstance(data.get("email"), str):
            row = dict(data)
            addr = row.pop("email")
            row.setdefault("address", addr)
            row["email"] = True
            row.setdefault("task", "none")
            return row
        return data


class SentRecipient(FormRecipient):
    """One person in a pre-read's `sent_to`, as the row keeps them (PLAN-V33): as the answer shows
    them, and who sent it to them. An answer never shows `by`: it reads `FormRecipient`."""

    by: uuid.UUID | None = Field(
        None,
        description=(
            "Who first sent it to this person, on this version: their Contour account. null on "
            "an older row: the pre-read's `sent_by`"
        ),
    )


def recipient_display_name(recipient: FormRecipient) -> str:
    """Short name shown in UI chips/rows, falling back cleanly if name is absent."""
    if recipient.name:
        return recipient.name
    if recipient.address:
        return recipient.address
    if recipient.owner_id:
        return f"HubSpot owner {recipient.owner_id}"
    return "Someone"


class HubSpotCopy(Out):
    """The pre-read's copy in HubSpot, once it is sent: a note on the company (choice 9)."""

    state: HubSpotCopyState = Field(
        description="saved; waiting (writing to HubSpot isn't ready); off; or failed"
    )
    sentence: str | None = Field(description="One plain sentence, unless it is saved")


class MeetingFormOut(Out):
    """A pre-read: the meeting, the facts, the three summaries, the rep's two blanks, and who it
    went to."""

    # PLAN-V31 T2-2's two are left out of `required` in the website's types, so its pre-read data
    # written before them still type-checks. The API always sends them.
    model_config = ConfigDict(json_schema_extra=optional_in_types("stage", "usual_seconds"))

    id: uuid.UUID
    meeting: FormMeeting
    status: FormStatus
    facts: list[FormFact]
    summaries: FormSummaries
    next_step: str | None = Field(description="The ideal next step: the rep's, never the AI's")
    going: str | None = Field(description="Who is going: the rep's, never the AI's")
    sent_to: list[FormRecipient]
    sent_at: datetime | None
    sent_by: str | None = Field(description="Who sent it")
    hubspot_copy: HubSpotCopy | None = Field(description="None until it is sent")
    cost_usd: Decimal
    error: str | None = Field(description="Why the draft failed, in plain words")
    stage: int = Field(
        0,
        description="How many of its 3 steps are done (PLAN-V31): reading HubSpot, writing the "
        "summaries, ready for you to check. 0 while drafting with no facts yet, 1 once the facts "
        "are in, 3 for a draft or a sent one. A failed draft stops at the step it reached",
        json_schema_extra=no_default_in_types,
    )
    usual_seconds: int | None = Field(
        None,
        description="While it drafts: how long a draft usually takes, in seconds (the median of "
        "the last 30 days). None with fewer than 5 timed drafts, and once it ends",
        json_schema_extra=no_default_in_types,
    )


FORM_SUMMARY_MAX_CHARS = 2_000
FORM_BLANK_MAX_CHARS = 1_000


class MeetingFormStart(BaseModel):
    """Starts a pre-read: for a HubSpot meeting (`meeting_id`), or for one typed in
    (`company_key`, `title`, `starts_at`, and `ends_at` and `where` when known)."""

    meeting_id: str | None = Field(
        None, max_length=32, pattern=r"^[0-9]+$", description="HubSpot's meeting"
    )
    company_key: SafeText | None = Field(
        None, max_length=64, description="A typed meeting's company: a HubSpot id, or lead:<id>"
    )
    title: SafeText | None = Field(None, max_length=300)
    starts_at: AwareDatetime | None = Field(None, description="With its time zone")
    ends_at: AwareDatetime | None = None
    where: MeetingWhere = "unknown"

    @model_validator(mode="after")
    def _one_kind(self) -> Self:
        typed = (self.company_key, self.title, self.starts_at, self.ends_at)
        if self.meeting_id is not None and any(part is not None for part in typed):
            raise ValueError("send a meeting_id, or a typed meeting, not both")
        if self.meeting_id is None and not (
            (self.company_key or "").strip() and (self.title or "").strip() and self.starts_at
        ):
            raise ValueError("a typed meeting needs a company_key, a title and starts_at")
        if self.starts_at and self.ends_at and self.ends_at < self.starts_at:
            raise ValueError("ends_at is before starts_at")
        return self


class FormSummariesPatch(BaseModel):
    """The new text of each summary the rep changed. Null or empty clears it."""

    what_they_do: SafeText | None = Field(None, max_length=FORM_SUMMARY_MAX_CHARS)
    what_we_know: SafeText | None = Field(None, max_length=FORM_SUMMARY_MAX_CHARS)
    talks_so_far: SafeText | None = Field(None, max_length=FORM_SUMMARY_MAX_CHARS)


class MeetingFormPatch(BaseModel):
    """The rep's edits. Only the parts sent change. A summary sent here is the rep's own from
    then on (`by: person`): a redraft leaves it alone, and it keeps its sources."""

    summaries: FormSummariesPatch | None = None
    next_step: SafeText | None = Field(None, max_length=FORM_BLANK_MAX_CHARS)
    going: SafeText | None = Field(None, max_length=FORM_BLANK_MAX_CHARS)


ADDRESS_MAX_CHARS = 254
MAX_RECIPIENTS = 20  # the email service's limit for one email
# One address, at most 254 characters (an email address's limit), so a long one is refused
# before any check reads it.
Address = Annotated[SafeText, Field(max_length=ADDRESS_MAX_CHARS)]


OwnerId = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=32, pattern=r"^[A-Za-z0-9_-]+$"
    ),
]


class FormPreviewIn(BaseModel):
    """Who the rep picked (or null on first open to start from the people on the meeting)."""

    model_config = ConfigDict(extra="forbid")

    owner_ids: list[OwnerId] | None = Field(
        None,
        max_length=MAX_RECIPIENTS,
        description="Selected HubSpot owner ids, or null to start from the meeting attendees",
    )
    emails: list[Address] = Field(
        default_factory=list,
        max_length=MAX_RECIPIENTS,
        description="Extra email addresses added by hand, checked against Contour's own domains",
    )
    email_them: bool = Field(
        False, description="True to also email selected HubSpot owners who have a Contour account"
    )


class FormSendIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    owner_ids: list[OwnerId] = Field(
        default_factory=list,
        max_length=MAX_RECIPIENTS,
        description="Selected HubSpot owner ids for HubSpot tasks (and email when email_them)",
    )
    emails: list[Address] = Field(
        default_factory=list,
        max_length=MAX_RECIPIENTS,
        description="Extra Contour email addresses added by hand (always emailed)",
    )
    email_them: bool = Field(
        False, description="True to also email selected HubSpot owners who have a Contour account"
    )


class FormPerson(Out):
    """Someone the pre-read would go to."""

    owner_id: str | None = None
    name: str | None = Field(None, description="Their name, when known")
    address: str | None = Field(None, description="Their Contour email, if emailed or added")
    task: bool = Field(False, description="True if sending creates a HubSpot task for them")
    email: bool = Field(False, description="True if sending emails them")
    why: str = Field(description="Like 'on the meeting', 'picked by you', or 'added by you'")
    already: datetime | None = Field(None, description="When they already got this pre-read")
    ticked: bool = Field(
        description="Ticked to get it. Never ticked when disallowed or already sent"
    )
    allowed: bool = Field(description="False for an outside address that cannot receive it")


class FormEmailPreview(Out):
    """The email and HubSpot task as they would arrive, and who would get them."""

    # Added in PLAN-V23 T2-1: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("task_alert"))

    subject: str
    text: str = Field(description="The plain text version")
    html: str = Field(description="The HTML version, with every value escaped")
    task_subject: str = Field(description="Subject line of the HubSpot task created per owner")
    task_due: date = Field(description="Due date (Melbourne working day) for HubSpot tasks")
    people: list[FormPerson]
    meeting_note: str | None = Field(
        None,
        description=(
            "One sentence when Send also adds the copy to the HubSpot meeting's internal notes "
            "(a HubSpot meeting, and that switch on); none when Send won't touch the meeting"
        ),
    )
    task_alert: str | None = Field(
        None,
        description=(
            "PLAN-V23 choice 11: 'Each gets a HubSpot task and a HubSpot alert.' when Send gives "
            "anyone a HubSpot task (each task carries a reminder); none when nobody gets one"
        ),
        examples=["Each gets a HubSpot task and a HubSpot alert."],
    )


TRANSCRIPT_MAX_CHARS = 200_000  # the most a transcript can ever send; the setting is less


class MeetingTranscriptIn(BaseModel):
    """A past meeting's transcript: pasted, or the text of a .txt or .vtt file the website read."""

    text: SafeText = Field(
        max_length=TRANSCRIPT_MAX_CHARS,
        description="The transcript. A .vtt file's text is cleaned of its times here",
    )
    file_name: SafeText | None = Field(
        None, max_length=255, description="The file it came from, if any: a .txt or .vtt file"
    )


class MeetingDetail(Out):
    meeting: Meeting
    company_name: str = Field(description="The company it is linked to, from our copy")
    form: MeetingFormOut | None = Field(description="Its pre-read, or none yet")


CompanyDetail.model_rebuild()  # it names MeetingItem, which comes after it
