"""Demo mode, as the rest of the backend sees it (PLAN-V39 choices 5 to 8).

The demo site is this backend with `DEMO_MODE=true`: made-up data, stand-ins for Claude, HubSpot
and Outlook, and no call to any outside service. Its own code (the runner, the start-up checks,
the block on outside hosts and the wiring of the stand-ins) is the `demo/` folder beside `core/`.
Live's image leaves that folder out, so live can't run the demo.

So nothing in `core` or `apps` imports `demo` at the top of a file. This module looks it up, and
only when demo mode is on. With `DEMO_MODE` off, nothing here runs.

What live's code asks:

- `check_settings`: a command other than the runner, in demo mode, runs the demo's own check of
  the settings first (no key or login of an outside service, and the demo's own database).
- `app_may_be_built`: `create_app()` in demo mode. Only the demo's runner may build the app, after
  its checks passed and its block on outside hosts is on, in this same process.
- `app_may_start`: the app's start-up in demo mode. It holds the stand-ins, and the block is on.
- `reset_hook`: the demo's reset, for the one route that calls it ("Reset now"). The demo's
  wiring puts the function on the app. On live there is none.

Every refusal is a `DemoRefused`, in plain words for the log and the terminal. It names a setting
and never its value.
"""

import importlib
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime
from types import ModuleType
from typing import Any, Final

from core.config import Settings

RUNNER: Final = "python -m demo.serve"
SERVE_WORDS: Final = (
    "DEMO_MODE is on, so `engine serve` won't start. The demo site is served only by its own "
    f"runner, which checks the settings and the database first: `{RUNNER}`."
)
MIGRATE_WORDS: Final = (
    "DEMO_MODE is on, so `engine migrate` won't run. The demo's runner checks the database "
    f"before it changes it: `{RUNNER} --migrate-only`."
)
IMPORT_WORDS: Final = (
    "DEMO_MODE is on, so `engine import-hubspot` won't run. The demo site holds made-up "
    "companies only: a HubSpot export is never loaded into it."
)
LEAD_FINDER_WORDS: Final = (
    "DEMO_MODE is on, so the Lead Finder's commands won't run. The demo site makes no call to "
    "an outside service, and its samples come from its own runner."
)
NO_FOLDER_WORDS: Final = (
    "DEMO_MODE is on, but this image has no demo/ folder: it is not the demo site's image. "
    "Remove DEMO_MODE."
)
# The `engine` commands that never run in demo mode, and why.
REFUSED_COMMANDS: Final[dict[str, str]] = {
    "serve": SERVE_WORDS,
    "migrate": MIGRATE_WORDS,
    "import-hubspot": IMPORT_WORDS,
}


class DemoRefused(RuntimeError):
    """Demo mode can't go on. The words are for the log and the terminal: plain, and never a
    setting's value."""


@dataclass(frozen=True)
class DemoResetDone:
    """What a reset of the demo's samples did (PLAN-V39 T2-3)."""

    finished_at: datetime  # UTC
    groups: int  # how many groups of samples were filled again


# The demo's reset, as its wiring puts it on the app (`app.state.demo_reset`).
type ResetHook = Callable[[], Awaitable[DemoResetDone]]


def _part(name: str) -> ModuleType:
    """One module of the demo's own folder, like `demo.guard`."""
    try:
        return importlib.import_module(f"demo.{name}")
    except ModuleNotFoundError as error:
        if error.name is None or not (error.name == "demo" or error.name.startswith("demo.")):
            raise  # the demo's code is there, and something it needs is not
        raise DemoRefused(NO_FOLDER_WORDS) from error


def check_settings(settings: Settings) -> None:
    """In demo mode: raises `DemoRefused` unless these settings are safe for the demo site."""
    if settings.demo_mode:
        _part("guard").require_settings(settings)


def command_refusal(settings: Settings, command: str) -> str | None:
    """In demo mode: why this `engine` command won't run, or None when it may."""
    if not settings.demo_mode:
        return None
    if command in REFUSED_COMMANDS:
        return REFUSED_COMMANDS[command]
    try:
        check_settings(settings)
    except DemoRefused as error:
        return str(error)
    return None


def app_may_be_built(settings: Settings) -> None:
    """In demo mode: raises `DemoRefused` unless the demo's runner is building the app now."""
    if settings.demo_mode:
        _part("guard").require_runner(settings)


def reset_hook(app: Any, settings: Settings) -> ResetHook | None:
    """The demo's reset, when this is the demo site and its wiring built this app. None on live,
    whatever the app holds: with `DEMO_MODE` off nothing here answers."""
    if not settings.demo_mode:
        return None
    hook: ResetHook | None = getattr(app.state, "demo_reset", None)
    return hook


def app_may_start(app: object, settings: Settings) -> None:
    """In demo mode, as the app starts: raises `DemoRefused` unless it holds the demo's stand-ins
    for Claude, HubSpot and Outlook, and the block on outside hosts is on."""
    if settings.demo_mode:
        _part("guard").require_wired(app)
