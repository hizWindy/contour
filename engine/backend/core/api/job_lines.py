"""A deal's job and a company's jobs, for the other tabs' pages (PLAN-V35 T4-4):
`GET /api/v1/client-jobs/by-deal/{deal_id}` and `GET /api/v1/client-jobs/by-company/{company_id}`.

Any signed-in person may ask, from a deal's page or a company's page. The jobs come from the
project that keeps them (Ops), through core's hook (`core/job_lines.py`), and only for someone
with its tick: anyone else gets an empty list with `can_see` false, never an error, so the page
simply shows no jobs. The same when no project keeps jobs. Nothing here writes, and nothing waits
on Claude, HubSpot or a website.
"""

import logging
import uuid
from datetime import date
from typing import Annotated, Final

from fastapi import APIRouter, Path, Request
from pydantic import Field

from core import demo, job_lines
from core.api.access import SignedInDep, can_feature
from core.api.deps import SessionDep
from core.api.models import OutModel
from core.api.signin import NowDep

log = logging.getLogger(__name__)

router = APIRouter(prefix="/client-jobs", tags=["client jobs"])

HUBSPOT_ID: Final = r"^[A-Za-z0-9_-]{1,32}$"
QUIET: Final = (
    "Any signed-in person may ask. Without the Ops tick, or while Ops is off, it answers no jobs "
    "and `can_see` false: never an error. Free: it reads our own tables only."
)


class JobLineOut(OutModel):
    """One job, as a row on a deal's or a company's page."""

    id: uuid.UUID
    client_name: str = Field(examples=["Northwind"])
    site_address: str = Field(examples=["Level 3, 1 Sample Street, Melbourne"])
    stage: str = Field(description="design_approvals, ordering, on_site, handover or done")
    stage_label: str = Field(examples=["On site"])
    done: bool = Field(description="The job is Done")
    handover_day: date | None = Field(
        description="The day it was handed over, else the expected day, else the agreed one"
    )
    late: bool
    days_late: int
    over_budget: bool
    status_label: str = Field(description="On time, Late or Done", examples=["On time"])
    line: str = Field(
        description="The job in one line, ready to show",
        examples=["On site. Handover due Thu 10 Dec. On time."],
    )
    link: str = Field(description="The job's own page", examples=["/ops/jobs?job=3f2b9c1d"])


class JobLinesOut(OutModel):
    jobs: list[JobLineOut] = Field(
        description="Open jobs first, the soonest handover first. At most 20. Never a deleted one"
    )
    total: int = Field(description="How many there are in all")
    can_see: bool = Field(
        description=(
            "I have the tick that opens jobs. False: show nothing about jobs here, and no link "
            "to them"
        )
    )


async def _lines(
    request: Request,
    session: SessionDep,
    auth: SignedInDep,
    now: NowDep,
    *,
    deal_id: str | None = None,
    company_id: str | None = None,
) -> JobLinesOut:
    hook = job_lines.hook_of(demo.shown_apps(request.app))  # none while Ops is hidden
    if hook is None or not can_feature(auth, hook.feature):
        return JobLinesOut(jobs=[], total=0, can_see=False)
    found = await hook.read(
        session, now, deal_id=deal_id, company_id=company_id, limit=job_lines.LINES_MAX
    )
    return JobLinesOut(
        jobs=[JobLineOut.model_validate(line, from_attributes=True) for line in found.lines],
        total=found.total,
        can_see=True,
    )


@router.get(
    "/by-deal/{deal_id}",
    response_model=JobLinesOut,
    summary="A deal's job, for the deal's page",
    description=(
        "The job a won deal became, with its stage and handover: one job, or none when the deal "
        "has no job yet or its job was deleted. " + QUIET
    ),
)
async def jobs_of_deal(
    request: Request,
    session: SessionDep,
    auth: SignedInDep,
    now: NowDep,
    deal_id: Annotated[str, Path(pattern=HUBSPOT_ID, description="The deal's id in HubSpot")],
) -> JobLinesOut:
    return await _lines(request, session, auth, now, deal_id=deal_id)


@router.get(
    "/by-company/{company_id}",
    response_model=JobLinesOut,
    summary="A company's jobs, for the company's page",
    description=(
        "The jobs whose client is this HubSpot company: open ones first, the soonest handover "
        "first, then the Done ones. A job whose client was typed by hand isn't linked to a "
        "company, so it isn't here. " + QUIET
    ),
)
async def jobs_of_company(
    request: Request,
    session: SessionDep,
    auth: SignedInDep,
    now: NowDep,
    company_id: Annotated[str, Path(pattern=HUBSPOT_ID, description="The company's id in HubSpot")],
) -> JobLinesOut:
    return await _lines(request, session, auth, now, company_id=company_id)
