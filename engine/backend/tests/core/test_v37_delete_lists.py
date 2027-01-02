"""PLAN-V37 T2-2 (choice 15): new work can't pick a deleted person, and past work still shows them.

Each list or picker of people, and each job made for one person, is asked about Jo before and
after Jo is deleted: the pickers and the jobs leave Jo out after, and the history (names on past
work, the Activity page's list, the sign-in log) keeps Jo. Most of them already skip a switched-off
person, and Delete switches sign-in off, so they skip a deleted one with no change; these tests
keep it that way. Every name and address is made up.
"""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy import update

from apps.calendar.connect import may_book
from apps.companies import call_tips_store, day_plan_store, week_summary_store
from apps.companies.accounts import store as accounts_store
from apps.companies.calls_nudge import people_waiting
from apps.companies.meeting_store import list_team
from apps.companies.tables import CallNote
from apps.companies.weekly_report import reporters
from apps.ops.jobs import managers
from core.auth import users
from core.auth.models import AuditEntry, User
from core.config import Settings
from core.data.core_tables import CORE_TABLES
from core.hubspot import owners
from core.hubspot.models import HubSpotOwner
from tests.core.auth_world import World, all_rows, make_account, make_platform_admin, sign_in

pytestmark = pytest.mark.integration

PEOPLE = "/api/v1/people"
OWNER = "301"
TICKS = [
    "companies.companies",
    "companies.call_logs",
    "companies.meetings",
    "companies.research",
    "ops.jobs",
    "calendar.book",
]


@dataclass
class Team:
    world: World
    admin: httpx.AsyncClient
    jo: User


@pytest.fixture
async def team(world: World) -> AsyncIterator[Team]:
    await make_platform_admin(world, name="Al-khair Pama")
    jo = await make_account(
        world,
        email="jo.sample@contourinteriors.com.au",
        username="jo.sample",
        name="Jo Sample",
        role="staff",
    )
    async with world.factory() as db:
        db.add(HubSpotOwner(owner_id=OWNER, name="Jo Sample"))
        await db.execute(
            update(User)
            .where(User.id == jo.id)
            .values(
                features=TICKS,
                apps=["companies", "ops", "calendar"],
                hubspot_owner_id=OWNER,
                hubspot_owner_matched_by="person",
            )
        )
        db.add(
            CallNote(
                made_by=jo.id,
                company_key="1",
                company_name="Northwind",
                text="Spoke to Pat. The lease ends next March.",
                source="typed",
                called_at=datetime.now(UTC),
                status="to_confirm",
            )
        )
        await db.commit()
    async with world.browser() as admin:
        assert (await sign_in(admin)).status_code == 200
        yield Team(world, admin, jo)


async def picks_jo(team: Team) -> dict[str, bool]:
    """Whether each picker and each job made for one person still has Jo."""
    jo = team.jo.id
    async with team.world.factory() as db:
        row = await db.get(User, jo)
        assert row is not None
        team_list = await list_team(db, None)
        return {
            "weekly report and First calls": jo in [u.id for u in await reporters(db)],
            "call tips": jo in [u.id for u in await call_tips_store.people(db)],
            "day plans": jo in [u.id for u in await day_plan_store.people(db)],
            "the week's summaries": jo in [u.id for u in await week_summary_store.people(db)],
            "call reminders": jo in [p.user_id for p in await people_waiting(db, Settings())],
            "My accounts": OWNER in [o.owner_id for o in await accounts_store.owners(db, [])],
            "Ops managers": jo in [p.id for p in (await managers(db)).people],
            "pre-read emails and the team email": await owners.rep_of_owner(db, OWNER) is not None,
            "teammates": any(m.owner_id == OWNER and m.has_account for m in team_list),
            "Calendar": may_book(row, team.world.clock.now),
        }


async def test_pickers_and_jobs_leave_a_deleted_person_out(team: Team) -> None:
    before = await picks_jo(team)
    assert all(before.values()), before
    assert (await team.admin.delete(f"{PEOPLE}/{team.jo.id}")).status_code == 200
    after = await picks_jo(team)
    assert not any(after.values()), after


async def test_after_restore_they_are_picked_again(team: Team) -> None:
    assert (await team.admin.delete(f"{PEOPLE}/{team.jo.id}")).status_code == 200
    assert (await team.admin.post(f"{PEOPLE}/{team.jo.id}/restore")).status_code == 200
    again = await picks_jo(team)
    assert all(again.values()), again


async def test_history_keeps_their_name(team: Team) -> None:
    assert (await team.admin.delete(f"{PEOPLE}/{team.jo.id}")).status_code == 200
    async with team.world.factory() as db:
        assert await users.names_of(db, [team.jo.id]) == {team.jo.id: "Jo Sample"}
    # Their Activity page reads the people list, which keeps them, and their sign-in log.
    listed = (await team.admin.get(PEOPLE)).json()
    assert [row["name"] for row in listed if row["deleted_at"]] == ["Jo Sample"]
    activity = await team.admin.get(f"{PEOPLE}/{team.jo.id}/activity/sign-ins")
    assert activity.status_code == 200, activity.text
    assert "account_deleted" in [item["event"] for item in activity.json()["items"]]
    log: list[AuditEntry] = await all_rows(team.world, AuditEntry)
    assert any(row.event == "account_deleted" and row.user_id == team.jo.id for row in log)


def test_the_data_tab_shows_who_is_deleted() -> None:
    (people,) = [table for table in CORE_TABLES if table.table == "core.users"]
    assert ("deleted_at", "Deleted") in [(column.key, column.label) for column in people.columns]
