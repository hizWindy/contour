"""Demo mode and its guards (PLAN-V39 T1-1, choices 5 to 7). No database here.

Off, nothing changes: live's settings start as today and the demo's code is never looked up. On,
the backend refuses to start where the demo's folder is missing (live's image), with a key or a
login of an outside service set, or on a database that isn't the demo's own. Each refusal names
the setting and never its value. The checks that read a database are in `test_demo_database.py`.
"""

import importlib
import re
import sys
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import anthropic
import pytest
from pydantic import BaseModel, ValidationError

from apps.lead_finder import cli as lead_finder_cli
from core import cli, config
from core import demo as core_demo
from core.api.app import create_app
from core.claude.client import AnthropicClaude, ClaudeHolder, ClaudeUnavailable
from core.config import DEMO_OFF, EDITABLE_KEYS, Settings, get_settings
from core.demo import DemoRefused
from core.prefs import service as prefs
from demo import block, guard
from tests.demo.made_up import MADE_UP

# The secrets the demo keeps: its own database's password, the first admin's password (choice
# 13), and the key that locks made passwords in its own database. None reaches an outside service.
KEPT_SECRETS = {"postgres_password", "first_admin_password", "people_password_key"}


@pytest.fixture(autouse=True)
def clean(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """No setting comes from this computer's environment (`conftest.py` clears the rest)."""
    for name in Settings.model_fields:
        monkeypatch.delenv(name.upper(), raising=False)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def make(**values: Any) -> Settings:
    """Settings from these values and the defaults only: no .env file, no environment."""
    return Settings(_env_file=None, **values)


def demo(**values: Any) -> Settings:
    """The demo's settings as it wants them: demo mode on, its own database, and no key."""
    return make(**{"demo_mode": True, "postgres_db": guard.DATABASE, **values})


def refused(**values: Any) -> dict[str, str]:
    """What the settings refuse, by field, or {} if they accept it."""
    try:
        make(**values)
    except ValidationError as error:
        return {
            ".".join(str(part) for part in item["loc"]): item["msg"]
            for item in error.errors(include_input=False, include_url=False)
        }
    return {}


# --- Off: as today ----------------------------------------------------------------------------


def test_demo_mode_is_off_by_default_and_the_demos_code_is_never_looked_up(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def looked_up(name: str) -> Any:
        raise AssertionError(f"demo.{name} was looked up with demo mode off")

    monkeypatch.setattr(core_demo, "_part", looked_up)
    settings = make()
    assert settings.demo_mode is False
    for command in ("serve", "migrate", "import-hubspot", "purge", "openapi"):
        assert core_demo.command_refusal(settings, command) is None
    core_demo.check_settings(settings)
    core_demo.app_may_be_built(settings)
    assert create_app().title == "Contour engine"


def test_live_starts_as_today_where_the_demo_folder_is_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Live's image has no demo/ folder. With DEMO_MODE off, or not set, that changes nothing."""
    monkeypatch.setattr(config, "demo_folder_there", lambda: False)
    assert make().demo_mode is False
    assert make(demo_mode="false").demo_mode is False
    assert create_app().title == "Contour engine"


def test_off_the_switches_the_demo_turns_off_are_read_as_they_are_given() -> None:
    needs = {"gemini_api_key": MADE_UP["gemini_api_key"]}  # live voice wants its key
    on = make(**dict.fromkeys(DEMO_OFF, True), **needs)
    assert [name for name in DEMO_OFF if getattr(on, name) is not True] == []
    plain = make()
    assert plain.newsletters_find_companies is True  # on by default, as before
    assert plain.tool_feeds_find_companies is True
    assert plain.lease_list_finds_companies is True


def test_demo_mode_needs_the_exact_text_true() -> None:
    for text in ("yes", "1", "on", "tru", "enabled"):
        assert "demo_mode" in refused(demo_mode=text), text
    for text in ("true", "TRUE", " true "):
        assert make(demo_mode=text).demo_mode is True
    assert make(demo_mode="false").demo_mode is False


def test_the_website_can_never_change_demo_mode() -> None:
    assert "demo_mode" not in EDITABLE_KEYS
    parsed, errors = prefs._parse_patch({"demo_mode": True}, make())
    assert parsed == {}
    assert [error.field for error in errors] == ["body.values.demo_mode"]
    # A row someone wrote by hand is never read either.
    assert prefs.resolve_settings(make(), {"demo_mode": True}).settings.demo_mode is False


# --- Without the demo/ folder: live's image ----------------------------------------------------


def test_the_demo_folder_is_found_here_and_missed_where_it_is_not(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Any
) -> None:
    assert config.demo_folder_there() is True
    assert (config.DEMO_DIR / "guard.py").is_file()
    monkeypatch.setattr(config, "DEMO_DIR", tmp_path / "demo")
    config.demo_folder_there.cache_clear()
    try:
        assert config.demo_folder_there() is False
    finally:
        monkeypatch.undo()
        config.demo_folder_there.cache_clear()
    assert config.demo_folder_there() is True


def test_demo_mode_without_the_demo_folder_refuses_to_start(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(config, "demo_folder_there", lambda: False)
    found = refused(demo_mode=True)
    assert list(found) == ["demo_mode"]
    assert "no demo/ folder" in found["demo_mode"]
    assert "DEMO_MODE" in found["demo_mode"]
    # Whatever else is set, and however right the rest of the demo's settings are.
    assert "demo_mode" in refused(demo_mode=True, postgres_db=guard.DATABASE)


@pytest.mark.parametrize("command", ["serve", "migrate", "hubspot-check", "sign-out-everyone"])
def test_with_demo_mode_set_on_lives_image_no_command_starts(
    command: str,
    monkeypatch: pytest.MonkeyPatch,
    server_env: Callable[..., None],
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(config, "demo_folder_there", lambda: False)
    monkeypatch.setattr(cli, "migrate", lambda: pytest.fail("the database was changed"))
    server_env(DEMO_MODE="true")
    assert cli.main([command]) == 1
    err = capsys.readouterr().err
    assert "demo_mode" in err
    assert "no demo/ folder" in err
    with pytest.raises(ValidationError, match="no demo/ folder"):
        create_app()


def test_the_demos_code_gone_missing_is_said_in_plain_words(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The settings were read while the folder was there, and then it isn't: still a refusal."""
    monkeypatch.setitem(sys.modules, "demo.guard", None)  # the import fails, as with no file
    with pytest.raises(DemoRefused, match="no demo/ folder"):
        core_demo.check_settings(demo())
    with pytest.raises(DemoRefused, match="no demo/ folder"):
        core_demo.app_may_be_built(demo())


# --- The settings: no key, no login, the demo's own database -----------------------------------


def test_the_demos_own_settings_pass() -> None:
    assert guard.settings_problems(demo()) == []
    guard.require_settings(demo())
    # What the demo needs and keeps: its database's password, and the first admin (choice 13).
    kept = demo(
        postgres_password="made-up-database-password",
        first_admin_email="admin@example.com",
        first_admin_password="tulip harbour bicycle moonlight",
        people_password_key="made-up-key-for-made-passwords-0123456789",
    )
    assert guard.settings_problems(kept) == []


@pytest.mark.parametrize("name", guard.KEYS)
def test_demo_mode_with_a_key_or_a_login_set_refuses_and_names_the_setting(name: str) -> None:
    value = MADE_UP[name]
    problems = guard.settings_problems(demo(**{name: value}))
    assert len(problems) == 1
    assert problems[0].startswith(f"{name.upper()} is set.")
    with pytest.raises(DemoRefused) as caught:
        guard.require_settings(demo(**{name: value}))
    words = str(caught.value)
    assert name.upper() in words
    assert value not in words  # the setting is named, never its value


@pytest.mark.parametrize("name", guard.KEYS)
def test_a_blank_key_counts_as_not_set(name: str, server_env: Callable[..., None]) -> None:
    """The laptop's flag blanks each key in the environment, as the fake backend does."""
    server_env(DEMO_MODE="true", POSTGRES_DB=guard.DATABASE, **{name.upper(): "  "})
    assert guard.settings_problems(get_settings()) == []


def test_every_secret_in_the_settings_is_one_the_demo_refuses_or_one_it_keeps() -> None:
    """A key added later has to be put on one list or the other: this test fails until it is."""
    secrets = {
        name
        for name, field in Settings.model_fields.items()
        if "SecretStr" in str(field.annotation)
    }
    assert secrets - set(guard.KEYS) == KEPT_SECRETS
    assert set(MADE_UP) == set(guard.KEYS)
    assert set(guard.KEYS) <= set(Settings.model_fields)


def test_every_problem_is_listed_at_once_and_no_value_is_shown() -> None:
    settings = make(
        demo_mode=True,
        anthropic_api_key=MADE_UP["anthropic_api_key"],
        hubspot_service_key=MADE_UP["hubspot_service_key"],
        postgres_db="some_other_database",
    )
    with pytest.raises(DemoRefused) as caught:
        guard.require_settings(settings)
    words = str(caught.value)
    for name in ("ANTHROPIC_API_KEY", "HUBSPOT_SERVICE_KEY", "POSTGRES_DB"):
        assert name in words
    for value in (*MADE_UP.values(), "some_other_database"):
        assert value not in words


# Where the installed Anthropic client keeps its credential names and looks for a saved login.
SAVED_LOGINS = "anthropic.lib.credentials._constants"


def the_clients_own_names() -> set[str]:
    """Every environment name the installed Anthropic client signs in from, or reads as it is
    made: its credential names (`ENV_...`), and what its constructor reads. Read from its own
    source, so a name that a newer client adds fails the test below until the guard knows it."""
    constants = vars(importlib.import_module(SAVED_LOGINS))
    names = {
        value
        for name, value in constants.items()
        if name.startswith("ENV_") and isinstance(value, str)
    }
    source = Path(anthropic.__file__).with_name("_client.py").read_text(encoding="utf-8")
    read = re.findall(r"""os\.environ\.get\(\s*["'](ANTHROPIC_[A-Z0-9_]+)["']""", source)
    return names | set(read)


def test_the_guard_knows_every_name_the_installed_anthropic_client_reads() -> None:
    """PLAN-V39 T4-3: the list is the client's own, not one written from memory. The key itself
    is a setting (`KEYS`); every other name is in `OTHER_ENV`, and nothing else is."""
    found = the_clients_own_names()
    assert {"ANTHROPIC_PROFILE", "ANTHROPIC_IDENTITY_TOKEN", "ANTHROPIC_CUSTOM_HEADERS"} <= found
    assert "anthropic_api_key" in guard.KEYS
    assert found - {guard.env_name("anthropic_api_key")} == set(guard.OTHER_ENV)
    assert len(set(guard.OTHER_ENV)) == len(guard.OTHER_ENV) == 13


def test_the_anthropic_clients_own_environment_names_are_refused_too(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The client reads its sign-ins, another address and extra headers from the environment by
    itself, past the settings. Any one of them stops the demo, by name and never by value."""
    assert guard.OTHER_ENV[:2] == ("ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL")
    assert guard.environment_problems({}) == []
    assert guard.environment_problems({"ANTHROPIC_AUTH_TOKEN": "  "}) == []
    guard.require_settings(demo(), environ={})
    for name in guard.OTHER_ENV:
        with pytest.raises(DemoRefused) as caught:
            guard.require_settings(demo(), environ={name: "made-up-value-for-a-test"})
        assert f"{name} is set." in str(caught.value)
        assert "made-up-value-for-a-test" not in str(caught.value)
        # And from the process's own environment, when none is handed in.
        monkeypatch.setenv(name, "made-up-value-for-a-test")
        with pytest.raises(DemoRefused, match=f"{name} is set"):
            guard.require_settings(demo())
        monkeypatch.delenv(name)
    guard.require_settings(demo())


class Answer(BaseModel):
    text: str


def a_saved_login(folder: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A made-up `ant` login saved where the client looks on this computer, with no environment
    name pointing at it: `%APPDATA%\\Anthropic` on Windows, `~/.config/anthropic` elsewhere."""
    for name in ("APPDATA", "HOME", "USERPROFILE"):
        monkeypatch.setenv(name, str(folder))
    home = folder / "Anthropic" if sys.platform == "win32" else folder / ".config" / "anthropic"
    (home / "configs").mkdir(parents=True)
    (home / "configs" / "default.json").write_text("{}", encoding="utf-8")
    return home


async def test_in_demo_mode_no_anthropic_client_is_ever_made(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, server_env: Callable[..., None]
) -> None:
    """PLAN-V39 T4-3: the client signs in by itself from its environment names and from a login
    saved on the computer. So the demo makes none: with a saved login on the disk, nothing is
    built, nothing reads it, and asking says what a missing key says."""
    a_saved_login(tmp_path, monkeypatch)
    # The client would find it, and sign in from it.
    assert importlib.import_module(SAVED_LOGINS)._has_active_profile_config()

    def never(*args: Any, **named: Any) -> Any:
        raise AssertionError("The demo site made an Anthropic client")

    monkeypatch.setattr(anthropic, "AsyncAnthropic", never)
    monkeypatch.setattr(anthropic, "Anthropic", never)
    holder = ClaudeHolder()
    holder.configure(demo())
    for claude in (AnthropicClaude(settings=demo()), holder.get()):
        with pytest.raises(ClaudeUnavailable, match="set up yet") as caught:
            await claude.ask(system="x", prompt="y", form=Answer)
        # No cause: a feature reads that as "not set up", and says its own demo words.
        assert caught.value.__cause__ is None
        await claude.aclose()
    # The process's own settings say demo too, whatever settings a caller hands in.
    server_env(DEMO_MODE="true", POSTGRES_DB=guard.DATABASE)
    for claude in (AnthropicClaude(settings=make()), ClaudeHolder().get()):
        with pytest.raises(ClaudeUnavailable):
            await claude.ask(system="x", prompt="y", form=Answer)


def test_off_the_client_is_made_as_before(monkeypatch: pytest.MonkeyPatch) -> None:
    made: list[dict[str, Any]] = []
    real = anthropic.AsyncAnthropic

    def noted(*args: Any, **named: Any) -> Any:
        made.append(named)
        return real(*args, **named)

    monkeypatch.setattr(anthropic, "AsyncAnthropic", noted)
    AnthropicClaude(settings=make(anthropic_api_key="sk-ant-made-up-for-a-test"))
    assert [(call["api_key"], call["max_retries"]) for call in made] == [
        ("sk-ant-made-up-for-a-test", 0)
    ]


def test_an_anthropic_client_is_built_in_two_places_only() -> None:
    """Where the engine builds the Anthropic client: the shared Claude (never in demo mode, the
    test above), and the Health tab's key check, which is given the key itself and which the
    demo never runs. A third place needs the same care, so it has to be named here."""
    root = Path(config.__file__).parent.parent
    built = re.compile(r"\banthropic\.(?:Async)?Anthropic\w*\(")
    places = {
        path.relative_to(root).as_posix()
        for folder in ("core", "apps", "demo")
        for path in (root / folder).rglob("*.py")
        if built.search(path.read_text(encoding="utf-8"))
    }
    assert places == {"core/claude/client.py", "core/health/checks.py"}


def test_an_email_service_or_googles_cloud_service_is_refused() -> None:
    resend = demo(email_provider="resend")
    assert [p for p in guard.settings_problems(resend) if p.startswith("EMAIL_PROVIDER")]
    cloud = demo(
        live_voice_service="agent_platform",
        live_voice_project=MADE_UP["live_voice_project"],
        live_voice_location=MADE_UP["live_voice_location"],
    )
    named = " ".join(guard.settings_problems(cloud))
    for name in ("LIVE_VOICE_SERVICE", "LIVE_VOICE_PROJECT", "LIVE_VOICE_LOCATION"):
        assert name in named


@pytest.mark.parametrize("name", ["leadfinder", "contour", "contour_demo_2", "Contour_Demo", ""])
def test_demo_mode_on_a_database_that_is_not_the_demos_refuses(name: str) -> None:
    problems = guard.settings_problems(make(demo_mode=True, postgres_db=name))
    assert len(problems) == 1
    assert problems[0].startswith("POSTGRES_DB isn't contour_demo.")
    assert guard.DATABASE == "contour_demo"


def test_the_runners_check_is_not_for_a_backend_that_is_not_the_demo() -> None:
    with pytest.raises(DemoRefused, match="DEMO_MODE isn't true"):
        guard.require_settings(make(postgres_db=guard.DATABASE))


def test_what_the_database_shows_decides() -> None:
    """Plain rules on what a look at the database found (the look itself needs a database)."""
    ours = guard.DATABASE
    new = guard.Found(name=ours, people=False, mark=False)
    assert (new.new, guard.database_problem(new)) == (True, None)
    marked = guard.Found(name=ours, people=True, mark=True)
    assert (marked.new, guard.database_problem(marked)) == (False, None)
    # People and no mark: someone else's database, like live's.
    theirs = guard.database_problem(guard.Found(name=ours, people=True, mark=False))
    assert theirs is not None and "no demo mark" in theirs
    # Another name, whatever the settings said, and even with the mark.
    for found in (
        guard.Found(name="contour", people=False, mark=False),
        guard.Found(name="contour", people=True, mark=True),
    ):
        problem = guard.database_problem(found)
        assert problem is not None and "isn't named contour_demo" in problem


def test_the_mark_is_a_row_the_settings_page_never_reads_or_writes() -> None:
    assert guard.MARK_KEY not in EDITABLE_KEYS
    assert guard.MARK_KEY not in Settings.model_fields
    assert len(guard.MARK_KEY) <= 64  # the column's width
    # A change that names it is refused, and a stored row under it is never a setting.
    _, errors = prefs._parse_patch({guard.MARK_KEY: True}, make())
    assert [error.message for error in errors] == ["No setting has this name."]
    assert prefs.resolve_settings(make(), {guard.MARK_KEY: {"site": "demo"}}).used == {}


# --- What the runner sets itself ---------------------------------------------------------------


def test_the_runner_sets_nothing_real_and_its_own_values_pass_only_as_the_runners(
    server_env: Callable[..., None],
) -> None:
    from tests.e2e.serve import CALENDAR_ENV

    # The made-up Calendar values are the fake backend's, so its stand-in for Microsoft fits.
    assert {name.upper(): value for name, value in guard.CALENDAR.items()} == CALENDAR_ENV
    server_env(DEMO_MODE="true", POSTGRES_DB=guard.DATABASE, **guard.RUNNER_ENV)
    settings = get_settings()
    assert settings.calendar_ready
    assert (settings.email_provider, settings.hubspot_write_enabled) == ("log", True)
    assert settings.ai_ask_numbers_enabled is True
    assert settings.hubspot_sync_max_age_hours == 0
    assert guard.settings_problems(settings, runner=True) == []
    # Given by a person, the same values are still keys the demo refuses.
    named = " ".join(guard.settings_problems(settings))
    for name in guard.CALENDAR:
        assert name.upper() in named
    # And another value never passes, even as the runner's.
    other = demo(ms_client_secret=MADE_UP["ms_client_secret"])
    assert len(guard.settings_problems(other, runner=True)) == 1


# --- Sign-in is on, and nothing reads a real page ------------------------------------------------


def test_in_demo_mode_sign_in_is_on_whatever_the_server_says(
    server_env: Callable[..., None],
) -> None:
    """Choice 13: the demo site is on the internet, so it is never served without sign-in."""
    assert make().auth_required is False  # the laptop's default, as before
    assert demo().auth_required is True
    assert demo(auth_required=False).auth_required is True
    server_env(DEMO_MODE="true", AUTH_REQUIRED="false")
    assert get_settings().auth_required is True
    # A row someone wrote by hand can't turn it off either: it isn't a setting people change.
    assert "auth_required" not in EDITABLE_KEYS
    saved = prefs.resolve_settings(demo(), {"auth_required": False}).settings
    assert saved.auth_required is True


def test_in_demo_mode_what_reads_real_pages_is_off_whatever_the_server_says(
    server_env: Callable[..., None],
) -> None:
    server_env(
        DEMO_MODE="true",
        PROPERTY_DAILY_ENABLED="true",
        AREALYTICS_ENABLED="true",
        LIVE_VOICE_OK="true",
        LIVE_VOICE_NAMES_OK="true",
        CORESIGNAL_ALERTS_ENABLED="true",
        CONTACTS_ON_CLICK_OK="true",
    )
    settings = get_settings()
    assert [name for name in DEMO_OFF if getattr(settings, name) is not False] == []
    given = demo(**dict.fromkeys(DEMO_OFF, True))
    assert [name for name in DEMO_OFF if getattr(given, name) is not False] == []


def test_in_demo_mode_a_saved_setting_never_turns_one_on() -> None:
    editable = sorted(set(DEMO_OFF) & set(EDITABLE_KEYS))
    assert editable == [
        "lease_list_finds_companies",
        "newsletters_find_companies",
        "property_daily_enabled",
        "tool_feeds_find_companies",
    ]
    base = demo()
    saved = prefs.resolve_settings(base, dict.fromkeys(editable, True)).settings
    assert [name for name in editable if getattr(saved, name) is not False] == []
    # The Settings page says so, rather than saving a change that changes nothing.
    for name in editable:
        parsed, errors = prefs._parse_patch({name: True}, base)
        assert parsed == {}
        assert [(error.field, error.message) for error in errors] == [
            (f"body.values.{name}", prefs.DEMO_OFF_NOTE)
        ]
        assert prefs._parse_patch({name: False}, base) == ({name: False}, [])
    # On live the same change is taken as before.
    assert prefs._parse_patch({"newsletters_find_companies": True}, make()) == (
        {"newsletters_find_companies": True},
        [],
    )
    live = prefs.resolve_settings(make(), {"newsletters_find_companies": False}).settings
    assert live.newsletters_find_companies is False


# --- The commands -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("command", "words"),
    [
        (["serve"], core_demo.SERVE_WORDS),
        (["serve", "--reload"], core_demo.SERVE_WORDS),
        (["migrate"], core_demo.MIGRATE_WORDS),
        (["import-hubspot", "made-up.xlsx"], core_demo.IMPORT_WORDS),
    ],
)
def test_in_demo_mode_serve_migrate_and_the_import_never_run(
    command: list[str],
    words: str,
    monkeypatch: pytest.MonkeyPatch,
    server_env: Callable[..., None],
    capsys: pytest.CaptureFixture[str],
) -> None:
    import uvicorn

    monkeypatch.setattr(cli, "migrate", lambda: pytest.fail("the database was changed"))
    monkeypatch.setattr(cli, "_import_hubspot", lambda path: pytest.fail("a file was opened"))
    monkeypatch.setattr(uvicorn, "Server", lambda config: pytest.fail("the backend started"))
    monkeypatch.setattr(uvicorn, "run", lambda *a, **k: pytest.fail("the backend started"))
    server_env(DEMO_MODE="true", POSTGRES_DB=guard.DATABASE)
    assert cli.main(command) == 1
    assert capsys.readouterr().err.strip() == words
    assert "python -m demo.serve" in core_demo.SERVE_WORDS
    assert "python -m demo.serve --migrate-only" in core_demo.MIGRATE_WORDS


def test_serve_called_straight_refuses_before_it_touches_the_database(
    monkeypatch: pytest.MonkeyPatch,
    server_env: Callable[..., None],
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(cli, "migrate", lambda: pytest.fail("the database was changed"))
    server_env(DEMO_MODE="true", POSTGRES_DB=guard.DATABASE)
    assert get_settings().auto_migrate is True
    assert cli.serve() == 1
    assert capsys.readouterr().err.strip() == core_demo.SERVE_WORDS


def test_in_demo_mode_any_other_command_checks_the_settings_first(
    monkeypatch: pytest.MonkeyPatch,
    server_env: Callable[..., None],
    capsys: pytest.CaptureFixture[str],
) -> None:
    ran: list[str] = []

    async def signed_out() -> str:
        ran.append("ran")
        return "Signed everyone out."

    monkeypatch.setattr(cli, "_sign_out_everyone", signed_out)
    server_env(
        DEMO_MODE="true",
        POSTGRES_DB=guard.DATABASE,
        HUBSPOT_SERVICE_KEY=MADE_UP["hubspot_service_key"],
    )
    assert cli.main(["sign-out-everyone"]) == 1
    err = capsys.readouterr().err
    assert "HUBSPOT_SERVICE_KEY is set." in err
    assert MADE_UP["hubspot_service_key"] not in err
    assert ran == []
    # With the demo's own settings the command runs.
    server_env(HUBSPOT_SERVICE_KEY="")
    assert cli.main(["sign-out-everyone"]) == 0
    assert ran == ["ran"]
    assert "Signed everyone out." in capsys.readouterr().out


def test_in_demo_mode_the_lead_finders_commands_never_run(
    monkeypatch: pytest.MonkeyPatch,
    server_env: Callable[..., None],
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(lead_finder_cli, "migrate", lambda: pytest.fail("the database was changed"))
    server_env(DEMO_MODE="true", POSTGRES_DB=guard.DATABASE)
    for command in (["rejudge"], ["research", "Sample Logistics"], ["testset", "--yes"]):
        assert lead_finder_cli.main(command) == 1
        assert capsys.readouterr().err.strip() == core_demo.LEAD_FINDER_WORDS


# --- The app ------------------------------------------------------------------------------------


def test_in_demo_mode_the_app_is_built_only_by_the_runner_after_its_checks(
    monkeypatch: pytest.MonkeyPatch, server_env: Callable[..., None]
) -> None:
    server_env(DEMO_MODE="true", POSTGRES_DB=guard.DATABASE)
    with pytest.raises(DemoRefused, match="only the demo's own runner"):
        create_app()
    # The runner itself can't build before the settings and the database passed.
    with pytest.raises(DemoRefused, match="haven't passed"), guard.building():
        create_app()
    guard.require_settings(get_settings())
    with pytest.raises(DemoRefused, match="haven't passed"), guard.building():
        create_app()
    monkeypatch.setattr(guard._runner, "database_passed", True)  # `write_mark` sets it
    server_env(**guard.RUNNER_ENV)
    # Nor before its block on outside hosts is on (`test_block.py` has the block's own tests).
    with pytest.raises(DemoRefused, match="block on outside hosts isn't on"), guard.building():
        create_app()
    block.install()
    with guard.building():
        assert create_app().title == "Contour engine"
    # Outside the runner's own build it is refused again.
    with pytest.raises(DemoRefused, match="only the demo's own runner"):
        create_app()


def test_a_key_that_appears_after_the_checks_still_stops_the_build(
    monkeypatch: pytest.MonkeyPatch, server_env: Callable[..., None]
) -> None:
    server_env(DEMO_MODE="true", POSTGRES_DB=guard.DATABASE)
    guard.require_settings(get_settings())
    monkeypatch.setattr(guard._runner, "database_passed", True)
    block.install()
    server_env(ANTHROPIC_API_KEY=MADE_UP["anthropic_api_key"])
    with pytest.raises(DemoRefused, match="ANTHROPIC_API_KEY is set"), guard.building():
        create_app()
