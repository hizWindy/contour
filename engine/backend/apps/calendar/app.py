"""Tells the core about Calendar (PLAN-V35 Part 6): its name, routes, tables and hooks.

Calendar connects each person's own Outlook calendar (Microsoft's sign-in, tokens saved locked),
finds free times by code, and books, moves and cancels client meetings in Outlook and HubSpot.
It never calls Claude. While the Microsoft app's keys aren't set, every route answers in plain
words that Calendar isn't set up.

- `router`: the routes behind the "Book meetings in Outlook" tick (and an Admin's Disconnect).
- `public_router`: the one route Microsoft sends the browser back to. It has no session, checks
  its own single-use state, and is listed by its address in `core.api.guard.PUBLIC`.
"""

from fastapi import APIRouter, FastAPI

from apps.calendar import api_connect, api_times
from apps.calendar.connect import Outlook
from apps.calendar.data_tables import DATA_TABLES
from apps.calendar.health import outlook_facts
from core.apps import AppSpec
from core.hubspot.check import MEETINGS_WRITE_SCOPE
from core.hubspot.needs import HubSpotNeeds

router = APIRouter()
router.include_router(api_connect.router)
router.include_router(api_times.router)

# What Calendar uses HubSpot for. The guest's name and email come from our own copy, so it reads
# nothing live. It writes the meeting a rep books, moves or cancels (PLAN-V35 T6-1).
HUBSPOT_NEEDS = HubSpotNeeds(
    write=(MEETINGS_WRITE_SCOPE,),
    uses=(
        "Adds a meeting a rep books in Outlook from Contour HQ, linked to the person, the "
        "company and the deal, and moves it or marks it cancelled when the rep does."
    ),
)


async def close_outlook(app: FastAPI) -> None:
    """At backend stop: the Microsoft client is closed."""
    outlook: Outlook | None = getattr(app.state, "outlook", None)
    if outlook is not None:
        await outlook.aclose()


APP = AppSpec(
    name="calendar",
    title="Calendar",
    route_prefix="/calendar",
    db_schema="calendar",
    router=router,
    public_router=api_connect.public_router,
    check_rules=lambda: None,  # it has no rules files
    tables_module="apps.calendar.tables",
    hubspot_needs=HUBSPOT_NEEDS,
    data_tables=DATA_TABLES,
    on_shutdown=close_outlook,
    outlook_health=outlook_facts,
)
