"""The realistic total's Why?, written again after a meeting ends (PLAN-V38 T6-6): End meeting
(Part 4) adds that meeting's copy to what the range learns from, so its facts change. In the
background, in the jobs lane, so End never waits for it; one at a time. With AI task 10 off it
reads nothing and asks nothing.

After each HubSpot copy the same is done in `synced.py`.
"""

import asyncio
import contextlib
import logging
from datetime import datetime
from typing import Any, Final

from fastapi import FastAPI

from apps.strategy_meeting import total
from apps.strategy_meeting.drafts import claude_of, sessions_of
from apps.strategy_meeting.project_list import NOBODY, read_list
from core import work
from core.config import Settings
from core.prefs.service import effective_settings

log = logging.getLogger(__name__)

STATE: Final = "strategy_total_task"


def _task(app: FastAPI) -> asyncio.Task[Any] | None:
    found: asyncio.Task[Any] | None = getattr(app.state, STATE, None)
    return found


async def write_after(app: FastAPI, now: datetime) -> total.Written:
    """The Why? for the list as it stands now. Never raises."""
    try:
        with work.doing(work.Work()):
            async with sessions_of(app)() as session:
                settings = await effective_settings(session)
                if not settings.ai_strategy_total_enabled:
                    await session.commit()
                    return total.Written(gate="off")
                listing = await read_list(session, settings, now, NOBODY)
                await session.commit()  # nothing is held while Claude answers
                written = await total.write_total(
                    session, settings, lambda: claude_of(app), now, listing.total_facts
                )
        log.info(
            "strategy_total_after_meeting",
            extra={"asked": written.asked, "kept": written.kept, "gate": written.gate},
        )
        return written
    except asyncio.CancelledError:
        raise
    except Exception:
        log.exception("strategy_total_after_meeting_failed")
        return total.Written(gate="error")


def after_meeting(app: FastAPI | None, settings: Settings, now: datetime) -> None:
    """Starts `write_after` in the background while AI task 10 is on, unless one is running."""
    if app is None or not settings.ai_strategy_total_enabled:
        return
    task = _task(app)
    if task is not None and not task.done():
        return
    setattr(app.state, STATE, asyncio.create_task(write_after(app, now), name="strategy-total"))


async def stop_after(app: FastAPI) -> None:
    """When the backend stops: the writing stops. The page shows code's lines meanwhile."""
    task = _task(app)
    if task is not None and not task.done():
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task
