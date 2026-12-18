"""Which projects the demo site shows, as Settings → Demo saved them (PLAN-V39 choices 10 and 11).

The switches are settings (`core.config.DEMO_SWITCHES`), saved in `core.settings` like any other,
so a reset keeps them. What a switch means is the core's (`core.demo`): a project switched off
answers as one this backend doesn't run, and no other page lists its things.

A request never reads a switch from the database. The app holds which projects are hidden
(`app.state.demo_hidden`), and this module fills that in before the app takes its first request.
The Settings routes fill it in again after each save, so a change holds from the next request.
The jobs never look at it: they keep every project.
"""

import contextlib
import logging
from collections.abc import AsyncIterator
from typing import Any

from core import demo as core_demo

log = logging.getLogger(__name__)


async def load(app: Any) -> frozenset[str]:
    """Reads the saved switches, and keeps which projects are hidden on the app."""
    from core.db.engine import get_sessionmaker
    from core.prefs.service import effective_settings

    sessions = getattr(app.state, "session_factory", None) or get_sessionmaker()
    async with sessions() as session:
        settings = await effective_settings(session)
    hidden = core_demo.remember_hidden(app, settings)
    log.info("demo_projects_hidden", extra={"hidden": sorted(hidden)})
    return hidden


def install(app: Any) -> None:
    """The demo's own wiring for the switches, on an app that is built and not yet started. The
    app holds "nothing hidden" from the moment it is built, so a reset keeps the place. The saved
    switches are read as the app starts: after its own start, whose checks come first, and
    before it takes any request."""
    app.state.demo_hidden = core_demo.NOTHING_HIDDEN
    inner = app.router.lifespan_context

    @contextlib.asynccontextmanager
    async def lifespan(started: Any) -> AsyncIterator[Any]:
        async with inner(started) as state:
            await load(app)
            yield state

    app.router.lifespan_context = lifespan
