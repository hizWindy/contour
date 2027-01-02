"""The demo site's checks before it starts, and its mark (PLAN-V39 choice 7).

The demo refuses to start, in plain words that name the setting and never its value:

- **when a key or a login of an outside service is set.** The check reads the settings as the
  person gave them, before the runner sets anything of its own. On DigitalOcean a key left in the
  app's settings stops the start, so a mistake is seen and not hidden.
- **when its database isn't `contour_demo`.** The setting is checked first, and then the
  database itself is asked for its name.
- **when its database has people but no demo mark.** Live's database has people and no mark, so
  a demo pointed at it stops before it writes anything. A database with no people and no mark is
  new: after the migration it gets the mark, before the first person is made.

**The mark** is one row of `core.settings`, under a name the Settings page never reads or writes
(`MARK_KEY`). It needs no migration, and a reset of the samples leaves `core.settings` alone, so
the mark stays for the life of the database.

Each check is a plain function of the settings or of a database session, so a test can call it,
and so can a later step that deletes things: `require_mark` is the one to call first.

The runner's own state is here too: the app is built only while the runner says so, and only
after the settings and the database passed in this same process and the block on outside hosts is
on (`building`, `require_runner`). When the app starts it is checked once more: it holds its
stand-ins, and the block is still on (`require_wired`).
"""

import os
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Final

from pydantic import SecretStr
from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.config import Settings
from core.demo import RUNNER, DemoRefused
from core.prefs.models import Setting
from demo import block

# The demo's own database. The name is the first check, and the database is asked for it again.
DATABASE = "contour_demo"
# The mark: one row of `core.settings`. Not one of the Settings page's keys (a test checks this).
MARK_KEY: Final = "demo_site"
MARK_LOCK: Final = 3_939_001  # two starts at once decide one after the other

# Every key and login of an outside service, by setting: none may be set on the demo site.
KEYS: Final[tuple[str, ...]] = (
    "anthropic_api_key",  # Claude
    "hubspot_service_key",  # HubSpot
    "signalhire_api_key",  # Signal Hire, and what its callbacks are checked with
    "signalhire_callback_secret",
    "coresignal_api_key",  # Core Signal, and what its alerts are checked with
    "coresignal_alerts_secret",
    "abn_lookup_guid",  # ABN Lookup
    "email_api_key",  # the email service
    "gemini_api_key",  # Gemini (live voice), and its Google Cloud project and region
    "live_voice_project",
    "live_voice_location",
    "ms_tenant_id",  # Microsoft (Calendar), and what locks its saved tokens
    "ms_client_id",
    "ms_client_secret",
    "calendar_token_key",
    "property_daily_username",  # the tools' logins
    "property_daily_password",
    "arealytics_username",
    "arealytics_password",
)
# What the Anthropic client reads from the environment by itself, past the settings: every way
# it can sign in without the key, another address to send its requests to, and headers to add to
# each one. None may be set either. The list is the installed client's own (its credential names
# and what its constructor reads), and a test reads its source, so a new name can't be missed.
# The client also signs in from an `ant` login saved on the computer. No name here covers that:
# in demo mode no client is ever made (`core.claude.client.AnthropicClaude`), so nothing reads it.
OTHER_ENV: Final[tuple[str, ...]] = (
    "ANTHROPIC_AUTH_TOKEN",  # a sign-in token
    "ANTHROPIC_BASE_URL",  # another address for its requests
    "ANTHROPIC_PROFILE",  # a saved login, by name
    "ANTHROPIC_CONFIG_DIR",  # and the folder the saved logins are read from
    "ANTHROPIC_IDENTITY_TOKEN",  # a sign-in through another service's token, and its parts
    "ANTHROPIC_IDENTITY_TOKEN_FILE",
    "ANTHROPIC_FEDERATION_RULE_ID",
    "ANTHROPIC_ORGANIZATION_ID",
    "ANTHROPIC_SERVICE_ACCOUNT_ID",
    "ANTHROPIC_WORKSPACE_ID",
    "ANTHROPIC_SCOPE",
    "ANTHROPIC_CUSTOM_HEADERS",  # headers added to every request, which can carry a login
    "ANTHROPIC_WEBHOOK_SIGNING_KEY",  # a secret, though not a login
)
# Calendar's values as the runner sets them itself once the checks passed: made up, so the
# Calendar tab works against the stand-in for Microsoft. The same as the fake backend's.
CALENDAR: Final[dict[str, str]] = {
    "ms_tenant_id": "11111111-2222-3333-4444-555555555555",
    "ms_client_id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    "ms_client_secret": "made-up-client-secret",
    "calendar_token_key": "made-up-key-that-locks-the-saved-tokens-0123456789",
}
# The features the demo starts with on (PLAN-V39 T4-3): each has samples to show, a stand-in
# that answers it, or both. On live each starts off. They are the demo's starting values, not
# saved rows: the Platform admin's change on the Settings page is saved over one and stays
# through a reset, and "back to the default" there gives on again.
FEATURES_ON: Final[tuple[str, ...]] = (
    "WHY_NOW_ENABLED",  # the made-up Claude writes it, and the sample leads have it
    "DEAL_REVIEW_ENABLED",  # the made-up Claude writes a review
    "CALL_NOTES_ENABLED",  # Call logs: a call is logged by hand and sent to the stand-in
    "MEETING_FORMS_ENABLED",  # pre-reads: the demo's own stand-in drafts one (`demo/claude.py`)
    "PREP_ENABLED",  # call prep: the demo's own stand-in writes the script
    "AI_WEEKLY_REPORT_ENABLED",  # samples, and the demo's own stand-in drafts one
    "AI_WEEKLY_FILL_ENABLED",  # each weekday's lines in it, from the same stand-in
    "AI_TEAM_SUMMARY_ENABLED",  # a sample, and the same stand-in sums up the sent ones
    "AI_FIRST_CALLS_ENABLED",  # samples only: its job is held back (`demo/jobs.py`)
    "AI_WHAT_CHANGED_ENABLED",  # samples, and Reporting's own stand-in
    "AI_LEADS_WORKED_ENABLED",  # samples, and Reporting's own stand-in
    "AI_CALL_TIPS_ENABLED",  # samples, and the demo's own stand-in writes them (PLAN-V41 T3-8)
    "AI_DAY_PLAN_ENABLED",  # a sample, and the demo's own stand-in makes one (PLAN-V41 T3-5)
    "AI_PROMISES_ENABLED",  # samples, and the demo's own stand-in reads a note (PLAN-V41 T3-3)
    "AI_WEEK_SUMMARY_ENABLED",  # a sample, and the demo's own stand-in writes one (PLAN-V41 T2-6)
    "AI_THANK_YOU_ENABLED",  # a sample, and the demo's own stand-in writes one (PLAN-V41 T3-4)
)
# What the runner sets in its own process after the checks passed. Nothing here is a real key.
RUNNER_ENV: Final[dict[str, str]] = {
    **{name.upper(): value for name, value in CALENDAR.items()},
    "EMAIL_PROVIDER": "log",  # emails are written to the log, never sent
    "HUBSPOT_WRITE_ENABLED": "true",  # writes go to the stand-in for HubSpot only
    "HUBSPOT_SYNC_MAX_AGE_HOURS": "0",  # no sync at the start
    "AI_ASK_NUMBERS_ENABLED": "true",  # Ask your numbers, answered by the stand-in for Claude
    **dict.fromkeys(FEATURES_ON, "true"),
}

HEADING: Final = "The demo site can't start:"
NOT_THE_RUNNER: Final = (
    "DEMO_MODE is on, and only the demo's own runner may build the app, after its checks "
    f"passed: `{RUNNER}`."
)
NOT_CHECKED: Final = (
    "The demo's app can't be built yet: the settings and the database haven't passed the "
    "demo's checks in this process."
)
NOT_MIGRATED: Final = (
    "The demo's database has no tables yet. Run the step that makes them first: "
    f"`{RUNNER} --migrate-only`."
)
NO_BLOCK: Final = (
    "The demo's app can't be built or started: its block on outside hosts isn't on in this process."
)
NOT_WIRED: Final = (
    "The demo's app can't start: it doesn't hold its stand-ins for Claude, HubSpot and Outlook."
)
OTHER_LOOP: Final = (
    "The demo's app can't start on this event loop: only asyncio's selector loop connects "
    "where the demo's block on outside hosts can see."
)
# What the runner's wiring puts on the app (`demo.app`, from the fake backend's `wire_fakes`).
STAND_INS: Final = (
    "claude_provider",
    "report_claude_provider",
    "prep_runner",  # call prep and the pre-read, on the demo's own stand-in for Claude
    "meeting_form_runner",  # (`demo/claude.py`): live's would look for a key
    "hubspot_provider",
    "outlook",
    "hubspot_syncs",  # a sync that changes nothing (`demo/hubspot.py`)
    "meetings_refresher",  # and a meetings read that never reads
    "job_hold",  # the schedule jobs the demo holds back (`demo/jobs.py`)
    "demo_reset",  # "Reset now" and the night's reset (`demo/reset.py`)
    "demo_hidden",  # which projects Settings → Demo hides (`demo/switches.py`)
)


def env_name(setting: str) -> str:
    """A setting as the person writes it, like ANTHROPIC_API_KEY."""
    return setting.upper()


def _given(value: Any) -> str:
    """A setting's value as text, blank when it isn't set. Only ever compared, never shown."""
    if value is None:
        return ""
    if isinstance(value, SecretStr):
        return value.get_secret_value().strip()
    return str(value).strip()


def settings_problems(settings: Settings, *, runner: bool = False) -> list[str]:
    """What stops the demo in these settings, one plain sentence each. Empty when they are safe.

    `runner` is for the check when the app is built: by then the runner has set Calendar's
    made-up values itself (`CALENDAR`), so those exact values pass. Anything else doesn't.
    """
    if not settings.demo_mode:
        return [
            "DEMO_MODE isn't true, so this isn't the demo site. Set it only in the demo app's "
            "own settings, and never on live."
        ]
    problems: list[str] = []
    for name in KEYS:
        given = _given(getattr(settings, name))
        if not given or (runner and given == CALENDAR.get(name)):
            continue
        problems.append(
            f"{env_name(name)} is set. The demo site never holds a key or a login of an "
            "outside service: remove it."
        )
    if settings.email_provider != "log":
        problems.append(
            "EMAIL_PROVIDER must be log, or not set: the demo site sends no email. It writes "
            "each one to its log instead."
        )
    if settings.live_voice_service != "gemini_api":
        problems.append(
            "LIVE_VOICE_SERVICE is set to Google Cloud's service, which signs in with the "
            "server's own Google login: remove it."
        )
    if settings.postgres_db != DATABASE:
        problems.append(
            f"POSTGRES_DB isn't {DATABASE}. The demo site only runs on its own database, "
            f"named {DATABASE}."
        )
    return problems


def environment_problems(environ: Mapping[str, str]) -> list[str]:
    """What stops the demo in the environment itself: a name in `OTHER_ENV` that is set."""
    return [
        f"{name} is set. The demo site never holds a key or a login of an outside service: "
        "remove it."
        for name in OTHER_ENV
        if environ.get(name, "").strip()
    ]


def refusal(problems: list[str]) -> DemoRefused:
    return DemoRefused("\n".join([HEADING, *(f"  - {problem}" for problem in problems)]))


def require_settings(settings: Settings, environ: Mapping[str, str] | None = None) -> None:
    """Raises `DemoRefused`, naming every problem at once, unless the settings as the person
    gave them are safe for the demo site. `environ` is this process's environment (for a test:
    its own)."""
    problems = [
        *settings_problems(settings),
        *environment_problems(os.environ if environ is None else environ),
    ]
    if problems:
        raise refusal(problems)
    _runner.settings_passed = True


# --- The database ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Found:
    """What a look at the database showed. Nothing was written."""

    name: str  # the database's own name, as it gives it
    people: bool  # `core.users` has a row
    mark: bool  # the demo's mark is there
    tables: bool = True  # the two tables looked at are there: the migrations have run

    @property
    def new(self) -> bool:
        """No people and no mark: the demo may make it its own."""
        return not self.people and not self.mark


async def look(session: AsyncSession) -> Found:
    """Reads the database's name, whether it has people, and whether it has the mark. It works
    on a database with no tables yet, and it never writes."""
    row = (
        await session.execute(
            text(
                "select current_database(), to_regclass('core.users') is not null, "
                "to_regclass('core.settings') is not null"
            )
        )
    ).one()
    name, users_table, settings_table = str(row[0]), bool(row[1]), bool(row[2])
    people = users_table and bool(
        await session.scalar(text("select exists (select 1 from core.users)"))
    )
    mark = settings_table and bool(
        await session.scalar(
            text("select exists (select 1 from core.settings where key = :key)"),
            {"key": MARK_KEY},
        )
    )
    return Found(name=name, people=people, mark=mark, tables=users_table and settings_table)


def database_problem(found: Found) -> str | None:
    """Why the demo may not use this database, in one plain sentence, or None when it may."""
    if found.name != DATABASE:
        return (
            f"The database it reached isn't named {DATABASE}. The demo site only runs on its "
            "own database. Nothing was changed."
        )
    if found.people and not found.mark:
        return (
            f"The database {DATABASE} has people in it but no demo mark, so it wasn't made by "
            "the demo site. The demo won't touch it. Nothing was changed."
        )
    return None


async def require_database(session: AsyncSession) -> Found:
    """Before any write or migration: raises `DemoRefused` unless this is the demo's own
    database, new or marked. Returns what it found (`.new` says a mark is still to be written)."""
    found = await look(session)
    problem = database_problem(found)
    if problem is not None:
        raise refusal([problem])
    return found


async def write_mark(session: AsyncSession, now: datetime) -> bool:
    """After the migration, and before the first person is made: writes the mark on a new
    database. True when this call wrote it, False when it was there already. It looks again
    first, under a lock, and refuses a database that has people and no mark. The caller commits.
    """
    await session.execute(text("select pg_advisory_xact_lock(:lock)"), {"lock": MARK_LOCK})
    found = await require_database(session)
    if not found.tables:
        raise DemoRefused(NOT_MIGRATED)
    if not found.mark:
        await session.execute(
            insert(Setting)
            .values(key=MARK_KEY, value={"site": "demo", "marked_at": now.isoformat()})
            .on_conflict_do_nothing(index_elements=[Setting.key])
        )
    _runner.database_passed = True
    return not found.mark


async def require_mark(session: AsyncSession, settings: Settings) -> None:
    """For a step that deletes or rewrites data, like the reset of the samples: call this first,
    in the same session. Raises `DemoRefused` unless demo mode is on, the database this session
    reached is the demo's own, and it carries the mark."""
    if not settings.demo_mode:
        raise DemoRefused("This only runs on the demo site, and DEMO_MODE is off. Nothing changed.")
    found = await look(session)
    problem = database_problem(found)
    if problem is None and not found.mark:
        problem = f"The database {DATABASE} has no demo mark. Nothing was changed."
    if problem is not None:
        raise DemoRefused(problem)


# --- The runner --------------------------------------------------------------------------------


@dataclass
class _Runner:
    """What the demo's runner has done in this process."""

    settings_passed: bool = False  # `require_settings` passed
    database_passed: bool = False  # `write_mark` found or wrote the mark
    building: bool = False  # the runner is building the app right now


_runner = _Runner()


@contextmanager
def building() -> Iterator[None]:
    """The runner builds the app inside this. Refused until the settings and the database have
    passed the checks in this process."""
    if not (_runner.settings_passed and _runner.database_passed):
        raise DemoRefused(NOT_CHECKED)
    _runner.building = True
    try:
        yield
    finally:
        _runner.building = False


def require_runner(settings: Settings) -> None:
    """`create_app()` in demo mode (through `core.demo`): raises `DemoRefused` unless the demo's
    runner is building the app now, the block on outside hosts is on, and the settings are still
    safe."""
    if not _runner.building:
        raise DemoRefused(NOT_THE_RUNNER)
    if not block.installed():
        raise DemoRefused(NO_BLOCK)
    problems = [*settings_problems(settings, runner=True), *environment_problems(os.environ)]
    if problems:
        raise refusal(problems)


def require_wired(app: Any) -> None:
    """The app's start-up in demo mode (through `core.demo`): raises `DemoRefused` unless the app
    holds every stand-in, the block on outside hosts is on, and the loop is one it can watch."""
    if not block.installed():
        raise DemoRefused(NO_BLOCK)
    if not block.watched_loop():
        raise DemoRefused(OTHER_LOOP)
    if any(getattr(app.state, name, None) is None for name in STAND_INS):
        raise DemoRefused(NOT_WIRED)


def forget_runner() -> None:
    """Back to a process where nothing has passed. For the tests."""
    _runner.settings_passed = _runner.database_passed = _runner.building = False
