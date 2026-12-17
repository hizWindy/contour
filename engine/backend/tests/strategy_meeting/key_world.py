"""A made-up key projects list for the tests of Part 2 (PLAN-V38 T2-1, T2-4 and T2-5): people,
open and closed deals, the list, the last meeting's copy of it, and the last HubSpot copies.
Every name is made up (Northwind, Jo Sample).

Today is Thursday 17 Dec 2026, noon in Melbourne. The last meeting was Tuesday 15 Dec, and the
next is Tuesday 22 Dec. This quarter is Oct to Dec 2026.

| Deal | Project | On the list | Section | Value | Why it may be talked about first |
|---|---|---|---|---|---|
| 9 | Northwind fit-out | BD, Jo's, strategy 22 Dec | bd_now | A$2.1M (A$1.9M last week) | none |
| 10 | Northwind level 3 | BD, Jo's | bd_now | none | contract by 5 Dec passed, no next action |
| 11 | Northwind store | CR, Sam's | cr_next | A$850k | no next action |
| 12 | Northwind warehouse | CR, Sam's | cr_now | A$1.2M | its meeting action is late |
| 13 | Northwind HQ | BD, Focus follow-up | bd_focus | A$3M | quiet since 1 Nov |
| 14 | Northwind annex | no | | A$2.5M | |
| 15 | Northwind kiosk | no | | A$900k | |
| 16 | Northwind tower | no, and closed | | A$5M | |
| 20 | Northwind old | taken off | | A$500k last week | |
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

from apps.strategy_meeting.tables import Action, Meeting, MeetingProject, Project
from core.auth.models import User
from core.hubspot.models import HubSpotDeal, HubSpotDealStage, HubSpotSync
from tests.core.auth_world import World, make_platform_admin
from tests.strategy_meeting.helpers import JOIN, RUN, add, company, deal, person

NOW = datetime(2026, 12, 17, 1, 0, tzinfo=UTC)  # 12 pm on Thursday 17 Dec in Melbourne
TODAY = date(2026, 12, 17)
LAST_ON = date(2026, 12, 15)
COPIED_AT = datetime(2026, 12, 16, 19, 0, tzinfo=UTC)  # 6:00 am on 17 Dec in Melbourne
FULL_AT = datetime(2026, 12, 13, 19, 0, tzinfo=UTC)


@dataclass
class Listed:
    people: dict[str, User]
    projects: dict[str, Project]  # by deal id
    meeting: Meeting | None


def at(day: int, month: int = 12) -> datetime:
    return datetime(2026, month, day, 2, 0, tzinfo=UTC)


async def stages(world: World) -> None:
    await add(
        world,
        HubSpotDealStage(
            pipeline_id="whales",
            stage_id="open",
            pipeline="Whales Pipeline",
            label="Qualified Deal",
            closed=False,
        ),
        HubSpotDealStage(
            pipeline_id="sales",
            stage_id="open",
            pipeline="Sales Pipeline",
            label="Proposal",
            closed=False,
        ),
        HubSpotDealStage(
            pipeline_id="sales",
            stage_id="won",
            pipeline="Sales Pipeline",
            label="Contract Signed",
            closed=True,
        ),
    )


def whale(deal_id: str, name: str, **values: Any) -> HubSpotDeal:
    """An open Whales Pipeline deal at Northwind."""
    return deal(deal_id, "101", name, pipeline_id="whales", stage_id="open", **values)


def sale(deal_id: str, name: str, *, stage_id: str = "open", **values: Any) -> HubSpotDeal:
    """A Sales Pipeline deal at Northwind Labs: open, or won (closed)."""
    return HubSpotDeal(
        hubspot_deal_id=deal_id,
        hubspot_company_id="102",
        name=name,
        pipeline="Sales Pipeline",
        stage="Proposal" if stage_id == "open" else "Contract Signed",
        pipeline_id="sales",
        stage_id=stage_id,
        source="api",
        **values,
    )


async def deals(world: World) -> None:
    """The deals in the copy, and its companies."""
    await stages(world)
    await add(
        world,
        company("101", "Northwind", city="Melbourne"),
        company("102", "Northwind Labs", city="Sydney"),
    )
    await add(
        world,
        whale(
            "9",
            "Northwind fit-out",
            amount_aud=Decimal("2100000"),
            close_date=date(2027, 2, 1),
            owner_id="301",
            owner="Jo Sample",
            next_step="Send the test fit",
            last_activity=at(15),
            created_in_hubspot=date(2026, 9, 1),
            hubspot_url="https://app.hubspot.com/contacts/1/deal/9",
        ),
        whale(
            "10",
            "Northwind level 3",
            close_date=date(2026, 12, 5),
            owner_id="301",
            owner="Jo Sample",
            last_activity=at(14),
        ),
        sale(
            "11",
            "Northwind store",
            amount_aud=Decimal("850000"),
            close_date=date(2027, 2, 15),
            owner_id="302",
            owner="Sam Sample",
            last_activity=at(16),
        ),
        sale(
            "12",
            "Northwind warehouse",
            amount_aud=Decimal("1200000"),
            close_date=date(2026, 12, 30),
            owner_id="302",
            owner="Sam Sample",
            next_step="Book the handover",
            last_activity=at(16),
        ),
        whale(
            "13",
            "Northwind HQ",
            amount_aud=Decimal("3000000"),
            close_date=date(2027, 5, 1),
            owner_id="301",
            owner="Jo Sample",
            next_step="Call the CFO",
            last_activity=at(1, 11),
            created_in_hubspot=date(2026, 6, 1),
        ),
        whale("14", "Northwind annex", amount_aud=Decimal("2500000"), close_date=date(2027, 3, 1)),
        whale("15", "Northwind kiosk", amount_aud=Decimal("900000")),
        sale("16", "Northwind tower", amount_aud=Decimal("5000000"), stage_id="won"),
        whale("20", "Northwind old", amount_aud=Decimal("500000")),
    )


async def people(world: World) -> dict[str, User]:
    await make_platform_admin(world)
    return {
        "chair": await person(world, "chair", [RUN]),
        "jo": await person(world, "jo.sample", [JOIN], owner="301"),
        "sam": await person(world, "sam.sample", [JOIN], owner="302"),
        "vera": await person(world, "vera", [JOIN, RUN], role="viewer", owner="303"),
        "nina": await person(world, "nina", []),
    }


async def key_list(world: World, *, meeting: bool = True) -> Listed:
    """The whole made-up list (see the module text)."""
    world.clock.now = NOW
    found = await people(world)
    await deals(world)
    projects = {
        "9": Project(
            hubspot_deal_id="9",
            deal_name="Northwind fit-out",
            company_name="Northwind",
            group_key="bd",
            strategy_on=date(2026, 12, 22),
            rating=3,
        ),
        "10": Project(hubspot_deal_id="10", deal_name="Northwind level 3", group_key="bd"),
        "11": Project(hubspot_deal_id="11", deal_name="Northwind store", group_key="cr"),
        "12": Project(hubspot_deal_id="12", deal_name="Northwind warehouse", group_key="cr"),
        "13": Project(hubspot_deal_id="13", deal_name="Northwind HQ", group_key="bd", focus=True),
        "20": Project(
            hubspot_deal_id="20", deal_name="Northwind old", group_key="cr", removed_at=at(16)
        ),
    }
    await add(world, *projects.values())
    last: Meeting | None = None
    if meeting:
        last = Meeting(
            meeting_on=LAST_ON,
            state="ended",
            started_at=datetime(2026, 12, 14, 22, 0, tzinfo=UTC),
            ended_at=datetime(2026, 12, 14, 23, 30, tzinfo=UTC),
            chair_id=found["chair"].id,
        )
        await add(world, last)
        await add(
            world,
            copy(last, projects["9"], "bd_now", 0, 190_000_000, strategy_on=date(2026, 12, 12)),
            copy(last, projects["12"], "cr_now", 1, 120_000_000, close_on=date(2026, 12, 30)),
            copy(last, projects["20"], "cr_now", 2, 50_000_000),
            Action(
                meeting_id=last.id,
                project_id=projects["12"].id,
                what="Send the handover pack",
                owner_id=found["sam"].id,
                due_on=date(2026, 12, 10),
            ),
        )
    await add(
        world,
        HubSpotSync(
            mode="full",
            trigger="schedule",
            status="done",
            started_at=FULL_AT,
            finished_at=FULL_AT,
            warnings=["2 deals have no company, so they were left out"],
        ),
        HubSpotSync(
            mode="changes",
            trigger="schedule",
            status="done",
            started_at=COPIED_AT,
            finished_at=COPIED_AT,
            warnings=["1 deals have no company, so they were left out"],
        ),
    )
    return Listed(found, projects, last)


def copy(
    meeting: Meeting,
    project: Project,
    section: str,
    position: int,
    cents: int | None,
    *,
    strategy_on: date | None = None,
    close_on: date | None = None,
) -> MeetingProject:
    """The meeting's copy of one project, as the list stood that day."""
    return MeetingProject(
        meeting_id=meeting.id,
        project_id=project.id,
        hubspot_deal_id=project.hubspot_deal_id,
        deal_name=project.deal_name,
        company_name="Northwind",
        section=section,
        position=position,
        amount_cents=cents,
        strategy_on=strategy_on,
        close_on=close_on or date(2027, 2, 1),
    )


def ids(found: dict[str, Project]) -> dict[uuid.UUID, str]:
    return {project.id: deal_id for deal_id, project in found.items()}
