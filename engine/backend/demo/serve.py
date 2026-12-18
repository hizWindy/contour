"""The demo site's runner (PLAN-V39 T1-3): `python -m demo.serve`, from `engine/backend`.

It is the only way the demo's backend starts. In order:

1. **The settings, as the person gave them,** pass the demo's checks (`guard.require_settings`):
   no key or login of an outside service, and the database named `contour_demo`.
2. **The block on outside hosts goes on** (`block.install`). Everything after this line, the
   migration and the samples too, runs where no call can leave.
3. **The database** is looked at before anything is written (`guard.require_database`): one
   with people and no demo mark stops the start.
4. **The migration,** where the settings say so (a server's start never changes the database:
   its migrate step does, with `--migrate-only`).
5. **The mark,** on a new database, before the first person.
6. **The run engine's own tables** (`set_up_run_engine`). Its library makes them, not the
   migration, the first time a run starts. Here that is before anyone can start one: made
   inside a person's request, the first run on a new database never started (see the step).
7. **The first Platform admin,** from `FIRST_ADMIN_EMAIL` and `FIRST_ADMIN_PASSWORD`, when
   there is no Admin yet. `--migrate-only` stops here.
8. **What the demo needs, set by the runner itself** (`guard.RUNNER_ENV`): made-up Calendar
   values, writing to the stand-in for HubSpot, no sync at the start, emails to the log.
9. **The samples** (`reset.at_start`): filled on a database that has none, and reset before
   serving when they are stale: filled before the latest 3:00 am in Melbourne, filled with no
   Platform admin where one exists now, or left half filled. So a server that was down
   overnight still shows today's dates.
10. **The app,** with its stand-ins (`demo.app.build_app`), served as `engine serve` serves
    it. It resets itself each night at 3:00 am Melbourne time, and on "Reset now".

`--local` is for the laptop. Before anything reads the settings it blanks every key and login
`engine/.env` may hold, names the database `contour_demo` and turns the Secure cookie off (plain
http). It makes the database when it is missing, and with no Admin and no `FIRST_ADMIN_*` it
makes a Platform admin with a throwaway password, shown once. It only works with a database on
this computer. On a server there is no such flag: a key left in the app's settings stops the
start.

Nothing here is imported at the top that reads the settings or the model's files: the names
below are set first.
"""

import argparse
import asyncio
import os
import sys
from collections.abc import Coroutine
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any, Final

if TYPE_CHECKING:
    from core.config import Settings

# The laptop's Platform admin, when `--local` has to make one. Made up; no email is ever sent.
LOCAL_ADMIN: Final = ("demo.admin@example.com", "demoadmin", "Demo Admin")
NOT_LOCAL: Final = (
    "--local only works with a database on this computer, and POSTGRES_HOST names another "
    "one. Nothing was changed."
)
DATABASE_DOWN: Final = (
    "The demo's database can't be reached. On the laptop, start it from engine/ with: "
    "docker compose up -d"
)
RUN_ENGINE_READY: Final = "The run engine's tables are ready."
RUN_ENGINE_FAILED: Final = (
    "The run engine's tables couldn't be made, so the demo didn't start. Check that its "
    "database is running, then start it again."
)


def say(line: str) -> None:
    """One plain line for the person starting the demo. Never a key: none is set."""
    print(line, file=sys.stderr, flush=True)


def quiet_libraries() -> None:
    """Before any library loads: the memory model is read from its saved files only (a download
    could never get past the block), and ONNX Runtime sends no usage events."""
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["ORT_DISABLE_TELEMETRY"] = "1"


def local_environment() -> dict[str, str]:
    """What `--local` sets, whatever `engine/.env` or the terminal holds: every key and login
    blank, the demo on, its own database, and plain http on this computer."""
    from demo import guard

    return {
        **{guard.env_name(name): "" for name in guard.KEYS},
        "EMAIL_PROVIDER": "log",
        "LIVE_VOICE_SERVICE": "gemini_api",
        "DEMO_MODE": "true",
        "POSTGRES_DB": guard.DATABASE,
        "SERVER_MODE": "false",
        "SESSION_COOKIE_SECURE": "false",
    }


def use_local_settings() -> None:
    """`--local`: sets `local_environment` in this process and drops every name the Anthropic
    client would read from the environment by itself (`guard.OTHER_ENV`: its sign-ins, its
    address and its headers). Call before anything reads the settings."""
    from core.config import get_settings
    from demo import guard

    os.environ.update(local_environment())
    for name in guard.OTHER_ENV:
        os.environ.pop(name, None)
    get_settings.cache_clear()


def make_database(settings: "Settings") -> bool:
    """`--local`: makes the demo's database when this computer's PostgreSQL has none. True when
    it made it. Only ever the name `contour_demo`, which the settings have passed."""
    import psycopg
    from psycopg import sql
    from psycopg.conninfo import make_conninfo

    from demo import guard

    conninfo = make_conninfo(
        host=settings.postgres_host,
        port=settings.postgres_port,
        user=settings.postgres_user,
        password=settings.postgres_password.get_secret_value(),
        dbname="postgres",
        connect_timeout=5,
    )
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT 1 FROM pg_database WHERE datname = %s", (guard.DATABASE,)
        ).fetchone()
        if found is not None:
            return False
        connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(guard.DATABASE)))
    return True


async def check_database() -> str:
    """Step 3: the look at the database, before any write or migration."""
    from core.db.engine import get_engine, get_sessionmaker
    from demo import guard

    try:
        async with get_sessionmaker()() as db:
            found = await guard.require_database(db)
    finally:
        await get_engine().dispose()
    if found.mark:
        return f"The database {found.name} carries the demo's mark."
    return f"The database {found.name} is new: no people and no mark."


async def mark_database() -> str:
    """Step 5: the mark, after the migration and before the first person."""
    from core.db.engine import get_engine, get_sessionmaker
    from demo import guard

    try:
        async with get_sessionmaker()() as db:
            wrote = await guard.write_mark(db, datetime.now(UTC))
            await db.commit()
    finally:
        await get_engine().dispose()
    return "Wrote the demo's mark." if wrote else "The demo's mark is there."


async def set_up_run_engine() -> str:
    """Step 6: the run engine's own tables, made now, outside any request.

    The run engine makes them the first time a run starts, and three of its steps build an
    index without locking the table. Such a build waits for every open transaction that still
    holds a view of the data. The request of a person who isn't an Admin holds one while it
    waits for the run to start (its access check has just read the Platform admin's name). So
    the build waited for the request and the request for the build: "Contour took too long to
    answer" on every try, and each stopped try left one index half built (PLAN-V39 T4-3).
    Nothing waits here: no request is open. On a database that has the tables this changes
    nothing. A reset empties them and keeps the library's list of steps done, so it never
    asks for them again."""
    from core.runs.checkpoint import PoolCheckpointer

    store = PoolCheckpointer()
    try:
        await store.get()
    finally:
        await store.close()
    return RUN_ENGINE_READY


async def local_admin() -> str:
    """`--local`, step 7: with no Admin yet, makes the laptop's Platform admin with a throwaway
    password and says it once. With one already there, changes nothing."""
    from core.auth import admin, users
    from core.db.engine import get_engine, get_sessionmaker
    from tests.e2e.serve import demo_password

    email, username, name = LOCAL_ADMIN
    try:
        async with get_sessionmaker()() as db:
            if await users.admin_exists(db):
                return "An Admin account is there already: sign in with its own password."
            password = demo_password()
            user = await admin.create_admin(
                db,
                email=email,
                username=username,
                name=name,
                password=password,
                now=datetime.now(UTC),
                role="platform_admin",
            )
    finally:
        await get_engine().dispose()
    # A throwaway password for this computer only, shown once and kept nowhere else.
    return f"Made the demo's Platform admin. Sign in as {user.username} with: {password}"


def describe(error: Exception) -> str:
    """A settings error in plain words: the setting names and what is wrong. Never a value."""
    from pydantic import ValidationError

    if not isinstance(error, ValidationError):
        return str(error)
    lines = [
        f"  - {'.'.join(str(part) for part in item['loc']) or 'settings'}: {item['msg']}"
        for item in error.errors(include_input=False, include_url=False)
    ]
    return "\n".join(["The demo's settings aren't valid:", *lines])


def run(*, local: bool, migrate_only: bool) -> int:
    from core import cli
    from core.config import get_settings
    from core.demo import DemoRefused
    from core.runtime import loop_factory
    from demo import block, guard

    def wait[T](work: Coroutine[Any, Any, T]) -> T:
        return asyncio.run(work, loop_factory=loop_factory())

    settings = get_settings()
    guard.require_settings(settings)  # 1. as the person gave them
    if local and not block.is_local(settings.postgres_host):
        raise DemoRefused(NOT_LOCAL)
    block.install(lookups=[settings.postgres_host])  # 2. from here on, nothing leaves
    if local and make_database(settings):
        say(f"Made the database {guard.DATABASE}.")
    say(wait(check_database()))  # 3. before any write or migration
    if migrate_only or settings.auto_migrate:
        cli.migrate()  # 4.
        say("The demo's database is up to date.")
    say(wait(mark_database()))  # 5. before the first person
    say(wait(set_up_run_engine()))  # 6. before anyone can start a run
    text, ok = wait(cli.first_admin())  # 7. from FIRST_ADMIN_*, when there is no Admin yet
    if text:
        say(text)
    if not ok:
        return 1
    if local:
        say(wait(local_admin()))
    if migrate_only:
        return 0

    os.environ.update(guard.RUNNER_ENV)  # 8. the demo's own values. None is a real key.
    get_settings.cache_clear()
    settings = get_settings()

    from demo import reset
    from demo.app import build_app

    now = datetime.now(UTC)
    for line in reset.at_start(now):  # 9.
        say(line)
    app = build_app(reset.today_of(now))  # 10. the same day as the samples: Melbourne's

    import uvicorn

    config = uvicorn.Config(
        app,
        host=settings.listen_host,
        port=settings.api_port,
        log_config=None,
        timeout_graceful_shutdown=cli.GRACEFUL_SHUTDOWN_SECONDS,
        **cli.uvicorn_options(settings),
    )
    say(f"The demo's backend is starting on port {settings.api_port} (made-up data only).")
    asyncio.run(uvicorn.Server(config).serve(), loop_factory=loop_factory())
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m demo.serve",
        description="The demo site's backend: made-up data, and no call to an outside service.",
    )
    parser.add_argument(
        "--local",
        action="store_true",
        help=(
            "For the laptop: blanks every key, uses a contour_demo database on this computer "
            "(made if missing), and makes a Platform admin with a throwaway password if none."
        ),
    )
    parser.add_argument(
        "--migrate-only",
        action="store_true",
        help=(
            "The checks, the migration, the mark, the run engine's tables and the first "
            "Platform admin. Then it stops."
        ),
    )
    args = parser.parse_args(argv)
    quiet_libraries()
    if args.local:
        use_local_settings()

    import psycopg
    from pydantic import ValidationError
    from sqlalchemy.exc import OperationalError

    from core.demo import DemoRefused
    from core.runs.checkpoint import CheckpointStoreError

    try:
        return run(local=args.local, migrate_only=args.migrate_only)
    except (DemoRefused, ValidationError) as error:
        say(describe(error))
        return 1
    except (OperationalError, psycopg.OperationalError):
        say(DATABASE_DOWN)
        return 1
    except CheckpointStoreError:
        say(RUN_ENGINE_FAILED)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
