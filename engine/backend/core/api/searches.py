"""The search log endpoint: every Claude request, what it searched and what it cost."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field

from core.api.access import AppAccessDep
from core.api.deps import SessionDep
from core.api.models import OFFSET_MAX, OutModel, SafeText
from core.searches.service import list_searches, run_step_totals

router = APIRouter(prefix="/searches", tags=["searches"])


class SourceOut(OutModel):
    """A page the web tools returned for a request."""

    url: str
    title: str | None = None
    page_age: str | None = Field(None, description="How old the page says it is, as written")


class SearchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    app: str
    job_id: uuid.UUID | None = Field(description="A lead id (research) or a slice id (discovery)")
    run_id: uuid.UUID | None = Field(description="The run that asked, if any")
    subject: str | None
    step: str
    model: str
    prompt_version: str | None
    queries: list[str]
    sources: list[SourceOut]
    web_searches: int
    web_fetches: int
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int
    cache_write_tokens: int
    cost_usd: Decimal
    stop_reason: str | None
    answer_ok: bool
    note: str | None
    created_at: datetime


class SearchPage(BaseModel):
    total: int
    items: list[SearchOut]


@router.get("", response_model=SearchPage, summary="The search log, newest first")
async def get_searches(
    session: SessionDep,
    access: AppAccessDep,
    app: Annotated[SafeText | None, Query(max_length=64, examples=["lead_finder"])] = None,
    job_id: uuid.UUID | None = None,
    run_id: Annotated[uuid.UUID | None, Query(description="Only requests of this run")] = None,
    subject: Annotated[SafeText | None, Query(max_length=300, examples=["Seek"])] = None,
    step: Annotated[
        SafeText | None,
        Query(
            max_length=64,
            description="The start of the step: `search` finds search:property and search:people",
            examples=["search"],
        ),
    ] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
) -> SearchPage:
    apps: list[str] | None = None
    if app is not None:
        access.check(app)
    else:
        apps = access.allowed()  # only the projects this person may use
    rows, total = await list_searches(
        session,
        app=app,
        apps=apps,
        job_id=job_id,
        run_id=run_id,
        subject=subject,
        step_prefix=step,
        limit=limit,
        offset=offset,
    )
    return SearchPage(total=total, items=[SearchOut.model_validate(row) for row in rows])


class StepTotalOut(OutModel):
    """One step's requests in the run, summed."""

    step: str = Field(examples=["discover"])
    requests: int
    web_searches: int
    cost_usd: Decimal


class RunSearchTotals(OutModel):
    """Every request of one run, summed by step: the whole log, not a page of it."""

    run_id: uuid.UUID
    requests: int
    web_searches: int
    cost_usd: Decimal
    steps: list[StepTotalOut] = Field(
        description="One row a step the run used, by name. A run uses a few dozen steps at most."
    )


@router.get(
    "/totals",
    response_model=RunSearchTotals,
    summary="One run's requests and cost, summed by step",
    description="Every request the run made, summed by the server, so a cost split covers the "
    "whole log (PLAN-V36 choice 14). A run with no requests, or one this person may not see, "
    "has zeros.",
)
async def get_search_totals(
    session: SessionDep,
    access: AppAccessDep,
    run_id: Annotated[uuid.UUID, Query(description="The run to sum")],
) -> RunSearchTotals:
    steps = await run_step_totals(session, run_id, apps=access.allowed())
    return RunSearchTotals(
        run_id=run_id,
        requests=sum(step.requests for step in steps),
        web_searches=sum(step.web_searches for step in steps),
        cost_usd=sum((step.cost_usd for step in steps), Decimal(0)),
        steps=[StepTotalOut(**vars(step)) for step in steps],
    )
