"""The FastAPI app. Swagger is at /docs. All endpoints sit under /api/v1."""

import logging
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from typing import Any

from fastapi import APIRouter, Depends, FastAPI
from fastapi.routing import APIRoute
from pydantic import TypeAdapter
from pydantic.json_schema import JsonSchemaMode
from starlette.types import ASGIApp

from core import demo
from core.ai_tasks import tasks_of
from core.api import (
    activity,
    ai_tasks,
    ai_work,
    coresignal,
    data,
    data_edits,
    health,
    hubspot,
    job_lines,
    memory,
    people,
    running,
    runs,
    runs_read,
    searches,
    signalhire,
)
from core.api import auth as auth_routes
from core.api import demo as demo_routes
from core.api import schedules as schedule_routes
from core.api import settings as settings_routes
from core.api import sources as source_routes
from core.api import today as today_routes
from core.api.access import check_open_projects, open_app, require_app, shown_app
from core.api.errors import PROBLEM_RESPONSES, add_error_handlers
from core.api.guard import SessionGuard, check_public_routes, document_sign_in
from core.api.request_id import RequestIdMiddleware, install_log_ids
from core.api.routes import api_routes
from core.api.security import ProblemCORSMiddleware, add_security_layers
from core.apps import load_apps
from core.config import get_settings
from core.coresignal.tracking import stop_tracking
from core.db.engine import get_engine
from core.health import loop_lag
from core.health.traffic import ApiTraffic, TrafficMiddleware
from core.hubspot import connection as hubspot_connection
from core.logs import setup_logging
from core.runs import lifecycle
from core.runtime import disable_tracing
from core.schedules import runtime as schedules
from core.sources.service import close_sources

API_PREFIX = "/api/v1"
log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Start the run engine, and on the way out stop it and close the database pool.

    `lifecycle.shutdown` is safe to call when `startup` failed part way. In server mode, when
    another backend still holds the run engine (a deploy on App Platform), this one starts without
    it and takes it over in the background once the other one stops (PLAN-V8 B3).
    """
    # Demo mode (PLAN-V39 choice 8): the app starts only with its stand-ins wired and the block
    # on outside hosts on. Off, this does nothing.
    demo.app_may_start(app, get_settings())
    try:
        await start_work(app)
        yield
    finally:
        try:
            await stop_work(app)
        finally:
            await get_engine().dispose()


async def start_work(app: FastAPI) -> None:
    """What the app starts when it starts: the run engine, then the HubSpot copy and the
    scheduler (or the wait for another backend's lock), and the watch on the event loop. The
    demo site's reset calls it again after `stop_work` (PLAN-V39 T2-3)."""
    # A lost lock (the database restarted) stops the scheduler, and taking it back starts
    # the background work again (PLAN-V15 T1-6).
    lifecycle.when_engine_is_lost(app, stop=schedules.shut_down, restart=start_background_work)
    await lifecycle.startup(app)
    if lifecycle.waiting(app):
        lifecycle.take_over_later(app, then=start_background_work)
    else:
        await start_background_work(app)
    loop_lag.start_watch(app)  # logs `loop_lag` when heavy work blocks the loop (PLAN-V15)


async def stop_work(app: FastAPI) -> None:
    """What the app stops when it stops, in order: runs, schedules and each project's background
    work. Safe when `start_work` failed part way. The database pool stays open."""
    await loop_lag.stop_watch(app)
    await stop_apps(app)
    await lifecycle.stop_waiting(app)
    await schedules.shut_down(app)
    await stop_tracking(app)  # Core Signal's monthly tracking (PLAN-V30 T2-3)
    await hubspot_connection.shut_down(app)
    await close_sources()  # the tools' jobs and the browser (PLAN-V16)
    await lifecycle.shutdown(app)


async def stop_apps(app: FastAPI) -> None:
    """Each project's own `on_shutdown` (PLAN-V15 T1-6). One that fails never stops the rest."""
    for spec in getattr(app.state, "apps", ()):
        if spec.on_shutdown is None:
            continue
        try:
            await spec.on_shutdown(app)
        except Exception:
            log.exception("app_shutdown_failed", extra={"app": spec.name})


async def start_background_work(app: FastAPI) -> None:
    """The HubSpot copy and the scheduler. Neither ever fails a start-up."""
    await hubspot_connection.start_up(app)  # a background sync if the last is old
    await schedules.start_up(app)  # only where this backend holds the run engine's lock


def operation_id(route: APIRoute) -> str:
    """A stable operationId for the website's generated types: the name of the function.

    Two routes can't share a function name across all routers, and `create_app` checks that.
    """
    return route.name


def document_problems(schema: dict[str, Any]) -> None:
    """Gives every 4xx and 5xx response in the OpenAPI file the ProblemDetails body.

    The routers ask for this with `responses=PROBLEM_RESPONSES`. A route that lists its own
    error without a body (like the health check's 503) would otherwise be left out.
    """
    body = {"application/json": {"schema": {"$ref": "#/components/schemas/ProblemDetails"}}}
    for path_item in schema.get("paths", {}).values():
        for operation in path_item.values():
            if not isinstance(operation, dict):
                continue
            for code, response in operation.get("responses", {}).items():
                if code[:1] in ("4", "5") and "content" not in response:
                    response["content"] = body


COMPONENT_REF = "#/components/schemas/{model}"


def document_schemas(schema: dict[str, Any], types: Sequence[tuple[Any, JsonSchemaMode]]) -> None:
    """Adds types no route's body or answer holds (like a WebSocket's messages, PLAN-V28) to the
    OpenAPI file's `components.schemas`, the same way FastAPI writes a route's models, so the
    website's types have them too. Each type needs a name: a model, or a `type X = ...` alias. A
    name that is already there with other content stops the app from building: two types can't
    share one name in the contract."""
    components: dict[str, Any] = schema.setdefault("components", {}).setdefault("schemas", {})
    for found_type, mode in types:
        name = getattr(found_type, "__name__", None)
        if not isinstance(name, str):
            raise RuntimeError(f"{found_type!r} needs a name in the contract: make it an alias")
        written = TypeAdapter(found_type).json_schema(ref_template=COMPONENT_REF, mode=mode)
        named: dict[str, Any] = written.pop("$defs", {})
        if "$ref" not in written:
            named[name] = written  # an alias at the top is written in place: give it its name
        for key, body in named.items():
            if components.setdefault(key, body) != body:
                raise RuntimeError(f"Two types are called {key} in the API contract")


class EngineApp(FastAPI):
    def build_middleware_stack(self) -> ASGIApp:
        """The whole stack, wrapped in the request id (PLAN-V15 T1-2). Outside Starlette's own
        error layer, so even a 500 carries the `X-Request-ID` header, and every log line of
        the request (the crash's too) carries its id."""
        return RequestIdMiddleware(super().build_middleware_stack())

    def openapi(self) -> dict[str, Any]:
        built_before = self.openapi_schema is not None
        schema = super().openapi()
        if not built_before:
            document_problems(schema)
            document_sign_in(schema)
            for spec in getattr(self.state, "apps", ()):
                document_schemas(schema, spec.schemas)
        return schema


def _check_operation_ids(app: FastAPI) -> None:
    seen: set[str] = set()
    for route in api_routes(app):
        if route.unique_id in seen:
            raise RuntimeError(
                f"Two routes share the operation id {route.unique_id!r}. "
                "Rename one of the functions."
            )
        seen.add(route.unique_id)


def create_app() -> FastAPI:
    disable_tracing()  # first: prompts and answers must never reach LangSmith
    setup_logging()
    install_log_ids()  # every log line of a request carries its id (PLAN-V15 T1-2)
    settings = get_settings()
    # Demo mode (PLAN-V39 choice 6): only the demo's own runner builds the app, after its checks
    # passed. Anything else that asks for it in demo mode is refused here.
    demo.app_may_be_built(settings)
    specs = load_apps(settings.apps)
    for spec in specs:
        spec.check_rules()  # the backend won't start if a rules file is wrong

    # On a server the Swagger pages are not served: they would show the whole API to anyone who
    # asks. `engine openapi` still writes the contract file for the website.
    pages = not settings.server_mode
    app = EngineApp(
        title="Contour engine",
        version="0.1.0",
        summary="The research engine for the Lead Finder. All endpoints sit under /api/v1.",
        lifespan=lifespan,
        generate_unique_id_function=operation_id,
        docs_url="/docs" if pages else None,
        redoc_url="/redoc" if pages else None,
        openapi_url="/openapi.json" if pages else None,
    )
    tasks_of(specs)  # a wrong row in Admin's AI tasks stops the start (PLAN-V31 choice 11)
    app.state.apps = specs
    app.state.client_ip_header = settings.client_ip_header  # None unless behind App Platform
    # The guard is added first, so it is inside the CORS layer (a 401 still carries its headers)
    # and inside the origin guard and the host check, which refuse before it looks at a cookie.
    app.add_middleware(SessionGuard)
    # On a server the website and the API share one origin (Caddy serves both), so no other origin
    # needs CORS: none is listed, and a browser on another site can't read an answer.
    app.add_middleware(
        ProblemCORSMiddleware,
        allow_origins=[] if settings.server_mode else settings.cors_origins,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["*"],
    )
    add_security_layers(app, settings)  # after CORS, so the host check and origin guard are outside
    # Outermost: counts each API request's status and time for the Health tab (PLAN-V13 T1-2).
    app.state.api_traffic = ApiTraffic()
    app.add_middleware(TrafficMiddleware, traffic=app.state.api_traffic)
    add_error_handlers(app)

    api = APIRouter(prefix=API_PREFIX, responses=PROBLEM_RESPONSES)
    api.include_router(health.router)
    api.include_router(auth_routes.router)
    api.include_router(memory.router)
    api.include_router(hubspot.router)
    api.include_router(searches.router)
    api.include_router(runs_read.router)  # before runs: the estimate and summary paths come first
    api.include_router(runs.router)
    api.include_router(settings_routes.router)
    api.include_router(ai_tasks.router)  # Admin's AI tasks (PLAN-V31 choice 11)
    for spec in specs:
        if spec.schedule_router is not None:  # a project's own schedule controls (PLAN-V13 T1-3)
            api.include_router(
                spec.schedule_router,
                prefix=f"{schedule_routes.router.prefix}{spec.route_prefix}",
                tags=["schedules"],
                dependencies=[Depends(shown_app(spec.name)), Depends(require_app(spec.name))],
            )
    api.include_router(schedule_routes.router)
    api.include_router(source_routes.router)  # Property Daily and Arealytics (PLAN-V16 T2-8)
    api.include_router(coresignal.router)  # Core Signal's credits, for Admin (PLAN-V30 T1-2)
    api.include_router(signalhire.router)  # Get phone's callback (PLAN-V34 T5-3)
    for spec in specs:
        # Only the people with the project ticked (and Admins) may use it (PLAN-V9 E1). A project
        # with an open page (PLAN-V35 choice 4) asks only for a session here, and each of its
        # routes names its own guard (`check_open_projects`, below).
        guard = open_app(spec.name) if spec.open_to_all else require_app(spec.name)
        # First of all: on the demo site a project switched off in Settings → Demo answers as
        # one this backend doesn't run (PLAN-V39 choice 11). On live it does nothing.
        shown = Depends(shown_app(spec.name, f"{API_PREFIX}{spec.route_prefix}"))
        api.include_router(
            spec.router,
            prefix=spec.route_prefix,
            tags=[spec.title],
            dependencies=[shown, Depends(guard)],
        )
        if spec.public_router is not None:
            # Reached by a browser another site sends back, with no session cookie (PLAN-V35
            # T6-2): no guard of who here, and each route checks its own single-use state.
            api.include_router(
                spec.public_router,
                prefix=spec.route_prefix,
                tags=[spec.title],
                dependencies=[shown],
            )
    api.include_router(people.router)
    api.include_router(data.router)  # Admin's Data tab (PLAN-V26 Part 4)
    api.include_router(data_edits.router)  # its edit screens (PLAN-V26 T4-3)
    api.include_router(activity.router)  # one person's Activity page (PLAN-V26 Part 3)
    api.include_router(ai_work.router)  # my AI work (PLAN-V31 T2-4), kept one release (PLAN-V36)
    api.include_router(running.router)  # the top bar's Running list (PLAN-V36 T5-1)
    api.include_router(today_routes.router)  # my Today items, for Home (PLAN-V35 T1-4)
    api.include_router(job_lines.router)  # a deal's and a company's jobs (PLAN-V35 T4-4)
    api.include_router(demo_routes.router)  # the demo site's "Reset now" (PLAN-V39 T2-3)
    app.include_router(api)
    _check_operation_ids(app)
    check_open_projects(app)  # no route of an open project is left without its own guard
    check_public_routes(specs)  # no project opens a route the guard doesn't list itself
    return app
