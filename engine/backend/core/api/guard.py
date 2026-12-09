"""The guard: where sign-in is required, a request needs a session before anything else runs.
PLAN-V6 B4, security rule 5.

It is plain ASGI middleware, like the host check and the origin guard in `security.py`, so it
answers from the headers alone:

- **No body is read** for a request that is refused. An anonymous 1 GB upload to the HubSpot import
  route is turned away at its headers, not saved to disk first.
- **Nothing is learned.** A path that doesn't exist answers 401 too, like one that does, so a
  person without a session can't map the routes. A route with a bad body and no session gets 401,
  not the 422 that would say what the body should hold.
- **Deny by default.** Only what `PUBLIC` lists, the two routes whose last part is their own
  secret (`PUBLIC_WITH_SECRET`: Core Signal's change alerts, PLAN-V30 T2-5, and Signal Hire's
  answer to Get phone, PLAN-V34 T5-3), and the Swagger pages (which
  hold no data and only exist where the app has them) are open. A route a project adds later is
  covered with no change here. The sign-in settings can't be reached from a request, so there is
  nothing to talk it into leaving a route open.

The live run events (SSE) are checked as the stream opens, like any other request: the browser
sends the cookie with it. A stream that is already open when its session ends keeps going until it
closes (TBC: a check on the stream itself).

Where sign-in is off (`AUTH_REQUIRED=false`, the laptop's default) the guard does nothing.

The check leaves its answer in `request.state.auth` (`core.api.signin` reads it there), so a
request looks its session up once.
"""

from collections.abc import Mapping, Sequence
from typing import Any

from fastapi import FastAPI
from sqlalchemy.exc import SQLAlchemyError
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Receive, Scope, Send

from core import work
from core.api.errors import problem
from core.api.signin import auth_settings_dependency, sign_in_needed
from core.auth import cookies, sessions
from core.auth.clock import utcnow
from core.auth.sessions import AuthContext, Gone, Limits
from core.config import Settings
from core.db.engine import get_sessionmaker
from core.work import Work

API_PREFIX = "/api/v1"
# The only operations that need no session: the health check (the container's own check calls it),
# the sign-in itself and the Welcome page's two.
PUBLIC = frozenset(
    {
        ("GET", f"{API_PREFIX}/health"),
        ("HEAD", f"{API_PREFIX}/health"),
        ("POST", f"{API_PREFIX}/auth/login"),
        # The Welcome page's two (PLAN-V37 T1-1): a new person has no session yet. The code in
        # the body is the check, with sign-in's waits by internet address.
        ("POST", f"{API_PREFIX}/auth/welcome/check"),
        ("POST", f"{API_PREFIX}/auth/welcome"),
        # Where Microsoft sends a person's browser back after they connect their Outlook
        # calendar (PLAN-V35 T6-2). The session cookie is SameSite=Strict, so it doesn't come
        # with a request that arrives from another site. The route's check is the sign-in's own
        # state: random, single-use, 10 minutes, tied to the person and to the browser that
        # started it. It answers with a redirect to a page of the website and nothing else.
        ("GET", f"{API_PREFIX}/calendar/connect/return"),
    }
)
# Routes whose last part is a secret, as written in the code: the secret is their check, since
# the caller can't sign in. Core Signal's change alerts (PLAN-V30 T2-5): a server posts them, and
# the route answers 404 to everyone while the alerts are off or the secret is wrong. Only the
# method and the one last part match: `/changes/x/y` or `/changes/` is refused as before.
PUBLIC_WITH_SECRET = frozenset(
    {
        ("POST", f"{API_PREFIX}/coresignal/changes/{{secret}}"),
        # Signal Hire's answer to Get phone (PLAN-V34 T5-3): the same narrow rule, its own secret
        ("POST", f"{API_PREFIX}/signalhire/person/{{secret}}"),
    }
)
_SECRET_PREFIXES = frozenset(
    (method, path.removesuffix("{secret}")) for method, path in PUBLIC_WITH_SECRET
)
DATABASE_DOWN = (
    "Contour can't reach its database",
    "Try again in a minute. If it keeps happening, tell an admin.",
)


def sign_in_settings(app: FastAPI) -> Settings:
    """The sign-in settings, the way a route gets them (so a test sets them in one place)."""
    provider = app.dependency_overrides.get(auth_settings_dependency, auth_settings_dependency)
    settings: Settings = provider()
    return settings


def _docs_paths(app: FastAPI) -> frozenset[str]:
    """The Swagger pages, if this app has them. They hold no data."""
    found = (app.docs_url, app.redoc_url, app.openapi_url, app.swagger_ui_oauth2_redirect_url)
    return frozenset(path for path in found if path)


def _with_secret(method: str, path: str) -> bool:
    """A route whose last part is its secret: the prefix, then one part with no slash."""
    for public_method, prefix in _SECRET_PREFIXES:
        if method == public_method and path.startswith(prefix):
            rest = path[len(prefix) :]
            return bool(rest) and "/" not in rest
    return False


def is_public(scope: Scope, app: FastAPI) -> bool:
    method, path = scope.get("method", "GET"), scope["path"]
    return (
        (method, path) in PUBLIC
        or _with_secret(method, path)
        or (method == "GET" and path in _docs_paths(app))
    )


class SessionGuard:
    """Refuses a request that has no session, where sign-in is required."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        app: FastAPI = scope["app"]
        settings = sign_in_settings(app)
        if not settings.auth_required or is_public(scope, app):
            with work.doing(Work("people")):
                await self.app(scope, receive, send)
            return

        token = cookies.read_token(
            Headers(scope=scope).get("cookie"), secure=settings.session_cookie_secure
        )
        gone: Gone | None = None
        if token:
            try:
                found = await self._look_up(app, settings, token)
            except (SQLAlchemyError, OSError, TimeoutError):
                await self._refuse(scope, receive, send, 503, *DATABASE_DOWN)
                return
            if isinstance(found, AuthContext):
                scope.setdefault("state", {})["auth"] = found
                # Who asked, set once here for all the request starts (PLAN-V26 T1-1, T3-1).
                with work.doing(Work("people", found.user.id)):
                    await self.app(scope, receive, send)
                return
            gone = found
        refusal = sign_in_needed(gone, settings)
        await self._refuse(
            scope,
            receive,
            send,
            refusal.status,
            refusal.title,
            refusal.detail,
            code=refusal.code,
            headers=refusal.headers,
            **refusal.extra,
        )

    @staticmethod
    async def _look_up(app: FastAPI, settings: Settings, token: str) -> AuthContext | Gone:
        clock = getattr(app.state, "clock", None) or utcnow
        factory = getattr(app.state, "session_factory", None) or get_sessionmaker()
        async with factory() as db:
            found = await sessions.resolve(
                db, token, now=clock(), limits=Limits.from_settings(settings)
            )
            await db.commit()  # keeps "last seen"
        return found

    @staticmethod
    async def _refuse(
        scope: Scope,
        receive: Receive,
        send: Send,
        status: int,
        title: str,
        detail: str | None,
        *,
        code: str | None = None,
        headers: Mapping[str, str] | None = None,
        **extra: Any,
    ) -> None:
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})  # refused before it opens
            return
        response = problem(status, title, detail, headers=headers, code=code, **extra)
        await response(scope, receive, send)  # it only sends: the request's body is never read


def check_public_routes(specs: Sequence[Any]) -> None:
    """The backend won't start while a project's `public_router` has a route `PUBLIC` doesn't
    list by its full address. So a project can never open a route by itself: the list above is
    the one place that says which routes need no session."""
    unlisted: list[str] = []
    for spec in specs:
        router = getattr(spec, "public_router", None)
        if router is None:
            continue
        for route in router.routes:
            path = f"{API_PREFIX}{spec.route_prefix}{getattr(route, 'path', '')}"
            for method in sorted(set(getattr(route, "methods", None) or ()) - {"HEAD"}):
                if (method, path) not in PUBLIC:
                    unlisted.append(f"{method} {path}")
    if unlisted:
        raise RuntimeError(
            "A project's public route must be listed in core.api.guard.PUBLIC: "
            + ", ".join(unlisted)
        )


def document_sign_in(schema: dict[str, Any]) -> None:
    """Marks, in the OpenAPI file, which operations need the session cookie, and drops the 401 the
    router gave the ones that don't (the health check never answers one)."""
    schema.setdefault("components", {}).setdefault("securitySchemes", {})["sessionCookie"] = {
        "type": "apiKey",
        "in": "cookie",
        "name": "contour_session",
        "description": (
            "The session cookie that `POST /auth/login` sets. The browser sends it by itself. "
            "Over HTTPS its name is `__Host-contour_session`."
        ),
    }
    for path, item in schema.get("paths", {}).items():
        for method, operation in item.items():
            if not isinstance(operation, dict):
                continue
            if (method.upper(), path) in PUBLIC:
                if path.endswith("/health"):
                    operation.get("responses", {}).pop("401", None)
                continue
            if (method.upper(), path) in PUBLIC_WITH_SECRET:
                operation.get("responses", {}).pop("401", None)  # its check is the secret
                continue
            operation["security"] = [{"sessionCookie": []}]
