"""The person's own Today items, for anyone signed in (PLAN-V35 T1-4, choice 7):
`GET /api/v1/today/items`.

Today (`GET /companies/assistant/today`) needs the Call logs or the Meetings tick. The items the
other projects add are for more people than that: a Finance approver's "Claims to approve", an
Ops project manager's handover. So this route gives the same items to anyone signed in, a Viewer
too, for Home's "Needs you today". It holds only what each project's reader gives this person:
every reader checks the person's ticks itself (`core/today_items.py`).

It is the same read as Today's `items` (`today_items.for_person`), so the two answers never
differ. Nothing here writes, and nothing waits on Claude, HubSpot or a website.
"""

from fastapi import APIRouter, Request
from pydantic import Field

from core import demo, today_items
from core.api.access import SignedInDep
from core.api.deps import SessionDep
from core.api.models import OutModel
from core.api.signin import NowDep
from core.today_items import NEXT_UP_MOST, WAITING_MOST, TodayItemOut

router = APIRouter(prefix="/today", tags=["today"])

# Every field has a value here: the contract's file leaves a null out of an example, so an item
# with one would look as if the field were missing. Each field's own words say what null means.
EXAMPLE = {
    "items": [
        {
            "id": "ops:handover:4c1d",
            "app": "ops",
            "kind": "handover",
            "title": "Handover Thu: Northwind",
            "line": "Level 3 fit-out, 9:00 am",
            "link": "/ops/jobs/4c1d",
            "place": "next_up",
            "due_at": "2026-12-09T22:00:00Z",
            "weight": 60,
            "count": 1,
            "button": "Open job",
        },
        {
            "id": "finance:claims_to_approve",
            "app": "finance",
            "kind": "claims_to_approve",
            "title": "Claims to approve",
            "line": "The oldest has waited 8 days",
            "link": "/finance/approve",
            "place": "waiting",
            "due_at": "2026-12-11T06:00:00Z",
            "weight": 70,
            "count": 4,
            "button": "Approve",
        },
    ]
}


class TodayItemsOut(OutModel):
    """What the projects add to Today for the person who asks."""

    items: list[TodayItemOut] = Field(
        description="Next up's items first, then Waiting on you's, each the soonest due first, "
        "then the heaviest: the same list, in the same order, as `items` in Today's answer. "
        f"At most {NEXT_UP_MOST} for Next up and {WAITING_MOST} for Waiting on you. Empty when "
        "no project has anything for this person",
        max_length=NEXT_UP_MOST + WAITING_MOST,
    )


@router.get(
    "/items",
    response_model=TodayItemsOut,
    summary="My Today items from every project, for Home's Needs you today",
    description=(
        "What the projects add to Today for the signed-in person, like Finance's claims to "
        "approve or an Ops handover: the same list as `items` in `GET /companies/assistant/today`, "
        "for people who can't open Today (it needs the Call logs or the Meetings tick). Anyone "
        "signed in may ask, a Viewer too, with or without a tick: each project gives only what "
        "this person may see, and nothing for a tick they don't have. With sign-in off, what "
        "Today shows then. A project that can't be read is left out, and the rest still shows. "
        "Free: it reads our own tables only, with no Claude and no HubSpot request."
    ),
    responses={200: {"content": {"application/json": {"example": EXAMPLE}}}},
)
async def my_today_items(
    request: Request, session: SessionDep, auth: SignedInDep, now: NowDep
) -> TodayItemsOut:
    specs = demo.shown_apps(request.app)  # less a project the demo site hides now
    # And less an item that leads into one: two projects of the menu can share a backend one.
    items = demo.shown_links(request.app, await today_items.for_person(session, specs, auth, now))
    if session.in_transaction():
        await session.rollback()  # it only read
    return TodayItemsOut(items=items)
