"""Tells the core about Ops (PLAN-V35 Part 4): its name, endpoints, schema, tables, its daily job
and its part of a person's Activity page."""

from apps.ops.activity import ACTIVITY
from apps.ops.api_jobs import router
from apps.ops.data_tables import DATA_TABLES
from apps.ops.from_deals import JOBS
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
)
