"""PLAN-V37 T1-1 and T1-2, the parts with no database: the code, its link, its kept copy, the
email's words and the check for a Contour address. Every name and address is made up."""

from datetime import UTC, datetime, timedelta

from pydantic import SecretStr

from core.auth import invites, shown
from core.auth.models import User
from core.config import Settings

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


def test_the_email_says_who_the_link_how_long_and_the_login_and_no_password() -> None:
    text = invites.email_text(
        added_by="Al-khair Pama", link_text="https://hq.example.com/welcome#abc", login="jo.sample"
    )
    assert text.startswith("Al-khair Pama added you to Contour.\n\nSet your password here:\n")
    assert "\nhttps://hq.example.com/welcome#abc\n" in text  # on a line of its own
    assert "The link works once, for 7 days. You'll sign in with jo.sample." in text
    assert "password:" not in text.lower().replace("set your password here:", "")
    nobody = invites.email_text(added_by=None, link_text="x", login="jo.sample")
    assert nobody.startswith("You were added to Contour.")


def test_a_non_contour_address_is_outside() -> None:
    assert not invites.is_outside("jo.sample@contourinteriors.com.au", settings())
    assert not invites.is_outside("Jo.Sample@ContourInteriors.com.au", settings())
    assert invites.is_outside("jo@example.com", settings())
    assert invites.is_outside("jo@contourinteriors.com.au.example.com", settings())


def test_what_they_sign_in_with() -> None:
    assert invites.login_of(person()) == "jo.sample"
    assert invites.login_of(person(username=None)) == "jo.sample@contourinteriors.com.au"
