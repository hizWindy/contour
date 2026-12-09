"""PLAN-V37 T4-1: who gets the run email is a setting, a list of emails, in Admin → Settings →
Runs. The server's list is where it starts, and what Reset goes back to. "Send a test" sends a
short email to the saved list, at most once a minute, for the Platform admin only.

Every address here is made up. Emails go through a log sender, so nothing leaves.
"""

import logging
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.api.app import create_app
from core.api.errors import Problem
from core.config import Settings
from core.db.engine import get_session
from core.email.sender import Email, EmailError, LogSender, Provider, Sent
from core.health import checks
from core.prefs.email_test import SUBJECT, SendGate, email_words
from core.prefs.models import Setting
from core.prefs.service import (
    EMAILS_MAX,
    TEXT,
    build_settings_out,
    effective_settings,
    email_list,
    patch_settings,
    reset_setting,
    resolve_settings,
)
from tests.core.auth_world import World, make_account, make_platform_admin, sign_in

KEY = "lead_finder_notify_emails"
HIDDEN = "has a character that can't be saved, like a hidden space. Type the address again."
SETTINGS = "/api/v1/settings"
TEST = f"{SETTINGS}/run-email/test"
SERVER_LIST = "Levi.Sample@ContourInteriors.com.au; jo.sample@contourinteriors.com.au"
SERVER = ["levi.sample@contourinteriors.com.au", "jo.sample@contourinteriors.com.au"]
SAVED = ["jo@example.com", "ann.sample@contourinteriors.com.au", "sam@northwind.example"]
NOW = datetime(2026, 12, 9, 9, 0, tzinfo=UTC)
ONE = Decimal("1.00")  # what is left today: the list doesn't touch it
ServerEnv = Callable[..., None]


def base(**values: Any) -> Settings:
    """Settings as the server's own would give them, without the developer's own .env."""
    return Settings(_env_file=None, **values)


def many(count: int) -> list[str]:
    return [f"person{number}@example.com" for number in range(count)]


# --- The kind of setting (fast) ------------------------------------------------------------------


def test_the_list_shows_in_runs_with_its_words_and_the_servers_list() -> None:
    out = build_settings_out(resolve_settings(base(lead_finder_notify_emails=SERVER_LIST), {}), ONE)
    field = next(item for item in out.fields if item.key == KEY)
    assert (field.type, field.editable, field.overridden) == ("emails", True, False)
    assert field.value == SERVER and field.default == SERVER
    assert (field.min, field.max, field.nullable, field.choices) == (None, EMAILS_MAX, False, None)
    assert EMAILS_MAX == 20  # Resend's limit for one email
    label, words = TEXT[KEY]
    assert label == "Who gets the run email"
    assert words.startswith("The email when a scheduled Lead Finder run ends. ")
    assert "from the next scheduled run" in words


@pytest.mark.parametrize(
    "written",
    [
        SERVER_LIST,
        "Levi.Sample@ContourInteriors.com.au, jo.sample@contourinteriors.com.au",
        " Levi.Sample@ContourInteriors.com.au  jo.sample@contourinteriors.com.au ",
        '["Levi.Sample@ContourInteriors.com.au", "jo.sample@contourinteriors.com.au"]',
        # a repeat on the server is still dropped quietly, as before, so the backend starts
        f"{SERVER_LIST}, LEVI.sample@contourinteriors.com.au",
    ],
)
def test_the_servers_list_is_written_as_before(
    written: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("LEAD_FINDER_NOTIFY_EMAILS", written)
    assert Settings(_env_file=None).lead_finder_notify_emails == SERVER


def test_a_saved_list_lies_over_the_servers_and_an_empty_one_means_no_email() -> None:
    server = base(lead_finder_notify_emails=SERVER_LIST)
    saved = resolve_settings(server, {KEY: SAVED})
    assert saved.settings.lead_finder_notify_emails == SAVED
    assert saved.base.lead_finder_notify_emails == SERVER  # what Reset goes back to
    field = next(item for item in build_settings_out(saved, ONE).fields if item.key == KEY)
    assert (field.value, field.default, field.overridden) == (SAVED, SERVER, True)
    assert resolve_settings(server, {KEY: []}).settings.lead_finder_notify_emails == []


@pytest.mark.parametrize(
    "row",
    [
        ["jo@example"],
        ["jo@example.com", "JO@example.com"],
        many(EMAILS_MAX + 1),
        [7],
        {"to": "jo@example.com"},
    ],
)
def test_a_saved_row_that_doesnt_fit_is_left_out_for_the_servers_list(row: Any) -> None:
    resolved = resolve_settings(base(lead_finder_notify_emails=SERVER_LIST), {KEY: row})
    assert resolved.settings.lead_finder_notify_emails == SERVER
    assert resolved.ignored == (KEY,)


def test_each_address_is_checked_in_lower_case_and_once() -> None:
    assert email_list([" Jo@Example.com ", "", "ann.sample@contourinteriors.com.au"]) == [
        "jo@example.com",
        "ann.sample@contourinteriors.com.au",
    ]
    assert email_list("a@example.com, b@example.com; c@example.com") == [
        "a@example.com",
        "b@example.com",
        "c@example.com",
    ]
    assert email_list([]) == [] and email_list("") == []
    assert email_list(many(EMAILS_MAX)) == many(EMAILS_MAX)


@pytest.mark.parametrize(
    ("raw", "words"),
    [
        (["jo@example"], "jo@example isn't an email address."),
        (["jo sample@example.com"], "jo sample@example.com isn't an email address."),
        (["Jo <jo@example.com>"], "jo <jo@example.com> isn't an email address."),
        (["jo@example.com", "Jo@Example.com"], "jo@example.com is in the list twice."),
        (many(EMAILS_MAX + 1), "20 addresses at most. Remove 1."),
        (many(EMAILS_MAX + 3), "20 addresses at most. Remove 3."),
        ([1, 2], "Send a list of email addresses."),
        (None, "Send a list of email addresses."),
        (["x" * 100 + "@"], "x" * 59 + "… isn't an email address."),
        # PLAN-V37 T4-3: a quote, a hidden or control character, and a very long address.
        (['"jo"@example.com'], '"jo"@example.com isn\'t an email address.'),
        (["jo\x00@example.com"], f"jo@example.com {HIDDEN}"),
        (["jo\u200b@example.com"], f"jo@example.com {HIDDEN}"),
        (["\u202ejo@example.com"], f"jo@example.com {HIDDEN}"),
        (["jo\ufeff@example.com"], f"jo@example.com {HIDDEN}"),
        (["jo\x07@example.com"], f"jo@example.com {HIDDEN}"),
        (
            ["a" * 243 + "@example.com"],
            "a" * 59 + "… is too long for an email address: 254 characters at most.",
        ),
    ],
)
def test_a_bad_address_a_repeat_or_a_21st_gets_plain_words(raw: Any, words: str) -> None:
    with pytest.raises(ValueError, match=r".") as caught:
        email_list(raw)
    assert str(caught.value) == words


def test_an_address_of_254_characters_is_the_longest_taken() -> None:
    longest = "a" * 242 + "@example.com"
    assert len(longest) == 254
    assert email_list([longest]) == [longest]


# --- The test email (fast) -----------------------------------------------------------------------


def test_the_test_email_says_what_it_is_and_who_sent_it_and_holds_no_address() -> None:
    plain, page = email_words(3, "Al-khair Sample")
    assert plain.startswith("This is a test of the run email from Contour.")
    assert "The list has 3 addresses." in plain and plain.endswith("Sent by Al-khair Sample.")
    assert "@" not in plain and "@" not in page
    assert "The list has 1 address." in email_words(1, None)[0]
    assert "Sent by" not in email_words(1, None)[0]
    assert "&lt;b&gt;" in email_words(1, "<b>Jo</b>")[1]


def test_the_gate_lets_one_test_through_a_minute() -> None:
    now = [NOW]
    gate = SendGate(clock=lambda: now[0])
    assert gate.wait_seconds() == 0
    gate.take()
    assert gate.wait_seconds() == 60
    now[0] += timedelta(seconds=59, milliseconds=500)
    assert gate.wait_seconds() == 1
    now[0] += timedelta(milliseconds=500)
    assert gate.wait_seconds() == 0


# --- Saving the list (integration) ---------------------------------------------------------------

db = pytest.mark.integration


async def stored(session: AsyncSession) -> dict[str, Any]:
    rows = await session.execute(select(Setting.key, Setting.value))
    return {key: value for key, value in rows.all()}


def errors_of(problem: Problem) -> dict[str, str]:
    assert problem.status == 422
    return {error["field"]: error["message"] for error in problem.extra["errors"]}


@db
async def test_a_list_is_saved_as_a_json_list_and_reset_goes_back_to_the_servers(
    session: AsyncSession, server_env: ServerEnv
) -> None:
    server_env(LEAD_FINDER_NOTIFY_EMAILS=SERVER_LIST)
    out = await patch_settings(session, {KEY: ["Jo@Example.com", *SAVED[1:]]})
    assert await stored(session) == {KEY: SAVED}
    field = next(item for item in out.fields if item.key == KEY)
    assert (field.value, field.default, field.overridden) == (SAVED, SERVER, True)
    assert (await effective_settings(session)).lead_finder_notify_emails == SAVED

    after = await reset_setting(session, KEY)
    assert await stored(session) == {}
    field = next(item for item in after.fields if item.key == KEY)
    assert (field.value, field.overridden) == (SERVER, False)
    assert (await effective_settings(session)).lead_finder_notify_emails == SERVER


@db
async def test_the_servers_own_list_saves_no_row_and_an_empty_list_does(
    session: AsyncSession, server_env: ServerEnv
) -> None:
    server_env(LEAD_FINDER_NOTIFY_EMAILS=SERVER_LIST)
    await patch_settings(session, {KEY: SERVER})
    assert await stored(session) == {}
    await patch_settings(session, {KEY: []})
    assert await stored(session) == {KEY: []}
    assert (await effective_settings(session)).lead_finder_notify_emails == []


@db
@pytest.mark.parametrize(
    ("value", "words"),
    [
        (["jo@example.com", "jo@example"], "jo@example isn't an email address."),
        (["jo@example.com", "JO@example.com"], "jo@example.com is in the list twice."),
        (many(21), "20 addresses at most. Remove 1."),
        (["jo\x00@example.com"], f"jo@example.com {HIDDEN}"),
    ],
)
async def test_a_bad_list_is_a_422_in_plain_words_and_saves_nothing(
    session: AsyncSession, value: list[str], words: str
) -> None:
    with pytest.raises(Problem) as caught:
        await patch_settings(session, {KEY: value, "run_max_companies": 10})
    assert errors_of(caught.value) == {f"body.values.{KEY}": words}
    assert await stored(session) == {}


# --- The routes (integration) --------------------------------------------------------------------


class FailingSender:
    """An email service that doesn't take the email."""

    provider: Provider = "resend"

    def __init__(self) -> None:
        self.tried = 0

    async def deliver(self, email: Email, key: str) -> Sent:
        self.tried += 1
        raise EmailError("The email service is busy", "Too many emails (429). Try again later.")


class Setup:
    def __init__(self, app: FastAPI, client: httpx.AsyncClient) -> None:
        self.app = app
        self.client = client
        self.now = NOW
        self.sender = LogSender()
        app.state.email_sender = self.sender
        app.state.run_email_test = SendGate(clock=lambda: self.now)

    async def save(self, addresses: list[str]) -> httpx.Response:
        return await self.client.patch(SETTINGS, json={"values": {KEY: addresses}})


@pytest.fixture
async def setup(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[Setup]:
    app = create_app()

    async def test_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_session] = test_session
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as client:
        yield Setup(app, client)


@db
async def test_the_page_reads_and_saves_the_list_over_http(setup: Setup) -> None:
    field = next(f for f in (await setup.client.get(SETTINGS)).json()["fields"] if f["key"] == KEY)
    assert (field["type"], field["value"], field["max"]) == ("emails", [], 20)
    answer = await setup.save(SAVED)
    assert answer.status_code == 200, answer.text
    field = next(f for f in answer.json()["fields"] if f["key"] == KEY)
    assert (field["value"], field["overridden"]) == (SAVED, True)
    refused = await setup.save(["jo@example.com", "jo@example"])
    assert refused.status_code == 422
    assert refused.json()["errors"] == [
        {"field": f"body.values.{KEY}", "message": "jo@example isn't an email address."}
    ]


@db
async def test_a_nul_or_a_hidden_character_is_a_422_over_http_not_a_500(setup: Setup) -> None:
    for address in ("jo\u0000@example.com", "jo\u200b@example.com"):
        answer = await setup.client.patch(SETTINGS, json={"values": {KEY: [address]}})
        assert answer.status_code == 422, answer.text
        assert answer.json()["errors"] == [
            {"field": f"body.values.{KEY}", "message": f"jo@example.com {HIDDEN}"}
        ]
    # The text kind refuses a control character with the same words.
    answer = await setup.client.patch(SETTINGS, json={"values": {"bd_team_name": "BD\u0000"}})
    assert answer.status_code == 422, answer.text
    assert answer.json()["errors"][0]["message"] == "This text has a character that can't be saved."
    field = next(f for f in (await setup.client.get(SETTINGS)).json()["fields"] if f["key"] == KEY)
    assert field["overridden"] is False


@db
async def test_a_test_goes_to_the_saved_list_once_a_minute(
    setup: Setup, caplog: pytest.LogCaptureFixture
) -> None:
    assert (await setup.save(SAVED)).status_code == 200
    with caplog.at_level(logging.INFO):
        answer = await setup.client.post(TEST)
    assert answer.status_code == 200, answer.text
    assert answer.json() == {"sent_to": 3, "logged_only": True}
    (email,) = setup.sender.sent
    assert (email.to, email.subject) == (SAVED, SUBJECT)
    assert "The list has 3 addresses." in email.text

    # The log names each address by its domain only.
    logged = " ".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert "***@northwind.example" in logged
    for address in SAVED:
        assert address not in logged

    again = await setup.client.post(TEST)
    assert again.status_code == 429
    assert again.headers["retry-after"] == "60"
    refused = again.json()
    assert (refused["code"], refused["title"]) == ("run_email_test_too_soon", "One test a minute")
    assert again.json()["detail"] == (
        "A test email went less than a minute ago. Try again in 60 seconds."
    )
    setup.now += timedelta(seconds=59)
    assert (await setup.client.post(TEST)).json()["detail"].endswith("Try again in 1 second.")
    setup.now += timedelta(seconds=1)
    assert (await setup.client.post(TEST)).status_code == 200
    assert len(setup.sender.sent) == 2


@db
async def test_the_test_follows_the_saved_list_not_the_servers(
    setup: Setup, server_env: ServerEnv
) -> None:
    server_env(LEAD_FINDER_NOTIFY_EMAILS=SERVER_LIST)
    assert (await setup.client.post(TEST)).json()["sent_to"] == 2
    assert setup.sender.sent[-1].to == SERVER
    assert (await setup.save(["jo@example.com"])).status_code == 200
    setup.now += timedelta(minutes=1)
    assert (await setup.client.post(TEST)).json()["sent_to"] == 1
    assert setup.sender.sent[-1].to == ["jo@example.com"]


@db
async def test_an_empty_list_sends_nothing_and_says_so(setup: Setup) -> None:
    answer = await setup.client.post(TEST)
    assert answer.status_code == 409
    assert answer.json()["code"] == "run_email_list_empty"
    assert answer.json()["title"] == "No one gets the run email"
    assert setup.sender.sent == []
    assert (await setup.save(["jo@example.com"])).status_code == 200
    assert (await setup.client.post(TEST)).status_code == 200  # the empty try didn't count


@db
async def test_email_not_set_up_and_an_email_that_didnt_go_say_so_in_plain_words(
    setup: Setup, server_env: ServerEnv
) -> None:
    assert (await setup.save(["jo@example.com"])).status_code == 200
    del setup.app.state.email_sender
    server_env(EMAIL_PROVIDER="resend", EMAIL_API_KEY="", EMAIL_FROM="")
    answer = await setup.client.post(TEST)
    assert (answer.status_code, answer.json()["code"]) == (409, "email_not_set_up")
    assert answer.json()["detail"] == "Nothing was sent. An admin needs to add the email key."

    failing = FailingSender()
    setup.app.state.email_sender = failing
    answer = await setup.client.post(TEST)
    assert (answer.status_code, answer.json()["code"]) == (502, "email_failed")
    assert answer.json()["title"] == "The test email didn't go"
    assert answer.json()["detail"] == (
        "The email service is busy. Check the list, then try again in a minute."
    )
    assert failing.tried == 1
    assert (await setup.client.post(TEST)).status_code == 429  # a failed test still counts


@db
async def test_only_the_platform_admin_may_change_the_list_or_send_a_test(world: World) -> None:
    world.app.state.email_sender = LogSender()
    # An Admin, a Staff member and a Viewer (PLAN-V37 T4-3: every role below the Platform admin).
    for role, login, name in (
        ("admin", "mid", "Sam Sample"),
        ("staff", "staffer", "Pat Sample"),
        ("viewer", "looker", "Lee Sample"),
    ):
        await make_account(
            world, email=f"{login}@example.test", username=login, name=name, role=role
        )
    await make_platform_admin(world, email="al@example.test", username="alsample", name="Al Sample")
    change = {"values": {KEY: ["jo@example.com"]}}
    async with world.browser() as nobody:
        assert (await nobody.post(TEST)).status_code == 401
        assert (await nobody.patch(SETTINGS, json=change)).status_code == 401
    for login in ("mid", "staffer", "looker"):
        async with world.browser() as someone:
            assert (await sign_in(someone, login=login)).status_code == 200
            answers = (
                await someone.get(SETTINGS),
                await someone.patch(SETTINGS, json=change),
                await someone.delete(f"{SETTINGS}/{KEY}"),
                await someone.post(TEST),
            )
            for answer in answers:
                assert (answer.status_code, answer.json()["code"]) == (
                    403,
                    "platform_admin_only",
                ), (login, answer.request.method, answer.request.url.path)
    assert world.app.state.email_sender.sent == []
    async with world.browser() as admin:
        assert (await sign_in(admin, login="alsample")).status_code == 200
        assert (await admin.patch(SETTINGS, json=change)).status_code == 200
        answer = await admin.post(TEST)
        assert answer.status_code == 200, answer.text
    (email,) = world.app.state.email_sender.sent
    assert email.to == ["jo@example.com"] and email.text.endswith("Sent by Al Sample.")


# --- Health counts the saved list (integration) --------------------------------------------------


@db
async def test_health_counts_the_list_in_use(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    server = base(lead_finder_notify_emails=SERVER_LIST)

    def context() -> checks.Context:
        return checks.Context(app=FastAPI(), settings=server, sessions=session_factory, now=NOW)

    found = await checks.check_email(context())
    assert found.sentence.endswith("The run email goes to 2 people.")
    async with session_factory() as session:
        session.add(Setting(key=KEY, value=SAVED))
        await session.commit()
    found = await checks.check_email(context())
    assert found.sentence.endswith("The run email goes to 3 people.")
    async with session_factory() as session:
        row = await session.get(Setting, KEY)
        assert row is not None
        row.value = []
        await session.commit()
    found = await checks.check_email(context())
    assert found.sentence.endswith("No one gets the run email yet: add people in Settings, Runs.")
