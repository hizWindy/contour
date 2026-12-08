"""The shared jobs running now, for the top bar's Running list (PLAN-V36 T5-1, choices 17 to 20).

A shared job is a scheduled job, like "Copy HubSpot": it runs for everyone, not for one person.
`GET /api/v1/running` (`core/api/running.py`) lists the ones the person may see under "Running
for everyone".

- **Who sees one** (choice 17): someone with one of its ticks (`JobSpec.ticks`, choice 18). An
  Admin has every tick, so sees every job that has one. A job with none, like "Old sign-in
  records", only the Platform admin sees (`everything`). With sign-in off, everything shows.
- **What a row says** (choice 20): the job's title, when it started, whether a person pressed
  "Run now" (never who), and a page that shows what the job does, only one the person's ticks
  open (`JobSpec.pages`; none when they open none). Never a person's name or a number.
- **Its start** is the last start that began work. A "Run now" or a time that came due while the
  job still ran is skipped, and replaces the schedule's last start, so the row keeps the start the
  scheduler saw begin (`Scheduler.last_began`), with its "by hand" mark and its run (T5-3).
- **Running** is the job's own `running` hook, the one the Schedules page and the scheduler ask,
  or its `running_many`, which answers for every city's Find new leads in one read of the
  request's own session. A hook that fails counts as not running: the list never breaks for one
  job.
- **Ended** shows for 10 minutes, like anyone's own work (`FINISHED_MINUTES`): a job whose last
  start began in the last 10 minutes and runs no more, or one this backend saw running and then
  saw end in the last 10 minutes (`EndWatch`). A job that didn't start (skipped or failed) isn't
  listed.

Nothing here writes, and nothing waits on Claude, HubSpot or a website.
"""

import logging
import uuid
from collections import defaultdict
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Literal

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from core.ai_work import FINISHED_MINUTES
from core.schedules import service
from core.schedules.jobs import JobContext, JobRunningMany, JobSkipped, JobSpec
from core.schedules.models import Schedule
from core.schedules.runner import Began

log = logging.getLogger(__name__)

SCHEDULES_PAGE: Final = "/admin/schedules"  # a job with no page of its own: the Platform admin's
STARTED: Final = ("starting", "started")  # a last start that began work

type SharedStatus = Literal["running", "ended"]


@dataclass(frozen=True)
class SharedJob:
    """One shared job, as the Running list shows it."""

    job: str  # the job's key, like "core.hubspot_sync"
    title: str  # like "Copy HubSpot"
    status: SharedStatus
    started_at: datetime | None  # None: it runs, but its start isn't known (a backend restart)
    by_hand: bool  # "Run now", not the schedule
    link: str | None  # the website page that shows what it does. None: no page the person may open


@dataclass
class _Seen:
    started_at: datetime | None
    ended_at: datetime | None = None


class EndWatch:
    """When this backend first saw each job's work end, after it saw it running. In memory: one
    backend runs every job, and a restart forgets only the last 10 minutes' ends."""

    def __init__(self) -> None:
        self._seen: dict[uuid.UUID, _Seen] = {}

    def ended_at(
        self, schedule_id: uuid.UUID, started_at: datetime | None, running: bool, now: datetime
    ) -> datetime | None:
        """Notes what is seen now, and gives when the start at `started_at` was first seen
        ended, or None when that isn't known."""
        seen = self._seen.get(schedule_id)
        if running:
            if seen is None or seen.started_at != started_at or seen.ended_at is not None:
                self._seen[schedule_id] = _Seen(started_at)
            return None
        if seen is None or seen.started_at != started_at:
            return None
        if seen.ended_at is None:
            seen.ended_at = now
        return seen.ended_at


def end_watch(app: FastAPI) -> EndWatch:
    watch: EndWatch | None = getattr(app.state, "shared_end_watch", None)
    if watch is None:
        watch = EndWatch()
        app.state.shared_end_watch = watch
    return watch


def may_see(spec: JobSpec, may: Callable[[str], bool], *, everything: bool) -> bool:
    """Choice 17: one of the job's ticks, or the Platform admin (`everything`) for any job."""
    return everything or any(may(tick) for tick in spec.ticks)


def link_of(
    spec: JobSpec, ref: str | None, may: Callable[[str], bool], *, everything: bool
) -> str | None:
    """The first of the job's pages the person's ticks open. The Platform admin (`everything`)
    gets the first, or Admin, Schedules for a job with none. Anyone else: None when their ticks
    open none, so the row never leads to a page that turns them away."""
    for page in spec.pages:
        if everything or any(may(tick) for tick in page.ticks):
            return page.path(ref) if callable(page.path) else page.path
    return SCHEDULES_PAGE if everything else None


async def _running(spec: JobSpec, context: JobContext) -> bool:
    if spec.running is None:
        return False
    try:
        return await spec.running(context)
    except JobSkipped:
        return False
    except Exception:
        log.exception("schedule_hook_failed", extra={"what": "running", "job": spec.key})
        return False


async def _running_many(
    session: AsyncSession, rows: Iterable[tuple[Schedule, JobSpec]]
) -> dict[uuid.UUID, bool]:
    """Each schedule whose job answers for many at once, asked in one read a job."""
    asks: dict[JobRunningMany, list[uuid.UUID]] = defaultdict(list)
    for row, spec in rows:
        if spec.running_many is not None:
            asks[spec.running_many].append(row.id)
    going: dict[uuid.UUID, bool] = {}
    for ask, ids in asks.items():
        try:
            live = await ask(session, ids)
        except Exception:
            log.exception("schedule_hook_failed", extra={"what": "running_many"})
            live = set()
        going.update({schedule_id: schedule_id in live for schedule_id in ids})
    return going


@dataclass(frozen=True)
class _Start:
    at: datetime | None  # None: it runs on from a start this backend didn't see
    by_hand: bool
    ref: str | None


def _start_of(app: FastAPI, row: Schedule) -> _Start:
    """The last start that began work: the schedule's own, or, when a later start was skipped or
    failed, the one the scheduler saw begin."""
    scheduler = getattr(app.state, "scheduler", None)
    if row.last_status in STARTED:
        asks: Callable[[uuid.UUID, datetime | None], bool] | None = getattr(
            scheduler, "started_by_hand", None
        )
        by_hand = asks is not None and asks(row.id, row.last_run_at)
        return _Start(row.last_run_at, by_hand, row.last_ref)
    last_began: Callable[[uuid.UUID], Began | None] | None = getattr(scheduler, "last_began", None)
    began = last_began(row.id) if last_began is not None else None
    if began is None:
        return _Start(None, False, None)
    return _Start(began.at, began.by_hand, began.ref)


async def shared_jobs(
    session: AsyncSession,
    app: FastAPI,
    specs: Iterable[JobSpec],
    *,
    may: Callable[[str], bool],
    everything: bool,
    now: datetime,
) -> list[SharedJob]:
    """The jobs the person may see that run now, then those that ended in the last 10 minutes,
    each newest start first."""
    by_key: Mapping[str, JobSpec] = {spec.key: spec for spec in specs}
    since = now - timedelta(minutes=FINISHED_MINUTES)
    watch = end_watch(app)
    running: list[SharedJob] = []
    ended: list[SharedJob] = []
    seen = [
        (row, spec)
        for row in await service.all_schedules(session)
        if (spec := by_key.get(row.job)) is not None and may_see(spec, may, everything=everything)
    ]
    asked = await _running_many(session, seen)
    for row, spec in seen:
        start = _start_of(app, row)
        going = asked.get(row.id)
        if going is None:
            going = await _running(spec, JobContext(app, row.id, dict(row.settings), now))
        ended_at = watch.ended_at(row.id, start.at, going, now)
        if going:
            status: SharedStatus = "running"
        elif (ended_at is not None and ended_at >= since) or (
            start.at is not None and start.at >= since
        ):
            status = "ended"
        else:
            continue
        item = SharedJob(
            job=spec.key,
            title=spec.title,
            status=status,
            started_at=start.at,
            by_hand=start.by_hand,
            link=link_of(spec, start.ref, may, everything=everything),
        )
        (running if going else ended).append(item)

    def newest(item: SharedJob) -> datetime:
        return item.started_at or now

    return sorted(running, key=newest, reverse=True) + sorted(ended, key=newest, reverse=True)
