"""What a meeting agrees, in the tables (PLAN-V38 Part 4, choices 25 and 26): the actions it makes
(`strategy_meeting.actions`) and the HubSpot changes it agrees (`agreed_changes`).

Part 5 owns the actions' lists, the tick and Undo (`action_store.py`). The meeting makes its
actions here, reads the open ones it shows ("Last meeting's actions", a project's open actions
and the late ones), and sets an action's HubSpot task once the minutes send it.

**Read afresh.** A session keeps the rows it loaded after a commit (`expire_on_commit=False`), and
the minutes' send runs over many commits while people tick actions in other requests. So the
reads here refresh what the session holds (`populate_existing`), and `set_task` saves the task and
reads the action's status in one statement: a tick saved meanwhile is never missed.

PLAN-V40 Part 6 reads what each meeting agreed for one project, for its panel
(`of_project`, `changes_of_project`).
"""

import uuid
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Final, cast

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.action_rules import Status
from apps.strategy_meeting.tables import Action, AgreedChange

OPEN_MAX = 20  # a project's open actions the meeting shows at most
MELBOURNE_ZONE: Final = "Australia/Melbourne"  # the day an action was done on, as Contour's


async def of_meeting(session: AsyncSession, meeting_id: uuid.UUID) -> list[Action]:
    """The actions a meeting agreed, in the order they were added."""
    rows = await session.scalars(
        select(Action)
        .where(Action.meeting_id == meeting_id)
        .order_by(Action.created_at, Action.id)
        .execution_options(populate_existing=True)
    )
    return list(rows)


async def of_project(
    session: AsyncSession, project_id: uuid.UUID, meeting_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, list[Action]]:
    """The actions these meetings agreed for one project, by meeting, in the order they were
    added."""
    if not meeting_ids:
        return {}
    rows = await session.scalars(
        select(Action)
        .where(Action.project_id == project_id, Action.meeting_id.in_(list(meeting_ids)))
        .order_by(Action.created_at, Action.id)
        .execution_options(populate_existing=True)
    )
    found: defaultdict[uuid.UUID, list[Action]] = defaultdict(list)
    for row in rows:
        found[row.meeting_id].append(row)
    return dict(found)


async def get_action(
    session: AsyncSession, meeting_id: uuid.UUID, action_id: uuid.UUID
) -> Action | None:
    """One of the meeting's own actions."""
    found = await session.get(Action, action_id)
    return found if found is not None and found.meeting_id == meeting_id else None


async def open_on(
    session: AsyncSession, project_ids: Iterable[uuid.UUID], *, before: uuid.UUID | None = None
) -> dict[uuid.UUID, list[Action]]:
    """The open actions on these projects, soonest due first, from every meeting but `before`
    (the meeting being run)."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    query = select(Action).where(Action.project_id.in_(wanted), Action.status == "open")
    if before is not None:
        query = query.where(Action.meeting_id != before)
    rows = await session.scalars(query.order_by(Action.due_on, Action.created_at, Action.id))
    found: defaultdict[uuid.UUID, list[Action]] = defaultdict(list)
    for row in rows:
        if row.project_id is not None and len(found[row.project_id]) < OPEN_MAX:
            found[row.project_id].append(row)
    return dict(found)


@dataclass(frozen=True)
class Counted:
    """A meeting's actions: how many it agreed, how many are done, and how many were done by
    their day (Melbourne's)."""

    total: int
    done: int
    on_time: int


async def counts(
    session: AsyncSession, meeting_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, Counted]:
    """How many actions each meeting agreed, done, and done on time."""
    if not meeting_ids:
        return {}
    done_on = func.date(func.timezone(MELBOURNE_ZONE, Action.done_at))
    rows = await session.execute(
        select(
            Action.meeting_id,
            func.count(),
            func.count().filter(Action.status == "done"),
            func.count().filter(Action.status == "done", done_on <= Action.due_on),
        )
        .where(Action.meeting_id.in_(list(meeting_ids)))
        .group_by(Action.meeting_id)
    )
    return {
        meeting_id: Counted(int(total), int(done), int(on_time))
        for meeting_id, total, done, on_time in rows.all()
    }


async def remove_action(session: AsyncSession, action: Action) -> None:
    """Takes back an action agreed by mistake, before it went to HubSpot, with the changes that
    point at it."""
    await session.execute(delete(AgreedChange).where(AgreedChange.action_id == action.id))
    await session.execute(delete(Action).where(Action.id == action.id))


# --- The agreed changes ----------------------------------------------------------------------


async def changes_of(session: AsyncSession, meeting_id: uuid.UUID) -> list[AgreedChange]:
    """The changes a meeting agreed, in the order they were added."""
    rows = await session.scalars(
        select(AgreedChange)
        .where(AgreedChange.meeting_id == meeting_id)
        .order_by(AgreedChange.created_at, AgreedChange.id)
    )
    return list(rows)


async def changes_of_many(
    session: AsyncSession, meeting_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, list[AgreedChange]]:
    """The changes each of these meetings agreed, in the order they were added."""
    if not meeting_ids:
        return {}
    rows = await session.scalars(
        select(AgreedChange)
        .where(AgreedChange.meeting_id.in_(list(meeting_ids)))
        .order_by(AgreedChange.created_at, AgreedChange.id)
    )
    found: defaultdict[uuid.UUID, list[AgreedChange]] = defaultdict(list)
    for row in rows:
        found[row.meeting_id].append(row)
    return dict(found)


async def changes_of_project(
    session: AsyncSession, project_id: uuid.UUID, meeting_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, list[AgreedChange]]:
    """The changes these meetings agreed for one project (a deal's field, or one of its actions'
    task), by meeting, in the order they were added."""
    if not meeting_ids:
        return {}
    rows = await session.scalars(
        select(AgreedChange)
        .where(
            AgreedChange.project_id == project_id,
            AgreedChange.meeting_id.in_(list(meeting_ids)),
        )
        .order_by(AgreedChange.created_at, AgreedChange.id)
    )
    found: defaultdict[uuid.UUID, list[AgreedChange]] = defaultdict(list)
    for row in rows:
        found[row.meeting_id].append(row)
    return dict(found)


async def get_change(
    session: AsyncSession, meeting_id: uuid.UUID, change_id: uuid.UUID
) -> AgreedChange | None:
    found = await session.get(AgreedChange, change_id)
    return found if found is not None and found.meeting_id == meeting_id else None


async def remove_change(session: AsyncSession, change: AgreedChange) -> None:
    await session.execute(delete(AgreedChange).where(AgreedChange.id == change.id))


async def actions_by_id(
    session: AsyncSession, action_ids: Iterable[uuid.UUID], *, lock: bool = False
) -> dict[uuid.UUID, Action]:
    """These actions as they are now. `lock`: held until the caller commits, for a change."""
    wanted = list(dict.fromkeys(action_ids))
    if not wanted:
        return {}
    query = select(Action).where(Action.id.in_(wanted)).execution_options(populate_existing=True)
    rows = await session.scalars(query.with_for_update() if lock else query)
    return {row.id: row for row in rows}


async def set_task(
    session: AsyncSession, action_id: uuid.UUID, task_id: str, now: datetime
) -> Status | None:
    """Saves the HubSpot task the minutes made for an action, and gives the action's status as
    this statement leaves it, so a tick saved meanwhile counts (the tick's own change waits for a
    task it doesn't know of: `action_store.change_status`). None: the action is gone. The caller
    commits."""
    found = (
        await session.execute(
            update(Action)
            .where(Action.id == action_id)
            .values(hubspot_task_id=task_id, updated_at=now)
            .returning(Action.status)
        )
    ).first()
    return None if found is None else cast(Status, found[0])


async def replaced(
    session: AsyncSession, action_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, Action]:
    """The older actions these newer ones replace, by the newer one's id."""
    wanted = list(dict.fromkeys(action_ids))
    if not wanted:
        return {}
    rows = await session.scalars(select(Action).where(Action.replaced_by_id.in_(wanted)))
    return {row.replaced_by_id: row for row in rows if row.replaced_by_id is not None}
