"""Tells the core about Ops (PLAN-V35 Part 4): its name, endpoints, schema and tables."""

from apps.ops.api_jobs import router
from apps.ops.data_tables import DATA_TABLES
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
)
