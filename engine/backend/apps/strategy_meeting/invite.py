"""Send the invite (PLAN-V38 T6-5): one of a head start's free times, booked in the owner's own
Outlook calendar through Calendar (core's hook, `core/own_bookings.py`), then the action ticked
done through Actions' own path (`action_changes.change_one`), so its HubSpot task is done too.

- **Only the owner sends it,** from their own Outlook, with the Book meetings in Outlook tick,
  and never as a Viewer (Calendar checks the tick again). The time must be one the head start
  offered, still an hour away at least, and clear of the meetings they booked since.
- **One meeting an action:** the send key is the action's own, so a second click, or a retry
  after a lost answer, books nothing new: Calendar answers with the meeting it booked.
- **Booked, then ticked:** a tick that fails (HubSpot doesn't answer, or sending to it is off)
  leaves the meeting booked, and the answer says so in plain words (`where` None). Sending again
  books nothing new and tries the tick again.
- **Outlook didn't answer:** 503 with Retry-After, and nothing is ticked. Sending again looks in
  the calendar first, so it books once.

The person holds no database connection while Outlook or HubSpot answers. Log lines hold ids and
codes only: never a name, an address or a time.
"""

import logging
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import action_changes, action_store, head_start_store
from apps.strategy_meeting.action_changes import Refused
from apps.strategy_meeting.actions import Viewer
from apps.strategy_meeting.head_start_view import (
    BOOKED_READ,
    NEEDS_TICK,
    NOTICE,
    booking_title,
    saved_slots,
    still_fits,
)
from apps.strategy_meeting.schemas import StrategyChangeWhere, StrategyFreeTimeOut
from apps.strategy_meeting.tables import WrittenAhead
from core import own_bookings
from core.api.errors import Problem
from core.config import Settings
from core.own_bookings import BookAsk, Booked, OwnBooking

log = logging.getLogger(__name__)

KEY_PREFIX: Final = "strategy-action:"  # the send key and Calendar's source_ref: one an action
RETRY_AFTER: Final = "30"
NOT_BOOKED: Final = "Calendar couldn't book it just now. Try again in a moment."


@dataclass(frozen=True)
class Invited:
    """What Send the invite did."""

    action_id: uuid.UUID
    booked: bool
    where: StrategyChangeWhere | None  # where the tick was made. None: it wasn't
    words: str


def not_yours(owner: str | None) -> Problem:
    who = owner.split()[0] if owner and owner.split() else "the person this action is for"
    return Problem(
        403,
        "Not your invite",
        f"Only {who} can send this invite, from their own Outlook.",
        code="not_your_invite",
    )


def not_allowed() -> Problem:
    return Problem(403, "You can't book meetings", NEEDS_TICK, code="booking_not_allowed")


def not_open() -> Problem:
    return Problem(
        409,
        "This action isn't open",
        "This action is done already, so there's nothing to book. Book a meeting in Calendar if "
        "you still need one.",
        code="action_not_open",
    )


def no_free_times() -> Problem:
    return Problem(
        409,
        "No free times to book",
        "This action has no free times to book now. Book the meeting in Calendar instead.",
        code="no_free_times",
    )


def not_offered() -> Problem:
    return Problem(
        422,
        "Not one of the free times",
        "That time isn't one of the free times offered. Pick one of them.",
        code="time_not_offered",
    )


def too_late() -> Problem:
    return Problem(
        409,
        "That time is too close",
        "That time has passed, or starts within the hour. Book the meeting in Calendar instead.",
        code="time_passed",
    )


def taken() -> Problem:
    return Problem(
        409,
        "That time is taken",
        "You have a meeting booked at that time now. Pick another time.",
        code="time_taken",
    )


def calendar_off() -> Problem:
    return Problem(
        409,
        "Calendar isn't set up",
        "Booking meetings in Outlook isn't set up here yet. An admin can set it up.",
        code="calendar_off",
    )


def _times_of(head: WrittenAhead | None, what: str, owner_id: uuid.UUID | None) -> dict[str, Any]:
    """The head start's saved data, while it offers free times: ready, written by AI, and it
    still fits the action. Empty: there's none."""
    if head is None or head.status != "ready" or not head.ai_written:
        return {}
    extra = head.extra or {}
    if extra.get("kind") != "times" or not isinstance(extra.get("times"), dict):
        return {}
    return extra if still_fits(extra, what, owner_id) else {}


def _ours(one: OwnBooking, extra: Mapping[str, Any], slot: StrategyFreeTimeOut) -> bool:
    """A meeting the owner booked that is this action's own: booked from here before (the tick
    didn't go), or a retry after a lost answer (the same time, company and guest)."""
    before = extra.get("booking")
    if isinstance(before, dict) and before.get("id") == str(one.id):
        return True
    times = extra.get("times") or {}
    return (
        (one.starts_at, one.ends_at) == (slot.starts_at, slot.ends_at)
        and one.company_id == extra.get("company_id")
        and one.contact_id == times.get("contact_id")
    )


def _id(value: Any) -> str | None:
    """One of HubSpot's ids, as the head start saved it."""
    return value if isinstance(value, str) and value else None


async def _remember(
    session: AsyncSession, action_id: uuid.UUID, booked: Booked, now: datetime
) -> None:
    """Keeps the meeting on the head start, so the action shows it was booked from here."""
    head = (await head_start_store.rows(session, [action_id])).get(action_id)
    if head is not None:
        booking = {"id": str(booked.booking_id), "when": booked.when_label}
        head.extra = {**(head.extra or {}), "booking": booking}
        head.updated_at = now
    await session.commit()


async def send_invite(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    *,
    action_id: uuid.UUID,
    starts_at: datetime,
    viewer: Viewer,
    now: datetime,
) -> Invited:
    """Books the chosen free time, then ticks the action done (see the module text). Raises
    `Problem` in plain words."""
    row = (await action_store.rows(session, [action_id])).get(action_id)
    if row is None:
        raise action_changes.not_found().problem
    action = row.action
    look = viewer.head_starts
    if viewer.user_id is None or action.owner_id != viewer.user_id:
        raise not_yours(row.owner_name)
    if look is None or not look.books:
        raise not_allowed()
    head = (await head_start_store.rows(session, [action_id])).get(action_id)
    if action.status != "open":
        before = (head.extra or {}).get("booking") if head is not None else None
        if isinstance(before, dict):  # booked from here, and ticked: a retry
            when = before.get("when") or "the time you picked"
            return Invited(action.id, True, "nothing", f"Booked already, for {when}. It's done.")
        raise not_open()
    extra = _times_of(head, action.what, action.owner_id) if look.on else {}
    if not extra:
        raise no_free_times()
    times: Mapping[str, Any] = extra["times"]
    raw = times.get("slots")
    offered = saved_slots(raw if isinstance(raw, list) else [])
    slot = next((one for one in offered if one.starts_at == starts_at), None)
    if slot is None:
        raise not_offered()
    if slot.starts_at < now + NOTICE:
        raise too_late()
    booked_since = await own_bookings.upcoming(
        session, look.specs, viewer.user_id, now, limit=BOOKED_READ
    )
    for one in booked_since or []:
        clash = one.starts_at < slot.ends_at and slot.starts_at < one.ends_at
        if clash and not _ours(one, extra, slot):
            raise taken()
    ask = BookAsk(
        send_key=f"{KEY_PREFIX}{action.id}",
        source_ref=f"{KEY_PREFIX}{action.id}",
        title=booking_title(times),
        starts_at=slot.starts_at,
        ends_at=slot.ends_at,
        place_kind=str(times.get("place_kind") or "their_office"),
        place=times.get("place") if isinstance(times.get("place"), str) else None,
        company_id=_id(extra.get("company_id")),
        contact_id=_id(times.get("contact_id")),
        deal_id=_id(extra.get("deal_id")),
    )
    await session.commit()  # Calendar commits as it goes: nothing of ours is held
    booked = await own_bookings.book(session, look.specs, app, settings, viewer.user_id, now, ask)
    if booked is None:
        raise calendar_off()
    if not booked.booked:
        log.info(
            "strategy_invite_not_booked", extra={"action_id": str(action.id), "code": booked.code}
        )
        raise Problem(
            booked.status,
            booked.title or "Not booked",
            booked.words or NOT_BOOKED,
            code=booked.code,
            headers={"Retry-After": RETRY_AFTER} if booked.status == 503 else None,
        )
    await _remember(session, action.id, booked, now)
    log.info("strategy_invite_booked", extra={"action_id": str(action.id)})
    name = times.get("contact_name") or "them"
    lead = f"Booked for {booked.when_label}, and the invite went to {name}."
    try:
        changed = await action_changes.change_one(
            session, app, settings, action_id=action.id, change="done", viewer=viewer, now=now
        )
    except Refused as refused:
        why = refused.problem.detail or refused.problem.title
        return Invited(action.id, True, None, f"{lead} {why}")
    return Invited(action.id, True, changed.where, f"{lead} {changed.words}")
