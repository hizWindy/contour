"""Tells the core about the Dashboards (PLAN-V30 Part 3): their name, endpoints and modules.

The star is a person's own choice in core (`core.user_prefs`), and every number is counted from
our HubSpot copy and from what each project gives through its `dashboard_facts` hook. A report
never calls HubSpot or Claude when it opens. Their one table, `dashboards.notes` (PLAN-V35 T5-1,
`tables.py`), keeps the AI notes a job writes ahead: a report only reads them. Their one command,
`engine dashboards check`, prints last week's numbers at the laptop (`check.py`).
"""

from apps.dashboards.api import router
from apps.dashboards.check import CHECK
from apps.dashboards.data_tables import DATA_TABLES
from apps.dashboards.modules import check_modules
from core.apps import AppSpec

APP = AppSpec(
    name="dashboards",
    title="Reporting",  # PLAN-V31 choice 22; its name, paths and ticks stay "dashboards"
    route_prefix="/dashboards",
    db_schema="dashboards",
    router=router,
    check_rules=check_modules,  # the backend won't start with a module that isn't right
    tables_module="apps.dashboards.tables",  # `dashboards.notes` (PLAN-V35 T5-1)
    data_tables=DATA_TABLES,  # Admin's Data tab
    commands=(CHECK,),  # `engine dashboards check` (T4-4): the laptop's week, numbers only
)
