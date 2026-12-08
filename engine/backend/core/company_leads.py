"""What a project tells the Companies page about the companies it found (PLAN-V10 B2, B3).

The Companies page (`apps/companies`) lists the HubSpot copy for everyone with the Companies tick.
A project that finds companies of its own, like the Lead Finder, adds them through an `AppSpec`
hook, `company_leads`, so the Companies page never imports that project's code. The Companies page
asks for these only when the person also has that project's tick: the server leaves the rows and
fields out for anyone else.

A hook gives three things:

- `lead_only()`: a SELECT of the companies the project found that aren't in HubSpot yet, one row
  each, with exactly the columns in `LEAD_ONLY_COLUMNS`.
- `by_hubspot()`: a SELECT of the project's newest finding for each HubSpot company, with the
  columns in `BY_HUBSPOT_COLUMNS`. The Companies page joins it on `hubspot_id`.
- `detail(session, hubspot_id, lead_id)`: the project's section on one company's panel, or None.
  Since PLAN-V30 it also says when its newest card tried Core Signal's growth numbers and got
  none (`growth_problem`), so the company page's Growth part can say the read failed, and its
  state (`growth_state`): failed only for a read that failed, none for a HubSpot company that
  waits for Levi's OK.
- `research` (optional, PLAN-V27 Part 4): how the Assistant researches one company with this
  project. `recent(session, hubspot_id, name, lead_id, since)` gives its newest card of the company
  since a time (free), and `mode` and `params(name, city, from_hubspot=...)` say which run of one
  company to start through the run manager, so the run's caps, the run cap and the daily limit
  apply as to any run. `from_hubspot` (PLAN-V29 T3-5): the company is one a person picked from our
  HubSpot copy, so the project treats it as from HubSpot (Signal Hire only with its own names
  switch). `report(session, lead_id)` (PLAN-V29 choice 17) turns the card a research made into a
  `CompanyReport`, the shape below, so the Research tab keeps it without knowing the project.

The SELECTs are SQLAlchemy Core statements, so the Companies page can join, filter, sort and page
them in the database. Nothing is read twice.

**The report** (`CompanyReport`, PLAN-V29 choice 16) is one company's research as the Research tab
keeps it: the facts with their sources, the signs, the result, tier and score, Why now and the
findings. Each fact, sign and finding says where it came from (`ReportSource`), so call prep can
leave out a source Claude may not read when it uses the report (T3-4). It holds no email address
and no phone number: the project blanks them in every text it copies from its card (PLAN-V29
T3-5). It may name a person, as the card can: a leader a public page named.

PLAN-V32 (choice 22) adds the parts the report page reads as a brief: who the company is
(`who_they_are`), the leaders a public page named (`people`, names and job titles only, never a
list of people from a contact tool), the job titles to ask for (`contact_roles`), the likely
project (`size`, the score's own numbers), the boosters and the dampeners, and Core Signal as a
source's name. Every part has a default, so a report saved before it still reads.

**A new sign** (PLAN-V36 choice 9). A project that leaves out a HubSpot company it found with fresh
news keeps the news as a memory source note about the company: its subject is the HubSpot copy's
name (so the company's panel shows it with its other notes) and its meta has `NEW_SIGN_FOR`, the
HubSpot id. The Companies list marks the company "New sign" while the note is under
`NEW_SIGN_DAYS` old, for everyone with the Companies tick, as the panel's notes are, and can keep
only those companies. The Lead Finder writes these notes (`apps/lead_finder/new_signs.py`).
"""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Select
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.models import no_default_in_types
from core.coresignal.growth import GrowthState

# A SELECT of any columns (SQLAlchemy 2.1 types a Select by its columns).
type AnySelect = Select[*tuple[Any, ...]]

# The columns `lead_only()` must give, in this order.
LEAD_ONLY_COLUMNS = (
    "key",  # text, like "lead:<uuid>": the company's key on the Companies page
    "name",
    "domain",
    "city",  # the metro city, like Melbourne
    "industry",
    "staff",  # staff in the city, or None
    "found_at",  # when the project found it
    "result",  # like pass or director_review
    "score",
    "lead_id",
)

# The columns `by_hubspot()` must give.
BY_HUBSPOT_COLUMNS = ("hubspot_id", "lead_id", "result", "score", "found_at")

# A new sign (module text): the memory note's meta key, and how long the list shows the mark. The
# panel shows notes under 30 days old too (`apps/companies/store.NOTE_DAYS`).
NEW_SIGN_FOR = "new_sign_for"
NEW_SIGN_DAYS = 30


@dataclass(frozen=True)
class CompanyLeadInfo:
    """A project's section on one company's panel: what it found and when."""

    lead_id: uuid.UUID
    result: str  # like pass, director_review, watch or drop
    result_label: str  # like "Director review"
    score: int
    score_checked: int | None
    summary: str
    best_sign: str | None  # the sign of an office change, in a sentence
    sign_date: date | None
    status: str  # new, watching, rejected or sent
    found_at: datetime
    link: str  # the page with the full card, like /leads/<id>
    name: str | None = None  # the company as the project found it (for a lead-only company)
    domain: str | None = None
    city: str | None = None
    industry: str | None = None
    staff: int | None = None
    # PLAN-V30 T1-1: why the card has no growth numbers when Core Signal was tried and gave none,
    # or wasn't asked because the company is in HubSpot (PLAN-V29's L5), in plain words, so the
    # company page and call prep can say why. None otherwise.
    growth_problem: str | None = None
    # The card's Growth part state, as `GrowthPart.state` says it: failed only when a read was
    # tried and gave none; none for a HubSpot company that waits for Levi's OK, so the company
    # page says its `growth_problem` calmly; numbers when the card has them.
    growth_state: GrowthState = "none"


@dataclass(frozen=True)
class RecentCard:
    """A project's newest card of one company (PLAN-V27 Part 4): the Assistant opens it instead
    of researching again."""

    lead_id: uuid.UUID
    company: str  # the name on the card
    found_at: datetime
    result: str  # like pass or director_review
    tier: str | None  # Levi's tier (A, B, C or discard), or None for a card made before tiers
    link: str  # the page with the full card, like /leads/<id>


# --- The report (PLAN-V29 choice 16) ---------------------------------------------------------

# Where a value came from: the web research, our HubSpot copy, Signal Hire, a property tool, or
# Core Signal's numbers (PLAN-V32 choice 22; a report saved before it says "web" for those).
ReportSource = Literal[
    "web", "hubspot", "signalhire", "property_daily", "arealytics", "core_signal"
]
Certainty = Literal["confirmed", "estimated", "guessed"]
Strength = Literal["very_high", "high", "medium", "low"]
Confidence = Literal["high", "medium", "low"]
ReportResult = Literal["pass", "director_review", "watch", "drop"]
ReportTier = Literal["A", "B", "C", "discard"]
# How the likely project's size was worked out (the lead card's size line, PLAN-V12 B2)
SizeBasis = Literal["research", "staff", "growth", "other"]
DampenerState = Literal["found", "not_found", "not_checked"]
DampenerStrength = Literal["strong", "moderate"]


class _Shape(BaseModel):
    # Saved as JSON for good: a report saved by an older or newer backend still reads, so a field
    # this one doesn't know is ignored, never an error.
    model_config = ConfigDict(frozen=True)


class ReportFact(_Shape):
    """One fact of a report, with where it came from."""

    key: str = Field(description="Which fact, like staff_in_city", examples=["staff_in_city"])
    label: str = Field(description="What it is, in words", examples=["Staff in the city"])
    value: str = Field(description="The value, in words", examples=["320"])
    source: ReportSource = Field(description="Where the value came from")
    source_url: str | None = Field(None, description="The page it rests on, if any")
    source_date: str | None = Field(
        None, description="The page's date, YYYY-MM-DD or YYYY-MM, when known"
    )
    certainty: Certainty | None = Field(
        None, description="confirmed (a source says it), estimated or guessed. Empty: not said"
    )


class ReportSign(_Shape):
    """One sign of growth or of an office change, best first."""

    kind: str = Field(description="The sign's id, like fast_growth", examples=["fast_growth"])
    label: str = Field(description="The sign, in words")
    what_happened: str = Field(examples=["Northwind is hiring 40 staff in Melbourne this year."])
    date: str | None = Field(
        None, description="When it happened, YYYY-MM-DD or YYYY-MM. For a lease: when it ends"
    )
    strength: Strength | None = Field(None, description="How much it counts. Empty: not rated")
    points: int = Field(description="What it added to the score's sign part")
    source: ReportSource
    source_url: str | None = None
    checked: bool = Field(
        description="false for a sign the search found that the research didn't find again"
    )


class ReportWhyNow(_Shape):
    """Why call now: the reason, what probably happens next, the questions to ask, and the lines
    code wrote from the facts."""

    reason: str
    likely_next: str | None = None
    ask: list[str] = Field(default_factory=list, description="1 or 2 questions for the call")
    when: str | None = Field(None, description="When the company might move, in a line")
    size: str | None = Field(None, description="How big the job is, in a line")
    confidence: Confidence | None = None
    missing: list[str] = Field(default_factory=list, description="Key facts not found")
    links: list[str] = Field(default_factory=list, description="The pages the reason rests on")


class ReportFinding(_Shape):
    """What one source said: a short summary, not a quote."""

    text: str = Field(examples=["Northwind opened a second Melbourne office in 2025."])
    url: str
    published: str | None = Field(None, description="The page's date, YYYY-MM-DD, when known")
    angle: str = Field(description="What the search looked at, like property or people")
    from_memory: bool = Field(description="true: from saved notes, not a new search")


class ReportPerson(_Shape):
    """A leader a public page named (PLAN-V32 choice 22): the name and job title only, with the
    page that names them. Never from a contact tool's list of people, and never an email address
    or a phone number."""

    name: str = Field(
        description="The person's full name, as the page wrote it", examples=["Jo Sample"]
    )
    title: str = Field(description="Their job title", examples=["Chief Financial Officer"])
    source_url: str | None = Field(None, description="The public page that names them in this role")


class ReportSize(_Shape):
    """The likely project (PLAN-V32 choices 22 and 25): the office size and fit-out value the
    score used, so the lead card and the report agree, and how they were worked out. A guide, not
    a quote."""

    m2: int = Field(description="The office size the score used, in m²", examples=[3400])
    estimated: bool = Field(
        description="false only when a source gave the office's own size, confirmed"
    )
    fitout_aud: Decimal = Field(
        description="The likely fit-out value in Australian dollars: `m2` times `rate_per_m2_aud`",
        examples=["5100000"],
    )
    basis: SizeBasis = Field(
        description="How the size was worked out. research: the office's own size, from a "
        "source. staff: the staff times `m2_per_staff`. growth: the size the company says it will "
        "need after its growth (`needed_by`). other: an estimate the rules made another way"
    )
    staff: int | None = Field(
        None,
        description="With basis staff: the staff it was worked out from, a LinkedIn count "
        "already doubled. Empty otherwise",
        examples=[340],
    )
    m2_per_staff: float | None = Field(
        None, description="With basis staff: the m² for each person the rules use", examples=[10]
    )
    rate_per_m2_aud: Decimal = Field(
        description="The fit-out rate the rules use, in Australian dollars per m²",
        examples=["1500"],
    )
    needed_by: str | None = Field(
        None,
        description="With basis growth: when it says it needs that office, YYYY-MM or YYYY. "
        "Empty when not known, and with any other basis",
    )
    text: str | None = Field(
        None,
        description="The lead card's own size line, as its Why now says it. Empty when it "
        "couldn't be written",
        examples=[
            "About 3,400 m², about $5.1M fitout (estimated: 340 staff x 10 m² x $1,500 per m²)."
        ],
    )
    source_url: str | None = Field(None, description="The page the size rests on, if any")


class ReportRoom(_Shape):
    """The room the office gives each person today (PLAN-V32 choice 26, "Office and lease"): its
    own floor area from a source, over its staff in that city. A crowded office is a reason to
    move or refit."""

    office_m2: int = Field(description="The office's own floor area in m², from a source")
    staff: int = Field(
        description="The staff in that city, a LinkedIn count already doubled as the size rule "
        "counts it",
        examples=[210],
    )
    m2_per_person: int = Field(description="`office_m2` over `staff`, rounded", examples=[12])
    estimated: bool = Field(
        description="false only when sources gave both numbers, confirmed, and the staff isn't "
        "a LinkedIn count"
    )


class ReportBooster(_Shape):
    """A booster: a fact that adds a little to the score, like hiring firms directly."""

    id: str = Field(description="The booster's id in the rules", examples=["buys_strategy"])
    label: str = Field(description="The booster, in the rules' words")
    evidence: str = Field(description="What the note said, in one sentence")
    source: ReportSource
    source_url: str | None = None


class ReportDampener(_Shape):
    """A dampener: a fact that takes points off the score and never removes the lead, like
    buying fit-outs only through tender portals. The card lists every one the rules have, found
    or not."""

    id: str = Field(description="The dampener's id in the rules", examples=["procurement"])
    label: str = Field(description="The dampener, in the rules' words")
    state: DampenerState = Field(
        description="found: a note shows it. not_found: it was checked and nothing showed it. "
        "not_checked: nobody could check it, so it says nothing either way"
    )
    strength: DampenerStrength | None = Field(
        None, description="strong or moderate: how much it takes off. Empty unless found"
    )
    evidence: str | None = Field(None, description="What the note said. Empty unless found")
    date: str | None = Field(None, description="When it happened, YYYY-MM-DD or YYYY-MM")
    source: ReportSource
    source_url: str | None = None
    can_reverse: str | None = Field(
        None, description="What could reverse it, like a contract's renewal date"
    )
    waived: str | None = Field(
        None, description="Why a found dampener takes nothing off. Empty when it does"
    )


class CompanyReport(_Shape):
    """One company's research as a report (see the module text)."""

    lead_id: uuid.UUID = Field(description="The card it was made from")
    company: str = Field(description="The name the research found")
    domain: str | None = Field(None, description="Its website's domain, like northwind.com.au")
    city: str | None = Field(None, description="The city of the office it is about")
    industry: str | None = None
    hubspot_id: str | None = Field(
        None, description="The HubSpot company it surely is. Empty: not in HubSpot, or not sure"
    )
    result: ReportResult
    result_label: str = Field(examples=["Director review"])
    tier: ReportTier | None = Field(None, description="Levi's tier. Empty: an older card")
    score: int = Field(description="0 to 100")
    summary: str = Field(description="What happened, in one or two sentences")
    left_out: str | None = Field(
        None, description="Why the research left it out, like 'Law firm. ...'. Empty: it wasn't"
    )
    facts: list[ReportFact] = Field(
        default_factory=list,
        description="The facts found, each with its source. Since PLAN-V32 also open_roles, "
        "tender_only (Yes or No) and office_address, after the others",
    )
    signs: list[ReportSign] = Field(default_factory=list)
    why_now: ReportWhyNow | None = Field(None, description="Empty: it wasn't written")
    findings: list[ReportFinding] = Field(default_factory=list)
    researched_at: datetime = Field(description="When the card was saved")
    # PLAN-V32 choice 22. Each has a default: a report saved before it reads with none of them.
    who_they_are: list[str] = Field(
        default_factory=list,
        description="Up to 3 short points: what the company does, where its offices are, and "
        "when it was founded, who owns it or its biggest customers. Empty for a report made "
        "before the research wrote them: the summary is then the one point",
    )
    people: list[ReportPerson] = Field(
        default_factory=list,
        description="Up to 3 leaders a public page named, best first: names and job titles "
        "only. Empty when none was found, and for a report made before PLAN-V32",
    )
    contact_roles: list[str] = Field(
        default_factory=list,
        description="Up to 5 job titles to ask for, best first, like Head of Property. No names",
    )
    size: ReportSize | None = Field(
        None, description="The likely project. Empty when the size isn't known"
    )
    boosters: list[ReportBooster] = Field(
        default_factory=list, description="The boosters found, as the card has them"
    )
    dampeners: list[ReportDampener] = Field(
        default_factory=list,
        description="Every dampener the rules list, found, not found or not checked. Empty for a "
        "card made before dampeners",
    )
    room: ReportRoom | None = Field(
        None,
        description="The room for each person in the office today. Empty when its own size or "
        "its staff isn't known, and for a report made before it",
    )
    brief: bool = Field(
        False,
        description="true for a report made since PLAN-V32, which has who to call and how they'd "
        "buy a fit-out. false for one saved before: its page asks to research it again (choice "
        "30)",
        json_schema_extra=no_default_in_types,  # optional in the website's types
    )


class ResearchParams(Protocol):
    """The run's params for one company the Assistant or the Research tab researches: (name,
    city) to a JSON object, which the run manager checks as it checks any run's. `from_hubspot`:
    a company a person picked from our HubSpot copy (PLAN-V29 T3-5)."""

    def __call__(
        self, name: str, city: str | None, *, from_hubspot: bool = False
    ) -> dict[str, Any]: ...


@dataclass(frozen=True)
class CompanyResearch:
    """How the Assistant and the Research tab research one company with a project (see the
    module text)."""

    mode: str  # the run kind, like "company"
    params: ResearchParams
    # (session, HubSpot id, name, lead id, since): the newest card of the company since then.
    recent: Callable[
        [AsyncSession, str | None, str, uuid.UUID | None, datetime],
        Awaitable[RecentCard | None],
    ]
    # (session, lead id): that card as a report, or None for a lead that isn't there (PLAN-V29
    # choice 17). Free: it reads the saved card. Research calls it for everyone with its own tick,
    # without the per-person filter of the rows above.
    report: Callable[[AsyncSession, uuid.UUID], Awaitable[CompanyReport | None]]


@dataclass(frozen=True)
class CompanyLeads:
    """The hook (see the module text). `app` is the project whose tick opens these rows."""

    app: str
    title: str  # like "Lead Finder", for the column and the panel's section
    lead_only: Callable[[], AnySelect]
    by_hubspot: Callable[[], AnySelect]
    detail: Callable[
        [AsyncSession, str | None, uuid.UUID | None], Awaitable[CompanyLeadInfo | None]
    ]
    research: CompanyResearch | None = None
