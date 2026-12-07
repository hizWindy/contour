"""The People tab's additions of 7 Dec 2026 (Al-khair's ask): how many days an account lasts, the
name changed here, a typed password, Show password from its encrypted copy, and the HubSpot
user's email to fill in Add person."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import datetime

import httpx
import pytest

from core.auth.models import AuditEntry, User
from core.hubspot.models import HubSpotOwner
from tests.core.auth_world import (
    CHROME,
    FIREFOX,
    GOOD,
    World,
    all_rows,
    make_account,
    make_platform_admin,
    me,
    sign_in,
)
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration

PEOPLE = "/api/v1/people"
KEY = "a-long-random-key-for-the-tests-only-0123456789"
TYPED = "plum harbour lantern seventy"  # meets the rules: long, not the email or the username


@dataclass
class Team:
    world: World
    admin: httpx.AsyncClient  # the Platform admin, signed in
    jo: httpx.AsyncClient  # Jo's browser, not signed in yet
    admin_user: User
    jo_user: User

    @property
    def path(self) -> str:
        return f"{PEOPLE}/{self.jo_user.id}"

    async def jo_signs_in(self, password: str = GOOD) -> httpx.Response:
        return await sign_in(self.jo, login="jsample", password=password)

    async def jo_row(self) -> User:
        rows: list[User] = await all_rows(self.world, User)
        return next(row for row in rows if row.id == self.jo_user.id)


@pytest.fixture
async def team(world: World) -> AsyncIterator[Team]:
    world.settings(people_password_key=KEY)
    boss = await make_platform_admin(world)
    jo = await make_account(
        world, email="jo@example.test", username="jsample", name="Jo Sample", role="staff"
    )
    async with world.browser() as admin, world.browser(FIREFOX) as browser:
        assert (await sign_in(admin)).status_code == 200
        yield Team(world, admin, browser, boss, jo)


def new_person(**changes: object) -> dict[str, object]:
    return {
        "name": "Mia Sample",
        "email": "mia@example.test",
        "role": "staff",
        "no_hubspot_user": True,
        **changes,
    }


# --- Days -----------------------------------------------------------------------------------


async def test_an_account_with_days_stops_signing_in_when_they_end(team: Team) -> None:
    made = await team.admin.post(PEOPLE, json=new_person(days=7))
    assert made.status_code == 201, made.text
    ends = datetime.fromisoformat(made.json()["expires_at"])
    assert (ends - team.world.clock.now).days == 7
    password = made.json()["starting_password"]

    async with team.world.browser(CHROME) as mia:
        assert (await sign_in(mia, login="mia@example.test", password=password)).status_code == 200
        team.world.clock.advance(days=7, minutes=1)
        assert (await me(mia)).status_code == 401  # the open session ends with the days
        assert (await sign_in(mia, login="mia@example.test", password=password)).status_code == 401


async def test_days_change_and_null_takes_the_end_away(team: Team) -> None:
    given = await team.admin.patch(team.path, json={"days": 30})
    assert given.status_code == 200, given.text
    assert given.json()["expires_at"] is not None
    assert (await team.jo_signs_in()).status_code == 200

    cleared = await team.admin.patch(team.path, json={"days": None})
    assert cleared.json()["expires_at"] is None
    assert (await team.jo_row()).expires_at is None


@pytest.mark.parametrize("days", [0, 3651])
async def test_days_outside_one_to_ten_years_are_refused(team: Team, days: int) -> None:
    assert (await team.admin.patch(team.path, json={"days": days})).status_code == 422


async def test_your_own_account_gets_no_end(team: Team) -> None:
    mine = f"{PEOPLE}/{team.admin_user.id}"
    refused = await team.admin.patch(mine, json={"days": 5})
    assert refused.status_code == 422
    assert refused.json()["errors"][0]["field"] == "body.days"


# --- The name ---------------------------------------------------------------------------------


async def test_the_name_can_change_here_and_not_to_nothing(team: Team) -> None:
    changed = await team.admin.patch(team.path, json={"name": "  Joanne   Sample "})
    assert (changed.status_code, changed.json()["name"]) == (200, "Joanne Sample")
    assert (await team.admin.patch(team.path, json={"name": "  "})).status_code == 422
    assert (await team.jo_row()).name == "Joanne Sample"


# --- A typed password, and Show password --------------------------------------------------------


async def test_a_typed_password_works_and_show_password_gives_it_back(team: Team) -> None:
    assert (await team.jo_signs_in()).status_code == 200
    answer = await team.admin.post(
        f"{team.path}/password", json={"password": TYPED, "sign_out": False}
    )
    assert answer.status_code == 200, answer.text
    assert answer.json()["starting_password"] == TYPED
    assert (await me(team.jo)).status_code == 200  # Jo stays signed in

    row = await team.jo_row()
    assert row.shown_password is not None and TYPED not in row.shown_password  # encrypted
    listed = {person["id"]: person for person in (await team.admin.get(PEOPLE)).json()}
    assert listed[str(team.jo_user.id)]["password_shown"] is True

    shown = await team.admin.post(f"{team.path}/password/show")
    assert shown.status_code == 200, shown.text
    assert shown.json() == {"login": "jsample", "password": TYPED}
    assert shown.headers["cache-control"] == "no-store"
    entries = [
        row
        for row in await all_rows(team.world, AuditEntry)
        if row.user_id == team.jo_user.id and row.details.get("looked_at") == "sign_in_details"
    ]
    assert len(entries) == 1 and TYPED not in str(entries[0].details)


async def test_a_made_password_is_shown_too_and_a_weak_typed_one_is_refused(team: Team) -> None:
    made = await team.admin.post(f"{team.path}/password", json={"sign_out": True})
    password = made.json()["starting_password"]
    assert (await team.admin.post(f"{team.path}/password/show")).json()["password"] == password

    weak = await team.admin.post(f"{team.path}/password", json={"password": "jsample"})
    assert weak.status_code == 422
    assert weak.json()["code"] == "password_refused"
    assert {error["field"] for error in weak.json()["errors"]} == {"body.password"}


async def test_no_copy_without_a_key_or_after_another_change(team: Team) -> None:
    team.world.settings(postgres_password="")  # no key and no database password: nothing kept
    assert (await team.admin.post(f"{team.path}/password", json={})).status_code == 200
    assert (await team.jo_row()).shown_password is None
    missing = await team.admin.post(f"{team.path}/password/show")
    assert (missing.status_code, missing.json()["code"]) == (404, "no_password_copy")

    team.world.settings(people_password_key=KEY)
    assert (await team.admin.post(f"{team.path}/password", json={})).status_code == 200
    team.world.settings(people_password_key=KEY + "-changed")  # a new key can't read it
    assert (await team.admin.post(f"{team.path}/password/show")).status_code == 404


async def test_a_new_person_typed_password_and_a_staff_user_cannot_look(team: Team) -> None:
    made = await team.admin.post(PEOPLE, json=new_person(password=TYPED))
    assert (made.status_code, made.json()["starting_password"]) == (201, TYPED)
    assert made.json()["password_shown"] is True
    mia = f"{PEOPLE}/{made.json()['id']}/password/show"
    assert (await team.admin.post(mia)).json()["password"] == TYPED

    assert (await team.jo_signs_in()).status_code == 200
    assert (await team.jo.post(mia)).status_code == 403


# --- The HubSpot user's email -------------------------------------------------------------------


async def test_the_hubspot_email_fills_in_and_is_never_kept(team: Team) -> None:
    fake = FakeHubSpot()
    fake.add_owner("301", "Mia Sample", email=" Mia.Sample@Example.test ")
    team.world.app.state.hubspot_provider = lambda: fake
    async with team.world.factory() as db:
        db.add(HubSpotOwner(owner_id="301", name="Mia Sample"))
        await db.commit()

    found = await team.admin.get(f"{PEOPLE}/hubspot-email", params={"owner_id": "301"})
    assert found.status_code == 200, found.text
    assert found.json() == {"email": "mia.sample@example.test"}
    assert found.headers["cache-control"] == "no-store"

    unknown = await team.admin.get(f"{PEOPLE}/hubspot-email", params={"owner_id": "999"})
    assert unknown.status_code == 422
    assert (await team.jo_signs_in()).status_code == 200
    looked = await team.jo.get(f"{PEOPLE}/hubspot-email", params={"owner_id": "301"})
    assert looked.status_code == 403


async def test_the_hubspot_email_without_a_key_says_to_type_it(team: Team) -> None:
    team.world.app.state.hubspot_provider = lambda: None
    async with team.world.factory() as db:
        db.add(HubSpotOwner(owner_id="302", name="Sam Example"))
        await db.commit()
    answer = await team.admin.get(f"{PEOPLE}/hubspot-email", params={"owner_id": "302"})
    assert (answer.status_code, answer.json()["code"]) == (503, "hubspot_not_set_up")
