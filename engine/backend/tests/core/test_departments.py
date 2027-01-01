"""Departments (1 Jan 2027, Al-khair's ask): picking one gives a person that department's ticks, and
the server opens exactly what those ticks open.

- The lists: seven departments, none with a Lead Finder tick, and the website's copy is the same.
- Add person and Edit person: a department sets the ticks, ticks sent with it win, and a label on
  an Admin, the same department again, or none changes no tick.
- The access is real: a Finance person can't open a deal by its address, and a move to Ops counts
  from their next request. A Viewer in the same department reads and never changes anything.
- The migration: nobody has a department to start, and nobody's ticks change.

Made-up people only.
"""

import re
import uuid
from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any, get_args

import httpx
import psycopg
import pytest
from alembic import command
from psycopg import sql

from core.auth.departments import (
    DEPARTMENT_FEATURES,
    DEPARTMENT_LABELS,
    Department,
    known_department,
    starting_features,
)
from core.auth.features import FEATURES, default_features, normalize_features
from core.auth.models import AuditEntry, User
from core.config import get_settings
from tests.conftest import alembic_config, server_conninfo
from tests.core.auth_world import GOOD, World, all_rows, make_account, make_platform_admin, sign_in

PEOPLE = "/api/v1/people"
WEBSITE = Path(__file__).resolve().parents[3] / "frontend" / "src" / "auth" / "departments.ts"

FINANCE = ["dashboards.claims", "dashboards.card_coding", "finance.approve", "finance.card_coding"]
OPS = ["dashboards.ops", "ops.jobs"]
BD = [
    "companies.companies",
    "companies.call_logs",
    "companies.meetings",
    "companies.call_prep",
    "companies.deals",
]


# --- The lists --------------------------------------------------------------------------------


def test_the_departments_and_what_each_one_opens() -> None:
    assert list(DEPARTMENT_LABELS.values()) == [
        "Management",
        "BD and Sales",
        "Finance",
        "Ops",
        "Design",
        "Pre-construction",
        "Other",
    ]
    assert set(DEPARTMENT_LABELS) == set(DEPARTMENT_FEATURES) == set(get_args(Department))
    assert starting_features("staff", "finance") == FINANCE
    assert starting_features("staff", "ops") == OPS
    assert starting_features("staff", "bd_sales") == BD
    management = starting_features("staff", "management")
    assert [tick for tick in FEATURES if tick.startswith("dashboards.")] == management[2:]
    assert management[:2] == ["strategy_meeting.join", "strategy_meeting.run"]
    for nothing_yet in ("design", "pre_construction", "other"):
        assert starting_features("staff", nothing_yet) == []
    # The Lead Finder goes by person, so no department brings it.
    for ticks in DEPARTMENT_FEATURES.values():
        assert not [tick for tick in ticks if tick.startswith("lead_finder.")]


def test_a_viewer_gets_the_same_ticks_an_admin_all_and_no_department_the_roles_own() -> None:
    for department in DEPARTMENT_FEATURES:
        assert starting_features("viewer", department) == starting_features("staff", department)
        assert starting_features("admin", department) == list(FEATURES)
    for role in ("staff", "viewer", "admin"):
        assert starting_features(role, None) == default_features(role)
    # A name from newer code, read after a rollback, is no department: nothing breaks.
    assert known_department("marketing") is None
    assert starting_features("staff", "marketing") == default_features("staff")


def test_the_websites_list_is_the_servers() -> None:
    """Add person shows the ticks before they are saved, so the website keeps a copy."""
    text = WEBSITE.read_text(encoding="utf-8")
    found = re.findall(r"key: '(\w+)',\s*label: '([^']+)',\s*features: \[([^\]]*)\]", text)
    website = [
        (key, label, normalize_features(re.findall(r"'([^']+)'", ticks)))
        for key, label, ticks in found
    ]
    assert website == [
        (key, label, normalize_features(DEPARTMENT_FEATURES[key]))
        for key, label in DEPARTMENT_LABELS.items()
    ]


# --- Through the People API ---------------------------------------------------------------------


@dataclass
class Team:
    world: World
    admin: httpx.AsyncClient  # the Platform admin, signed in
    jo: httpx.AsyncClient  # Jo's browser
    jo_user: User

    @property
    def path(self) -> str:
        return f"{PEOPLE}/{self.jo_user.id}"

    async def change(self, **patch: Any) -> dict[str, Any]:
        answer = await self.admin.patch(self.path, json=patch)
        assert answer.status_code == 200, answer.text
        body: dict[str, Any] = answer.json()
        return body

    async def add(self, **changes: Any) -> dict[str, Any]:
        answer = await self.admin.post(
            PEOPLE,
            json={
                "name": "Mia Sample",
                "email": f"mia-{uuid.uuid4().hex[:8]}@example.test",
                "no_hubspot_user": True,
                **changes,
            },
        )
        assert answer.status_code == 201, answer.text
        body: dict[str, Any] = answer.json()
        return body

    async def log(self, event: str) -> dict[str, Any]:
        """The newest line of this kind."""
        rows = [row for row in await all_rows(self.world, AuditEntry) if row.event == event]
        details: dict[str, Any] = max(rows, key=lambda row: row.id).details
        return details


@pytest.fixture
async def team(world: World) -> AsyncIterator[Team]:
    await make_platform_admin(world)
    jo = await make_account(
        world, email="jo@example.test", username="jsample", name="Jo Sample", role="staff"
    )
    async with world.browser() as admin, world.browser() as browser:
        assert (await sign_in(admin)).status_code == 200
        yield Team(world, admin, browser, jo)


@pytest.mark.integration
async def test_a_new_person_starts_with_their_departments_ticks(team: Team) -> None:
    finance = await team.add(department="finance")
    assert (finance["department"], finance["features"]) == ("finance", FINANCE)
    assert finance["apps"] == ["dashboards", "finance"]
    assert (await team.log("account_created"))["department"] == "finance"

    viewer = await team.add(department="ops", role="viewer")
    assert (viewer["role"], viewer["features"]) == ("viewer", OPS)
    # Ticks sent with it win, and an Admin has every tick whatever the department.
    by_hand = await team.add(department="ops", features=["ops.jobs", "calendar.book"])
    assert by_hand["features"] == ["ops.jobs", "calendar.book"]
    admin = await team.add(department="bd_sales", role="admin")
    assert (admin["department"], admin["features"]) == ("bd_sales", list(FEATURES))
    # With none, a new person starts as before.
    nobody = await team.add()
    assert (nobody["department"], nobody["features"]) == (None, ["companies.call_logs"])


@pytest.mark.integration
async def test_picking_a_department_sets_the_ticks_and_only_a_new_one_does(team: Team) -> None:
    moved = await team.change(department="finance")
    assert (moved["department"], moved["features"]) == ("finance", FINANCE)
    assert moved["apps"] == ["dashboards", "finance"]
    logged = await team.log("account_changed")
    assert (logged["fields"], logged["department"]) == (["department"], "finance")

    # An extra tick by hand stays: on another save, the same department again, and none.
    extra = [*FINANCE, "calendar.book"]
    assert (await team.change(features=extra))["features"] == extra
    assert (await team.change(position="Accounts"))["features"] == extra
    assert (await team.change(department="finance"))["features"] == extra
    cleared = await team.change(department=None)
    assert (cleared["department"], cleared["features"]) == (None, extra)

    # Undo sends the ticks they had with the department they had: both are kept as sent.
    await team.change(department="ops")
    back = await team.change(department="finance", features=extra)
    assert (back["department"], back["features"]) == ("finance", extra)

    listed = {row["id"]: row for row in (await team.admin.get(PEOPLE)).json()}
    assert listed[str(team.jo_user.id)]["department"] == "finance"


@pytest.mark.integration
async def test_for_an_admin_it_is_a_label_until_they_leave_that_role(team: Team) -> None:
    await team.change(role="admin")
    labelled = await team.change(department="finance")
    assert (labelled["department"], labelled["features"]) == ("finance", list(FEATURES))
    staff = await team.change(role="staff")
    assert (staff["department"], staff["features"]) == ("finance", FINANCE)
    # A new role and a new department in one save: the new department's ticks.
    await team.change(role="admin")
    assert (await team.change(role="viewer", department="ops"))["features"] == OPS


@pytest.mark.integration
async def test_a_department_nobody_knows_is_refused_and_only_the_platform_admin_sets_one(
    team: Team,
) -> None:
    for wrong in ("marketing", "Finance", ""):
        refused = await team.admin.patch(team.path, json={"department": wrong})
        assert refused.status_code == 422, wrong
        assert refused.json()["errors"][0]["field"] == "body.department"
    assert (await sign_in(team.jo, login="jsample")).status_code == 200
    own = await team.jo.patch(team.path, json={"department": "management"})
    assert (own.status_code, own.json()["code"]) == (403, "platform_admin_only")


@pytest.mark.integration
async def test_the_department_decides_what_opens_from_the_next_request(team: Team) -> None:
    """Not only the menu: the server refuses an address the department has no tick for."""
    claims, statement = "/api/v1/finance/approver/claims", "/api/v1/finance/card/accounts"
    jobs, deals = "/api/v1/ops/jobs", "/api/v1/companies/deals"
    await team.change(department="finance")
    assert (await sign_in(team.jo, login="jsample", password=GOOD)).status_code == 200
    for path, status in ((claims, 200), (statement, 200), (jobs, 403), (deals, 403)):
        assert (await team.jo.get(path)).status_code == status, path

    await team.change(department="ops")  # Jo stays signed in
    for path, status in ((claims, 403), (jobs, 200), (deals, 403)):
        assert (await team.jo.get(path)).status_code == status, path
    await team.change(department="bd_sales")
    for path, status in ((claims, 403), (jobs, 403), (deals, 200)):
        assert (await team.jo.get(path)).status_code == status, path

    # A department with no pages yet: their own claims still open, as for everyone.
    await team.change(department="design")
    for path, status in ((claims, 403), (jobs, 403), (deals, 403), ("/api/v1/finance/claims", 200)):
        assert (await team.jo.get(path)).status_code == status, path


@pytest.mark.integration
async def test_a_viewer_in_a_department_reads_and_changes_nothing(team: Team) -> None:
    await team.change(department="ops", role="viewer")
    assert (await sign_in(team.jo, login="jsample")).status_code == 200
    assert (await team.jo.get("/api/v1/ops/jobs")).status_code == 200
    added = await team.jo.post("/api/v1/ops/jobs", json={"name": "Level 4"})
    assert (added.status_code, added.json()["code"]) == (403, "viewer_read_only")


# --- The migration --------------------------------------------------------------------------------


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo)."""
    settings = get_settings()
    name = f"{settings.postgres_db}_departments"
    server = server_conninfo(settings)
    drop = sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name))
    with psycopg.connect(server, autocommit=True) as connection:
        connection.execute(drop)
        connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    try:
        yield settings.database_url(name), server_conninfo(settings, name)
    finally:
        with psycopg.connect(server, autocommit=True) as connection:
            connection.execute(drop)


@pytest.mark.integration
def test_0057_gives_nobody_a_department_and_changes_no_tick(scratch: tuple[str, str]) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    command.upgrade(config, "0056_v40_card_history")
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "INSERT INTO core.users (id, email, name, role, password_hash, features) "
            "VALUES (%s, 'jo@example.test', 'Jo Sample', 'staff', 'x', %s)",
            (uuid.uuid4(), ["ops.jobs"]),
        )
    command.upgrade(config, "0057_user_department")
    with psycopg.connect(conninfo, autocommit=True) as connection:
        row = connection.execute("SELECT department, features FROM core.users").fetchone()
        assert row == (None, ["ops.jobs"])
        connection.execute("UPDATE core.users SET department = 'ops'")
    command.downgrade(config, "0056_v40_card_history")
    with psycopg.connect(conninfo) as connection:
        assert connection.execute("SELECT features FROM core.users").fetchone() == (["ops.jobs"],)
    command.upgrade(config, "head")
