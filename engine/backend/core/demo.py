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
- **The projects shown now** (choices 10 and 11): Settings → Demo has one switch for each project
  in the menu (`PROJECTS`, in the menu's order). Off hides the project for everyone, the Platform
  admin too: its routes answer as a project this backend doesn't run, and no other page lists its
  things. `hidden_in` reads the switches from the settings, and nothing else reads one.
  `remember_hidden` keeps the answer on the app, at the start and after each save, so a request
  costs no read of the database. A person's request then asks `shown_apps` (the loaded projects
  it may show), `shows` (one project by its id) or `route_hidden` (the routes' guard). The jobs
  never ask: they keep every project, and so does anything one project needs from another to do
  its own work. On live nothing is ever hidden: the answers are as if this weren't here.

Every refusal is a `DemoRefused`, in plain words for the log and the terminal. It names a setting
and never its value.
"""

import importlib
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import datetime, time
from types import ModuleType
from typing import Any, Final, Protocol

from core.config import DEMO_SWITCH_PREFIX, Settings, get_settings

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


@dataclass(frozen=True)
class DemoNight:
    """When the demo's samples reset by themselves (PLAN-V39 choice 12), as its wiring puts it
    on the app (`app.state.demo_night`), so Settings → Demo never writes a time of its own."""

    at: time  # the time of day, like 3:00 am
    zone: str  # whose clock that is, like "Australia/Melbourne"
    next: Callable[[datetime], datetime]  # the next one after this moment, in UTC


@dataclass(frozen=True)
class DemoProject:
    """One project of the menu, as Settings → Demo lists it (PLAN-V39 choice 10)."""

    id: str  # its switch is `demo_show_<id>`, and the website gets this id when it is hidden
    label: str  # the menu's name for it
    app: str  # the backend project that holds it
    # When two share one backend project: the start of this one's routes, after the project's own
    # prefix. Empty: every route of the backend project that no other one names.
    paths: tuple[str, ...] = ()
    note: str = ""  # one more sentence for its switch's words
    pages: tuple[str, ...] = ()  # the start of each of its pages on the website, like "/ops"


# In the menu's order (the website's `MODULES`). Research and Deals go with Companies. The
# Assistant is its own project in the menu, and its pages (Today, Tasks, Meetings, Call logs and
# the weekly report) are routes of the Companies backend project, so it is told apart by path.
PROJECTS: Final[tuple[DemoProject, ...]] = (
    DemoProject("dashboards", "Reporting", "dashboards", pages=("/reporting", "/dashboards")),
    DemoProject(
        "companies",
        "Companies",
        "companies",
        note="Research and Deals go with it.",
        pages=("/companies", "/research", "/deals"),
    ),
    DemoProject(
        "assistant",
        "Assistant",
        "companies",
        paths=(
            "/assistant",
            "/meetings",
            "/call-notes",
            "/weekly-reports",
            "/try-again",
            "/call-tips",
            "/day-plan",
            "/promises",
            "/week-summary",
        ),
        pages=("/assistant",),
    ),
    DemoProject(
        "strategy_meeting", "Strategy meeting", "strategy_meeting", pages=("/strategy-meeting",)
    ),
    DemoProject("calendar", "Calendar", "calendar", pages=("/calendar",)),
    DemoProject(
        "lead_finder",
        "Lead Finder",
        "lead_finder",
        pages=("/start", "/runs", "/results", "/leads", "/rules", "/test-set"),
    ),
    DemoProject("ops", "Ops", "ops", pages=("/ops",)),
    DemoProject("finance", "Finance", "finance", pages=("/finance",)),
)
# Routes that two projects of one backend project both need: open while either shows. Companies'
# search finds the company for a call log, and the team list fills a pre-read's "send to".
SHARED_PATHS: Final[dict[str, tuple[str, ...]]] = {"companies": ("/search", "/team")}
NOTHING_HIDDEN: Final[frozenset[str]] = frozenset()


def switch_of(project: str) -> str:
    """The setting that shows or hides this project, like `demo_show_ops`."""
    return f"{DEMO_SWITCH_PREFIX}{project}"


def hidden_in(settings: Settings) -> frozenset[str]:
    """The projects switched off in Settings → Demo, by id. The one place a switch is read.
    Nothing unless this is the demo site."""
    if not settings.demo_mode:
        return NOTHING_HIDDEN
    return frozenset(
        project.id for project in PROJECTS if getattr(settings, switch_of(project.id)) is False
    )


def remember_hidden(app: Any, settings: Settings) -> frozenset[str]:
    """Keeps which projects are hidden on the app, for its requests: at the start, and after each
    save of the settings. `settings` are the ones in use (the saved switches on top of the
    server's). Nothing on live."""
    hidden = hidden_in(settings)
    if settings.demo_mode:
        app.state.demo_hidden = hidden
    return hidden


def hidden_now(app: Any) -> frozenset[str]:
    """The projects hidden now, by id. Always none on live, whatever the app holds."""
    if not get_settings().demo_mode:
        return NOTHING_HIDDEN
    found = getattr(app.state, "demo_hidden", NOTHING_HIDDEN)
    return found if isinstance(found, frozenset) else NOTHING_HIDDEN


def hidden_list(app: Any) -> list[str]:
    """The projects hidden now, by id, in the menu's order: what sign-in tells the website."""
    hidden = hidden_now(app)
    return [project.id for project in PROJECTS if project.id in hidden]


def shows(app: Any, project: str) -> bool:
    """Whether the demo shows this project now (its id, like "assistant"). Always on live."""
    return project not in hidden_now(app)


def app_hidden(app: Any, name: str) -> bool:
    """Whether a whole backend project is hidden now: every project of the menu it holds is
    switched off. One with no switch is never hidden."""
    hidden = hidden_now(app)
    if not hidden:
        return False
    held = [project.id for project in PROJECTS if project.app == name]
    return bool(held) and all(project in hidden for project in held)


def shown_apps(app: Any) -> Sequence[Any]:
    """The loaded projects (`AppSpec`s) a person's request may show: all of them, less each
    backend project that is hidden now. On live, and with nothing hidden, the app's own list.
    For what a person looks at only: a job, or one project using another to do its own work,
    reads the app's list itself."""
    specs: Sequence[Any] = getattr(app.state, "apps", ())
    if not hidden_now(app):
        return specs
    return [spec for spec in specs if not app_hidden(app, spec.name)]


def _under(path: str, start: str) -> bool:
    return path == start or path.startswith(f"{start}/")


def route_hidden(app: Any, name: str, path: str) -> bool:
    """Whether a route of the backend project `name` is hidden now. `path` is the request's path
    after the project's own prefix, like "/meetings/12". Where two projects of the menu share the
    backend project, the path says whose route it is."""
    hidden = hidden_now(app)
    if not hidden:
        return False
    held = [project for project in PROJECTS if project.app == name]
    off = [project for project in held if project.id in hidden]
    if not off:
        return False
    if len(off) == len(held):
        return True
    if any(_under(path, start) for start in SHARED_PATHS.get(name, ())):
        return False
    for project in held:
        if any(_under(path, start) for start in project.paths):
            return project.id in hidden
    return any(not project.paths for project in off)


def no_stand_in(words: str, demo_words: str) -> str:
    """What an AI feature says when it can't reach Claude. On live, its own words (`words`),
    which send the person to an admin. On the demo site, `demo_words`: the feature has no
    stand-in there, so it says plainly that it isn't part of the demo, and never speaks of a key
    or of an admin's check (PLAN-V39 T3-2)."""
    return demo_words if get_settings().demo_mode else words


class Linked(Protocol):
    """Anything that leads to a page of the website: a Today item, an AI task, a shared job."""

    @property
    def link(self) -> str | None: ...


def link_hidden(app: Any, link: str | None) -> bool:
    """Whether a page of the website, like "/assistant/weekly-report?week=3", belongs to a
    project hidden now. For the lists one project fills with links into another."""
    hidden = hidden_now(app)
    if not hidden or not link:
        return False
    path = link.partition("?")[0].partition("#")[0]
    return any(
        _under(path, start)
        for project in PROJECTS
        if project.id in hidden
        for start in project.pages
    )


def shown_links[T: Linked](app: Any, items: list[T]) -> list[T]:
    """The items less each that leads into a project hidden now. On live, and with nothing
    hidden, the same list."""
    if not hidden_now(app):
        return items
    return [item for item in items if not link_hidden(app, item.link)]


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


def night(app: Any, settings: Settings) -> DemoNight | None:
    """When the demo resets each night, where this is the demo site and its wiring built this
    app. None on live."""
    if not settings.demo_mode:
        return None
    found = getattr(app.state, "demo_night", None)
    return found if isinstance(found, DemoNight) else None


def app_may_start(app: object, settings: Settings) -> None:
    """In demo mode, as the app starts: raises `DemoRefused` unless it holds the demo's stand-ins
    for Claude, HubSpot and Outlook, and the block on outside hosts is on."""
    if settings.demo_mode:
        _part("guard").require_wired(app)
