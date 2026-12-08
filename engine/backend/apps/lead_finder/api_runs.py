"""Lead Finder endpoints that start, describe, reset or delete runs: options, re-check, tests,
Reset and Delete.

The routes for the generic run engine (start, watch, stop) are in core/api/runs.py. These are the
Lead Finder's own. Like those, the routes that start a run look the run manager up inside the
route (`manager_of`), so a bad request is a 422 before an engine that isn't running is a 503.

Reset, its Undo and Restore (PLAN-V34 T1-2) are free: the logic is in `reset.py`. So are Delete,
its Undo and an admin's Restore (T1-3), in `recycle.py`.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from apps.lead_finder import recycle
from apps.lead_finder import reset as resets
from apps.lead_finder.options import build_run_options
from apps.lead_finder.rules import load_rules
from apps.lead_finder.run_sources import live_source_options
from apps.lead_finder.runs import not_approved
from apps.lead_finder.sanitize import clean_company_name
from apps.lead_finder.schemas import (
    ResetBack,
    ResetDone,
    ResetPreview,
    ResetUndo,
    RunDeletePreview,
    RunDeleteUndo,
    RunOptions,
    RunPick,
    RunsDeleted,
    RunsRestored,
    TestPage,
    TestReport,
)
from apps.lead_finder.tables import Lead
from apps.lead_finder.testing import list_testset_runs, report_of_testset
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.errors import Problem
from core.api.models import OFFSET_MAX
from core.api.runs import manager_of
from core.api.signin import AdminDep, NowDep, PlatformAdminDep
from core.claude.daily import cap_for
from core.runs.estimate import daily_left, spent_last_24h
from core.runs.schemas import RunOut

router = APIRouter()
APP = "lead_finder"


def _run_location(request: Request, run: RunOut) -> str:
    """The address of a run (`/api/v1/runs/<id>`), from this route's own address."""
    prefix = request.url.path.split("/lead-finder/", 1)[0]
    return f"{prefix}/runs/{run.id}"


@router.get(
    "/run-options",
    response_model=RunOptions,
    dependencies=[Depends(need("lead_finder.start_run"))],
    summary="What the Start page offers",
    description=(
        "Cities (with their areas and map centres), triggers, the 7 or 30 day choice, the "
        "modes (and whether each is approved), the company list limit, the caps in force, "
        "and the default choices."
    ),
)
async def get_run_options(session: SessionDep, settings: SettingsDep) -> RunOptions:
    # A run from the Start page asks Claude in the Runs lane: it may use 80% of today's limit
    # (PLAN-V36 choice 4)
    left = daily_left(cap_for(settings.daily_cap_usd, "runs"), await spent_last_24h(session))
    sources = await live_source_options(session, settings)
    return build_run_options(load_rules(), settings, left, sources)


@router.post(
    "/leads/{lead_id}/recheck",
    status_code=201,
    response_model=RunOut,
    dependencies=[Depends(need("lead_finder.start_run", write=True))],
    summary="Research this company again",
    description=(
        "Starts a one-company run that searches again even when memory is fresh, and returns "
        "the new run. It costs money, so the website asks first and offers no Undo."
    ),
)
async def recheck_lead(
    lead_id: uuid.UUID,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
) -> RunOut:
    lead = await session.get(Lead, lead_id)
    if lead is None:
        raise Problem(404, "Lead not found", "There is no lead with this id.")
    if lead.origin == "hubspot" and not settings.hubspot_names_to_claude_ok:
        raise not_approved()
    # The name Claude wrote first, else the cleaned name that was asked for.
    name = clean_company_name(lead.company) or clean_company_name(lead.company_key)
    if name is None:
        raise Problem(
            422,
            "This lead can't be researched again",
            "Its company name isn't usable. Start a new run with the name typed in.",
        )
    company = {"name": name, "city": lead.city, "website": lead.domain}
    await session.rollback()  # no connection is held while the run starts
    run = await manager_of(request).start(APP, "company", {"companies": [company], "recheck": True})
    response.headers["Location"] = _run_location(request, run)
    return run


@router.post(
    "/tests/run",
    status_code=201,
    response_model=RunOut,
    summary="Run the test set",
    description="A short way to start a `testset` run. Returns the run. Platform admin only.",
)
async def start_test_run(request: Request, response: Response, admin: PlatformAdminDep) -> RunOut:
    run = await manager_of(request).start(APP, "testset", {})
    response.headers["Location"] = _run_location(request, run)
    return run


@router.get(
    "/tests",
    response_model=TestPage,
    summary="Past test set runs, newest first",
    description="One summary for each run: companies matched out of expected, and the cost.",
)
async def list_tests(
    session: SessionDep,
    admin: PlatformAdminDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
) -> TestPage:
    return await list_testset_runs(session, limit, offset)


@router.get(
    "/tests/{run_id}",
    response_model=TestReport,
    summary="The report of one test set run",
    description="Each company: the result that was expected, the result it got, and the cost.",
)
async def get_test_report(
    run_id: uuid.UUID, session: SessionDep, admin: PlatformAdminDep
) -> TestReport:
    return await report_of_testset(session, run_id)


# --- Reset, its Undo and Restore (PLAN-V34 T1-2) ------------------------------------------------

# Whoever may Watch and Reject may reset or delete (choice 10). A Viewer gets 403
# `viewer_read_only`. A deleted run's Restore also needs `AdminDep`.
RESETS = [Depends(need("lead_finder.results", write=True))]
RUN_ERRORS = (
    "One of the runs isn't there, or isn't the Lead Finder's: 404 `run_not_found`. One is still "
    "going: 409 `run_going`. Nothing changes then."
)


@router.post(
    "/runs/reset/preview",
    response_model=ResetPreview,
    dependencies=RESETS,
    summary="What a Reset of these runs would do",
    description=(
        "The numbers for the Reset box: the untouched leads (status new) that become test leads, "
        "the leads that stay (sent to HubSpot, rejected or watched), the test leads already, the "
        "runs reset before (left alone), and the research cap, the most each company may cost if "
        "a later run researches it again. Free, and nothing changes. " + RUN_ERRORS
    ),
)
async def preview_reset(body: RunPick, session: SessionDep, settings: SettingsDep) -> ResetPreview:
    return await resets.preview(session, body.run_ids, settings.company_cap_usd)


@router.post(
    "/runs/reset",
    response_model=ResetDone,
    dependencies=RESETS,
    summary="Reset runs, so their companies can be researched again",
    description=(
        "One run, or up to 50 ticked. Each run's untouched leads (status new, not test leads "
        "already) become test leads: Results hides them and the rules ignore them, so the next "
        "runs can research their companies again, without the old notes. Leads someone watched, "
        "rejected or sent stay as they are. The run keeps its cost, as test spend, and shows who "
        "reset it and when. A run reset before is left alone. Free in itself, but the website "
        "asks first, because later runs may research these companies again. Undo sends back "
        "`run_ids` and `reset_at`. " + RUN_ERRORS
    ),
)
async def reset_runs(
    body: RunPick, session: SessionDep, auth: SignedInDep, now: NowDep
) -> ResetDone:
    by = auth.user.id if auth is not None else None
    return await resets.reset(session, body.run_ids, by=by, now=now)


@router.post(
    "/runs/reset/undo",
    response_model=ResetBack,
    dependencies=RESETS,
    summary="Undo a Reset",
    description=(
        "Every lead the Reset marked on these runs is a real lead again, and the runs lose their "
        "Reset label. Only the Reset made at `reset_at`: a run reset at another moment, or not "
        "reset, is left alone, so a second click changes nothing. "
        + resets.UNDO_RULE
        + " Later, Restore is the tool: it skips a company with a newer lead. "
        + RUN_ERRORS
    ),
)
async def undo_reset(
    body: ResetUndo, session: SessionDep, auth: SignedInDep, now: NowDep
) -> ResetBack:
    return await resets.undo(session, body.run_ids, body.reset_at, who=auth, now=now)


@router.post(
    "/runs/reset/restore",
    response_model=ResetBack,
    dependencies=RESETS,
    summary="Restore reset runs",
    description=(
        "Brings back exactly the leads each run's Reset marked, and the runs lose their Reset "
        "label. A lead whose company has a newer lead stays a test lead: `stayed_test` says how "
        "many. A run that isn't reset is left alone. " + RUN_ERRORS
    ),
)
async def restore_reset(body: RunPick, session: SessionDep) -> ResetBack:
    return await resets.restore(session, body.run_ids)


@router.post(
    "/runs/delete/preview",
    response_model=RunDeletePreview,
    dependencies=RESETS,
    summary="What a Delete of these runs would do",
    description=(
        "The numbers for the Delete box: the runs that move to the recycle bin (and those "
        "deleted before, left alone), their leads that move with them, of those the test leads, "
        "and their leads sent to HubSpot, which stay. Free, and nothing changes. " + RUN_ERRORS
    ),
)
async def preview_delete_runs(body: RunPick, session: SessionDep) -> RunDeletePreview:
    return await recycle.preview_runs(session, body.run_ids)


@router.post(
    "/runs/delete",
    response_model=RunsDeleted,
    dependencies=RESETS,
    summary="Delete runs: move them and their leads to the recycle bin",
    description=(
        "One run, or up to 50 ticked. Runs leaves each run out, and every list leaves out its "
        "leads, except the leads sent to HubSpot: they stay. The rules still read the leads, so "
        "their companies aren't researched again within 30 days (to research them again, reset "
        "the run). Each run's cost stays in every total. A run deleted before is left alone. "
        "Free. Undo sends back `run_ids` and `deleted_at`. A Viewer gets 403 "
        "`viewer_read_only`. " + RUN_ERRORS
    ),
)
async def delete_runs(
    body: RunPick, session: SessionDep, auth: SignedInDep, now: NowDep
) -> RunsDeleted:
    by = auth.user.id if auth is not None else None
    return await recycle.delete_runs(session, body.run_ids, by=by, now=now)


@router.post(
    "/runs/delete/undo",
    response_model=RunsRestored,
    dependencies=RESETS,
    summary="Undo a Delete of runs",
    description=(
        "The runs the Delete made at `deleted_at` come back, with the leads it moved. A run "
        "deleted at another moment, or not deleted, is left alone, so a second click changes "
        "nothing. " + resets.UNDO_RULE + " Later, an Admin can restore them. " + RUN_ERRORS
    ),
)
async def undo_delete_runs(
    body: RunDeleteUndo, session: SessionDep, auth: SignedInDep, now: NowDep
) -> RunsRestored:
    return await recycle.undo_runs(session, body.run_ids, body.deleted_at, who=auth, now=now)


@router.post(
    "/runs/delete/restore",
    response_model=RunsRestored,
    dependencies=RESETS,
    summary="Restore deleted runs",
    description=(
        "Admins only (403 `admin_only`): these runs come back from the recycle bin, with the "
        "leads their Delete moved. A lead deleted on its own stays in the bin. A run that isn't "
        "deleted is left alone. " + RUN_ERRORS
    ),
)
async def restore_runs(body: RunPick, session: SessionDep, auth: AdminDep) -> RunsRestored:
    return await recycle.restore_runs(session, body.run_ids)
