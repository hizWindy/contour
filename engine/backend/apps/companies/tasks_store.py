"""Our own records the Tasks page reads (PLAN-V33 Part 3): the tasks Contour gave others in a
person's name (Assigned by me), and for one task's side panel (T3-3) who made it in Contour, its
company's last contact and its deal. Reads only: nothing here writes, and HubSpot is never asked.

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
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import String, and_, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals.stages import stage_kind
from apps.companies.notes import MELBOURNE
from apps.companies.tables import CallNote, MeetingForm
from core.auth.models import User
from core.hubspot.models import HubSpotCompany, HubSpotDeal, HubSpotWrite
from core.hubspot.tasks import LIST_CAP

APP: Final = "companies"
ASSISTANT_TASK: Final = "assistant_task"  # as assistant_tasks.TASK_SUBJECT
CALL_NOTE: Final = "call_note"
PRE_READ: Final = "meeting_form"
TASK_STEP: Final = "task:"
WRITES_READ: Final = 2_000  # the newest writes in a person's name looked at (TBC)
MAKERS_READ: Final = 5  # the writes looked at for one task's maker
FYI_STEP: Final = "fyi"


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


# --- One task's side panel (T3-3) -----------------------------------------------------------------


@dataclass(frozen=True)
class Maker:
    """Who made a task in Contour, and when."""

    user_id: uuid.UUID
    name: str
    made_at: datetime


def _made_it(steps: Any, task_id: str) -> bool:
    """Whether a write's steps made this task: a done `task:<n>`, or its FYI task."""
    for step in steps if isinstance(steps, list) else []:
        if not isinstance(step, dict) or step.get("status") != "done":
            continue
        name = str(step.get("step") or "")
        if str(step.get("hubspot_id") or "") == task_id and (
            name.startswith(TASK_STEP) or name == FYI_STEP
        ):
            return True
    return False


async def _author(session: AsyncSession, subject: str) -> uuid.UUID | None:
    """The person a write was made in the name of: an Assistant task's maker, a pre-read's
    sender, a call log's maker. None when Contour doesn't know."""
    kind, _, rest = subject.partition(":")
    key = rest.split(":", 1)[0]
    try:
        found = uuid.UUID(key)
    except ValueError:
        return None  # like "anyone": made while sign-in was off
    if kind == ASSISTANT_TASK:
        return found
    if kind == CALL_NOTE:
        return await session.scalar(select(CallNote.made_by).where(CallNote.id == found))
    if kind == PRE_READ:
        return await session.scalar(select(MeetingForm.sent_by).where(MeetingForm.id == found))
    return None


async def maker_of(session: AsyncSession, task_id: str) -> Maker | None:
    """Who made this task in Contour, and when: the person whose write made it (an Assistant
    task, a pre-read they sent, a follow-up or the FYI task of their call log). None: it was
    made in HubSpot itself, or Contour doesn't know who."""
    if not (task_id.isascii() and task_id.isdigit()):
        return None
    subject = HubSpotWrite.subject
    rows = await session.execute(
        select(HubSpotWrite.subject, HubSpotWrite.created_at, HubSpotWrite.result["steps"])
        .where(
            HubSpotWrite.app == APP,
            HubSpotWrite.result.contains({"steps": [{"hubspot_id": task_id}]}),
            or_(
                subject.like(f"{ASSISTANT_TASK}:%"),
                subject.like(f"{CALL_NOTE}:%"),
                subject.like(f"{PRE_READ}:%"),
            ),
        )
        .order_by(HubSpotWrite.created_at, HubSpotWrite.id)
        .limit(MAKERS_READ)
    )
    for made_by, made_at, steps in rows.all():
        if not _made_it(steps, task_id):
            continue
        user_id = await _author(session, made_by)
        if user_id is None:
            continue
        name = await session.scalar(select(User.name).where(User.id == user_id))
        if name:
            return Maker(user_id=user_id, name=name, made_at=made_at)
    return None


async def last_contact_of(session: AsyncSession, company_id: str | None) -> date | None:
    """A company's last contact, from our copy, as Today and the Companies page count it: the
    newer of HubSpot's Last activity date (its Melbourne day) and Last contacted."""
    if company_id is None:
        return None
    row = (
        await session.execute(
            select(HubSpotCompany.last_activity, HubSpotCompany.last_contacted).where(
                HubSpotCompany.hubspot_id == company_id
            )
        )
    ).first()
    if row is None:
        return None
    activity, contacted = row
    days = [contacted, activity.astimezone(MELBOURNE).date() if activity is not None else None]
    known = [day for day in days if day is not None]
    return max(known) if known else None


@dataclass(frozen=True)
class DealFacts:
    """A deal as the side panel shows it, from our copy."""

    id: str
    name: str
    stage: str | None
    amount_aud: Decimal | None
    hubspot_url: str | None


async def deal_of(
    session: AsyncSession, deal_ids: Sequence[str], company_id: str | None
) -> DealFacts | None:
    """The task's deal: the first deal it is linked to in HubSpot that our copy has, else its
    company's only open deal (none, or two or more: no deal)."""
    wanted = [deal_id for deal_id in deal_ids if deal_id]
    rows: list[HubSpotDeal] = []
    if wanted:
        rows = list(
            await session.scalars(
                select(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id.in_(wanted))
            )
        )
        rows.sort(key=lambda deal: wanted.index(deal.hubspot_deal_id))
    if not rows and company_id is not None:
        found = await session.scalars(
            select(HubSpotDeal).where(HubSpotDeal.hubspot_company_id == company_id)
        )
        open_deals = [deal for deal in found if stage_kind(deal.stage) == "open"]
        rows = open_deals if len(open_deals) == 1 else []
    if not rows:
        return None
    deal = rows[0]
    return DealFacts(
        id=deal.hubspot_deal_id,
        name=deal.name,
        stage=deal.stage,
        amount_aud=deal.amount_aud,
        hubspot_url=deal.hubspot_url,
    )
