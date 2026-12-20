"""Part 6's texts in a project's panel (PLAN-V38 T6-1, T6-2 and T6-4): the win plan, the handover
note and news that matters, as `GET /projects/{project_id}` gives them.

Each is read from what was written ahead (`written_ahead`): opening the panel never asks AI. The
win plan also reads the company's Research report through its core hook, to say whether there is
one and to offer Research to a person with its tick.

PLAN-V40 Part 6 adds the Actions and Meetings tabs' counts (`project_past.counts`): two small
counts. The tabs' rows are reads of their own, so the panel opens as quickly as before.
"""

import uuid
from collections.abc import Callable, Sequence
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import handover, news, project_list, project_past, win_plan
from apps.strategy_meeting.project_list import Person
from apps.strategy_meeting.schemas import StrategyProjectPanelOut
from core.config import Settings

if TYPE_CHECKING:
    from core.apps import AppSpec


async def panel(
    session: AsyncSession,
    settings: Settings,
    specs: Sequence["AppSpec"],
    now: datetime,
    person: Person,
    project_id: uuid.UUID,
    *,
    may: Callable[[str], bool],
) -> StrategyProjectPanelOut:
    """A project's panel (`project_list.panel`), with its win plan, its handover note, its news
    and how many actions and meetings it has. `may(tick)`: whether the person has the tick and
    may change things (not a Viewer)."""
    found = await project_list.panel(session, settings, now, person, project_id)
    plan = await win_plan.panel_read(session, settings, specs, project_id, may=may)
    note = await handover.panel_read(session, settings, found.project, now)
    in_the_news = await news.for_projects(session, settings, [project_id])
    action_count, meeting_count = await project_past.counts(session, project_id)
    return found.model_copy(
        update={
            "win_plan": plan,
            "handover": note,
            "news": in_the_news.get(project_id),
            "action_count": action_count,
            "meeting_count": meeting_count,
        }
    )
