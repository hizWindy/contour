"""The demo site's image and App Platform file (PLAN-V39 T4-1 and T4-2), checked without Docker
or DigitalOcean.

`.do/demo.yaml` makes the app `contour-demo`, and `engine/demo.Dockerfile` builds its backend.
Nobody deploys the demo on every change, so a slip would first show on DigitalOcean: as a demo
that holds a key, that names a part of live, or that starts the wrong way. Each test names one
thing that keeps the demo apart from live.
"""

import re
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest
import yaml

from core.api.security import allowed_origins, trusted_hosts
from core.config import DEMO_OFF, Settings
from core.runs.checkpoint import POOL_MAX_SIZE
from demo import guard

ENGINE = Path(__file__).resolve().parents[3]
ROOT = ENGINE.parent
SPEC = ROOT / ".do" / "demo.yaml"
LIVE_SPEC = ROOT / ".do" / "app.yaml"
DOCKERFILE = ENGINE / "demo.Dockerfile"
IGNORE = ENGINE / "demo.Dockerfile.dockerignore"
LIVE_DOCKERFILE = ENGINE / "backend" / "Dockerfile"

ADDRESS = "demo.contourhq.online"
RUNNER = ["python", "-m", "demo.serve"]
# What the image holds of engine/, and nothing else: the backend's code, the stand-ins and the
# samples (tests/), and the demo's own code (demo/).
COPIED = (
    "backend/pyproject.toml",
    "backend/uv.lock",
    "backend/alembic.ini",
    "backend/core",
    "backend/apps",
    "backend/tests",
    "backend/demo",
)
# The only two values the dashboard adds (the first Platform admin). Never written in the file.
FIRST_ADMIN = ("FIRST_ADMIN_EMAIL", "FIRST_ADMIN_PASSWORD")
# What App Platform puts in place of the ${...} names, for an app like this one.
DATABASE_VALUES = {
    "HOSTNAME": "contour-demo-db-do-user-1-0.d.db.ondigitalocean.com",
    "PORT": "25060",
    "USERNAME": "doadmin",
    "PASSWORD": "a-stand-in-and-not-a-password",
    "DATABASE": "contour_demo",
}
SMALLEST_DATABASE_CONNECTIONS = 22  # the 1 GB plan, as for live's file


def spec() -> dict[str, Any]:
    data = yaml.safe_load(SPEC.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def live_spec() -> dict[str, Any]:
    data = yaml.safe_load(LIVE_SPEC.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def components() -> list[dict[str, Any]]:
    """Every part App Platform builds: the services, the static sites and the jobs."""
    data = spec()
    return [*data["services"], *data["static_sites"], *data["jobs"]]


def part(kind: str, name: str) -> dict[str, Any]:
    found: list[dict[str, Any]] = [item for item in spec()[kind] if item["name"] == name]
    assert len(found) == 1, f"{kind} has {len(found)} parts called {name}"
    return found[0]


def environment() -> dict[str, Any]:
    """The settings shared by the backend and the migration step, by name."""
    return {item["key"]: item["value"] for item in spec()["envs"]}


def every_setting_name() -> set[str]:
    """Each name a setting is given under, anywhere in the file: at the top or on one part."""
    names = set(environment())
    for item in components():
        names |= {one["key"] for one in item.get("envs", [])}
    return names


def expand(value: str) -> str:
    """The value as the backend gets it. A name App Platform would not fill in fails the test."""
    (database,) = spec()["databases"]
    known = {f"{database['name']}.{name}": value for name, value in DATABASE_VALUES.items()}

    def fill(found: re.Match[str]) -> str:
        name = found.group(1)
        assert name in known, f"${{{name}}} is not a name App Platform fills in for this app"
        return known[name]

    return re.sub(r"\$\{([^}]+)\}", fill, value)


def secret_names() -> set[str]:
    """The settings that hold a key or a password (typed SecretStr), as environment names."""
    return {
        name.upper()
        for name, field in Settings.model_fields.items()
        if "SecretStr" in str(field.annotation)
    }


def code_lines(path: Path) -> list[str]:
    """A file's lines without its comments and blank lines."""
    lines = (line.strip() for line in path.read_text(encoding="utf-8").splitlines())
    return [line for line in lines if line and not line.startswith("#")]


def instructions(path: Path) -> list[str]:
    """A Dockerfile's instructions, each on one line: a line that ends with a backslash goes on
    with the next one."""
    joined: list[str] = []
    going_on = False
    for line in code_lines(path):
        more = line.endswith("\\")
        piece = line[:-1].strip() if more else line
        if going_on:
            joined[-1] = f"{joined[-1]} {piece}"
        else:
            joined.append(piece)
        going_on = more
    return joined


@pytest.fixture
def from_the_file(monkeypatch: pytest.MonkeyPatch) -> Settings:
    """The settings the demo's backend builds from what the file gives it, and nothing else."""
    for name in Settings.model_fields:
        monkeypatch.delenv(name.upper(), raising=False)
    for key, value in environment().items():
        monkeypatch.setenv(key, expand(value))
    return Settings(_env_file=None)


# --- The app is the demo's own, and names no part of live ---------------------------------------


def test_the_app_is_the_demos_own_and_names_no_part_of_live() -> None:
    """PLAN-V39 T4-2: live's app and live's database server are never named here, even in a
    comment, so a copy and paste from this file can't reach them."""
    data = spec()
    live = live_spec()
    assert data["name"] == "contour-demo"
    assert data["name"] != live["name"]
    assert data["region"] == live["region"] == "syd"
    text = SPEC.read_text(encoding="utf-8")
    (live_database,) = live["databases"]
    for name in (live["name"], live_database["cluster_name"], "contour-hq", "contour-db"):
        assert not re.search(rf"(?<![\w-]){re.escape(name)}(?![\w-])", text), name


def test_the_database_is_the_demos_own_server_and_its_own_name() -> None:
    """Its own cluster (live's allows 22 connections, and a live deploy uses about 19), and the
    one database name the demo's start-up check accepts."""
    (database,) = spec()["databases"]
    (live_database,) = live_spec()["databases"]
    assert database["cluster_name"] == "contour-demo-db"
    assert database["cluster_name"] != live_database["cluster_name"]
    assert database["db_name"] == guard.DATABASE == DATABASE_VALUES["DATABASE"]
    assert database["engine"] == "PG"
    assert database["production"] is True
    assert database["version"] == live_database["version"]  # text, like "18"
    assert isinstance(database["version"], str)


def test_the_address_is_the_demos_and_the_backend_answers_only_to_it() -> None:
    (domain,) = spec()["domains"]
    assert domain == {"domain": ADDRESS, "type": "PRIMARY"}
    origin = environment()["PUBLIC_ORIGIN"]
    assert origin == f"https://{ADDRESS}"
    assert urlsplit(origin).hostname == domain["domain"]


# --- No key, ever -------------------------------------------------------------------------------


def test_the_file_holds_no_key_and_no_login() -> None:
    """PLAN-V39 choice 7: the demo refuses to start with a key or a login of an outside service.
    So none is set here, at the top or on a part, with a value or without one."""
    names = every_setting_name()
    refused = {guard.env_name(name) for name in guard.KEYS} | set(guard.OTHER_ENV)
    assert not names & refused
    # The one secret in the file is the database's password, and App Platform fills it in.
    assert names & secret_names() == {"POSTGRES_PASSWORD"}
    assert environment()["POSTGRES_PASSWORD"] == "${db.PASSWORD}"
    # The first account is added in the dashboard: its two names never have a value here.
    assert not names & set(FIRST_ADMIN)
    text = SPEC.read_text(encoding="utf-8")
    for name in FIRST_ADMIN:
        assert name in text  # the note at the top says to add it
        assert not re.search(rf"{name}\s*[=:]\s*\S", text), f"{name} has a value in the file"
    assert "sk-ant-" not in text
    assert "EMAIL_PROVIDER" not in names  # the default is the log, and the runner sets it too


def test_no_part_has_a_setting_of_its_own() -> None:
    """Every setting is at the top, shared by the backend and the migration step, so the two
    always check the same settings."""
    for item in components():
        assert "envs" not in item, item["name"]


def test_every_setting_in_the_file_is_one_the_backend_reads() -> None:
    known = {name.upper() for name in Settings.model_fields}
    for key in environment():
        assert key in known, f"{key} is not a setting"


def test_every_value_is_text_and_none_is_baked_into_the_website() -> None:
    for item in spec()["envs"]:
        assert isinstance(item["value"], str), item["key"]
        assert item["scope"] == "RUN_TIME", item["key"]


# --- What the backend is told -------------------------------------------------------------------


def test_with_only_what_the_file_gives_the_backend_is_the_demo_and_passes_its_own_checks(
    from_the_file: Settings,
) -> None:
    settings = from_the_file
    assert settings.demo_mode is True
    assert guard.settings_problems(settings) == []  # no key, the log sender, its own database
    assert settings.postgres_db == guard.DATABASE
    assert settings.postgres_sslmode == "require"
    assert settings.email_provider == "log"
    for name in DEMO_OFF:  # nothing reads a real page or reaches a paid service
        assert getattr(settings, name) is False, name


def test_with_only_what_the_file_gives_the_backend_is_a_server_behind_the_front_door(
    from_the_file: Settings,
) -> None:
    settings = from_the_file
    origin = f"https://{ADDRESS}"
    assert settings.server_mode is True
    assert settings.public_origin == origin
    assert trusted_hosts(settings) == [ADDRESS, "localhost", "127.0.0.1"]
    assert allowed_origins(settings) == frozenset({origin})
    assert (settings.client_ip_header, settings.trusted_proxies) == ("do-connecting-ip", [])
    assert (settings.auth_required, settings.session_cookie_secure) == (True, True)
    assert settings.auto_migrate is False  # the migration step runs first
    assert settings.listen_host == "0.0.0.0"


def test_the_backend_stays_inside_the_connections_the_smallest_database_allows(
    from_the_file: Settings,
) -> None:
    """As for live: requests, run checkpoints and the one-backend lock. Two backends and the
    migration step run together during a deploy."""
    one_backend = from_the_file.db_pool_size + from_the_file.db_max_overflow + POOL_MAX_SIZE + 1
    assert 2 * one_backend + 1 <= SMALLEST_DATABASE_CONNECTIONS


def test_what_the_demo_shares_with_live_is_set_the_same() -> None:
    """What both files set, they set the same, so the demo behaves like live behind the same
    front door. The address is the one difference: live's follows the app, the demo's is fixed.
    And the demo adds one setting: the one that makes it the demo."""
    live = {item["key"]: item["value"] for item in live_spec()["envs"]}
    mine = environment()
    assert set(mine) - set(live) == {"DEMO_MODE"}
    for key in (set(live) & set(mine)) - {"PUBLIC_ORIGIN"}:
        assert mine[key] == live[key], key
    assert mine["DEMO_MODE"] == "true"


# --- One backend, built from the demo's own image, started by the demo's own runner -------------


def test_there_is_one_backend_and_it_is_never_scaled() -> None:
    backend = part("services", "backend")
    assert [service["name"] for service in spec()["services"]] == ["backend"]
    assert backend["instance_count"] == 1
    assert "autoscaling" not in backend


def test_the_backend_and_the_migration_are_built_from_the_demos_image() -> None:
    """From engine/, with the demo's Dockerfile. Live's are built from engine/backend, with the
    Dockerfile there, and its ignore file leaves demo/ and tests/ out."""
    for item in (part("services", "backend"), part("jobs", "migrate")):
        assert (ROOT / item["source_dir"]).resolve() == ENGINE
        assert (ROOT / item["dockerfile_path"]).resolve() == DOCKERFILE
    assert DOCKERFILE.is_file()
    assert IGNORE.is_file()
    for item in (*live_spec()["services"], *live_spec()["jobs"]):
        assert "demo" not in item["dockerfile_path"]
        assert (ROOT / item["source_dir"]).resolve() == ENGINE / "backend"


def test_the_migration_is_a_step_before_each_deploy_and_runs_the_demos_runner() -> None:
    """Never `engine migrate`, which refuses in demo mode: the runner checks the database before
    it changes it."""
    (job,) = spec()["jobs"]
    assert job["name"] == "migrate"
    assert job["kind"] == "PRE_DEPLOY"
    assert job["run_command"].split() == [*RUNNER, "--migrate-only"]
    assert "run_command" not in part("services", "backend")  # the image's own start: the runner


def test_the_health_check_only_asks_the_port() -> None:
    backend = part("services", "backend")
    check = backend["health_check"]
    assert "http_path" not in check  # no path means a TCP check
    port = Settings.model_fields["api_port"].default
    assert check["port"] == backend["http_port"] == port
    assert f"EXPOSE {port}" in DOCKERFILE.read_text(encoding="utf-8")


def test_every_part_deploys_by_itself_on_a_push_to_master() -> None:
    """PLAN-V39 A4, as Al-khair chose on 29 Dec 2026: one `master` builds both sites, so the demo
    never falls behind live."""
    for item in components():
        assert item["github"]["branch"] == "master", item["name"]
        assert item["github"]["deploy_on_push"] is True, item["name"]


def test_every_part_is_built_from_the_same_repo_and_branch() -> None:
    sources = {(item["github"]["repo"], item["github"]["branch"]) for item in components()}
    assert len(sources) == 1


def test_the_website_is_the_same_build_as_lives() -> None:
    """One website build serves both sites: it learns that it is the demo from the server."""
    (mine,) = spec()["static_sites"]
    (live,) = live_spec()["static_sites"]
    # Live deploys on a push too, but its file still says no (PLAN-V30 A4).
    for site in (mine, live):
        del site["github"]["deploy_on_push"]
    assert mine == live
    assert spec()["ingress"] == live_spec()["ingress"]


# --- The image ----------------------------------------------------------------------------------


def test_the_image_starts_with_the_demos_runner_and_is_the_demo_whatever_it_is_told() -> None:
    lines = instructions(DOCKERFILE)
    assert lines[-1] == 'CMD ["python", "-m", "demo.serve"]'
    assert len([line for line in lines if line.startswith(("CMD ", "ENTRYPOINT "))]) == 1
    assert "engine serve" not in "\n".join(lines)
    assert "engine migrate" not in "\n".join(lines)
    run_stage = lines[max(i for i, line in enumerate(lines) if line.startswith("FROM ")) :]
    settings = [line for line in run_stage if line.startswith("ENV ")]
    assert any(re.search(r"\bDEMO_MODE=true\b", line) for line in settings)


def test_the_image_copies_only_what_it_names() -> None:
    """Never "everything here": each file and folder of engine/ is named, so a keys file beside
    them can't come in, whatever ignore file the builder reads."""
    copies = [line.split() for line in instructions(DOCKERFILE) if line.startswith("COPY ")]
    from_the_context = [words for words in copies if not words[1].startswith("--from=")]
    sources = {source for words in from_the_context for source in words[1:-1]}
    assert sources == set(COPIED)
    for source in sources:
        assert (ENGINE / source).exists(), source
    # The other copies are from the build stage into the run stage.
    for words in copies:
        if words[1].startswith("--from="):
            assert words[1] == "--from=build"


def test_the_ignore_file_lets_in_only_what_the_image_copies() -> None:
    lines = code_lines(IGNORE)
    assert lines[0] == "*"  # everything out first
    let_in = {line[1:] for line in lines if line.startswith("!")}
    assert let_in == set(COPIED)
    assert ".env" in lines
    assert "**/.env" in lines
    # Nothing after the list lets a keys file back in.
    assert not [line for line in lines if line.startswith("!") and ".env" in line]


def test_the_image_holds_no_test_file() -> None:
    """Of tests/, the demo needs the stand-ins and the samples. The test files are not made-up
    data (some were written against the client export), so the image leaves every one out: the
    ignore file for a builder that reads it, and the Dockerfile for one that doesn't."""
    assert "backend/tests/**/test_*.py" in code_lines(IGNORE)
    lines = instructions(DOCKERFILE)
    copied = lines.index("COPY backend/tests ./tests")
    deleted = lines.index("RUN find tests -name 'test_*.py' -delete")
    run_stage = max(i for i, line in enumerate(lines) if line.startswith("FROM "))
    # After the copy, in the build stage (which isn't shipped), and before the project is
    # installed, so no compiled copy of one is made.
    assert copied < deleted < run_stage
    assert deleted < lines.index("RUN uv sync --frozen --no-dev")


def test_nothing_the_image_keeps_needs_a_test_file() -> None:
    """A file the image keeps must not import from a test file, or the demo would fail to start
    only on DigitalOcean. (A `conftest.py` stays in the image, so it is not looked at here.)"""
    backend = ENGINE / "backend"
    importing = re.compile(
        r"^\s*(?:from|import)\s+tests(?:\.\w+)*\.test_\w+\b"
        r"|^\s*from\s+tests(?:\.\w+)*\s+import\s+test_\w+\b"
        r"|^\s*from\s+\.+(?:\w+\.)*test_\w+\s+import\b",
        re.MULTILINE,
    )
    kept = [
        path
        for folder in ("core", "apps", "tests", "demo")
        for path in (backend / folder).rglob("*.py")
        if not path.name.startswith("test_")
    ]
    assert len(kept) > 500  # the search found the backend's code
    needing = [
        str(path.relative_to(backend))
        for path in kept
        if importing.search(path.read_text(encoding="utf-8"))
    ]
    assert needing == []


def test_the_image_matches_lives_python_packages_and_model() -> None:
    """The demo runs the same code as live, so it is built on the same Python, with the same uv
    and the same memory model."""
    mine = DOCKERFILE.read_text(encoding="utf-8")
    live = LIVE_DOCKERFILE.read_text(encoding="utf-8")
    for pattern in (
        r"^ARG PYTHON_IMAGE=(\S+)$",
        r"^RUN pip install (uv==\S+)$",
        r"^ARG EMBEDDING_MODEL=(\S+)$",
    ):
        found_mine = re.search(pattern, mine, re.MULTILINE)
        found_live = re.search(pattern, live, re.MULTILINE)
        assert found_mine and found_live, pattern
        assert found_mine.group(1) == found_live.group(1), pattern
    found = re.search(r"^ARG EMBEDDING_MODEL=(\S+)$", mine, re.MULTILINE)
    assert found and found.group(1) == Settings.model_fields["embedding_model"].default
    assert mine.count("uv sync --frozen --no-dev") == 2  # the locked packages, and no test tools


def test_the_image_runs_as_a_normal_user_with_telemetry_off_and_no_download() -> None:
    text = DOCKERFILE.read_text(encoding="utf-8")
    stages = re.split(r"^FROM ", text, flags=re.MULTILINE)[1:]
    assert len(stages) == 2  # build, then run
    for stage in stages:
        assert "ORT_DISABLE_TELEMETRY=1" in stage
    assert re.search(r"^USER contour$", stages[-1], re.MULTILINE)
    assert "HF_HUB_OFFLINE=${BAKE_MODEL}" in stages[-1]  # the model is read from the image


def test_the_image_has_no_browser() -> None:
    """The demo reads no real page, and its browser never starts (core/browser/worker.py)."""
    lines = "\n".join(instructions(DOCKERFILE))
    assert "playwright install" not in lines
    assert "PLAYWRIGHT_BROWSERS_PATH" not in lines
