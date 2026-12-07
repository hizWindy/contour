"""Tells the core about the Dashboards (PLAN-V30 Part 3): their name, endpoints and modules.

The star is a person's own choice in core (`core.user_prefs`), and every number is counted from
our HubSpot copy and from what each project gives through its `dashboard_facts` hook. A report
never calls HubSpot or Claude when it opens. Their one table, `dashboards.notes` (PLAN-V35 T5-1,
`tables.py`), keeps the AI notes a job writes ahead: a report only reads them. Their one command,
`engine dashboards check`, prints last week's numbers at the laptop (`check.py`).

Its three AI helpers (PLAN-V35 T5-4 to T5-6) are off until switched on: What changed and Leads
that worked are written ahead by its two jobs (`jobs.py`), and Ask your numbers answers from the
fixed list in `ask.py`, also for the Assistant through core's hook.
"""

from fastapi import FastAPI

from apps.dashboards.ai_tasks import SPEND_KINDS, TASKS
from apps.dashboards.api import router
from apps.dashboards.ask import answer_for_hook, check_questions
from apps.dashboards.check import CHECK
from apps.dashboards.data_tables import DATA_TABLES
from apps.dashboards.jobs import JOBS, stop_report_notes
from apps.dashboards.modules import check_modules
from core.apps import AppSpec


def check_reporting() -> None:
    """The backend won't start with a module, or a question of Ask your numbers, that isn't
    right."""
    check_modules()
    check_questions()


async def stop_reporting(app: FastAPI) -> None:
    """When the backend stops: the notes' jobs stop, and a note being written keeps code's
    lines."""
    await stop_report_notes(app)


APP = AppSpec(
    name="dashboards",
    title="Reporting",  # PLAN-V31 choice 22; its name, paths and ticks stay "dashboards"
    route_prefix="/dashboards",
    db_schema="dashboards",
    router=router,
    check_rules=check_reporting,  # the backend won't start with a module that isn't right
    tables_module="apps.dashboards.tables",  # `dashboards.notes` (PLAN-V35 T5-1)
    data_tables=DATA_TABLES,  # Admin's Data tab
    commands=(CHECK,),  # `engine dashboards check` (T4-4): the laptop's week, numbers only
    jobs=JOBS,  # the notes written ahead (PLAN-V35 T5-4, T5-6): both off until switched on
    ai_tasks=TASKS,  # Admin's AI tasks: one row a helper (T5-7)
    spend_kinds=SPEND_KINDS,  # Activity's spend
    number_questions=answer_for_hook,  # Ask your numbers, also for the Assistant (T5-5)
    on_shutdown=stop_reporting,
)
