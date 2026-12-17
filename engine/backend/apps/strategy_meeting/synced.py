"""What the Strategy meeting does after each HubSpot copy (`AppSpec.hubspot_synced`, PLAN-V38
Part 2), in the jobs lane, whoever started the copy:

1. Each project still in the copy keeps its deal's and company's names as the copy has them, so a
   row reads right if its deal later leaves the copy (no history, no new version).
2. AI task 2 writes the question to ask on each "Talk about these first" card whose facts changed
   (`flags.py`). With its switch off, nothing is asked.
3. AI task 10 writes the lines under the realistic total's "Why?" when its facts changed
   (`total.py`, Part 6). With its switch off, nothing is read or asked.

A later part adds its own step here. A step that fails is logged and never stops the copy.
"""

import logging
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import flags, project_store, total
from apps.strategy_meeting.project_list import NOBODY, read_list
from core import work
from core.claude.client import get_claude
from core.prefs.service import effective_settings

log = logging.getLogger(__name__)


async def after_copy(
    session: AsyncSession,
    *,
    now: datetime | None = None,
    claude: flags.ClaudeSource | None = None,
) -> None:
    """The Strategy meeting's steps after a HubSpot copy (see the module text)."""
    with work.doing(work.Work()):
        moment = now or datetime.now(UTC)
        settings = await effective_settings(session)
        renamed = await project_store.refresh_names(session)
        await session.commit()
        listing = await read_list(session, settings, moment, NOBODY)
        await session.commit()  # nothing is held while Claude answers
        written = await flags.write_questions(
            session, settings, claude or get_claude, moment, listing.week.today, listing.questions
        )
        summed = await total.write_total(
            session, settings, claude or get_claude, moment, listing.total_facts
        )
        log.info(
            "strategy_meeting_after_copy",
            extra={
                "renamed": renamed,
                "cards": written.cards,
                "asked": written.asked,
                "kept": written.kept,
                "gate": written.gate,
                "total_asked": summed.asked,
                "total_kept": summed.kept,
                "total_gate": summed.gate,
            },
        )
