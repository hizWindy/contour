"""PLAN-V37 T1-1: the invite code and the Welcome page's two routes.

A code works once, for 7 days. Only its hash and an encrypted copy are saved. Opening the page
doesn't use it; only "Set password and sign in" does. A used, ended or unknown code gets the same
plain words, naming the Platform admin. A weak password gets today's words, and the code still
works. Many wrong codes from one address wait as sign-in's wrong tries do. Every name is made up.
"""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass

import httpx
import pytest

from core.auth import invites, shown
from core.auth.models import AuditEntry, User
from tests.core.auth_world import (
    FIREFOX,
    GOOD,
    World,
    all_rows,
    make_account,
    make_platform_admin,
    me,
    sign_in,
    token_in,
)

pytestmark = pytest.mark.integration

API = "/api/v1/auth"
CHECK = f"{API}/welcome/check"
WELCOME = f"{API}/welcome"
KEY = "a-long-random-key-for-the-tests-only-0123456789"
NEW = "copper meadow lantern ninety"  # meets today's rules
ENDED = "This link has ended or was already used. Ask Al-khair for a new one."


@dataclass
class Invited:
    world: World
    jo: User
    code: str

    async def row(self) -> User:
        rows: list[User] = await all_rows(self.world, User)
        return next(row for row in rows if row.id == self.jo.id)


@pytest.fixture
async def invited(world: World) -> AsyncIterator[Invited]:
    settings = world.settings(people_password_key=KEY)
    await make_platform_admin(world, name="Al-khair Pama")
    jo = await make_account(
        world,
        email="jo.sample@contourinteriors.com.au",
        username="jo.sample",
        name="Jo Sample",
        role="staff",
    )
    async with world.factory() as db:
        row = await db.get(User, jo.id)
        assert row is not None
        row.shown_password = shown.seal("a made password nobody typed", settings)
        code = invites.give(row, settings, world.clock.now)
        await db.commit()
    yield Invited(world, jo, code)


def ended(response: httpx.Response) -> bool:
    body = response.json()
    return (response.status_code, body.get("code"), body.get("detail")) == (
        410,
        "invite_ended",
        ENDED,
    )


# --- Checking a code ---------------------------------------------------------------------------


async def test_the_page_greets_the_person_and_opening_it_doesnt_use_the_code(
    invited: Invited, browser: httpx.AsyncClient
) -> None:
    for _ in range(3):  # an email scanner, then the person, then a reload
        answer = await browser.post(CHECK, json={"code": invited.code})
        assert answer.status_code == 200, answer.text
        assert answer.json() == {"first_name": "Jo", "login": "jo.sample"}
        assert answer.headers["cache-control"] == "no-store"
    assert (await invited.row()).invite_hash == invites.hash_code(invited.code)


async def test_without_a_username_they_sign_in_with_their_email(world: World) -> None:
    settings = world.settings()
    await make_platform_admin(world, name="Al-khair Pama")
    pat = await make_account(
        world, email="pat@example.test", username=None, name="Pat Sample", role="viewer"
    )
    async with world.factory() as db:
        row = await db.get(User, pat.id)
        assert row is not None
        code = invites.give(row, settings, world.clock.now)
        await db.commit()
    async with world.browser() as browser:
        answer = await browser.post(CHECK, json={"code": code})
    assert answer.json() == {"first_name": "Pat", "login": "pat@example.test"}


async def test_an_unknown_code_gets_plain_words_that_name_the_platform_admin(
    invited: Invited, browser: httpx.AsyncClient
) -> None:
    for code in ("not-a-real-code", invited.code[:-2] + "xx", "x" * 300):
        answer = await browser.post(CHECK, json={"code": code})
        if len(code) > invites.MAX_CODE_CHARS:
            assert answer.status_code == 422  # too long to be one: refused before it is looked up
            continue
        assert ended(answer), answer.text
    assert (await browser.post(CHECK, json={"code": invited.code})).status_code == 200


async def test_an_ended_code_gets_the_same_words(
    invited: Invited, browser: httpx.AsyncClient
) -> None:
    invited.world.clock.advance(days=6, hours=23)
    assert (await browser.post(CHECK, json={"code": invited.code})).status_code == 200
    invited.world.clock.advance(hours=1)
    assert ended(await browser.post(CHECK, json={"code": invited.code}))
    assert ended(await browser.post(WELCOME, json={"code": invited.code, "password": NEW}))


async def test_a_switched_off_account_s_code_doesnt_work(
    invited: Invited, browser: httpx.AsyncClient
) -> None:
    async with invited.world.factory() as db:
        row = await db.get(User, invited.jo.id)
        assert row is not None
        row.active = False
        await db.commit()
    assert ended(await browser.post(CHECK, json={"code": invited.code}))
    assert ended(await browser.post(WELCOME, json={"code": invited.code, "password": NEW}))


async def test_without_a_platform_admin_the_words_say_who_to_ask(world: World) -> None:
    world.settings()
    async with world.browser() as browser:
        answer = await browser.post(CHECK, json={"code": "not-a-real-code"})
    assert answer.status_code == 410
    assert answer.json()["detail"] == (
        "This link has ended or was already used. Ask the person who sent it for a new one."
    )


# --- Using it ----------------------------------------------------------------------------------


async def test_the_code_works_once_and_signs_the_person_in(
    invited: Invited, browser: httpx.AsyncClient
) -> None:
    used = await browser.post(WELCOME, json={"code": invited.code, "password": NEW})
    assert used.status_code == 200, used.text
    body = used.json()
    assert body["user"]["email"] == "jo.sample@contourinteriors.com.au"
    assert body["first_sign_in"] is False  # they chose their own: no "starting password" note
    assert body["platform_admin_name"] == "Al-khair Pama"
    assert token_in(used)  # the session cookie, as sign-in sets it
    assert used.headers["cache-control"] == "no-store"
    mine = await me(browser)
    assert (mine.status_code, mine.json()["user"]["name"]) == (200, "Jo Sample")
    assert mine.json()["first_sign_in"] is False

    # Once: the same code again, from anywhere, is refused with the same words.
    async with invited.world.browser(FIREFOX) as other:
        assert ended(await other.post(CHECK, json={"code": invited.code}))
        assert ended(await other.post(WELCOME, json={"code": invited.code, "password": NEW}))

    row = await invited.row()
    assert (row.invite_hash, row.invite_sealed, row.invite_ends_at) == (None, None, None)
    assert row.shown_password is None  # the made password's kept copy is gone
    assert row.last_signed_in_at == invited.world.clock.now

    # The new password signs in; the old one doesn't.
    async with invited.world.browser(FIREFOX) as laptop:
        assert (await sign_in(laptop, login="jo.sample", password=NEW)).status_code == 200
        assert (await sign_in(laptop, login="jo.sample", password=GOOD)).status_code == 401


async def test_the_sign_in_log_says_invite_used_with_where_from(
    invited: Invited, browser: httpx.AsyncClient
) -> None:
    await browser.post(WELCOME, json={"code": invited.code, "password": NEW})
    entries: list[AuditEntry] = await all_rows(invited.world, AuditEntry)
    jo = [entry for entry in entries if entry.user_id == invited.jo.id]
    assert {entry.event for entry in jo} >= {"invite_used", "password_changed", "sign_in"}
    used = next(entry for entry in jo if entry.event == "invite_used")
    assert used.ip == "127.0.0.1" and used.user_agent
    changed = next(entry for entry in jo if entry.event == "password_changed")
    assert changed.details["by"] == "person" and changed.details["via"] == "invite"
    flat = repr([(entry.details, entry.user_agent) for entry in entries])
    assert invited.code not in flat and NEW not in flat  # never the code or the password


async def test_a_weak_password_gets_today_s_words_and_the_code_still_works(
    invited: Invited, browser: httpx.AsyncClient
) -> None:
    weak = await browser.post(WELCOME, json={"code": invited.code, "password": "short"})
    assert weak.status_code == 422, weak.text
    body = weak.json()
    assert body["code"] == "password_refused"
    assert body["errors"][0]["field"] == "body.password"
    assert any("14" in error["message"] for error in body["errors"])  # today's length rule
    own = await browser.post(WELCOME, json={"code": invited.code, "password": "jo.sample rocks!!"})
    assert own.status_code == 422  # holds the username: today's rule
    assert (await me(browser)).status_code == 401  # nobody was signed in
    assert (await browser.post(CHECK, json={"code": invited.code})).status_code == 200
    assert (await browser.post(WELCOME, json={"code": invited.code, "password": NEW})).is_success


async def test_two_clicks_at_once_use_the_code_once(invited: Invited) -> None:
    async with invited.world.browser() as one, invited.world.browser(FIREFOX) as two:
        answers = await asyncio.gather(
            one.post(WELCOME, json={"code": invited.code, "password": NEW}),
            two.post(WELCOME, json={"code": invited.code, "password": NEW}),
        )
    assert sorted(answer.status_code for answer in answers) == [200, 410]


async def test_a_sign_in_with_a_password_stops_the_link_and_keeps_that_session(
    invited: Invited,
) -> None:
    # The review of T1-4: once Jo has signed in, the link is a key nobody needs. It is refused,
    # so whoever holds it can't set a new password, and Jo's own session goes on.
    async with invited.world.browser(FIREFOX) as old:
        assert (await sign_in(old, login="jo.sample", password=GOOD)).status_code == 200
        async with invited.world.browser() as new:
            assert ended(await new.post(WELCOME, json={"code": invited.code, "password": NEW}))
            assert (await me(new)).status_code == 401
        assert (await me(old)).status_code == 200


# --- Only the hash and the encrypted copy --------------------------------------------------------


async def test_only_the_hash_and_an_encrypted_copy_are_saved(invited: Invited) -> None:
    row = await invited.row()
    assert row.invite_hash == invites.hash_code(invited.code)
    assert row.invite_sealed is not None and invited.code not in row.invite_sealed
    assert shown.unseal_code(row.invite_sealed, invited.world.settings(people_password_key=KEY))
    for column in User.__table__.columns:
        value = getattr(row, column.key)
        assert invited.code not in str(value), column.key
    assert row.invite_ends_at is not None and row.invite_sent_at is not None
    assert (row.invite_ends_at - row.invite_sent_at).days == 7


# --- Guessing waits like sign-in -----------------------------------------------------------------


async def test_many_wrong_codes_from_one_address_wait_like_sign_in(invited: Invited) -> None:
    async with invited.world.browser(ip="198.51.100.7") as guesser:
        for number in range(20):
            assert ended(await guesser.post(CHECK, json={"code": f"guess-{number}"}))
        stopped = await guesser.post(CHECK, json={"code": invited.code})
        assert stopped.status_code == 429, stopped.text
        assert stopped.json()["code"] == "too_many_attempts"
        assert int(stopped.headers["retry-after"]) > 0
        # The real code from that address waits too, and isn't used.
        held = await guesser.post(WELCOME, json={"code": invited.code, "password": NEW})
        assert held.status_code == 429
        # Wrong codes count with wrong passwords: sign-in from there waits as well.
        assert (await sign_in(guesser)).status_code == 429
        invited.world.clock.advance(minutes=16)
        assert (await guesser.post(CHECK, json={"code": invited.code})).status_code == 200
    async with invited.world.browser(ip="198.51.100.8") as other:
        assert (await other.post(CHECK, json={"code": invited.code})).status_code == 200
    entries: list[AuditEntry] = await all_rows(invited.world, AuditEntry)
    wrong = [entry for entry in entries if entry.details.get("reason") == "unknown_invite"]
    assert len(wrong) == 20 and all(entry.user_id is None for entry in wrong)


async def test_the_origin_check_is_sign_in_s_own(invited: Invited) -> None:
    async with invited.world.browser() as page:
        foreign = {"Origin": "https://not-ours.example.com"}
        refused = await page.post(
            WELCOME, json={"code": invited.code, "password": NEW}, headers=foreign
        )
        assert refused.status_code == 403
        assert refused.json()["code"] == "origin_not_allowed"
        assert (
            await page.post(CHECK, json={"code": invited.code}, headers=foreign)
        ).status_code == 403
    assert (await invited.row()).invite_hash is not None  # nothing was used


async def test_the_routes_need_no_session_where_sign_in_is_required(
    invited: Invited, browser: httpx.AsyncClient
) -> None:
    assert (await me(browser)).status_code == 401  # no session in this browser
    assert (await browser.post(CHECK, json={"code": invited.code})).status_code == 200
