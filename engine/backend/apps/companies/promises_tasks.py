"""The HubSpot task that keeps a promise (PLAN-V41 T3-3, choice 35).

Contour keeps no copy of HubSpot's tasks. So they are asked for in HubSpot (read only, 10 seconds at
most, with no database connection held), and each promise keeps its task's id and state. A promise
whose task is done "looks done": a person still says so.

- **A task made from the same note comes first** (`with_their_tasks`): it went to HubSpot with the
  note, so nothing is asked for. The two share a word that says what, or the day when one of them
  has no such word ("Ring them on Friday").
- **Then a task on the same company with close words** (`match`): two words that say what, or one
  and the same day. It is due on the day the promise was made or later (with no due date: made since
  then), and wasn't done before it. Two that both give a number give the same one: "level 2" isn't
  "level 3".
- **HubSpot is asked** (`check_tasks`) at the end of the job, for the companies met soon and for
  every open promise that has a task, and after a send, for that company.
- **Done, or opened again, in Contour HQ** (`task_changed_here`): each promise of that task follows
  at once, and HubSpot isn't asked. A task closed in HubSpot itself, or by the Strategy meeting,
  waits for the next look.
- **A task HubSpot no longer has** is `gone`, and the promise can get another one. A task made in
  the last hour isn't called gone: HubSpot's search finds a new one a little later.
- **HubSpot too slow, or no answer:** each promise keeps what it had, and `task_checked_at` is
  empty. So the page says that the tasks weren't checked (`promises_service.py`).
"""

import asyncio
import contextlib
import logging
import re
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, timedelta
from typing import Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies import promises_store as store
from apps.companies.helper_models import Promise
from apps.companies.named_companies import name_forms
from apps.companies.note_words import About, about
from apps.companies.promises_store import NewPromise
from core.ai_notes import MELBOURNE
from core.hubspot.client import HubSpotError
from core.hubspot.connection import hubspot_set_up, open_hubspot
from core.hubspot.tasks import LIST_CAP, TaskItem, tasks_by_ids
from core.hubspot.written_notes import WrittenTask

log = logging.getLogger(__name__)

READ_SECONDS: Final = 10.0  # as First calls' late tasks: then the promises go on without them
A_COMPANY: Final = 100  # the newest tasks looked at for one company
NEW_FOR: Final = timedelta(hours=1)  # a task this new may not be in HubSpot's search yet
_NUMBER: Final = re.compile(r"\d+")


# --- Whether a task keeps a promise (pure code) --------------------------------------------------


def _without(said: About, names: frozenset[str]) -> About:
    """What words are about, without the company's name: it is in most of its tasks."""
    return About(said.what - names, said.every - names)


def names_of(company: str) -> frozenset[str]:
    """The words of a company's name, as `about` gives them."""
    return frozenset(word for form in name_forms(company) for word in about(form).every)


def _numbers_clash(one: About, other: About) -> bool:
    mine, theirs = (
        {word for word in said.every if _NUMBER.fullmatch(word)} for said in (one, other)
    )
    return bool(mine and theirs and mine != theirs)


def closeness(
    words: str,
    due_on: date | None,
    subject: str,
    due: date | None,
    names: frozenset[str] = frozenset(),
) -> int:
    """How many words that say what a promise and a task share. 0: they aren't close."""
    mine, theirs = (_without(about(text), names) for text in (words, subject))
    shared = len(mine.what & theirs.what)
    same_day = due_on is not None and due_on == due
    if _numbers_clash(mine, theirs):
        return 0
    return shared if shared >= 2 or (shared and (same_day or mine.what == theirs.what)) else 0


def with_their_tasks(
    promises: Sequence[NewPromise], tasks: Sequence[WrittenTask]
) -> list[NewPromise]:
    """Each promise with the task that was made from the same note, if one was."""
    found: list[NewPromise] = []
    for promise in promises:
        mine = about(promise.words)
        best: tuple[int, bool] | None = None
        task_id: str | None = None
        for task in tasks:
            theirs = about(task.subject)
            shared = len(mine.what & theirs.what)
            same_day = promise.due_on is not None and promise.due_on == task.due
            fits = shared or (same_day and not (mine.what and theirs.what))
            if (
                fits
                and not _numbers_clash(mine, theirs)
                and (shared, same_day) > (best or (-1, False))
            ):
                best, task_id = (shared, same_day), task.id
        found.append(replace(promise, task_id=task_id))
    return found


def _day(moment: datetime | None) -> date | None:
    return moment.astimezone(MELBOURNE).date() if moment is not None else None


def match(promise: Promise, tasks: Sequence[TaskItem]) -> TaskItem | None:
    """The task on the promise's company that keeps it, or None: the one with the most words in
    common, then the one due nearest the promise's day, then the one due first."""
    said_on = _day(promise.said_at)
    names = names_of(promise.company_name)
    fits: list[tuple[tuple[int, int, date, str], TaskItem]] = []
    for task in tasks:
        due = _day(task.due_at)
        since = due or _day(task.made_at)
        if said_on is None or since is None or since < said_on:
            continue
        if task.done_at is not None and task.done_at < promise.said_at:
            continue
        shared = closeness(promise.words, promise.due_on, task.subject, due, names)
        if shared:
            away = abs((since - (promise.due_on or since)).days)
            fits.append(((-shared, away, since, task.id), task))
    return min(fits, key=lambda fit: fit[0])[1] if fits else None


# --- HubSpot's tasks -----------------------------------------------------------------------------


@dataclass(frozen=True)
class TasksRead:
    """What HubSpot said about the tasks asked for."""

    by_id: Mapping[str, TaskItem] = field(default_factory=dict)
    asked: frozenset[str] = frozenset()
    at_company: Mapping[str, tuple[str, ...]] = field(default_factory=dict)
    unread: bool = False  # it was too slow, or didn't answer

    def of(self, company: str) -> list[TaskItem]:
        ids = self.at_company.get(company, ())
        return [self.by_id[task_id] for task_id in ids if task_id in self.by_id]


def _newest(ids: Collection[str]) -> list[str]:
    """HubSpot numbers its records as they are made, so the longest and highest are the newest."""
    return sorted(ids, key=lambda task_id: (len(task_id), task_id), reverse=True)


async def read_tasks(app: FastAPI, companies: Collection[str], known: Collection[str]) -> TasksRead:
    """These tasks, and the newest ones at these companies, open and done, as they are in HubSpot
    now. Read only, and 10 seconds at most."""
    try:
        async with asyncio.timeout(READ_SECONDS), open_hubspot(app) as hubspot:
            if hubspot is None:
                return TasksRead(unread=True)
            links = await hubspot.linked("companies", "tasks", sorted(companies))
            at_company = {
                company: tuple(_newest({task.id for task in tasks})[:A_COMPANY])
                for company, tasks in links.items()
            }
            others = _newest({task_id for ids in at_company.values() for task_id in ids})
            wanted = list(dict.fromkeys([*_newest(known), *others]))
            if len(wanted) > LIST_CAP:
                log.warning("promise_tasks_left_out", extra={"left_out": len(wanted) - LIST_CAP})
                wanted = wanted[:LIST_CAP]
            read = await tasks_by_ids(hubspot, wanted, companies=False)
    except (HubSpotError, TimeoutError) as error:
        log.warning("promise_tasks_unread", extra={"error": type(error).__name__})
        return TasksRead(unread=True)
    return TasksRead({task.id: task for task in read.tasks}, frozenset(wanted), at_company)


@dataclass(frozen=True)
class TaskNow:
    """The task a promise has, as HubSpot has it now. All empty: it has none."""

    task_id: str | None = None
    link: str | None = None  # made or matched
    state: str | None = None  # open, done or gone


def task_now(promise: Promise, read: TasksRead, now: datetime) -> TaskNow | None:
    """The promise's task after this look. None: this look says nothing about it, so what we knew
    stays."""
    task_id, link = promise.hubspot_task_id, promise.task_link
    task = read.by_id.get(task_id) if task_id is not None else None
    if task_id is not None and task is None and promise.task_state != "gone":
        known_for = now - (promise.task_checked_at or promise.created_at)
        if task_id not in read.asked or known_for < NEW_FOR:
            return None
    if task is None:
        task = match(promise, read.of(promise.company_key))
        link = "matched" if task is not None else link
    if task is None:
        return TaskNow(task_id, link, "gone" if task_id is not None else None)
    return TaskNow(task.id, link, "done" if task.done else "open")


async def task_changed_here(session: AsyncSession, task_id: str, *, done: bool) -> None:
    """Somebody ticked this task done in Contour HQ, or opened it again, and HubSpot took it. Each
    open promise it keeps says so at once, whoever's it is, as after the morning's look. One that a
    person settled stays as it is. It commits and never raises: the next look finds the same."""
    try:
        for one in await store.kept_by(session, task_id):
            await store.save_task(
                session,
                one.id,
                was=task_id,
                task_id=task_id,
                link=one.task_link,
                state="done" if done else "open",
                checked_at=datetime.now(UTC),
            )
        await session.commit()
    except Exception as error:
        log.warning("promise_task_not_marked", extra={"error": type(error).__name__})
        with contextlib.suppress(Exception):
            await session.rollback()


@dataclass(frozen=True)
class TasksChecked:
    """What one look found, in counts."""

    joined: int = 0  # promises that got a task
    done: int = 0  # promises whose task is done
    gone: int = 0  # promises whose task HubSpot no longer has
    unread: bool = False

    def log_extra(self) -> dict[str, int | bool]:
        return {
            "tasks_joined": self.joined,
            "tasks_done": self.done,
            "tasks_gone": self.gone,
            "tasks_unread": self.unread,
        }


async def check_tasks(
    app: FastAPI,
    sessions: async_sessionmaker[AsyncSession],
    companies: Collection[str],
    *,
    since: datetime,
    every_task: bool = False,
) -> TasksChecked:
    """Joins the open promises at these companies to their tasks in HubSpot, and saves each task's
    state. `every_task`: also the state of every other open promise's task (the job)."""
    if not hubspot_set_up(app):
        return TasksChecked()
    async with sessions() as session:
        promises = await store.to_check(session, companies, since=since, every_task=every_task)
    if not promises:
        return TasksChecked()
    known = {one.hubspot_task_id for one in promises if one.hubspot_task_id is not None}
    without = {
        one.company_key
        for one in promises
        if one.hubspot_task_id is None or one.task_state == "gone"
    }
    read = await read_tasks(app, without, known)  # with no database connection held
    async with sessions() as session:
        if read.unread:
            await store.tasks_not_read(session, [one.id for one in promises])
            await session.commit()
            return TasksChecked(unread=True)
        now = datetime.now(UTC)
        joined = done = gone = 0
        for one in promises:
            found = task_now(one, read, now)
            if found is None:
                continue
            await store.save_task(
                session,
                one.id,
                was=one.hubspot_task_id,
                task_id=found.task_id,
                link=found.link,
                state=found.state,
                checked_at=now,
            )
            joined += found.task_id != one.hubspot_task_id
            done += found.state == "done"
            gone += found.state == "gone"
        await session.commit()
    return TasksChecked(joined=joined, done=done, gone=gone)
