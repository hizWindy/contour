"""Lead endpoints: the results table, facets, CSV export, the map, one lead, and feedback.

Feedback is the status, a note and the mark: Would call or Wouldn't call with a reason, set by
`PATCH /leads/{lead_id}` from the card and from a Results row, and counted by `/leads/marks`
(PLAN-V29 T1-4).

Delete (PLAN-V34 T1-3) moves leads to the recycle bin, and its Undo and an admin's Restore bring
them back (`recycle.py`). Every list leaves a deleted lead out; `include_deleted` (Show deleted)
is for admins only.

Each route checks its request and calls `lead_store` (the leads table) or `similar`
(look-alikes). The filters are explained once, in `LeadFilters` below.

`/leads/export`, `/leads/facets`, `/leads/map`, `/leads/marks` and `/leads/delete...` are declared
BEFORE `/leads/{lead_id}`, or the id route would swallow them and answer 422.
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Response

from apps.lead_finder import lead_store, override, recycle
from apps.lead_finder.context import Origin
from apps.lead_finder.hubspot_pick import pick_match
from apps.lead_finder.lead_store import SORT_COLUMNS, lead_conditions, newest_only
from apps.lead_finder.reset import UNDO_RULE
from apps.lead_finder.rules import Result, load_rules
from apps.lead_finder.schemas import (
    CityGroupFilter,
    HubSpotPick,
    HubSpotStatus,
    LeadDeleteUndo,
    LeadDetail,
    LeadFacets,
    LeadMarkCounts,
    LeadPage,
    LeadPatch,
    LeadPick,
    LeadProfile,
    LeadsDeleted,
    LeadSort,
    LeadsRestored,
    LeadStatus,
    MapOut,
    RejectReasonCounts,
    SimilarOut,
    SortOrder,
)
from apps.lead_finder.scoring import Confidence, TierFilter
from apps.lead_finder.similar import similar_for
from core.api.access import SignedInDep, check_include_deleted, need
from core.api.deps import EmbedderDep, SessionDep
from core.api.errors import Problem
from core.api.models import INT32_MAX, OFFSET_MAX, SafeText
from core.api.signin import AdminDep, NowDep
from core.prefs.service import effective_settings

MELBOURNE = ZoneInfo("Australia/Melbourne")

__all__ = ["SORT_COLUMNS", "LeadFilters", "lead_conditions", "newest_only", "router"]

router = APIRouter(prefix="/leads", tags=["leads"])

REPEAT = "Repeat the key to match several values"


LATEST_DESCRIPTION = (
    "One row for each company: its newest research. Left out, it is on, except when `run_id` is "
    "given: then every lead of that run is shown, even when a later run researched the company "
    "again. It is worked out BEFORE the other filters, so `status=rejected` lists the companies "
    "whose newest research is rejected: a company that was researched again after it was "
    "rejected is not in it (use `latest=false` or `run_id` to see the old row). A test-set lead "
    "and a real lead of one company are counted apart, so `include_tests=true` shows both."
)


@dataclass
class LeadFilters(lead_store.LeadFilters):
    """The filters that GET /leads, /leads/facets, /leads/export and /leads/map share.

    The store's class of the same name holds the values. This one adds what the query string
    needs: a description for Swagger, and the limits. Free text is `SafeText` (no NUL character,
    which the database can't store) and numbers have an upper bound the database accepts, so a
    bad value is a 422 and never a 500.
    """

    result: Annotated[list[Result] | None, Query(description=REPEAT)] = None
    city: Annotated[list[SafeText] | None, Query(description=REPEAT)] = None
    trigger: Annotated[
        list[SafeText] | None,
        Query(description="A trigger id. Matches a lead with any of them. " + REPEAT),
    ] = None
    industry: Annotated[
        list[SafeText] | None, Query(description="The exact industry, as the facets list it")
    ] = None
    industry_group: Annotated[list[SafeText] | None, Query(description=REPEAT)] = None
    min_score: Annotated[int | None, Query(ge=0, le=100)] = None
    office_m2_min: Annotated[int | None, Query(ge=0, le=INT32_MAX)] = None
    office_m2_max: Annotated[int | None, Query(ge=0, le=INT32_MAX)] = None
    hubspot_status: Annotated[list[HubSpotStatus] | None, Query(description=REPEAT)] = None
    status: Annotated[list[LeadStatus] | None, Query(description=REPEAT)] = None
    origin: Annotated[
        list[Origin] | None,
        Query(
            description="Where the company came from: hubspot (the watchlist), web (found by "
            "the research) or typed (a person typed the name). " + REPEAT
        ),
    ] = None
    run_id: Annotated[uuid.UUID | None, Query(description="Only leads from this run")] = None
    created_since: Annotated[
        date | None, Query(description="Researched on or after this date (Melbourne time)")
    ] = None
    created_until: Annotated[
        date | None, Query(description="Researched on or before this date (Melbourne time)")
    ] = None
    trigger_since: Annotated[
        date | None, Query(description="Its trigger happened on or after this date")
    ] = None
    q: Annotated[
        SafeText | None,
        Query(max_length=100, description="Part of the company name. % and _ are plain text."),
    ] = None
    include_tests: Annotated[bool, Query(description="Include leads made by the test set")] = False
    latest: Annotated[bool | None, Query(description=LATEST_DESCRIPTION)] = None
    facts_missing: Annotated[
        bool,
        Query(
            description="Only leads whose facts are missing, because Claude couldn't fill in "
            "the answer form. Re-check them."
        ),
    ] = False
    tier: Annotated[
        list[TierFilter] | None,
        Query(
            description="A, B, C, discard or none: a lead with no tier yet (PLAN-V16, PLAN-V21 "
            "T2-1). Left out: A, B, C and none, so every lead but a Discard shows (and every "
            "lead with `excluded=true`). " + REPEAT
        ),
    ] = None
    confidence: Annotated[list[Confidence] | None, Query(description=REPEAT)] = None
    city_group: Annotated[
        list[CityGroupFilter] | None,
        Query(description="priority, secondary, capital or regional: the city's group. " + REPEAT),
    ] = None
    has_property: Annotated[
        bool | None,
        Query(description="true: only leads a property tool has a record of. false: the others."),
    ] = None
    excluded: Annotated[
        bool | None,
        Query(
            description="true: only leads left out by an exclusion that nobody overrode. "
            "false: the others."
        ),
    ] = None
    include_deleted: Annotated[
        bool,
        Query(
            description="Admins only (anyone else gets 403 `admin_only`): include the leads in "
            "the recycle bin (PLAN-V34), each with its `deleted_at`. A deleted lead and the "
            "others of its company are counted apart, so this adds rows and hides none."
        ),
    ] = False

    def __post_init__(self) -> None:
        # Results shows every lead but a Discard by default (PLAN-V21 T2-4), so the leads judged
        # before tiers show too. A Discard is one filter away (tier=discard), and so is an excluded
        # lead (excluded=true alone shows them all). Home's and the run page's good leads are
        # Tier A and B, counted elsewhere.
        if self.tier is None and self.excluded is not True:
            self.tier = list(DEFAULT_TIERS)


DEFAULT_TIERS: tuple[TierFilter, ...] = ("A", "B", "C", "none")


async def _filters(filters: Annotated[LeadFilters, Depends()], auth: SignedInDep) -> LeadFilters:
    """The filters, once `include_deleted` is checked: only an admin sees the recycle bin."""
    check_include_deleted(auth, filters.include_deleted)
    return filters


Filters = Annotated[LeadFilters, Depends(_filters)]
SortParam = Annotated[LeadSort, Query(description="The column to sort by")]
OrderParam = Annotated[SortOrder, Query()]
LimitParam = Annotated[int, Query(ge=1, le=200)]
OffsetParam = Annotated[int, Query(ge=0, le=OFFSET_MAX)]


@router.get(
    "",
    response_model=LeadPage,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="List leads",
    description=(
        "One page of leads, best score first unless `sort` says otherwise. By default each "
        "company shows once (its newest research, `latest`, which is off when `run_id` is "
        "given) and test-set leads are left out. Repeat a filter key to match several values. "
        "`offset` can't pass 1000000, and a number filter can't pass 2147483647."
    ),
)
async def list_leads(
    session: SessionDep,
    filters: Filters,
    sort: SortParam = "score",
    order: OrderParam = "desc",
    limit: LimitParam = 50,
    offset: OffsetParam = 0,
) -> LeadPage:
    return await lead_store.list_leads(session, filters, sort, order, limit, offset)


@router.get(
    "/export",
    response_model=None,
    response_class=Response,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="Download the filtered leads as a CSV file",
    description=(
        "Takes the same filters and sort as the list. UTF-8 with a byte order mark, so Excel "
        "reads it. Over 2000 rows it answers 413 `too_many_rows`. A cell that starts with "
        "`=`, `+`, `-`, `@`, a tab or a carriage return gets a leading apostrophe, so a "
        "spreadsheet never runs it as a formula."
    ),
    responses={
        200: {
            "description": "The CSV file",
            "content": {"text/csv": {"schema": {"type": "string"}}},
            "headers": {
                "Content-Disposition": {
                    "description": "attachment; filename=leads-YYYY-MM-DD.csv",
                    "schema": {"type": "string"},
                }
            },
        }
    },
)
async def export_leads(
    session: SessionDep,
    filters: Filters,
    sort: SortParam = "score",
    order: OrderParam = "desc",
) -> Response:
    rows = await lead_store.export_rows(session, filters, sort, order)
    return Response(
        content=lead_store.render_csv(rows),
        media_type="text/csv",
        headers={
            "Content-Disposition": f"attachment; filename={lead_store.export_filename()}",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get(
    "/facets",
    response_model=LeadFacets,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="What the filters offer, with counts",
    description=(
        "Takes the same filters as the list. Each count applies every active filter except "
        "its own, so a filter shows what choosing it would give."
    ),
)
async def lead_facets(session: SessionDep, filters: Filters) -> LeadFacets:
    return await lead_store.lead_facets(session, filters)


@router.get(
    "/map",
    response_model=MapOut,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="Pins for the map",
    description=(
        "Up to 2000 leads that match the filters. The places are approximate: the centre of "
        "the suburb (or the city), moved a little so pins don't sit on top of each other."
    ),
)
async def lead_map(session: SessionDep, filters: Filters) -> MapOut:
    return await lead_store.map_points(session, filters)


@router.get(
    "/marks",
    response_model=LeadMarkCounts,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="How the leads are marked: Would call, Wouldn't call and not marked",
    description=(
        "Counts the leads that match the filters by their mark (PLAN-V29 T1-4): Would call "
        "(`useful` true), Wouldn't call (false) and not marked (null), with how many Wouldn't "
        "call marks gave each reason. Takes the same filters as the list, so send the ones the "
        "page lists its leads with: Results' own, or `run_id` (and the run page's `tier` choice) "
        "for one run's leads, where every lead of the run counts. Free: our database only."
    ),
)
async def lead_marks(session: SessionDep, filters: Filters) -> LeadMarkCounts:
    return await lead_store.mark_counts(session, filters)


@router.get(
    "/reject-reasons",
    response_model=RejectReasonCounts,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="How many leads were rejected for each reason",
    description=(
        "Counts the rejected leads by reason, over the last `days` days (90 by default), by when "
        "the lead was last changed. Every reason is listed, most used first. Test leads are left "
        "out. The counts show which rule to tune (PLAN-V9 D1)."
    ),
)
async def reject_reasons(
    session: SessionDep,
    days: Annotated[int, Query(ge=1, le=365, description="How many days back")] = 90,
) -> RejectReasonCounts:
    return await lead_store.reject_reason_counts(session, days)


# Delete and its Undo: anyone who may Watch and Reject (choice 10). Restore also needs `AdminDep`.
DELETES = [Depends(need("lead_finder.results", write=True))]
LEAD_ERRORS = "One of the leads isn't there: 404 `lead_not_found`. Nothing changes then."


@router.post(
    "/delete",
    response_model=LeadsDeleted,
    dependencies=DELETES,
    summary="Delete leads: move them to the recycle bin",
    description=(
        "One lead, or up to 100 ticked. Each moves to the recycle bin: every list leaves it out "
        "(Results with its facets, map and export, Home, Companies, Look-alikes and Reporting), "
        "and its card still opens by its id, marked deleted. The rules still read it, so a "
        "rejected lead still keeps its company out, and its company isn't researched again "
        "within 30 days (to research it again, reset its run). A lead sent to HubSpot stays in "
        "HubSpot: `in_hubspot` counts them. A lead deleted before is left alone. Free. Undo "
        "sends back `lead_ids` and `deleted_at`. A Viewer gets 403 `viewer_read_only`. "
        + LEAD_ERRORS
    ),
)
async def delete_leads(
    body: LeadPick, session: SessionDep, auth: SignedInDep, now: NowDep
) -> LeadsDeleted:
    by = auth.user.id if auth is not None else None
    return await recycle.delete_leads(session, body.lead_ids, by=by, now=now)


@router.post(
    "/delete/undo",
    response_model=LeadsRestored,
    dependencies=DELETES,
    summary="Undo a Delete of leads",
    description=(
        "The leads the Delete made at `deleted_at` come back to every list. A lead deleted at "
        "another moment, or not deleted, is left alone, so a second click changes nothing, and so "
        "is a lead its run's Delete moved (the run's Undo brings it back). "
        + UNDO_RULE
        + " Later, an Admin can restore them. "
        + LEAD_ERRORS
    ),
)
async def undo_delete_leads(
    body: LeadDeleteUndo, session: SessionDep, auth: SignedInDep, now: NowDep
) -> LeadsRestored:
    return await recycle.undo_leads(session, body.lead_ids, body.deleted_at, who=auth, now=now)


@router.post(
    "/delete/restore",
    response_model=LeadsRestored,
    dependencies=DELETES,
    summary="Restore deleted leads",
    description=(
        "Admins only (403 `admin_only`): these leads come back from the recycle bin, whenever "
        "they were deleted, alone or with their run. A lead that isn't deleted is left alone. "
        + LEAD_ERRORS
    ),
)
async def restore_leads(body: LeadPick, session: SessionDep, auth: AdminDep) -> LeadsRestored:
    return await recycle.restore_leads(session, body.lead_ids)


@router.get(
    "/{lead_id}/profile",
    response_model=LeadProfile,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="The one-page profile of a Tier A lead",
    description=(
        "Everything Levi's section 9 lists for a lead, in one answer, for the print view: the "
        "tier, score and confidence, the headcount and space, the signs, the dampeners, the "
        "current office, why now, the Contour angle, who to contact, the opener and what changed. "
        "404 for an unknown lead, and 409 `not_tier_a` for a lead that isn't Tier A."
    ),
    responses={404: {"description": "No such lead"}, 409: {"description": "Not Tier A"}},
)
async def get_profile(session: SessionDep, lead_id: uuid.UUID) -> LeadProfile:
    profile = await lead_store.get_profile(session, lead_id)
    if profile is None:
        raise Problem(404, *lead_store.NOT_FOUND)
    return profile


@router.get(
    "/{lead_id}",
    response_model=LeadDetail,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="One lead card",
    description=(
        "A deleted lead's card still opens (`deleted_at` says when it moved to the recycle "
        "bin), so a link to it keeps working. 404 for an unknown lead."
    ),
)
async def get_lead(lead_id: uuid.UUID, session: SessionDep) -> LeadDetail:
    detail = await lead_store.get_detail(session, lead_id)
    if detail is None:
        raise Problem(404, *lead_store.NOT_FOUND)
    return detail


@router.patch(
    "/{lead_id}",
    response_model=LeadDetail,
    dependencies=[Depends(need("lead_finder.results", write=True))],
    summary="Change a lead's status, note or mark",
    description=(
        "A merge patch: a field you leave out stays as it is, and `null` clears it. `status` "
        "is new, watching or rejected, and rejecting needs `reject_reason` (and `reject_note` "
        "for the reason other). Leaving rejected clears both. The mark (PLAN-V29 T1-4), from "
        "the card or a Results row: `useful` true is Would call, false is Wouldn't call, and "
        "`useful_reason` says why not, with Wouldn't call only (422 on `body.useful_reason` "
        "beside any other mark, or for a word not in the list). Would call and `null` clear "
        "the reason. Setting the status to `new` removes the lead's outcome from memory; any "
        "other change replaces it. Returns the updated lead, so the Undo button can send back "
        "the exact values it had. A Viewer gets 403 `viewer_read_only`."
    ),
)
async def patch_lead(
    lead_id: uuid.UUID, body: LeadPatch, session: SessionDep, embedder: EmbedderDep
) -> LeadDetail:
    return await lead_store.patch_lead(session, embedder, lead_id, body)


@router.get(
    "/{lead_id}/similar",
    response_model=SimilarOut,
    dependencies=[Depends(need("lead_finder.results"))],
    summary="Companies that look like this lead",
    description=(
        "Compares this lead's profile with HubSpot companies that have a deal and with other "
        "researched leads. Local only: nothing goes to Claude. Answers 200 with `basis: none` "
        "when the lead has no profile yet, and 404 only for an unknown lead."
    ),
)
async def similar_leads(lead_id: uuid.UUID, session: SessionDep) -> SimilarOut:
    return await similar_for(session, lead_id)


@router.post(
    "/{lead_id}/hubspot-match",
    response_model=LeadDetail,
    dependencies=[Depends(need("lead_finder.results", write=True))],
    summary="Settle a possible HubSpot match: the same company, or new",
    description=(
        "For a lead whose HubSpot status is `possible_match` (PLAN-V27 T1-3). `pick: same` with "
        "the `hubspot_id` of one of its candidates links the lead to that company: its status "
        "becomes the company's own, or `quiet` when nobody has worked it for "
        "`hubspot_quiet_months`. `pick: new` says it isn't in HubSpot. The card is judged again "
        "with its saved facts, and says who settled it. Free: our HubSpot copy only. Answers 404 "
        "for an unknown lead, 409 `not_a_maybe` when it isn't a possible match (already "
        "settled), 422 `not_a_candidate` for another company, and 409 `hubspot_company_gone` "
        "when that company left our copy."
    ),
)
async def settle_hubspot_match(
    lead_id: uuid.UUID, body: HubSpotPick, session: SessionDep, auth: SignedInDep
) -> LeadDetail:
    by = (auth.user.name or auth.user.email) if auth is not None else "a person on this computer"
    settings = await effective_settings(session)
    card = await pick_match(
        session,
        lead_id,
        body.pick,
        body.hubspot_id,
        by=by,
        rules=load_rules(),
        quiet_months=settings.hubspot_quiet_months,
        today=datetime.now(MELBOURNE).date(),
    )
    if card is None:
        raise Problem(404, *lead_store.NOT_FOUND)
    detail = await lead_store.get_detail(session, lead_id)
    if detail is None:  # the lead was deleted a moment ago
        raise Problem(404, *lead_store.NOT_FOUND)
    return detail


@router.post(
    "/{lead_id}/override-exclusion",
    response_model=LeadDetail,
    dependencies=[Depends(need("lead_finder.results", write=True))],
    summary="Judge an excluded lead again, without its exclusion",
    description=(
        "For a lead a rule left out (Levi's exclusions: a law firm, a government department, a "
        "big bank...). Judges its saved facts again as if the rule didn't apply, and saves the "
        "new result and score. The card keeps `excluded`, now with who did it and when. Free: "
        "no search and no Claude. Answers 404 for an unknown lead, 409 `not_excluded` when no "
        "rule left it out, and 409 `already_overridden` when it was done before."
    ),
)
async def override_exclusion(
    lead_id: uuid.UUID, session: SessionDep, auth: SignedInDep
) -> LeadDetail:
    by = (auth.user.name or auth.user.email) if auth is not None else "a person on this computer"
    card = await override.override_exclusion(session, lead_id, by, load_rules())
    if card is None:
        raise Problem(404, *lead_store.NOT_FOUND)
    detail = await lead_store.get_detail(session, lead_id)
    if detail is None:  # the lead was deleted a moment ago
        raise Problem(404, *lead_store.NOT_FOUND)
    return detail
