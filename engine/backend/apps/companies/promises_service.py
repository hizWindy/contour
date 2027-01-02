"""What the pages see of what we promised, and its buttons (PLAN-V41 T3-3, choice 35).

- **Where:** a meeting's row ("2 promises"), the top of its pre-read, and its brief (3 at most).
  Each is about the meeting's company: the promises we made them in the last 90 days that are still
  open, the soonest day first. Everyone with the Meetings tick sees the same ones.
- **Only Contour's own people see them.** They aren't part of a pre-read that is sent, of an invite,
  or of anything else that goes to a client.
- **The buttons:** "Done" and "Not a promise" (`decide`), each with an Undo that opens it again. And
  "Make it a task": the app's own task form makes the task, after its own 5 seconds to undo, and
  then tells us which one it made (`join_task`). Nothing here writes to HubSpot.
- **"Looks done"** follows the task in HubSpot, as the last look found it (`promises_tasks.py`).
  When HubSpot didn't answer that look, the list says so. A person says when a promise is done.
- **Switched off,** the helper shows nothing at all (choice 29): no list and no count.
"""

import uuid
from collections.abc import Sequence
from datetime import date, datetime, timedelta
from typing import Final, Literal

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import promises_store as store
from apps.companies.assistant_tasks import APP, write_subject
from apps.companies.helper_models import Promise
from apps.companies.promises import LOOK_BACK
from apps.companies.schemas import MeetingItem, Out
from apps.companies.today import day_words
from apps.companies.today_store import people_names
from apps.companies.today_tiles import shown_name
from apps.companies.weekly_compare import copied_at
from core.ai_notes import MELBOURNE
from core.api.errors import Problem
from core.auth.models import User
from core.auth.sessions import AuthContext
from core.config import Settings
from core.hubspot.connection import hubspot_set_up
from core.hubspot.models import HubSpotWrite
from core.hubspot.written_notes import LANDED, tasks_of

PAGE_SIZE: Final = 20
PAGE_MAX: Final = 50

NOT_CHECKED: Final = (
    "HubSpot was slow, so its tasks weren't checked. One of these may be done already."
)
# A promise read this recently has its task looked for right now.
STILL_LOOKING: Final = timedelta(minutes=1)
SOURCE_WORDS: Final = {"call": "call", "meeting": "meeting", "note": "meeting"}

PromiseState = Literal["open", "done", "not_a_promise"]


class PromiseOut(Out):
    """One thing Contour said it would do for a client."""

    id: uuid.UUID
    words: str = Field(
        description="What we said we would do, 160 letters at most, like 'Send the revised floor "
        "plan'. The row's first line, and what 'Make it a task' puts in the task form"
    )
    quote: str = Field(
        description="The words in the note that show it, as they were written. The row shows them "
        "when it is opened, so a person can check the promise"
    )
    said: str = Field(
        description="Where it is from, ready to show under `words`: 'From your call on 11 Dec', "
        "'From Priya's meeting on 11 Dec', or 'From a call on 11 Dec' when we don't know whose it "
        "was"
    )
    source: Literal["call", "meeting"] = Field(description="What `said` is about, for its icon")
    said_at: datetime = Field(description="When that call or meeting was")
    due_on: date | None = Field(
        description="The day it names, worked out by code from the note's own words. Shown as 'By "
        "18 Dec', and the day 'Make it a task' starts with (a day that has passed can't be a "
        "task's day: the form then starts with today). None: the note names no day, so show none"
    )
    late: bool = Field(
        description="That day has passed, in Melbourne, and its task isn't done: the row shows it "
        "as late"
    )
    state: PromiseState = Field(
        description="open, or what a person said of it: done or not_a_promise. The list has open "
        "ones only. After a button, the answer has the new one, and the row goes, with an Undo"
    )
    task_state: Literal["open", "done"] | None = Field(
        description="Its task in HubSpot, when we last looked. None: it has none, so the row "
        "offers 'Make it a task'. open: it has one, so the row says 'In HubSpot tasks' and "
        "doesn't offer another. done: the row says 'Looks done', and 'Done' takes it off the list"
    )


class CompanyPromises(Out):
    """What we promised one company."""

    on: bool = Field(
        description="False: this helper is switched off, so the page shows nothing of it, not even "
        "a heading"
    )
    promises: list[PromiseOut] = Field(
        description="The open ones of the last 90 days: the soonest day first (late ones are at "
        "the top), then the ones with no day, the newest first. Empty while `on`: show nothing"
    )
    total: int = Field(
        description="How many are open, also past `limit`: 'And 2 more' when it is higher than "
        "what is shown"
    )
    sentence: str | None = Field(
        description="One plain line to show under the list: HubSpot didn't answer when we looked "
        "for the tasks, so a promise may be done already. None: nothing to say"
    )
    copied_at: datetime | None = Field(
        description="How new our copy of HubSpot is: a call logged there later isn't read yet. "
        "None: nothing was copied"
    )


class PromiseDecisionIn(BaseModel):
    """What a person says of a promise."""

    model_config = ConfigDict(extra="forbid")

    state: PromiseState = Field(
        description="done ('Done'), not_a_promise ('Not a promise'), or open (Undo)"
    )


class PromiseTaskIn(BaseModel):
    """The task that was made for a promise."""

    model_config = ConfigDict(extra="forbid")

    write_id: uuid.UUID = Field(
        description="The `id` in the answer of POST /companies/assistant/tasks, once the task form "
        "has sent it"
    )


def not_found() -> Problem:
    return Problem(
        404,
        "We can't find that promise",
        "It may have been removed. Open the meeting again.",
        code="promise_not_found",
    )


def no_such_task() -> Problem:
    return Problem(
        422,
        "That task can't be joined to this promise",
        "It isn't a task you made for this company, or HubSpot doesn't have it yet. Open the "
        "meeting again in a minute.",
        code="promise_task_unknown",
    )


# --- Saying one ----------------------------------------------------------------------------------


def said_words(
    source: str, said_on: date, today: date, *, mine: bool = False, name: str | None = None
) -> str:
    """Where a promise is from, in words."""
    whose = "your" if mine else f"{name}'s" if name else "a"
    return f"From {whose} {SOURCE_WORDS[source]} on {day_words(said_on, today)}"


async def _shown(
    session: AsyncSession, promises: Sequence[Promise], user: User | None, now: datetime
) -> list[PromiseOut]:
    today = now.astimezone(MELBOURNE).date()
    names = await people_names(session, [one.owner_id or "" for one in promises], [])

    def is_mine(one: Promise) -> bool:
        if user is None:
            return False
        linked = user.hubspot_owner_id is not None and one.owner_id == user.hubspot_owner_id
        return linked or one.user_id == user.id

    def first_name(one: Promise) -> str | None:
        name = shown_name(names.owners.get(one.owner_id or ""))
        return name.split()[0] if name else None

    return [
        PromiseOut(
            id=one.id,
            words=one.words,
            quote=one.quote,
            said=said_words(
                one.source,
                one.said_at.astimezone(MELBOURNE).date(),
                today,
                mine=is_mine(one),
                name=first_name(one),
            ),
            source="call" if one.source == "call" else "meeting",
            said_at=one.said_at,
            due_on=one.due_on,
            late=one.due_on is not None and one.due_on < today and one.task_state != "done",
            state=one.state,
            task_state=one.task_state if one.task_state in ("open", "done") else None,
        )
        for one in promises
    ]


# --- Reading them --------------------------------------------------------------------------------


async def company_promises(
    session: AsyncSession,
    app: FastAPI,
    user: User | None,
    settings: Settings,
    company_key: str,
    *,
    limit: int,
    now: datetime,
) -> CompanyPromises:
    """What we promised this company, for its meeting, pre-read and brief."""
    if not settings.ai_promises_enabled:
        return CompanyPromises(on=False, promises=[], total=0, sentence=None, copied_at=None)
    found = await store.open_at(session, company_key, since=now - LOOK_BACK)
    unread = hubspot_set_up(app) and any(
        one.task_checked_at is None and now - one.created_at > STILL_LOOKING for one in found
    )
    return CompanyPromises(
        on=True,
        promises=await _shown(session, found[:limit], user, now),
        total=len(found),
        sentence=NOT_CHECKED if unread else None,
        copied_at=await copied_at(session),
    )


async def mark_promises(
    session: AsyncSession, settings: Settings, items: Sequence[MeetingItem], now: datetime
) -> None:
    """Sets `promises` on each meeting of a list: how many its company is still waiting for."""
    if not settings.ai_promises_enabled:
        return
    companies = {item.meeting.company_id for item in items if item.meeting.company_id}
    counts = await store.counts(session, companies, since=now - LOOK_BACK)
    for item in items:
        item.promises = counts.get(item.meeting.company_id or "", 0)


# --- The buttons ---------------------------------------------------------------------------------


async def decide(
    session: AsyncSession,
    user: User | None,
    promise_id: uuid.UUID,
    state: PromiseState,
    now: datetime,
) -> PromiseOut:
    """ "Done", "Not a promise", and Undo. Pressed twice, it changes nothing. The caller commits."""
    promise = await store.get(session, promise_id)
    if promise is None:
        raise not_found()
    if promise.state != state:
        decided = state != "open"
        promise.state = state
        promise.decided_by = user.id if decided and user is not None else None
        promise.decided_at = now if decided else None
        await session.flush()
    (shown,) = await _shown(session, [promise], user, now)
    return shown


def _task_made(
    write: HubSpotWrite | None, auth: AuthContext | None, company_key: str
) -> str | None:
    """The id HubSpot gave the one task this write made, when the asking person made it for this
    company with the app's task form."""
    if write is None or write.app != APP or write.status not in LANDED:
        return None
    mine = write.subject.startswith(write_subject(auth, ""))
    if not mine or write.hubspot_company_id != company_key:
        return None
    return next((task.id for task in tasks_of(write)), None)


async def join_task(
    session: AsyncSession,
    auth: AuthContext | None,
    promise_id: uuid.UUID,
    write_id: uuid.UUID,
    now: datetime,
) -> PromiseOut:
    """ "Make it a task", once the task form has made it: the promise keeps the task's id. Nothing
    goes to HubSpot. Twice is fine. The caller commits."""
    promise = await store.get(session, promise_id)
    if promise is None:
        raise not_found()
    task_id = _task_made(await session.get(HubSpotWrite, write_id), auth, promise.company_key)
    if task_id is None:
        raise no_such_task()
    if promise.hubspot_task_id != task_id:
        promise.hubspot_task_id, promise.task_link = task_id, "made"
        promise.task_state, promise.task_checked_at = "open", now
        await session.flush()
    (shown,) = await _shown(session, [promise], auth.user if auth is not None else None, now)
    return shown
