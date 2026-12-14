"""PLAN-V37 T1-2: Add person sends an invite, and Send again.

The invite email goes through the log sender: it holds the link, says who added the person and what
they sign in with, has the Platform admin as its reply address, and never a password. A failed
email still makes the account and gives the link. Send again gives the same link while it works,
else a new one, and the old one stops. Anyone who can sign in can get an invite, any number of
times, even once they have joined (14 Dec 2026): their link then sets a new password, and a
sign-in with their own password stops it. Every name and address is made up.
"""

import uuid
from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

import httpx
import pytest

from core.auth import invite_email, invites
from core.auth.models import AuditEntry, User
from core.email import sender
from tests.core.auth_world import (
    FIREFOX,
    GOOD,
    World,
    all_rows,
    make_account,
    make_platform_admin,
    moment,
    sign_in,
)

pytestmark = pytest.mark.integration

PEOPLE = "/api/v1/people"
WELCOME = "/api/v1/auth/welcome"
KEY = "a-long-random-key-for-the-tests-only-0123456789"
SITE = "https://contour.example.test"
NEW = "copper meadow lantern ninety"  # meets today's rules
JO = "jo.sample@contourinteriors.com.au"


@dataclass
class Team:
    world: World
    admin: httpx.AsyncClient  # the Platform admin, signed in

    async def add(self, **changes: object) -> httpx.Response:
        return await self.admin.post(PEOPLE, json=new_person(**changes))

    async def person(self, user_id: str) -> dict[str, Any]:
        listed = await self.admin.get(PEOPLE)
        assert listed.status_code == 200, listed.text
        return next(row for row in listed.json() if row["id"] == user_id)

    async def row(self, user_id: str) -> User:
        rows: list[User] = await all_rows(self.world, User)
        return next(row for row in rows if str(row.id) == user_id)

    async def later(self, days: float) -> None:
        """Days pass. The admin's session ends after 12 hours, so they sign in again."""
        self.world.clock.advance(days=days)
        assert (await sign_in(self.admin)).status_code == 200

    async def log(self, event: str) -> list[AuditEntry]:
        rows: list[AuditEntry] = await all_rows(self.world, AuditEntry)
        return [row for row in rows if row.event == event]


@pytest.fixture
def outbox() -> Iterator[list[sender.Email]]:
    sent = sender.log_sender().sent
    sent.clear()
    yield sent
    sent.clear()


@pytest.fixture
async def team(world: World) -> AsyncIterator[Team]:
    world.settings(people_password_key=KEY, app_url=SITE)
    await make_platform_admin(world, name="Al-khair Pama")
    async with world.browser() as admin:
        assert (await sign_in(admin)).status_code == 200
        yield Team(world, admin)


def new_person(**changes: object) -> dict[str, object]:
    return {
        "name": "Jo Sample",
        "email": JO,
        "username": "jo.sample",
        "role": "staff",
        "no_hubspot_user": True,
        **changes,
    }


def code_of(link: str) -> str:
    assert link.startswith(f"{SITE}/welcome#"), link
    return link.split("#", 1)[1]


async def welcome_check(world: World, code: str) -> httpx.Response:
    async with world.browser(FIREFOX, ip="10.0.0.9") as browser:
        return await browser.post(f"{WELCOME}/check", json={"code": code})


# --- Add person with an invite ------------------------------------------------------------------


async def test_add_person_with_an_invite_emails_the_link_and_never_a_password(
    team: Team, outbox: list[sender.Email]
) -> None:
    made = await team.add(invite=True)
    assert made.status_code == 201, made.text
    assert made.headers["cache-control"] == "no-store"
    body = made.json()
    now = team.world.clock.now
    assert body["starting_password"] is None
    assert body["password_shown"] is False  # no copy: nobody knows the random password
    sent = body["invite_sent"]
    assert sent["to"] == JO
    assert (sent["emailed"], sent["email_error"], sent["outside"], sent["new_link"]) == (
        True,
        None,
        False,
        True,
    )
    assert moment(sent["ends_at"]) == now + timedelta(days=7)
    assert body["invite"] == {
        "sent_at": now.isoformat().replace("+00:00", "Z"),
        "ends_at": sent["ends_at"],
        "ended": False,
        "email_failed": False,
        "can_copy": True,
    }

    (email,) = outbox
    assert email.to == [JO]
    assert email.subject == "Al-khair Pama added you to Contour HQ"
    assert email.reply_to == "al.khair@example.test"  # the Platform admin
    ends = invite_email.until(moment(sent["ends_at"]))
    assert email.text == (
        "Welcome to Contour HQ, Jo.\n\n"
        "Al-khair Pama added you. Set your password here:\n"
        f"{sent['link']}\n\n"
        "You'll sign in with jo.sample.\n"
        f"The link works once, until {ends}.\n\n"
        "Questions, or not expecting this? Reply to this email.\n"
    )
    # The same words in Contour HQ's own look: the link on its one button and to copy.
    assert email.html is not None
    assert email.html.count(f'href="{sent["link"]}"') == 2
    assert ">jo.sample</td>" in email.html
    assert "password:" not in email.html.lower()

    checked = await welcome_check(team.world, code_of(sent["link"]))
    assert checked.json() == {"first_name": "Jo", "login": "jo.sample"}

    (logged,) = await team.log("invite_sent")
    assert logged.user_id is not None and str(logged.user_id) == body["id"]
    details = logged.details or {}
    assert details["again"] is False and details["new_link"] is True
    assert details["emailed"] is True and details["admin_name"] == "Al-khair Pama"
    assert "@" not in repr(details)  # no address in the log
    assert len(await team.log("account_created")) == 2  # Al-khair, then Jo


async def test_the_link_signs_the_new_person_in_and_the_row_then_says_last_signed_in(
    team: Team, outbox: list[sender.Email]
) -> None:
    made = (await team.add(invite=True)).json()
    async with team.world.browser(FIREFOX, ip="10.0.0.9") as browser:
        joined = await browser.post(
            WELCOME, json={"code": code_of(made["invite_sent"]["link"]), "password": NEW}
        )
        assert joined.status_code == 200, joined.text
    row = await team.person(made["id"])
    assert row["invite"] is None
    assert row["last_signed_in_at"] is not None


async def test_a_typed_password_with_an_invite_is_refused(
    team: Team, outbox: list[sender.Email]
) -> None:
    refused = await team.add(invite=True, password=NEW)
    assert refused.status_code == 422
    assert refused.json()["errors"] == [
        {"field": "body.password", "message": "Leave the password out when you send an invite."}
    ]
    assert outbox == []


async def test_left_out_the_answer_is_todays(team: Team, outbox: list[sender.Email]) -> None:
    made = await team.add()
    assert made.status_code == 201, made.text
    body = made.json()
    assert isinstance(body["starting_password"], str) and body["starting_password"]
    assert body["invite_sent"] is None
    assert body["invite"] is None
    assert body["password_shown"] is True
    assert outbox == []
    assert await team.log("invite_sent") == []


async def test_a_non_contour_address_is_allowed_and_flagged(
    team: Team, outbox: list[sender.Email]
) -> None:
    domains = await team.admin.get(f"{PEOPLE}/email-domains")
    assert domains.status_code == 200
    assert domains.json() == {"domains": ["contourinteriors.com.au"]}

    made = await team.add(invite=True, email="jo@example.com", username=None)
    assert made.status_code == 201, made.text
    sent = made.json()["invite_sent"]
    assert (sent["to"], sent["outside"], sent["emailed"]) == ("jo@example.com", True, True)
    (email,) = outbox
    assert email.to == ["jo@example.com"]
    assert "You'll sign in with jo@example.com." in email.text


async def test_a_failed_email_still_makes_the_account_and_gives_the_link(
    team: Team, outbox: list[sender.Email]
) -> None:
    # The real sender with no key: it can't send, and says so in plain words.
    team.world.settings(people_password_key=KEY, app_url=SITE, email_provider="resend")
    made = await team.add(invite=True)
    assert made.status_code == 201, made.text
    body = made.json()
    sent = body["invite_sent"]
    assert (sent["emailed"], sent["email_error"]) == (False, "Email isn't set up")
    assert body["invite"]["email_failed"] is True
    assert (await team.person(body["id"]))["invite"]["email_failed"] is True
    assert (await welcome_check(team.world, code_of(sent["link"]))).status_code == 200
    (logged,) = await team.log("invite_sent")
    assert (logged.details or {})["emailed"] is False

    # Copy invite link still gives it, and Send again tries the email again.
    copied = await team.admin.get(f"{PEOPLE}/{body['id']}/invite")
    assert copied.json()["link"] == sent["link"]
    team.world.settings(people_password_key=KEY, app_url=SITE)
    again = await team.admin.post(f"{PEOPLE}/{body['id']}/invite")
    assert again.json()["emailed"] is True
    assert (await team.person(body["id"]))["invite"]["email_failed"] is False


# --- Send again and Copy invite link ------------------------------------------------------------


async def test_send_again_gives_the_same_link_while_it_works_for_7_days_more(
    team: Team, outbox: list[sender.Email]
) -> None:
    made = (await team.add(invite=True)).json()
    await team.later(2)
    again = await team.admin.post(f"{PEOPLE}/{made['id']}/invite")
    assert again.status_code == 200, again.text
    assert again.headers["cache-control"] == "no-store"
    body = again.json()
    assert body["link"] == made["invite_sent"]["link"]
    assert body["new_link"] is False
    assert moment(body["ends_at"]) == team.world.clock.now + timedelta(days=7)
    # The same link, and the day it ends now: 7 days from the Send again.
    first_day = invite_email.until(moment(made["invite_sent"]["ends_at"]))
    new_day = invite_email.until(moment(body["ends_at"]))
    assert len(outbox) == 2
    assert f"until {new_day}." in outbox[1].text
    assert outbox[1].text == outbox[0].text.replace(first_day, new_day)
    logged = await team.log("invite_sent")
    assert [(row.details or {})["again"] for row in logged] == [False, True]
    assert [(row.details or {})["new_link"] for row in logged] == [True, False]


async def test_send_again_on_an_ended_link_makes_a_new_one_and_the_old_one_stops(
    team: Team, outbox: list[sender.Email]
) -> None:
    made = (await team.add(invite=True)).json()
    old = code_of(made["invite_sent"]["link"])
    await team.later(8)
    row = await team.person(made["id"])
    assert (row["invite"]["ended"], row["invite"]["can_copy"]) == (True, False)
    gone = await team.admin.get(f"{PEOPLE}/{made['id']}/invite")
    assert gone.status_code == 404
    assert gone.json()["code"] == "no_invite_link"

    again = await team.admin.post(f"{PEOPLE}/{made['id']}/invite")
    assert again.status_code == 200, again.text
    body = again.json()
    assert body["new_link"] is True
    new = code_of(body["link"])
    assert new != old
    assert (await welcome_check(team.world, old)).status_code == 410
    assert (await welcome_check(team.world, new)).status_code == 200
    assert (await team.person(made["id"]))["invite"]["ended"] is False


async def test_without_a_key_the_link_shows_once_and_send_again_makes_a_new_one(
    team: Team, outbox: list[sender.Email]
) -> None:
    team.world.settings(people_password_key=None, postgres_password="", app_url=SITE)
    made = (await team.add(invite=True)).json()
    assert made["invite"]["can_copy"] is False
    stored = await team.row(made["id"])
    assert stored.invite_hash is not None and stored.invite_sealed is None
    assert (await team.admin.get(f"{PEOPLE}/{made['id']}/invite")).status_code == 404
    again = (await team.admin.post(f"{PEOPLE}/{made['id']}/invite")).json()
    assert again["new_link"] is True and again["link"] != made["invite_sent"]["link"]
    old = code_of(made["invite_sent"]["link"])
    assert (await welcome_check(team.world, old)).status_code == 410


async def test_copy_invite_link_gives_the_link_and_logs_the_look(
    team: Team, outbox: list[sender.Email]
) -> None:
    made = (await team.add(invite=True)).json()
    copied = await team.admin.get(f"{PEOPLE}/{made['id']}/invite")
    assert copied.status_code == 200, copied.text
    assert copied.headers["cache-control"] == "no-store"
    assert copied.json() == {
        "link": made["invite_sent"]["link"],
        "ends_at": made["invite_sent"]["ends_at"],
    }
    looks = [
        row
        for row in await team.log("account_changed")
        if (row.details or {}).get("looked_at") == "invite_link"
    ]
    assert len(looks) == 1 and looks[0].details["admin_name"] == "Al-khair Pama"


async def test_a_person_added_with_a_password_who_never_signed_in_can_get_an_invite(
    team: Team, outbox: list[sender.Email]
) -> None:
    made = (await team.add()).json()  # "Set a password now"
    assert made["invite"] is None
    sent = await team.admin.post(f"{PEOPLE}/{made['id']}/invite")
    assert sent.status_code == 200, sent.text
    assert sent.json()["new_link"] is True
    assert len(outbox) == 1
    row = await team.person(made["id"])
    assert row["invite"]["can_copy"] is True
    assert row["password_shown"] is True  # the password they were given still works
    shown = await team.admin.post(f"{PEOPLE}/{made['id']}/password/show")
    assert shown.json()["password"] == made["starting_password"]


async def test_a_person_who_cant_sign_in_gets_no_invite(
    team: Team, outbox: list[sender.Email]
) -> None:
    made = (await team.add()).json()
    off = await team.admin.patch(f"{PEOPLE}/{made['id']}", json={"active": False})
    assert off.status_code == 200
    refused = await team.admin.post(f"{PEOPLE}/{made['id']}/invite")
    assert refused.status_code == 409
    assert refused.json()["code"] == "cannot_sign_in"
    assert outbox == []


async def pat_joined(team: Team) -> uuid.UUID:
    """Pat has an account and has signed in with it. A minute passes, so what comes next is after
    that sign-in."""
    pat = await make_account(
        team.world, email="pat@example.test", username="pat", name="Pat Sample", role="staff"
    )
    async with team.world.browser(FIREFOX) as browser:
        assert (await sign_in(browser, login="pat", password=GOOD)).status_code == 200
    team.world.clock.advance(minutes=1)
    return pat.id


async def test_a_person_who_has_joined_gets_an_invite_any_number_of_times(
    team: Team, outbox: list[sender.Email]
) -> None:
    # Al-khair's ask of 14 Dec 2026: send it again and again, even once they have joined.
    pat = await pat_joined(team)
    first = await team.admin.post(f"{PEOPLE}/{pat}/invite")
    assert first.status_code == 200, first.text
    body = first.json()
    assert (body["to"], body["emailed"], body["new_link"]) == ("pat@example.test", True, True)
    row = await team.person(str(pat))
    assert row["last_signed_in_at"] is not None  # they joined, and still show it
    assert row["invite"]["can_copy"] is True and row["invite"]["ended"] is False
    copied = await team.admin.get(f"{PEOPLE}/{pat}/invite")
    assert copied.json()["link"] == body["link"]

    for _ in range(3):
        again = await team.admin.post(f"{PEOPLE}/{pat}/invite")
        assert again.status_code == 200, again.text
        assert (again.json()["link"], again.json()["new_link"]) == (body["link"], False)
    assert len(outbox) == 4
    assert all(email.to == ["pat@example.test"] for email in outbox)
    logged = await team.log("invite_sent")
    assert [(row.details or {})["again"] for row in logged] == [False, True, True, True]

    # The link sets a new password in place of the old one, and signs Pat in.
    code = code_of(body["link"])
    checked = await welcome_check(team.world, code)
    assert checked.json() == {"first_name": "Pat", "login": "pat"}
    async with team.world.browser(FIREFOX, ip="10.0.0.9") as browser:
        used = await browser.post(WELCOME, json={"code": code, "password": NEW})
        assert used.status_code == 200, used.text
    async with team.world.browser(FIREFOX, ip="10.0.0.7") as laptop:
        assert (await sign_in(laptop, login="pat", password=GOOD)).status_code == 401
        assert (await sign_in(laptop, login="pat", password=NEW)).status_code == 200
    assert (await team.person(str(pat)))["invite"] is None

    # Used, it can go again: a new link.
    team.world.clock.advance(minutes=1)
    after = await team.admin.post(f"{PEOPLE}/{pat}/invite")
    assert after.status_code == 200, after.text
    assert after.json()["new_link"] is True and after.json()["link"] != body["link"]
    assert (await welcome_check(team.world, code)).status_code == 410
    assert (await welcome_check(team.world, code_of(after.json()["link"]))).status_code == 200


async def test_a_joined_person_s_sign_in_still_stops_their_invite(
    team: Team, outbox: list[sender.Email]
) -> None:
    pat = await pat_joined(team)
    sent = (await team.admin.post(f"{PEOPLE}/{pat}/invite")).json()
    code = code_of(sent["link"])
    team.world.clock.advance(minutes=1)
    async with team.world.browser(FIREFOX, ip="10.0.0.7") as browser:
        assert (await sign_in(browser, login="pat", password=GOOD)).status_code == 200

    # They have a password that works: the link is done, and the row and Copy agree.
    checked = await welcome_check(team.world, code)
    assert (checked.status_code, checked.json()["code"]) == (410, "invite_ended")
    assert (await team.person(str(pat)))["invite"] is None
    assert (await team.admin.get(f"{PEOPLE}/{pat}/invite")).status_code == 404
    team.world.clock.advance(minutes=1)
    again = (await team.admin.post(f"{PEOPLE}/{pat}/invite")).json()
    assert again["new_link"] is True
    assert (await welcome_check(team.world, code_of(again["link"]))).status_code == 200


async def test_an_unknown_person_has_no_invite(team: Team, outbox: list[sender.Email]) -> None:
    missing = "00000000-0000-4000-8000-000000000000"
    assert (await team.admin.post(f"{PEOPLE}/{missing}/invite")).status_code == 404
    assert (await team.admin.get(f"{PEOPLE}/{missing}/invite")).status_code == 404


async def test_only_the_platform_admin_sends_or_copies_an_invite(
    team: Team, outbox: list[sender.Email]
) -> None:
    made = (await team.add(invite=True)).json()
    await make_account(
        team.world, email="mid@example.test", username="mid", name="Mid Sample", role="admin"
    )
    async with team.world.browser(FIREFOX) as other:
        assert (await sign_in(other, login="mid")).status_code == 200
        for method, path in (
            ("POST", f"{PEOPLE}/{made['id']}/invite"),
            ("GET", f"{PEOPLE}/{made['id']}/invite"),
            ("GET", f"{PEOPLE}/email-domains"),
        ):
            denied = await other.request(method, path)
            assert denied.status_code == 403, (method, path)
            assert denied.json()["code"] == "platform_admin_only"
    async with team.world.browser(FIREFOX) as nobody:
        assert (await nobody.get(f"{PEOPLE}/{made['id']}/invite")).status_code == 401
    assert invites.hash_code(code_of(made["invite_sent"]["link"])) == (
        (await team.row(made["id"])).invite_hash
    )


# --- The review of T1-4 ---------------------------------------------------------------------------


async def test_a_sign_in_with_a_password_stops_an_open_invite_link(
    team: Team, outbox: list[sender.Email]
) -> None:
    # Jo is added with "Set a password now", then gets an invite, then signs in with the password.
    made = (await team.add()).json()
    sent = await team.admin.post(f"{PEOPLE}/{made['id']}/invite")
    code = code_of(sent.json()["link"])
    assert (await welcome_check(team.world, code)).status_code == 200
    async with team.world.browser(FIREFOX, ip="10.0.0.7") as jo:
        signed = await sign_in(jo, login="jo.sample", password=made["starting_password"])
        assert signed.status_code == 200, signed.text

    # The link is done: the Welcome page refuses it, and it can't set a new password for Jo.
    checked = await welcome_check(team.world, code)
    assert (checked.status_code, checked.json()["code"]) == (410, "invite_ended")
    async with team.world.browser(FIREFOX, ip="10.0.0.9") as holder:
        taken = await holder.post(WELCOME, json={"code": code, "password": NEW})
    assert (taken.status_code, taken.json()["code"]) == (410, "invite_ended")
    row = await team.row(made["id"])
    assert (row.invite_hash, row.invite_sealed, row.invite_sent_at, row.invite_ends_at) == (
        None,
        None,
        None,
        None,
    )
    listed = await team.person(made["id"])
    assert listed["invite"] is None
    assert (await team.admin.get(f"{PEOPLE}/{made['id']}/invite")).status_code == 404
    jo_signed = [e for e in await team.log("sign_in") if str(e.user_id) == made["id"]]
    assert [(e.details or {}).get("invite_stopped") for e in jo_signed] == [True]
    async with team.world.browser(FIREFOX, ip="10.0.0.7") as jo:
        again = await sign_in(jo, login="jo.sample", password=made["starting_password"])
        assert again.status_code == 200  # Jo's own password still works


async def test_a_link_left_from_before_a_sign_in_is_refused(
    team: Team, outbox: list[sender.Email]
) -> None:
    # A row whose invite columns outlived a sign-in (made before sign-in cleared them).
    made = (await team.add()).json()
    async with team.world.factory() as db:
        row = await db.get(User, uuid.UUID(made["id"]))
        assert row is not None
        code = invites.give(
            row, team.world.settings(people_password_key=KEY, app_url=SITE), team.world.clock.now
        )
        row.last_signed_in_at = team.world.clock.now
        await db.commit()
    checked = await welcome_check(team.world, code)
    assert (checked.status_code, checked.json()["code"]) == (410, "invite_ended")
    # The row and Copy agree, and Send again makes a new link: the old one never comes back.
    assert (await team.person(made["id"]))["invite"] is None
    assert (await team.admin.get(f"{PEOPLE}/{made['id']}/invite")).status_code == 404
    team.world.clock.advance(minutes=1)
    again = (await team.admin.post(f"{PEOPLE}/{made['id']}/invite")).json()
    assert again["new_link"] is True and code_of(again["link"]) != code
    assert (await welcome_check(team.world, code)).status_code == 410
    assert (await welcome_check(team.world, code_of(again["link"]))).status_code == 200
    (logged,) = await team.log("invite_sent")
    assert (logged.details or {})["again"] is False  # the link left from before didn't count


async def test_a_new_password_from_the_platform_admin_stops_an_open_invite(
    team: Team, outbox: list[sender.Email]
) -> None:
    made = (await team.add(invite=True)).json()
    code = code_of(made["invite_sent"]["link"])
    changed = await team.admin.post(
        f"{PEOPLE}/{made['id']}/password", json={"password": NEW, "sign_out": True}
    )
    assert changed.status_code == 200, changed.text

    # The row and the link agree: no invite on the row, and the link is refused.
    assert (await team.person(made["id"]))["invite"] is None
    assert (await team.row(made["id"])).invite_hash is None
    checked = await welcome_check(team.world, code)
    assert (checked.status_code, checked.json()["code"]) == (410, "invite_ended")
    (logged,) = [e for e in await team.log("password_changed") if str(e.user_id) == made["id"]]
    assert (logged.details or {})["invite_stopped"] is True
    # A change for a person with no invite says nothing about one.
    again = await team.admin.post(f"{PEOPLE}/{made['id']}/password", json={"sign_out": False})
    assert again.status_code == 200
    latest = [e for e in await team.log("password_changed") if str(e.user_id) == made["id"]]
    assert "invite_stopped" not in (latest[-1].details or {})


async def test_on_a_server_with_the_log_sender_the_invite_says_email_isnt_set_up(
    team: Team, outbox: list[sender.Email]
) -> None:
    team.world.settings(
        people_password_key=KEY,
        app_url=SITE,
        server_mode=True,
        session_cookie_secure=True,
        public_origin=SITE,
        client_ip_header="do-connecting-ip",
        email_provider="log",
    )
    # A server's cookie is a Secure one: the Platform admin signs in again, over https.
    async with team.world.browser(base_url="https://localhost") as admin:
        assert (await sign_in(admin)).status_code == 200
        made = await admin.post(PEOPLE, json=new_person(invite=True))
    assert made.status_code == 201, made.text
    sent = made.json()["invite_sent"]
    assert (sent["emailed"], sent["email_error"]) == (False, invites.NOT_SET_UP)
    assert outbox == []  # nothing written as if it went
    assert made.json()["invite"]["email_failed"] is True
    (logged,) = await team.log("invite_sent")
    assert (logged.details or {})["emailed"] is False
    # The link is still there to copy.
    assert (await welcome_check(team.world, code_of(sent["link"]))).status_code == 200
