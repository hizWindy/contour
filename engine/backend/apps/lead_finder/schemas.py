"""Every Lead Finder type the API sends or takes, in one place. The website is built from these.

Groups: the Start page options (`RunOptions`), leads (`LeadRow`, `LeadDetail`, `LeadPatch`,
facets, the map, look-alikes, the marks' counts), the HubSpot watchlist, and the test set. Money is
`Decimal` (text in JSON). Every fixed list of words is a `Literal`, so the website gets a real
union type.
"""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator
from pydantic_core import PydanticCustomError

from apps.lead_finder.context import Origin
from apps.lead_finder.output import Headcount, Office, Space, WhatChanged
from apps.lead_finder.params import AreaId, LeadFinderRunParams, RunSource
from apps.lead_finder.research import LeadCard
from apps.lead_finder.rules import Result, Tiers, load_rules
from apps.lead_finder.scoring import Band, Confidence, Dampener, Excluded, Tier
from core.api.models import OutModel, SafeText, optional_in_types
from core.hubspot.matching import Status
from core.runs.schemas import RunStatus

HubSpotStatus = Status
LeadStatus = Literal["new", "watching", "rejected", "sent"]
# A person can set these. `sent` is set only by the HubSpot send, which comes in Phase 5.
PatchableStatus = Literal["new", "watching", "rejected"]
# Why a person rejected a lead (PLAN-V9 D1). The same list as tables.REJECT_REASONS.
RejectReason = Literal[
    "too_small",
    "wrong_industry",
    "already_talking",
    "bad_timing",
    "not_a_real_sign",
    "other",
]
REJECT_REASON_LABELS: dict[str, str] = {
    "too_small": "Too small",
    "wrong_industry": "Wrong industry",
    "already_talking": "Already talking to them",
    "bad_timing": "Bad timing",
    "not_a_real_sign": "Not a real sign",
    "other": "Other",
}
# Why a person wouldn't call a lead (PLAN-V29 T1-4). The same list as tables.USEFUL_REASONS: the
# reject reasons, plus the two exclusions of T1-1 and T1-2, with "other" still last.
UsefulReason = Literal[
    "too_small",
    "wrong_industry",
    "already_talking",
    "bad_timing",
    "not_a_real_sign",
    "past_stage",
    "competitor",
    "other",
]
USEFUL_REASON_LABELS: dict[str, str] = {
    "too_small": "Too small",
    "wrong_industry": "Wrong industry",
    "already_talking": "Already talking to them",
    "bad_timing": "Bad timing",
    "not_a_real_sign": "Not a real sign",
    "past_stage": "Past the lead stage",
    "competitor": "A competitor",
    "other": "Other",
}
RivalStatus = Literal["pending", "used", "skipped"]
CityKind = Literal["pass", "director_review"]
# The city groups of criteria.yaml (PLAN-V16 T1-2), and `national` for the all-of-Australia choice
CityGroupOption = Literal["priority", "secondary", "capital", "regional", "national"]
TriggerGroup = Literal["main", "other", "weak"]
LeadSort = Literal[
    "tier",  # tier A first, then the score (PLAN-V16 T1-10)
    "score",
    "created_at",
    "updated_at",
    "company",
    "city",
    "result",
    "status",
    "hubspot_status",
    "trigger_date",
    "office_m2",
    "cost_usd",
]
SortOrder = Literal["asc", "desc"]
OfficeBased = Literal["likely", "unlikely"]
LookalikeBasis = Literal["profile", "none"]


# --- Start page options ---------------------------------------------------------------------


class AreaOption(BaseModel):
    id: AreaId
    label: str = Field(examples=["CBD"])
    suburbs: list[str] = Field(description="The suburbs searched. Empty for the whole city.")


class CityOption(BaseModel):
    name: str = Field(examples=["Melbourne"])
    kind: CityKind = Field(
        description="pass for every place since PLAN-V16 (every place in Australia can pass). "
        "director_review stays in the type for older clients and is no longer sent."
    )
    group: CityGroupOption = Field(
        description="priority (Melbourne, Adelaide, Perth), secondary (Sydney, Brisbane), capital, "
        "regional, or national: the choice `Australia`, which searches all of Australia at once "
        "and must be chosen alone",
        examples=["priority"],
    )
    lat: float = Field(description="The centre of the city, approximate")
    lng: float
    areas: list[AreaOption]


class TriggerOption(BaseModel):
    id: str
    label: str
    group: TriggerGroup
    default: bool = Field(description="True when the Start page ticks it at first")


class SinceDaysOption(BaseModel):
    choices: list[int]
    default: int


class IndustryOption(BaseModel):
    """One of Levi's top industries a discovery run may search (PLAN-V29 T2-2, TBC with Levi, L4),
    in the rules' order: the order a run keeps them in when they don't all fit its search cap."""

    id: str = Field(description="What a run's `industries` names", examples=["energy_transition"])
    label: str = Field(examples=["Energy transition"])
    roles: list[str] = Field(
        description="The roles it hires when it grows: its searches look for them",
        examples=[["electrical engineers", "grid engineers"]],
    )
    default: bool = Field(description="True when the Start page ticks it at first")


class ModeOption(BaseModel):
    mode: str
    title: str
    needs_approval: bool = Field(description="True when it sends HubSpot names to Claude")
    approved: bool = Field(description="True when that is allowed. Always true if no approval")


class CompaniesLimit(BaseModel):
    min: int
    max: int


class TargetOption(BaseModel):
    """How many companies a discovery run tries to research (PLAN-V21, the contract part 1)."""

    default: int = Field(description="The number Start picks at first, at most `max`")
    min: int
    max: int = Field(description="The run's company limit: the target can't be above it")
    presets: list[int] = Field(
        description="The numbers Start offers as buttons, at most `max`", examples=[[25, 50, 100]]
    )


class OptionCaps(BaseModel):
    run_cap_usd: Decimal
    max_companies: int
    company_cap_usd: Decimal
    daily_left_usd: Decimal


class SourceOption(BaseModel):
    """Where a discovery run can look for companies (PLAN-V16 T1-8, the contract part 2)."""

    on: bool = Field(description="The tool's switch. The web is always on.")
    ready: bool = Field(
        description="It can be used now: on, and with a login. A run may name only a ready one."
    )
    message: str | None = Field(
        description="Why it isn't ready, in one plain sentence for the Start page. Empty when "
        "it is ready.",
        examples=["Property Daily is switched off. An Admin can switch it on."],
    )


class TopUpOption(BaseModel):
    """Kept for a Start page opened before PLAN-V27, which reads it (the review, M1): the top up
    from the HubSpot watchlist is gone (choice 5), so it is always off. Goes in a later release."""

    default: bool = False
    allowed: bool = False
    message: str | None = None


class RunOptions(BaseModel):
    """Everything the Start page needs to draw itself."""

    # The API always sends `industries` (PLAN-V29 T2-2). Out of `required` in the website's types
    # only, so the Start page's test options made before it still type-check.
    model_config = ConfigDict(json_schema_extra=optional_in_types("industries"))

    cities: list[CityOption]
    triggers: list[TriggerOption]
    since_days: SinceDaysOption
    industries: list[IndustryOption] = Field(
        description=(
            "Levi's top industries a discovery run may search, for its `industries` (PLAN-V29 "
            "T2-2). Each is one more search request in each place. An automatic run searches all."
        )
    )
    modes: list[ModeOption]
    watchlist_cities: list[str] = Field(
        default_factory=list,
        description=(
            "The cities the HubSpot watchlist counts staff in, for a watchlist run's `city` "
            "(the lease and tenure run picks one, PLAN-V11 C3)"
        ),
    )
    companies_limit: CompaniesLimit
    caps: OptionCaps
    target_companies: TargetOption = Field(
        description="How many companies a discovery run tries to research (PLAN-V21 T1-4)"
    )
    top_up: TopUpOption = Field(
        default_factory=TopUpOption,
        description="Always off: the top up is gone (PLAN-V27 choice 5). Kept only so a page "
        "opened before the change still draws",
    )
    sources: dict[RunSource, SourceOption] = Field(
        description=(
            "Where discovery can look, by id: `web`, `property_daily` and `arealytics` (PLAN-V16 "
            "T1-8). A run's `sources` left out uses every one that is ready."
        ),
    )
    defaults: LeadFinderRunParams = Field(
        description=(
            "The starting values for every part of a run's `params`. The Start page must send "
            "only the parts of its mode in `POST /runs`: a part another mode owns is refused "
            "(422). Each part's description says which mode uses it. `caps` is used by every "
            "mode."
        )
    )


# --- Leads ----------------------------------------------------------------------------------

CityGroupFilter = Literal["priority", "secondary", "capital", "regional"]


class ProfileSign(BaseModel):
    label: str
    what_happened: str
    date: str | None
    url: str | None


class LeadProfile(BaseModel):
    """The one-page profile of a Tier A lead (Levi's section 9, PLAN-V16 T1-10): what each lead
    shows, in one answer. Every value is the saved card's."""

    id: UUID
    company: str
    city: str | None
    tier: Tier
    score: int
    confidence: Confidence | None
    confidence_why: str | None
    sector: str | None
    headcount: Headcount | None
    space: Space | None
    signs: list[ProfileSign]
    dampeners: list[Dampener]
    office: Office | None
    why_now: str | None = Field(description="Why a property decision is likely soon, if written")
    contour_angle: str | None
    contact_roles: list[str]
    opener: str | None
    what_changed: WhatChanged | None


class LeadRow(BaseModel):
    """One row of the results table."""

    id: UUID
    company: str
    city: str | None
    suburb: str | None
    result: Result
    stage: str = Field(description="The Profile's stage for the result, like Active prospect")
    score: int = Field(description="The points earned, out of the Profile's 100")
    score_checked: int | None = Field(
        description="The most points the tool could judge, like 48 of 60. Empty for a Drop, "
        "and for a lead scored under version 1."
    )
    band: Band | None = Field(
        description="research_first (75 to 100), investigate (50 to 74) or nurture (under 50)"
    )
    tier: Tier | None = Field(
        default=None,
        description="A, B, C or discard (PLAN-V16 T1-6). Empty for a lead judged before it.",
    )
    confidence: Confidence | None = Field(default=None, description="high, medium or low")
    excluded: Excluded | None = Field(
        default=None,
        description="Why the lead is left out (the same object as the card's), or empty",
    )
    has_property: bool = Field(
        default=False, description="True when a property tool has a record of the company"
    )
    status: LeadStatus
    hubspot_status: HubSpotStatus
    hubspot_owner: str | None = Field(
        default=None, description="The HubSpot owner's name, when HubSpot has the company"
    )
    trigger_id: str | None = Field(description="The best trigger that counts")
    trigger_ids: list[str] = Field(description="Every trigger that counts")
    trigger_label: str | None
    trigger_date: date | None
    office_m2: int | None
    office_m2_estimated: bool
    staff_in_city: int | None
    industry: str | None
    industry_group: str | None
    contact_role: str | None
    reason: str = Field(description="One line: why this result")
    form_failed: bool = Field(
        default=False,
        description="True when Claude couldn't fill in the answer form, so the facts are missing",
    )
    run_id: UUID | None
    origin: Origin = Field(
        description="Where the company came from: hubspot (the HubSpot watchlist), web (the "
        "research found it on the web) or typed (a person typed the name)"
    )
    is_test: bool
    reset_at: datetime | None = Field(
        default=None,
        description="When a Reset made this lead a test lead (PLAN-V34), so its company can be "
        "researched again. Empty for every other lead, a test set's included.",
    )
    deleted_at: datetime | None = Field(
        default=None,
        description="When the lead moved to the recycle bin (PLAN-V34). Lists leave it out but "
        "for an admin's Show deleted; the rules still read it. Empty: not deleted.",
    )
    useful: bool | None = Field(
        description="The mark (PLAN-V29 T1-4): Would call (true), Wouldn't call (false), or "
        "none yet (null)"
    )
    useful_reason: UsefulReason | None = Field(
        default=None,
        description="Why not, with Wouldn't call: one of the reasons (PLAN-V29 T1-4). Empty for "
        "any other mark, and for a Wouldn't call given without one, like the older Not useful "
        "marks.",
    )
    note: str | None
    cost_usd: Decimal
    web_searches: int
    created_at: datetime
    updated_at: datetime


class LeadPage(BaseModel):
    total: int
    items: list[LeadRow]


class PreviousLead(BaseModel):
    """An older research of the same company."""

    id: UUID
    created_at: datetime
    result: Result
    score: int
    status: LeadStatus


class RivalOut(BaseModel):
    """A competitor of this lead, to check (PLAN-V9 B5)."""

    name: str
    website: str | None
    city: str
    url: str = Field(description="The page that shows it is a rival")
    why: str
    status: RivalStatus = Field(
        description="pending (the next run for the city adds it), used (a run researched it) or "
        "skipped (a rule left it out, like an open deal)"
    )
    found_at: datetime


class LeadDetail(LeadCard):
    """The full lead card, and what a person has done with the lead."""

    # PLAN-V29 T1-4's reason, T2-3's growth numbers from the card, PLAN-V30's growth_problem
    # and growth_state, PLAN-V32's who_they_are and PLAN-V34's tiers, reset_at and deleted_at are
    # left out of `required` in the website's types, so the website's own cards, written before
    # them, still type-check. The API always sends them. (This replaces the card's own
    # `json_schema_extra`.)
    model_config = ConfigDict(
        json_schema_extra=optional_in_types(
            "useful_reason",
            "growth",
            "growth_problem",
            "growth_state",
            "who_they_are",
            "tiers",
            "reset_at",
            "deleted_at",
        )
    )

    status: LeadStatus
    reject_reason: RejectReason | None
    reject_note: str | None = Field(None, description="What 'other' means, or more detail")
    note: str | None
    useful: bool | None = Field(
        description="The mark (PLAN-V29 T1-4): Would call (true), Wouldn't call (false), or "
        "none yet (null)"
    )
    useful_reason: UsefulReason | None = Field(
        None,
        description="Why not, with Wouldn't call: one of the reasons (PLAN-V29 T1-4). Empty for "
        "any other mark, and for a Wouldn't call given without one, like the older Not useful "
        "marks.",
    )
    run_id: UUID | None
    origin: Origin
    is_test: bool
    reset_at: datetime | None = Field(
        None,
        description="When a Reset made this lead a test lead (PLAN-V34), so its company can be "
        "researched again. Empty for every other lead, a test set's included.",
    )
    deleted_at: datetime | None = Field(
        None,
        description="When the lead moved to the recycle bin (PLAN-V34). Lists leave it out but "
        "for an admin's Show deleted; the rules still read it. Empty: not deleted.",
    )
    updated_at: datetime
    previous: list[PreviousLead] = Field(
        description="Older researches of the same company, newest first"
    )
    rivals: list[RivalOut] = Field(
        default_factory=list,
        description="Rivals to check: competitors found because this is a good lead in a booming "
        "industry (PLAN-V9 B5). Empty for most leads.",
    )
    tiers: Tiers = Field(
        default_factory=lambda: load_rules().criteria.score.tiers,
        description="The lowest score of each tier in the rules today (PLAN-V34 T4-2): the card "
        "draws them as lines on the score's bar. The rules' page has them too, but not everyone "
        "may read it.",
    )


class HubSpotPick(BaseModel):
    """Settle a possible HubSpot match (PLAN-V27 T1-3): `same` with one candidate's
    `hubspot_id`, or `new`."""

    model_config = ConfigDict(extra="forbid")

    pick: Literal["same", "new"] = Field(
        description="same: it is that HubSpot company. new: it isn't in HubSpot."
    )
    hubspot_id: str | None = Field(
        None,
        max_length=32,
        description="With `same`: the HubSpot id of one of the lead's candidates.",
    )


class LeadPatch(BaseModel):
    """A merge patch: a field you leave out stays as it is, and `null` clears it.

    The Undo button sends the exact values the lead had before.
    """

    model_config = ConfigDict(extra="forbid")

    status: PatchableStatus | None = Field(
        None, description="new, watching or rejected. It can't be cleared, only changed."
    )
    reject_reason: RejectReason | None = Field(
        None,
        description="Why: too_small, wrong_industry, already_talking, bad_timing, "
        "not_a_real_sign or other. Required when the status becomes rejected. Cleared when it "
        "leaves rejected.",
    )
    reject_note: SafeText | None = Field(
        None,
        max_length=1000,
        description="Required when the reason is other. Cleared when it leaves rejected.",
    )
    note: SafeText | None = Field(
        None, max_length=2000, description="A person's note. null clears it."
    )
    useful: bool | None = Field(
        None,
        description="The mark (PLAN-V29 T1-4): true is Would call, false is Wouldn't call. null "
        "clears it. Would call and null clear the reason too.",
    )
    useful_reason: UsefulReason | None = Field(
        None,
        description="Why not, with Wouldn't call only (`useful` false, sent now or already "
        "saved): too_small, wrong_industry, already_talking, bad_timing, not_a_real_sign, "
        "past_stage, competitor or other. Refused beside any other mark (422 on this field). "
        "It may be left out: the website asks for one, and older marks have none. Left out "
        "while the lead stays Wouldn't call, the saved reason stays; null clears it.",
    )

    @field_validator("status")
    @classmethod
    def _status_is_never_cleared(cls, value: str | None) -> str | None:
        """A field validator, so the 422 names the field: `body.status`. It runs only when the
        body has `status`, and `null` is the only value it refuses."""
        if value is None:
            raise PydanticCustomError("status", "status can't be cleared. Choose a status.")
        return value


# --- Facets and the map ---------------------------------------------------------------------


class FacetValue(BaseModel):
    value: str
    count: int


class TriggerFacet(BaseModel):
    id: str
    label: str
    count: int


class IntRange(BaseModel):
    min: int | None
    max: int | None


class DateRange(BaseModel):
    """Dates in Australia/Melbourne."""

    min: date | None
    max: date | None


class RunFacet(BaseModel):
    id: UUID
    created_at: datetime
    mode: str
    count: int


class LeadFacets(BaseModel):
    """What the filters offer, with counts. Each count applies every filter except its own."""

    result: list[FacetValue]
    city: list[FacetValue]
    trigger: list[TriggerFacet]
    industry: list[FacetValue] = Field(description="The 50 most common")
    industry_group: list[FacetValue]
    hubspot_status: list[FacetValue]
    status: list[FacetValue]
    origin: list[FacetValue] = Field(
        description="Where the companies came from: hubspot, web or typed, in that order"
    )
    score: IntRange
    office_m2: IntRange
    created: DateRange
    runs: list[RunFacet]
    tier: list[FacetValue] = Field(
        default_factory=list,
        description="A, B, C, discard and none (no tier yet), in that order (PLAN-V21 T2-1)",
    )


class MapPoint(BaseModel):
    """A pin. The place is approximate: the suburb's centre, or the city's, shifted a little."""

    id: UUID
    name: str
    result: Result
    score: int
    city: str | None
    suburb: str | None
    lat: float
    lng: float


class MapOut(BaseModel):
    total: int = Field(description="Leads that match, even when more than the pins sent")
    items: list[MapPoint] = Field(description="At most 2000 pins")


# --- Look-alikes ----------------------------------------------------------------------------


class DealLookalike(BaseModel):
    """A HubSpot company with a deal that looks like this lead."""

    hubspot_id: str
    name: str
    similarity: float = Field(description="1 is the same, 0 is unrelated")
    city: str | None
    industry: str | None
    deal_status: str | None
    deal_names: list[str]


class LeadLookalike(BaseModel):
    """Another researched lead that looks like this one."""

    lead_id: UUID
    name: str
    result: Result
    score: int
    similarity: float


class SimilarOut(OutModel):
    basis: LookalikeBasis = Field(description="none when the lead has no profile yet")
    note: str | None = None
    deals: list[DealLookalike]
    leads: list[LeadLookalike]


# --- The HubSpot watchlist ------------------------------------------------------------------


class WatchItem(BaseModel):
    """A HubSpot company worth watching."""

    hubspot_id: str
    name: str
    city: str | None = Field(description="The office city where the company is biggest")
    industry: str | None
    office_based: OfficeBased = Field(description="unlikely for builders, miners and the like")
    linkedin_staff: int | None
    estimated_staff: int | None = Field(description="LinkedIn staff times the multiplier")
    owner: str | None
    last_dissolved: date | None = Field(description="When its latest dissolved deal closed")
    note: str | None = Field(description="Like: Dissolved deal, or Industry unknown")


class WatchCounts(BaseModel):
    """How the HubSpot companies split. Every company is counted once."""

    companies: int = Field(description="Companies in the export, without the placeholder")
    watch: int
    likely: int
    unlikely: int
    director: int
    open_deal: int = Field(description="Left out: they have an open deal")
    dropped_small: int = Field(description="Left out: too few staff, or no staff number")
    staff_unknown: int = Field(description="Of those, how many have no staff number")
    no_office: int = Field(description="Left out: no office in a known city")


class WatchlistOut(BaseModel):
    total: int = Field(description="The size of the watch list, before `limit`")
    items: list[WatchItem] = Field(description="The watch list, most likely first")
    director: list[WatchItem] = Field(description="The Director review list")
    staff_unknown: list[WatchItem] = Field(description="Dropped for no staff number")
    counts: WatchCounts = Field(description="The whole HubSpot copy, whatever the city or industry")
    industries: list[FacetValue] = Field(
        default_factory=list,
        description=(
            "The HubSpot industries of the listed companies in the city (before the industry "
            "choice), the most first. The Start page's lease and tenure run offers them."
        ),
    )


# --- The test set ---------------------------------------------------------------------------


class TestSummary(BaseModel):
    """One run of the test set, so scores can be compared over time."""

    __test__ = False  # not a pytest class

    run_id: UUID
    created_at: datetime
    status: RunStatus
    companies: int
    expected: int = Field(description="Companies with an expected result")
    matched: int = Field(description="Of those, how many came out as expected")
    # PLAN-V21 T2-5: the quality bar
    ranged: int = Field(0, description="Companies with a tier range")
    in_range: int = Field(0, description="Of those, how many landed inside it")
    avg_cost_usd: Decimal
    total_cost_usd: Decimal
    rules_version: str
    prompt_versions: str


class TestPage(BaseModel):
    __test__ = False

    total: int
    items: list[TestSummary]


class TestItem(BaseModel):
    """One company of a test run."""

    __test__ = False

    name: str
    city: str | None
    expected: list[Result] | None = Field(description="null when nothing is expected")
    result: Result | None = Field(description="null when the company failed")
    score: int | None
    unknown_facts: list[str]
    cost_usd: Decimal
    ok: bool | None = Field(description="null when nothing is expected")
    lead_id: UUID | None
    note: str | None = Field(description="Why a company failed or was skipped")
    # PLAN-V21 T2-5: the tier, and the range Al-khair confirmed for it
    tier: Tier | None = Field(None, description="null when the company failed")
    tier_range: list[Tier] | None = Field(
        None,
        description="The lowest and the highest tier it may land in, like [C, A] for C or better. "
        "null when it has none.",
    )
    in_range: bool | None = Field(
        None, description="Whether the tier is inside the range. null with no range or no tier."
    )


class TestReport(BaseModel):
    __test__ = False

    summary: TestSummary
    items: list[TestItem]


# --- Reject reasons (PLAN-V9 D1) --------------------------------------------------------------


class RejectReasonCount(BaseModel):
    reason: RejectReason
    label: str
    count: int


class RejectReasonCounts(BaseModel):
    """How many leads were rejected for each reason lately. The counts show which rule to tune."""

    days: int
    total: int
    reasons: list[RejectReasonCount] = Field(description="Every reason, most used first")


# --- Would call and Wouldn't call (PLAN-V29 T1-4) ---------------------------------------------


class MarkReasonCount(BaseModel):
    reason: UsefulReason
    label: str = Field(description="The reason in words", examples=["Past the lead stage"])
    count: int = Field(description="Wouldn't call marks with this reason", examples=[3])


class LeadMarkCounts(BaseModel):
    """How the leads that match the filters are marked: the plan's measure, and the next rule
    change's (PLAN-V29 T1-4). `would_call + would_not_call + not_marked` is `total`, and the
    reasons' counts plus `no_reason` are `would_not_call`."""

    total: int = Field(description="Leads that match the filters", examples=[30])
    would_call: int = Field(description="Marked Would call (`useful` true)", examples=[12])
    would_not_call: int = Field(description="Marked Wouldn't call (`useful` false)", examples=[5])
    not_marked: int = Field(description="Not marked yet (`useful` null)", examples=[13])
    reasons: list[MarkReasonCount] = Field(
        description="Every reason, with 0 where none was given: most used first, then in the "
        "list's order (other last)"
    )
    no_reason: int = Field(
        description="Wouldn't call marks with no reason: the older Not useful marks, or one "
        "sent without a reason",
        examples=[1],
    )


# --- Reset (PLAN-V34 T1-2) ----------------------------------------------------------------------

RESET_RUNS_MAX = 50  # runs ticked for one Reset (choice 7)


def _unique_ids(ids: list[UUID]) -> list[UUID]:
    return list(dict.fromkeys(ids))


class RunPick(BaseModel):
    """The runs a Reset, or a Restore, acts on: one run, or up to 50 ticked on Runs (choice 7)."""

    model_config = ConfigDict(extra="forbid")

    run_ids: list[UUID] = Field(
        min_length=1,
        max_length=RESET_RUNS_MAX,
        description="The Lead Finder runs, 1 to 50. An id given twice counts once.",
    )

    _run_ids = field_validator("run_ids")(_unique_ids)


class ResetUndo(RunPick):
    """The Undo of one Reset: its runs and its moment, both from the Reset's answer."""

    reset_at: AwareDatetime = Field(
        description="The Reset's moment, from its answer, with its time zone. A run reset at "
        "another moment (before, or again since) is left alone."
    )


class ResetNumbers(OutModel):
    """What a Reset does, or did, to the runs and their leads (choice 4's numbers). Only an
    untouched lead changes: status new, and not a test lead already."""

    runs: int = Field(description="Runs the Reset marks", examples=[1])
    runs_already_reset: int = Field(
        description="Runs reset before, left alone. Restore one first to reset it again.",
        examples=[0],
    )
    leads_reset: int = Field(
        description="Untouched leads that become test leads, so the next runs can research their "
        "companies again",
        examples=[12],
    )
    leads_kept: int = Field(
        description="Leads that stay as they are: the next three added up", examples=[3]
    )
    kept_in_hubspot: int = Field(description="Sent to HubSpot", examples=[2])
    kept_rejected: int = Field(description="Rejected: they keep their companies out", examples=[1])
    kept_watched: int = Field(description="Watched", examples=[0])
    already_test: int = Field(
        description="Test leads already, like a test set run's: nothing changes", examples=[0]
    )


class ResetPreview(ResetNumbers):
    """The numbers for the Reset box. Free, and nothing changes."""

    research_cap_usd: Decimal = Field(
        description="The most one company's research costs (the company cap in the settings): "
        "each company of a reset lead may be researched again at up to this",
        examples=["2.50"],
    )


class ResetDone(ResetNumbers):
    """What a Reset did. Its Undo sends `run_ids` and `reset_at` back."""

    reset_at: datetime | None = Field(
        description="The Reset's moment, on each run and each lead it marked. Empty when every "
        "run was reset before, so nothing changed."
    )
    run_ids: list[UUID] = Field(description="The runs this Reset marked")


class ResetBack(OutModel):
    """What an Undo or a Restore brought back."""

    runs: int = Field(description="Runs that are no longer reset", examples=[1])
    restored: int = Field(description="Leads that are real leads again", examples=[12])
    stayed_test: int = Field(
        description="Leads that stayed test leads, because their companies have newer leads. "
        "Always 0 for an Undo, which puts every lead back.",
        examples=[1],
    )


# --- Delete (PLAN-V34 T1-3) ---------------------------------------------------------------------

DELETE_LEADS_MAX = 100  # ticked leads in one Delete, as the review bar's other actions


class LeadPick(BaseModel):
    """The leads a Delete, or an admin's Restore, acts on: one lead, or up to 100 ticked."""

    model_config = ConfigDict(extra="forbid")

    lead_ids: list[UUID] = Field(
        min_length=1,
        max_length=DELETE_LEADS_MAX,
        description="1 to 100 leads. An id given twice counts once.",
    )

    _lead_ids = field_validator("lead_ids")(_unique_ids)


class LeadDeleteUndo(LeadPick):
    """The Undo of one Delete of leads: its leads and its moment, both from its answer."""

    deleted_at: AwareDatetime = Field(
        description="The Delete's moment, from its answer, with its time zone. A lead deleted at "
        "another moment is left alone."
    )


class LeadsDeleted(OutModel):
    """What a Delete of leads did. Its Undo sends `lead_ids` and `deleted_at` back."""

    deleted: int = Field(description="Leads moved to the recycle bin", examples=[5])
    in_hubspot: int = Field(
        description="Of those, the leads sent to HubSpot: they stay in HubSpot", examples=[2]
    )
    already_deleted: int = Field(description="Leads deleted before, left alone", examples=[0])
    deleted_at: datetime | None = Field(
        description="The Delete's moment, on each lead it moved. Empty when every lead was "
        "deleted before, so nothing changed."
    )
    lead_ids: list[UUID] = Field(description="The leads this Delete moved")


class LeadsRestored(OutModel):
    """What an Undo or an admin's Restore brought back from the recycle bin."""

    restored: int = Field(description="Leads back in the lists", examples=[5])


class RunDeleteUndo(RunPick):
    """The Undo of one Delete of runs: its runs and its moment, both from its answer."""

    deleted_at: AwareDatetime = Field(
        description="The Delete's moment, from its answer, with its time zone. A run deleted at "
        "another moment is left alone."
    )


class RunDeletePreview(OutModel):
    """The numbers for the Delete box: "Delete this run and its 14 leads?" Free; nothing
    changes."""

    runs: int = Field(description="Runs that move to the recycle bin", examples=[1])
    runs_already_deleted: int = Field(description="Runs deleted before, left alone", examples=[0])
    leads: int = Field(
        description="Their leads that move to the recycle bin with them: every lead but those "
        "sent to HubSpot, and but those deleted before",
        examples=[14],
    )
    leads_test: int = Field(
        description="Of `leads`, the test leads (a Reset's or a test set's): lists hide them "
        "already, but for Show reset leads",
        examples=[0],
    )
    leads_in_hubspot: int = Field(
        description="Their leads sent to HubSpot: they stay, in the lists and in HubSpot",
        examples=[2],
    )


class RunsDeleted(RunDeletePreview):
    """What a Delete of runs did. Its Undo sends `run_ids` and `deleted_at` back."""

    deleted_at: datetime | None = Field(
        description="The Delete's moment, on each run and lead it moved. Empty when every run was "
        "deleted before, so nothing changed."
    )
    run_ids: list[UUID] = Field(description="The runs this Delete moved")


class RunsRestored(OutModel):
    """What an Undo or an admin's Restore brought back from the recycle bin."""

    runs: int = Field(description="Runs back in the lists", examples=[1])
    leads: int = Field(
        description="Their leads back in the lists: the ones that run's Delete moved",
        examples=[14],
    )
