"""The `engine` command: serve, migrate, import-hubspot, hubspot-check, hubspot-sync, openapi,
rebuild-profiles, purge, ai-check (the quality test for the AI tasks' defaults, PLAN-V31 T1-6),
searches report (what each search found and cost, PLAN-V34 T2-4), and the four that run the
sign-in from the server: create-admin, reset-password, rename and sign-out-everyone.

A project may add its own (PLAN-V30 T4-4, `AppSpec.commands`): `engine <project> <command>`,
like `engine dashboards check`. The core loads that one project only when its name is the first
word, so the other commands never import a project.

Run it with `uv run engine <command>` from engine/backend.
"""

import argparse
import asyncio
import copy
import getpass
import importlib
import ipaddress
import json
import sys
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any, cast

from pydantic import ValidationError
from sqlalchemy.exc import OperationalError

from core import demo
from core.config import BACKEND_DIR, ENGINE_DIR, get_settings
from core.logs import setup_logging
from core.runtime import disable_tracing, loop_factory
from core.searches.report import DAYS_DEFAULT as REPORT_DAYS
from core.searches.report import DAYS_MAX

if TYPE_CHECKING:
    from fastapi import FastAPI
    from sqlalchemy.engine import CursorResult

    from core.apps import AppSpec
    from core.config import Settings

DATABASE_DOWN = "The database isn't running. Start it from engine/ with: docker compose up -d"
DEFAULT_OPENAPI_PATH = ENGINE_DIR / "frontend" / "openapi.json"
GRACEFUL_SHUTDOWN_SECONDS = 15  # uvicorn waits this long for open requests and streams
WS_PING_SECONDS = 20.0  # a WebSocket's ping, and how long its answer may take (PLAN-V28)
WS_MAX_BYTES = 64 * 1024  # the largest WebSocket message uvicorn takes in
# Runs that can still be resumed (failed, interrupted) keep their events: a resume reads them.
PURGEABLE_STATUSES = ("done", "cancelled")


def migrate() -> None:
    """Applies any new database changes."""
    from alembic import command
    from alembic.config import Config

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["skip_logging_config"] = True  # keep our structured logs
    command.upgrade(config, "head")


def _is_loopback(host: str) -> bool:
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host.strip("[]")).is_loopback
    except ValueError:
        return False


def uvicorn_options(settings: "Settings") -> dict[str, Any]:
    """What uvicorn is told, on this computer or on a server. The demo's own runner serves with
    the same (`demo/serve.py`)."""
    # Whose word is taken for a client's IP address. On this computer: nobody's (uvicorn would
    # otherwise trust a header from 127.0.0.1). On a server behind Caddy: only a connection from
    # the proxy, by its address. Settings refuse "*", so no other connection can set it. On a
    # server behind App Platform (CLIENT_IP_HEADER): uvicorn trusts no forwarding header at all,
    # and core.api.signin.client_ip reads the one header that the front door writes.
    behind_proxy = settings.server_mode and not settings.client_ip_header
    return {
        "proxy_headers": behind_proxy,
        "forwarded_allow_ips": ",".join(settings.trusted_proxies) if behind_proxy else None,
        # The app writes one `request_done` line per request, with its id and time (PLAN-V15
        # T1-2), so uvicorn's own access line would only double the log.
        "access_log": False,
        # The browser's WebSockets (PLAN-V28: live voice): pinged every 20 s and dropped after
        # 20 s without an answer, so a quiet talk stays open and a dead one goes. A message over
        # 64 KB is refused before the app reads it (the relay's own caps are 4 KB of sound and
        # 8 KB of text).
        "ws_ping_interval": WS_PING_SECONDS,
        "ws_ping_timeout": WS_PING_SECONDS,
        "ws_max_size": WS_MAX_BYTES,
    }


def serve(reload: bool = False) -> int:
    """Starts the backend on the selector event loop (see core/runtime.py).

    Refuses an address that isn't this computer: the engine is not for a network, unless it is
    a server (`SERVER_MODE=true`, see `core.config`): then it listens on 0.0.0.0 inside its
    container and takes a client's address only from the trusted proxy.
    """
    import uvicorn

    settings = get_settings()
    if settings.demo_mode:
        # PLAN-V39 choice 6: only the demo's own runner serves the demo site. It runs before
        # anything here touches the database, like the migration below.
        print(demo.SERVE_WORDS, file=sys.stderr)
        return 1
    if not _is_loopback(settings.api_host):
        print(
            f"The engine only runs on this computer, so api_host can't be {settings.api_host!r}. "
            "Use 127.0.0.1 in engine/.env.",
            file=sys.stderr,
        )
        return 1
    if settings.auto_migrate:
        migrate()
    target = "core.api.app:create_app"
    options = uvicorn_options(settings)
    if reload:
        # uvicorn's reloader runs the app in a child process on the selector loop.
        uvicorn.run(
            target,
            factory=True,
            host=settings.listen_host,
            port=settings.api_port,
            reload=True,
            reload_dirs=[str(BACKEND_DIR)],
            log_config=None,
            timeout_graceful_shutdown=GRACEFUL_SHUTDOWN_SECONDS,
            **options,
        )
        return 0
    config = uvicorn.Config(
        target,
        factory=True,
        host=settings.listen_host,
        port=settings.api_port,
        log_config=None,
        timeout_graceful_shutdown=GRACEFUL_SHUTDOWN_SECONDS,
        **options,
    )
    asyncio.run(uvicorn.Server(config).serve(), loop_factory=loop_factory())
    return 0


# --- openapi -------------------------------------------------------------------------------


def website_schema(app: "FastAPI") -> dict[str, Any]:
    """The OpenAPI schema as the website's file has it: paths WITHOUT the `/api/v1` prefix, and
    `servers` saying `/api/v1`.

    The website's client is made with the base address `/api/v1` and calls paths like `/runs`
    (see src/test/relative-urls.test.ts). With the prefix left in the paths it would call
    `/api/v1/api/v1/runs`. The schema the running app serves (`/openapi.json` and Swagger) is not
    changed: Swagger needs the full paths. The app's own cached schema is copied, never edited.
    """
    from core.api.app import API_PREFIX

    schema = copy.deepcopy(app.openapi())
    paths: dict[str, Any] = {}
    for path, item in schema["paths"].items():
        if not path.startswith(f"{API_PREFIX}/"):
            raise RuntimeError(f"The path {path!r} is not under {API_PREFIX}/")
        paths[path.removeprefix(API_PREFIX)] = item
    schema["paths"] = paths
    schema["servers"] = [{"url": API_PREFIX}]
    return schema


def render_openapi(app: "FastAPI") -> str:
    """The website's OpenAPI file as text (see `website_schema`). The same app always gives the
    same bytes: keys are sorted, two-space indent, a closing line break, and the text is written
    with LF line endings."""
    return json.dumps(website_schema(app), indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def write_openapi(path: Path | None = None) -> Path:
    """Writes the API contract the website's types are made from. Needs no database."""
    from core.api.app import create_app

    target = path or DEFAULT_OPENAPI_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(render_openapi(create_app()), encoding="utf-8", newline="\n")
    return target


# --- import-hubspot ------------------------------------------------------------------------


async def _import_hubspot(path: Path) -> str:
    from core.db.engine import get_engine, get_sessionmaker
    from core.hubspot.importer import read_export
    from core.hubspot.service import save_export

    export = await asyncio.to_thread(read_export, path)
    try:
        async with get_sessionmaker()() as session:
            result = await save_export(session, export)
    finally:
        await get_engine().dispose()
    skipped = (
        f" Skipped sheets: {', '.join(result.skipped_sheets)}." if result.skipped_sheets else ""
    )
    return (
        f"Loaded {result.companies} companies, {result.offices} offices and {result.deals} deals. "
        f"Skipped rows: {result.skipped_rows}.{skipped}"
    )


# --- hubspot-check and hubspot-sync --------------------------------------------------------


STATE_MARKS = {"yes": "yes", "no": "NO ", "unknown": "?  "}


async def _sources_check() -> tuple[str, bool]:
    """Signs in to each tool that is on, and opens its home page (PLAN-V16 T2-8). Free."""
    from core.api.sources import PROBLEM_WORDS
    from core.browser.reader import PageProblem, SourcePaused, SourceStopped
    from core.db.engine import get_sessionmaker
    from core.prefs.service import effective_settings
    from core.sources.service import availability, close_sources, get_sources

    async with get_sessionmaker()() as session:
        settings = await effective_settings(session)
        ready = (await availability(session, settings))["property_daily"]
    lines = ["Arealytics: not connected (its site refused automated access)."]
    if not ready.ready:
        lines.insert(0, f"Property Daily: not checked. {ready.sentence}")
        return "\n".join(lines), not ready.on
    try:
        seen = await get_sources().check(settings)
        lines.insert(0, f"Property Daily: signed in, and its home page opened ({seen.title}).")
        return "\n".join(lines), True
    except (SourcePaused, PageProblem) as stop:
        reason = stop.reason if isinstance(stop, SourcePaused) else stop.outcome
        lines.insert(0, f"Property Daily: {PROBLEM_WORDS.get(reason, 'the check failed.')}")
        return "\n".join(lines), False
    except SourceStopped:
        lines.insert(0, "Property Daily: no login is set.")
        return "\n".join(lines), False
    finally:
        await close_sources()


async def _sources_lookup(name: str, city: str | None) -> tuple[str, bool]:
    """One live lookup of one company in Property Daily, printed and saved (PLAN-V16 T2-8)."""
    from datetime import UTC, datetime

    from core.api.sources import PROBLEM_WORDS
    from core.browser.reader import PageProblem, SourcePaused, SourceStopped
    from core.db.engine import get_sessionmaker
    from core.hubspot.matching import clean_name
    from core.prefs.service import effective_settings
    from core.sources import store
    from core.sources.service import availability, close_sources, get_sources

    factory = get_sessionmaker()
    async with factory() as session:
        settings = await effective_settings(session)
        ready = (await availability(session, settings))["property_daily"]
    if not ready.ready:
        return f"Not looked up. {ready.sentence}", False
    try:
        found = await get_sources().lookup(settings, name, city)
    except (SourcePaused, PageProblem) as stop:
        reason = stop.reason if isinstance(stop, SourcePaused) else stop.outcome
        return f"Not looked up: {PROBLEM_WORDS.get(reason, 'the lookup failed.')}", False
    except SourceStopped:
        return "Not looked up: no login is set.", False
    finally:
        await close_sources()
    async with factory.begin() as session:
        new = await store.save_records(session, found.records, via="lookup")
        await store.save_lookup(
            session,
            source="property_daily",
            company_key=clean_name(name),
            company=name,
            city=city,
            status="found" if found.found else "not_found",
            records=len(found.records),
            at=datetime.now(UTC),
            run_id=None,
        )
    lines = [
        f"{name}{f' ({city})' if city else ''}: {len(found.records)} facts from "
        f"{found.pages} pages, {new} new in our copy."
    ]
    if found.website:
        lines.append(f"Website: {found.website}")
    lines += [f"- {item.record.kind}: {item.record.summary}" for item in found.records]
    return "\n".join(lines), True


async def _sources_read(what: str) -> tuple[str, bool]:
    """Runs one of Property Daily's two jobs now: the daily emails ("feed") or the leases that
    end soon ("leases"). Saves what is new (PLAN-V16 T2-8)."""
    from core.api.sources import PROBLEM_WORDS
    from core.browser.reader import PageProblem, SourcePaused, SourceStopped
    from core.db.engine import get_sessionmaker
    from core.prefs.service import effective_settings
    from core.sources.service import availability, close_sources, get_sources

    async with get_sessionmaker()() as session:
        settings = await effective_settings(session)
        ready = (await availability(session, settings))["property_daily"]
    if not ready.ready:
        return f"Not read. {ready.sentence}", False
    try:
        if what == "feed":
            done = await get_sources().feed(settings)
            last = done.last_day.isoformat() if done.last_day else "no new day"
            return f"Daily emails read up to {last}: {done.new_records} new facts.", True
        new = await get_sources().lease_endings(settings)
        return f"Leases that end in 12 to 36 months read: {new} new facts.", True
    except (SourcePaused, PageProblem) as stop:
        reason = stop.reason if isinstance(stop, SourcePaused) else stop.outcome
        return f"Not read: {PROBLEM_WORDS.get(reason, 'the read failed.')}", False
    except SourceStopped:
        return "Not read: no login is set.", False
    finally:
        await close_sources()


async def _hubspot_check() -> tuple[str, bool]:
    """Which permissions the HubSpot key has, and what each project can do. Free, read only."""
    from core.apps import load_apps
    from core.hubspot.check import check_connection
    from core.hubspot.client import get_hubspot
    from core.hubspot.connection import project_readiness

    settings = get_settings()
    client = get_hubspot(settings)
    try:
        check = await check_connection(client)
    finally:
        if client is not None:
            await client.aclose()
    lines = [
        f"Key: {'set' if check.key_set else 'missing'}. "
        f"API version: {settings.hubspot_api_version}. "
        f"Writing: {'on' if settings.hubspot_write_enabled else 'off'} (HUBSPOT_WRITE_ENABLED).",
    ]
    if check.problem:
        lines.append(f"Not connected: {check.problem}")
    else:
        lines.append(f"Connected to HubSpot account {check.portal_id}.")
    lines.append("Permissions:")
    for scope in check.scopes:
        detail = f"  ({scope.detail})" if scope.state != "yes" and scope.detail else ""
        lines.append(f"  {STATE_MARKS[scope.state]} {scope.scope}: {scope.label}{detail}")
    lines.append("Projects:")
    for project in project_readiness(load_apps(settings.apps), check, settings):
        lines.append(f"  {project.summary}")
    return "\n".join(lines), check.connected


async def _hubspot_sync(mode: str) -> tuple[str, bool]:
    """One sync, here and now. Free: it only reads HubSpot."""
    from core.db.engine import get_engine, get_sessionmaker
    from core.hubspot.client import get_hubspot
    from core.hubspot.sync import SyncAlreadyRunning, begin, run
    from core.memory.embedder import get_embedder

    settings = get_settings()
    client = get_hubspot(settings)
    if client is None:
        return "HUBSPOT_SERVICE_KEY is not set in engine/.env.", False
    try:
        sessions = get_sessionmaker()
        try:
            plan = await begin(sessions, trigger="command", mode=mode, settings=settings)  # type: ignore[arg-type]
        except SyncAlreadyRunning as error:
            return f"Sync {error.sync_id} is already running. Wait for it to finish.", False
        print(f"Sync {plan.id} started: a {plan.mode} sync. It reads HubSpot, then saves.")
        out = await run(plan, sessions=sessions, hubspot=client, embedder=get_embedder())
    finally:
        await client.aclose()
        await get_engine().dispose()
    lines = [
        f"Sync {out.id} {out.status} ({out.mode}).",
        f"Read {out.companies_read} companies, {out.deals_read} deals, {out.owners_read} owners.",
        f"Saved {out.companies_saved} companies, {out.offices_saved} offices, "
        f"{out.deals_saved} deals ({out.deals_skipped} deals left out).",
        f"Removed {out.companies_removed} companies and {out.deals_removed} deals HubSpot no "
        f"longer has. Rebuilt {out.profiles_rebuilt} company profiles.",
    ]
    if out.error:
        lines.append(f"Error: {out.error}")
    lines += [f"Warning: {warning}" for warning in out.warnings]
    return "\n".join(lines), out.status == "done"


# --- rebuild-profiles ----------------------------------------------------------------------


async def _rebuild_profiles() -> str | None:
    """Rebuilds the HubSpot company profiles in memory. None if that isn't built yet."""
    try:
        profiles = importlib.import_module("core.hubspot.profiles")
    except ModuleNotFoundError as error:
        if error.name != "core.hubspot.profiles":
            raise
        return None
    from core.db.engine import get_engine, get_sessionmaker
    from core.memory.embedder import get_embedder

    try:
        async with get_sessionmaker()() as session:
            count: Any = await profiles.rebuild_profiles(session, get_embedder())
    finally:
        await get_engine().dispose()
    return f"Rebuilt {count} HubSpot company profiles." if isinstance(count, int) else "Done."


# --- purge ---------------------------------------------------------------------------------


async def _purge(days: int) -> str:
    """Deletes the saved events of runs that finished more than `days` days ago."""
    from sqlalchemy import delete, select

    from core.db.engine import get_engine, get_sessionmaker
    from core.runs.models import Run, RunEvent

    cutoff = datetime.now(UTC) - timedelta(days=days)
    old_runs = select(Run.id).where(Run.status.in_(PURGEABLE_STATUSES), Run.finished_at < cutoff)
    try:
        async with get_sessionmaker()() as session:
            result = await session.execute(delete(RunEvent).where(RunEvent.run_id.in_(old_runs)))
            await session.commit()
    finally:
        await get_engine().dispose()
    deleted = cast("CursorResult[Any]", result).rowcount
    return (
        f"Deleted {deleted} saved events of runs that finished more than {days} days ago. "
        "The runs, their leads and the search log are kept."
    )


# --- create-admin, reset-password, rename and sign-out-everyone --------------------------------
# There is no sign-up page and no reset by email: the account and its password are made here, on
# the server. The password is asked for twice, never shown, and never taken from an argument or a
# pipe, where it would be kept in a shell history or a log.


class NeedsTerminal(Exception):
    """A command that asks for a password was started without a terminal."""


def read_secret(prompt: str) -> str:
    """Asks for a password without showing it. Tests replace this."""
    if not sys.stdin.isatty():
        raise NeedsTerminal
    return getpass.getpass(prompt)


def _complain(text: str) -> None:
    print(text, file=sys.stderr)


def _plural(count: int, word: str, many: str | None = None) -> str:
    return f"{count} {word}" if count == 1 else f"{count} {many or word + 's'}"


async def _create_admin(email: str, username: str | None, name: str | None) -> tuple[str, bool]:
    """Makes an Admin account. Returns (what to tell the person, whether it worked)."""
    from core.auth import admin, clean, users
    from core.auth.passwords import PasswordRefused
    from core.db.engine import get_engine, get_sessionmaker

    try:
        email, username = clean.email(email), clean.username(username)
    except ValueError as error:
        return str(error), False
    password = admin.ask_new_password(read_secret, _complain, email=email, username=username)
    if password is None:
        return "No account was made: no good password was given.", False
    try:
        async with get_sessionmaker()() as db:
            user = await admin.create_admin(
                db,
                email=email,
                username=username,
                name=name,
                password=password,
                now=datetime.now(UTC),
            )
    except users.LoginTaken as error:
        return f"{error} To change its password: uv run engine reset-password --user <login>", False
    except PasswordRefused as error:  # the rules were checked above, so this is a bug
        return str(error), False
    finally:
        await get_engine().dispose()
    return f"Made the Admin account for {user.email}. It signs in with its email or username.", True


async def first_admin() -> tuple[str, bool]:
    """After `engine migrate`: makes the first Admin account from FIRST_ADMIN_* when there is none.

    Returns (what to tell the person, whether it went well). The text is empty when the settings
    are not there, so a laptop's `migrate` says nothing more and does not touch the database. Once
    an Admin exists the settings are ignored, so removing the password after the first deploy (or
    leaving it) never fails a deploy.
    """
    from core.auth import admin, clean, users
    from core.auth.passwords import PasswordRefused
    from core.db.engine import get_engine, get_sessionmaker

    settings = get_settings()
    email, secret = settings.first_admin_email, settings.first_admin_password
    if email is None and secret is None:
        return "", True
    try:
        async with get_sessionmaker()() as db:
            if await users.admin_exists(db):
                return (
                    "An Admin account already exists, so FIRST_ADMIN_* was not used. "
                    "Remove FIRST_ADMIN_PASSWORD: it is not needed any more."
                ), True
            if email is None or secret is None:
                return "Set both FIRST_ADMIN_EMAIL and FIRST_ADMIN_PASSWORD, or neither.", False
            try:
                email = clean.email(email)
                username = clean.username(settings.first_admin_username)
            except ValueError as error:
                return f"FIRST_ADMIN_EMAIL or FIRST_ADMIN_USERNAME isn't allowed. {error}", False
            try:
                user = await admin.create_first_admin(
                    db,
                    email=email,
                    username=username,
                    name=settings.first_admin_name,
                    password=secret.get_secret_value(),
                    now=datetime.now(UTC),
                )
            except PasswordRefused as error:
                rules = "".join(f"\n  - {problem}" for problem in error.problems)
                return f"FIRST_ADMIN_PASSWORD breaks the rules:{rules}", False
    finally:
        await get_engine().dispose()
    if user is None:  # another `engine migrate` made the account a moment ago
        return "An Admin account already exists, so FIRST_ADMIN_* was not used.", True
    return (
        f"Made the first Admin account for {user.email} from FIRST_ADMIN_*. "
        "Remove FIRST_ADMIN_PASSWORD now: it is not read again."
    ), True


async def _reset_password(login: str) -> tuple[str, bool]:
    """Gives an account a new password and ends its sessions."""
    from core.auth import admin, users
    from core.auth.passwords import PasswordRefused
    from core.db.engine import get_engine, get_sessionmaker

    try:
        async with get_sessionmaker()() as db:
            user = await users.find_by_login(db, login)
            if user is None:
                return "No account has that email or username.", False
            password = admin.ask_new_password(
                read_secret, _complain, email=user.email, username=user.username
            )
            if password is None:
                return "The password was not changed: no good password was given.", False
            ended = await admin.reset_password(db, user, password, now=datetime.now(UTC))
    except PasswordRefused as error:  # the rules were checked above, so this is a bug
        return str(error), False
    finally:
        await get_engine().dispose()
    after = (
        "It had no open sessions."
        if ended == 0
        else f"{_plural(ended, 'session')} ended: it must sign in again."
    )
    return f"The password for {user.email} is changed, and any lock is lifted. {after}", True


async def _rename(login: str, name: str) -> tuple[str, bool]:
    """Changes the name an account shows on the top bar and the People tab."""
    from core.auth import admin, users
    from core.db.engine import get_engine, get_sessionmaker

    try:
        async with get_sessionmaker()() as db:
            user = await users.find_by_login(db, login)
            if user is None:
                return "No account has that email or username.", False
            try:
                saved = await admin.rename(db, user, name, now=datetime.now(UTC))
            except ValueError as error:
                return f"The name was not changed. {error}", False
    finally:
        await get_engine().dispose()
    return f"{user.email} is now called {saved}.", True


async def _set_platform_admin(email: str) -> tuple[str, bool]:
    """Makes an existing active account the single Platform admin (`PLAN-V19 T1-3`)."""
    from core.auth import admin, clean, users
    from core.db.engine import get_engine, get_sessionmaker

    try:
        cleaned = clean.email(email)
    except ValueError as error:
        return str(error), False
    try:
        async with get_sessionmaker()() as db:
            user = await users.find_by_email(db, cleaned, lock=True)
            if user is None:
                return f"No account has email {cleaned}.", False
            try:
                changed = await admin.set_platform_admin(db, user, now=datetime.now(UTC))
            except ValueError as error:
                return str(error), False
    finally:
        await get_engine().dispose()
    if not changed:
        return f"{user.email} is already the Platform admin.", True
    return f"{user.email} is now the Platform admin.", True


async def _sign_out_everyone() -> str:
    """Ends every session of every account."""
    from core.auth import admin
    from core.db.engine import get_engine, get_sessionmaker

    try:
        async with get_sessionmaker()() as db:
            ended, people = await admin.sign_out_everyone(db, now=datetime.now(UTC))
    finally:
        await get_engine().dispose()
    return f"Signed out {_plural(ended, 'session')} of {_plural(people, 'person', 'people')}."


async def _email_test(to: str) -> tuple[str, bool]:
    """Sends one test email through the provider in settings (PLAN-V9 C1). With the log provider
    it only writes it to the log."""
    from core.email.sender import EmailError, send

    settings = get_settings()
    try:
        sent = await send(
            [to],
            "Contour HQ: a test email",
            "This is a test email from Contour HQ. If you can read it, email works.",
            "<p>This is a test email from Contour HQ. If you can read it, email works.</p>",
            settings=settings,
        )
    except EmailError as error:
        return f"{error.title}. {error.detail}", False
    if sent.provider == "log":
        return "EMAIL_PROVIDER is log, so the email was written to the log, not sent.", True
    return f"Sent through {sent.provider} (id {sent.id}).", True


# --- ai-check ----------------------------------------------------------------------------------


def _ai_check(args: argparse.Namespace) -> tuple[str, bool]:
    """`engine ai-check` (PLAN-V31 T1-6, core/ai_check.py): the free part, the paid part only with
    --yes, or the score. `--own` (PLAN-V41 T3-9): the AI helpers, each with its own setup."""
    from core import ai_check
    from core.apps import load_apps

    folder = args.folder or ai_check.FOLDER
    specs = load_apps(get_settings().apps)
    if args.score and args.own:
        return f"There is nothing to grade with --own: read {ai_check.OWN_ANSWERS_FILE}.", False
    if args.score:
        return ai_check.score_folder(folder, ai_check.names_of(specs))
    count = args.samples or (ai_check.OWN_SAMPLES if args.own else ai_check.SAMPLES)
    return asyncio.run(
        _ai_check_send(folder, count, paid=args.yes, specs=specs, task=args.task, own=args.own),
        loop_factory=loop_factory(),
    )


async def _ai_check_send(
    folder: Path,
    count: int,
    *,
    paid: bool,
    specs: "Sequence[AppSpec]",
    task: str | None = None,
    own: bool = False,
) -> tuple[str, bool]:
    from core import ai_check
    from core.claude.client import ClaudeUnavailable, close_claude, configure_claude, get_claude
    from core.db.engine import get_engine, get_sessionmaker
    from core.prefs.service import effective_settings

    sessions = get_sessionmaker()
    try:
        async with sessions() as session:
            # The settings in use, the Settings page's too: the daily limit applies as it does
            # to every other request
            settings = await effective_settings(session)
        if not paid:
            return await ai_check.free(
                folder,
                count,
                sessions=sessions,
                settings=settings,
                specs=specs,
                task=task,
                own=own,
            )
        configure_claude(settings)
        try:
            claude = get_claude()
        except ClaudeUnavailable as error:
            return f"{error.title}. {error.detail} Nothing was sent.", False
        try:
            return await ai_check.paid(
                folder,
                count,
                sessions=sessions,
                settings=settings,
                specs=specs,
                claude=claude,
                task=task,
                own=own,
            )
        finally:
            await close_claude()
    finally:
        await get_engine().dispose()


# --- searches report -----------------------------------------------------------------------------


def _report_days(text: str) -> int:
    try:
        days = int(text)
    except ValueError:
        days = 0
    if not 1 <= days <= DAYS_MAX:
        raise argparse.ArgumentTypeError(f"use a whole number of days, from 1 to {DAYS_MAX}")
    return days


async def _searches_report(days: int) -> str:
    """`engine searches report` (PLAN-V34 T2-4, core/searches/report.py). Free."""
    from core.apps import load_apps
    from core.db.engine import get_engine, get_sessionmaker
    from core.searches.report import search_report

    specs = load_apps(get_settings().apps)
    try:
        return await search_report(get_sessionmaker(), specs, days, datetime.now(UTC))
    finally:
        await get_engine().dispose()


def _positive_count(text: str) -> int:
    try:
        count = int(text)
    except ValueError:
        count = 0
    if count < 1:
        raise argparse.ArgumentTypeError("use a whole number, 1 or more")
    return count


def _positive_days(text: str) -> int:
    try:
        days = int(text)
    except ValueError:
        days = 0
    if days < 1:
        raise argparse.ArgumentTypeError("use a whole number of days, 1 or more")
    return days


def _describe_settings_error(error: ValidationError) -> str:
    """The setting names and what is wrong with them. Never the values: they may be secrets."""
    lines = [
        f"  {'.'.join(str(part) for part in item['loc']) or 'settings'}: {item['msg']}"
        for item in error.errors(include_input=False, include_url=False)
    ]
    return "The settings in engine/.env aren't valid:\n" + "\n".join(lines)


def _cli_name(spec: "AppSpec") -> str:
    return spec.name.replace("_", "-")


def _project_named(word: str) -> "AppSpec | None":
    """The project a command's first word names, like `dashboards`, when it has commands of its
    own. Only that project is loaded. The settings may refuse (ValidationError)."""
    name = word.replace("-", "_")
    if name not in get_settings().apps:
        return None
    from core.apps import load_apps

    (spec,) = load_apps([name])
    return spec if spec.commands else None


def _add_project(commands: Any, spec: "AppSpec") -> None:
    """`engine <project> <command>` for each of the project's commands."""
    project_cmd = commands.add_parser(_cli_name(spec), help=f"{spec.title}'s own commands.")
    inner = project_cmd.add_subparsers(dest="project_command", required=True)
    for command in spec.commands:
        sub = inner.add_parser(command.name, help=command.help, description=command.help)
        if command.arguments is not None:
            command.arguments(sub)


def main(argv: Sequence[str] | None = None) -> int:
    disable_tracing()  # first: prompts and answers must never reach LangSmith
    setup_logging()
    parser = argparse.ArgumentParser(
        prog="engine",
        description="Contour engine commands.",
        epilog="A project may have commands of its own: engine <project> --help lists them.",
    )
    commands = parser.add_subparsers(dest="command", required=True)

    serve_cmd = commands.add_parser(
        "serve", help="Start the backend (applies database changes first)."
    )
    serve_cmd.add_argument("--reload", action="store_true", help="Restart when the code changes.")
    commands.add_parser("migrate", help="Apply database changes.")
    import_cmd = commands.add_parser("import-hubspot", help="Load a HubSpot export file (.xlsx).")
    import_cmd.add_argument("path", type=Path, help="Path to the .xlsx file")
    commands.add_parser(
        "hubspot-check",
        help="Which permissions the HubSpot key has, and what each project can do (free).",
    )
    sync_cmd = commands.add_parser(
        "hubspot-sync", help="Copy HubSpot's companies, offices, deals and owners (free)."
    )
    which = sync_cmd.add_mutually_exclusive_group()
    which.add_argument("--full", action="store_true", help="Read everything (finds deletions).")
    which.add_argument("--changes", action="store_true", help="Read only what changed.")
    openapi_cmd = commands.add_parser(
        "openapi",
        help=(
            "Write the API contract (openapi.json) the website's types come from. "
            "Its paths are relative to /api/v1, the website client's base address."
        ),
    )
    openapi_cmd.add_argument(
        "path",
        nargs="?",
        type=Path,
        help=f"Where to write it. Default: {DEFAULT_OPENAPI_PATH}",
    )
    commands.add_parser("rebuild-profiles", help="Rebuild the HubSpot company profiles in memory.")
    check_cmd = commands.add_parser(
        "ai-check",
        help=(
            "The quality test for the AI tasks' defaults: builds the samples and says what "
            "sending them costs (free). --yes sends them (paid), --score prints the grades."
        ),
    )
    check_part = check_cmd.add_mutually_exclusive_group()
    check_part.add_argument(
        "--yes",
        action="store_true",
        help="Send the requests. It costs money: at most what the free part prints.",
    )
    check_part.add_argument(
        "--score",
        action="store_true",
        help="Print each setup's grade, median time, cost and cut-offs (free).",
    )
    check_cmd.add_argument(
        "--own",
        action="store_true",
        help=(
            "Try the AI helpers, each with its own setup from Admin's AI tasks, instead of the "
            "five setups. There is nothing to grade: read the answers."
        ),
    )
    check_cmd.add_argument(
        "--samples",
        type=_positive_count,
        default=None,
        help="Samples for each task (default 10, and 5 with --own)",
    )
    check_cmd.add_argument(
        "--task",
        default=None,
        help="Only this AI task, like deal_review (the deal review alone). Default: every task",
    )
    check_cmd.add_argument(
        "--folder",
        type=Path,
        default=None,
        help="Where the samples and the answers go. Default: engine/backend/ai-check",
    )
    searches_cmd = commands.add_parser("searches", help="Reports from the search log (free).")
    searches_part = searches_cmd.add_subparsers(dest="searches_command", required=True)
    report_cmd = searches_part.add_parser(
        "report",
        help=(
            "What each search found and cost: requests, companies found, good leads, cost per "
            "good lead and pages from Australia. Counts only, no names (free)."
        ),
    )
    report_cmd.add_argument(
        "--days",
        type=_report_days,
        default=REPORT_DAYS,
        help=f"How many days back it looks (default {REPORT_DAYS})",
    )
    purge_cmd = commands.add_parser(
        "purge", help="Delete the saved events of old finished runs. The runs are kept."
    )
    purge_cmd.add_argument(
        "--older-than-days",
        type=_positive_days,
        required=True,
        help="Only runs that finished more than this many days ago",
    )
    create_cmd = commands.add_parser(
        "create-admin",
        help="Make an Admin account. Asks for the password twice and never shows it.",
    )
    create_cmd.add_argument("--email", required=True, help="Its email, like name@company.com.au")
    create_cmd.add_argument("--username", help="A second way to sign in (optional)")
    create_cmd.add_argument("--name", help="What the top bar shows (default: from the email)")
    reset_cmd = commands.add_parser(
        "reset-password",
        help="Give an account a new password, lift its lock and end its sessions.",
    )
    reset_cmd.add_argument("--user", required=True, help="The account's email or username")
    rename_cmd = commands.add_parser(
        "rename", help="Change the name an account shows (the top bar and the People tab)."
    )
    rename_cmd.add_argument("--user", required=True, help="The account's email or username")
    rename_cmd.add_argument("--name", required=True, help='The new name, like "Al-khair M. Pama"')
    platform_cmd = commands.add_parser(
        "set-platform-admin",
        help="Hand the single Platform admin role to an active account by email.",
    )
    platform_cmd.add_argument("email", help="The account's email, like name@company.com.au")
    commands.add_parser("sign-out-everyone", help="End every session of every account.")
    commands.add_parser(
        "sources-check",
        help="Sign in to Property Daily if it is on, and open its home page (free).",
    )
    lookup_cmd = commands.add_parser(
        "sources-lookup", help="Look one company up in Property Daily now, and print what it has."
    )
    lookup_cmd.add_argument("company", help='The company name, like "Sample Logistics"')
    lookup_cmd.add_argument("--city", default=None, help="Its city, like Perth")
    commands.add_parser(
        "sources-feed", help="Read Property Daily's daily emails since the last one read, now."
    )
    commands.add_parser(
        "sources-leases",
        help="Read Property Daily's leases that end in 12 to 36 months, now.",
    )
    email_cmd = commands.add_parser(
        "email-test", help="Send one test email (the log provider only writes it to the log)."
    )
    email_cmd.add_argument("--to", required=True, help="The address to send it to")

    words = list(sys.argv[1:] if argv is None else argv)
    project: AppSpec | None = None
    if words and not words[0].startswith("-") and words[0] not in commands.choices:
        try:
            project = _project_named(words[0])
        except ValidationError as error:
            print(_describe_settings_error(error), file=sys.stderr)
            return 1
        if project is not None:
            _add_project(commands, project)

    args = parser.parse_args(argv)
    try:
        # Demo mode (PLAN-V39): serve, migrate and import-hubspot never run, and every other
        # command runs the demo's own check of the settings first. Off, this does nothing.
        refusal = demo.command_refusal(get_settings(), args.command)
        if refusal is not None:
            print(refusal, file=sys.stderr)
            return 1
        if project is not None and args.command == _cli_name(project):
            command = next(one for one in project.commands if one.name == args.project_command)
            text, ok = asyncio.run(command.run(args), loop_factory=loop_factory())
            print(text, file=sys.stdout if ok else sys.stderr)
            return 0 if ok else 1
        if args.command == "serve":
            return serve(reload=args.reload)
        if args.command == "migrate":
            migrate()
            print("The database is up to date.")
            text, ok = asyncio.run(first_admin(), loop_factory=loop_factory())
            if text:
                print(text, file=sys.stdout if ok else sys.stderr)
            if not ok:
                return 1
        elif args.command == "import-hubspot":
            if not args.path.is_file():
                print(f"File not found: {args.path}", file=sys.stderr)
                return 1
            print(asyncio.run(_import_hubspot(args.path), loop_factory=loop_factory()))
        elif args.command == "hubspot-check":
            text, ok = asyncio.run(_hubspot_check(), loop_factory=loop_factory())
            print(text)
            return 0 if ok else 1
        elif args.command == "hubspot-sync":
            mode = "full" if args.full else "changes" if args.changes else "auto"
            text, ok = asyncio.run(_hubspot_sync(mode), loop_factory=loop_factory())
            print(text)
            return 0 if ok else 1
        elif args.command == "openapi":
            print(f"Wrote {write_openapi(args.path)}")
        elif args.command == "ai-check":
            text, ok = _ai_check(args)
            print(text, file=sys.stdout if ok else sys.stderr)
            return 0 if ok else 1
        elif args.command == "searches":
            print(asyncio.run(_searches_report(args.days), loop_factory=loop_factory()))
        elif args.command == "rebuild-profiles":
            message = asyncio.run(_rebuild_profiles(), loop_factory=loop_factory())
            if message is None:
                print("Rebuilding profiles isn't built yet.", file=sys.stderr)
                return 1
            print(message)
        elif args.command == "purge":
            print(asyncio.run(_purge(args.older_than_days), loop_factory=loop_factory()))
        elif args.command == "create-admin":
            text, ok = asyncio.run(
                _create_admin(args.email, args.username, args.name), loop_factory=loop_factory()
            )
            print(text, file=sys.stdout if ok else sys.stderr)
            return 0 if ok else 1
        elif args.command == "reset-password":
            text, ok = asyncio.run(_reset_password(args.user), loop_factory=loop_factory())
            print(text, file=sys.stdout if ok else sys.stderr)
            return 0 if ok else 1
        elif args.command == "rename":
            text, ok = asyncio.run(_rename(args.user, args.name), loop_factory=loop_factory())
            print(text, file=sys.stdout if ok else sys.stderr)
            return 0 if ok else 1
        elif args.command == "set-platform-admin":
            text, ok = asyncio.run(_set_platform_admin(args.email), loop_factory=loop_factory())
            print(text, file=sys.stdout if ok else sys.stderr)
            return 0 if ok else 1
        elif args.command == "sources-check":
            text, ok = asyncio.run(_sources_check(), loop_factory=loop_factory())
            print(text, file=sys.stdout if ok else sys.stderr)
            return 0 if ok else 1
        elif args.command == "sources-lookup":
            text, ok = asyncio.run(
                _sources_lookup(args.company, args.city), loop_factory=loop_factory()
            )
            print(text, file=sys.stdout if ok else sys.stderr)
            return 0 if ok else 1
        elif args.command in ("sources-feed", "sources-leases"):
            what = "feed" if args.command == "sources-feed" else "leases"
            text, ok = asyncio.run(_sources_read(what), loop_factory=loop_factory())
            print(text, file=sys.stdout if ok else sys.stderr)
            return 0 if ok else 1
        elif args.command == "sign-out-everyone":
            print(asyncio.run(_sign_out_everyone(), loop_factory=loop_factory()))
        elif args.command == "email-test":
            text, ok = asyncio.run(_email_test(args.to), loop_factory=loop_factory())
            print(text, file=sys.stdout if ok else sys.stderr)
            return 0 if ok else 1
    except NeedsTerminal:
        print(
            "This command asks for a password, so it has to run in a terminal. "
            "With docker compose exec, leave out -T.",
            file=sys.stderr,
        )
        return 1
    except OperationalError:
        print(DATABASE_DOWN, file=sys.stderr)
        return 1
    except ValidationError as error:
        print(_describe_settings_error(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
