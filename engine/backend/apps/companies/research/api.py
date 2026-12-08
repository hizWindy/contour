"""The Research routes (PLAN-V29 T3-2, choices 18, 19 and 21), under
/api/v1/companies/research.

Behind the Research tick (`companies.research`): reading needs it, and starting needs it and is
never a Viewer's. The engine is the Lead Finder's research of one company, reached through the
core hook for everyone with the tick, so a person without the Lead Finder tick researches too
(choice 17). Its findings reach them through this project's relay (choice 21): the run's own feed
checks the Lead Finder's tick.

- `GET /current`: a company's current report, a research of it going now, and the one question.
- `GET /reports`: every report, mine or my team's, newest first, searchable by company, one row
  a company with its earlier tries inside (PLAN-V36 T4-2).
- `POST /reports`: start one (with an Idempotency-Key).
- `GET /reports/{id}`: one report, with its body once done, and its page's side panel (who to
  call, the company in HubSpot and its Growth part, PLAN-V32 choice 27).
- `GET /reports/{id}/findings`: its findings as they arrive (server-sent events).

The services are `reports.py` (reads, and the start's answer) and `service.py` (the start, and
the fill when a run ends). Two rules from `core/api/runs.py`: the run manager is looked up inside
a route, so a bad request is a 422 first; and the stream never holds a request's session.
"""

import json
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Final

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.api_assistant import run_estimate
from apps.companies.assistant_schemas import RESEARCH_CITY_MAX_CHARS, RESEARCH_NAME_MAX_CHARS
from apps.companies.deps import LeadsDep
from apps.companies.research import reports
from apps.companies.research.models import HUBSPOT_ID_CHARS
from apps.companies.research.schemas import (
    WEBSITE_MAX_CHARS,
    CurrentReport,
    ReportOut,
    ReportPage,
    ReportWho,
    ResearchStarted,
    ResearchStartIn,
)
from apps.companies.research.service import Engine, company_from, research_engine
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.models import INT32_MAX, OFFSET_MAX, SafeText
from core.api.runs import (
    HEARTBEAT_SECONDS,
    IDEMPOTENCY_PATTERN,
    SEND_TIMEOUT_SECONDS,
    WatchedStream,
    last_event_id_of,
    manager_of,
)
from core.api.signin import NowDep
from core.db.engine import get_sessionmaker
from core.runs.schemas import dump_event
from core.runs.types import EventStream

router = APIRouter(prefix="/research")

READ: Final = need("companies.research")
START: Final = need("companies.research", write=True)
# The run's events a research shows (choice 21): each finding as it arrives, how its company
# ended, and the run's end. Nothing else of the run.
RELAYED: Final = frozenset(
    {"finding", "company_done", "company_failed", "company_skipped", "run_finished"}
)
HUBSPOT_ID_PATTERN: Final = rf"^[0-9]{{1,{HUBSPOT_ID_CHARS}}}$"

Name = Annotated[
    SafeText,
    Query(
        max_length=RESEARCH_NAME_MAX_CHARS,
        description="The company's name, as typed. Not needed with `hubspot_id`",
        examples=["Northwind"],
    ),
]
City = Annotated[
    SafeText | None,
    Query(max_length=RESEARCH_CITY_MAX_CHARS, description="Its city, if known"),
]
Website = Annotated[
    SafeText | None,
    Query(max_length=WEBSITE_MAX_CHARS, description="Its website, if known, for the key"),
]
HubSpotId = Annotated[
    str | None,
    Query(pattern=HUBSPOT_ID_PATTERN, description="The HubSpot company, when picked"),
]


def engine_of(request: Request) -> Engine | None:
    """The project that researches companies, for everyone with the Research tick."""
    return research_engine(getattr(request.app.state, "apps", []))


@asynccontextmanager
async def short_session(request: Request) -> AsyncIterator[AsyncSession]:
    """A session for one short read, closed before a stream starts."""
    factory = getattr(request.app.state, "session_factory", None) or get_sessionmaker()
    async with factory() as session:
        yield session


class FindingsStream(WatchedStream):
    """The run's events, only those in `RELAYED`, as the run's own stream sends them."""

    @staticmethod
    async def _messages(stream: EventStream) -> AsyncIterator[dict[str, str]]:
        try:
            async for event in stream:
                if event.type in RELAYED:
                    yield {
                        "id": str(event.seq),
                        "data": json.dumps(dump_event(event), separators=(",", ":")),
                    }
        finally:
            await stream.aclose()


@router.get(
    "/current",
    response_model=CurrentReport,
    dependencies=[Depends(READ)],
    summary="What we already have on a company",
    description=(
        "Free, at once, with no Claude request (PLAN-V29 choices 18 and 19). The company is a "
        "HubSpot company picked from our copy (`hubspot_id`), or a name with its city and website "
        "if known. `known` is what we already know, as the Assistant's research card says it: "
        "HubSpot's view from our copy, then (only with a Lead Finder tick) its lead card from the "
        "last 30 days and Property Daily's lease end and size. The company page and call prep use "
        'it with `hubspot_id` for "Research: 3 days ago" or "Research this company". `report` is '
        "its current report: the newest finished one, `fresh` while it is "
        "younger than `reuse_days` (it then opens at once, with Research again). `running` is a "
        "research of it going now: starting another gives this one back. `question` is the one "
        "question a new research asks, because it spends money, with `cost_usd` from past "
        "research or the plan's US$0.40. 404 `company_not_found` for a HubSpot id our copy doesn't "
        "have; 422 `research_name` with neither a name nor a HubSpot id. Needs the Research tick."
    ),
)
async def read_current(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    leads: LeadsDep,
    now: NowDep,
    name: Name = "",
    city: City = None,
    website: Website = None,
    hubspot_id: HubSpotId = None,
) -> CurrentReport:
    company = await company_from(
        session, name=name, city=city, website=website, hubspot_id=hubspot_id
    )
    return await reports.current(
        session,
        company,
        engine=engine_of(request),
        auth=auth,
        leads=leads,
        settings=settings,
        now=now,
        estimate=run_estimate(request),
    )


@router.get(
    "/reports",
    response_model=ReportPage,
    dependencies=[Depends(READ)],
    summary="Research reports",
    description=(
        "Every report, newest first, a page at a time (PLAN-V29 choice 18), one row a company "
        "(PLAN-V36 T4-2): its newest research, with `tries` and its `earlier` ones (at most 10), "
        "so a retry after one that didn't finish or a Research again never adds a row. `total` "
        "counts companies. `who`: `all` (the "
        "default), `mine` (the ones I started) or `team` (started by the people in my HubSpot "
        "teams, as Meetings' My team reads them). `q` finds a company by its name or domain. "
        "`lead_id` gives the report made from that lead card, for the card's Findings tab. "
        "Mine and My team need sign-in and a HubSpot link: when they can't pick anything out, "
        "`empty_reason` says why. A report still running whose run is over is filled first. "
        "Needs the Research tick."
    ),
)
async def list_reports(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    who: Annotated[ReportWho, Query(description="all, mine or team")] = "all",
    q: Annotated[
        SafeText, Query(max_length=120, description="Part of a company's name or domain")
    ] = "",
    limit: Annotated[int, Query(ge=1, le=100, description="Reports on a page")] = 25,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX, description="Reports to skip")] = 0,
    lead_id: Annotated[
        uuid.UUID | None,
        Query(description="Only the report made from this lead card: the card's Findings link"),
    ] = None,
) -> ReportPage:
    return await reports.report_page(
        session,
        engine=engine_of(request),
        auth=auth,
        settings=settings,
        now=now,
        who=who,
        q=q,
        limit=limit,
        offset=offset,
        lead_id=lead_id,
    )


@router.post(
    "/reports",
    response_model=ResearchStarted,
    status_code=201,
    dependencies=[Depends(START)],
    summary="Research a company",
    description=(
        "Starts a research of one company in the background and answers its report at once, "
        "`running` (PLAN-V29 choices 17 to 19). It is the same Lead Finder run of one company "
        "the Assistant starts: the People lane behind people's own requests, at most 2 Claude "
        "requests at once, each finding as it arrives (GET /reports/{report_id}/findings), and "
        "the company cap, the run cap and the daily limit stop it as they stop any run. About "
        "US$0.40 a company (TBC). The report is filled when the run ends, with nobody watching. "
        "A HubSpot company picked from our copy (`hubspot_id`) keys and names the report by our "
        "copy, and the run researches the name in the box, as the Assistant sends the rep's own "
        "words: HubSpot's spelling goes to Claude only while HubSpot names may go there. The "
        "person asked, so it runs either way. Its run is marked as from HubSpot, so Signal Hire "
        "hears the name only while HubSpot names may go there too (PLAN-V29 T3-5). A typed "
        "website goes in the report's key. While a research of the same company is going, this "
        "answers that one with `started` false (200) and starts nothing. Send an "
        "`Idempotency-Key`: the same key and body give back the first report. Needs the "
        "Research tick, and a Viewer gets 403 `viewer_read_only`. Another run going never stops "
        "it (PLAN-V36 choice 1). 404 `company_not_found`; 409 `too_many_runs` only past the run "
        "engine's safety net ('Too many runs are going at once (20). Try again in a few "
        "minutes.'), `idempotency_key_reused` for a key sent with another body; 422 "
        "`research_name` for a name or city that can't be researched; 503 "
        "`runs_not_ready` while the run engine isn't running, `research_unavailable` when no "
        "project researches."
    ),
    responses={200: {"model": ResearchStarted, "description": "One was already going"}},
)
async def start_research(
    body: ResearchStartIn,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    idempotency_key: Annotated[
        str | None,
        Header(
            min_length=1,
            max_length=64,
            pattern=IDEMPOTENCY_PATTERN,
            description="Any unique text (a UUID is fine), made when the box asks. The same key "
            "and body give back the first report",
        ),
    ] = None,
) -> ResearchStarted:
    started = await reports.start(
        session,
        body,
        runs=manager_of(request),
        engine=engine_of(request),
        auth=auth,
        settings=settings,
        now=now,
        idempotency_key=idempotency_key,
    )
    if not started.started:
        response.status_code = 200
    return started


@router.get(
    "/reports/{report_id}",
    response_model=ReportOut,
    dependencies=[Depends(READ)],
    summary="One research report",
    description=(
        "One report, with its body once done (`report`, core's `CompanyReport`): the facts with "
        "their sources, the signs, the result, tier and score, Why now and the findings. Once "
        "done it also has the page's side panel (PLAN-V32), worked out free at each read: "
        "`who_to_call` (up to 3, with HubSpot marks only for a person with the Companies tick), "
        "`hubspot` (the company in our HubSpot copy, only with the Companies tick) and `growth` "
        "(the company page's Growth part). A report still running whose run is over is filled "
        "first. 404 `report_not_found`. Needs the Research tick."
    ),
)
async def read_report(
    report_id: uuid.UUID,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    leads: LeadsDep,
    now: NowDep,
) -> ReportOut:
    return await reports.one(
        session,
        report_id,
        engine=engine_of(request),
        auth=auth,
        leads=leads,
        settings=settings,
        now=now,
    )


@router.get(
    "/reports/{report_id}/findings",
    response_model=None,
    response_class=Response,
    dependencies=[Depends(READ)],
    summary="A research's findings as they arrive (server-sent events)",
    description=(
        "The research's run, relayed for everyone with the Research tick (PLAN-V29 choice 21), "
        "with or without the Lead Finder tick: after replaying the saved events after `after` "
        "(or the `Last-Event-ID` header, whichever is higher), each `finding` as it arrives, "
        "then `company_done` (or `company_failed`, `company_skipped`) and `run_finished`, which "
        "ends it. Nothing else of the run. Each message has an `id` (the run's seq) and `data` "
        "(the event as JSON, a `RunEvent`) and no `event:` line, so read it with "
        "`EventSource.onmessage`. 204 once the run is over with nothing left to replay, so the "
        "browser stops asking; then GET the report. 404 `report_not_found`, 429 when too many "
        "people are watching."
    ),
    responses={
        200: {
            "description": "Server-sent events: an `id:` line and a `data:` line, one `RunEvent`",
            "content": {"text/event-stream": {"schema": {"type": "string"}}},
        },
        204: {"description": "The run is over and has no event after `after`"},
        429: {"description": "Too many people are watching"},
    },
)
async def stream_findings(
    report_id: uuid.UUID,
    request: Request,
    after: Annotated[
        int, Query(ge=0, le=INT32_MAX, description="Only events with a higher seq")
    ] = 0,
    last_event_id: Annotated[
        str | None, Header(description="Sent by the browser when it reconnects")
    ] = None,
) -> Response:
    async with short_session(request) as session:
        run_id = await reports.run_of(session, report_id)
    if run_id is None:
        return Response(status_code=204)  # its run is no longer kept: nothing to relay
    manager = manager_of(request)
    start = max(after, last_event_id_of(last_event_id))
    if await manager.stream_is_over(run_id, start):
        return Response(status_code=204)
    stream = await manager.subscribe(run_id, start)
    return FindingsStream(stream, ping=HEARTBEAT_SECONDS, send_timeout=SEND_TIMEOUT_SECONDS)
