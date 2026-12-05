"""Our own records the Tasks page reads (PLAN-V33 Part 3): the tasks Contour gave others in a
person's name (Assigned by me). Reads only: nothing here writes, and HubSpot is never asked.

**Assigned by me** (choice 17) comes from Contour's own writes (`core.hubspot_writes`). Each
write's steps hold the HubSpot id of each task it made (`task:1`, `task:2` ...), and its request
says whom each task was for (the task's own owner, else the write's). The writes made in a
person's name are:
- an Assistant task (`assistant_task:<person>:<key>`, assistant_tasks.py);
- a pre-read's tasks (`meeting_form:<form id>:...`) on the forms they sent (`sent_by`);
- a call log's follow-ups (`call_note:<note id>`, `call_note:<note id>:2` ...) on their call
  logs (`made_by`).
Only a task for someone else counts: one for the person's own HubSpot owner, or for nobody, isn't
given to anyone. The FYI task to a company's owner after a call (the step `fyi`) isn't a task
given: it isn't counted. A write's bodies (a call's words, a note) are never read: only its
request's owners and tasks, and its steps.
"""

import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Final

from sqlalchemy import String, and_, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.tables import CallNote, MeetingForm
from core.hubspot.models import HubSpotWrite
from core.hubspot.tasks import LIST_CAP

APP: Final = "companies"
ASSISTANT_TASK: Final = "assistant_task"  # as assistant_tasks.TASK_SUBJECT
CALL_NOTE: Final = "call_note"
PRE_READ: Final = "meeting_form"
TASK_STEP: Final = "task:"
WRITES_READ: Final = 2_000  # the newest writes in a person's name looked at (TBC)


@dataclass(frozen=True)
class Given:
    """A task Contour made in a person's name for someone else."""

    task_id: str  # HubSpot's
    owner_id: str  # whom it was for, as the write sent it
    made_at: datetime


def _tasks_of(
    made_at: datetime, writer_owner: Any, tasks: Any, steps: Any, me: str | None
) -> Iterator[Given]:
    """The tasks one write made for someone else: each `task:<n>` step that is done, with
    HubSpot's id, whose task in the request was for another owner."""
    asked = tasks if isinstance(tasks, list) else []
    for step in steps if isinstance(steps, list) else []:
        if not isinstance(step, dict) or step.get("status") != "done":
            continue
        name = str(step.get("step") or "")
        number = name.removeprefix(TASK_STEP)
        task_id = str(step.get("hubspot_id") or "").strip()
        if not (name.startswith(TASK_STEP) and number.isdigit() and task_id.isdigit()):
            continue
        index = int(number) - 1
        task = asked[index] if 0 <= index < len(asked) and isinstance(asked[index], dict) else {}
        owner = str(task.get("owner_id") or writer_owner or "").strip()
        if owner and owner != me:
            yield Given(task_id=task_id, owner_id=owner, made_at=made_at)


async def gave(
    session: AsyncSession, user_id: uuid.UUID, me: str | None, *, cap: int = LIST_CAP
) -> list[Given]:
    """The tasks Contour made in this person's name for someone else, newest first, each once,
    at most `cap`. `me`: their HubSpot owner, whose own tasks don't count (None: not linked, or
    no HubSpot user). One read of the newest 2,000 writes in their name (TBC)."""
    part = func.split_part(HubSpotWrite.subject, ":", 2)
    notes = select(cast(CallNote.id, String)).where(CallNote.made_by == user_id)
    forms = select(cast(MeetingForm.id, String)).where(MeetingForm.sent_by == user_id)
    request = HubSpotWrite.plan["request"]
    rows = await session.execute(
        select(
            HubSpotWrite.created_at,
            request["owner_id"].astext,
            request["tasks"],
            HubSpotWrite.result["steps"],
        )
        .where(
            HubSpotWrite.app == APP,
            or_(
                HubSpotWrite.subject.like(f"{ASSISTANT_TASK}:{user_id.hex}:%"),
                and_(HubSpotWrite.subject.like(f"{CALL_NOTE}:%"), part.in_(notes)),
                and_(HubSpotWrite.subject.like(f"{PRE_READ}:%"), part.in_(forms)),
            ),
        )
        .order_by(HubSpotWrite.created_at.desc(), HubSpotWrite.id)
        .limit(WRITES_READ)
    )
    found: dict[str, Given] = {}
    for made_at, writer_owner, tasks, steps in rows.all():
        for given in _tasks_of(made_at, writer_owner, tasks, steps, me):
            found.setdefault(given.task_id, given)
            if len(found) >= cap:
                return list(found.values())
    return list(found.values())
