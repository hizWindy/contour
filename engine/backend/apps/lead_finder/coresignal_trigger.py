"""Core Signal as a trigger: growing companies for a discovery run (PLAN-V30 T2-2, choice 14).

Off unless `trigger_sources` in criteria.yaml lists `core_signal` (it doesn't). The rules then need
`size.growth_sources` to list it too, so the research shows the numbers. Without the Core Signal
key the run goes on with the web, and its feed says so once (`NO_KEY`).

For one discovery run, before its web searches (`steps/graph.plan`):

1. **A free search** (`search_query`): companies with their head office or an office in the run's
   places (in Australia, for the all-of-Australia choice), a headcount in the size range
   (`headcount_band`), in a priority sector's industries and in none the exclusions leave out
   (`core_signal` in queries.yaml). Its words and numbers come from the rules and the run's places
   only, never from a web page or HubSpot, so Core Signal never gets a HubSpot company's name or
   website. With `growth_filter` on, it also asks for the growth marks, best first (TBC: T1-4
   finds out whether a search can filter on growth).
2. **The top few are read**, in the search's order (`plan_reads`). Free first: a company read in
   the last `coresignal_details_fresh_days`, or this month, is read again from its snapshot; one an
   older snapshot shows is a HubSpot company (the privacy rule's test, core/coresignal/privacy.py:
   the snapshot keeps a HubSpot id, as a tracking read does, or its website is in our HubSpot
   copy), a lead from the last `memory_fresh_days` or a lead seen past the lead stage is skipped,
   unread. A company with no older snapshot can't be known before its read. The others
   are paid for: Collect by Core Signal's own id (14 credits), purpose `trigger`, with the run's id,
   at most `coresignal_trigger_reads_per_run` (10, TBC, A2), from the run's Core Signal credits
   (`coresignal_max_credits_per_run`) and the month's budget (the client's own check). Each paid
   read is kept as the company's snapshot for the month (`save_snapshot`). A failed read stops
   the reads; one that may have been charged (a timeout, a 5xx, or a connection lost after it was
   sent) keeps its credits in the run's meter, as the research's read does (PLAN-V30's review).
3. **Every read is checked for growth**: its numbers must meet `size.growth_numbers` (TBC with
   Levi), the card's own test (`coresignal_company.record_grows`). A read that doesn't is left
   out, and counted.
4. **Known companies are left out before research, by website**: a lead from the last
   `memory_fresh_days`, and one a lead from the last `triggers.recent_months` showed past the lead
   stage (`scoring.is_past_stage`). One our HubSpot copy has is left out by the run's choice
   (`steps/choose.py`), by its website, as in every Find new leads run. A read with no usable name
   or website is left out too: the HubSpot check needs the website.
5. **Each one left is a company found** (`steps.discover.Found`), with its growth sign proven: its
   link is Core Signal's page (`SOURCE_URL`), its words "Found by Core Signal: ...", its date the
   Melbourne day it was read (`read_day`, the day the card shows). The merge, the choice and the
   research treat it like any company found, and
   the research adds its sign, confirmed (`coresignal_company.with_trigger_signs`).

The run's feed says "Found by Core Signal: 6", and how many were left out and why
(`feed_events`). A problem (the month's budget, a refused key, a slow answer) is one line in the
feed, and the run goes on with the web. Nothing here raises, except a cancel.

**Core Signal's search fields** are named once, below (`HQ_CITY` and the rest). They are guesses
until T1-4 runs with the trial key (TBC), like the read's fields in `core/coresignal/record.py`.
"""

import asyncio
import logging
import math
import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Final, Literal

from pydantic import BaseModel, TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.context import CreditMeter
from apps.lead_finder.coresignal_company import (
    SOURCE,
    SOURCE_URL,
    build_details,
    domain_of,
    read_day,
    record_grows,
    record_words,
    save_details,
)
from apps.lead_finder.rules import LeadFinderRules
from apps.lead_finder.sanitize import clean_company_name, one_line
from apps.lead_finder.scoring import DAYS_PER_MONTH, Excluded, RuleCheck, city_of, is_past_stage
from apps.lead_finder.steps.discover import WHAT_HAPPENED_MAX, Found
from apps.lead_finder.tables import Lead
from core.config import Settings
from core.coresignal.client import CREDITS_PER_COMPANY, CoreSignal
from core.coresignal.errors import CoreSignalError
from core.coresignal.growth import GrowthSnapshot, save_snapshot
from core.coresignal.ledger import month_of
from core.coresignal.models import CompanyGrowth
from core.coresignal.privacy import hubspot_domains, is_hubspot_company
from core.coresignal.record import GrowthRecord
from core.runs.schemas import CompanySkippedData, RunProblemData

log = logging.getLogger(__name__)

TRIGGER_SLICE: Final = "core_signal"  # the slice id of a company Core Signal found
SEARCH_IDS: Final = 200  # the most ids the search keeps: enough to walk past the free ones
STEP_SECONDS: Final = 120.0  # the whole trigger, so a slow Core Signal can't hold a run for long
COUNTRY: Final = "Australia"

# --- Core Signal's search fields (TBC: T1-4 checks each name with the trial key) ----------------
HQ_CITY: Final = "hq_city"
HQ_COUNTRY: Final = "hq_country"
OFFICES: Final = "company_locations_full"  # a nested list of offices (TBC)
OFFICE_CITY: Final = "company_locations_full.city"
OFFICE_COUNTRY: Final = "company_locations_full.country"
HEADCOUNT: Final = "employees_count"
INDUSTRY: Final = "industry"
HEADCOUNT_CHANGE_PCT: Final = "employees_count_change.change_yearly_percentage"
JOB_ADS: Final = "active_job_postings_count"

# --- Words for the run's feed ---------------------------------------------------------------------
NO_KEY: Final = "Core Signal isn't connected yet, so it found no companies for this run."
COULD_NOT: Final = "Core Signal's companies couldn't be read for this run."
NO_GROWTH: Final = "no growth in Core Signal's numbers"
IN_HUBSPOT: Final = "found by Core Signal, but already in HubSpot (not read)"
PAST_STAGE: Final = "found by Core Signal, but a saved lead shows it past the lead stage"
NOT_USABLE: Final = "Core Signal's record has no usable name or website"

Action = Literal["reuse", "read", "in_hubspot", "known", "past_stage"]
LeadReason = Literal["known", "past_stage"]


def trigger_on(rules: LeadFinderRules) -> bool:
    """Whether the rules list Core Signal as a trigger (`trigger_sources`)."""
    return SOURCE in rules.criteria.trigger_sources


def found_words(count: int) -> str:
    """The run feed's line, like "Found by Core Signal: 6" (PLAN-V30's words on screen)."""
    return f"Found by Core Signal: {count}"


def companies(count: int) -> str:
    return f"{count} {'company' if count == 1 else 'companies'}"


def known_words(days: int) -> str:
    return f"found by Core Signal, but already a lead from the last {days} days"


# --- The search (pure) ---------------------------------------------------------------------------


def headcount_band(rules: LeadFinderRules) -> tuple[int, int]:
    """Core Signal's headcount for the rules' size range: `staff_min` to `staff_max`, divided by
    `size.linkedin_staff_multiplier`, because Core Signal counts the people a professional network
    lists at the company, like LinkedIn: about half its real staff. 50 to 600 staff is 25 to 300.
    The count is the whole company's, so a big company with a mid-size office in the city is left
    out (TBC with Levi)."""
    size = rules.criteria.size
    ratio = size.linkedin_staff_multiplier
    return math.ceil(size.staff_min / ratio), math.floor(size.staff_max / ratio)


def _phrase(name: str, value: str) -> dict[str, Any]:
    return {"match_phrase": {name: value}}


def _any(clauses: Sequence[dict[str, Any]]) -> dict[str, Any]:
    return {"bool": {"should": list(clauses), "minimum_should_match": 1}}


def _office(name: str, value: str) -> dict[str, Any]:
    return {"nested": {"path": OFFICES, "query": _phrase(name, value)}}


def search_query(
    rules: LeadFinderRules, places: Sequence[str], *, national: bool
) -> dict[str, Any]:
    """The free search's Elasticsearch query, from the rules and the run's places only: the head
    office or an office in one of `places` (in Australia, when `national`), a headcount in the size
    range, one of the priority sectors' industries, and none of the industries the exclusions
    leave out. With `growth_filter` on, also the growth marks, best first."""
    search = rules.queries.core_signal
    if national:
        where = [_phrase(HQ_COUNTRY, COUNTRY), _office(OFFICE_COUNTRY, COUNTRY)]
    else:
        where = [
            clause
            for city in places
            for clause in (_phrase(HQ_CITY, city), _office(OFFICE_CITY, city))
        ]
    low, high = headcount_band(rules)
    industries = [_phrase(INDUSTRY, name) for names in search.sectors.values() for name in names]
    filters: list[dict[str, Any]] = [
        _any(where),
        {"range": {HEADCOUNT: {"gte": low, "lte": high}}},
        _any(industries),
    ]
    query: dict[str, Any] = {}
    if search.growth_filter:
        marks = rules.criteria.size.growth_numbers
        filters.append(
            _any(
                [
                    {"range": {HEADCOUNT_CHANGE_PCT: {"gte": marks.headcount_change_pct}}},
                    {"range": {JOB_ADS: {"gte": marks.open_jobs}}},
                ]
            )
        )
        query["sort"] = [{HEADCOUNT_CHANGE_PCT: {"order": "desc"}}]
    must_not = [_phrase(INDUSTRY, name) for name in search.left_out]
    query["query"] = {"bool": {"filter": filters, "must_not": must_not}}
    return query


# --- Which companies to read (pure) -----------------------------------------------------------


def is_fresh(snapshot: GrowthSnapshot, now: datetime, fresh_days: int) -> bool:
    """A snapshot read this Melbourne month, or in the last `fresh_days`: it is used again, free."""
    return snapshot.month >= month_of(now).first or snapshot.read_at >= now - timedelta(
        days=fresh_days
    )


def plan_reads(
    ids: Sequence[int],
    snapshots: Mapping[int, GrowthSnapshot],
    leads: Mapping[str, LeadReason],
    *,
    now: datetime,
    fresh_days: int,
    reads: int,
    hubspot: Mapping[str, str] | None = None,
) -> list[tuple[int, Action]]:
    """What to do with each id the search found, in its order: `reuse` a fresh snapshot (free),
    skip one an older snapshot shows is in HubSpot or a known lead (free), or `read` it (paid),
    at most `reads` times. After the last paid read only free snapshots are used.

    In HubSpot is the privacy rule's test (core/coresignal/privacy.py): the snapshot keeps a
    HubSpot id, or its website is in `hubspot` (domain -> HubSpot id, from our copy). Such a
    company is never read, whatever `coresignal_hubspot_ok` says: the trigger looks for new
    companies, so it never sends one it knows HubSpot has."""
    in_copy = hubspot or {}
    planned: list[tuple[int, Action]] = []
    paid = 0
    for company_id in dict.fromkeys(ids):
        snapshot = snapshots.get(company_id)
        if snapshot is not None and is_fresh(snapshot, now, fresh_days):
            planned.append((company_id, "reuse"))
            continue
        if paid >= reads:
            continue
        if snapshot is not None and is_hubspot_company(
            from_hubspot=False,
            hubspot_id=snapshot.hubspot_company_id or in_copy.get(snapshot.domain),
        ):
            planned.append((company_id, "in_hubspot"))
            continue
        reason = leads.get(snapshot.domain) if snapshot is not None else None
        if reason is not None:
            planned.append((company_id, reason))
            continue
        paid += 1
        planned.append((company_id, "read"))
    return planned


def city_for(
    record: GrowthRecord, places: Sequence[str], rules: LeadFinderRules, *, national: bool
) -> str | None:
    """The run's place the company is in: its head office's, else its first office's there. A run
    of one place that its record doesn't show keeps that place (the search asked for it); else
    None, and the research finds the city."""
    for text in (record.hq_city, *(office.city for office in record.offices)):
        metro = city_of(text, rules) if text else None
        if metro is not None and metro in places:
            return metro
    if not national and len(places) == 1:
        return places[0]
    return None


def found_of(
    record: GrowthRecord,
    name: str,
    domain: str,
    read_at: datetime,
    places: Sequence[str],
    rules: LeadFinderRules,
    *,
    national: bool,
) -> Found:
    """A company Core Signal found, like one a web search found: its growth sign, its words
    "Found by Core Signal: ...", Core Signal's page as its link, and the day it was read (the same
    day the card's sign from the same read has, so the research never adds it twice)."""
    day = read_day(read_at)
    return Found(
        name=name,
        website=domain,
        city=city_for(record, places, rules, national=national),
        trigger_id=rules.criteria.size.growth_numbers.sign,
        what_happened=one_line(f"Found by {record_words(record, rules)}", WHAT_HAPPENED_MAX),
        date=day,
        url=SOURCE_URL,
        published=day,
        slice_id=TRIGGER_SLICE,
    )


# --- What our copy knows already --------------------------------------------------------------


async def snapshots_by_id(session: AsyncSession, ids: Collection[int]) -> dict[int, GrowthSnapshot]:
    """Each Core Signal id's newest snapshot. Free. A row that no longer fits is skipped."""
    if not ids:
        return {}
    rows = await session.scalars(
        select(CompanyGrowth)
        .where(CompanyGrowth.coresignal_id.in_(sorted(set(ids))))
        .ext(distinct_on(CompanyGrowth.coresignal_id))
        .order_by(
            CompanyGrowth.coresignal_id, CompanyGrowth.month.desc(), CompanyGrowth.read_at.desc()
        )
    )
    found: dict[int, GrowthSnapshot] = {}
    for row in rows:
        if row.coresignal_id is None:
            continue
        try:
            found[row.coresignal_id] = GrowthSnapshot(
                domain=row.domain,
                month=row.month,
                coresignal_id=row.coresignal_id,
                hubspot_company_id=row.hubspot_company_id,
                purpose=row.purpose,
                read_at=row.read_at,
                record=GrowthRecord.model_validate(row.record),
            )
        except ValidationError:
            continue
    return found


_CHECKS: TypeAdapter[list[RuleCheck]] = TypeAdapter(list[RuleCheck])
_CARD: Any = Lead.card  # `Mapped[dict]`, but here it is indexed like JSON


def seen_past_stage(checks: Any, excluded: Any) -> bool:
    """A saved card the rules left out, or held at Watch, as past the lead stage. A card this code
    can't read says no."""
    try:
        return is_past_stage(
            _CHECKS.validate_python(checks or []),
            Excluded.model_validate(excluded) if excluded else None,
        )
    except ValidationError:
        return False


async def lead_reasons(
    session: AsyncSession,
    domains: Collection[str],
    now: datetime,
    settings: Settings,
    rules: LeadFinderRules,
) -> dict[str, LeadReason]:
    """By website: `past_stage` for a lead from the last `triggers.recent_months` that the rules
    left out or held at Watch as past the lead stage, else `known` for a lead from the last
    `memory_fresh_days`. Test leads never count. Free."""
    if not domains:
        return {}
    past_since = now - timedelta(days=round(rules.criteria.triggers.recent_months * DAYS_PER_MONTH))
    fresh_since = now - timedelta(days=settings.memory_fresh_days)
    rows = (
        await session.execute(
            select(Lead.domain, Lead.created_at, _CARD["checks"], _CARD["excluded"]).where(
                Lead.domain.in_(sorted(set(domains))),
                Lead.is_test.is_(False),
                Lead.created_at >= min(past_since, fresh_since),
            )
        )
    ).all()
    found: dict[str, LeadReason] = {}
    for domain, created, checks, excluded in rows:
        if created >= past_since and seen_past_stage(checks, excluded):
            found[domain] = "past_stage"
        elif created >= fresh_since:
            found.setdefault(domain, "known")
    return found


# --- The trigger ------------------------------------------------------------------------------


@dataclass
class _Growing:
    """A read whose numbers met the marks, before the leads are checked."""

    record: GrowthRecord
    name: str
    domain: str
    read_at: datetime


@dataclass
class TriggerResult:
    """What the trigger did for one run. `found` are the companies it found; the counts say what
    it left out and why; `problem` is one plain line when it stopped early or couldn't run."""

    found: list[Found] = field(default_factory=list)
    searched: bool = False  # the search answered
    read: int = 0  # paid reads
    reused: int = 0  # read again from a snapshot, free
    no_growth: int = 0
    in_hubspot: int = 0  # skipped unread: an older snapshot shows a HubSpot company
    known: int = 0  # a lead from the last `memory_fresh_days`
    past_stage: int = 0  # a lead showed it past the lead stage
    not_usable: int = 0  # no usable name or website
    problem: str | None = None


def stopped_words(title: str, read: int) -> str:
    return f"{title}. Core Signal stopped reading after {companies(read)}."


async def find_growing(
    client: CoreSignal,
    factory: async_sessionmaker[AsyncSession],
    rules: LeadFinderRules,
    settings: Settings,
    places: Sequence[str],
    credits: CreditMeter,
    now: datetime,
    *,
    national: bool = False,
    run_id: uuid.UUID | None = None,
) -> TriggerResult:
    """The growing companies Core Signal finds for a run in `places` (the module text). `credits`
    is the run's Core Signal meter, shared with its research. Never raises, except a cancel."""
    result = TriggerResult()
    growing: list[_Growing] = []
    try:
        async with asyncio.timeout(STEP_SECONDS):
            await _search_and_read(
                client,
                factory,
                rules,
                settings,
                places,
                credits,
                now,
                national,
                run_id,
                result,
                growing,
            )
    except TimeoutError:
        result.problem = result.problem or stopped_words("Core Signal took too long", result.read)
    except Exception as error:  # a bug here must not stop a run: the web still finds companies
        log.warning("coresignal_trigger_failed", extra={"reason": type(error).__name__})
        result.problem = result.problem or COULD_NOT
    await _left_after_leads(factory, rules, settings, places, now, national, growing, result)
    log.info(
        "coresignal_trigger_done",
        extra={
            "found": len(result.found),
            "read": result.read,
            "reused": result.reused,
            "no_growth": result.no_growth,
            "in_hubspot": result.in_hubspot,
            "known": result.known,
            "past_stage": result.past_stage,
        },
    )
    return result


async def _search_and_read(
    client: CoreSignal,
    factory: async_sessionmaker[AsyncSession],
    rules: LeadFinderRules,
    settings: Settings,
    places: Sequence[str],
    credits: CreditMeter,
    now: datetime,
    national: bool,
    run_id: uuid.UUID | None,
    result: TriggerResult,
    growing: list[_Growing],
) -> None:
    try:
        ids = await client.search_companies_dsl(
            search_query(rules, places, national=national),
            purpose="trigger",
            run_id=run_id,
            limit=SEARCH_IDS,
        )
    except CoreSignalError as error:
        result.problem = f"{error.title}. Its search found no companies for this run."
        return
    result.searched = True
    async with factory() as session:
        snapshots = await snapshots_by_id(session, ids)
        domains = {snapshot.domain for snapshot in snapshots.values()}
        leads = await lead_reasons(session, domains, now, settings, rules)
        in_copy = await hubspot_domains(session, domains)  # the privacy rule's own test
    plan = plan_reads(
        ids,
        snapshots,
        leads,
        now=now,
        fresh_days=settings.coresignal_details_fresh_days,
        reads=settings.coresignal_trigger_reads_per_run,
        hubspot=in_copy,
    )
    paying = True
    for company_id, action in plan:
        if action == "in_hubspot":
            result.in_hubspot += 1
        elif action == "known":
            result.known += 1
        elif action == "past_stage":
            result.past_stage += 1
        elif action == "reuse":
            snapshot = snapshots[company_id]
            result.reused += 1
            _check(snapshot.record, snapshot.domain, snapshot.read_at, rules, result, growing)
        elif paying:
            paying = await _read(
                client, factory, rules, company_id, credits, now, run_id, result, growing
            )


async def _read(
    client: CoreSignal,
    factory: async_sessionmaker[AsyncSession],
    rules: LeadFinderRules,
    company_id: int,
    credits: CreditMeter,
    now: datetime,
    run_id: uuid.UUID | None,
    result: TriggerResult,
    growing: list[_Growing],
) -> bool:
    """One paid read, kept as the month's snapshot, then checked for growth. False when the reads
    must stop: the run's credits, the month's budget or Core Signal itself said so.

    A failed read that may have been charged (`CoreSignalError.maybe_charged`: a timeout, a 5xx or
    a connection lost after it was sent) keeps its credits in the run's meter, as the research's
    read does, so a run never goes past `coresignal_max_credits_per_run` (PLAN-V30's review, TBC
    until T1-4 shows what Core Signal charges). Any other failure wasn't charged: they go back."""
    if not credits.take(CREDITS_PER_COMPANY):
        result.problem = (
            f"This run has used its {credits.limit:,} Core Signal credits, so Core Signal "
            f"stopped reading after {companies(result.read)}."
        )
        return False
    try:
        record = await client.company_by_id(company_id, purpose="trigger", run_id=run_id)
    except CoreSignalError as error:
        if not error.maybe_charged:
            credits.give_back(CREDITS_PER_COMPANY)  # refused before any charge: nothing charged
        result.problem = stopped_words(error.title, result.read)
        return False
    if record is None:
        credits.give_back(CREDITS_PER_COMPANY)  # Core Signal doesn't know it: not charged
        return True
    result.read += 1
    domain = domain_of(record.website)
    if domain is not None:
        await _keep(factory, domain, record, now)
    _check(record, domain, now, rules, result, growing)
    return True


async def _keep(
    factory: async_sessionmaker[AsyncSession], domain: str, record: GrowthRecord, now: datetime
) -> None:
    """The read as the company's snapshot for the month, and as the research's saved copy with
    the company's own details (PLAN-V34 T5-1: a snapshot keeps numbers only, so the research
    that follows finds them there). A failure here is logged: the run still has the numbers that
    were paid for."""
    try:
        async with factory() as session:
            await save_snapshot(
                session, domain=domain, record=record, purpose="trigger", read_at=now
            )
            await save_details(session, build_details(record, domain, now))
            await session.commit()
    except Exception as error:
        log.warning("coresignal_trigger_snapshot_failed", extra={"reason": type(error).__name__})


def _check(
    record: GrowthRecord,
    domain: str | None,
    read_at: datetime,
    rules: LeadFinderRules,
    result: TriggerResult,
    growing: list[_Growing],
) -> None:
    """Keeps a read whose numbers meet the marks, with a usable name and website."""
    name = clean_company_name(record.name)
    if name is None or domain is None:
        result.not_usable += 1
    elif not record_grows(record, rules):
        result.no_growth += 1
    else:
        growing.append(_Growing(record, name, domain, read_at))


async def _left_after_leads(
    factory: async_sessionmaker[AsyncSession],
    rules: LeadFinderRules,
    settings: Settings,
    places: Sequence[str],
    now: datetime,
    national: bool,
    growing: list[_Growing],
    result: TriggerResult,
) -> None:
    """The growing companies that are no known lead become the companies found, each once."""
    if not growing:
        return
    try:
        async with factory() as session:
            reasons = await lead_reasons(
                session, {item.domain for item in growing}, now, settings, rules
            )
    except Exception as error:  # the choice still leaves out a fresh or decided lead
        log.warning("coresignal_trigger_leads_unread", extra={"reason": type(error).__name__})
        reasons = {}
    seen: set[str] = set()
    for item in growing:
        if item.domain in seen:
            continue
        seen.add(item.domain)
        reason = reasons.get(item.domain)
        if reason == "past_stage":
            result.past_stage += 1
        elif reason == "known":
            result.known += 1
        else:
            result.found.append(
                found_of(
                    item.record,
                    item.name,
                    item.domain,
                    item.read_at,
                    places,
                    rules,
                    national=national,
                )
            )


# --- The run's feed -------------------------------------------------------------------------


def feed_events(result: TriggerResult, settings: Settings) -> list[BaseModel]:
    """What the run's feed says, in order: the problem, if any; "Found by Core Signal: 6" once the
    search answered; then one line for each reason a company was left out, with its count."""
    events: list[BaseModel] = []
    if result.problem is not None:
        events.append(RunProblemData(message=result.problem))
    if result.searched:
        events.append(RunProblemData(message=found_words(len(result.found))))
    for count, reason in (
        (result.no_growth, NO_GROWTH),
        (result.in_hubspot, IN_HUBSPOT),
        (result.known, known_words(settings.memory_fresh_days)),
        (result.past_stage, PAST_STAGE),
        (result.not_usable, NOT_USABLE),
    ):
        if count:
            events.append(CompanySkippedData(name=companies(count), reason=reason, count=count))
    return events


def skipped_of(events: Sequence[BaseModel]) -> int:
    """How many companies the feed's lines left out, for the run's `skipped` count."""
    return sum(event.count or 0 for event in events if isinstance(event, CompanySkippedData))
