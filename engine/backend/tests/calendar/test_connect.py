"""Connect Outlook calendar (PLAN-V35 T6-1 and T6-2): the sign-in with its state, the token
refresh, Disconnect, who may connect, and tokens that are never seen."""

import asyncio
import logging
import re
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from sqlalchemy import select

from apps.calendar import lock
from apps.calendar.tables import Connection
from core.auth.models import AuditEntry
from tests.calendar.microsoft_fake import CLIENT_SECRET, MS_SETTINGS, TOKEN_KEY
from tests.calendar.world import API, RETURN, Cal, build_cal

pytestmark = pytest.mark.integration


def landed(answer: httpx.Response) -> str:
    """The plain result word the browser is sent to the Calendar tab with."""
    assert answer.status_code == 303
    parts = urlsplit(answer.headers["location"])
    assert parts.path == "/calendar"
    query = parse_qs(parts.query)
    assert set(query) == {"outlook"}, "never a token, a code or a state in the address"
    return query["outlook"][0]


async def test_a_person_connects_and_the_tokens_are_saved_locked(cal: Cal) -> None:
    jo = await cal.person()
    async with cal.signed_in() as browser:
        assert (await browser.get(f"{API}/connection")).json()["state"] == "not_connected"
        assert landed(await cal.connect(browser)) == "connected"
        mine = (await browser.get(f"{API}/connection")).json()
    assert mine["state"] == "connected"
    assert mine["email"] == cal.fake.email
    assert mine["time_zone"] == "Australia/Melbourne"  # from Outlook's "AUS Eastern Standard Time"
    row = await cal.row(jo)
    assert row is not None and row.status == "connected"
    assert row.access_token and row.refresh_token
    assert "made-up" not in row.access_token and "made-up" not in row.refresh_token
    assert lock.unseal(row.access_token, cal.settings) in cal.fake.access
    assert row.state_hash is None and row.state_verifier is None  # the state is spent
    async with cal.factory() as db:
        entry = (await db.scalars(select(AuditEntry).where(AuditEntry.user_id == jo.id))).all()
    connected = [item for item in entry if item.details.get("outlook") == "connected"]
    assert len(connected) == 1 and connected[0].details["fields"] == ["outlook_calendar"]


async def test_the_return_works_with_no_session_cookie(cal: Cal) -> None:
    """A real browser doesn't send the session cookie when Microsoft sends it back (it is
    SameSite=Strict): the state and the browser's own short-lived cookie are enough."""
    jo = await cal.person()
    async with cal.signed_in() as browser:
        started = await browser.post(f"{API}/connect/start")
        cookie = started.headers["set-cookie"]
        assert "HttpOnly" in cookie and "SameSite=Lax" in cookie and "Max-Age=600" in cookie
        mark = re.match(r"contour_outlook=([^;]+);", cookie)
        assert mark is not None
    code, state = cal.fake.sign_in(started.json()["address"])
    async with cal.world.browser() as bare:  # no session
        bare.cookies.set("contour_outlook", mark.group(1))
        back = await bare.get(RETURN, params={"code": code, "state": state})
    assert landed(back) == "connected"
    assert "contour_outlook=;" in back.headers["set-cookie"]  # the mark is cleared
    row = await cal.row(jo)
    assert row is not None and row.status == "connected"


async def test_a_wrong_used_or_old_state_is_refused_and_nothing_is_saved(cal: Cal) -> None:
    jo = await cal.person()
    async with cal.signed_in() as browser:
        # A wrong state.
        started = await browser.post(f"{API}/connect/start")
        code, state = cal.fake.sign_in(started.json()["address"])
        back = await browser.get(RETURN, params={"code": code, "state": "x" * 43})
        assert landed(back) == "refused"
        row = await cal.row(jo)
        assert row is not None and row.status == "connecting" and row.access_token is None

        # The right state, once: connected. The same state again: refused. (The refusal above
        # cleared the browser's mark, so the person starts again, as the page tells them to.)
        started = await browser.post(f"{API}/connect/start")
        code, state = cal.fake.sign_in(started.json()["address"])
        back = await browser.get(RETURN, params={"code": code, "state": state})
        assert landed(back) == "connected"
        again = await browser.get(RETURN, params={"code": code, "state": state})
        assert landed(again) == "refused"

    # Too old: over 10 minutes.
    await cal.person("pat")
    async with cal.signed_in("pat") as browser:
        started = await browser.post(f"{API}/connect/start")
        code, state = cal.fake.sign_in(started.json()["address"])
        cal.world.clock.advance(minutes=11)
        back = await browser.get(RETURN, params={"code": code, "state": state})
        assert landed(back) == "refused"
    async with cal.factory() as db:
        rows = (await db.scalars(select(Connection))).all()
    assert [row.status for row in rows] == ["connected"]  # only Jo's
    assert cal.fake.count("POST /11111111-2222-3333-4444-555555555555/oauth2/v2.0/token") == 1


async def test_a_state_is_tied_to_its_browser_and_its_person(cal: Cal) -> None:
    await cal.person()
    pat = await cal.person("pat")
    async with cal.signed_in() as jo_browser, cal.signed_in("pat") as pat_browser:
        # Jo starts, and someone gets Pat's browser to open the return address.
        started = await jo_browser.post(f"{API}/connect/start")
        code, state = cal.fake.sign_in(started.json()["address"])
        back = await pat_browser.get(RETURN, params={"code": code, "state": state})
        assert landed(back) == "refused"
        assert await cal.row(pat) is None

        # Even with Jo's browser mark, another person's session is refused.
        started = await jo_browser.post(f"{API}/connect/start")
        mark = jo_browser.cookies.get("contour_outlook")
        code, state = cal.fake.sign_in(started.json()["address"])
        pat_browser.cookies.set("contour_outlook", mark or "")
        back = await pat_browser.get(RETURN, params={"code": code, "state": state})
        assert landed(back) == "refused"
    async with cal.factory() as db:
        assert [row.status for row in (await db.scalars(select(Connection))).all()] == []


async def test_saying_no_at_microsoft_saves_nothing(cal: Cal) -> None:
    jo = await cal.person()
    async with cal.signed_in() as browser:
        started = await browser.post(f"{API}/connect/start")
        _, state = cal.fake.sign_in(started.json()["address"])
        back = await browser.get(RETURN, params={"error": "access_denied", "state": state})
        assert landed(back) == "cancelled"
    assert await cal.row(jo) is None


async def test_the_redirect_address_comes_from_settings_not_the_host_header(cal: Cal) -> None:
    await cal.person()
    async with cal.signed_in() as browser:
        started = await browser.post(
            f"{API}/connect/start", headers={"X-Forwarded-Host": "evil.example"}
        )
    query = parse_qs(urlsplit(started.json()["address"]).query)
    assert query["redirect_uri"] == ["http://localhost:5173/api/v1/calendar/connect/return"]
    assert query["code_challenge_method"] == ["S256"]


async def test_a_token_is_renewed_once_when_it_runs_out(cal: Cal) -> None:
    jo = await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        before = await cal.row(jo)
        cal.world.clock.advance(minutes=58)  # under 5 minutes left
        # Two different reads: the same week asked twice at once is one read (PLAN-V41 T1-3).
        first, second = await asyncio.gather(
            browser.get(f"{API}/week"), browser.get(f"{API}/free-times")
        )
        assert first.status_code == 200 and second.status_code == 200
        assert first.json()["state"] == second.json()["state"] == "connected"
        assert cal.fake.count("GET /v1.0/me/calendarView") == 2
    assert cal.fake.refresh_count == 1  # two requests, one renewal
    after = await cal.row(jo)
    assert before is not None and after is not None
    assert after.access_token != before.access_token
    assert after.refresh_token != before.refresh_token  # Microsoft's new one replaced the old
    assert after.expires_at is not None and after.expires_at > cal.world.clock.now


async def test_a_refused_refresh_needs_reconnecting_and_never_loops(cal: Cal) -> None:
    jo = await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.world.clock.advance(minutes=58)
        cal.fake.fail("refresh", "refused")
        for _ in range(3):
            answer = await browser.get(f"{API}/week")
            assert answer.status_code == 200 and answer.json()["state"] == "reconnect"
        mine = (await browser.get(f"{API}/connection")).json()
    assert mine["state"] == "reconnect" and "Connect your Outlook calendar again" in mine["error"]
    token_calls = cal.fake.count("POST /11111111-2222-3333-4444-555555555555/oauth2/v2.0/token")
    assert token_calls == 2  # the code exchange and one refresh: nothing asked again
    row = await cal.row(jo)
    assert row is not None and row.access_token is None and row.refresh_token is None


async def test_microsoft_revoking_a_token_renews_it_once(cal: Cal) -> None:
    await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.expire_access()
        answer = await browser.get(f"{API}/week")
    assert answer.status_code == 200 and answer.json()["state"] == "connected"
    assert cal.fake.refresh_count == 1


async def test_disconnect_deletes_the_tokens(cal: Cal) -> None:
    jo = await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        gone = await browser.delete(f"{API}/connection")
        assert gone.status_code == 200 and gone.json()["state"] == "not_connected"
        assert (await browser.get(f"{API}/free-times")).json()["state"] == "not_connected"
    assert await cal.row(jo) is None
    async with cal.factory() as db:
        entries = (await db.scalars(select(AuditEntry).where(AuditEntry.user_id == jo.id))).all()
    assert [item.details.get("outlook") for item in entries if "outlook" in item.details] == [
        "connected",
        "disconnected",
    ]


async def test_without_the_tick_nobody_connects(cal: Cal) -> None:
    await cal.person("sam", features=("companies.companies",))
    await cal.person("vee", role="viewer")
    async with cal.signed_in("sam") as browser:
        for answer in (
            await browser.get(f"{API}/connection"),
            await browser.post(f"{API}/connect/start"),
            await browser.delete(f"{API}/connection"),
            await browser.get(f"{API}/free-times"),
            await browser.get(f"{API}/week"),
        ):
            assert answer.status_code == 403, answer.text
            assert answer.json()["code"] == "feature_not_allowed"
    async with cal.signed_in("vee") as browser:
        refused = await browser.post(f"{API}/connect/start")
        assert refused.status_code == 403 and refused.json()["code"] == "viewer_read_only"
    async with cal.world.browser() as nobody:
        assert (await nobody.post(f"{API}/connect/start")).status_code == 401
    assert cal.fake.requests == []


async def test_a_tick_taken_away_while_signing_in_is_refused(cal: Cal) -> None:
    jo = await cal.person()
    async with cal.signed_in() as browser:
        started = await browser.post(f"{API}/connect/start")
        code, state = cal.fake.sign_in(started.json()["address"])
        async with cal.factory() as db:
            user = await db.get(type(jo), jo.id)
            assert user is not None
            user.features = []
            user.apps = []
            await db.commit()
        mark = browser.cookies.get("contour_outlook")
    async with cal.world.browser() as bare:
        bare.cookies.set("contour_outlook", mark or "")
        back = await bare.get(RETURN, params={"code": code, "state": state})
    assert landed(back) == "refused"
    assert await cal.row(jo) is None


async def test_an_admin_can_disconnect_anyone_and_staff_cannot(cal: Cal) -> None:
    jo = await cal.person()
    await cal.person("ada", role="admin")
    await cal.person("pat")
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    async with cal.signed_in("pat") as browser:
        refused = await browser.delete(f"{API}/connections/{jo.id}")
        assert refused.status_code == 403 and refused.json()["code"] == "admin_only"
        assert (await browser.get(f"{API}/connections/{jo.id}")).status_code == 403
    async with cal.signed_in("ada") as browser:
        theirs = (await browser.get(f"{API}/connections/{jo.id}")).json()
        assert theirs["state"] == "connected"
        gone = await browser.delete(f"{API}/connections/{jo.id}")
        assert gone.status_code == 200 and gone.json()["state"] == "not_connected"
    assert await cal.row(jo) is None
    async with cal.factory() as db:
        entries = (await db.scalars(select(AuditEntry).where(AuditEntry.user_id == jo.id))).all()
    last = [item for item in entries if item.details.get("outlook") == "disconnected"]
    assert len(last) == 1 and last[0].details["admin_name"] == "Ada Sample"


async def test_the_connection_says_whether_a_sign_in_is_still_saved(cal: Cal) -> None:
    """`saved` is true while tokens are kept here, whatever the state: also after Calendar was
    switched off, when Disconnect is the only thing left to do."""
    jo = await cal.person()
    async with cal.signed_in() as browser:
        before = (await browser.get(f"{API}/connection")).json()
        assert before["state"] == "not_connected" and before["saved"] is False
        await browser.post(f"{API}/connect/start")  # on the way to Microsoft: nothing saved yet
        assert (await browser.get(f"{API}/connection")).json()["saved"] is False
        await cal.connect(browser)
        mine = (await browser.get(f"{API}/connection")).json()
        assert mine["state"] == "connected" and mine["saved"] is True

        cal.use(**{**MS_SETTINGS, "ms_client_secret": None})  # a key is taken away
        off = (await browser.get(f"{API}/connection")).json()
        assert off["state"] == "off" and off["saved"] is True
        assert off["email"] == mine["email"] and off["connected_at"] == mine["connected_at"]
        assert "isn't set up yet" in off["error"]
        assert await cal.row(jo) is not None

        gone = await browser.delete(f"{API}/connection")  # Disconnect works while it is off
        assert gone.status_code == 200
        assert gone.json()["state"] == "off" and gone.json()["saved"] is False
        assert gone.json()["email"] is None
    assert await cal.row(jo) is None


async def test_a_sign_in_microsoft_refused_is_no_longer_saved(cal: Cal) -> None:
    jo = await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.world.clock.advance(minutes=58)
        cal.fake.fail("refresh", "refused")
        await browser.get(f"{API}/week")
        mine = (await browser.get(f"{API}/connection")).json()
    assert mine["state"] == "reconnect" and mine["saved"] is False  # the tokens were deleted
    row = await cal.row(jo)
    assert row is not None and row.refresh_token is None


# --- Whether the account can make Teams meetings (PLAN-V41 T2-8, choice 23) -----------------------

ASKS = "GET /v1.0/me/calendar"


async def said(cal: Cal) -> bool | None:
    """What my connection says about Teams, once the question it may have started has ended. I sign
    in each time: a day later, my session has ended."""
    async with cal.signed_in() as browser:
        answer = await browser.get(f"{API}/connection")
    assert answer.status_code == 200, answer.text
    await cal.outlook.settled()
    found: bool | None = answer.json()["teams_ok"]
    return found


def hold(cal: Cal) -> tuple[asyncio.Event, asyncio.Event]:
    """Outlook gives no answer about Teams until the second event is set. The first one says that it
    was asked. So a look is never answered by the question it started, however slow the machine."""
    asked, go_on = asyncio.Event(), asyncio.Event()
    first = cal.outlook.client.makes_teams

    async def slow(access: str) -> bool | None:
        asked.set()
        await go_on.wait()
        return await first(access)

    cal.outlook.client.makes_teams = slow  # type: ignore[method-assign]
    return asked, go_on


@pytest.mark.parametrize(
    ("providers", "fails", "answer"),
    [
        (["teamsForBusiness"], (), True),
        (["skypeForBusiness"], (), False),
        ([], (), False),
        (None, (), None),
        (["teamsForBusiness"], ("timeout",) * 3, None),
        (["teamsForBusiness"], ("403",), None),
    ],
)
async def test_connecting_asks_whether_the_account_can_make_teams_meetings(
    cal: Cal, providers: list[str] | None, fails: tuple[str, ...], answer: bool | None
) -> None:
    """The person is connected whatever Outlook says about it."""
    jo = await cal.person()
    cal.fake.providers = providers
    cal.fake.fail("teams", *fails)
    async with cal.signed_in() as browser:
        assert landed(await cal.connect(browser)) == "connected"
    row = await cal.row(jo)
    assert row is not None and (row.status, row.teams_ok) == ("connected", answer)
    assert row.teams_checked_at == (None if answer is None else cal.world.clock.now)
    assert row.time_zone == "Australia/Melbourne"
    asked = cal.fake.count(ASKS)
    assert await said(cal) is answer
    # Known: nobody is asked again today. Not known: this look asked, in the background.
    assert cal.fake.count(ASKS) == asked + (answer is None)
    if fails:
        assert await said(cal) is True


async def test_outlook_is_asked_about_teams_once_a_day_and_nobody_waits(cal: Cal) -> None:
    jo = await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    assert cal.fake.count(ASKS) == 1
    cal.world.clock.advance(hours=23)
    assert await said(cal) is True and cal.fake.count(ASKS) == 1
    # A day on, IT has taken Teams away. While Outlook is asked, each look gets the last answer.
    cal.fake.providers = []
    cal.world.clock.advance(hours=1)
    asked, go_on = hold(cal)
    async with cal.signed_in() as browser, asyncio.timeout(20):
        looks = await asyncio.gather(*(browser.get(f"{API}/connection") for _ in range(3)))
        await asked.wait()
    assert [look.json()["teams_ok"] for look in looks] == [True, True, True]
    go_on.set()
    await cal.outlook.settled()
    assert cal.fake.count(ASKS) == 2  # one question, however many look
    assert await said(cal) is False and cal.fake.count(ASKS) == 2
    # Outlook not answering leaves the last answer, and it is asked again a day on.
    cal.world.clock.advance(days=1)
    cal.fake.fail("teams", "timeout", "timeout", "timeout")
    assert await said(cal) is False
    tried = cal.fake.count(ASKS)
    assert tried > 2 and await said(cal) is False and cal.fake.count(ASKS) == tried
    row = await cal.row(jo)
    assert row is not None and row.teams_checked_at == cal.world.clock.now
    cal.fake.providers = ["teamsForBusiness"]
    cal.world.clock.advance(days=1)
    await said(cal)
    assert await said(cal) is True


async def test_an_answer_about_the_account_before_is_never_kept(cal: Cal) -> None:
    """Jo connects with another account while the question about the first one is on its way."""
    jo = await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    cal.world.clock.advance(days=1)
    first = cal.outlook.client.makes_teams
    asked, go_on = hold(cal)
    async with cal.signed_in() as browser, asyncio.timeout(20):
        await browser.get(f"{API}/connection")
        await asked.wait()
        cal.outlook.client.makes_teams = first  # type: ignore[method-assign]
        cal.fake.account_id = "00000000-0000-0000-0000-00000000a002"
        cal.fake.providers = []
        await cal.connect(browser)  # the other account can't
        cal.fake.providers = ["teamsForBusiness"]
        go_on.set()
        await cal.outlook.settled()
    row = await cal.row(jo)
    assert row is not None and row.teams_ok is False


async def test_nobody_is_asked_about_teams_without_a_sign_in(cal: Cal) -> None:
    await cal.person()
    assert await said(cal) is None and cal.fake.requests == []
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    cal.world.clock.advance(days=1)
    cal.fake.fail("refresh", "refused")  # Microsoft ended the sign-in
    await said(cal)
    asked = len(cal.fake.requests)
    async with cal.signed_in() as browser:
        gone = (await browser.get(f"{API}/connection")).json()
        assert (gone["state"], gone["teams_ok"]) == ("reconnect", None)
        await browser.delete(f"{API}/connection")
    assert await said(cal) is None and len(cal.fake.requests) == asked


async def test_calendar_is_off_until_every_key_is_set(session_factory: object) -> None:
    cal = build_cal(session_factory, calendar_token_key=None)  # type: ignore[arg-type]
    try:
        await cal.person()
        async with cal.signed_in() as browser:
            mine = (await browser.get(f"{API}/connection")).json()
            assert mine["state"] == "off" and "isn't set up yet" in mine["error"]
            assert mine["saved"] is False
            start = await browser.post(f"{API}/connect/start")
            assert start.status_code == 409 and start.json()["code"] == "calendar_off"
            for path in ("free-times", "week"):
                answer = (await browser.get(f"{API}/{path}")).json()
                assert answer["state"] == "off"
            back = await browser.get(RETURN, params={"code": "x", "state": "y" * 43})
            assert landed(back) == "off"
            words = f"{mine} {start.text}"
        for name in ("MS_", "CALENDAR_TOKEN_KEY", "calendar_token_key", ".env"):
            assert name not in words  # plain words: never a setting's name on screen
    finally:
        await cal.outlook.aclose()


def test_the_token_key_is_never_guessable() -> None:
    from core.config import Settings

    short = Settings(_env_file=None, ms_tenant_id="t.example", ms_client_id=None)
    assert short.calendar_missing and not short.calendar_ready
    weak = Settings(
        _env_file=None,
        ms_tenant_id="contoso.example",
        ms_client_id="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        ms_client_secret="s",
        calendar_token_key="short",
    )
    assert weak.calendar_missing == ("CALENDAR_TOKEN_KEY",)
    with pytest.raises(lock.NoKey):
        lock.seal("anything", weak)


async def test_tokens_are_never_in_a_reply_a_log_line_or_the_activity_page(
    cal: Cal, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    jo = await cal.person()
    await cal.person("root", role="platform_admin")
    seen: list[str] = []

    def keep(answer: object) -> None:
        seen.append(answer.text)  # type: ignore[attr-defined]
        seen.append(str(dict(answer.headers)))  # type: ignore[attr-defined]

    async with cal.signed_in() as browser:
        started = await browser.post(f"{API}/connect/start")
        mark = browser.cookies.get("contour_outlook") or ""
        code, state = cal.fake.sign_in(started.json()["address"])
        back = await browser.get(RETURN, params={"code": code, "state": state})
        # Not `started`: its address carries the state, for Microsoft, by design.
        keep(back)
        cal.world.clock.advance(minutes=58)  # a renewal too
        for path in ("connection", "free-times", "week"):
            keep(await browser.get(f"{API}/{path}"))
        cal.fake.fail("refresh", "refused")
        cal.world.clock.advance(minutes=58)
        keep(await browser.get(f"{API}/week"))
        keep(await browser.get(f"{API}/connection"))
        keep(await browser.delete(f"{API}/connection"))
    async with cal.signed_in("root") as browser:
        keep(await browser.get(f"{API}/connections/{jo.id}"))
        keep(await browser.get(f"/api/v1/people/{jo.id}/activity/sign-ins"))
        keep(await browser.get("/api/v1/health"))
    everything = (
        "\n".join(seen)
        + "\n"
        + "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    )
    secrets = [*cal.fake.access, *cal.fake.refreshes, code, state, mark, CLIENT_SECRET, TOKEN_KEY]
    assert len(secrets) >= 9 and all(secrets)
    for secret in secrets:
        assert secret not in everything
    assert cal.fake.email not in "\n".join(
        f"{record.getMessage()} {record.__dict__}" for record in caplog.records
    )  # no address in a log line
