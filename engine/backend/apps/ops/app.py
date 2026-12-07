"""Tells the core about Ops (PLAN-V35 Part 4): its name, endpoints, schema, tables, its daily job,
and what it hands the other tabs: a person's Activity page, Reporting's Ops report, Today's
items, and a deal's or a company's jobs."""

from apps.ops.activity import ACTIVITY
from apps.ops.api_jobs import router
from apps.ops.dashboard_facts import DASHBOARD_FACTS
from apps.ops.data_tables import DATA_TABLES
from apps.ops.from_deals import JOBS
from apps.ops.lines import JOB_LINES
from apps.ops.picks import JOB_PICKS
from apps.ops.today import today_items
from core.apps import AppSpec


def check_rules() -> None:
    """Ops has no rules files: its rules are code (`rules.py`)."""


APP = AppSpec(
    name="ops",
    title="Ops",
    route_prefix="/ops",
    db_schema="ops",
    router=router,
    check_rules=check_rules,
    tables_module="apps.ops.tables",
    data_tables=DATA_TABLES,  # Admin's Data tab: jobs, variations and the history, read only
    jobs=JOBS,  # jobs from won deals, daily at 6:20 am, off until switched on (T4-2)
    activity=ACTIVITY,  # jobs added and stages changed, on a person's Activity page
    dashboard_facts=DASHBOARD_FACTS,  # how the jobs stand, for Reporting's Ops report (T4-4)
    today_items=today_items,  # handovers and old variations, for a job's project manager
    job_lines=JOB_LINES,  # a deal's job and a company's jobs, on the other tabs' pages
    job_picks=JOB_PICKS,  # the jobs a claim in Finance may belong to (choice 14)
)
