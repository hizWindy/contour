"""Tells the core about the Dashboards (PLAN-V30 Part 3): their name, endpoints and modules.

They have no tables of their own: the star is a person's own choice in core (`core.user_prefs`),
and every number is counted from our HubSpot copy and from what each project gives through its
`dashboard_facts` hook. They never call HubSpot or Claude.
"""

from apps.dashboards.api import router
from apps.dashboards.modules import check_modules
from core.apps import AppSpec

APP = AppSpec(
    name="dashboards",
    title="Dashboards",
    route_prefix="/dashboards",
    db_schema="dashboards",
    router=router,
    check_rules=check_modules,  # the backend won't start with a module that isn't right
)
