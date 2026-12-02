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
"""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Select
from sqlalchemy.ext.asyncio import AsyncSession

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

# Where a value came from: the web research, our HubSpot copy, Signal Hire, or a property tool.
ReportSource = Literal["web", "hubspot", "signalhire", "property_daily", "arealytics"]
Certainty = Literal["confirmed", "estimated", "guessed"]
Strength = Literal["very_high", "high", "medium", "low"]
Confidence = Literal["high", "medium", "low"]
ReportResult = Literal["pass", "director_review", "watch", "drop"]
ReportTier = Literal["A", "B", "C", "discard"]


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
    facts: list[ReportFact] = Field(default_factory=list)
    signs: list[ReportSign] = Field(default_factory=list)
    why_now: ReportWhyNow | None = Field(None, description="Empty: it wasn't written")
    findings: list[ReportFinding] = Field(default_factory=list)
    researched_at: datetime = Field(description="When the card was saved")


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
