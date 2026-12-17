"""What the Strategy meeting does after each HubSpot copy (`AppSpec.hubspot_synced`, PLAN-V38
Part 2), in the jobs lane, whoever started the copy:

1. Each project still in the copy keeps its deal's and company's names as the copy has them, so a
   row reads right if its deal later leaves the copy (no history, no new version).
2. While the group is a HubSpot field, each project follows the group the copy has
   (`project_edit.follow_hubspot`, Part 6): a move from BD to CR made in HubSpot starts its
   handover note.
3. AI task 2 writes the question to ask on each "Talk about these first" card whose facts changed
   (`flags.py`). With its switch off, nothing is asked.
4. AI task 10 writes the lines under the realistic total's "Why?" when its facts changed
   (`total.py`, Part 6). With its switch off, nothing is read or asked.
5. AI task 8 writes the handover notes waiting since a move, a few at most (`handover.py`; the
   morning job writes the rest). With its switch off, code's draft from the history is the note.

A later part adds its own step here. A step that fails is logged and never stops the copy.
"""

import logging
from datetime import UTC, datetime
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import flags, handover, project_edit, project_store, total
from apps.strategy_meeting.project_list import NOBODY, read_list
from core import work
from core.claude.client import get_claude
from core.prefs.service import effective_settings

log = logging.getLogger(__name__)

HANDOVERS_A_COPY: Final = 3  # notes written inside a copy at most: the morning job writes the rest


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
        try:
            followed = await project_edit.follow_hubspot(session, settings, moment)
            await session.commit()
        except Exception:
            log.exception("strategy_meeting_follow_failed")
            await session.rollback()
            followed = 0
        listing = await read_list(session, settings, moment, NOBODY)
        await session.commit()  # nothing is held while Claude answers
        written = await flags.write_questions(
            session, settings, claude or get_claude, moment, listing.week.today, listing.questions
        )
        summed = await total.write_total(
            session, settings, claude or get_claude, moment, listing.total_facts
        )
        handed = await handover.write_pending(
            session, settings, claude or get_claude, moment, most=HANDOVERS_A_COPY
        )
        log.info(
            "strategy_meeting_after_copy",
            extra={
                "renamed": renamed,
                "moved": followed,
                "cards": written.cards,
                "asked": written.asked,
                "kept": written.kept,
                "gate": written.gate,
                "total_asked": summed.asked,
                "total_kept": summed.kept,
                "total_gate": summed.gate,
                "handovers": handed.notes,
            },
        )
