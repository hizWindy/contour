"""Tells the core about Finance (PLAN-V35 Parts 2 and 3): its name, endpoints, schema and tables.

Finance's tab shows to everyone signed in, because "My claims" needs no tick (`open_to_all`,
choice 4). Each route then names its own guard (`api.py`). It makes no HubSpot request: a claim's
client job is picked from our copy of HubSpot's companies. Its one use of Claude is Card
coding's suggested codes (`coding.py`), off by default and behind the AI helpers' gate.
"""

from apps.finance.activity import ACTIVITY
from apps.finance.ai_tasks import TASKS as AI_TASKS
from apps.finance.ai_work import AI_WORK
from apps.finance.api import router
from apps.finance.dashboard_facts import FACTS
from apps.finance.data_tables import DATA_TABLES
from apps.finance.editables import EDITABLES
from apps.finance.today import items as today_items
from core.apps import AppSpec


def check_rules() -> None:
    """Finance has no rules files: its rules are code (`claims.py`) and the Admin settings."""


APP = AppSpec(
    name="finance",
    title="Finance",
    route_prefix="/finance",
    db_schema="finance",
    router=router,
    check_rules=check_rules,
    tables_module="apps.finance.tables",
    open_to_all=True,  # "My claims" needs no tick (choice 4): every route names its own guard
    data_tables=DATA_TABLES,  # Admin's Data tab: categories, claims, and receipts without files
    editables=EDITABLES,  # the Data tab may rename a category or switch it off
    # A person's Activity page: claims sent, approved and paid; statements loaded and exported.
    activity=ACTIVITY,
    spend_kinds={"card_coding": "Card coding"},  # what its Claude step is called in Activity
    ai_tasks=AI_TASKS,  # its row in Admin's AI tasks: Card coding
    ai_work=AI_WORK,  # the top bar's AI work: a statement's code suggestions
    today_items=today_items,  # Today: claims to approve, and a claim sent back to fix
    dashboard_facts=FACTS,  # Reporting's Claims module: ids, cents, days and steps only
)
