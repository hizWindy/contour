"""How the backend gets a HubSpot client, the sync runner and the meetings refresher, in one
place, so tests and the fake backend can swap them (`app.state.hubspot_provider`,
`app.state.hubspot_syncs`, `app.state.meetings_refresher`).

`refresh_meetings_soon` is how a page asks for fresh meetings (PLAN-V17 T1-8): Track 2's
Meetings and Home routes call it, and it answers at once. `sync_meetings_now` is Sync on Meetings
(PLAN-V18 T1-5): a full read now, also in the background.

The status the Admin page shows (`connection_status`) joins the key, the connection check (kept
for `CHECK_FRESH_SECONDS`, so opening the page doesn't call HubSpot every time), each project's
needs, the syncs and our copy's counts.
"""

import logging
import time
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from datetime import datetime
from typing import TYPE_CHECKING, Any

from fastapi import FastAPI
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from core import demo
from core.booked_meetings import after_refresh
from core.config import Settings, get_settings
from core.hubspot.check import ConnectionCheck, ScopeState, check_connection
from core.hubspot.client import HubSpot, WriteScopeProbe, get_hubspot
from core.hubspot.meetings import MeetingsRefresher, SyncAnswer
from core.hubspot.needs import ProjectReadiness, needs_now, readiness
from core.hubspot.service import HubSpotSummary, summary
from core.hubspot.sync import SyncOut, SyncRunner, last_good, recent_syncs, running_sync

if TYPE_CHECKING:
    from core.apps import AppSpec

CHECK_FRESH_SECONDS = 600
log = logging.getLogger(__name__)


def hubspot_provider(app: FastAPI) -> Any:
    """The function that makes a client: the app's own (the fake backend sets one), or the real
    one from settings."""
    return getattr(app.state, "hubspot_provider", None) or get_hubspot


def sync_runner(app: FastAPI) -> SyncRunner:
    """The app's one sync runner, made on first use. Tests may put their own in
    `app.state.hubspot_syncs`."""
    runner: SyncRunner | None = getattr(app.state, "hubspot_syncs", None)
    if runner is None:
        from core.db.engine import get_sessionmaker
        from core.memory.embedder import get_embedder

        sessions = get_sessionmaker()

        async def after(out: SyncOut) -> None:
            await after_sync(app, sessions, out)

        runner = SyncRunner(
            sessions=sessions,
            hubspot=lambda: hubspot_provider(app)(),
            embedder=get_embedder,
            settings=get_settings,
            after=after,
        )
        app.state.hubspot_syncs = runner
    return runner


async def after_sync(app: FastAPI, sessions: Any, out: SyncOut) -> None:
    """Each project's own step after a sync is done (`AppSpec.hubspot_synced`, PLAN-V36 T2-4),
    like the Lead Finder judging its saved leads' HubSpot labels again. Each gets its own
    session; one that fails is logged and never stops the others."""
    for spec in getattr(app.state, "apps", []):
        if spec.hubspot_synced is None:
            continue
        try:
            async with sessions() as session:
                await spec.hubspot_synced(session)
        except Exception as error:  # the copy is done whatever a project does after it
            log.warning(
                "hubspot_synced_hook_failed",
                extra={"project": spec.name, "sync_id": out.id, "kind": type(error).__name__},
            )


async def start_up(app: FastAPI) -> None:
    """At backend start (or when this backend takes over after a deploy): clears syncs a stopped
    backend left "running" (PLAN-V15 T1-3), then starts a background sync when the last good one
    is old. Never raises."""
    runner = sync_runner(app)
    if hubspot_set_up(app):  # with no HubSpot, no sync ever ran: nothing to clear, no database
        try:
            await runner.clear_left_over()
        except Exception:
            log.exception("hubspot_left_over_not_cleared")
    await runner.start_if_due()


def hubspot_set_up(app: FastAPI) -> bool:
    """A HubSpot key is set, or the app has its own client (the fake backend)."""
    own = getattr(app.state, "hubspot_provider", None)
    secret = get_settings().hubspot_service_key
    return own is not None or bool(secret is not None and secret.get_secret_value().strip())


async def shut_down(app: FastAPI) -> None:
    """At backend stop: a running sync is stopped and marked interrupted, and a meetings refresh
    is stopped (its save, if it had started, is rolled back)."""
    runner: SyncRunner | None = getattr(app.state, "hubspot_syncs", None)
    if runner is not None:
        await runner.stop()
    refresher: MeetingsRefresher | None = getattr(app.state, "meetings_refresher", None)
    if refresher is not None:
        await refresher.stop()


def meetings_refresher(app: FastAPI) -> MeetingsRefresher:
    """The app's one meetings refresher, made on first use. Tests may put their own in
    `app.state.meetings_refresher`."""
    refresher: MeetingsRefresher | None = getattr(app.state, "meetings_refresher", None)
    if refresher is None:
        from core.db.engine import get_sessionmaker

        sessions = get_sessionmaker()

        async def after(now: datetime) -> None:
            # Each loaded project's `meetings_refreshed` hook (Calendar's "How did it go?", and
            # Companies' summary of the week).
            await after_refresh(app, sessions, getattr(app.state, "apps", ()), now)

        refresher = MeetingsRefresher(
            sessions=sessions, hubspot=lambda: hubspot_provider(app)(), after=after
        )
        app.state.meetings_refresher = refresher
    return refresher


def refresh_meetings_soon(app: FastAPI) -> bool:
    """Starts a read of the meetings changed in HubSpot, in the background, when someone opens
    Meetings or Home (PLAN-V17 T1-8). It answers at once and never raises.

    With no HubSpot key it does nothing. True when it started a check: not while one runs, nor
    within a minute of the last one. The check itself asks HubSpot only when 15 minutes have
    passed since the last read (`meetings.refresh`)."""
    if not hubspot_set_up(app):
        return False
    try:
        return meetings_refresher(app).soon()
    except Exception as error:
        log.warning("hubspot_meetings_refresh_not_started", extra={"error": type(error).__name__})
        return False


async def sync_meetings_now(app: FastAPI) -> SyncAnswer:
    """Sync on Meetings (PLAN-V18 T1-5): a full read of HubSpot's meetings, in the background,
    answered at once (`MeetingsRefresher.sync_now`: started, running or fresh). Raises
    `LookupError` when HubSpot isn't set up: nothing can be read."""
    if not hubspot_set_up(app):
        raise LookupError("HubSpot isn't set up")
    return await meetings_refresher(app).sync_now()


@asynccontextmanager
async def open_hubspot(app: FastAPI) -> AsyncIterator[HubSpot | None]:
    """A client for one request, closed after. None when no key is set."""
    client: HubSpot | None = hubspot_provider(app)()
    try:
        yield client
    finally:
        if client is not None:
            await client.aclose()


class HubSpotStatus(BaseModel):
    key_set: bool = Field(description="Whether HUBSPOT_SERVICE_KEY is set. The key is never sent")
    api_version: str = Field(description="HubSpot's API version in use, like 2026-09")
    write_enabled: bool = Field(description="HUBSPOT_WRITE_ENABLED: whether writing is switched on")
    check: ConnectionCheck
    projects: list[ProjectReadiness]
    running_sync: SyncOut | None = Field(description="The sync running now, if one is")
    last_good_sync: SyncOut | None = Field(description="The newest sync that finished well")
    recent_syncs: list[SyncOut] = Field(description="The newest syncs, newest first")
    copy_counts: HubSpotSummary = Field(description="What our copy of HubSpot holds now")


async def connection_check(app: FastAPI, *, refresh: bool) -> ConnectionCheck:
    cached: tuple[ConnectionCheck, float] | None = getattr(app.state, "hubspot_check", None)
    if cached and not refresh and time.monotonic() - cached[1] < CHECK_FRESH_SECONDS:
        return cached[0]
    async with open_hubspot(app) as client:
        found = await check_connection(client)
    app.state.hubspot_check = (found, time.monotonic())
    return found


def known_write_scope(app: FastAPI, scope: str) -> ScopeState | None:
    """What this backend knows now about a write scope, without asking HubSpot: the newest answer
    that is still fresh (`CHECK_FRESH_SECONDS`), from the connection check (yes or no) or one
    this backend learned (a probe, or a write HubSpot refused). None when it knows nothing."""
    now = time.monotonic()
    answers: list[tuple[float, ScopeState]] = []
    checked: tuple[ConnectionCheck, float] | None = getattr(app.state, "hubspot_check", None)
    if checked is not None and now - checked[1] < CHECK_FRESH_SECONDS:
        state = checked[0].state_of(scope)
        if state != "unknown":
            answers.append((checked[1], state))
    learned = _learned(app).get(scope)
    if learned is not None and now - learned[1] < CHECK_FRESH_SECONDS:
        answers.append((learned[1], learned[0]))
    return max(answers, key=lambda answer: answer[0])[1] if answers else None


async def write_scope_state(
    app: FastAPI, hubspot: HubSpot, scope: str, probe: WriteScopeProbe
) -> ScopeState:
    """Whether the key may write with one scope (PLAN-V29 T5-4: the deals scope, before a deal's
    fields are filled): what this backend knows (`known_write_scope`), else one probe now, which
    is free (it aims at record 0, so it writes nothing) and kept as long as a check is.
    "unknown" when HubSpot's answer says neither: the write itself then finds out."""
    known = known_write_scope(app, scope)
    if known is not None:
        return known
    answer = await hubspot.probe_write_scope(probe)
    found: ScopeState = "yes" if answer is True else "no" if answer is False else "unknown"
    learn_write_scope(app, scope, found)
    return found


def learn_write_scope(app: FastAPI, scope: str, state: ScopeState) -> None:
    """Keeps what this backend learned about a write scope, like a write HubSpot refused for a
    missing permission, so `write_scope_state` says so without asking HubSpot again."""
    app.state.hubspot_write_scopes = {**_learned(app), scope: (state, time.monotonic())}


def _learned(app: FastAPI) -> dict[str, tuple[ScopeState, float]]:
    found: dict[str, tuple[ScopeState, float]] = getattr(app.state, "hubspot_write_scopes", {})
    return found


def written_hook(app: FastAPI, project: str) -> Any:
    """The project's own step after one of its writes is done, or None."""
    for spec in getattr(app.state, "apps", []):
        if spec.name == project:
            return spec.hubspot_written
    return None


def project_readiness(
    specs: Sequence["AppSpec"], check: ConnectionCheck, settings: Settings
) -> list[ProjectReadiness]:
    return [
        readiness(
            spec.name,
            spec.title,
            needs_now(spec.hubspot_needs, settings),
            check,
            write_enabled=settings.hubspot_write_enabled,
        )
        for spec in specs
        if spec.hubspot_needs is not None
    ]


async def connection_status(
    app: FastAPI, session: AsyncSession, *, refresh: bool = False
) -> HubSpotStatus:
    settings = get_settings()
    check = await connection_check(app, refresh=refresh)
    now = await running_sync(session)
    good = await last_good(session)
    status = HubSpotStatus(
        key_set=check.key_set,
        api_version=settings.hubspot_api_version,
        write_enabled=settings.hubspot_write_enabled,
        check=check,
        # Less a project the demo site hides now (PLAN-V39 choice 11).
        projects=project_readiness(demo.shown_apps(app), check, settings),
        running_sync=SyncOut.model_validate(now) if now else None,
        last_good_sync=SyncOut.model_validate(good) if good else None,
        recent_syncs=await recent_syncs(session, limit=10),
        copy_counts=await summary(session),
    )
    await session.rollback()  # reads only: ends the transaction
    return status
