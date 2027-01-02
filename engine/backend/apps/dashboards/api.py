"""The Dashboards' routes, under /api/v1/dashboards (PLAN-V30 T3-1, choice 19).

- `GET ""`: the modules open to me, each with its status word and amber count, my star, the module
  the tab opens on, and whether Just me can be used.
- `GET "/{module}"`: one dashboard: the question, today's answer, the KPIs, the charts with their
  click lists, and Do next.
- `PUT "/star"`: the module that opens first for me.
- `GET "/ask"` and `POST "/ask"`: Ask your numbers (PLAN-V35 T5-5, `ask.py`): the questions I may
  ask, and one question's answer.
- `GET "/bd/weekly-reports"`: everyone's weekly reports, under BD pipeline, and the team's summary
  of each week (PLAN-V41 T3-7).
- `GET "/bd/leads-worked"`: Leads that worked, under BD pipeline (PLAN-V35 T5-6,
  `leads_worked.py`).

Every route needs at least one Dashboards tick (the project's guard, `require_app`); each module
needs its own (`dashboards.overview`, `dashboards.bd`, `dashboards.sales`, `dashboards.claims`).
The logic is in
`service.py`; the numbers are counted from our copies only, never a live HubSpot call.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request

from apps.dashboards import ask, leads_worked, service, weekly
from apps.dashboards.cache import DashboardCache, report_cache
from apps.dashboards.modules import shown_modules
from apps.dashboards.schemas import DashboardOut, DashboardsOut, Scope, StarIn, StarOut
from core import demo
from core.api.access import AppAccessDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.models import OFFSET_MAX
from core.api.signin import NowDep
from core.number_questions import NumbersAnswer, NumbersAsk

router = APIRouter()

ScopeQuery = Annotated[
    Scope,
    Query(
        description=(
            "team: the whole team (the BD reps in HubSpot's BD team, or everyone while it isn't "
            "found). me: just my own numbers, through my account's HubSpot user (409 "
            "`no_hubspot_link` without one)"
        )
    ),
]
ModulePath = Annotated[
    str,
    Path(
        min_length=1,
        max_length=32,
        pattern=r"^[A-Za-z0-9_-]+$",
        description="The module: overview, bd, sales or claims",
        examples=["sales"],
    ),
]


def cache_of(request: Request) -> DashboardCache:
    """The app's 5-minute memory of the dashboards, made on first use."""
    return report_cache(request.app)


@router.get(
    "",
    response_model=DashboardsOut,
    summary="The dashboards open to me",
    description=(
        "The built modules I have the tick for, Overview first, then BD pipeline, then Sales "
        "pipeline, then Claims, each with its status word and how many of its KPIs are Behind "
        "or Needs you, "
        "for the scope asked. One module: no switcher. Two or more: a switcher. `opens` is the "
        "module the tab opens on: my star while it is listed, else the first. `just_me` says "
        "whether Just me can be used (my account needs a HubSpot user). Free: counted from our "
        "copies, kept for 5 minutes. 403 `feature_not_allowed` without any Dashboards tick. 409 "
        "`no_hubspot_link` for `scope=me` without a HubSpot user."
    ),
)
async def list_dashboards(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    access: AppAccessDep,
    now: NowDep,
    scope: ScopeQuery = "team",
) -> DashboardsOut:
    return await service.list_dashboards(
        access=access,
        session=session,
        specs=request.app.state.apps,
        settings=settings,
        now=now,
        scope=scope,
        cache=cache_of(request),
        modules=shown_modules(request.app),
        shown_specs=demo.shown_apps(request.app),
    )


@router.put(
    "/star",
    response_model=StarOut,
    summary="Pick the dashboard that opens first",
    description=(
        "Keeps which module opens first for me (`module`), or none (null): then the first "
        "module opens. It changes only my own view, so a Viewer may star too. 404 "
        "`dashboard_not_found` for a module not built yet. 403 `feature_not_allowed` without "
        "its tick. 409 `no_account` while sign-in is off: a star is kept for each person."
    ),
)
async def star_dashboard(
    body: StarIn, request: Request, session: SessionDep, access: AppAccessDep
) -> StarOut:
    return await service.save_star(
        body.module, access=access, session=session, modules=shown_modules(request.app)
    )


@router.get(
    "/ask",
    response_model=ask.NumbersListOut,
    summary="What Ask your numbers can answer for me",
    description=(
        "The fixed list of questions I may ask, by my Reporting ticks: each report's own "
        "question and one for each number on its cards, in the reports' order, for 'I can "
        "answer questions like…'. `enabled` is false while Ask your numbers is switched off "
        "(as it starts): then `questions` is empty and `note` says why. `can_type` is false "
        "for a Viewer, who picks from the list and can't type a question. Free: no count and "
        "no AI request. 403 `feature_not_allowed` without any Reporting tick."
    ),
)
async def list_number_questions(
    request: Request, settings: SettingsDep, access: AppAccessDep
) -> ask.NumbersListOut:
    return ask.list_for(access.auth, enabled=settings.ai_ask_numbers_enabled, app=request.app)


@router.post(
    "/ask",
    response_model=NumbersAnswer,
    summary="Ask your numbers one question",
    description=(
        "One question about Reporting's numbers, in my own words (`text`) or picked from the "
        "list (`question`, its key). It always answers 200 with words to show in `text`, and "
        "`status` says what happened: `answered` (the number, counted by code through the "
        "same 5-minute memory as its report's page, so the two agree), `not_on_list` (no "
        "question on my list fits: `can_answer` lists what does), `off` (switched off), "
        "`limit` (AI can't read a new question now, and `text` says when to try again: in a "
        "minute for my 10 a minute, tomorrow for my 50 a day or AI's limit for the day; one "
        "picked by its key still works) or "
        "`failed` (it couldn't be read or counted just now). A question picked by its key, or "
        "typed in the list's own words, costs nothing. Other words cost one small AI request, "
        "in which AI only picks a question from my list: it never writes a number, and code "
        "checks its pick against my list again, so I can't get a number of a report I have no "
        "tick for. `scope` me needs my HubSpot user and a report that has Just me: otherwise "
        "the whole team's number comes back, and `lines` says why. `when` week_ago is the "
        "card's own trend; a report's own question has none, so its answer is today's and "
        "`text` says so. A Viewer picks from the list only: their typed words are matched by "
        "code or come back `not_on_list`, and never reach AI. Emails and phone numbers are "
        "cut from the words before AI sees them. 403 `feature_not_allowed` without any "
        "Reporting tick. 422 with neither `text` nor `question`."
    ),
)
async def ask_number_question(
    body: ask.NumbersAskIn,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    access: AppAccessDep,
    now: NowDep,
) -> NumbersAnswer:
    asked = NumbersAsk(
        text=body.text or "", auth=access.auth, settings=settings, now=now, app=request.app
    )
    return await ask.answer_question(
        session, asked, question=body.question, scope=body.scope, when=body.when
    )


@router.get(
    "/{module}",
    response_model=DashboardOut,
    summary="One dashboard",
    description=(
        "The module's question, today's answer (written by code, never Claude), its KPI cards "
        "(each with its target line, change, 8-week trend and status), its charts with the "
        "lists behind them (25 rows a group at most, with the full count, so one request is "
        "enough), and Do next (8 rows at most, each with the buttons I may use: nothing is sent "
        "on its own). BD pipeline's charts are `funnel` and `bars`; Sales pipeline's are `pace` "
        "(won against the target's pace, with the forecast) and `stages` (open deals by stage). "
        "Claims' are two `bars` charts (money waiting by how long, and spend by category this "
        "month beside last); its cards and bars each carry a `link` that opens Finance's list "
        "with the same filter, its Do next is the claims I may approve (never my own, none "
        "without the Approve claims tick), and it has the whole team only. "
        "The Overview has no chart: its KPI cards are each module I may see, by its headline "
        "KPI with `module` and `why`, the one to look at first first, and its Do next is Needs "
        "you today, each module's most urgent row with `module`. Free: counted from our copies, "
        "never a live HubSpot call, and kept for 5 minutes for each module, scope and person "
        "(the Overview's for each set of modules a person may see). 404 "
        "`dashboard_not_found` for a module that "
        "doesn't exist or isn't built yet. 403 `feature_not_allowed` without its tick. 409 "
        "`no_hubspot_link` for `scope=me` without a HubSpot user, and `scope_not_offered` for a "
        "scope the module doesn't have."
    ),
)
async def read_dashboard(
    module: ModulePath,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    access: AppAccessDep,
    now: NowDep,
    scope: ScopeQuery = "team",
) -> DashboardOut:
    return await service.read_dashboard(
        module,
        access=access,
        session=session,
        specs=request.app.state.apps,
        settings=settings,
        now=now,
        scope=scope,
        cache=cache_of(request),
        modules=shown_modules(request.app),
        shown_specs=demo.shown_apps(request.app),
        hidden=demo.hidden_now(request.app),
    )


@router.get(
    "/bd/weekly-reports",
    response_model=weekly.TeamWeeksOut,
    dependencies=[Depends(need("dashboards.bd"))],
    summary="Everyone's weekly reports, by week",
    description=(
        "For the past weeks under BD pipeline (PLAN-V35): each week that has a weekly report, "
        "the newest first (this week too), paged by week with `limit` (1 to 26) and `offset`. "
        "Each week lists each person's name, code's four numbers (calls, first meetings, "
        "pre-reads sent, deals moved) and whether they sent it. A report's answers show only "
        "once it is sent; before that `answers` is empty. This week's reports may be there from "
        "the Monday on: one that isn't sent is 'Not due yet' until the week's `due_at`, and 'Not "
        "sent' from then on. `summary` is AI's short summary of the week, written ahead from the "
        "sent reports only (PLAN-V41): the wins, where people need help and the focus, each line "
        "with the reports it comes from and whose they are. It is null while it is switched off. "
        "Free: saved rows only, never Claude "
        "or HubSpot. 403 `feature_not_allowed` without the BD pipeline tick."
    ),
)
async def list_team_weekly_reports(
    request: Request,
    session: SessionDep,
    now: NowDep,
    limit: Annotated[int, Query(ge=1, le=weekly.WEEKS_MAX)] = weekly.WEEKS,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
) -> weekly.TeamWeeksOut:
    return await weekly.team_weeks(
        session, request.app.state.apps, now=now, limit=limit, offset=offset
    )


@router.get(
    "/bd/leads-worked",
    response_model=leads_worked.LeadsWorkedOut,
    dependencies=[Depends(need("dashboards.bd"))],
    summary="Leads that worked",
    description=(
        "Under BD pipeline (PLAN-V35): which sources, signs and industries brought the leads "
        "that became meetings and deals, over the last 6 saved months. A lead worked "
        "when its company had a meeting that wasn't cancelled, or a deal opened, within 4 "
        "weeks of being sent to HubSpot. `status` is `not_enough` until 3 months are saved: "
        "the page says 'Not enough data yet' and nothing is ranked. A group with fewer than "
        "5 leads has `enough` false and a `note` that says so: it is never `best` and never "
        "in `look_for`. `lines` are AI's when `ai_written` (mark them 'Written by AI'), else "
        "code's own, with `reason` saying why when AI was asked. `look_for` is what the Lead "
        "Finder should look for more, also for the link on Admin's Search log. Free: saved "
        "rows only, written once a month by a job; never an AI request or a count when the "
        "page opens. 403 `feature_not_allowed` without the BD pipeline tick."
    ),
)
async def read_leads_worked(session: SessionDep, now: NowDep) -> leads_worked.LeadsWorkedOut:
    return await leads_worked.read_leads_worked(session, now)
