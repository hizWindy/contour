"""PLAN-V37 T2-1: Delete and Restore a person.

Delete keeps the record: the person is signed out and can't sign in (with the switched-off words),
their Outlook keys go, their HubSpot user is free (the log keeps which it was), their invite link
stops, and their calls, claims and runs keep their name. Nobody deletes their own account or the
Platform admin's, and only the Platform admin may delete or restore. Restore brings them back as
they were, signed out, with their HubSpot user only when it's free. Add person with a deleted
person's email or username gets a 409 that names them. Every name and address is made up.

PLAN-V41 T1-5: what AI wrote for that person alone goes too (their day plans, call tips and week
summaries). The rest stays, so Restore brings back the people they stopped ringing.
"""

import uuid
from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from apps.calendar.tables import Connection
from apps.companies.helper_models import (
    CallRest,
    CallTips,
    DayPlan,
    Promise,
    PromiseRead,
    ThankYou,
    WeeklyReport,
    WeekSummary,
)
from apps.companies.tables import CallNote
from apps.finance import claim_store
from apps.finance.tables import Category, Claim
from core.auth import users
from core.auth.models import AuditEntry, User, UserSession
from core.email import sender
from core.hubspot import owners
from core.hubspot.models import HubSpotOwner
from core.runs.models import Run
from tests.core.auth_world import (
    FIREFOX,
    GOOD,
    World,
    all_rows,
    make_account,
    make_platform_admin,
    me,
    sign_in,
)

pytestmark = pytest.mark.integration

PEOPLE = "/api/v1/people"
WELCOME = "/api/v1/auth/welcome"
KEY = "a-long-random-key-for-the-tests-only-0123456789"
SITE = "https://contour.example.test"
JO = "jo.sample@contourinteriors.com.au"
OWNER = "301"


@dataclass
class Team:
    world: World
    admin: httpx.AsyncClient  # the Platform admin, signed in
    boss: User
    jo: User

    @property
    def path(self) -> str:
        return f"{PEOPLE}/{self.jo.id}"

    async def delete(self, user_id: uuid.UUID | None = None) -> httpx.Response:
        return await self.admin.delete(f"{PEOPLE}/{user_id or self.jo.id}")

    async def restore(self, user_id: uuid.UUID | None = None) -> httpx.Response:
        return await self.admin.post(f"{PEOPLE}/{user_id or self.jo.id}/restore")

    async def row(self, user_id: uuid.UUID | None = None) -> User:
        wanted = user_id or self.jo.id
        rows: list[User] = await all_rows(self.world, User)
        return next(row for row in rows if row.id == wanted)

    async def listed(self, user_id: uuid.UUID | None = None) -> dict[str, Any]:
        answer = await self.admin.get(PEOPLE)
        assert answer.status_code == 200, answer.text
        wanted = str(user_id or self.jo.id)
        return next(row for row in answer.json() if row["id"] == wanted)

    async def log(self, event: str) -> list[AuditEntry]:
        rows: list[AuditEntry] = await all_rows(self.world, AuditEntry)
        mine = [row for row in rows if row.event == event and row.user_id == self.jo.id]
        return sorted(mine, key=lambda row: row.id)

    async def link(self, user_id: uuid.UUID, owner_id: str | None, by: str | None) -> None:
        async with self.world.factory() as db:
            await db.execute(
                update(User)
                .where(User.id == user_id)
                .values(hubspot_owner_id=owner_id, hubspot_owner_matched_by=by)
            )
            await db.commit()

    async def jo_signs_in(self, browser: httpx.AsyncClient) -> httpx.Response:
        return await sign_in(browser, login="jo.sample", password=GOOD)


@pytest.fixture
def outbox() -> Iterator[list[sender.Email]]:
    sent = sender.log_sender().sent
    sent.clear()
    yield sent
    sent.clear()


@pytest.fixture
async def team(world: World) -> AsyncIterator[Team]:
    world.settings(people_password_key=KEY, app_url=SITE)
    boss = await make_platform_admin(world, name="Al-khair Pama")
    jo = await make_account(world, email=JO, username="jo.sample", name="Jo Sample", role="staff")
    async with world.factory() as db:
        db.add(HubSpotOwner(owner_id=OWNER, name="Jo Sample"))
        await db.commit()
    async with world.browser() as admin:
        assert (await sign_in(admin)).status_code == 200
        yield Team(world, admin, boss, jo)


def stamp(moment: datetime) -> str:
    return moment.isoformat().replace("+00:00", "Z")


# --- Delete ---------------------------------------------------------------------------------------


async def test_a_deleted_person_is_signed_out_and_refused_with_the_switched_off_words(
    team: Team,
) -> None:
    async with team.world.browser(FIREFOX, ip="10.0.0.7") as jo:
        assert (await team.jo_signs_in(jo)).status_code == 200
        async with team.world.browser(FIREFOX, ip="10.0.0.8") as switched_off_words:
            # What a switched-off account answers, to compare with.
            sam = await make_account(
                team.world, email="sam@example.test", username="sam", name="Sam Example"
            )
            await team.admin.patch(f"{PEOPLE}/{sam.id}", json={"active": False})
            off = await sign_in(switched_off_words, login="sam")

        deleted = await team.delete()
        assert deleted.status_code == 200, deleted.text
        body = deleted.json()
        assert body["active"] is False
        assert body["deleted_at"] == stamp(team.world.clock.now)
        assert body["deleted_by_name"] == "Al-khair Pama"

        assert (await me(jo)).status_code == 401  # signed out at once
        refused = await team.jo_signs_in(jo)
    assert refused.status_code == 401
    assert (refused.json()["title"], refused.json()["detail"], refused.json()["code"]) == (
        off.json()["title"],
        off.json()["detail"],
        off.json()["code"],
    )
    sessions: list[UserSession] = await all_rows(team.world, UserSession)
    assert all(row.ended_at is not None for row in sessions if row.user_id == team.jo.id)

    failed = [row for row in await team.log("sign_in_failed")]
    assert failed[-1].details["reason"] == "deleted"  # for the log's reader, never the person
    (entry,) = await team.log("account_deleted")
    assert entry.details["was_active"] is True
    assert entry.details["sessions_ended"] == 1
    assert entry.details["admin_name"] == "Al-khair Pama"
    row = await team.row()
    # Old code only reads `active`: it keeps a deleted person out too (PLAN-V37 M2).
    assert (row.active, row.deleted_by) == (False, team.boss.id)


async def test_delete_takes_away_the_outlook_keys(team: Team) -> None:
    async with team.world.factory() as db:
        db.add(
            Connection(
                user_id=team.jo.id,
                status="connected",
                access_token="locked-made-up-access",
                refresh_token="locked-made-up-refresh",
            )
        )
        await db.commit()
    assert (await team.delete()).status_code == 200
    connections: list[Connection] = await all_rows(team.world, Connection)
    assert [row for row in connections if row.user_id == team.jo.id] == []
    (entry,) = await team.log("account_deleted")
    assert entry.details["forgot"] == ["outlook_calendar"]


async def test_delete_frees_the_hubspot_user_and_the_sync_never_links_them_again(
    team: Team,
) -> None:
    await team.link(team.jo.id, OWNER, "email")
    assert (await team.delete()).status_code == 200

    row = await team.row()
    assert (row.hubspot_owner_id, row.hubspot_owner_matched_by) == (None, None)
    assert (await team.listed())["hubspot"] == "not_set"
    (entry,) = await team.log("account_deleted")
    assert (entry.details["hubspot_owner_id"], entry.details["hubspot_owner_matched_by"]) == (
        OWNER,
        "email",
    )

    async with team.world.factory() as db:  # the sync's email match finds Jo's email again
        await owners._save_links(db, {JO: OWNER})
        await db.commit()
    assert (await team.row()).hubspot_owner_id is None

    # Free for someone else.
    sam = await make_account(
        team.world, email="sam@example.test", username="sam", name="Sam Example", role="staff"
    )
    linked = await team.admin.put(f"{PEOPLE}/{sam.id}/hubspot-owner", json={"owner_id": OWNER})
    assert linked.status_code == 200, linked.text


async def test_delete_stops_the_invite_link(team: Team, outbox: list[sender.Email]) -> None:
    made = await team.admin.post(
        PEOPLE,
        json={
            "name": "Lee Sample",
            "email": "lee.sample@contourinteriors.com.au",
            "role": "staff",
            "no_hubspot_user": True,
            "invite": True,
        },
    )
    assert made.status_code == 201, made.text
    code = made.json()["invite_sent"]["link"].split("#", 1)[1]
    lee = uuid.UUID(made.json()["id"])
    async with team.world.browser(FIREFOX, ip="10.0.0.9") as browser:
        assert (await browser.post(f"{WELCOME}/check", json={"code": code})).status_code == 200
        assert (await team.delete(lee)).status_code == 200
        stopped = await browser.post(f"{WELCOME}/check", json={"code": code})
        assert stopped.status_code == 410
        used = await browser.post(WELCOME, json={"code": code, "password": "copper meadow lantern"})
        assert used.status_code == 410
    row = await team.row(lee)
    assert (row.invite_hash, row.invite_sealed, row.invite_ends_at) == (None, None, None)
    assert (await team.listed(lee))["invite"] is None


async def test_their_calls_claims_and_runs_keep_their_name(team: Team) -> None:
    now = datetime.now(UTC)
    async with team.world.factory() as db:
        db.add(Category(key="travel", name="Travel and parking"))
        await db.flush()
        note = CallNote(
            made_by=team.jo.id,
            company_key="1",
            company_name="Northwind",
            text="Spoke to Pat. The lease ends next March.",
            source="typed",
            called_at=now,
            status="to_confirm",
        )
        claim = Claim(
            person_id=team.jo.id,
            spent_on=date(2026, 11, 3),
            what_for="Taxi to site",
            category="travel",
            amount_cents=2740,
            gst_cents=249,
            sent_at=now,
        )
        run = Run(app="lead_finder", mode="company", started_by=team.jo.id)
        db.add_all([note, claim, run])
        await db.commit()
        kept = (note.id, claim.id, run.id)

    assert (await team.delete()).status_code == 200

    async with team.world.factory() as db:
        assert (await db.get(CallNote, kept[0])).made_by == team.jo.id  # type: ignore[union-attr]
        assert (await db.get(Claim, kept[1])).person_id == team.jo.id  # type: ignore[union-attr]
        assert (await db.get(Run, kept[2])).started_by == team.jo.id  # type: ignore[union-attr]
        assert await users.names_of(db, [team.jo.id]) == {team.jo.id: "Jo Sample"}
        assert (team.jo.id, "Jo Sample") in await claim_store.claimants(db)


async def rows_of(team: Team, *models: type[Any]) -> dict[str, list[uuid.UUID | None]]:
    """Whose row each is, by table."""
    return {
        model.__tablename__: [row.user_id for row in await all_rows(team.world, model)]
        for model in models
    }


async def test_what_ai_wrote_for_them_alone_goes_and_their_past_work_stays(team: Team) -> None:
    now = datetime(2027, 1, 5, 1, tzinfo=UTC)
    monday, jo, boss = date(2027, 1, 4), team.jo.id, team.boss.id
    company = {"company_key": "101", "company_name": "Northwind"}
    async with team.world.factory() as db:
        read = PromiseRead(source="call", source_id="k1", company_key="101")
        db.add(read)
        await db.flush()
        for person in (jo, boss):
            db.add_all(
                [
                    DayPlan(user_id=person, day=monday),
                    DayPlan(user_id=person, day=date(2027, 1, 5)),
                    CallTips(user_id=person),
                    WeekSummary(user_id=person, week_start=monday),
                ]
            )
        db.add_all(
            [
                Promise(
                    **company,
                    read_id=read.id,
                    position=0,
                    source="call",
                    source_id="k1",
                    user_id=jo,
                    words="Send the floor plans",
                    quote="I'll send the floor plans by Friday.",
                    said_at=now,
                ),
                ThankYou(
                    **company,
                    meeting_id="m1",
                    user_id=jo,
                    trigger="notes",
                    title="A walk-through",
                    held_at=now,
                ),
                WeeklyReport(user_id=jo, week_start=monday, status="ready"),
                CallRest(**company, user_id=jo, contact_id="c1", person_name="Sam"),
            ]
        )
        await db.commit()

    assert (await team.delete()).status_code == 200

    gone = await rows_of(team, DayPlan, CallTips, WeekSummary)
    assert gone == {  # only the other person's are left
        "day_plans": [boss, boss],
        "call_tips": [boss],
        "week_summaries": [boss],
    }
    (entry,) = await team.log("account_deleted")
    assert entry.details["forgot"] == ["day_plans", "call_tips", "week_summaries"]
    stays = (Promise, ThankYou, WeeklyReport, CallRest)
    kept = {model.__tablename__: [jo] for model in stays}
    assert await rows_of(team, *stays) == kept

    # Restore brings back who they stopped ringing, as it was.
    assert (await team.restore()).status_code == 200
    assert await rows_of(team, *stays) == kept


async def test_nobody_deletes_their_own_account_or_the_platform_admins(team: Team) -> None:
    refused = await team.delete(team.boss.id)  # the Platform admin's, and their own
    assert refused.status_code == 409
    assert refused.json()["code"] == "cannot_delete"
    assert refused.json()["detail"] == (
        "Nobody can delete their own account or the Platform admin's."
    )
    assert (await team.row(team.boss.id)).deleted_at is None


@pytest.mark.parametrize("role", ["viewer", "staff", "admin"])
async def test_only_the_platform_admin_deletes_or_restores(team: Team, role: str) -> None:
    await make_account(
        team.world, email="mid@example.test", username="mid", name="Mid Sample", role=role
    )
    async with team.world.browser(FIREFOX) as other:
        assert (await sign_in(other, login="mid")).status_code == 200
        for method, path in (("DELETE", team.path), ("POST", f"{team.path}/restore")):
            denied = await other.request(method, path)
            assert denied.status_code == 403, (role, method, path)
            assert denied.json()["code"] == "platform_admin_only"
    async with team.world.browser(FIREFOX) as nobody:
        assert (await nobody.delete(team.path)).status_code == 401
    assert (await team.row()).deleted_at is None


async def test_a_second_delete_or_a_restore_of_someone_not_deleted_changes_nothing(
    team: Team,
) -> None:
    assert (await team.restore()).status_code == 200
    assert await team.log("account_restored") == []
    assert (await team.delete()).status_code == 200
    team.world.clock.advance(minutes=5)
    again = await team.delete()
    assert again.status_code == 200
    assert len(await team.log("account_deleted")) == 1
    assert again.json()["deleted_at"] != stamp(team.world.clock.now)  # the first time stays


async def test_an_unknown_person_is_a_404(team: Team) -> None:
    missing = uuid.uuid4()
    assert (await team.delete(missing)).status_code == 404
    assert (await team.restore(missing)).status_code == 404


# --- The list and changes -------------------------------------------------------------------------


async def test_the_list_gives_when_and_who(team: Team) -> None:
    before = await team.listed()
    assert (before["deleted_at"], before["deleted_by_name"]) == (None, None)
    assert (await team.delete()).status_code == 200
    after = await team.listed()
    assert after["deleted_at"] == stamp(team.world.clock.now)
    assert after["deleted_by_name"] == "Al-khair Pama"


async def test_a_deleted_person_cant_be_changed_until_restored(team: Team) -> None:
    assert (await team.delete()).status_code == 200
    for method, path, body in (
        ("PATCH", team.path, {"active": True}),
        ("POST", f"{team.path}/password", None),
        ("POST", f"{team.path}/invite", None),
        ("PUT", f"{team.path}/hubspot-owner", {"owner_id": OWNER}),
    ):
        refused = await team.admin.request(method, path, json=body)
        assert refused.status_code == 409, (method, path, refused.text)
        assert refused.json()["code"] == "person_deleted"
        assert refused.json()["detail"] == "Restore them first, from Deleted."
    row = await team.row()
    assert (row.active, row.hubspot_owner_id) == (False, None)


# --- Add person with a deleted person's login -----------------------------------------------------


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"email": " Jo.Sample@ContourInteriors.com.au "}, "email"),
        ({"email": "jo@example.test", "username": "Jo.Sample"}, "username"),
    ],
)
async def test_add_person_with_a_deleted_persons_login_names_them(
    team: Team, changes: dict[str, str], field: str
) -> None:
    assert (await team.delete()).status_code == 200
    body = {"name": "Jo Again", "role": "staff", "no_hubspot_user": True, **changes}
    refused = await team.admin.post(PEOPLE, json=body)
    assert refused.status_code == 409, refused.text
    problem = refused.json()
    words = f"Jo Sample had this {field}, and was deleted on 4 Nov."  # 8pm in Melbourne
    assert problem["code"] == "restore_instead"
    assert problem["detail"] == words
    assert problem["errors"] == [{"field": f"body.{field}", "message": words}]
    assert problem["person_id"] == str(team.jo.id)
    rows: list[User] = await all_rows(team.world, User)
    assert len(rows) == 2  # no second account


async def test_a_login_someone_still_uses_is_the_old_field_error(team: Team) -> None:
    body = {"name": "Jo Again", "email": JO, "role": "staff", "no_hubspot_user": True}
    taken = await team.admin.post(PEOPLE, json=body)
    assert taken.status_code == 422
    assert taken.json()["errors"][0]["message"] == "This email already has an account."


# --- Restore --------------------------------------------------------------------------------------


async def test_restore_brings_them_back_signed_out_with_their_hubspot_user(team: Team) -> None:
    await team.link(team.jo.id, OWNER, "person")
    async with team.world.browser(FIREFOX, ip="10.0.0.7") as jo:
        assert (await team.jo_signs_in(jo)).status_code == 200
        assert (await team.delete()).status_code == 200
        team.world.clock.advance(minutes=3)
        restored = await team.restore()
        assert restored.status_code == 200, restored.text
        body = restored.json()
        assert (body["active"], body["deleted_at"], body["deleted_by_name"]) == (True, None, None)
        assert body["hubspot"] == "linked"
        assert body["hubspot_owner"]["id"] == OWNER
        assert body["hubspot_owner"]["matched_by"] == "person"
        assert (await me(jo)).status_code == 401  # still signed out
        assert (await team.jo_signs_in(jo)).status_code == 200  # and can sign in again
    (entry,) = await team.log("account_restored")
    assert entry.details["hubspot_back"] is True
    assert entry.details["hubspot_archived"] is False
    assert entry.details["hubspot_owner_id"] == OWNER
    assert entry.details["admin_name"] == "Al-khair Pama"


async def test_restore_leaves_the_hubspot_user_with_whoever_has_it_now(team: Team) -> None:
    await team.link(team.jo.id, OWNER, "email")
    assert (await team.delete()).status_code == 200
    sam = await make_account(
        team.world, email="sam@example.test", username="sam", name="Sam Example", role="staff"
    )
    await team.link(sam.id, OWNER, "person")

    restored = await team.restore()
    assert restored.status_code == 200
    assert restored.json()["hubspot"] == "not_set"
    assert (await team.row(sam.id)).hubspot_owner_id == OWNER
    (entry,) = await team.log("account_restored")
    assert (entry.details["hubspot_back"], entry.details["hubspot_taken"]) == (False, True)


async def test_restore_never_gives_back_a_hubspot_user_archived_since(team: Team) -> None:
    # The review of T2-4: the same check as setting one by hand, which refuses an archived user.
    await team.link(team.jo.id, OWNER, "person")
    assert (await team.delete()).status_code == 200
    async with team.world.factory() as db:  # Jo left HubSpot too, and the sync saw it
        await db.execute(
            update(HubSpotOwner).where(HubSpotOwner.owner_id == OWNER).values(archived=True)
        )
        await db.commit()

    restored = await team.restore()
    assert restored.status_code == 200
    assert (restored.json()["hubspot"], restored.json()["hubspot_owner"]) == ("not_set", None)
    assert (await team.row()).hubspot_owner_id is None
    (entry,) = await team.log("account_restored")
    details = entry.details
    assert (details["hubspot_back"], details["hubspot_taken"], details["hubspot_archived"]) == (
        False,
        False,
        True,
    )
    assert details["hubspot_owner_id"] is None


async def test_someone_switched_off_before_the_delete_comes_back_switched_off(team: Team) -> None:
    assert (await team.admin.patch(team.path, json={"active": False})).status_code == 200
    assert (await team.delete()).status_code == 200
    restored = await team.restore()
    assert restored.json()["active"] is False
    assert (await team.row()).deleted_at is None


async def test_restore_switches_them_on_when_the_delete_is_no_longer_in_the_log(
    team: Team,
) -> None:
    assert (await team.delete()).status_code == 200
    async with team.world.factory() as db:  # old sign-in records were deleted
        await db.execute(update(AuditEntry).values(event="account_changed"))
        await db.commit()
    restored = await team.restore()
    assert (restored.json()["active"], restored.json()["hubspot"]) == (True, "not_set")


async def test_after_restore_their_login_is_theirs_and_add_person_says_taken(team: Team) -> None:
    assert (await team.delete()).status_code == 200
    assert (await team.restore()).status_code == 200
    body = {"name": "Jo Again", "email": JO, "role": "staff", "no_hubspot_user": True}
    assert (await team.admin.post(PEOPLE, json=body)).status_code == 422
