"""Send to {owner} (PLAN-V40 T2-3, choice 18): one HubSpot task that hands a deal's gaps to its
owner. The routes are in api_deals.py.

- **The words are made by code** (`gaps.py`) from the deal as it is now: "Fix 4 things on {deal}
  in HubSpot", one line a gap, due in 2 working days (TBC, A6). The website sends no words, only
  its Idempotency-Key, so nobody can put other words in the task.
- **It goes through the task route's own code** (`assistant_tasks.preview_task` and `add_task`):
  the check reads the company in HubSpot and saves the write as previewed, the send previews
  again and writes through core's activity writer, and the same person's same key is one write,
  so a double press adds one task. A send that timed out is looked for, never sent again blind.
  The task is linked to the deal and its company, and Today and Tasks show it at once.
- **The send sends what the check showed, or nothing** (T2-5, findings 1 and 6). The send works
  the task out again from the deal as it is now, and compares it with the write the check saved
  under the key (`as_checked`): the deal and its company, who it is for, its subject, its words
  and its day. Any of them different (a review landed during the 5-second hold, or the deal's
  owner changed), no check under the key, or a key whose write is for another deal: 409
  `gaps_changed`, and nothing is sent. A write already on its way, part written or uncertain
  carries on with what it was checked with, so a send that timed out is still looked for.
- **For the deal's owner,** who must be an active HubSpot owner (409 `owner_not_active`
  otherwise). A deal with no owner has nobody to send to (409 `deal_has_no_owner`).
- **Who may send:** not a Viewer (the route's guard, 403), and not an account marked No HubSpot
  user (409 `no_hubspot_user`): the page hides the button for both.
- **While HubSpot can't be written,** the check answers with the task's words and `can_write`
  false, and asks HubSpot nothing, so the page offers Copy. The send answers 409
  `hubspot_writing_off`, and nothing is sent.
- No database connection is held while HubSpot answers (the task code commits first). Log lines
  hold ids and states only.
"""

import logging
from collections.abc import Mapping
from datetime import datetime
from typing import Any

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import assistant_tasks
from apps.companies.assistant import CommandLimit
from apps.companies.assistant_schemas import AssistantTaskIn
from apps.companies.deals import review as reviews
from apps.companies.deals import service, store
from apps.companies.deals.checks import MELBOURNE
from apps.companies.deals.gaps import DealGap, GapsTask
from apps.companies.deals.review import ReviewRunner
from apps.companies.deals.schemas import GapsSendOut
from apps.companies.deals.visibility import DealAccess
from apps.companies.note_batch import ActivityWriter
from apps.companies.note_store import sending_state
from apps.companies.today import TaskCopy
from core.api.access import viewer_read_only
from core.api.errors import Problem
from core.config import Settings
from core.hubspot.activities import ActivityRequest
from core.hubspot.models import HubSpotWrite
from core.hubspot.owners import hubspot_user
from core.hubspot.writer import OPEN, WriteOut, latest_write, write_out

log = logging.getLogger(__name__)


# --- The words (PLAN-V15 "Words for errors": what happened, then one thing to do) ----------------


def no_hubspot_user() -> Problem:
    return Problem(
        409,
        "You don't have a HubSpot user",
        "Your account has no HubSpot user, so it can't send a task to HubSpot. Ask a teammate "
        "to send it.",
        code="no_hubspot_user",
    )


def nothing_to_fix() -> Problem:
    return Problem(
        409,
        "Nothing to fix",
        "HubSpot is up to date on this deal now, so no task was made. Reload the page to see it.",
        code="nothing_to_fix",
    )


def deal_has_no_owner() -> Problem:
    return Problem(
        409,
        "This deal has no owner",
        "This deal has no owner in HubSpot, so there is nobody to send it to. Add its owner in "
        "HubSpot, then press Sync.",
        code="deal_has_no_owner",
    )


def owner_not_active() -> Problem:
    return Problem(
        409,
        "The owner isn't active in HubSpot",
        "The deal's owner isn't an active HubSpot user, so a task can't go to them. Copy the "
        "list instead.",
        code="owner_not_active",
    )


def gaps_changed() -> Problem:
    """The send isn't what the check showed, there was no check under the key, or the key's
    write is for another deal (T2-5): nothing was sent."""
    return Problem(
        409,
        "The list changed",
        "The list changed since you checked it. Check it again, then send.",
        code="gaps_changed",
    )


# --- The task, made by code -----------------------------------------------------------------------


async def _checked(
    session: AsyncSession,
    access: DealAccess,
    deal_id: str,
    *,
    app: FastAPI,
    settings: Settings,
    runner: ReviewRunner,
    now: datetime,
) -> tuple[list[DealGap], GapsTask, AssistantTaskIn, bool]:
    """The deal's gaps as they are now, the task in words, the task as the task route takes it,
    and whether the deal's owner is active in HubSpot. Raises in plain words when there is
    nothing to send or nobody to send it to."""
    if access.auth is not None and hubspot_user(access.auth.user) == "none":
        raise no_hubspot_user()
    item = await service.one_rated(session, access, deal_id, settings=settings, now=now)
    row = await reviews.current_review(
        session,
        deal_id,
        settings=settings,
        reports=access.reports,
        running=runner.running,
        now=now,
    )
    shown = await service.review_now(session, row) if row is not None else None
    today = now.astimezone(MELBOURNE).date()
    gaps = await service.gaps_of(
        session, access, item, shown, app=app, settings=settings, today=today
    )
    if not gaps.items:
        raise nothing_to_fix()
    owner_id = item.record.deal.owner_id
    if not owner_id:
        raise deal_has_no_owner()
    task = gaps.task
    if task is None:  # a Viewer: the route's guard answers first, so this is never reached
        raise viewer_read_only()
    _, active = await store.owner_state(session, owner_id)
    body = AssistantTaskIn(
        company_key=item.record.deal.hubspot_company_id,
        subject=task.subject,
        body=task.body,
        due=task.due,
        kind="todo",
        owner_id=owner_id,
        deal_id=deal_id,
    )
    return gaps.items, task, body, active


def _what_goes(request: Mapping[str, Any]) -> tuple[object, ...] | None:
    """What reaches HubSpot from a one-task write, read from its request as the write's plan
    keeps it (JSON): the company and the deal it is linked to, who it is for (a teammate, or
    else the rep), its subject, its words and its day. None when it isn't one task."""
    tasks = request.get("tasks")
    if not isinstance(tasks, list) or len(tasks) != 1 or not isinstance(tasks[0], Mapping):
        return None
    task: Mapping[str, Any] = tasks[0]
    return (
        request.get("company_id"),
        request.get("deal_id"),
        task.get("owner_id") or request.get("owner_id"),
        task.get("subject"),
        task.get("body"),
        task.get("due"),
    )


def as_checked(row: HubSpotWrite | None, request: ActivityRequest) -> bool:
    """Whether sending the key's write `row` sends what the person checked, now that the task
    worked out from the deal is `request` (T2-5, findings 1 and 6). Not with no write under the
    key, nor with a write for another deal. A write that is still open (previewed, or failed
    before anything landed) is planned again by the send, so it must say the same as `request`.
    One that is done, on its way, part written or uncertain keeps the request it was checked
    with, and the writer finishes that one: it can't change."""
    if row is None:
        return False
    plan: Mapping[str, Any] = row.plan or {}
    if plan.get("deal_id") != request.deal_id:
        return False
    if row.status not in OPEN:
        return True
    saved = plan.get("request")
    checked = _what_goes(saved) if isinstance(saved, Mapping) else None
    return checked is not None and checked == _what_goes(request.model_dump(mode="json"))


async def preview_send(
    session: AsyncSession,
    access: DealAccess,
    deal_id: str,
    *,
    app: FastAPI,
    settings: Settings,
    runner: ReviewRunner,
    writer: ActivityWriter,
    key: str,
    now: datetime,
) -> GapsSendOut:
    """What Send to {owner} would do: every gap, the task in words, and the task's write saved
    as previewed (one free read of the company in HubSpot). Nothing is sent. While HubSpot can't
    take the task, HubSpot isn't asked and there is no write: the page offers Copy."""
    gaps, task, body, _ = await _checked(
        session, access, deal_id, app=app, settings=settings, runner=runner, now=now
    )
    if not task.can_write:
        return GapsSendOut(gaps=gaps, task=task, write=None)
    write = await assistant_tasks.preview_task(
        session, body, app=app, auth=access.auth, writer=writer, key=key, now=now
    )
    return GapsSendOut(gaps=gaps, task=task, write=write)


async def send(
    session: AsyncSession,
    access: DealAccess,
    deal_id: str,
    *,
    app: FastAPI,
    settings: Settings,
    runner: ReviewRunner,
    writer: ActivityWriter,
    copy: TaskCopy,
    limit: CommandLimit,
    key: str,
    now: datetime,
    tasks: assistant_tasks.TaskChanges | None = None,
) -> tuple[WriteOut, bool]:
    """Sends the task to the deal's owner, once for this person's key: the write, and whether
    this call made it. A key whose task for this deal is already in HubSpot gives that write
    back and asks nothing, even when the gaps have changed since. Otherwise the task goes only
    as the check under this key showed it (`as_checked`), else 409 `gaps_changed`."""
    subject = assistant_tasks.write_subject(access.auth, key)
    known = await latest_write(session, assistant_tasks.APP, subject)
    if known is not None and known.status == "done" and known.plan.get("deal_id") == deal_id:
        return write_out(known), False
    _, _, body, active = await _checked(
        session, access, deal_id, app=app, settings=settings, runner=runner, now=now
    )
    if not active:
        raise owner_not_active()
    if not sending_state(app, settings).ready:  # first: while it's off, a check saves no write
        raise assistant_tasks.writing_off("the task wasn't added")
    request, _ = await assistant_tasks.task_request(
        session, body, auth=access.auth, writer=writer, key=key, now=now
    )
    if known is None:  # a check may have saved it since
        known = await latest_write(session, assistant_tasks.APP, subject)
    else:
        await session.refresh(known)  # as the table has it now
    if not as_checked(known, request):
        log.info(
            "deal_gaps_changed",
            extra={
                "deal_id": deal_id,
                "write_id": str(known.id) if known is not None else None,
                "status": known.status if known is not None else None,
            },
        )
        raise gaps_changed()
    written, new = await assistant_tasks.add_task(
        session,
        body,
        app=app,
        auth=access.auth,
        settings=settings,
        writer=writer,
        copy=copy,
        limit=limit,
        key=key,
        now=now,
        tasks=tasks,
    )
    log.info(
        "deal_gaps_sent",
        extra={"deal_id": deal_id, "write_id": str(written.id), "status": written.status},
    )
    return written, new
