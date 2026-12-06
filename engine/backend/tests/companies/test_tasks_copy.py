"""The Tasks page's copy of each view (PLAN-V33 T3-2, `TasksCopy`), on its own: no database and
no HubSpot, a made-up reader only.

- a view nobody asked for in an hour is let go, and the next ask reads it again;
- a view asked for within the hour is kept, and so is one being read.
"""

import asyncio
from datetime import UTC, datetime, timedelta

from apps.companies.tasks_page import FORGET_AFTER, Scope, TasksCopy, TaskSet
from core.hubspot.tasks import TaskItem, TaskList

NOW = datetime(2026, 11, 4, 9, 0, tzinfo=UTC)
MINE = Scope("mine", owners=frozenset({"o1"}), me="o1")
TEAM = Scope("team", owners=frozenset({"o1", "o2"}))


def item(task_id: str, owner: str = "o1") -> TaskItem:
    return TaskItem(
        id=task_id,
        subject=f"Task {task_id}",
        kind="todo",
        status="NOT_STARTED",
        priority=None,
        due_at=NOW,
        owner_id=owner,
    )


class Reader:
    """HubSpot's reads, made up: it answers with `items`, and counts each read."""

    def __init__(self, *items: TaskItem) -> None:
        self.items = items
        self.reads = 0
        self.gate: asyncio.Event | None = None

    async def __call__(self) -> TaskSet:
        self.reads += 1
        if self.gate is not None:
            await self.gate.wait()
        return TaskSet(open=TaskList(self.items))


async def test_a_view_nobody_asked_for_in_an_hour_is_let_go() -> None:
    copy = TasksCopy()
    mine, team = Reader(item("501")), Reader(item("508", "o2"))
    await copy.tasks(MINE, now=NOW, fresh=False, read=mine)
    await copy.tasks(TEAM, now=NOW + timedelta(minutes=10), fresh=False, read=team)
    await copy.tasks(TEAM, now=NOW + FORGET_AFTER - timedelta(seconds=1), fresh=False, read=team)
    assert copy.known("501") is not None  # Mine was asked for 59:59 ago: kept
    await copy.tasks(TEAM, now=NOW + FORGET_AFTER, fresh=False, read=team)
    assert copy.known("501") is None  # an hour: let go
    assert copy.known("508") is not None  # My team was asked for a second ago
    await copy.tasks(MINE, now=NOW + FORGET_AFTER, fresh=False, read=mine)
    assert mine.reads == 2  # asked for again: read again, with no Sync
    assert copy.known("501") is not None


async def test_a_view_being_read_is_kept() -> None:
    copy, slow = TasksCopy(), Reader(item("501"))
    slow.gate = asyncio.Event()
    first = asyncio.create_task(copy.tasks(MINE, now=NOW, fresh=False, read=slow))
    await asyncio.sleep(0)  # Mine's read has started, and waits on HubSpot
    await copy.tasks(TEAM, now=NOW + FORGET_AFTER, fresh=False, read=Reader())
    slow.gate.set()
    kept = await first
    assert kept.state == "ok" and copy.known("501") is not None
    assert slow.reads == 1
