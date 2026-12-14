"""PLAN-V37 T1-1 and T1-2, the parts with no database: the code, its link, its kept copy, the
email's words and the check for a Contour address. And the review of T1-4: a new password ends an
open invite, the log never holds a code, and on a server the log sender is email that isn't set
up. Every name and address is made up."""

import json
import logging
from datetime import UTC, datetime, timedelta

import pytest
from pydantic import SecretStr

from core import logs
from core.auth import invites, shown, users
from core.auth.models import User
from core.config import Settings
from core.email import sender

NOW = datetime(2026, 12, 9, 9, 0, tzinfo=UTC)
KEY = "a-long-random-key-for-the-tests-only-0123456789"


def settings(**values: object) -> Settings:
    chosen: dict[str, object] = {"people_password_key": SecretStr(KEY), **values}
    return Settings(_env_file=None, **chosen)  # type: ignore[arg-type]


def person(**values: object) -> User:
    chosen: dict[str, object] = {
        "email": "jo.sample@contourinteriors.com.au",
        "username": "jo.sample",
        "name": "Jo Sample",
        "active": True,
        **values,
    }
    return User(**chosen)


def test_a_code_is_256_random_bits_and_only_its_sha256_is_the_lookup() -> None:
    codes = {invites.new_code() for _ in range(50)}
    assert len(codes) == 50
    code = codes.pop()
    assert len(code) == 43 and all(c.isalnum() or c in "-_" for c in code)
    assert len(invites.hash_code(code)) == 64
    assert invites.hash_code(code) != invites.hash_code(code + "x")


def test_the_link_puts_the_code_after_the_hash() -> None:
    assert invites.link(settings(app_url="https://hq.example.com/"), "abc") == (
        "https://hq.example.com/welcome#abc"
    )
    assert invites.link(
        settings(app_url=None, public_origin="https://hq.example.com"), "abc"
    ).startswith("https://hq.example.com/welcome#")
    laptop = settings(app_url=None, public_origin=None, cors_origins=[])
    assert invites.link(laptop, "abc") == "http://localhost:5173/welcome#abc"


def test_give_makes_a_7_day_code_and_a_new_one_stops_the_old() -> None:
    user = person()
    first = invites.give(user, settings(), NOW)
    assert user.invite_hash == invites.hash_code(first)
    assert user.invite_ends_at == NOW + timedelta(days=7)
    assert invites.kept_code(user, settings(), NOW) == first
    second = invites.give(user, settings(), NOW + timedelta(days=1))
    assert second != first and user.invite_hash == invites.hash_code(second)
    assert invites.kept_code(user, settings(), NOW + timedelta(days=1)) == second


def test_the_kept_copy_ends_with_the_link_and_needs_the_key() -> None:
    user = person()
    code = invites.give(user, settings(), NOW)
    assert invites.kept_code(user, settings(), NOW + timedelta(days=7)) is None  # ended
    assert (
        invites.kept_code(
            user, settings(people_password_key=SecretStr("another-key-0123456789")), NOW
        )
        is None
    )
    no_key = Settings(
        _env_file=None, people_password_key=SecretStr(""), postgres_password=SecretStr("")
    )
    bare = person()
    invites.give(bare, no_key, NOW)
    assert bare.invite_sealed is None  # nothing kept: the link shows once
    assert invites.kept_code(bare, no_key, NOW) is None
    invites.stop(user)
    assert (user.invite_hash, user.invite_sealed, user.invite_ends_at) == (None, None, None)
    assert invites.kept_code(user, settings(), NOW) is None
    assert code  # it was a real code before it stopped


def test_a_sealed_password_never_reads_as_a_code_or_the_other_way() -> None:
    sealed_password = shown.seal("plum harbour lantern seventy", settings())
    sealed_code = shown.seal_code("a-made-up-code", settings())
    assert shown.unseal_code(sealed_password, settings()) is None
    assert shown.unseal(sealed_code, settings()) is None
    assert shown.unseal_code(sealed_code, settings()) == "a-made-up-code"


def test_the_email_says_who_the_link_when_it_ends_and_the_login_and_no_password() -> None:
    made = invites.email(
        person(),
        "abc",
        added_by="Al-khair Pama",
        reply_to="al.khair@example.test",
        ends_at=NOW + invites.LIFETIME,
        settings=settings(app_url="https://hq.example.com"),
    )
    assert made.subject == "Al-khair Pama added you to Contour HQ"
    assert made.text.startswith(
        "Welcome to Contour HQ, Jo.\n\nAl-khair Pama added you. Set your password here:\n"
    )
    assert "\nhttps://hq.example.com/welcome#abc\n" in made.text  # on a line of its own
    assert "You'll sign in with jo.sample.\nThe link works once, until Wednesday 16 December." in (
        made.text
    )
    assert "Reply to this email." in made.text  # a reply reaches the Platform admin
    assert 'href="https://hq.example.com/welcome#abc"' in made.html
    for words in (made.text, made.html):
        assert "password:" not in words.lower().replace("set your password here:", "")
    nobody = invites.email(
        person(),
        "abc",
        added_by=None,
        reply_to=None,
        ends_at=NOW + invites.LIFETIME,
        settings=settings(),
    )
    assert "You were added to Contour HQ." in nobody.text
    assert "Reply to this email" not in nobody.text


def test_a_non_contour_address_is_outside() -> None:
    assert not invites.is_outside("jo.sample@contourinteriors.com.au", settings())
    assert not invites.is_outside("Jo.Sample@ContourInteriors.com.au", settings())
    assert invites.is_outside("jo@example.com", settings())
    assert invites.is_outside("jo@contourinteriors.com.au.example.com", settings())


def test_a_link_counts_only_if_it_went_after_the_last_sign_in() -> None:
    # 14 Dec 2026: an invite can go to a person who has joined. Only one sent since their last
    # sign-in counts: a sign-in stops a link, and one left from before that never works.
    user = person()
    first = invites.give(user, settings(), NOW)
    assert invites.sent_since_sign_in(user) and invites.waiting(user)  # never signed in
    user.last_signed_in_at = NOW + timedelta(minutes=1)
    assert invites.has_one(user) and not invites.waiting(user)
    assert invites.kept_code(user, settings(), NOW + timedelta(minutes=2)) is None
    again = invites.give(user, settings(), NOW + timedelta(minutes=2))
    assert again != first and invites.waiting(user)
    assert invites.kept_code(user, settings(), NOW + timedelta(minutes=3)) == again
    user.last_signed_in_at = user.invite_sent_at  # the same moment isn't after it
    assert not invites.waiting(user)
    user.invite_sent_at = None  # no time kept: it can't be after a sign-in
    assert not invites.sent_since_sign_in(user)


def test_what_they_sign_in_with() -> None:
    assert invites.login_of(person()) == "jo.sample"
    assert invites.login_of(person(username=None)) == "jo.sample@contourinteriors.com.au"


# --- The review of T1-4 ---------------------------------------------------------------------------


def test_a_new_password_or_a_sign_in_leaves_nothing_of_an_invite() -> None:
    user = person()
    invites.give(user, settings(), NOW)
    users.set_password(user, "a-new-hash", NOW)
    assert (user.invite_hash, user.invite_sealed, user.invite_sent_at, user.invite_ends_at) == (
        None,
        None,
        None,
        None,
    )
    assert users.end_invite(user) is False  # nothing left to stop
    invites.give(user, settings(), NOW)
    assert users.end_invite(user) is True


async def test_on_a_server_the_log_sender_counts_as_email_that_isnt_set_up() -> None:
    outbox = sender.log_sender().sent
    outbox.clear()
    server = settings(
        server_mode=True,
        auth_required=True,
        session_cookie_secure=True,
        public_origin="https://hq.example.com",
        client_ip_header="do-connecting-ip",
        email_provider="log",
    )
    emailed = await invites.send_email(
        person(), "abc", added_by=None, reply_to=None, ends_at=NOW, settings=server
    )
    assert emailed == invites.Emailed(False, "Email isn't set up on this server")
    assert outbox == []
    # On the laptop the log sender is how an invite is read: it "goes".
    laptop = await invites.send_email(
        person(), "abc", added_by=None, reply_to=None, ends_at=NOW, settings=settings()
    )
    assert laptop == invites.Emailed(True)
    assert len(outbox) == 1
    outbox.clear()


CODE = "Zm9yLXRoZS10ZXN0cy1vbmx5_-0123456789abcdefghijk"


def test_the_log_writes_an_invite_link_without_its_code() -> None:
    text = f"Your link:\nhttps://hq.example.com/welcome#{CODE}\n\nIt works once."
    assert logs.scrub(text) == "Your link:\nhttps://hq.example.com/welcome#…\n\nIt works once."
    record = logging.LogRecord("t", logging.INFO, __file__, 1, f"sent {text}", None, None)
    record.text = text
    written = logs.JsonFormatter().format(record)
    assert CODE not in written
    assert json.loads(written)["text"].count("/welcome#…") == 1


async def test_the_log_sender_writes_the_email_without_the_code_and_keeps_it_whole(
    caplog: pytest.LogCaptureFixture,
) -> None:
    outbox = sender.log_sender().sent
    outbox.clear()
    made = invites.email(
        person(),
        CODE,
        added_by="Pat Sample",
        reply_to=None,
        ends_at=NOW + invites.LIFETIME,
        settings=settings(app_url="https://hq.example.com"),
    )
    with caplog.at_level(logging.INFO, logger=sender.__name__):
        await sender.send(
            ["jo@example.com"], made.subject, made.text, made.html, settings=settings()
        )
    (logged,) = [r for r in caplog.records if r.getMessage() == "email_logged"]
    assert CODE not in str(logged.__dict__)  # nor the HTML: the log never writes it
    assert "/welcome#…" in logged.text  # type: ignore[attr-defined]
    assert CODE in outbox[0].text  # the tests and the fake backend read it whole
    assert outbox[0].html is not None and CODE in outbox[0].html
    outbox.clear()
