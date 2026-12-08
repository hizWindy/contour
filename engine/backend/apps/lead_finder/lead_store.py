"""The lead store: everything that reads or changes the leads table for the website.

Reading: the filtered, sorted, paged list; the facets (what each filter offers, with counts);
the map pins; the CSV export; the marks' counts (`mark_counts`: Would call, Wouldn't call and not
marked, PLAN-V29 T1-4); and one lead with its older researches.
Changing: what a person does to a lead (`patch_lead`): status, note, and the mark, Would call or
Wouldn't call with a reason (the card's thumbs up or down before PLAN-V29). A change to the
outcome is also saved to memory as ONE `lead_outcome` item per lead, so later research can learn
from it. A Reset (PLAN-V34 T1-2) makes a run's untouched leads test leads, and its Undo and Restore
bring them back (`reset_counts`, `mark_reset`, `unmark_reset`). A Delete (PLAN-V34 T1-3) moves
leads to the recycle bin, alone or with their run, and its Undo and an admin's Restore bring them
back (`lead_states`, `mark_deleted`, `unmark_deleted`, `run_lead_counts`, `mark_run_deleted`,
`unmark_run_deleted`).

The filters are shared by the list, the facets, the export, the map and the marks' counts.
`lead_conditions` turns them into SQL. Facets call it once for each filter with that filter left
out ("skip"), so a count shows what choosing a value WOULD give. A deleted lead is left out of all
of them, and the list behaves as if it weren't there, unless `include_deleted` (an admin's Show
deleted). One lead read by its id (`get_detail`) still answers, with `deleted_at`: a link to its
card, from HubSpot or a toast, keeps working.

Pure helpers (no database): `csv_safe`, `render_csv`, `result_rank`, `reason_of`, `apply_patch`,
`outcome_of`, `count_marks`, `export_filename`. The functions that take a session are the only
ones that touch the database.
"""

import csv
import io
import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Final
from zoneinfo import ZoneInfo

from sqlalchemy import (
    ColumnElement,
    Date,
    and_,
    case,
    cast,
    delete,
    distinct,
    exists,
    func,
    or_,
    select,
    tuple_,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from apps.lead_finder.context import Origin
from apps.lead_finder.geo import CITY_CENTRES, approximate_point
from apps.lead_finder.research import APP, LeadCard
from apps.lead_finder.rules import Result, load_rules
from apps.lead_finder.sanitize import one_line, safe_http_url
from apps.lead_finder.schemas import (
    REJECT_REASON_LABELS,
    USEFUL_REASON_LABELS,
    CityGroupFilter,
    DateRange,
    FacetValue,
    HubSpotStatus,
    IntRange,
    LeadDetail,
    LeadFacets,
    LeadMarkCounts,
    LeadPage,
    LeadPatch,
    LeadProfile,
    LeadRow,
    LeadSort,
    LeadStatus,
    MapOut,
    MapPoint,
    MarkReasonCount,
    PreviousLead,
    ProfileSign,
    RejectReasonCount,
    RejectReasonCounts,
    RunFacet,
    SortOrder,
    TriggerFacet,
)
from apps.lead_finder.scoring import Confidence, TierFilter
from apps.lead_finder.tables import REJECT_REASONS, USEFUL_REASONS, Lead, Rival, of_run
from core.api.errors import Problem
from core.lead_words import why_in_words
from core.memory.embedder import Embedder
from core.memory.models import MemoryItem
from core.memory.service import Note, remember_many
from core.runs.models import Run

MELBOURNE: Final = "Australia/Melbourne"
EXPORT_MAX_ROWS: Final = 2000
MAP_MAX_POINTS: Final = 2000
INDUSTRY_FACET_MAX: Final = 50
RUN_FACET_MAX: Final = 50
PREVIOUS_LIMIT: Final = 10
REASON_MAX_CHARS: Final = 240
OUTCOME_KIND: Final = "lead_outcome"

# The order a person reads these in. A value that isn't listed goes last.
RESULT_ORDER: Final = ("pass", "director_review", "watch", "drop")
HUBSPOT_ORDER: Final = (
    "new",
    "quiet",
    "in_hubspot",
    "open_deal",
    "dissolved_deal",
    "possible_match",
)
STATUS_ORDER: Final = ("new", "watching", "rejected", "sent")
# Where the company came from: the HubSpot watchlist, found on the web, or typed by a person.
ORIGIN_ORDER: Final = ("hubspot", "web", "typed")

NOT_FOUND: Final = ("Lead not found", "Check the id. GET /lead-finder/leads lists them.")


# --- Filters ----------------------------------------------------------------------------------


@dataclass
class LeadFilters:
    """The filters that the list, the facets, the export and the map share.

    The API's own class (`api_leads.LeadFilters`) adds the query-string descriptions. This one
    is plain data, so the store never imports from the API.
    """

    result: list[Result] | None = None
    city: list[str] | None = None
    trigger: list[str] | None = None
    industry: list[str] | None = None
    industry_group: list[str] | None = None
    min_score: int | None = None
    office_m2_min: int | None = None
    office_m2_max: int | None = None
    hubspot_status: list[HubSpotStatus] | None = None
    status: list[LeadStatus] | None = None
    origin: list[Origin] | None = None
    run_id: uuid.UUID | None = None
    created_since: date | None = None
    created_until: date | None = None
    trigger_since: date | None = None
    q: str | None = None
    include_tests: bool = False
    latest: bool | None = None
    facts_missing: bool = False  # only leads whose answer form failed
    # PLAN-V16 T1-10 (the contract, part 3)
    tier: list[TierFilter] | None = None  # A, B, C, discard or none (no tier yet)
    confidence: list[Confidence] | None = None
    city_group: list[CityGroupFilter] | None = None  # priority, secondary, capital or regional
    has_property: bool | None = None  # a property tool has a record of the company
    excluded: bool | None = None  # true: only leads left out by an exclusion nobody overrode
    include_deleted: bool = False  # PLAN-V34 T1-3: an admin's Show deleted (the API checks who)


# The names a facet leaves out of its own count.
SKIP_RESULT: Final = "result"
SKIP_CITY: Final = "city"
SKIP_TRIGGER: Final = "trigger"
SKIP_INDUSTRY: Final = "industry"
SKIP_GROUP: Final = "industry_group"
SKIP_HUBSPOT: Final = "hubspot_status"
SKIP_STATUS: Final = "status"
SKIP_ORIGIN: Final = "origin"
SKIP_SCORE: Final = "score"
SKIP_M2: Final = "office_m2"
SKIP_CREATED: Final = "created"
SKIP_RUN: Final = "run"
SKIP_TIER: Final = "tier"


def result_rank(result: str) -> int:
    """Where a result sorts: pass first, then director review, watch and drop. Unknown last."""
    return RESULT_ORDER.index(result) if result in RESULT_ORDER else len(RESULT_ORDER)


RESULT_RANK = case(
    {name: rank for rank, name in enumerate(RESULT_ORDER)},
    value=Lead.result,
    else_=len(RESULT_ORDER),
)
# Tier A first. A lead with no tier yet (judged before PLAN-V16 T1-6) comes last.
TIER_ORDER: Final = ("A", "B", "C", "discard")
NO_TIER: Final = "none"  # the filter's word for a lead with no tier yet (PLAN-V21 T2-1)
TIER_FACET_ORDER: Final = (*TIER_ORDER, NO_TIER)
TIER_RANK = case(
    {name: rank for rank, name in enumerate(TIER_ORDER)},
    value=Lead.tier,
    else_=len(TIER_ORDER),
)
# A dict, so `sort` can only name a column listed here. Never build SQL from the text.
SORT_COLUMNS: dict[str, Any] = {
    "score": Lead.score,
    "created_at": Lead.created_at,
    "updated_at": Lead.updated_at,
    "company": func.lower(Lead.company),
    "city": Lead.city,
    "result": RESULT_RANK,
    "tier": TIER_RANK,
    "status": Lead.status,
    "hubspot_status": Lead.hubspot_status,
    "trigger_date": Lead.trigger_date,
    "office_m2": Lead.office_m2,
    "cost_usd": Lead.cost_usd,
}


def newest_only(filters: LeadFilters) -> bool:
    """Whether to show one row for each company. `latest` when it is given. Otherwise yes,
    unless a run is asked for: the leads of a run are all shown."""
    if filters.latest is not None:
        return filters.latest
    return filters.run_id is None


def _melbourne_day() -> ColumnElement[date]:
    """The day a lead was researched, read in Australia/Melbourne."""
    return cast(func.timezone(MELBOURNE, Lead.created_at), Date)


def _tier_condition(tiers: Collection[str]) -> ColumnElement[bool]:
    """The tiers asked for, where `none` is a lead with no tier yet (PLAN-V21 T2-1)."""
    named = [tier for tier in tiers if tier != NO_TIER]
    parts: list[ColumnElement[bool]] = []
    if named:
        parts.append(Lead.tier.in_(named))
    if NO_TIER in tiers:
        parts.append(Lead.tier.is_(None))
    return or_(*parts) if len(parts) > 1 else parts[0]


def lead_conditions(
    filters: LeadFilters, *, skip: Collection[str] = ()
) -> list[ColumnElement[bool]]:
    """The WHERE parts for the filters.

    `skip` names filters to leave out (the SKIP_* names above). A facet skips its own, so its
    counts show what choosing a value would give. Tests are left out unless `include_tests`,
    deleted leads unless `include_deleted`, and "one row per company" always applies: whether it
    does is decided by the filters as they were sent, even when `run_id` itself is skipped.
    """
    skipped = set(skip)
    where: list[ColumnElement[bool]] = []
    if filters.result and SKIP_RESULT not in skipped:
        where.append(Lead.result.in_(filters.result))
    if filters.city and SKIP_CITY not in skipped:
        where.append(Lead.city.in_(filters.city))
    if filters.trigger and SKIP_TRIGGER not in skipped:
        where.append(Lead.trigger_ids.overlap(filters.trigger))
    if filters.industry and SKIP_INDUSTRY not in skipped:
        where.append(Lead.industry.in_(filters.industry))
    if filters.industry_group and SKIP_GROUP not in skipped:
        where.append(Lead.industry_group.in_(filters.industry_group))
    if filters.min_score is not None and SKIP_SCORE not in skipped:
        where.append(Lead.score >= filters.min_score)
    if SKIP_M2 not in skipped:
        if filters.office_m2_min is not None:
            where.append(Lead.office_m2 >= filters.office_m2_min)
        if filters.office_m2_max is not None:
            where.append(Lead.office_m2 <= filters.office_m2_max)
    if filters.hubspot_status and SKIP_HUBSPOT not in skipped:
        where.append(Lead.hubspot_status.in_(filters.hubspot_status))
    if filters.status and SKIP_STATUS not in skipped:
        where.append(Lead.status.in_(filters.status))
    if filters.origin and SKIP_ORIGIN not in skipped:
        where.append(Lead.origin.in_(filters.origin))
    if filters.run_id is not None and SKIP_RUN not in skipped:
        where.append(of_run(filters.run_id))  # with the leads it linked to (PLAN-V36 choice 2)
    if SKIP_CREATED not in skipped:
        if filters.created_since is not None:
            where.append(_melbourne_day() >= filters.created_since)
        if filters.created_until is not None:
            where.append(_melbourne_day() <= filters.created_until)
    if filters.trigger_since is not None:
        where.append(Lead.trigger_date >= filters.trigger_since)
    if filters.q:
        where.append(Lead.company.icontains(filters.q, autoescape=True))
    if filters.facts_missing:
        where.append(_CARD["form_failed"].as_boolean().is_(True))
    if filters.tier and SKIP_TIER not in skipped:
        where.append(_tier_condition(filters.tier))
    if filters.confidence:
        where.append(Lead.confidence.in_(filters.confidence))
    if filters.city_group:
        groups = load_rules().criteria.cities.groups
        places = [place for group in filters.city_group for place in groups.get(group, [])]
        where.append(Lead.city.in_(places))
    if filters.has_property is not None:
        where.append(_HAS_PROPERTY if filters.has_property else ~_HAS_PROPERTY)
    if filters.excluded is not None:
        where.append(_IS_EXCLUDED if filters.excluded else ~_IS_EXCLUDED)
    tests = [] if filters.include_tests else [Lead.is_test.is_(False)]
    where += tests
    if not filters.include_deleted:
        where.append(Lead.deleted_at.is_(None))
    if newest_only(filters):
        # A test lead and a real lead with one company_key are two companies here, so each keeps
        # its own newest row (and `include_tests=true` doesn't let one hide the other). "Newest"
        # means newest of the company, whatever the other filters say, so it looks at every lead
        # of the company, not only at the ones that pass the filters.
        #
        # A deleted lead is counted apart the same way (PLAN-V34): the list is what it would be
        # without it, so deleting a company's newest lead shows its older one again, and an
        # admin's Show deleted adds the deleted rows without hiding any other row.
        #
        # "No newer lead of the same company" is one look-up in ix_leads_company_key for each
        # row. It replaced a ranking over the whole table (row_number), which cost about 20 ms in
        # every query with 10,000 leads, and again in each of the 12 facet counts (PLAN-V7 E1).
        # The same rows come out: the newest is the latest created_at, then the highest id.
        newer = aliased(Lead)
        where.append(
            ~exists().where(
                newer.company_key == Lead.company_key,
                newer.is_test == Lead.is_test,
                newer.deleted_at.is_(None) == Lead.deleted_at.is_(None),
                tuple_(newer.created_at, newer.id) > tuple_(Lead.created_at, Lead.id),
            )
        )
    return where


def lead_order(sort: LeadSort, order: SortOrder) -> list[Any]:
    """ORDER BY <column> <direction> NULLS LAST, id. The id makes pages stable when values tie."""
    column = SORT_COLUMNS[sort]
    if sort == "tier":  # best first is tier A, then the highest score (PLAN-V16 T1-10)
        best = order == "desc"
        score = Lead.score.desc() if best else Lead.score.asc()
        return [column.asc() if best else column.desc(), score.nulls_last(), Lead.id]
    direction = column.desc() if order == "desc" else column.asc()
    return [direction.nulls_last(), Lead.id]


# --- The list ---------------------------------------------------------------------------------

_ROW_COLUMNS: Final = (
    "id",
    "company",
    "city",
    "suburb",
    "result",
    "score",
    "score_checked",
    "tier",
    "confidence",
    "status",
    "hubspot_status",
    "trigger_id",
    "trigger_date",
    "office_m2",
    "office_m2_estimated",
    "staff_in_city",
    "industry",
    "industry_group",
    "contact_role",
    "run_id",
    "origin",
    "is_test",
    "reset_at",  # PLAN-V34 T1-2: "Show reset leads" labels them
    "deleted_at",  # PLAN-V34 T1-3: "Show deleted" labels them
    "useful",
    "useful_reason",  # PLAN-V29 T1-4: a Results row shows the mark and its reason
    "note",
    "cost_usd",
    "web_searches",
    "created_at",
    "updated_at",
)
_CARD: Any = Lead.card  # `Mapped[dict]`, but here it is indexed like JSON
# A property tool has a record of the company: the card's `property.records` has a first item
_HAS_PROPERTY: Any = _CARD[("property", "records", "0")].as_string().is_not(None)
# Left out by an exclusion that nobody overrode (PLAN-V16 T1-3)
_IS_EXCLUDED: Any = and_(
    _CARD[("excluded", "reason_id")].as_string().is_not(None),
    _CARD[("excluded", "overridden_by")].as_string().is_(None),
)


def trigger_labels() -> dict[str, str]:
    return {trigger.id: trigger.label for trigger in load_rules().criteria.triggers.every}


def _check_details(checks: object, *, outcome: str, rule: str | None = None) -> list[str]:
    """The `detail` of each stored rule check with this outcome (and rule, if given)."""
    found: list[str] = []
    if not isinstance(checks, list):
        return found
    for check in checks:
        if not isinstance(check, dict) or check.get("outcome") != outcome:
            continue
        if rule is not None and check.get("rule") != rule:
            continue
        detail = check.get("detail")
        if isinstance(detail, str) and detail.strip():
            found.append(detail)
    return found


def _short(text: str, max_chars: int) -> str:
    """One line of at most `max_chars` characters, cut with an ellipsis. Unlike `one_line` it
    leaves the characters alone (a check says `2,500 m²`, and NFKC would turn that into m2)."""
    line = " ".join(text.split())
    return line if len(line) <= max_chars else line[: max_chars - 1].rstrip() + "…"


def reason_of(result: str, checks: object, why_it_fits: str | None = None) -> str:
    """One line: why this result. Taken from the stored rule checks.

    drop: what failed. director_review: what needs a Director. watch: no trigger yet, or the
    city or size isn't known. pass: the trigger that counted. Without a matching check (an old
    card) it is the first part of `why_it_fits`.
    """
    parts: list[str] = []
    if result == "drop":
        parts = _check_details(checks, outcome="fail")
    elif result == "director_review":
        parts = _check_details(checks, outcome="director")
    elif result == "watch":
        parts = _check_details(checks, outcome="unknown", rule="Trigger")
        if not parts:
            parts = [
                *_check_details(checks, outcome="unknown", rule="City"),
                *_check_details(checks, outcome="unknown", rule="Size"),
            ]
    elif result == "pass":
        parts = _check_details(checks, outcome="ok", rule="Trigger")
    return _short("; ".join(parts) or why_in_words(why_it_fits or ""), REASON_MAX_CHARS)


def _row(data: Mapping[Any, Any], labels: Mapping[str, str]) -> LeadRow:
    values: dict[str, Any] = {name: data[name] for name in _ROW_COLUMNS}
    trigger_id = data["trigger_id"]
    values["trigger_ids"] = list(data["trigger_ids"] or [])
    values["trigger_label"] = labels.get(trigger_id, trigger_id) if trigger_id else None
    values["reason"] = reason_of(data["result"], data["checks"], data["why_it_fits"])
    values["form_failed"] = bool(data["form_failed"])
    values["hubspot_owner"] = data["hubspot_owner"]
    values["excluded"] = data["excluded"] if isinstance(data["excluded"], dict) else None
    values["has_property"] = bool(data["has_property"])
    rules = load_rules()
    values["stage"] = rules.criteria.stages[data["result"]]
    # The score's bands ended with PLAN-V16 T1-6: a lead has a tier now (a later step lists it)
    values["band"] = None
    return LeadRow.model_validate(values)


def _row_query() -> Any:
    return select(
        *(getattr(Lead, name) for name in _ROW_COLUMNS),
        Lead.trigger_ids,
        _CARD["checks"].label("checks"),
        _CARD["why_it_fits"].as_string().label("why_it_fits"),
        func.coalesce(_CARD["form_failed"].as_boolean(), False).label("form_failed"),
        _CARD["hubspot"]["owner"].as_string().label("hubspot_owner"),
        _CARD["excluded"].label("excluded"),
        func.coalesce(_HAS_PROPERTY, False).label("has_property"),
    )


async def list_leads(
    session: AsyncSession,
    filters: LeadFilters,
    sort: LeadSort = "score",
    order: SortOrder = "desc",
    limit: int = 50,
    offset: int = 0,
) -> LeadPage:
    """One page of rows, and how many leads match in all."""
    where = lead_conditions(filters)
    total = await session.scalar(select(func.count()).select_from(Lead).where(*where))
    # The page is chosen first, from plain columns, and only then are the card's parts read for
    # those rows. Done in one statement, Postgres read the card of every matching lead before it
    # sorted (134,000 buffers for 10,000 leads, about 290 ms) to show 50 (PLAN-V7 E1).
    order_by = lead_order(sort, order)
    chosen = select(Lead.id).where(*where).order_by(*order_by).limit(limit).offset(offset)
    ids = chosen.subquery()
    page = _row_query().join(ids, ids.c.id == Lead.id).order_by(*order_by)
    rows = (await session.execute(page)).mappings().all()
    labels = trigger_labels()
    return LeadPage(total=total or 0, items=[_row(row, labels) for row in rows])


# --- Facets -----------------------------------------------------------------------------------


def facet_values(
    counts: Mapping[str, int],
    *,
    order: Sequence[str] = (),
    selected: Sequence[str] | None = None,
    top: int | None = None,
) -> list[FacetValue]:
    """Counts as a list. Values in `order` come first in that order, then the rest by count
    (largest first, then by name). `top` keeps only the first few. A value that is selected but
    has no count right now is still listed, with 0, so the page can show and clear it."""
    listed = [value for value in order if value in counts]
    listed += sorted((v for v in counts if v not in order), key=lambda v: (-counts[v], v))
    if top is not None:
        listed = listed[:top]
    for value in selected or ():
        if value not in listed:
            listed.append(value)
    return [FacetValue(value=value, count=counts.get(value, 0)) for value in listed]


async def lead_facets(session: AsyncSession, filters: LeadFilters) -> LeadFacets:
    """What each filter offers. A count applies every active filter except its own."""
    labels = trigger_labels()

    def without(skip: str) -> list[ColumnElement[bool]]:
        return lead_conditions(filters, skip=(skip,))

    async def grouped(column: Any, skip: str) -> dict[str, int]:
        statement = (
            select(column, func.count())
            .select_from(Lead)
            .where(column.is_not(None), *without(skip))
            .group_by(column)
        )
        return {str(value): int(count) for value, count in (await session.execute(statement)).all()}

    async def spread(column: Any, skip: str) -> tuple[Any, Any]:
        statement = select(func.min(column), func.max(column)).where(*without(skip))
        low, high = (await session.execute(statement)).one()
        return low, high

    # Trigger ids are a list in each lead, so they are unpacked first: one count per lead.
    unpacked = (
        select(Lead.id.label("lead_id"), func.unnest(Lead.trigger_ids).label("trigger_id"))
        .where(*without(SKIP_TRIGGER))
        .subquery()
    )
    trigger_rows = (
        await session.execute(
            select(unpacked.c.trigger_id, func.count(distinct(unpacked.c.lead_id))).group_by(
                unpacked.c.trigger_id
            )
        )
    ).all()
    trigger_counts = {str(trigger_id): int(count) for trigger_id, count in trigger_rows}
    picked_triggers = filters.trigger or []
    trigger_ids = sorted(trigger_counts, key=lambda t: (-trigger_counts[t], t))
    trigger_ids += [t for t in picked_triggers if t not in trigger_counts]
    triggers = [
        TriggerFacet(id=t, label=labels.get(t, t), count=trigger_counts.get(t, 0))
        for t in trigger_ids
    ]

    tier_word = func.coalesce(Lead.tier, NO_TIER)
    tier_rows = (
        await session.execute(
            select(tier_word, func.count())
            .select_from(Lead)
            .where(*without(SKIP_TIER))
            .group_by(tier_word)
        )
    ).all()
    # Every tier is listed, with 0 where it has no lead, so the filter's order never changes
    tier_counts = dict.fromkeys(TIER_FACET_ORDER, 0)
    tier_counts.update({str(value): int(count) for value, count in tier_rows})

    low_score, high_score = await spread(Lead.score, SKIP_SCORE)
    low_m2, high_m2 = await spread(Lead.office_m2, SKIP_M2)
    first_day, last_day = await spread(_melbourne_day(), SKIP_CREATED)

    return LeadFacets(
        result=facet_values(
            await grouped(Lead.result, SKIP_RESULT), order=RESULT_ORDER, selected=filters.result
        ),
        city=facet_values(await grouped(Lead.city, SKIP_CITY), selected=filters.city),
        trigger=triggers,
        industry=facet_values(
            await grouped(Lead.industry, SKIP_INDUSTRY),
            selected=filters.industry,
            top=INDUSTRY_FACET_MAX,
        ),
        industry_group=facet_values(
            await grouped(Lead.industry_group, SKIP_GROUP), selected=filters.industry_group
        ),
        hubspot_status=facet_values(
            await grouped(Lead.hubspot_status, SKIP_HUBSPOT),
            order=HUBSPOT_ORDER,
            selected=filters.hubspot_status,
        ),
        status=facet_values(
            await grouped(Lead.status, SKIP_STATUS), order=STATUS_ORDER, selected=filters.status
        ),
        origin=facet_values(
            await grouped(Lead.origin, SKIP_ORIGIN), order=ORIGIN_ORDER, selected=filters.origin
        ),
        score=IntRange(min=low_score, max=high_score),
        office_m2=IntRange(min=low_m2, max=high_m2),
        created=DateRange(min=first_day, max=last_day),
        runs=await _run_facets(session, filters),
        tier=facet_values(tier_counts, order=TIER_FACET_ORDER, selected=filters.tier),
    )


async def _run_facets(session: AsyncSession, filters: LeadFilters) -> list[RunFacet]:
    """The most recent runs that have leads under the other filters, with how many each has. A
    deleted run is left out unless `include_deleted`, even where its sent leads still show."""
    where = lead_conditions(filters, skip=(SKIP_RUN,))
    if not filters.include_deleted:
        where.append(Run.deleted_at.is_(None))
    rows = (
        await session.execute(
            select(Lead.run_id, Run.created_at, Run.mode, func.count())
            .select_from(Lead)
            .join(Run, Run.id == Lead.run_id)
            .where(*where)
            .group_by(Lead.run_id, Run.created_at, Run.mode)
            .order_by(Run.created_at.desc(), Lead.run_id)
        )
    ).all()
    runs = [
        RunFacet(id=run_id, created_at=created_at, mode=mode, count=int(count))
        for run_id, created_at, mode, count in rows
    ]
    kept = runs[:RUN_FACET_MAX]
    # The run the page asked for stays in the list, even when it is not one of the newest.
    kept += [run for run in runs[RUN_FACET_MAX:] if run.id == filters.run_id]
    return kept


# --- The map ----------------------------------------------------------------------------------


async def map_points(session: AsyncSession, filters: LeadFilters) -> MapOut:
    """Up to 2000 pins, best score first. `total` counts every lead that matches, including
    leads whose city is unknown (they have no pin)."""
    where = lead_conditions(filters)
    total = await session.scalar(select(func.count()).select_from(Lead).where(*where))
    rows = (
        await session.execute(
            select(Lead.id, Lead.company, Lead.result, Lead.score, Lead.city, Lead.suburb)
            .where(*where, Lead.city.in_(list(CITY_CENTRES)))
            .order_by(Lead.score.desc(), Lead.id)
            .limit(MAP_MAX_POINTS)
        )
    ).all()
    points: list[MapPoint] = []
    for lead_id, company, result, score, city, suburb in rows:
        place = approximate_point(city, suburb, lead_id)
        if place is None:
            continue
        points.append(
            MapPoint(
                id=lead_id,
                name=company,
                result=result,
                score=score,
                city=city,
                suburb=suburb,
                lat=place[0],
                lng=place[1],
            )
        )
    return MapOut(total=total or 0, items=points)


# --- The CSV export ---------------------------------------------------------------------------

EXPORT_COLUMNS: Final = (
    "company",
    "source",  # where the company came from: hubspot, web or typed
    "result",
    "stage",
    "score",
    "points_checked",
    "city",
    "trigger",
    "trigger_date",
    "industry",
    "office_m2",
    "office_m2_estimated",
    "hubspot_status",
    "status",
    "source_link",
    "created_at",
    # PLAN-V16 T1-10 (Levi's section 9), added at the end so the older columns keep their place
    "tier",
    "confidence",
    "dampeners_found",
    "excluded",
    "office_address",
    "lease_end",
    "contour_angle",
    "contact_roles",
    "what_changed",
)
BOM: Final = b"\xef\xbb\xbf"  # so Excel reads the file as UTF-8
# A spreadsheet runs a cell that starts with one of these as a formula.
FORMULA_STARTS: Final = ("=", "+", "-", "@", "\t", "\r")


def csv_safe(value: str) -> str:
    """The text with a leading apostrophe if a spreadsheet would run it as a formula."""
    return f"'{value}" if value.startswith(FORMULA_STARTS) else value


@dataclass(frozen=True)
class ExportRow:
    company: str
    source: str
    result: str
    stage: str
    score: int
    score_checked: int | None
    city: str | None
    trigger: str | None
    trigger_date: date | None
    industry: str | None
    office_m2: int | None
    office_m2_estimated: bool
    hubspot_status: str
    status: str
    source_link: str | None
    created_at: datetime
    tier: str | None = None
    confidence: str | None = None
    dampeners_found: str | None = None  # the labels of the dampeners found, "; " between them
    excluded: str | None = None  # the exclusion's label
    office_address: str | None = None
    lease_end: str | None = None
    contour_angle: str | None = None
    contact_roles: str | None = None
    what_changed: str | None = None


def _cell(value: str | int | bool | date | datetime | None) -> str:
    """One CSV cell. EVERY text cell goes through `csv_safe`, whatever it holds."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, datetime):
        return csv_safe(value.astimezone(ZoneInfo(MELBOURNE)).isoformat(timespec="seconds"))
    if isinstance(value, date):
        return csv_safe(value.isoformat())
    if isinstance(value, int):
        return str(value)
    return csv_safe(value)


def render_csv(rows: Sequence[ExportRow]) -> bytes:
    """The file: a byte order mark, the header, then one line for each lead. Times are
    Australia/Melbourne, like the date filters."""
    out = io.StringIO(newline="")
    writer = csv.writer(out)
    writer.writerow(EXPORT_COLUMNS)
    for row in rows:
        writer.writerow(
            _cell(value)
            for value in (
                row.company,
                row.source,
                row.result,
                row.stage,
                row.score,
                row.score_checked,
                row.city,
                row.trigger,
                row.trigger_date,
                row.industry,
                row.office_m2,
                row.office_m2_estimated,
                row.hubspot_status,
                row.status,
                row.source_link,
                row.created_at,
                row.tier,
                row.confidence,
                row.dampeners_found,
                row.excluded,
                row.office_address,
                row.lease_end,
                row.contour_angle,
                row.contact_roles,
                row.what_changed,
            )
        )
    return BOM + out.getvalue().encode("utf-8")


def export_filename(now: datetime | None = None) -> str:
    """`leads-YYYY-MM-DD.csv`, with today's date in Australia/Melbourne."""
    moment = now or datetime.now(ZoneInfo(MELBOURNE))
    return f"leads-{moment.astimezone(ZoneInfo(MELBOURNE)):%Y-%m-%d}.csv"


async def export_rows(
    session: AsyncSession, filters: LeadFilters, sort: LeadSort, order: SortOrder
) -> list[ExportRow]:
    """The rows for the CSV, in the list's order. Raises Problem 413 `too_many_rows` when more
    than 2000 leads match."""
    where = lead_conditions(filters)
    total = await session.scalar(select(func.count()).select_from(Lead).where(*where)) or 0
    if total > EXPORT_MAX_ROWS:
        raise Problem(
            413,
            "Too many rows to export",
            f"{total} leads match. Narrow the filters to {EXPORT_MAX_ROWS} or fewer.",
            code="too_many_rows",
        )
    labels = trigger_labels()
    stages = {str(name): stage for name, stage in load_rules().criteria.stages.items()}
    source_link = _CARD["triggers"][0]["trigger"]["source_url"].as_string()
    rows = await session.execute(
        select(
            Lead.company,
            Lead.origin,
            Lead.result,
            Lead.score,
            Lead.score_checked,
            Lead.city,
            Lead.trigger_id,
            Lead.trigger_date,
            Lead.industry,
            Lead.office_m2,
            Lead.office_m2_estimated,
            Lead.hubspot_status,
            Lead.status,
            source_link.label("source_link"),
            Lead.created_at,
            Lead.tier,
            Lead.confidence,
            _CARD["dampeners"].label("dampeners"),
            _CARD[("excluded", "label")].as_string().label("excluded"),
            _CARD[("office", "address")].as_string().label("office_address"),
            _CARD[("office", "lease_end")].as_string().label("lease_end"),
            _CARD["contour_angle"].as_string().label("contour_angle"),
            _CARD["contact_roles"].label("contact_roles"),
            _CARD[("what_changed", "text")].as_string().label("what_changed"),
        )
        .where(*where)
        .order_by(*lead_order(sort, order))
        .limit(EXPORT_MAX_ROWS)
    )
    return [
        ExportRow(
            company=company,
            source=origin,
            result=result,
            stage=stages[result],
            score=score,
            score_checked=checked,
            city=city,
            trigger=labels.get(trigger_id, trigger_id) if trigger_id else None,
            trigger_date=trigger_date,
            industry=industry,
            office_m2=office_m2,
            office_m2_estimated=bool(estimated),
            hubspot_status=hubspot_status,
            status=status,
            source_link=link if safe_http_url(link) else None,
            created_at=created_at,
            tier=tier,
            confidence=confidence,
            dampeners_found="; ".join(
                str(item.get("label") or item.get("id"))
                for item in (dampeners if isinstance(dampeners, list) else [])
                if isinstance(item, dict) and item.get("state") == "found"
            )
            or None,
            excluded=excluded,
            office_address=office_address,
            lease_end=lease_end,
            contour_angle=contour_angle,
            contact_roles="; ".join(str(role) for role in roles)
            if isinstance(roles, list) and roles
            else None,
            what_changed=changed,
        )
        for (
            company,
            origin,
            result,
            score,
            checked,
            city,
            trigger_id,
            trigger_date,
            industry,
            office_m2,
            estimated,
            hubspot_status,
            status,
            link,
            created_at,
            tier,
            confidence,
            dampeners,
            excluded,
            office_address,
            lease_end,
            contour_angle,
            roles,
            changed,
        ) in rows.all()
    ]


# --- One lead ---------------------------------------------------------------------------------


async def get_detail(session: AsyncSession, lead_id: uuid.UUID) -> LeadDetail | None:
    """The lead card and what a person did with it, or None for an unknown id. `previous` lists
    the older researches of the same company, newest first, but the deleted ones. A deleted lead
    still answers, with `deleted_at`."""
    lead = await session.scalar(
        select(Lead).where(Lead.id == lead_id).execution_options(populate_existing=True)
    )
    if lead is None:
        return None
    older = await session.execute(
        select(Lead.id, Lead.created_at, Lead.result, Lead.score, Lead.status)
        .where(
            Lead.company_key == lead.company_key,
            Lead.is_test.is_(lead.is_test),
            Lead.deleted_at.is_(None),
            # The same order as "newest": by time, then by id.
            tuple_(Lead.created_at, Lead.id) < tuple_(lead.created_at, lead.id),
        )
        .order_by(Lead.created_at.desc(), Lead.id.desc())
        .limit(PREVIOUS_LIMIT)
    )
    previous = [
        PreviousLead(
            id=row.id,
            created_at=row.created_at,
            result=row.result,
            score=row.score,
            status=row.status,
        )
        for row in older
    ]
    rivals = await session.scalars(
        select(Rival).where(Rival.lead_id == lead.id).order_by(Rival.found_at, Rival.name)
    )
    extras: dict[str, Any] = {
        "status": lead.status,
        "reject_reason": lead.reject_reason,
        "reject_note": lead.reject_note,
        "rivals": [
            {
                "name": rival.name,
                "website": rival.website,
                "city": rival.city,
                "url": rival.url,
                "why": rival.why,
                "status": rival.status,
                "found_at": rival.found_at,
            }
            for rival in rivals
        ],
        "note": lead.note,
        "useful": lead.useful,
        "useful_reason": lead.useful_reason,
        "run_id": lead.run_id,
        "origin": lead.origin,
        "is_test": lead.is_test,
        "reset_at": lead.reset_at,
        "deleted_at": lead.deleted_at,
        "updated_at": lead.updated_at,
        "previous": previous,
    }
    card = dict(lead.card)
    # An old card's "Result: Drop." reads "Result: Not now." (PLAN-V36 T3-5); the row stays.
    if isinstance(card.get("why_it_fits"), str):
        card["why_it_fits"] = why_in_words(card["why_it_fits"])
    return LeadDetail.model_validate({**card, **extras})


async def get_profile(session: AsyncSession, lead_id: uuid.UUID) -> LeadProfile | None:
    """The one-page profile of a Tier A lead (Levi's section 9, PLAN-V16 T1-10), from its saved
    card. None for an unknown id. Raises Problem 409 `not_tier_a` for a lead that isn't Tier A."""
    lead = await session.scalar(
        select(Lead).where(Lead.id == lead_id).execution_options(populate_existing=True)
    )
    if lead is None:
        return None
    card = LeadCard.model_validate(lead.card)
    if card.tier != "A":
        raise Problem(
            409,
            "Not a Tier A lead",
            "The one-page profile is for Tier A leads. Open the lead card for this one.",
            code="not_tier_a",
        )
    labels = trigger_labels()
    return LeadProfile(
        id=lead.id,
        company=card.company,
        city=lead.city,
        tier=card.tier,
        score=card.score,
        confidence=card.confidence,
        confidence_why=card.confidence_why,
        sector=card.facts.tier_group or card.facts.industry.value,
        headcount=card.headcount,
        space=card.space,
        signs=[
            ProfileSign(
                label=labels.get(score.trigger.id, score.trigger.id),
                what_happened=score.trigger.what_happened,
                date=score.trigger.date,
                url=score.trigger.source_url if safe_http_url(score.trigger.source_url) else None,
            )
            for score in card.triggers
        ],
        dampeners=card.dampeners,
        office=card.office,
        why_now=card.why_now.reason if card.why_now is not None else None,
        contour_angle=card.contour_angle,
        contact_roles=card.contact_roles,
        opener=card.opening_line,
        what_changed=card.what_changed,
    )


# --- What a person does to a lead -------------------------------------------------------------


@dataclass(frozen=True)
class LeadState:
    """The parts of a lead that a person can change. `useful` is the mark: Would call (True),
    Wouldn't call (False) or none yet, and `useful_reason` why not (PLAN-V29 T1-4)."""

    status: str
    reject_reason: str | None
    note: str | None
    useful: bool | None
    reject_note: str | None = None
    useful_reason: str | None = None


def _text_or_none(value: str | None) -> str | None:
    """The text without spaces at either end. Blank text is nothing."""
    return (value or "").strip() or None


def _invalid(field: str, message: str) -> Problem:
    return Problem(
        422,
        "Some fields need a fix",
        "Look at the fields listed.",
        errors=[{"field": f"body.{field}", "message": message}],
    )


def apply_patch(current: LeadState, patch: LeadPatch) -> LeadState:
    """The lead as it will be after the patch. A merge patch: a field that was not sent stays,
    `null` clears. Raises Problem 422 when the result isn't allowed:

    - rejecting needs a reason (`body.reject_reason`), and the reason `other` needs a note
      (`body.reject_note`) (PLAN-V9 D1);
    - a reason and its note belong to a rejected lead only, so leaving `rejected` clears them, and
      sending one with another status is refused;
    - the mark's reason (`body.useful_reason`, PLAN-V29 T1-4) belongs to Wouldn't call only
      (`useful` false), so Would call or no mark clears it, and sending one beside them is
      refused. Wouldn't call may come without a reason: the older Not useful marks have none,
      and the Undo button must be able to put them back.
    A lead that was already sent to HubSpot keeps its status (409).
    """
    sent = set(patch.model_fields_set)
    status = patch.status if "status" in sent and patch.status is not None else current.status
    if status != current.status and current.status == "sent":
        raise Problem(
            409,
            "This lead was already sent",
            "It is in HubSpot, so its status can't be changed here.",
            code="lead_sent",
        )
    stays = current.status == status == "rejected"
    reason: str | None
    if "reject_reason" in sent:
        reason = patch.reject_reason
    else:  # kept only while the lead stays rejected
        reason = current.reject_reason if stays else None
    if "reject_note" in sent:
        reject_note = _text_or_none(patch.reject_note)
    else:
        reject_note = current.reject_note if stays and "reject_reason" not in sent else None
    if status == "rejected" and reason is None:
        raise _invalid("reject_reason", "Say why you are rejecting this lead.")
    if status == "rejected" and reason == "other" and reject_note is None:
        raise _invalid("reject_note", "Say what the other reason is.")
    if status != "rejected" and (reason is not None or reject_note is not None):
        field = "reject_reason" if reason is not None else "reject_note"
        raise _invalid(field, "A reason belongs to a rejected lead. Send status rejected with it.")
    useful = patch.useful if "useful" in sent else current.useful
    stays_no = current.useful is False and useful is False
    useful_reason: str | None
    if "useful_reason" in sent:
        useful_reason = patch.useful_reason
    else:  # kept only while the lead stays Wouldn't call
        useful_reason = current.useful_reason if stays_no else None
    if useful_reason is not None and useful is not False:
        raise _invalid(
            "useful_reason",
            "A reason goes with Wouldn't call only. Mark the lead Wouldn't call to give one.",
        )
    return LeadState(
        status=status,
        reject_reason=reason,
        note=_text_or_none(patch.note) if "note" in sent else current.note,
        useful=useful,
        reject_note=reject_note,
        useful_reason=useful_reason,
    )


def outcome_of(state: LeadState) -> str | None:
    """The one word memory keeps about a lead: rejected, useful (Would call), not_useful
    (Wouldn't call) or watching. None when a person has said nothing about it. The words stay as
    they were before PLAN-V29 T1-4 renamed the marks, so older memory items read the same."""
    if state.status == "rejected":
        return "rejected"
    if state.useful is not None:
        return "useful" if state.useful else "not_useful"
    return "watching" if state.status == "watching" else None


def _mark_words(state: LeadState) -> str:
    """The mark in the card's words: "Would call", or "Wouldn't call" with its reason after a
    colon. Empty with no mark."""
    if state.useful is None:
        return ""
    if state.useful:
        return "Would call"
    reason = USEFUL_REASON_LABELS.get(state.useful_reason or "", state.useful_reason)
    return "Wouldn't call" + (f": {reason}" if reason else "")


def outcome_text(lead: Lead, state: LeadState, outcome: str) -> str:
    """What memory stores for an outcome: one plain line. No contacts, no notes. The mark says
    the card's words and its reason (PLAN-V29 T1-4), like: Wouldn't call: Acme Software (Perth,
    Software). Why not: A competitor."""
    head = {
        "rejected": "Rejected lead",
        "useful": "Would call",
        "not_useful": "Wouldn't call",
        "watching": "Watching lead",
    }[outcome]
    place = ", ".join(part for part in (lead.city, lead.industry) if part)
    text = f"{head}: {lead.company}" + (f" ({place})" if place else "") + "."
    if state.status == "rejected" and state.reject_reason:
        said = REJECT_REASON_LABELS.get(state.reject_reason, state.reject_reason)
        text += f" Reason: {said}."
        if state.reject_note:
            text += f" {state.reject_note.rstrip('.!? ')}."
    if outcome == "not_useful" and state.useful_reason:
        text += f" Why not: {USEFUL_REASON_LABELS.get(state.useful_reason, state.useful_reason)}."
    if outcome == "rejected" and state.useful is not None:
        text += f" Marked {_mark_words(state)}."
    return one_line(text, 600)


def _outcome_parts(state: LeadState) -> tuple[object, ...]:
    """What the memory item says: everything a person changes but the note."""
    return (
        state.status,
        state.reject_reason,
        state.reject_note,
        state.useful,
        state.useful_reason,
    )


async def _replace_outcome(
    session: AsyncSession, embedder: Embedder, lead: Lead, state: LeadState, *, forget: bool
) -> None:
    """Deletes the lead's outcome item, then saves the new one (unless it is to be forgotten).
    The caller holds the lead row locked and commits, so there is never more than one item."""
    meta: Any = MemoryItem.meta
    await session.execute(
        delete(MemoryItem)
        .where(
            MemoryItem.app == APP,
            MemoryItem.kind == OUTCOME_KIND,
            meta.contains({"lead_id": str(lead.id)}),
        )
        .execution_options(synchronize_session=False)
    )
    outcome = None if forget else outcome_of(state)
    if outcome is None:
        return
    note = Note(
        content=outcome_text(lead, state, outcome),
        subject=lead.company,
        meta={"lead_id": str(lead.id), "outcome": outcome},
    )
    await remember_many(session, embedder, [note], app=APP, kind=OUTCOME_KIND)


async def patch_lead(
    session: AsyncSession, embedder: Embedder, lead_id: uuid.UUID, patch: LeadPatch
) -> LeadDetail:
    """Applies a merge patch and returns the updated lead.

    The lead row is locked first, so two patches of one lead run one after the other. When the
    status, the mark or its reason changes, the lead's `lead_outcome` memory item is replaced
    (embedded on this computer): saved when there is an outcome, deleted when there is none or
    when the patch sends status `new` (an Undo). A patch that changes nothing writes nothing.
    """
    lead = await session.scalar(
        select(Lead)
        .where(Lead.id == lead_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if lead is None:
        raise Problem(404, *NOT_FOUND)
    current = LeadState(
        lead.status,
        lead.reject_reason,
        lead.note,
        lead.useful,
        reject_note=lead.reject_note,
        useful_reason=lead.useful_reason,
    )
    try:
        new = apply_patch(current, patch)
    except Problem:
        await session.commit()  # nothing was changed. This lets go of the row lock.
        raise
    if new != current:
        lead.status = new.status
        lead.reject_reason = new.reject_reason
        lead.reject_note = new.reject_note
        lead.note = new.note
        lead.useful = new.useful
        lead.useful_reason = new.useful_reason
        outcome_moved = _outcome_parts(new) != _outcome_parts(current)
        if outcome_moved:
            undo = "status" in patch.model_fields_set and patch.status == "new"
            await _replace_outcome(session, embedder, lead, new, forget=undo)
    await session.commit()
    detail = await get_detail(session, lead_id)
    assert detail is not None  # the row was locked a moment ago
    return detail


# --- Reject reasons (PLAN-V9 D1) --------------------------------------------------------------


async def reject_reason_counts(
    session: AsyncSession, days: int, now: datetime | None = None
) -> RejectReasonCounts:
    """How many leads were rejected for each reason in the last `days` days, by when the lead was
    last changed. Test leads are left out. Every reason is listed, most used first."""
    since = (now or datetime.now(UTC)) - timedelta(days=days)
    rows = (
        await session.execute(
            select(Lead.reject_reason, func.count())
            .where(
                Lead.status == "rejected",
                Lead.reject_reason.is_not(None),
                Lead.is_test.is_(False),
                Lead.updated_at >= since,
            )
            .group_by(Lead.reject_reason)
        )
    ).all()
    counts = {str(reason): int(count) for reason, count in rows}
    reasons = sorted(
        (
            RejectReasonCount(
                reason=reason,
                label=REJECT_REASON_LABELS[reason],
                count=counts.get(reason, 0),
            )
            for reason in REJECT_REASONS
        ),
        key=lambda item: (-item.count, REJECT_REASONS.index(item.reason)),
    )
    return RejectReasonCounts(days=days, total=sum(counts.values()), reasons=reasons)


# --- Would call and Wouldn't call (PLAN-V29 T1-4) ---------------------------------------------


def count_marks(rows: Sequence[tuple[bool | None, str | None, int]]) -> LeadMarkCounts:
    """The marks' counts from rows of (useful, useful_reason, how many leads). Every reason is
    listed, with 0 where none was given: most used first, then in the list's order. A reason
    beside another mark can't be saved (the table checks it), so only Wouldn't call has one."""
    marks: dict[bool | None, int] = {True: 0, False: 0, None: 0}
    by_reason = dict.fromkeys(USEFUL_REASONS, 0)
    no_reason = 0
    for useful, reason, count in rows:
        marks[useful] += count
        if useful is not False:
            continue
        if reason is not None and reason in by_reason:
            by_reason[reason] += count
        else:  # none given: an older Not useful mark, or one sent without a reason
            no_reason += count
    reasons = sorted(
        (
            MarkReasonCount(reason=reason, label=USEFUL_REASON_LABELS[reason], count=count)
            for reason, count in by_reason.items()
        ),
        key=lambda item: (-item.count, USEFUL_REASONS.index(item.reason)),
    )
    return LeadMarkCounts(
        total=sum(marks.values()),
        would_call=marks[True],
        would_not_call=marks[False],
        not_marked=marks[None],
        reasons=reasons,
        no_reason=no_reason,
    )


async def mark_counts(session: AsyncSession, filters: LeadFilters) -> LeadMarkCounts:
    """How the leads that match the filters are marked: Would call, Wouldn't call (with each
    reason) and not marked. The same filters as the list, so the counts are the rows a person
    sees: Results with its filters, or one run's leads with `run_id`. One grouped count."""
    rows = await session.execute(
        select(Lead.useful, Lead.useful_reason, func.count())
        .where(*lead_conditions(filters))
        .group_by(Lead.useful, Lead.useful_reason)
    )
    return count_marks([(useful, reason, int(count)) for useful, reason, count in rows.all()])


# --- Reset (PLAN-V34 T1-2) --------------------------------------------------------------------
#
# A Reset makes a run's untouched leads (status new, and not test leads already) test leads,
# stamped with the reset's moment in `reset_at` (choice 1). Results hides test leads and the rules
# ignore them, so the next runs can research those companies again. Its Undo and Restore bring
# back exactly the leads stamped with the run's moment (choices 5 and 6). None of these changes
# `updated_at`: it is when a person last decided something on the lead, and the rules read it.
#
# Each change to many leads locks them first, in id order (`_lock`), as a Delete does: a Reset
# and a Delete of the same leads at the same moment then wait for each other, never deadlock.

UNTOUCHED: Final = "new"  # the only status a Reset changes


async def _lock(session: AsyncSession, *where: ColumnElement[bool]) -> None:
    """Locks the leads that match, in id order, until the transaction ends."""
    await session.execute(select(Lead.id).where(*where).order_by(Lead.id).with_for_update())


@dataclass(frozen=True)
class ResetCounts:
    """What a Reset does to the leads of some runs: choice 4's numbers."""

    reset: int  # status new and not a test lead: they become test leads
    in_hubspot: int  # sent: they stay
    rejected: int  # they stay, and keep their companies out
    watched: int  # they stay
    already_test: int  # a test set's leads, or ones reset before: nothing changes


async def reset_counts(session: AsyncSession, run_ids: Collection[uuid.UUID]) -> ResetCounts:
    """How the leads of these runs would come out of a Reset. One count, no change."""
    real = Lead.is_test.is_(False)
    row = (
        await session.execute(
            select(
                func.count().filter(real, Lead.status == UNTOUCHED),
                func.count().filter(real, Lead.status == "sent"),
                func.count().filter(real, Lead.status == "rejected"),
                func.count().filter(real, Lead.status == "watching"),
                func.count().filter(Lead.is_test.is_(True)),
            ).where(Lead.run_id.in_(list(run_ids)))
        )
    ).one()
    reset, in_hubspot, rejected, watched, already_test = (int(count) for count in row)
    return ResetCounts(reset, in_hubspot, rejected, watched, already_test)


async def mark_reset(session: AsyncSession, run_ids: Collection[uuid.UUID], at: datetime) -> int:
    """Makes the runs' untouched leads test leads, stamped `at`. Returns how many. The caller
    commits."""
    untouched = (
        Lead.run_id.in_(list(run_ids)),
        Lead.status == UNTOUCHED,
        Lead.is_test.is_(False),
    )
    await _lock(session, *untouched)
    done = await session.execute(
        update(Lead)
        .where(*untouched)
        .values(is_test=True, reset_at=at, updated_at=Lead.updated_at)
        .execution_options(synchronize_session=False)
    )
    return int(getattr(done, "rowcount", 0) or 0)


def _stamped(lead: Any, resets: Sequence[tuple[uuid.UUID, datetime]]) -> ColumnElement[bool]:
    """A test lead one of these resets marked: its run, with that run's reset moment."""
    return and_(
        lead.is_test.is_(True),
        or_(*(and_(lead.run_id == run_id, lead.reset_at == at) for run_id, at in resets)),
    )


async def unmark_reset(
    session: AsyncSession, resets: Sequence[tuple[uuid.UUID, datetime]], *, keep_newer: bool
) -> tuple[int, int]:
    """Brings back the leads these resets marked, each a (run id, reset moment): they are real
    leads again. Returns (back, stayed test). The caller commits.

    `keep_newer` (Restore, choice 6): a lead whose company has a newer lead stays a test lead. A
    newer lead is a real one, deleted or not, or one this same call brings back (two runs restored
    together that both found the company). A test set's lead never counts. Without it (Undo),
    every lead comes back."""
    if not resets:
        return 0, 0
    marked = _stamped(Lead, resets)
    await _lock(session, marked)
    total = await session.scalar(select(func.count()).select_from(Lead).where(marked)) or 0
    where = [marked]
    if keep_newer:
        newer = aliased(Lead)
        where.append(
            ~exists().where(
                newer.company_key == Lead.company_key,
                tuple_(newer.created_at, newer.id) > tuple_(Lead.created_at, Lead.id),
                or_(newer.is_test.is_(False), _stamped(newer, resets)),
            )
        )
    done = await session.execute(
        update(Lead)
        .where(*where)
        .values(is_test=False, reset_at=None, updated_at=Lead.updated_at)
        .execution_options(synchronize_session=False)
    )
    back = int(getattr(done, "rowcount", 0) or 0)
    return back, int(total) - back


# --- Delete (PLAN-V34 T1-3) -------------------------------------------------------------------
#
# A Delete moves leads to the recycle bin (choice 8): `deleted_at` and `deleted_by` say when and
# who. Every list leaves a deleted lead out (`lead_conditions`), but the rules still read it: a
# deleted rejected lead keeps its company out, and a deleted lead's company isn't researched again
# within 30 days. A run's Delete moves the run's leads with it, stamped with the run's moment,
# except the leads sent to HubSpot: they stay in the lists. An Undo, or an admin's Restore, brings
# back exactly what that Delete moved. None of these changes `updated_at`, as a Reset doesn't.

SENT: Final = "sent"  # a lead sent to HubSpot: a run's Delete leaves it in the lists


async def lead_states(
    session: AsyncSession, lead_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, tuple[str, datetime | None]]:
    """Each of these leads that exists, in id order: its status, and when it was deleted (None:
    it isn't). The rows stay locked until the transaction ends."""
    rows = await session.execute(
        select(Lead.id, Lead.status, Lead.deleted_at)
        .where(Lead.id.in_(list(lead_ids)))
        .order_by(Lead.id)
        .with_for_update()
    )
    return {lead_id: (status, deleted_at) for lead_id, status, deleted_at in rows.all()}


async def mark_deleted(
    session: AsyncSession, lead_ids: Collection[uuid.UUID], at: datetime, by: uuid.UUID | None
) -> int:
    """Moves these leads to the recycle bin, stamped `at`, by this person (None: sign-in is off).
    A lead deleted before keeps its own moment. Returns how many moved. The caller commits."""
    here = (Lead.id.in_(list(lead_ids)), Lead.deleted_at.is_(None))
    await _lock(session, *here)
    done = await session.execute(
        update(Lead)
        .where(*here)
        .values(deleted_at=at, deleted_by=by, updated_at=Lead.updated_at)
        .execution_options(synchronize_session=False)
    )
    return int(getattr(done, "rowcount", 0) or 0)


def _moved_by_its_run() -> ColumnElement[bool]:
    """A deleted lead its run's Delete moved: its run is deleted at the lead's own moment."""
    return exists().where(Run.id == Lead.run_id, Run.deleted_at == Lead.deleted_at)


async def undo_makers(
    session: AsyncSession, lead_ids: Collection[uuid.UUID], at: datetime
) -> dict[uuid.UUID, uuid.UUID | None]:
    """The leads among these that a Delete made at `at` moved on their own, in id order, each
    with who deleted it (None: nobody was signed in). A lead its run's Delete moved is left out:
    the run's Undo brings it back, with its run (PLAN-V34 T1-6). The rows stay locked until the
    transaction ends."""
    rows = await session.execute(
        select(Lead.id, Lead.deleted_by)
        .where(Lead.id.in_(list(lead_ids)), Lead.deleted_at == at, ~_moved_by_its_run())
        .order_by(Lead.id)
        .with_for_update(of=Lead)
    )
    return {lead_id: by for lead_id, by in rows.all()}


async def unmark_deleted(
    session: AsyncSession, lead_ids: Collection[uuid.UUID], *, at: datetime | None
) -> int:
    """Brings these leads back from the recycle bin: only the ones deleted at `at` (an Undo), or
    every one of them that is there (None: an admin's Restore). Returns how many. The caller
    commits."""
    where: list[ColumnElement[bool]] = [Lead.id.in_(list(lead_ids)), Lead.deleted_at.is_not(None)]
    if at is not None:
        where.append(Lead.deleted_at == at)
    await _lock(session, *where)
    done = await session.execute(
        update(Lead)
        .where(*where)
        .values(deleted_at=None, deleted_by=None, updated_at=Lead.updated_at)
        .execution_options(synchronize_session=False)
    )
    return int(getattr(done, "rowcount", 0) or 0)


@dataclass(frozen=True)
class RunLeadCounts:
    """What a Delete of some runs does to their leads: the box's numbers (choice 9)."""

    leads: int  # not sent and not deleted before: they move to the recycle bin with the runs
    test: int  # of those, test leads (a Reset's or a test set's): hidden from lists already
    in_hubspot: int  # sent, and not deleted before: they stay in the lists, and in HubSpot


def _moves_with_run(run_ids: Collection[uuid.UUID]) -> tuple[ColumnElement[bool], ...]:
    """The leads of these runs that a run's Delete moves: all but the sent and the deleted."""
    return (Lead.run_id.in_(list(run_ids)), Lead.deleted_at.is_(None), Lead.status != SENT)


async def run_lead_counts(session: AsyncSession, run_ids: Collection[uuid.UUID]) -> RunLeadCounts:
    """How the leads of these runs would come out of a Delete. One count, no change."""
    here = Lead.deleted_at.is_(None)
    moves = and_(here, Lead.status != SENT)
    row = (
        await session.execute(
            select(
                func.count().filter(moves),
                func.count().filter(moves, Lead.is_test.is_(True)),
                func.count().filter(here, Lead.status == SENT),
            ).where(Lead.run_id.in_(list(run_ids)))
        )
    ).one()
    leads, test, in_hubspot = (int(count) for count in row)
    return RunLeadCounts(leads, test, in_hubspot)


async def mark_run_deleted(
    session: AsyncSession, run_ids: Collection[uuid.UUID], at: datetime, by: uuid.UUID | None
) -> int:
    """Moves the runs' leads to the recycle bin with them, stamped with the runs' moment `at`:
    every lead but those sent to HubSpot, and but those deleted before (they keep their own
    moment). Returns how many moved. The caller commits."""
    moves = _moves_with_run(run_ids)
    await _lock(session, *moves)
    done = await session.execute(
        update(Lead)
        .where(*moves)
        .values(deleted_at=at, deleted_by=by, updated_at=Lead.updated_at)
        .execution_options(synchronize_session=False)
    )
    return int(getattr(done, "rowcount", 0) or 0)


async def unmark_run_deleted(
    session: AsyncSession, deletes: Sequence[tuple[uuid.UUID, datetime]]
) -> int:
    """Brings back the leads these runs' Deletes moved, each a (run id, that Delete's moment). A
    lead deleted on its own, at another moment, stays in the recycle bin. Returns how many. The
    caller commits."""
    if not deletes:
        return 0
    moved = or_(*(and_(Lead.run_id == run_id, Lead.deleted_at == at) for run_id, at in deletes))
    await _lock(session, moved)
    done = await session.execute(
        update(Lead)
        .where(moved)
        .values(deleted_at=None, deleted_by=None, updated_at=Lead.updated_at)
        .execution_options(synchronize_session=False)
    )
    return int(getattr(done, "rowcount", 0) or 0)
