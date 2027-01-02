"""Loads the projects listed in settings. Each project lives in apps/<name>/ and defines APP.

The core finds projects by name only, so it never imports from `apps` directly.
"""

import importlib
from collections.abc import Awaitable, Callable, Coroutine, Mapping, Sequence
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from fastapi import APIRouter, FastAPI

from core.hubspot.needs import HubSpotNeeds

if TYPE_CHECKING:
    import argparse

    from pydantic.json_schema import JsonSchemaMode
    from sqlalchemy.ext.asyncio import AsyncSession

    # Only for the type. Importing it would load the Claude client into every migration.
    from core.activity import ActivityPart
    from core.ai_check import AICheck
    from core.ai_tasks import AITask
    from core.ai_work import AiWorkPart
    from core.booked_meetings import (
        BookedHere,
        BookingsReader,
        OnMeetingBooked,
        OnMeetingsRefreshed,
        OnMeetingWent,
    )
    from core.company_leads import CompanyLeads
    from core.config import Settings
    from core.coresignal.growth import GrowthMarks
    from core.coresignal.tracked import TrackedSource
    from core.dashboard_facts import DashboardFacts
    from core.data.edits import Editable
    from core.data.spec import DataTable
    from core.health.outlook import OutlookReader
    from core.job_lines import JobLines
    from core.job_picks import JobPicks
    from core.news_search import NewsSearch
    from core.number_questions import NumbersAsker
    from core.own_bookings import OwnBookings
    from core.person_deleted import OnPersonDeleted
    from core.person_zone import PersonZone
    from core.research_reports import ResearchReports
    from core.runs.schemas import RunOut
    from core.runs.types import RunKind
    from core.schedules.jobs import JobSpec
    from core.searches.report import SearchReport
    from core.today_items import TodayReader


@dataclass(frozen=True)
class AppCommand:
    """A command of a project's own in the `engine` command (PLAN-V30 T4-4): `engine <project>
    <name>`, like `engine dashboards check`. `arguments` adds its options to its parser; `run`
    takes them and gives back what to print and whether it went well. It runs once, with no
    backend running, so it opens and closes its own database connection. The core loads the
    project only when its name is the command's first word, so no other command imports it."""

    name: str  # like "check"
    help: str  # one line for `engine <project> --help`
    run: "Callable[[argparse.Namespace], Coroutine[Any, Any, tuple[str, bool]]]"
    arguments: "Callable[[argparse.ArgumentParser], None] | None" = None


@dataclass(frozen=True)
class AppSpec:
    """What a project tells the core about itself."""

    name: str  # folder name, like "lead_finder"
    title: str  # shown in Swagger, like "Lead Finder"
    route_prefix: str  # endpoint prefix under /api/v1, like "/lead-finder"
    db_schema: str  # its own database schema, like "lead_finder"
    router: APIRouter
    check_rules: Callable[[], object]  # loads and checks the rules files; raises if one is wrong
    tables_module: str | None = None  # the module that defines its tables, for migrations
    run_kinds: "tuple[RunKind[Any], ...]" = ()  # the kinds of run it offers, like discovery
    # The HubSpot scopes it reads and writes with (PLAN-V5 B3). None: it doesn't use HubSpot.
    hubspot_needs: HubSpotNeeds | None = None
    # Called with (session, WriteOut) after one of its HubSpot writes is done (PLAN-V5 B5), like
    # the Lead Finder marking the lead as sent. The core's writer calls it, whichever route wrote.
    hubspot_written: Callable[[Any, Any], Awaitable[None]] | None = None
    # PLAN-V36 T2-4: called with a session after each HubSpot sync the backend ran is done (the
    # Sync button, the schedule, start-up), like the Lead Finder judging its saved leads' HubSpot
    # labels again (`relabel`). A failure is logged, and never changes the sync.
    hubspot_synced: Callable[[Any], Awaitable[None]] | None = None
    # What it offers to start on a schedule (PLAN-V6 D1), like the Lead Finder's discovery run.
    jobs: "tuple[JobSpec, ...]" = ()
    # The companies it found, for the Companies page (PLAN-V10 B2): core/company_leads.py.
    company_leads: "CompanyLeads | None" = None
    # Its part of a person's Activity page in Admin (PLAN-V26 Part 3): the rows for a tab, and
    # which kind of spending each of its Claude steps is, like {"prep:web": "Preps"}.
    activity: "tuple[ActivityPart, ...]" = ()
    spend_kinds: "Mapping[str, str]" = field(default_factory=dict)
    # Its tables in Admin's Data tab (PLAN-V26 Part 4).
    data_tables: "tuple[DataTable, ...]" = ()
    # Which of them an admin may edit there, and by what rules (PLAN-V26 T4-3).
    editables: "tuple[Editable, ...]" = ()
    # Its own controls for its schedules (PLAN-V13 T1-3), mounted at /schedules<route_prefix>,
    # like the Lead Finder's one control for its city schedules at /schedules/lead-finder.
    schedule_router: APIRouter | None = None
    # PLAN-V15 T1-6: called once when the backend stops, before the database pool closes, so
    # a project can stop its own background work cleanly (call prep: its running preps).
    on_shutdown: Callable[[FastAPI], Awaitable[None]] | None = None
    # PLAN-V28 T1-3: types no route's body or answer holds, like a WebSocket's messages, for the
    # API contract the website's types come from. Each is (a type, "validation" for what the
    # backend reads or "serialization" for what it sends). `EngineApp.openapi` adds them.
    schemas: "tuple[tuple[Any, JsonSchemaMode], ...]" = ()
    # PLAN-V29 T3-1: called once ANY project's run has ended for good (done, failed or cancelled),
    # after its last write and its kind's own `finished` hook, with (the app, the run, a session,
    # the run's settings). The run engine calls it in the backend that ran the run, so it happens
    # with nobody watching. Companies fills the report of a research it started. It is given at
    # most a minute, and a failure is logged and never changes the run.
    run_finished: "Callable[[FastAPI, RunOut, AsyncSession, Settings], Awaitable[None]] | None" = (
        None
    )
    # PLAN-V30 T1-2: whether it has Core Signal switched on now, like the Lead Finder when its
    # rules list `core_signal`. Admin's Health row for Core Signal is Off while no project does.
    # Called at each health check, so it must be quick and free.
    uses_coresignal: Callable[[], bool] | None = None
    # PLAN-V30 T1-3: when saved growth numbers count as growth, like the Lead Finder's
    # `size.growth_numbers`, so another project can use its rules without importing it. My
    # accounts' free pass asks it once a scan. Quick and free.
    growth_marks: "Callable[[], GrowthMarks] | None" = None
    # PLAN-V30 T3-1: what the Dashboards may count from its own tables (core/dashboard_facts.py),
    # like the calls logged in Contour and the pre-reads, so the Dashboards never import it.
    dashboard_facts: "DashboardFacts | None" = None
    # PLAN-V30 T4-4: its own commands, run as `engine <project> <command>` (`AppCommand`).
    commands: tuple[AppCommand, ...] = ()
    # PLAN-V30 T2-3: the companies it wants Core Signal's monthly tracking to read again, like the
    # Lead Finder's open leads and Companies' My accounts picks (core/coresignal/tracked.py). An
    # async function of a session, read free from its own tables when a tracking start begins.
    coresignal_tracked: "TrackedSource | None" = None
    # PLAN-V31 choice 11: its rows in Admin's AI tasks (core/ai_tasks.py), one for each kind of
    # request it sends to Claude, with the request log's steps and the settings each reads.
    ai_tasks: "tuple[AITask, ...]" = ()
    # PLAN-V31 choice 13: the tasks `engine ai-check` tries (core/ai_check.py), each with a free
    # way to build sample requests from the local HubSpot copy, as the task builds them.
    ai_checks: "tuple[AICheck, ...]" = ()
    # PLAN-V31 T2-4: its kinds of AI work, for the top bar's "AI working: 2" (core/ai_work.py),
    # like Companies' deal reviews and the Lead Finder's runs: one part a kind, each reading the
    # person's own tasks running now or finished in the last 10 minutes, in one small query.
    ai_work: "tuple[AiWorkPart, ...]" = ()
    # PLAN-V34 T3-3: the growth signs a newsletter's headline may show, as (id, label), like the
    # Lead Finder's `score.growth_signs`, so the newsletters' read never imports a project. Asked
    # once each morning. Quick and free.
    news_signs: "Callable[[], Sequence[tuple[str, str]]] | None" = None
    # PLAN-V34 T2-4: its part of `engine searches report` (core/searches/report.py): what each of
    # its searches found and cost in the days asked for, from its own tables and the search log.
    # Free. Counts only, never a company's name.
    search_report: "SearchReport | None" = None
    # PLAN-V35 choice 4: it has a page that needs no tick, like Finance's "My claims", so its tab
    # shows to everyone signed in, Viewers too. Its router then asks only for a session
    # (`core.api.access.open_app`), and every one of its routes must name its own guard:
    # `open_page()` for a route anyone signed in may call, or `need(...)` for one behind a tick.
    # The backend won't start while a route names neither. `GET /auth/me` lists it in `open_apps`.
    open_to_all: bool = False
    # PLAN-V35 T1-4, choice 7: its items for Today and Home's "Needs you today"
    # (core/today_items.py), like Finance's "Claims to approve": an async function of a session
    # and who asks (the person, their ticks and now), giving at most 5 items. It reads its own
    # tables only: no Claude, no HubSpot, no website. One that fails is left out, and Today opens.
    today_items: "TodayReader | None" = None
    # PLAN-V35 T6-2: routes a browser reaches when another site sends it back, like Microsoft
    # after a person connects their Outlook calendar. The session cookie doesn't come with such
    # a request (it is SameSite=Strict), so these routes are mounted with no guard and each
    # checks its own secret (a single-use state). The core lists every one by its full address
    # (`core.api.guard.PUBLIC`): the backend won't start with one that isn't listed there.
    public_router: APIRouter | None = None
    # PLAN-V35 T6-2: its facts for Admin's Health row "Outlook calendar" (core/health/outlook.py):
    # how many people are connected and the last error. Read from its own tables only.
    outlook_health: "OutlookReader | None" = None
    # PLAN-V35 choice 43: called once a meeting is booked in Calendar (core/booked_meetings.py),
    # with (the app, a session, the meeting). Companies starts the pre-read's draft there and
    # answers its id. Called again when it moves and when it is cancelled: the meeting's `what`
    # says which (PLAN-V41 T2-1). A failure is logged and never changes the booking.
    meeting_booked: "OnMeetingBooked | None" = None
    # PLAN-V35 T6-7: which of these HubSpot meetings were booked in Contour HQ, for Meetings'
    # "Booked here" mark (core/booked_meetings.py). Calendar gives it, from its own tables.
    booked_here: "BookedHere | None" = None
    # PLAN-V41 T2-1: the meetings booked in Contour HQ, by person and days
    # (core/booked_meetings.py), for the client meetings of any days: one that HubSpot doesn't
    # have shows too. Calendar gives it, from its own tables: no Outlook request.
    bookings: "BookingsReader | None" = None
    # PLAN-V35 T6-8: called after each read of HubSpot's meetings (the 15-minute refresh and
    # Sync), with a session and the time. Calendar marks the meetings to ask "How did it go?"
    # about. It writes its own tables only; a failure is logged and nothing else changes.
    meetings_refreshed: "OnMeetingsRefreshed | None" = None
    # PLAN-V41 T3-3: told once how a booked meeting went, with what the person wrote under "How did
    # it go?" (core/booked_meetings.py), when HubSpot has the answer. Companies reads what we
    # promised in it, and drafts the thank-you email. It must not wait: it starts its work in the
    # background. A failure is logged and never changes the answer.
    meeting_went: "OnMeetingWent | None" = None
    # PLAN-V35 choice 44: a person's own time zone as an IANA name, or None when it isn't known
    # (core/person_zone.py). Calendar gives it, from the person's Outlook calendar.
    person_zone: "PersonZone | None" = None
    # PLAN-V35 T4-4: the jobs it keeps, as rows for the other tabs' pages (core/job_lines.py): a
    # won deal's job on the deal's page, and a company's jobs on the company's page, only for
    # someone with its jobs tick. Ops gives it. It reads its own tables only.
    job_lines: "JobLines | None" = None
    # PLAN-V35 choice 14: the client jobs it offers to pick from (core/job_picks.py), like Ops'
    # jobs for a claim: a search by a word and a look-up by id, each over its own tables. Finance
    # reads every loaded project's, so it never imports the project.
    job_picks: "JobPicks | None" = None
    # PLAN-V35 T5-5: its answer to a question about the numbers (core/number_questions.py), like
    # Reporting's Ask your numbers, so the Assistant offers it without importing the project. It
    # checks the asker's own ticks, and always answers in plain words.
    number_questions: "NumbersAsker | None" = None
    # PLAN-V35 T6-4: whether a person can book a meeting now, and their own upcoming booked
    # meetings (core/own_bookings.py), so the Assistant fills its book, move and cancel cards
    # without importing the project. Calendar gives it, from its own tables: no Outlook request.
    own_bookings: "OwnBookings | None" = None
    # PLAN-V37 choice 10: what it forgets when a person is deleted (core/person_deleted.py), like
    # Calendar's saved Outlook keys and Companies' day plans: an async function of the app, a
    # session and the person's id, in the Delete's own transaction, that names what it changed.
    # Never a write outside our database.
    person_deleted: "OnPersonDeleted | None" = None
    # PLAN-V38 T6-1: a company's current Research report (core/research_reports.py), so the
    # Strategy meeting writes its win plan from it without importing the project. Companies gives
    # it, from its own tables, with the tick that starts a research. No Claude, no HubSpot.
    research_reports: "ResearchReports | None" = None
    # PLAN-V38 T6-4: how to search one company's news (core/news_search.py): the searches to
    # start with and the sites the web tools never read, so the Strategy meeting's weekly news
    # searches as the Lead Finder does. The Lead Finder gives it, from its rules. Quick and free.
    news_search: "NewsSearch | None" = None


def load_apps(names: Sequence[str]) -> list[AppSpec]:
    specs: list[AppSpec] = []
    for name in names:
        module = importlib.import_module(f"apps.{name}.app")
        spec = getattr(module, "APP", None)
        if not isinstance(spec, AppSpec):
            raise RuntimeError(f"apps/{name}/app.py must define APP = AppSpec(...)")
        if spec.name != name:
            raise RuntimeError(f"apps/{name}/app.py gives its name as {spec.name!r}")
        specs.append(spec)
    return specs


def import_app_tables(specs: Sequence[AppSpec]) -> None:
    """Imports each project's tables, so migrations can see them."""
    for spec in specs:
        if spec.tables_module:
            importlib.import_module(spec.tables_module)
