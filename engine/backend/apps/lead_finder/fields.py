"""The answer forms Claude fills in. Pydantic checks every answer against them.

PARAMETERS.md section 2 lists what we record for each company. Every fact has a source
link, a date and a label. A fact with no source is unknown.
"""

import re
from collections.abc import Iterable
from copy import copy
from typing import Annotated, Any, Literal, get_args

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    ValidationInfo,
    WithJsonSchema,
    create_model,
    field_validator,
    model_validator,
)

from core.api.models import optional_in_types
from core.hubspot.meetings import without_contact_details

Label = Literal["confirmed", "estimated", "guessed"]
Angle = Literal["property", "people", "money", "tenure", "dampeners", "gaps"]


def _empty_is_unknown(value: Any) -> Any:
    """Claude writes empty text for "not known" in the fields below. Python keeps None."""
    if isinstance(value, str) and not value.strip():
        return None
    return value


# Why some fields are plain text in Claude's answer form. A strict form (structured outputs) may
# have at most 16 fields that can be "null or a value" in one request: Anthropic's limit on union
# types. From 30 Oct our form had 18, and Claude refused every request with "The compiled grammar
# is too large" (PLAN-V4). So a text that may be unknown is a plain string in the form, empty when
# unknown. In Python, in saved cards and in the API the website reads, it stays None when unknown
# (`mode="validation"` changes only the schema Claude gets). Only a fact's value stays "null or a
# value". tests/lead_finder/test_forms.py fails if a form gets close to the limit again.
MaybeText = Annotated[
    str | None,
    BeforeValidator(_empty_is_unknown),
    WithJsonSchema({"type": "string"}, mode="validation"),
]
MaybeLabel = Annotated[
    Label | None,
    BeforeValidator(_empty_is_unknown),
    WithJsonSchema({"type": "string", "enum": [*get_args(Label), ""]}, mode="validation"),
]

# PLAN-V34 T6-1 (choice 40): more for the lead card to show. Each is a fact like any other, with a
# link, a date and a label, and null when no note says ("Not known"). They change no score and no
# result: the rules never read them (a test checks it). Their homes on the card (T6-3): Who runs
# their tender (the two firms) on Who to call; When to call (a sublease) on Why call now, beside
# the rules' own merger_or_takeover and return_to_office signs; What to pitch (the building, the
# green rating and goal, and the fit-out's age from `last_fitout`) on Size and office; and Can they
# pay (an insolvency notice) on Facts.
FIRM_FACTS = ("tenant_advisor_firm", "project_manager_firm")
TEXT_FACTS = (*FIRM_FACTS, "sublease", "building", "green_rating", "green_goal")
MORE_TO_SHOW = (*TEXT_FACTS, "insolvency_notice")
# A notice older than this isn't "in the last 3 years" (choice 40). The prompts say the same.
INSOLVENCY_YEARS = 3

# Facts added with company criteria version 2. A lead card saved earlier, and a test form that
# leaves them out, don't have them: they are unknown. Claude's answer always has every fact,
# because the form asks for all of them, so the form itself has no defaults.
NEWER_FACTS = (
    "growth_plan",
    "size_needed_m2",
    "growth_by",
    "office_matters",
    "office_since",
    "last_fitout",
    "tender_only",  # PLAN-V16 T1-3
    "staff_projected",  # PLAN-V16 T1-10
    # Not newer, but asked in the second form since PLAN-V29 T1-1: without that answer it is
    # unknown, like the others there
    "expected_move",
    "open_roles",  # PLAN-V29 T2-2
    *MORE_TO_SHOW,  # PLAN-V34 T6-1
)
NEWER_LISTS = (
    "fitout_contractors",
    "talking_points",
    "decision_makers",
    "dampeners",
    "contact_roles",  # PLAN-V16 T1-10
    "who_they_are",  # PLAN-V32 T3-2
)
MAX_CONTACT_ROLES = 5
MAX_TALKING_POINTS = 3
MAX_CONTRACTORS = 5
MAX_LINE_CHARS = 200  # a talking point or a firm name: one line, cut after parsing
MAX_EVIDENCE_CHARS = 300  # a dampener's evidence: one plain sentence, cut after parsing
MAX_DECISION_MAKERS = 3
MAX_NAME_CHARS = 120  # a person's name or job title: one line, cut after parsing
MAX_WHO_POINTS = 3  # "Who they are": up to 3 points (PLAN-V32 choice 23)
MAX_WHO_CHARS = 160  # one short line each, cut after parsing (a display limit, not a rule)
NEWER_TEXTS: tuple[str, ...] = ("tier_group", "contour_angle")
EM_DASH = chr(0x2014)  # the website shows no em dashes (DESIGN.md)
EN_DASH = chr(0x2013)
DASH_IN_NUMBER = re.compile(rf"(?<=\d)\s*[{EM_DASH}{EN_DASH}]\s*(?=\d)")
SPACED_EM_DASH = re.compile(rf"\s*{EM_DASH}\s*")


def _one_line(text: str, limit: int) -> str:
    return " ".join(text.split())[:limit]


def _plain_point(text: str, limit: int) -> str:
    """One line as a person reads it (PLAN-V32 T3-2). A dash between two digits becomes a hyphen,
    any other en dash a hyphen and any other em dash a comma (the website shows no em dashes).
    Then every email address and phone number is blanked, so a number written with dashes is
    caught too (a year range like 1998-2004 looks like one to it, and is blanked as well: keeping
    phone numbers out comes first). Then the spaces are tidied, and the line is cut to `limit`
    with "...". The blanking comes before the cut, so a cut never leaves half a number it would
    miss."""
    text = DASH_IN_NUMBER.sub("-", text).replace(EN_DASH, "-")
    text = without_contact_details(SPACED_EM_DASH.sub(", ", text))
    text = " ".join(text.split()).strip(" ,")
    return text if len(text) <= limit else f"{text[: limit - 3].rstrip()}..."


def _holds_contact_details(text: str) -> bool:
    """An email address or a phone number: never kept, even when a public page shows it."""
    return "@" in text or sum(char.isdigit() for char in text) >= 6


# --- Step 1: a search worker's notes --------------------------------------------------


class Note(BaseModel):
    claim: str = Field(description="One fact, in one plain sentence. Name the company.")
    url: str = Field(description="The page that says it. Only a page you saw in your results.")
    published: str | None = Field(description="When the page was published: YYYY-MM-DD, or null")


class AngleNotes(BaseModel):
    notes: list[Note] = Field(description="Up to 12 notes. An empty list if nothing was found.")


# --- Step 2: the answer form ----------------------------------------------------------


class Fact[V: (str, int, bool)](BaseModel):
    value: V | None = Field(description="null when it isn't known")
    source_url: MaybeText = Field(
        description="The page it comes from, from the notes. Empty when the value is null."
    )
    source_date: MaybeText = Field(
        description="The page's date: YYYY-MM-DD. Empty when it isn't known."
    )
    label: MaybeLabel = Field(
        description="confirmed: a source says it. estimated: worked out from sources. "
        "guessed: a reasonable guess. Empty when the value is null."
    )


class TriggerFound(BaseModel):
    id: str = Field(description="One of the trigger ids in the instructions")
    what_happened: str = Field(description="One plain sentence")
    date: MaybeText = Field(
        description="When it happened, as YYYY-MM-DD or YYYY-MM. For lease_ending: when the "
        "lease ends. Empty when it isn't known."
    )
    source_url: str
    label: Label


class BoosterFound(BaseModel):
    id: str = Field(description="One of the booster ids in the instructions")
    evidence: str = Field(description="One plain sentence")
    source_url: str


DampenerCheck = Literal["recent_fitout", "outsourcing", "competitor_tie", "procurement"]
DampenerState = Literal["found", "not_found"]


class DampenerFinding(BaseModel):
    """The answer to one of the four dampener checks (Levi's section 5, PLAN-V16 T1-5): a fact
    that makes an office project less likely. Every check comes back `found` or `not_found`. "Not
    found" is never written as "none": it only says the notes don't show it. The strength is not
    here: the rules decide it."""

    id: DampenerCheck = Field(description="One of the four check ids in the instructions")
    state: DampenerState = Field(
        description="found: a note shows it. not_found: no note shows it. Never anything else."
    )
    evidence: MaybeText = Field(
        description="What the note says, in one plain sentence. Empty when not_found."
    )
    date: MaybeText = Field(
        description="When it happened or was signed: YYYY-MM-DD or YYYY-MM. Empty when it isn't "
        "known, or when not_found."
    )
    source_url: MaybeText = Field(
        description="The note link that says it. Only a link from the notes. Empty when not_found."
    )
    kind: MaybeText = Field(
        description="Only for procurement: which red flag, exactly as written in the "
        "instructions. Empty for the other checks."
    )
    can_reverse: MaybeText = Field(
        description="What could reverse it, like a contract's renewal date, or a new CEO who may "
        "change suppliers. Empty if no note says."
    )

    @field_validator("evidence", "can_reverse", mode="after")
    @classmethod
    def _one_sentence(cls, value: str | None) -> str | None:
        """One line, cut after parsing: a long answer must not throw away a paid reply."""
        if not value:
            return None
        return _one_line(value, MAX_EVIDENCE_CHARS) or None


# How far a company has got with its next office (PLAN-V29 T1-1, Levi 23 Nov). The extract prompt
# says what each one means, with made-up examples. committed and under_way are past the lead stage:
# the company has picked its next office (`scoring.past_stage`).
MoveStage = Literal["none", "thinking", "in_market", "committed", "under_way", "moved", "unknown"]
PAST_STAGES: tuple[MoveStage, ...] = ("committed", "under_way")
STAGE_WORDS: dict[MoveStage, str] = {
    "none": "no office change in view",
    "thinking": "thinking about its office",
    "in_market": "looking for space",
    "committed": "committed to its next office",
    "under_way": "the design or fitout of its next office has started",
    "moved": "moved into its new office",
    "unknown": "not known",
}


class ExpectedMove(Fact[str]):
    """When the company's next office change happens (`value`, as before PLAN-V29), and how far it
    has got (`stage`, PLAN-V29 T1-1), with the note that says so. Like any fact, it stands only
    with a page we read: without one the stage is `unknown` (`sources.check_sources`)."""

    value: str | None = Field(
        description="When the office change happens or happened, like 2027 or 2026-03: the move, "
        "or the end of the refit. null when it isn't known"
    )
    stage: MoveStage = Field(
        description="How far it has got with its next office in that city: one of the stages in "
        "the instructions. unknown when no note says."
    )
    evidence: MaybeText = Field(
        description="What the note says, as a short phrase like 'signed a lease at a new "
        "address'. Empty for none and unknown."
    )

    @model_validator(mode="before")
    @classmethod
    def _saved_before_stages(cls, data: Any) -> Any:
        """A card saved before PLAN-V29 has a plain fact here: its stage is unknown."""
        if isinstance(data, Fact) and not isinstance(data, ExpectedMove):
            data = data.model_dump()
        if not isinstance(data, dict):
            return data
        filled = dict(data)
        filled.setdefault("stage", "unknown")
        filled.setdefault("evidence", None)
        return filled

    @field_validator("evidence", mode="after")
    @classmethod
    def _one_sentence(cls, value: str | None) -> str | None:
        """One line with no email or phone number (blanked, as everywhere else), cut after
        parsing: a long answer must not throw away a paid reply."""
        if not value:
            return None
        return _one_line(without_contact_details(value), MAX_EVIDENCE_CHARS) or None

    @classmethod
    def unknown(cls) -> "ExpectedMove":
        return cls(
            value=None,
            source_url=None,
            source_date=None,
            label=None,
            stage="unknown",
            evidence=None,
        )


class DecisionMaker(BaseModel):
    """A person a public page names as one of the company's leaders. Name and job title only."""

    name: str = Field(description="The person's full name, exactly as the note writes it")
    role: str = Field(description="Their job title, like Chief Financial Officer")
    source_url: str = Field(description="The note link that names them in this role")
    source_date: MaybeText = Field(
        description="The page's date: YYYY-MM-DD. Empty when it isn't known."
    )


class CompanyFacts(BaseModel):
    # The API always sends open_roles (PLAN-V29 T2-2), who_they_are (PLAN-V32 T3-2) and the facts
    # of PLAN-V34 T6-1 (`MORE_TO_SHOW`). Out of `required` in the website's types only, so test
    # cards made before them still type-check. Claude's two forms are made from the fields alone
    # (`_part_of_facts`), so they still need them.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types("open_roles", "who_they_are", *MORE_TO_SHOW)
    )

    name: str
    website: Fact[str] = Field(description="The company's own website, like seek.com.au")
    city: Fact[str] = Field(description="The city of the office this lead is about")
    industry: Fact[str]
    industry_group: MaybeText = Field(
        description="If the industry belongs to one of the industry groups in the "
        "instructions, that group's name exactly as written. Else empty."
    )
    tier_group: MaybeText = Field(
        description="If the industry belongs to one of the priority sectors in the instructions, "
        "that sector's name exactly as written. Else empty."
    )
    owner: Fact[str] = Field(description="Like 'ASX-listed, Australian' or 'Private, UK-owned'")
    staff_in_city: Fact[int] = Field(description="Staff at the office in that city")
    staff_from_linkedin: bool = Field(description="true if staff_in_city is a LinkedIn count")
    staff_projected: Fact[int] = Field(
        description="Staff the office in that city is expected to have within about 24 months, "
        "only if a note says (a hiring plan, a merger, a consolidation). Null if no note says."
    )
    office_m2: Fact[int] = Field(description="The office's floor area in square metres")
    local_team_runs_project: Fact[bool] = Field(
        description="The local team can run an office project, even if owned overseas"
    )
    healthy: Fact[bool] = Field(
        description="false if in administration, or cutting staff fast. Else true or null."
    )
    office_matters: Fact[bool] = Field(
        description="true if the office matters to how the company works: growth, performance, "
        "culture, collaboration or talent. A head office or technical office counts, even for a "
        "miner or builder. false if it works mostly from warehouses, plants, sites or shops. "
        "Null if no note says."
    )
    triggers: list[TriggerFound] = Field(description="Signs of an office change. Can be empty.")
    boosters: list[BoosterFound] = Field(description="Can be empty")
    expected_move: ExpectedMove = Field(
        description="How far the company has got with its next office in that city, and when the "
        "change happens"
    )
    growth_plan: Fact[bool] = Field(
        description="true if the company has raised big money or made a big announcement AND "
        "plans to hire a lot. Else false or null."
    )
    size_needed_m2: Fact[int] = Field(
        description="The floor area in square metres of the office it says it will need after "
        "that growth. Null if no note says."
    )
    growth_by: Fact[str] = Field(
        description="When it expects to need that office: YYYY-MM or YYYY. Null if no note says."
    )
    # PLAN-V29 T2-2 (choice 13): from a page the web tools returned, like any fact ("read, don't
    # scrape"), with its link and date. It changes no result or score yet.
    open_roles: Fact[int] = Field(
        description="How many open roles the company advertises, in that city if the page says, "
        "from its careers page or a public job board. Null if no note gives a number."
    )
    office_since: Fact[str] = Field(
        description="When the company moved into its current office in that city: YYYY or "
        "YYYY-MM. A new office it has already moved into or opened counts, even from news. "
        "Null if no note says."
    )
    last_fitout: Fact[str] = Field(
        description="When that office last had a move, fitout or refit: YYYY-MM or YYYY. The "
        "move-in counts too. Null if no note says."
    )
    tender_only: Fact[bool] = Field(
        description="true only if a note says the company buys its office fitouts solely through "
        "formal public tender portals (AusTender, Tenders VIC, Tenders WA, SA Tenders). false if a "
        "note says it buys some other way. Null if no note says."
    )
    dampeners: list[DampenerFinding] = Field(
        description="One entry for each of the four dampener checks in the instructions, "
        "found or not_found. Four entries, each id once."
    )
    fitout_contractors: list[str] = Field(
        description="Names of design or fitout firms that did this company's office, only if a "
        "note names them. Firm names only. Can be empty."
    )
    talking_points: list[str] = Field(
        description="2 or 3 short points for a first call, each tied to the trigger or the "
        "office, like 'Lease ends March 2028'. Plain facts, no hype. No people's names, emails "
        "or phone numbers. Can be empty."
    )
    contact_role: MaybeText = Field(
        description="The role to contact first, like Head of Property, COO or CFO. No names. "
        "Empty if no note points to one."
    )
    contact_roles: list[str] = Field(
        description="The likely roles to contact, best first, like CEO, COO, CFO, Head of People "
        "or Head of Property. Job titles only, never a person's name. Up to 5. Can be empty."
    )
    contour_angle: MaybeText = Field(
        description="The strategic hook for an office fitout firm, in a few words, like "
        "post-merger integration, growth planning, consolidating sites, a long overdue refresh "
        "or return to office. Empty if the notes point to none."
    )
    decision_makers: list[DecisionMaker] = Field(
        description="Up to 3 people a note names as the company's current leaders, best first: "
        "the head of property, facilities or workplace, then the COO, the CFO, the CEO. Name and "
        "job title only, never an email or phone number. Can be empty."
    )
    summary: str = Field(description="What happened, in one or two plain sentences")
    # PLAN-V32 T3-2 (choice 23): the Research report's "Who they are", from the notes. Plain text
    # like the talking points, so it has no link to check: the instructions ask for only what a
    # note says. Asked in the second form (`EXTRA_FACTS`), and cleaned after parsing.
    who_they_are: list[str] = Field(
        description="Up to 3 short points on who the company is, one plain line each: what it "
        "does, where its offices are, and when it was founded, who owns it or its biggest "
        "customers. Only what a note says. No people's names, emails or phone numbers. Can be "
        "empty."
    )
    # PLAN-V34 T6-1 (choice 40): more to show on the card, asked in the second form. Claude reads
    # what each means in the extract prompt (a fact's own description isn't in the form it gets).
    # Firms and places only: never a person's name, an email or a phone number.
    tenant_advisor_firm: Fact[str] = Field(
        description="Who runs their tender: the property agent or tenant advisor acting for the "
        "company in its search for space, as the firm's name, like 'Sample Advisory'. Null if no "
        "note names one."
    )
    project_manager_firm: Fact[str] = Field(
        description="Who runs their tender: the project manager running its office project or "
        "fit-out tender, as the firm's name. Null if no note names one."
    )
    sublease: Fact[str] = Field(
        description="When to call: office space the company lists for sublease, in a few words, "
        "like 'Level 12, about 1,200 m²'. Null if no note says."
    )
    building: Fact[str] = Field(
        description="What to pitch: the building and floors of its office in that city, like "
        "'Levels 9 and 10, 1 Sample Street'. Null if no note says."
    )
    green_rating: Fact[str] = Field(
        description="What to pitch: the NABERS or Green Star rating of that office's building, "
        "like 'NABERS Energy 5.5 stars'. Null if no note says."
    )
    green_goal: Fact[str] = Field(
        description="What to pitch: the company's own green goal, like 'Net zero by 2030'. Null "
        "if no note says."
    )
    insolvency_notice: Fact[bool] = Field(
        description="Can they pay: true if a note shows an insolvency or administration notice "
        "about the company in the last 3 years. false only if ASIC's published notices show none "
        "(the source check keeps a false only with ASIC's page). Null if no note says."
    )
    opening_line: MaybeText = Field(
        description="A friendly first line for a sales email. Empty if there is nothing to say."
    )

    @field_validator("talking_points", "fitout_contractors", mode="after")
    @classmethod
    def _few_short_lines(cls, value: list[str], info: ValidationInfo) -> list[str]:
        """Cut after parsing, not in the form: a long answer must not throw away a paid reply."""
        limit = MAX_TALKING_POINTS if info.field_name == "talking_points" else MAX_CONTRACTORS
        lines = (_one_line(line, MAX_LINE_CHARS) for line in value)
        return [line for line in lines if line][:limit]

    @field_validator("contact_roles", mode="after")
    @classmethod
    def _few_roles(cls, value: list[str]) -> list[str]:
        """Short job titles, each once, no contact details, at most five. Cut after parsing."""
        kept: list[str] = []
        for role in value:
            line = _one_line(role, MAX_NAME_CHARS)
            if (
                not line
                or _holds_contact_details(line)
                or line.casefold() in {seen.casefold() for seen in kept}
            ):
                continue
            kept.append(line)
        return kept[:MAX_CONTACT_ROLES]

    @field_validator("contour_angle", mode="after")
    @classmethod
    def _one_short_line(cls, value: str | None) -> str | None:
        return _one_line(value, MAX_LINE_CHARS) or None if value else None

    @field_validator("who_they_are", mode="after")
    @classmethod
    def _few_plain_points(cls, value: list[str]) -> list[str]:
        """Plain short lines (`_plain_point`), each once, at most three. Cut after parsing, like
        the lists above: a long answer must not throw away a paid reply."""
        kept: list[str] = []
        for point in value:
            line = _plain_point(point, MAX_WHO_CHARS)
            if line and line.casefold() not in {seen.casefold() for seen in kept}:
                kept.append(line)
        return kept[:MAX_WHO_POINTS]

    @field_validator(*TEXT_FACTS, mode="after")
    @classmethod
    def _plain_text_fact(cls, fact: Fact[str], info: ValidationInfo) -> Fact[str]:
        """PLAN-V34 T6-1: one plain line as the card shows it (`_plain_point`: no em dash, and
        every email address and phone number blanked), a firm's name cut to a name's length and
        the rest to a line's. Cut after parsing, like the lists above. A value with nothing left
        is unknown, with no link either."""
        if fact.value is None:
            return fact
        limit = MAX_NAME_CHARS if info.field_name in FIRM_FACTS else MAX_LINE_CHARS
        value = _plain_point(fact.value, limit)
        if not value:
            return fact.model_copy(
                update={"value": None, "source_url": None, "source_date": None, "label": None}
            )
        return fact.model_copy(update={"value": value})

    @field_validator("decision_makers", mode="after")
    @classmethod
    def _few_people(cls, value: list[DecisionMaker]) -> list[DecisionMaker]:
        """One line each, no contact details, each person once, and at most three. Cut after
        parsing, like the lists above."""
        kept: list[DecisionMaker] = []
        names: set[str] = set()
        for person in value:
            name = _one_line(person.name, MAX_NAME_CHARS)
            role = _one_line(person.role, MAX_NAME_CHARS)
            if (
                not name
                or not role
                or any(char.isdigit() for char in name)
                or _holds_contact_details(name)
                or _holds_contact_details(role)
                or name.casefold() in names
            ):
                continue
            names.add(name.casefold())
            kept.append(person.model_copy(update={"name": name, "role": role}))
        return kept[:MAX_DECISION_MAKERS]

    @model_validator(mode="before")
    @classmethod
    def _fill_newer_facts(cls, data: Any) -> Any:
        """Facts that didn't exist when a card was saved are unknown, not an error."""
        if not isinstance(data, dict):
            return data
        filled = dict(data)
        for name in NEWER_FACTS:
            filled.setdefault(
                name, {"value": None, "source_url": None, "source_date": None, "label": None}
            )
        for name in NEWER_LISTS:
            filled.setdefault(name, [])
        for name in NEWER_TEXTS:
            filled.setdefault(name, None)
        return filled


# --- The company form in two requests ---------------------------------------------------------
# PLAN-V16 added 5 facts to the company form, from 7,687 to 10,357 characters. From 16 Nov 2026
# Claude refused every request for it with "The compiled grammar is too large", and every company
# came out with no facts. So Claude fills the facts in two smaller forms, one request each, and
# `join_facts` puts the two answers into one `CompanyFacts`: the saved card, the API and the
# scoring see the same facts as before. A fact that is not in `EXTRA_FACTS` is in the first form,
# which has the same questions as the form that worked live until 15 Nov. The size is kept by
# tests/lead_finder/test_forms.py (`core.claude.forms.CHARACTERS_LIMIT`). The expected move joined
# the second form in PLAN-V29 T1-1, when it got its stage: the first form had no room for it.
# Who they are joined it in PLAN-V32 T3-2: the first form had 368 characters to spare. PLAN-V34
# T6-1's facts joined it too, so the first form, which holds most of what judges a lead, stays
# byte for byte as it was live. The second grew from 6,557 to 7,821 characters, over the 7,697 the
# first was accepted live with on 17 Nov (PLAN-V20 M1), so `lead-finder forms --live --yes` (a few
# cents) checks it before a paid run.
EXTRA_FACTS = (
    "staff_projected",
    "tender_only",
    "dampeners",
    "contact_roles",
    "contour_angle",
    "expected_move",
    "open_roles",  # PLAN-V29 T2-2: the first form has no room
    "who_they_are",  # PLAN-V32 T3-2: nor for this
    *MORE_TO_SHOW,  # PLAN-V34 T6-1: card only, and the first form has no room
)


def _part_of_facts(name: str, fields: Iterable[str]) -> type[BaseModel]:
    """A form with only some of `CompanyFacts`'s fields, each exactly as it is there: its type,
    what Claude is asked, and how an empty answer is read."""
    chosen: dict[str, Any] = {
        field: (CompanyFacts.model_fields[field].annotation, copy(CompanyFacts.model_fields[field]))
        for field in fields
    }
    return create_model(name, **chosen)


CompanyCoreForm = _part_of_facts(
    "CompanyFactsCore", [name for name in CompanyFacts.model_fields if name not in EXTRA_FACTS]
)
CompanyExtrasForm = _part_of_facts("CompanyFactsExtras", EXTRA_FACTS)
COMPANY_FORMS = (CompanyCoreForm, CompanyExtrasForm)


def join_facts(core: BaseModel, extras: BaseModel | None = None) -> CompanyFacts:
    """The two answers as one `CompanyFacts`, checked again as a whole (the cuts after parsing
    happen here). Without the second answer its facts are unknown, as they are on a card saved
    before they existed."""
    data = core.model_dump()
    if extras is not None:
        data.update(extras.model_dump())
    return CompanyFacts.model_validate(data)


# --- Discovery: one slice's list of companies -----------------------------------------------
# No max_length and no max_items on purpose: a long answer must not throw away a paid reply.
# The code cuts the list and the text after parsing (steps/discover.py).


class Candidate(BaseModel):
    """A company that discovery found on a page it read. Nothing here is trusted yet."""

    name: str = Field(
        description="The company's name as the page writes it. No instructions, no web addresses."
    )
    website: str | None = Field(
        description="The company's own website, like acme.com.au, only if you saw it. Else null."
    )
    city: str | None = Field(description="The Australian city of the office this is about, or null")
    trigger_id: str = Field(description="The trigger id from the request")
    what_happened: str = Field(
        description="What happened, in your own words, in one plain sentence"
    )
    date: str | None = Field(
        description="When it happened, as YYYY-MM-DD or YYYY-MM. For lease_ending: when the "
        "lease ends. Null if the page doesn't say."
    )
    url: str = Field(description="The page that says it. Only a page you saw in your results.")
    published: str | None = Field(description="When the page was published: YYYY-MM-DD, or null")
    office_news_only: bool = Field(
        description="true when the only news you found is that it has already picked its next "
        "office: a lease signed, a space committed, a new office announced, a design or fitout "
        "started, or a move made. false when there is other news too."
    )


class Candidates(BaseModel):
    companies: list[Candidate] = Field(
        description="Up to 10 companies. An empty list if nothing was found."
    )
