"""A person's own AI work, for the top bar's sign (PLAN-V31 T2-4, choices 19 and 20).

`GET /api/v1/ai/work` lists the AI tasks the person started that are running now, and those that
finished in the last 10 minutes (`FINISHED_MINUTES`). `GET /api/v1/running` (core/api/running.py,
PLAN-V36) reads it too, as "Yours", and the website shows "Running: 2" from it and, when a task
ends while the person is on another page, "Deal review ready: Northwind".

The core never imports a project: each project hands over its kinds of AI work in
`AppSpec.ai_work`, one `AiWorkPart` a kind, like Companies' deal reviews or the Lead Finder's
runs. Each part reads its own rows in one small query, so the route stays cheap when the website
asks every 5 seconds.

- **Own only.** Signed in: what the person started (a row's `made_by`, a run's `started_by`).
  With sign-in off nobody is signed in: what nobody signed in started, never a schedule's run or
  the morning search ahead's preps and pre-reads. The morning deal reviews (PLAN-V31 T1-4, off by
  default) are the one exception: a review keeps no trigger, so with sign-in off they show too
  (TBC). Signed in, no morning job's work ever shows.
- **Ticks.** A kind is read only for someone with one of its ticks, as the page its link opens
  needs one. Sign-in off and admins have them all.
- **Read only.** A task a restart left running shows as failed, with its kind's own words, as its
  page says once opened. Nothing here writes.
- **Everyone's work** (PLAN-V36 T5-1, choice 17): `WorkAsk.others` reads what everyone else
  started instead, for the Platform admin's "Everyone's work" in the top bar's Running list
  (`core/api/running.py`). Each item says who started it (`by`). Never a job's: a row nobody
  started stays out, as for anyone's own list.

`StageCount` is the number a running task's own answer adds to its stage, for "what AI is doing
now": "Reading 12 news items" (choice 14).
"""

import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Final, Literal

from fastapi import FastAPI
from pydantic import Field
from sqlalchemy import ColumnElement, and_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from core.api.models import OutModel

if TYPE_CHECKING:
    from core.apps import AppSpec

FINISHED_MINUTES: Final = 10  # a finished task stays in the list this long (choice 20)
MOST: Final = 20  # the most in the list: the running ones first

AiKind = Literal[
    "deal_review",
    "call_prep",
    "pre_read",
    "call_notes",
    "research",
    "lead_finder_run",
    "weekly_report",  # a rep's own "Draft it now" (PLAN-V35 T5-2), never Friday's job
    "card_coding",  # Finance's code suggestions for a card statement (PLAN-V35 T3-3)
    "week_summary",  # "Write it again" on Calendar's summary (PLAN-V41 T2-6), never the job's
    "thank_you",  # the email drafted after a person sends a meeting's notes (PLAN-V41 T3-4)
    "day_plan",  # "Plan the rest of my day" (PLAN-V41 T3-5), never the job's
]
AiStatus = Literal["running", "ready", "failed"]


class StageCount(OutModel):
    """What a running AI task reads now, for "Reading 12 news items" (choice 14). A task sends one
    only while it runs, and only with something to count."""

    what: Literal["calls", "news_items"] = Field(
        description="`calls`: a deal review's calls with the company. `news_items`: the saved "
        "news and web pages call prep reads about the company"
    )
    count: int = Field(ge=1, description="How many. Never 0: with none, no count is sent")


@dataclass(frozen=True)
class WorkAsk:
    """Whose work a part reads, and when it is."""

    user_id: uuid.UUID | None  # None: sign-in is off, so the work nobody signed in started
    now: datetime
    may: Callable[[str], bool]  # whether the person has a tick, like "companies.research"
    app: FastAPI  # the backend, for its runners: a task none of them runs may be stuck
    # Everyone else's work instead of the person's own: the Platform admin's "Everyone's work"
    # (PLAN-V36 choice 17). Only what someone started, never what nobody did.
    others: bool = False

    @property
    def since(self) -> datetime:
        """A finished task is listed when it finished at or after this."""
        return self.now - timedelta(minutes=FINISHED_MINUTES)


@dataclass(frozen=True)
class WorkItem:
    """One AI task, as the top bar lists it."""

    kind: AiKind
    id: uuid.UUID
    subject: str  # what it works on, like "Northwind"
    status: AiStatus
    started_at: datetime
    link: str  # the website page that shows it, like "/deals/501"
    stage: int | None = None  # how many of its steps are done. None: a kind with no steps
    steps: int | None = None  # how many steps it has
    finished_at: datetime | None = None
    error: str | None = None  # why it failed, in plain words
    by: uuid.UUID | None = None  # who started it. None: nobody signed in did


def whose(started_by: InstrumentedAttribute[uuid.UUID | None], ask: WorkAsk) -> ColumnElement[bool]:
    """The rows a part reads, by the column of who started each: the person's own (with sign-in
    off, what nobody signed in started), or with `ask.others`, what anyone else started."""
    if ask.others:
        someone = started_by.is_not(None)
        return someone if ask.user_id is None else and_(someone, started_by != ask.user_id)
    return started_by.is_(None) if ask.user_id is None else started_by == ask.user_id


type WorkReader = Callable[[AsyncSession, WorkAsk], Awaitable[Sequence[WorkItem]]]


@dataclass(frozen=True)
class AiWorkPart:
    """One kind of a project's AI work.

    `read` gives the person's own tasks of this kind that are running now or finished since
    `ask.since`, at most `MOST`, in one small query. It never writes. `ticks`: the person needs
    one of them, or the kind isn't read at all.
    """

    kind: AiKind
    ticks: tuple[str, ...]
    read: WorkReader


@dataclass(frozen=True)
class MyWork:
    items: list[WorkItem]  # the running ones first, then the finished, each newest first
    running: int


def _ended(item: WorkItem) -> datetime:
    return item.finished_at or item.started_at


async def my_work(session: AsyncSession, specs: Sequence["AppSpec"], ask: WorkAsk) -> MyWork:
    """The person's AI work from every project: the running ones first, then those finished in
    the last 10 minutes, each newest first, at most `MOST`."""
    found: list[WorkItem] = []
    for spec in specs:
        for part in spec.ai_work:
            if any(ask.may(tick) for tick in part.ticks):
                found.extend(await part.read(session, ask))
    running = sorted(
        (item for item in found if item.status == "running"),
        key=lambda item: item.started_at,
        reverse=True,
    )
    finished = sorted(
        (item for item in found if item.status != "running"),
        key=_ended,
        reverse=True,
    )
    return MyWork(items=(running + finished)[:MOST], running=len(running))
