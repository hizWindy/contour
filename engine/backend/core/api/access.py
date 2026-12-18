"""Who may use which project and tick (`features`) and whether they may make changes (PLAN-V19).

- `PlatformAdminDep` (in `core.api.signin`): Admin settings, settings switches, People, owners,
  HubSpot import/writes/profiles, Sources, Schedule edits, Test set, Round edits.
- `AdminDep` (in `core.api.signin`): Platform admin or Admin (team call notes and script style).
- `need(*features, write=False)`: guards every feature route. If `write=True`, a Viewer gets 403
  `viewer_read_only`; anyone missing every listed feature gets 403 `feature_not_allowed` naming
  the primary feature and the Platform admin's name.
- `require_app(name)`: guards a whole project router so no route inside it can open to someone
  with no tick for that project. Research and Deals (PLAN-V29) are Companies' ticks, so they pass
  this guard; each of their routes still names its own tick with `need`, like every other
  Companies route: `need("companies.research")` to read a report and
  `need("companies.research", write=True)` to start one, so a Viewer reads but never starts.
- `AppAccessDep`: for core routes shared across projects (`/runs`, `/searches`). Its basic tick
  for Companies stays `companies.companies`: Research or Deals alone don't open those lists. The
  Dashboards (PLAN-V30) have no runs and no searches, so their ticks never open those lists.
- A project whose ticks are each one of its parts, like the Dashboards' modules, is refused by its
  own name ("You don't have access to Reporting."), never by its first part's.
- **A project with an open page** (PLAN-V35 choice 4, `AppSpec.open_to_all`), like Finance's "My
  claims": anyone signed in may reach its router (`open_app`, in place of `require_app`), and each
  of its routes then names its own guard: `open_page()` for a route anyone signed in may call, a
  Viewer too, or `need(...)` for one behind a tick. The backend won't start while one of its routes
  names neither (`check_open_projects`), so a route can't open to everyone by being forgotten.
- **Finance, Ops and Calendar** (PLAN-V35 T1-1) have their titles and ticks here before their
  folders exist. A project that isn't loaded has no routes, and its ticks open nothing.
- **The Strategy meeting** (PLAN-V38 choice 2) is refused by its own name too. Either of its two
  ticks opens its pages; its routes name `need("strategy_meeting.join", "strategy_meeting.run")`
  to read, and a change names its own tick with `write=True`, so a Viewer reads and never changes.
- **On the demo site** (PLAN-V39 choice 11) a project switched off in Settings → Demo answers as a
  project this backend doesn't run: `shown_app` is each project router's first guard, a 404 "Not
  Found" for everyone, the Platform admin too, before any tick is looked at. `AppAccess` leaves a
  hidden project out of the shared lists (`/runs`, `/searches`) for an Admin too, and answers 404
  for one of its runs. On live nothing is ever hidden, and none of this changes an answer.
"""

from collections.abc import Awaitable, Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Annotated, Any, Final

from fastapi import Depends, FastAPI, HTTPException, Request, WebSocketException
from starlette.requests import HTTPConnection

from core import demo
from core.api.deps import SessionDep
from core.api.errors import Problem
from core.api.routes import api_route_dependants
from core.api.signin import AuthSettingsDep, NowDep, maybe_auth
from core.auth import users
from core.auth.features import (
    APP_FEATURES,
    Feature,
    effective_features,
    feature_app,
    feature_label,
    is_admin,
    is_platform_admin,
    is_viewer,
)
from core.auth.sessions import AuthContext

APP_TITLES = {
    "lead_finder": "Lead Finder",
    "companies": "Relationships",
    "strategy_meeting": "Strategy meeting",  # PLAN-V38 choice 1
    "dashboards": "Reporting",  # PLAN-V31 choice 22: the name people see
    "finance": "Finance",  # PLAN-V35 choice 9: the tabs are Finance, Ops and Calendar
    "ops": "Ops",
    "calendar": "Calendar",
}

# Which tick grants basic project access via `AppAccessDep` (`run` / `search`). The Dashboards
# have no runs or searches: none of their ticks opens those lists (PLAN-V30). Nor have Finance,
# Ops and Calendar (PLAN-V35), or the Strategy meeting (PLAN-V38).
APP_DEFAULT_FEATURES: dict[str, tuple[Feature, ...]] = {
    "lead_finder": ("lead_finder.results",),
    "companies": ("companies.companies",),
    "strategy_meeting": (),
    "dashboards": (),
    "finance": (),
    "ops": (),
    "calendar": (),
}

# Projects refused by their own name: each tick opens one part, so naming the first part would
# send someone to ask for the wrong one (PLAN-V30: the Dashboards' modules). Finance, Ops and
# Calendar (PLAN-V35) too: their ticks' labels say what a person may do ("See and update jobs"),
# so "You don't have access to Ops." reads right where the tick's own label wouldn't. The
# Strategy meeting (PLAN-V38 choice 2) too: "You don't have access to Strategy meeting."
REFUSED_BY_NAME: frozenset[str] = frozenset(
    {"strategy_meeting", "dashboards", "finance", "ops", "calendar"}
)


def feature_not_allowed(feature: str, platform_admin_name: str | None = None) -> Problem:
    asker = platform_admin_name or "the Platform admin"
    label = feature_label(feature)
    return Problem(
        403,
        "Not open to you",
        f"You don't have access to {label}. Ask {asker} to turn it on.",
        code="feature_not_allowed",
    )


def viewer_read_only(platform_admin_name: str | None = None) -> Problem:
    asker = platform_admin_name or "the Platform admin"
    return Problem(
        403,
        "View only",
        f"Viewers can look but not change things. Ask {asker} if you need more.",
        code="viewer_read_only",
    )


def platform_admin_only() -> Problem:
    return Problem(
        403,
        "Platform admin only",
        "Only the Platform admin can open Admin settings.",
        code="platform_admin_only",
    )


def deleted_items_admin_only() -> Problem:
    """Show deleted (PLAN-V34): only an Admin sees the recycle bin."""
    return Problem(403, "Admins only", "Only an Admin can see deleted items.", code="admin_only")


def check_include_deleted(auth: AuthContext | None, include_deleted: bool) -> None:
    """Refuses `include_deleted` to anyone but an Admin or the Platform admin. With sign-in off
    it is open, as every list is."""
    if include_deleted and auth is not None and not is_admin(auth.user.role):
        raise deleted_items_admin_only()


def not_allowed(app: str, platform_admin_name: str | None = None) -> Problem:
    default = APP_FEATURES.get(app)
    if default and app not in REFUSED_BY_NAME:
        return feature_not_allowed(default[0], platform_admin_name)
    asker = platform_admin_name or "the Platform admin"
    title = APP_TITLES.get(app, app.replace("_", " "))
    return Problem(
        403,
        "Not open to you",
        f"You don't have access to {title}. Ask {asker} to turn it on.",
        code="feature_not_allowed",
    )


def can_feature(auth: AuthContext | None, feature: str) -> bool:
    """True when sign-in is off, Admin/Platform admin, or the user has this feature tick."""
    if auth is None:
        return True
    user = auth.user
    if is_admin(user.role):
        return True
    return feature in effective_features(user.role, user.features)


def can_use(auth: AuthContext | None, app: str) -> bool:
    """True when this person may open any feature of `app`."""
    if auth is None:
        return True
    user = auth.user
    if is_admin(user.role):
        return True
    owned = effective_features(user.role, user.features)
    return any(feature_app(f) == app for f in owned)


async def signed_in(
    request: HTTPConnection, db: SessionDep, settings: AuthSettingsDep, now: NowDep
) -> AuthContext | None:
    """Who is signed in, where sign-in is required. None when sign-in is off. A request or a
    WebSocket (PLAN-V28), so `require_app` guards a project's sockets too."""
    if not settings.auth_required:
        return None
    return await maybe_auth(request, db, settings, now)


SignedInDep = Annotated[AuthContext | None, Depends(signed_in)]


_GUARD_ATTR = "_contour_guard"


def not_here(connection: HTTPConnection | None = None) -> Exception:
    """What a route of a project this backend doesn't run answers: a plain 404 "Not Found", as a
    path with no route does. A socket is refused as one with no route is."""
    if connection is not None and connection.scope["type"] == "websocket":
        return WebSocketException(code=1008)
    return HTTPException(status_code=404)


def shown_app(app: str, prefix: str | None = None) -> Callable[..., Awaitable[None]]:
    """Router-level guard of the demo site's switches (PLAN-V39 choice 11), before every other
    guard of the project: a project switched off in Settings → Demo answers as a project this
    backend doesn't run, whoever asks. `prefix` is where the project's routes start, like
    "/api/v1/companies": what comes after it says whose route it is where two projects of the
    menu share one backend project (Companies and the Assistant). With none, the whole backend
    project decides. On live nothing is hidden, and this does nothing."""

    async def check(request: HTTPConnection) -> None:
        if prefix is None:
            gone = demo.app_hidden(request.app, app)
        else:
            # The path as the router matched it (the address's own text could cut it short).
            rest = str(request.scope.get("path", "")).partition(prefix)[2]
            gone = demo.route_hidden(request.app, app, rest)
        if gone:
            raise not_here(request)

    check.__name__ = f"shown_{app}"
    return check


def require_app(app: str) -> Callable[..., Awaitable[None]]:
    """Router-level guard: refuses someone who has no tick in `app`."""

    async def check(auth: SignedInDep, db: SessionDep) -> None:
        if not can_use(auth, app):
            raise not_allowed(app, await users.platform_admin_name(db))

    setattr(check, _GUARD_ATTR, ("app", app))
    check.__name__ = f"require_{app}"
    return check


def open_app(app: str) -> Callable[..., Awaitable[None]]:
    """Router-level guard of a project with an open page (`AppSpec.open_to_all`, PLAN-V35 choice
    4): it asks for a session where sign-in is on, and nothing more. It is not a route's guard:
    each route of the project names its own, `open_page()` or `need(...)`
    (`check_open_projects`)."""

    async def check(auth: SignedInDep) -> None:
        return None

    setattr(check, _GUARD_ATTR, ("open_app", app))
    check.__name__ = f"open_{app}"
    return check


def open_page() -> Callable[..., Awaitable[None]]:
    """Route guard for a page with no tick (PLAN-V35 choice 4), like Finance's "My claims":
    anyone signed in may call the route, a Viewer too, to read and to change. So the route itself
    must keep to the person's own rows (their own claims), and anything more needs `need(...)`.
    Only a project with `AppSpec.open_to_all` can use it: every other project's router refuses
    someone with none of its ticks first (`require_app`)."""

    async def check(auth: SignedInDep) -> None:
        return None

    setattr(check, _GUARD_ATTR, ("open",))
    check.__name__ = "open_page"
    return check


def guards_of(dependant: Any) -> list[tuple[Any, ...]]:
    """The guards a route names, its routers' included: the marks `need`, `require_app`,
    `open_page` and the role guards leave on their checks."""
    found: list[tuple[Any, ...]] = []

    def walk(dep: Any) -> None:
        mark = getattr(dep.call, _GUARD_ATTR, None)
        if mark is not None:
            found.append(mark)
        for sub in dep.dependencies:
            walk(sub)

    walk(dependant)
    return found


# The marks that decide who may call a route. `open_app` (the project's own door, open to all)
# and `app_access` (a helper a route may or may not ask) decide nothing by themselves.
_OWN_GUARDS: Final = frozenset({"open", "feature", "role", "app"})


def check_open_projects(app: FastAPI) -> None:
    """The backend won't start while a route of a project with an open page names no guard of its
    own (PLAN-V35 choice 4): `open_page()` says anyone signed in may call it, `need(...)` names
    its tick, and a role guard its role. Without this, a route left bare in such a project would
    be open to everyone signed in."""
    bare: list[str] = []
    for path, methods, dependant in api_route_dependants(app):
        kinds = {mark[0] for mark in guards_of(dependant)}
        if "open_app" in kinds and not kinds & _OWN_GUARDS:
            bare.append(f"{'/'.join(sorted(methods)) or 'WS'} {path}")
    if bare:
        raise RuntimeError(
            "A project with an open page must name a guard on every route, open_page() or "
            f"need(...): {', '.join(bare)}"
        )


def need(*features: Feature, write: bool = False) -> Callable[..., Awaitable[None]]:
    """Route guard checking feature tick(s) and rejecting Viewer mutations (`viewer_read_only`)."""
    if not features:
        raise ValueError("need() requires at least one feature")
    primary = features[0]

    async def check(auth: SignedInDep, db: SessionDep) -> None:
        if auth is None:
            return
        if write and is_viewer(auth.user.role):
            raise viewer_read_only(await users.platform_admin_name(db))
        if not any(can_feature(auth, feature) for feature in features):
            raise feature_not_allowed(primary, await users.platform_admin_name(db))

    setattr(check, _GUARD_ATTR, ("feature", features, write))
    check.__name__ = f"need_{primary.replace('.', '_')}"
    return check


@dataclass(frozen=True)
class AppAccess:
    auth: AuthContext | None
    every: tuple[str, ...]  # the loaded projects, less the ones the demo site hides now
    platform_admin_name: str | None = None
    # The loaded projects hidden on the demo site now (PLAN-V39 choice 11). Always none on live.
    hidden: frozenset[str] = frozenset()

    @property
    def open(self) -> bool:
        """True when every project is open (sign-in off, or Admin / Platform admin). Never while
        the demo site hides one: then each run's own project is checked, for an Admin too."""
        return self._any_project and not self.hidden

    @property
    def _any_project(self) -> bool:
        return self.auth is None or is_admin(self.auth.user.role)

    @property
    def is_platform_admin(self) -> bool:
        return self.auth is None or is_platform_admin(self.auth.user.role)

    def check_not_viewer(self) -> None:
        if self.auth is not None and is_viewer(self.auth.user.role):
            raise viewer_read_only(self.platform_admin_name)

    def check_platform_admin(self) -> None:
        if self.auth is not None and not is_platform_admin(self.auth.user.role):
            raise platform_admin_only()

    def check_feature(self, *features: str, write: bool = False) -> None:
        if self.hidden and all(feature_app(feature) in self.hidden for feature in features):
            raise not_here()
        if self.auth is None:
            return
        if write and is_viewer(self.auth.user.role):
            raise viewer_read_only(self.platform_admin_name)
        if not any(can_feature(self.auth, feature) for feature in features):
            raise feature_not_allowed(features[0], self.platform_admin_name)

    def check(self, app: str, *, feature: str | None = None, write: bool = False) -> None:
        if app in self.hidden:
            raise not_here()
        if self.auth is None:
            return
        if write and is_viewer(self.auth.user.role):
            raise viewer_read_only(self.platform_admin_name)
        target = feature
        if target is None:
            defaults = APP_DEFAULT_FEATURES.get(app)
            if defaults:
                target = defaults[0]
        if target is not None:
            if not can_feature(self.auth, target):
                raise feature_not_allowed(target, self.platform_admin_name)
        elif not can_use(self.auth, app):
            raise not_allowed(app, self.platform_admin_name)

    def check_all(self, apps: Iterable[str] | None = None) -> None:
        for app in apps if apps is not None else self.every:
            self.check(app)

    def allowed(
        self, *, feature_by_app: Mapping[str, str | Sequence[str]] | None = None
    ) -> list[str] | None:
        """Projects visible to this caller, or None for Admins/sign-in-off. While the demo
        site hides a project, an Admin gets the ones that show, which may be none."""
        if self.open:
            return None
        if self._any_project:
            return list(self.every)
        mapping: Mapping[str, str | Sequence[str]] = feature_by_app or APP_DEFAULT_FEATURES
        mine: list[str] = []
        for app in self.every:
            spec = mapping.get(app)
            if spec is not None:
                feats = (spec,) if isinstance(spec, str) else tuple(spec)
                if any(can_feature(self.auth, feat) for feat in feats):
                    mine.append(app)
            elif can_use(self.auth, app):
                mine.append(app)
        if not mine:
            raise self._none_open(mapping)
        return mine

    def _none_open(self, mapping: Mapping[str, str | Sequence[str]]) -> Problem:
        """The refusal when no project's list is open to this caller: named by the first project
        whose tick would open it. A project listed with no such tick (the Dashboards: no runs, no
        searches) is skipped, wherever it is in the list; with no other project, the first is
        refused by its own name."""
        for app in self.every:
            spec = mapping.get(app)
            if spec is None:
                return not_allowed(app, self.platform_admin_name)
            ticks = [spec] if isinstance(spec, str) else list(spec)
            if ticks:
                return feature_not_allowed(ticks[0], self.platform_admin_name)
        return not_allowed(self.every[0] if self.every else "", self.platform_admin_name)


async def app_access(request: Request, auth: SignedInDep, db: SessionDep) -> AppAccess:
    specs = getattr(request.app.state, "apps", [])
    admin_name: str | None = None
    if auth is not None and not is_admin(auth.user.role):
        admin_name = await users.platform_admin_name(db)
    hidden = frozenset(spec.name for spec in specs if demo.app_hidden(request.app, spec.name))
    return AppAccess(
        auth=auth,
        every=tuple(spec.name for spec in specs if spec.name not in hidden),
        platform_admin_name=admin_name,
        hidden=hidden,
    )


setattr(app_access, _GUARD_ATTR, ("app_access",))
AppAccessDep = Annotated[AppAccess, Depends(app_access)]
