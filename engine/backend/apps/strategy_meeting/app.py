"""Tells the core about the Strategy meeting (PLAN-V38): its name, routes, schema, tables, its ten
AI task rows, its HubSpot permissions, its Data tab tables and its Today items.

The tab runs the weekly key projects meeting, from the list to the minutes. It reads Contour HQ's
copy of HubSpot, and writes to HubSpot only through the core's writers, after a person confirms:
a status update and a deal's fields with the replace request (`core/hubspot/fills.py`, choice
12), and the minutes' tasks and notes with the activity writer.

One router a lane (PLAN-V38 "How to work this plan"), so the lanes never edit the same file:
`api` (Part 1: Now and the meeting's settings), `api_projects` (Part 2, Key projects),
`api_updates` (Part 3, Status updates), `api_meetings` (Part 4, the meeting and the minutes) and
`api_actions` (Part 5, Actions). It never imports another project, and none imports it.
"""

from fastapi import APIRouter, FastAPI

from apps.strategy_meeting import (
    api,
    api_actions,
    api_meetings,
    api_projects,
    api_updates,
    handover,
    honest,
    morning,
)
from apps.strategy_meeting.ai_tasks import SPEND_KINDS, TASKS
from apps.strategy_meeting.data_tables import DATA_TABLES
from apps.strategy_meeting.jobs import JOBS
from apps.strategy_meeting.synced import after_copy
from apps.strategy_meeting.today import today_items
from core.apps import AppSpec
from core.hubspot.check import ACTIVITY_WRITE_SCOPE, DEALS_WRITE_SCOPE
from core.hubspot.needs import HubSpotNeeds

router = APIRouter()
for _lane in (api, api_projects, api_updates, api_meetings, api_actions):
    router.include_router(_lane.router)

# What the Strategy meeting uses HubSpot for. It reads the copy the sync keeps (deals, companies,
# owners and tasks). It writes only what a person confirms: a saved status update and a deal's
# fields (the deals write scope), and the minutes' tasks and notes (the activity scope).
HUBSPOT_NEEDS = HubSpotNeeds(
    read=(
        "crm.objects.deals.read",
        "crm.objects.companies.read",
        "crm.objects.owners.read",
        "crm.objects.tasks.read",  # whether an action's task is done
    ),
    write=(DEALS_WRITE_SCOPE, ACTIVITY_WRITE_SCOPE),
    uses=(
        "Reads the key projects' deals, companies and owners, and each action's task. Writes a "
        "status update and the deal fields a rep or a meeting changes, and the minutes' tasks "
        "and notes, each once a person confirms. It never changes a deal's stage."
    ),
)


def check_rules() -> None:
    """The Strategy meeting has no rules files: its rules are code (`rules.py`, `cycle.py`)."""


async def stop_jobs(app: FastAPI) -> None:
    """When the backend stops: keep Actions honest, the morning's news and win plans, and the
    handover writer stop. What each saved stays."""
    await honest.stop_honest(app)
    await morning.stop_morning(app)
    await handover.stop_writer(app)


APP = AppSpec(
    name="strategy_meeting",
    title="Strategy meeting",
    route_prefix="/strategy-meeting",
    db_schema="strategy_meeting",
    router=router,
    check_rules=check_rules,
    tables_module="apps.strategy_meeting.tables",
    hubspot_needs=HUBSPOT_NEEDS,
    ai_tasks=TASKS,  # its ten AI tasks (choice 43), all off to start
    spend_kinds=SPEND_KINDS,
    data_tables=DATA_TABLES,  # Admin's Data tab, read only (choice 42)
    today_items=today_items,  # the reminder, the meeting, the minutes and late actions
    # The status update drafts, the day before (Part 3, off to start), keep Actions honest, each
    # morning (Part 5: it reads the tasks; AI's proof only with AI task 5 on), and news and win
    # plans, each morning (Part 6: it skips while both are off).
    jobs=(*JOBS, *honest.JOBS, *morning.JOBS),
    on_shutdown=stop_jobs,  # the morning jobs and the handover writer stop with the backend
    hubspot_synced=after_copy,  # after each HubSpot copy: names, and the question to ask (Part 2)
)
