"""What the Research routes take and send (PLAN-V29 T3-2, choices 18, 19 and 21).

A report's body is core's `CompanyReport` (`core/company_leads.py`): the facts with their sources,
the signs, the result, tier and score, Why now and the findings. The rows here say who and when.

One report's answer (`ReportOut`) also has its page's side panel (PLAN-V32 choice 27), worked out
when it is read, free, from our HubSpot copy and saved growth numbers: who to call
(`WhoToCall`), the company in HubSpot (`ReportHubSpot`) and its Growth part.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from apps.companies.assistant_schemas import (
    RESEARCH_CITY_MAX_CHARS,
    RESEARCH_NAME_MAX_CHARS,
    ResearchFact,
)
from apps.companies.research.models import HUBSPOT_ID_CHARS
from apps.companies.schemas import Out
from core.api.models import SafeText, no_default_in_types, optional_in_types
from core.company_leads import CompanyReport
from core.coresignal.growth import GrowthPart

ReportStatus = Literal["running", "done", "failed"]
ResearchStyle = Literal["standard", "deep"]
ReportWho = Literal["all", "mine", "team"]
# Who to call's HubSpot mark (PLAN-V32 choice 27): the person is one of the company's HubSpot
# contacts, isn't, two or more of them have the name, or it is a job title with no name.
HubSpotMark = Literal["in_hubspot", "not_in_hubspot", "two_or_more", "no_name"]
WEBSITE_MAX_CHARS = 300


class ResearchStartIn(BaseModel):
    """A company to research: a name, plus a city or a website if known, or a HubSpot company
    picked from our copy."""

    model_config = ConfigDict(extra="forbid")

    company: SafeText = Field(
        min_length=1,
        max_length=RESEARCH_NAME_MAX_CHARS,
        description="The company's name: 2 to 80 characters and at most 8 words, letters, digits, "
        "spaces and & ' . , - ( ) / (422 `research_name` otherwise). For a HubSpot company picked "
        "from our copy (`hubspot_id`), the report has our copy's name, and this name is the one "
        "researched while HubSpot names may not go to Claude (with them allowed, our copy's)",
        examples=["Northwind"],
    )
    city: SafeText | None = Field(
        None,
        max_length=RESEARCH_CITY_MAX_CHARS,
        description="The city of the office, if known, like Melbourne",
        examples=["Melbourne"],
    )
    website: SafeText | None = Field(
        None,
        max_length=WEBSITE_MAX_CHARS,
        description="The company's website, if known, like northwind.com.au. It goes in the "
        "report's key (HubSpot id, else domain, else name and city); the research finds the "
        "website for itself",
        examples=["northwind.com.au"],
    )
    hubspot_id: str | None = Field(
        None,
        pattern=rf"^[0-9]{{1,{HUBSPOT_ID_CHARS}}}$",
        description="The HubSpot company it is, when picked from our copy (404 "
        "`company_not_found` when our copy doesn't have it)",
        examples=["301"],
    )


class ReportRow(Out):
    """One research of a company, as lists show it."""

    id: uuid.UUID
    company: str = Field(description="The company as it was researched", examples=["Northwind"])
    city: str | None = Field(description="The city asked for, if any")
    domain: str | None = Field(description="Its website's domain, when known")
    hubspot_id: str | None = Field(description="The HubSpot company it is, when known")
    status: ReportStatus = Field(
        description="running: the research is going. done: the report is ready. failed: it "
        "ended without one, and `error` says why"
    )
    style: ResearchStyle = Field(description="The research style it ran with")
    result: str | None = Field(
        description="pass, director_review, watch or drop, once done", examples=["pass"]
    )
    tier: str | None = Field(description="A, B, C or discard, once done", examples=["B"])
    score: int | None = Field(description="0 to 100, once done")
    cost_usd: Decimal = Field(description="What its run cost, in US dollars")
    error: str | None = Field(description="Why it ended without a report, in plain words")
    started_by: str | None = Field(
        description="Who started it, by name. Empty with sign-in off, or for an account gone"
    )
    mine: bool = Field(description="The signed-in person started it")
    fresh: bool = Field(
        description="Done, and younger than the reuse days: it opens at once, with Research again"
    )
    run_id: uuid.UUID | None = Field(description="Its run of one company, while it is kept")
    created_at: datetime
    finished_at: datetime | None


class WhoToCall(Out):
    """One person to call (PLAN-V32 choice 27): a leader a public page named, or a job title to
    ask for, with the HubSpot mark for a person with the Companies tick."""

    name: str | None = Field(
        description="The person's full name, as a public page wrote it. Empty for a job title "
        "with no name",
        examples=["Dana Reid"],
    )
    title: str = Field(
        description="Their job title, or the job title to ask for", examples=["Head of Property"]
    )
    source_url: str | None = Field(
        description="The public page that names them. Empty for a job title"
    )
    hubspot_mark: HubSpotMark | None = Field(
        description="in_hubspot: one of the company's own HubSpot contacts has this full name, as "
        "whole words (like a call note's match). not_in_hubspot: none has, or the company isn't "
        "in HubSpot. two_or_more: two or more have it, so no link. no_name: a job title with no "
        "name. Empty for a person without the Companies tick, and for a HubSpot company while "
        "our copy has no contacts or calls at all (it can't tell yet)"
    )
    hubspot_matches: int = Field(
        description="How many of the company's HubSpot contacts have this name: 1 with "
        "in_hubspot, 2 or more with two_or_more, else 0"
    )
    hubspot_url: str | None = Field(
        description="With in_hubspot: the contact's HubSpot page. Empty otherwise"
    )
    last_call_at: datetime | None = Field(
        description="With in_hubspot: when the contact was last called, from our HubSpot copy. "
        "Empty when they never were, and with any other mark"
    )
    last_call_outcome: str | None = Field(
        description="With a last call: how it went, in HubSpot's words, like No answer or "
        "Connected. Empty when HubSpot has none",
        examples=["No answer"],
    )


class ReportHubSpot(Out):
    """The report's company in our HubSpot copy (PLAN-V32 choice 27)."""

    owner: str | None = Field(description="Its owner in HubSpot, by name. Empty: none")
    last_contacted: date | None = Field(
        description="The last day Contour was in touch, as HubSpot's Last contacted says it"
    )
    open_deals: int = Field(
        description="Its active deals, counted as the Deals tab counts them: in a stage HubSpot "
        "doesn't mark closed"
    )
    hubspot_url: str | None = Field(
        description="Its HubSpot page. The website hides the link for a person with no HubSpot user"
    )


class ReportOut(ReportRow):
    """One research, with its report once done, and the report page's side panel."""

    # The side panel came in PLAN-V32: the API always sends it; the website's types leave it
    # optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("who_to_call", "hubspot", "growth"),
    )

    report: CompanyReport | None = Field(description="The report. Empty until it is done")
    who_to_call: list[WhoToCall] = Field(
        default_factory=list,
        description="Who to call, best first, at most 3: the report's leaders, then the job "
        "titles to ask for that no leader holds. Empty until the report is done, and for a "
        "report made before PLAN-V32",
        json_schema_extra=no_default_in_types,
    )
    hubspot: ReportHubSpot | None = Field(
        None,
        description="The company in our HubSpot copy: its owner, last contact, open deals and "
        "link. Empty when it isn't in HubSpot, until the report is done, and for a person "
        "without the Companies tick",
        json_schema_extra=no_default_in_types,
    )
    growth: GrowthPart | None = Field(
        None,
        description="The company's Growth part, as the company page has it: its newest saved "
        "Core Signal numbers, by the report's website (else our HubSpot copy's) and HubSpot id, "
        "read free. Empty until the report is done",
        json_schema_extra=no_default_in_types,
    )


class ReportListRow(ReportRow):
    """One company in the list (PLAN-V36 T4-2): its newest research, and its earlier tries."""

    # Came in PLAN-V36: the API always sends them; the website's types leave them optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("tries", "earlier"),
    )

    tries: int = Field(
        1,
        description="How many times the list has this company researched, this one included: a "
        "retry after one that didn't finish, a Research again, or another person's",
        json_schema_extra=no_default_in_types,
    )
    earlier: list[ReportRow] = Field(
        default_factory=list,
        description="Its earlier tries, newest first, at most 10. Empty for a company researched "
        "once",
        json_schema_extra=no_default_in_types,
    )


class ReportPage(Out):
    """A page of companies, newest research first: one row a company (PLAN-V36 T4-2)."""

    total: int = Field(description="How many companies, not tries")
    items: list[ReportListRow]
    who: ReportWho = Field(description="The filter used: all, mine or team")
    empty_reason: str | None = Field(
        description="Why Mine or My team can't pick anything out, in plain words. Empty when it "
        "can, and always for All"
    )


class CurrentReport(Out):
    """What we already have on one company, free: what we know of it, its current report, a
    research going now, and what a new one costs."""

    # `known` came in PLAN-V29 T3-4: the API always sends it; the website's types leave it optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("known"),
    )

    known: list[ResearchFact] = Field(
        default_factory=list,
        description="What we already know, free, as the Assistant's research card says it, in "
        "order: HubSpot's view from our copy (new, in HubSpot, an open deal, a dissolved deal, "
        "quiet or a maybe, with the day it was last worked), then, only for people with a Lead "
        "Finder tick, its lead card from the last 30 days and Property Daily's (or Arealytics') "
        "lease end and size from our copy, each with its day and source",
        json_schema_extra=no_default_in_types,
    )
    report: ReportRow | None = Field(
        description="Its current report: the newest finished one. Empty: none yet"
    )
    fresh: bool = Field(description="The current report is younger than `reuse_days`")
    running: ReportRow | None = Field(
        description="A research of it going now. Starting another gives this one back"
    )
    reuse_days: int = Field(description="How many days a report opens at once")
    cost_usd: Decimal = Field(
        description="About what a new research costs: past research, else the plan's US$0.40"
    )
    question: str = Field(
        description="The one question before a research, because it spends money",
        examples=["Research Northwind? About US$0.40."],
    )


class ResearchStarted(Out):
    """A research that started, or the one already going for the company."""

    report: ReportRow
    started: bool = Field(
        description="true: this request started it (a repeat with the same Idempotency-Key "
        "says true again). false: a research of this company was already going, so this is it"
    )
