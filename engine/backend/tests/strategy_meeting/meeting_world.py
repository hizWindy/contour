"""A made-up meeting week for Part 4's tests (PLAN-V38): people, deals, key projects, the last
meeting and its actions, on the test database, with the fake AI and the fake HubSpot. Every name
and address is made up (Northwind, Jo Sample).

The meeting is on Tuesday 15 Dec 2026 at 9 am in Melbourne; the last one was on Tuesday 8 Dec.
"""

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import httpx

from apps.strategy_meeting.tables import Action, Meeting, Project
from core.auth.models import User
from core.email.sender import log_sender
from tests.core.auth_world import World, make_platform_admin
from tests.core.hubspot_fake import FakeHubSpot, deal_definitions, deal_field
from tests.dashboards.ai_fakes import FakeClaude, use_claude
from tests.strategy_meeting.helpers import API, JOIN, RUN, add, as_person, company, deal, person

MEETINGS = f"{API}/meetings"
TUESDAY = datetime(2026, 12, 14, 22, 30, tzinfo=UTC)  # 9:30 am on Tue 15 Dec, in Melbourne
LAST_STARTED = datetime(2026, 12, 7, 22, 0, tzinfo=UTC)  # 9 am on Tue 8 Dec
LAST_ENDED = datetime(2026, 12, 7, 23, 0, tzinfo=UTC)
NEXT_MEETING = date(2026, 12, 22)
TASK_ID = "7001"  # the last meeting's open action's task in HubSpot


@dataclass
class Week:
    people: dict[str, User]
    projects: dict[str, Project]
    last: Meeting
    last_actions: dict[str, Action]

    def id(self, who: str) -> str:
        return str(self.people[who].id)

    def project(self, name: str) -> str:
        return str(self.projects[name].id)


async def a_week(world: World) -> Week:
    """Three key projects: Fabrikam's contract date passed (first), Northwind has a late action
    (first) and Contoso is next quarter's. Jo and Sam are reps with HubSpot users; Kim has none.
    The chair has the Run tick, and so does a second chair."""
    world.clock.now = TUESDAY
    await make_platform_admin(world)
    people = {
        "chair": await person(world, "chair", [RUN], owner="300", name="Cam Chair"),
        "second": await person(world, "second.chair", [RUN], name="Lee Second"),
        "jo": await person(world, "jo.sample", [JOIN], owner="301", name="Jo Sample"),
        "sam": await person(world, "sam.sample", [JOIN], owner="302", name="Sam Sample"),
        "kim": await person(world, "kim.sample", [JOIN], name="Kim Sample"),
        "vera": await person(world, "vera", [RUN], role="viewer", name="Vera Viewer"),
        "outsider": await person(world, "outsider", [], name="Pat Outsider"),
    }
    await add(world, company("101", "Northwind"), company("102", "Contoso"))
    await add(world, company("103", "Fabrikam"))
    await add(
        world,
        deal(
            "9",
            "101",
            "Northwind fit-out",
            owner_id="301",
            amount_aud=Decimal("2400000"),
            close_date=date(2027, 1, 29),
            last_activity=TUESDAY,
        ),
        deal(
            "10",
            "102",
            "Contoso level 3",
            owner_id="302",
            amount_aud=Decimal("600000"),
            close_date=date(2027, 3, 31),
            last_activity=TUESDAY,
        ),
        deal(
            "11",
            "103",
            "Fabrikam store",
            owner_id="301",
            amount_aud=Decimal("900000"),
            close_date=date(2026, 12, 3),
            last_activity=TUESDAY,
        ),
    )
    projects = {
        "northwind": Project(
            hubspot_deal_id="9",
            deal_name="Northwind fit-out",
            company_name="Northwind",
            group_key="bd",
        ),
        "contoso": Project(
            hubspot_deal_id="10",
            deal_name="Contoso level 3",
            company_name="Contoso",
            group_key="bd",
        ),
        "fabrikam": Project(
            hubspot_deal_id="11",
            deal_name="Fabrikam store",
            company_name="Fabrikam",
            group_key="cr",
        ),
    }
    last = Meeting(
        meeting_on=date(2026, 12, 8),
        state="ended",
        started_at=LAST_STARTED,
        ended_at=LAST_ENDED,
        chair_id=people["chair"].id,
        minutes_sent_at=LAST_ENDED,
    )
    await add(world, *projects.values(), last)
    northwind = projects["northwind"].id
    actions = {
        "test_fit": Action(
            meeting_id=last.id,
            project_id=northwind,
            hubspot_deal_id="9",
            what="Send Northwind the test fit",
            owner_id=people["jo"].id,
            due_on=date(2026, 12, 16),
            hubspot_task_id=TASK_ID,
        ),
        "site_visit": Action(
            meeting_id=last.id,
            project_id=northwind,
            hubspot_deal_id="9",
            what="Book the site visit",
            owner_id=people["jo"].id,
            due_on=date(2026, 12, 10),
        ),
        "landlord": Action(
            meeting_id=last.id,
            project_id=projects["contoso"].id,
            hubspot_deal_id="10",
            what="Call the landlord",
            owner_id=people["sam"].id,
            due_on=date(2026, 12, 9),
            status="done",
            done_at=datetime(2026, 12, 9, 2, 0, tzinfo=UTC),
        ),
    }
    await add(world, *actions.values())
    return Week(people, projects, last, actions)


def a_hubspot(world: World) -> FakeHubSpot:
    """The fake HubSpot, with writing on: the three deals, their companies and the open task."""
    fake = FakeHubSpot(
        deal_fields=[
            *deal_definitions(leave_out=("closedate", "amount")),
            deal_field("closedate", "date", "date"),
            deal_field("amount", "number", "number"),
        ]
    )
    fake.grant_deal_writes()
    for company_id, name in (("101", "Northwind"), ("102", "Contoso"), ("103", "Fabrikam")):
        fake.add_company(company_id, name=name)
    fake.add_deal(
        "9", "101", dealname="Northwind fit-out", closedate="2027-01-29", amount="2400000"
    )
    fake.add_deal("10", "102", dealname="Contoso level 3", closedate="2027-03-31", amount="600000")
    fake.add_deal("11", "103", dealname="Fabrikam store", closedate="2026-12-03", amount="900000")
    fake.add_task(
        TASK_ID,
        companies=["101"],
        hs_task_subject="Send Northwind the test fit",
        hs_task_status="NOT_STARTED",
        hubspot_owner_id="301",
        hs_timestamp="2026-12-15T22:00:00Z",
    )
    world.app.state.hubspot_provider = lambda: fake
    return fake


def fake_ai(world: World) -> Iterator[FakeClaude]:
    """A fixture's body: the fake AI, and no email left from another test."""
    log_sender().sent.clear()
    yield from use_claude(world)
    log_sender().sent.clear()


async def call(world: World, login: str, method: str, path: str, **sent: Any) -> httpx.Response:
    async with as_person(world, login) as browser:
        return await browser.request(method, path, **sent)


async def ok(world: World, login: str, method: str, path: str, **sent: Any) -> Any:
    answer = await call(world, login, method, path, **sent)
    assert answer.status_code in (200, 201), answer.text
    return answer.json()


async def started(world: World, login: str = "chair") -> dict[str, Any]:
    found: dict[str, Any] = await ok(world, login, "POST", MEETINGS)
    return found
