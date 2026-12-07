"""Ops' routes, under /api/v1/ops (PLAN-V35 Part 4).

Every route needs the Ops tick, `ops.jobs` ("See and update jobs"): the project's own guard
refuses anyone with no Ops tick, and each route names the tick again. A Viewer with the tick can
look but not change: every route that writes says `write=True`.

Every write to a job that is there takes the job's `version` and refuses an old one (409
`job_changed`): the edit, the stage move and the three variation writes in the body, the delete
in the address (`?version=`), as a DELETE carries no body. Bringing a job back is the one that
takes none: nothing else can change a deleted job, so it has nothing to undo.

A route checks the request and calls `jobs.py` (the logic), `from_deals.py` (a deal's job) or
`csv_load.py` (the old tool's file). The fixed paths (`/jobs/this-week`, `/jobs/csv/...`,
`/jobs/from-deal/...`) come before `/jobs/{job_id}`.
"""

import asyncio
import json
import uuid
from datetime import date
from typing import Annotated, Final

from fastapi import APIRouter, Depends, Form, Path, Query, UploadFile

from apps.ops import csv_load, from_deals, jobs
from apps.ops.job_store import JobFilters, Sort
from apps.ops.rules import STAGE_LABELS, STAGES, Stage, is_open
from apps.ops.schemas import (
    VERSION_MAX,
    VERSION_WORDS,
    FromDealOut,
    JobClientsOut,
    JobCsvLoadOut,
    JobCsvPreviewOut,
    JobEdit,
    JobIn,
    JobOut,
    JobPeopleOut,
    JobsOut,
    JobStageIn,
    JobStageOut,
    JobStagesOut,
    ThisWeekOut,
    VariationDecisionIn,
    VariationEdit,
    VariationIn,
)
from core.api.access import SignedInDep, check_include_deleted, need
from core.api.deps import SessionDep
from core.api.errors import Problem
from core.api.signin import NowDep
from core.auth.features import is_admin
from core.auth.sessions import AuthContext

router = APIRouter()

READ = Depends(need("ops.jobs"))
WRITE = Depends(need("ops.jobs", write=True))

PAGE: Final = 50
PAGE_MAX: Final = 200
WORD_MAX: Final = 100
HUBSPOT_ID: Final = r"^[A-Za-z0-9_-]{1,32}$"

NO_TICK: Final = "403 `feature_not_allowed` without the Ops tick."
VIEWER: Final = "403 `viewer_read_only` for a Viewer. " + NO_TICK
STALE: Final = (
    "Send the job's `version` as you read it: 409 `job_changed` when someone else changed the "
    "job since. "
)
GONE: Final = "404 `job_not_found` for a job that isn't there or is deleted. "

JobId = Annotated[uuid.UUID, Path(description="The job's id")]
JobVersion = Annotated[int, Query(ge=1, le=VERSION_MAX, description=VERSION_WORDS)]
VariationId = Annotated[uuid.UUID, Path(description="The variation's id")]


def actor_of(auth: AuthContext | None) -> jobs.Actor:
    """Who is asking. With sign-in off there is nobody, and everything is open."""
    if auth is None:
        return jobs.Actor(user_id=None, admin=True)
    return jobs.Actor(user_id=auth.user.id, admin=is_admin(auth.user.role))


def admins_only() -> Problem:
    return Problem(
        403, "Admins only", "Only an Admin can bring a deleted job back.", code="admin_only"
    )


@router.get(
    "/stages",
    response_model=JobStagesOut,
    summary="The stages a job moves through",
    description=(
        "Design and approvals, Ordering, On site, Handover and Done, in that order, each with "
        "its key and the words on screen, for the list's filter and a job's stage picker. Free: "
        "fixed by code. 403 `feature_not_allowed` without the Ops tick."
    ),
    dependencies=[READ],
)
async def list_stages() -> JobStagesOut:
    return JobStagesOut(
        stages=[
            JobStageOut(key=stage, label=STAGE_LABELS[stage], open=is_open(stage))
            for stage in STAGES
        ]
    )


@router.get(
    "/managers",
    response_model=JobPeopleOut,
    summary="Who can be a job's project manager",
    description=(
        "Every active account with the Ops tick that isn't a Viewer (Admins have every tick), by "
        "name. Names only: never an email. " + NO_TICK
    ),
    dependencies=[READ],
)
async def list_managers(session: SessionDep) -> JobPeopleOut:
    return await jobs.managers(session)


@router.get(
    "/clients",
    response_model=JobClientsOut,
    summary="Find a client in our HubSpot copy, to add a job by hand",
    description=(
        "The companies whose name holds the word: names that start with it first, then A to Z, "
        "at most 20. An empty word finds none. It reads our copy only: nothing asks HubSpot. "
        + NO_TICK
    ),
    dependencies=[READ],
)
async def find_clients(
    session: SessionDep,
    q: Annotated[str, Query(max_length=WORD_MAX, description="A word in the company's name")] = "",
) -> JobClientsOut:
    return await jobs.clients(session, q)


@router.get(
    "/jobs",
    response_model=JobsOut,
    summary="The Jobs list, paged and filtered",
    description=(
        "Each job with its client, site, project manager, stage, handover dates, budget, spent, "
        "% done, variations waiting (how many and their cents), on time or late, and over "
        "budget. Open jobs come first, the soonest handover first. Every filter left out lists "
        "everything; filters add up (all must hold). `include_deleted` is for an Admin (403 "
        "`admin_only`). " + NO_TICK
    ),
    dependencies=[READ],
)
async def list_jobs(
    session: SessionDep,
    auth: SignedInDep,
    now: NowDep,
    stage: Annotated[
        list[Stage] | None, Query(description="One or more stages. Repeat it for more than one")
    ] = None,
    manager_id: Annotated[
        uuid.UUID | None, Query(description="Jobs of this project manager only")
    ] = None,
    unassigned: Annotated[bool, Query(description="true: jobs with no project manager")] = False,
    late: Annotated[
        bool | None, Query(description="true: late jobs. false: jobs on time (Done ones too)")
    ] = None,
    over_budget: Annotated[
        bool | None, Query(description="true: spent is more than the budget with variations")
    ] = None,
    open: Annotated[
        bool | None, Query(description="true: jobs not Done. false: Done jobs only")
    ] = None,
    variations_waiting: Annotated[
        bool | None, Query(description="true: jobs with a variation waiting for the client")
    ] = None,
    handover_from: Annotated[
        date | None,
        Query(description="The handover day (handed over, else expected, else agreed) from here"),
    ] = None,
    handover_to: Annotated[date | None, Query(description="... to here, both days counted")] = None,
    company_id: Annotated[
        str | None, Query(pattern=HUBSPOT_ID, description="Jobs of this HubSpot company")
    ] = None,
    q: Annotated[
        str | None,
        Query(max_length=WORD_MAX, description="A word in the client, the site or the deal name"),
    ] = None,
    sort: Annotated[
        Sort,
        Query(
            description=(
                "handover: open jobs first, the soonest handover first. newest: the newest job "
                "first. client: A to Z. stage: in the order of the stages"
            )
        ),
    ] = "handover",
    include_deleted: Annotated[
        bool, Query(description="Show deleted jobs too. Admins only")
    ] = False,
    limit: Annotated[int, Query(ge=1, le=PAGE_MAX)] = PAGE,
    offset: Annotated[int, Query(ge=0, le=1_000_000)] = 0,
) -> JobsOut:
    check_include_deleted(auth, include_deleted)
    filters = JobFilters(
        stages=tuple(stage or ()),
        manager_id=manager_id,
        unassigned=unassigned,
        late=late,
        over_budget=over_budget,
        open=open,
        variations_waiting=variations_waiting,
        handover_from=handover_from,
        handover_to=handover_to,
        company_id=company_id,
        q=q,
        include_deleted=include_deleted,
        sort=sort,
    )
    return await jobs.list_jobs(session, filters, now, limit=limit, offset=offset)


@router.post(
    "/jobs",
    response_model=JobOut,
    status_code=201,
    summary="Add a job by hand",
    description=(
        "The client is picked from our HubSpot copy (`hubspot_company_id`, from `GET "
        "/ops/clients`) or typed (`client_name`); one of the two is needed. Nothing is written "
        "to HubSpot. 422 names the field that is wrong. " + VIEWER
    ),
    dependencies=[WRITE],
)
async def add_job(session: SessionDep, auth: SignedInDep, now: NowDep, body: JobIn) -> JobOut:
    return await jobs.add_job(session, body, actor_of(auth), now)


@router.get(
    "/jobs/this-week",
    response_model=ThisWeekOut,
    summary='The "This week" box: handovers due, late jobs and the oldest variations',
    description=(
        "Handovers of open jobs in the 7 days from today (Melbourne), the soonest first; late "
        "jobs, the most days late first; and the variations waiting longest. At most 5 of each, "
        "with the full count. " + NO_TICK
    ),
    dependencies=[READ],
)
async def read_this_week(session: SessionDep, now: NowDep) -> ThisWeekOut:
    return await jobs.this_week(session, now)


def _columns(text: str | None) -> dict[str, str] | None:
    """The form's `columns` (JSON: which column is which), or None when it isn't sent."""
    if text is None or not text.strip():
        return None
    try:
        found = json.loads(text)
    except ValueError:
        found = None
    if (
        not isinstance(found, dict)
        or len(found) > len(csv_load.FIELDS)
        or not all(
            key in csv_load.FIELDS and isinstance(value, str) and len(value) <= 200
            for key, value in found.items()
        )
    ):
        raise Problem(
            422,
            csv_load.COLUMNS_TITLE,
            "Pick a column of the file for each field you want to load.",
            code="csv_columns",
        )
    return {str(key): str(value) for key, value in found.items()}


async def _sheet(file: UploadFile) -> csv_load.Sheet:
    """The uploaded file, read: at most 2 MB (413), and a CSV (422)."""
    data = await file.read(csv_load.MAX_BYTES + 1)
    if len(data) > csv_load.MAX_BYTES:
        raise csv_load.too_big()
    try:
        return await asyncio.to_thread(csv_load.read_sheet, data)
    except csv_load.CsvError as error:
        raise csv_load.bad_file(str(error)) from error


CSV_FORM: Final = (
    "A form upload: `file` (a CSV of at most 2 MB and 5,000 rows, its column names in the first "
    "row) and, optionally, `columns`: JSON that says which column is which, like "
    '`{"client": "Customer", "site": "Address"}` (keys: client, site, stage, manager, start_on, '
    "agreed_handover, expected_handover, budget, spent, percent_done, note; only client is "
    "needed). With no `columns`, the choice kept for this header is used, else a guess from the "
    "column names. "
)
CSV_ERRORS: Final = (
    "413 `csv_too_large` over 2 MB. 422 `csv_unreadable` for a file that isn't a CSV, and "
    "`csv_columns` for a column that isn't in the file. "
)


@router.post(
    "/jobs/csv/preview",
    response_model=JobCsvPreviewOut,
    summary="Preview the old tool's jobs from a CSV file",
    description=(
        CSV_FORM
        + "Nothing is saved. It answers the column choice it used, how many rows would load, "
        "how many are there already (same client and site), each row that can't be read with "
        "the reason, and the first 20 rows as jobs. `needs_columns` is true while no column is "
        "picked for the client: ask which column is which, then preview again. "
        + CSV_ERRORS
        + VIEWER
    ),
    dependencies=[WRITE],
)
async def preview_csv(
    session: SessionDep,
    file: UploadFile,
    columns: Annotated[str | None, Form(max_length=4000)] = None,
) -> JobCsvPreviewOut:
    sheet = await _sheet(file)
    return csv_load.preview_of(await csv_load.read(session, sheet, _columns(columns)))


@router.post(
    "/jobs/csv/load",
    response_model=JobCsvLoadOut,
    summary="Load the old tool's jobs from a CSV file",
    description=(
        CSV_FORM
        + "The rows that can be read load as jobs; the others are listed with the reason. A row "
        "whose client and site match a job that is there (deleted or not) isn't loaded again, "
        "so the same file can be loaded twice safely. The choice of columns is kept for this "
        "header. 422 `csv_columns` while no column is picked for the client. " + CSV_ERRORS + VIEWER
    ),
    dependencies=[WRITE],
)
async def load_csv(
    session: SessionDep,
    auth: SignedInDep,
    now: NowDep,
    file: UploadFile,
    columns: Annotated[str | None, Form(max_length=4000)] = None,
) -> JobCsvLoadOut:
    sheet = await _sheet(file)
    found = await csv_load.read(session, sheet, _columns(columns))
    return await csv_load.load(session, found, actor_of(auth), now)


@router.post(
    "/jobs/from-deal/{deal_id}",
    response_model=FromDealOut,
    summary="Open a won deal's job, or make it (Sales' Hand over to Ops)",
    description=(
        "The deal's job if it has one (`made` false), else a new one (`made` true): the deal's "
        "company as the client, its amount as the budget, at Design and approvals. Only a won "
        "deal of the Sales Pipeline makes a job: 409 `deal_not_won` otherwise, 404 "
        "`deal_not_found` for a deal our HubSpot copy doesn't have, and 409 `job_deleted` when "
        "the deal's job was deleted. Nothing is written to HubSpot. " + VIEWER
    ),
    dependencies=[WRITE],
)
async def job_from_deal(
    session: SessionDep,
    auth: SignedInDep,
    now: NowDep,
    deal_id: Annotated[str, Path(pattern=HUBSPOT_ID, description="The deal's id in HubSpot")],
) -> FromDealOut:
    actor = actor_of(auth)
    job_id, made = await from_deals.job_for_deal(session, deal_id, actor, now)
    return FromDealOut(job=await jobs.read_job(session, job_id, now, actor), made=made)


@router.get(
    "/jobs/{job_id}",
    response_model=JobOut,
    summary="One job, with its variations and its history",
    description=(
        "Everything the list row has, plus the note, the variations (the newest sent first) and "
        "the history (the newest first): when it was added, each stage move, each change of a "
        "handover date, the budget or the project manager, with who and when. A deleted job "
        "opens for an Admin only. " + GONE + NO_TICK
    ),
    dependencies=[READ],
)
async def read_job(session: SessionDep, auth: SignedInDep, now: NowDep, job_id: JobId) -> JobOut:
    return await jobs.read_job(session, job_id, now, actor_of(auth))


@router.patch(
    "/jobs/{job_id}",
    response_model=JobOut,
    summary="Change a job",
    description=(
        "Only the fields sent change. The stage has its own route. A change of a handover date, "
        "the budget or the project manager is kept in the history. "
        + STALE
        + GONE
        + "422 names the field that is wrong. "
        + VIEWER
    ),
    dependencies=[WRITE],
)
async def edit_job(
    session: SessionDep, auth: SignedInDep, now: NowDep, job_id: JobId, body: JobEdit
) -> JobOut:
    return await jobs.edit_job(session, job_id, body, actor_of(auth), now)


@router.post(
    "/jobs/{job_id}/stage",
    response_model=JobOut,
    summary="Move a job to another stage",
    description=(
        "The move is kept in the history with who and when. A move to Done keeps the day it was "
        "handed over (`handed_over_on`, else today in Melbourne; never after today) and sets "
        "the work to 100% done. A move back out of Done takes the day away. "
        + STALE
        + GONE
        + VIEWER
    ),
    dependencies=[WRITE],
)
async def change_stage(
    session: SessionDep, auth: SignedInDep, now: NowDep, job_id: JobId, body: JobStageIn
) -> JobOut:
    return await jobs.change_stage(session, job_id, body, actor_of(auth), now)


@router.delete(
    "/jobs/{job_id}",
    response_model=JobOut,
    summary="Delete a job (it is kept, and an Admin can bring it back)",
    description=(
        "Marks the job deleted. It leaves the list, Reporting and Today. Its won deal doesn't "
        "come back as a new job. The job's `version` goes in the address (`?version=`). "
        + STALE
        + GONE
        + VIEWER
    ),
    dependencies=[WRITE],
)
async def delete_job(
    session: SessionDep, auth: SignedInDep, now: NowDep, job_id: JobId, version: JobVersion
) -> JobOut:
    return await jobs.delete_job(session, job_id, version, actor_of(auth), now)


@router.post(
    "/jobs/{job_id}/restore",
    response_model=JobOut,
    summary="Bring a deleted job back",
    description=(
        "Admins only (403 `admin_only`). A job that isn't deleted is given back as it is. It "
        "takes no `version`: nothing else can change a deleted job, so there is no other change "
        "to undo. 404 `job_not_found` for a job that was never there. " + VIEWER
    ),
    dependencies=[WRITE],
)
async def restore_job(session: SessionDep, auth: SignedInDep, now: NowDep, job_id: JobId) -> JobOut:
    actor = actor_of(auth)
    if not actor.admin:
        raise admins_only()
    return await jobs.restore_job(session, job_id, actor, now)


@router.post(
    "/jobs/{job_id}/variations",
    response_model=JobOut,
    status_code=201,
    summary="Add a variation to a job",
    description=(
        "A change the client must approve: what it is, its amount in cents (below zero for a "
        "credit) and the day it was sent (today when left out; never after today). It starts "
        "as waiting. It answers the job as it stands, its `version` one higher. "
        + STALE
        + GONE
        + VIEWER
    ),
    dependencies=[WRITE],
)
async def add_variation(
    session: SessionDep, auth: SignedInDep, now: NowDep, job_id: JobId, body: VariationIn
) -> JobOut:
    return await jobs.add_variation(session, job_id, body, actor_of(auth), now)


@router.patch(
    "/jobs/{job_id}/variations/{variation_id}",
    response_model=JobOut,
    summary="Change a variation's words, amount or sent day",
    description=(
        "Only the fields sent change. It answers the job as it stands, its `version` one "
        "higher when something changed. 404 `variation_not_found` for a variation that isn't "
        "this job's. " + STALE + GONE + VIEWER
    ),
    dependencies=[WRITE],
)
async def edit_variation(
    session: SessionDep, now: NowDep, job_id: JobId, variation_id: VariationId, body: VariationEdit
) -> JobOut:
    return await jobs.edit_variation(session, job_id, variation_id, body, now)


@router.post(
    "/jobs/{job_id}/variations/{variation_id}/decide",
    response_model=JobOut,
    summary="Say what the client decided about a variation",
    description=(
        "`approved` or `declined`, with the day (today when left out; never after today or "
        "before the day it was sent). An approved variation is added to the budget the job is "
        "held against. `waiting` takes a decision back. It answers the job as it stands, its "
        "`version` one higher when something changed. 404 `variation_not_found` for a variation "
        "that isn't this job's. " + STALE + GONE + VIEWER
    ),
    dependencies=[WRITE],
)
async def decide_variation(
    session: SessionDep,
    now: NowDep,
    job_id: JobId,
    variation_id: VariationId,
    body: VariationDecisionIn,
) -> JobOut:
    return await jobs.decide_variation(session, job_id, variation_id, body, now)
