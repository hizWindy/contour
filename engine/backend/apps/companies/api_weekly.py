"""The weekly report's routes (PLAN-V35 T5-2), under /api/v1/companies/weekly-reports.

Behind the Call logs tick (`companies.call_logs`), which the weekly report follows (choice 3): a
person reads, edits and sends their own reports only. A Viewer may read, but never edits, sends
or starts a draft. Everyone's weeks are Reporting's route, behind its BD pipeline tick
(`GET /dashboards/bd/weekly-reports`, `apps/dashboards/weekly.py`).

No route here waits for Claude: "Draft it now" starts the draft in the background and the page
reads the report again until it is ready. Reading never starts a draft. Sending a report that is
late for the team's summary has it written again in the background, while that helper is switched
on (PLAN-V41 T3-7): the answer doesn't wait for it, and only Reporting's route shows it.
"""

import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, Response

from apps.companies import weekly_service as service
from apps.companies.weekly_report import WeeklyRunner, weekly_runner
from apps.companies.weekly_service import (
    PAGE_MAX,
    PAGE_SIZE,
    WeeklyDraftIn,
    WeeklyEditIn,
    WeeklyReportOut,
    WeeklyReportsOut,
    WeeklySendIn,
    WeekNumbersNowOut,
)
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.models import OFFSET_MAX
from core.api.signin import NowDep

router = APIRouter(prefix="/weekly-reports")

READS = need("companies.call_logs")
CHANGES = need("companies.call_logs", write=True)

ReportId = Annotated[uuid.UUID, Path(description="The report's id")]


def runner_of(request: Request) -> WeeklyRunner:
    """The app's weekly report runner, made on first use. A test puts its own in app.state."""
    return weekly_runner(request.app)


RunnerDep = Annotated[WeeklyRunner, Depends(runner_of)]


@router.get(
    "",
    response_model=WeeklyReportsOut,
    dependencies=[Depends(READS)],
    summary="My weekly reports, this week first",
    description=(
        "The signed-in person's own weekly reports, the newest week first, paged with `limit` "
        "(1 to 52) and `offset`. Each has code's four numbers (calls, first meetings, pre-reads "
        "sent, deals moved), the three answers, whether AI wrote part of it (`ai_written`), and "
        "`note`, one plain line on why there is no AI text. `week_start` and `week_end` are this "
        "week's (Melbourne time), and `opens_on` is the week the page opens on: last week's while "
        "that report isn't sent. With AI's daily fill on, this week's report is there from Monday "
        "5:00 pm: AI adds a few lines each weekday to the boxes that still hold its own last "
        "words, and for the others they wait in `waiting`. `can_draft` says whether 'Draft it "
        "now' would start this week's draft, and `ai_enabled` whether AI would write it (false: "
        "the draft has code's numbers only). `gets_report` is false, with `why_not` in plain "
        "words, for someone with "
        "no HubSpot user or whose weekly report an admin switched off. With sign-in off the "
        "list is empty. A draft a restart left running fails here, in plain words. Free: it "
        "reads saved rows only and never asks Claude. Behind the Call logs tick (403 "
        "`feature_not_allowed`); a Viewer may read it."
    ),
)
async def list_my_weekly_reports(
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    runner: RunnerDep,
    now: NowDep,
    limit: Annotated[int, Query(ge=1, le=PAGE_MAX)] = PAGE_SIZE,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
) -> WeeklyReportsOut:
    user = auth.user if auth is not None else None
    return await service.my_reports(
        session,
        user,
        runner=runner,
        now=now,
        limit=limit,
        offset=offset,
        ai_enabled=settings.ai_weekly_report_enabled,
    )


@router.post(
    "/draft",
    response_model=WeeklyReportOut,
    status_code=202,
    dependencies=[Depends(CHANGES)],
    summary="Draft it now",
    description=(
        "Starts the signed-in person's own draft for this week, or with `week_start` for last "
        "week: 202, `status` `drafting`. Read it every 2 seconds with GET "
        "/weekly-reports/{report_id} until it is `ready` or `failed`. Code counts the numbers "
        "first; then AI drafts the three answers from the person's own call notes and meetings, "
        "inside the weekly report's switch, its own limit for the day and the daily limit. "
        "While AI is off or at a limit the report is still made, with the numbers, empty "
        "answers and `note` saying why. AI text only goes in a box that still holds AI's own "
        "last words, or that is empty and AI never filled. 200 "
        "with the report as it is when there is nothing to draft: it is sent, has AI text "
        "already, or is being drafted now. One small Claude request, about US$0.03 (TBC). 409 "
        "`weekly_report_not_for_you` for someone who gets no weekly report (no HubSpot user, "
        "or switched off by an admin); 422 `weekly_report_week` for any other week. Behind the "
        "Call logs tick; a Viewer gets 403 `viewer_read_only`."
    ),
    responses={200: {"model": WeeklyReportOut, "description": "Nothing to draft: as it is"}},
)
async def draft_my_weekly_report(
    body: WeeklyDraftIn,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    runner: RunnerDep,
    now: NowDep,
) -> WeeklyReportOut:
    user = auth.user if auth is not None else None
    report, started = await service.draft_now(
        session, user, body, settings=settings, runner=runner, now=now
    )
    if not started:
        response.status_code = 200
    return report


@router.get(
    "/numbers",
    response_model=WeekNumbersNowOut,
    dependencies=[Depends(READS)],
    summary="One of my weeks in numbers, against the week before",
    description=(
        "The signed-in person's own week (`week_start`, a Monday: this week, or one of the 52 "
        "before it), also one with no report yet. `numbers` are code's four, up to now. `change` "
        "says how three of them stand against the week before. A week that is still going is "
        "counted up to our last copy of HubSpot (`until`), and the week before up to the same "
        "weekday and time. A finished week compares two whole weeks. `change` is null when there "
        "is nothing fair to compare. Free: it reads our own tables, never HubSpot or Claude, and "
        "saves nothing. 422 `weekly_report_week` for any other day; 409 "
        "`weekly_report_not_for_you` with sign-in off. Behind the Call logs tick; a Viewer may "
        "read it."
    ),
)
async def count_my_week(
    session: SessionDep,
    auth: SignedInDep,
    now: NowDep,
    week_start: Annotated[date, Query(description="The week's Monday (Melbourne time)")],
) -> WeekNumbersNowOut:
    user = auth.user if auth is not None else None
    return await service.week_numbers(session, user, week_start, now=now)


@router.get(
    "/{report_id}",
    response_model=WeeklyReportOut,
    dependencies=[Depends(READS)],
    summary="One of my weekly reports",
    description=(
        "One report of the signed-in person's own, as it is now: the page reads it every 2 "
        "seconds while `status` is `drafting`. 404 `weekly_report_not_found` for an id that "
        "isn't theirs. Free. Behind the Call logs tick; a Viewer may read it."
    ),
)
async def read_my_weekly_report(
    report_id: ReportId, session: SessionDep, auth: SignedInDep, runner: RunnerDep, now: NowDep
) -> WeeklyReportOut:
    user = auth.user if auth is not None else None
    return await service.read_report(session, user, report_id, runner=runner, now=now)


@router.patch(
    "/{report_id}",
    response_model=WeeklyReportOut,
    dependencies=[Depends(CHANGES)],
    summary="Edit my answers",
    description=(
        "Saves the answers given (`wins`, `help`, `focus`); one left out stays as it is. An "
        "email address or a phone number typed in is blanked. A box saved with other words than "
        "AI's is the person's from then on: AI's next lines wait beside it (`waiting`). 'Add' is "
        "a save too: the box's words with the waiting line under them. Give `based_on`, the words "
        "the page showed, so a line AI added in the meantime waits instead of being lost. 409 "
        "`weekly_report_sent` once it "
        "is sent (a sent report can't be changed), `weekly_report_drafting` while AI writes it. "
        "404 `weekly_report_not_found`. Behind the Call logs tick; a Viewer gets 403 "
        "`viewer_read_only`."
    ),
)
async def edit_my_weekly_report(
    report_id: ReportId, body: WeeklyEditIn, session: SessionDep, auth: SignedInDep, now: NowDep
) -> WeeklyReportOut:
    user = auth.user if auth is not None else None
    return await service.edit_report(session, user, report_id, body, now=now)


@router.post(
    "/{report_id}/send",
    response_model=WeeklyReportOut,
    dependencies=[Depends(CHANGES)],
    summary="Send my report",
    description=(
        "Sends the report: its numbers are counted once more, and it is marked sent. It then "
        "shows under Reporting's BD pipeline and in Monday's email as sent. Sent once: a "
        "second click answers with the sent report and changes nothing. There is no approval "
        "step. Lines that wait beside a box aren't sent. Give the report's `ai_at` as the page "
        "showed it: 409 `weekly_report_ai_added` when AI has written in the report since, and "
        "nothing is sent, so nobody sends words they haven't seen. Give its `edited_at` too: 409 "
        "`weekly_report_changed` when its words were changed since, in another tab or on a phone. "
        "Before `due_at` the page asks "
        "first; the server sends it all the same. 409 `weekly_report_drafting` while AI writes "
        "it. 404 `weekly_report_not_found`. Behind the Call logs tick; a Viewer gets 403 "
        "`viewer_read_only`."
    ),
)
async def send_my_weekly_report(
    request: Request,
    report_id: ReportId,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    now: NowDep,
    body: WeeklySendIn | None = None,
) -> WeeklyReportOut:
    user = auth.user if auth is not None else None
    return await service.send_report(
        session, user, report_id, body, app=request.app, settings=settings, now=now
    )
