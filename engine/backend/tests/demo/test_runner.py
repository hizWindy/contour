"""The demo's runner (PLAN-V39 T1-3): `python -m demo.serve`. No database here.

Its steps are stood in for, so these tests show the order and what stops it: the checks come
first, the block on outside hosts is on before the database is touched, the mark is written
before the first person, the run engine's tables are made before anyone can start a run,
`--migrate-only` stops before the samples, and a refusal changes nothing.
The samples themselves are in `test_samples.py`, and the real start is checked at the laptop.
"""

import os
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
import uvicorn
from sqlalchemy.exc import OperationalError

from core import cli
from core.config import Settings, get_settings
from core.runs.checkpoint import CheckpointStoreError
from demo import app as demo_app
from demo import block, guard, reset, serve
from tests.demo.made_up import MADE_UP

EVERY_STEP = [
    "make_database",
    "check_database",
    "migrate",
    "mark_database",
    "run_engine",
    "first_admin",
    "local_admin",
    "samples",
    "build_app",
    "serve",
]


@pytest.fixture(autouse=True)
def the_environment_is_put_back() -> Iterator[None]:
    """The runner sets names in this process's environment, as it must. Each test gets it back
    as it was."""
    before = dict(os.environ)
    get_settings.cache_clear()
    yield
    os.environ.clear()
    os.environ.update(before)
    get_settings.cache_clear()


class Steps:
    """Stands in for each step of the runner, and writes down what ran and what was true then."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.ran: list[str] = []
        self.block_on: dict[str, bool] = {}
        self.settings: dict[str, Settings] = {}
        self.first_admin_ok = True
        self.database_error: Exception | None = None
        self.run_engine_ok = True
        self.served: Any = None  # what uvicorn was given
        self.samples_now: Any = None  # the moment the samples' step was given
        self.app_day: Any = None  # the day the app's stand-ins were built for

        def note(step: str) -> None:
            self.ran.append(step)
            self.block_on[step] = block.installed()
            self.settings[step] = get_settings()

        def make_database(settings: Settings) -> bool:
            note("make_database")
            return True

        async def check_database() -> str:
            note("check_database")
            if self.database_error is not None:
                raise self.database_error
            return "Looked at the database."

        def migrate() -> None:
            note("migrate")

        async def mark_database() -> str:
            note("mark_database")
            return "Wrote the demo's mark."

        async def set_up_run_engine() -> str:
            note("run_engine")
            if not self.run_engine_ok:
                raise CheckpointStoreError("The run checkpoint store couldn't be set up.")
            return serve.RUN_ENGINE_READY

        async def first_admin() -> tuple[str, bool]:
            note("first_admin")
            return (
                ("", True) if self.first_admin_ok else ("The first admin couldn't be made.", False)
            )

        async def local_admin() -> str:
            note("local_admin")
            return "Made the demo's Platform admin."

        def at_start(now: Any) -> list[str]:
            note("samples")
            self.samples_now = now
            return ["Added the samples."]

        def build_app(today: Any) -> str:
            note("build_app")
            self.app_day = today
            return "the demo's app"

        async def serve_app(server: uvicorn.Server) -> None:
            note("serve")
            self.served = server.config

        monkeypatch.setattr(serve, "make_database", make_database)
        monkeypatch.setattr(serve, "check_database", check_database)
        monkeypatch.setattr(serve, "mark_database", mark_database)
        monkeypatch.setattr(serve, "set_up_run_engine", set_up_run_engine)
        monkeypatch.setattr(serve, "local_admin", local_admin)
        monkeypatch.setattr(cli, "migrate", migrate)
        monkeypatch.setattr(cli, "first_admin", first_admin)
        monkeypatch.setattr(reset, "at_start", at_start)
        monkeypatch.setattr(demo_app, "build_app", build_app)
        monkeypatch.setattr(uvicorn.Server, "serve", serve_app)


@pytest.fixture
def steps(monkeypatch: pytest.MonkeyPatch) -> Steps:
    return Steps(monkeypatch)


def env_file(folder: Path, **more: str) -> Path:
    """A laptop's settings file that holds every key and login, made up."""
    lines = {name.upper(): value for name, value in MADE_UP.items()} | more
    path = folder / "engine.env"
    path.write_text("".join(f"{name}={value}\n" for name, value in lines.items()), "utf-8")
    return path


# --- The laptop's flag ---------------------------------------------------------------------------


def test_the_laptops_flag_blanks_every_key_whatever_the_settings_file_holds(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    file = env_file(tmp_path, POSTGRES_DB="leadfinder", SESSION_COOKIE_SECURE="true")
    for name in ("POSTGRES_DB", "SESSION_COOKIE_SECURE", "AUTH_REQUIRED", "DEMO_MODE"):
        monkeypatch.delenv(name, raising=False)
    for name in MADE_UP:
        monkeypatch.delenv(name.upper(), raising=False)
    as_given = Settings(_env_file=file, demo_mode=True)
    assert len(guard.settings_problems(as_given)) == len(guard.KEYS) + 1  # each key, and the name

    # Every name the Anthropic client reads by itself is set in the terminal, and dropped.
    for name in guard.OTHER_ENV:
        monkeypatch.setenv(name, "made-up-value-for-a-test")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://claude.example.com")
    assert len(guard.environment_problems(os.environ)) == len(guard.OTHER_ENV)
    serve.use_local_settings()
    local = Settings(_env_file=file)

    assert guard.settings_problems(local) == []
    assert guard.environment_problems(os.environ) == []
    assert not set(guard.OTHER_ENV) & set(os.environ)
    assert (local.demo_mode, local.postgres_db) == (True, "contour_demo")
    # Sign-in on, over plain http on this computer.
    assert (local.auth_required, local.session_cookie_secure, local.server_mode) == (
        True,
        False,
        False,
    )


def test_the_laptops_flag_sets_every_key_the_demo_refuses() -> None:
    blanked = {name for name, value in serve.local_environment().items() if value == ""}
    assert blanked == {guard.env_name(name) for name in guard.KEYS}


def test_the_model_is_read_from_its_saved_files_only() -> None:
    serve.quiet_libraries()
    assert (os.environ["HF_HUB_OFFLINE"], os.environ["ORT_DISABLE_TELEMETRY"]) == ("1", "1")


# --- The order -----------------------------------------------------------------------------------


def test_the_laptops_start_runs_every_step_in_order_behind_the_block(steps: Steps) -> None:
    assert serve.main(["--local"]) == 0

    assert steps.ran == EVERY_STEP
    # The block went on after the settings passed and before the database was touched.
    assert steps.block_on == dict.fromkeys(EVERY_STEP, True)
    # The checks read the settings as given: Calendar's made-up values come only afterwards.
    assert steps.settings["first_admin"].ms_tenant_id is None
    after = steps.settings["samples"]
    assert after.ms_tenant_id == guard.CALENDAR["ms_tenant_id"]
    assert (after.hubspot_write_enabled, after.email_provider) == (True, "log")
    assert guard.settings_problems(after, runner=True) == []
    # The samples and the stand-ins count from the same day: Melbourne's (choice 12).
    assert steps.app_day == reset.today_of(steps.samples_now)
    # Served as the real backend is served, on this computer.
    assert steps.served.app == "the demo's app"
    assert steps.served.host == "127.0.0.1"
    assert steps.served.port == get_settings().api_port
    assert steps.served.access_log is False


def test_the_migrate_step_stops_before_the_samples_and_never_builds_the_app(
    steps: Steps, capsys: pytest.CaptureFixture[str]
) -> None:
    assert serve.main(["--local", "--migrate-only"]) == 0

    assert steps.ran == EVERY_STEP[:7]
    assert steps.ran.index("mark_database") < steps.ran.index("first_admin")  # choice 7
    # The run engine's tables are made by the migrate step too, in a database with the mark:
    # on a server the first run would otherwise make them inside a person's request.
    assert steps.ran.index("mark_database") < steps.ran.index("run_engine")
    assert get_settings().ms_tenant_id is None  # the runner's own values were never set
    said = capsys.readouterr().err
    assert "Wrote the demo's mark." in said
    assert serve.RUN_ENGINE_READY in said


def test_without_the_flag_no_database_is_made_and_no_admin_is_made_up(
    steps: Steps, server_env: Callable[..., None]
) -> None:
    """On a server: the database is there already, and the first admin comes from the settings."""
    server_env(DEMO_MODE="true", POSTGRES_DB=guard.DATABASE, ANTHROPIC_API_KEY="")

    assert serve.main([]) == 0

    assert steps.ran == [
        step for step in EVERY_STEP if step not in ("make_database", "local_admin")
    ]


def test_a_start_that_may_not_change_the_database_leaves_the_migration_to_its_own_step(
    steps: Steps, server_env: Callable[..., None]
) -> None:
    server_env(
        DEMO_MODE="true", POSTGRES_DB=guard.DATABASE, ANTHROPIC_API_KEY="", AUTO_MIGRATE="false"
    )

    assert serve.main([]) == 0

    assert "migrate" not in steps.ran
    assert steps.ran[-1] == "serve"


def test_the_migrate_step_migrates_whatever_the_start_may_do(
    steps: Steps, server_env: Callable[..., None]
) -> None:
    server_env(
        DEMO_MODE="true", POSTGRES_DB=guard.DATABASE, ANTHROPIC_API_KEY="", AUTO_MIGRATE="false"
    )

    assert serve.main(["--migrate-only"]) == 0

    assert steps.ran == ["check_database", "migrate", "mark_database", "run_engine", "first_admin"]


# --- What stops it -------------------------------------------------------------------------------


def test_a_key_stops_the_start_before_anything_runs(
    steps: Steps, server_env: Callable[..., None], capsys: pytest.CaptureFixture[str]
) -> None:
    server_env(
        DEMO_MODE="true",
        POSTGRES_DB=guard.DATABASE,
        ANTHROPIC_API_KEY="",
        HUBSPOT_SERVICE_KEY=MADE_UP["hubspot_service_key"],
    )

    assert serve.main([]) == 1

    said = capsys.readouterr().err
    assert "HUBSPOT_SERVICE_KEY is set" in said
    assert MADE_UP["hubspot_service_key"] not in said
    assert steps.ran == []
    assert not block.installed()


@pytest.mark.parametrize(
    ("env", "words"),
    [
        ({"POSTGRES_DB": guard.DATABASE}, "DEMO_MODE isn't true"),
        ({"DEMO_MODE": "true", "POSTGRES_DB": "leadfinder"}, "POSTGRES_DB isn't contour_demo"),
        ({"DEMO_MODE": "yes", "POSTGRES_DB": guard.DATABASE}, "The demo's settings aren't valid"),
    ],
)
def test_settings_that_are_not_the_demos_stop_the_start(
    env: dict[str, str],
    words: str,
    steps: Steps,
    server_env: Callable[..., None],
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.delenv("DEMO_MODE", raising=False)
    server_env(ANTHROPIC_API_KEY="", **env)

    assert serve.main([]) == 1

    assert words in capsys.readouterr().err
    assert steps.ran == []
    assert not block.installed()


def test_the_laptops_flag_never_makes_a_database_on_another_computer(
    steps: Steps, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("POSTGRES_HOST", "db.example.com")

    assert serve.main(["--local"]) == 1

    assert serve.NOT_LOCAL in capsys.readouterr().err
    assert steps.ran == []
    assert not block.installed()


def test_a_database_that_is_down_is_said_in_plain_words(
    steps: Steps, capsys: pytest.CaptureFixture[str]
) -> None:
    steps.database_error = OperationalError("select 1", {}, Exception("down"))

    assert serve.main(["--local"]) == 1

    assert serve.DATABASE_DOWN in capsys.readouterr().err
    assert steps.ran == ["make_database", "check_database"]


def test_run_engine_tables_that_cant_be_made_stop_the_start_in_plain_words(
    steps: Steps, capsys: pytest.CaptureFixture[str]
) -> None:
    steps.run_engine_ok = False

    assert serve.main(["--local"]) == 1

    assert serve.RUN_ENGINE_FAILED in capsys.readouterr().err
    assert steps.ran[-1] == "run_engine"


def test_a_start_that_may_not_migrate_still_makes_the_run_engines_tables(
    steps: Steps, server_env: Callable[..., None]
) -> None:
    """They are the run engine's own, which live's app also makes when it needs them: the
    setting that keeps a start from migrating says nothing about them."""
    server_env(
        DEMO_MODE="true", POSTGRES_DB=guard.DATABASE, ANTHROPIC_API_KEY="", AUTO_MIGRATE="false"
    )

    assert serve.main([]) == 0

    assert "migrate" not in steps.ran
    assert steps.ran.index("run_engine") < steps.ran.index("samples")


def test_a_first_admin_that_cant_be_made_stops_the_start(
    steps: Steps, capsys: pytest.CaptureFixture[str]
) -> None:
    steps.first_admin_ok = False

    assert serve.main(["--local"]) == 1

    assert "The first admin couldn't be made." in capsys.readouterr().err
    assert steps.ran[-1] == "first_admin"
