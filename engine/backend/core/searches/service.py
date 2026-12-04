"""Write and read the search log."""

import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Final

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from core import work
from core.claude.client import Reply
from core.searches.models import SearchLog

USUAL_DAYS: Final = 30  # the usual time and the failures look back this far (PLAN-V31 choice 11)
USUAL_MIN_TIMED: Final = 5  # fewer timed requests than this: no usual time yet


def log_reply(
    session: AsyncSession,
    reply: Reply[Any],
    *,
    app: str,
    step: str,
    job_id: uuid.UUID | None = None,
    run_id: uuid.UUID | None = None,
    subject: str | None = None,
    prompt_version: str | None = None,
    note: str | None = None,
) -> SearchLog:
    """Adds one Claude request to the session. The caller commits.

    `job_id` is the lead (research) or the slice (discovery). `run_id` is the run that asked,
    if any, so the run's cost and its Searches page rows can be found again. Who asked comes
    from the work that is running (`core.work`), so no caller passes it. How long it took and
    its effort come from the reply (PLAN-V31 T1-2).
    """
    row = SearchLog(
        app=app,
        job_id=job_id,
        run_id=run_id,
        subject=subject,
        step=step,
        model=reply.model,
        prompt_version=prompt_version,
        queries=list(reply.queries),
        sources=[{"url": s.url, "title": s.title, "page_age": s.page_age} for s in reply.sources],
        web_searches=reply.usage.web_searches,
        web_fetches=reply.usage.web_fetches,
        input_tokens=reply.usage.input_tokens,
        output_tokens=reply.usage.output_tokens,
        cache_read_tokens=reply.usage.cache_read_tokens,
        cache_write_tokens=reply.usage.cache_write_tokens,
        cost_usd=reply.cost_usd,
        stop_reason=reply.stop_reason,
        answer_ok=reply.parsed is not None,
        request_id=reply.request_id,
        note=note,
        user_id=work.current().user_id,
        duration_ms=reply.duration_ms,
        effort=reply.effort,
    )
    session.add(row)
    return row


async def list_searches(
    session: AsyncSession,
    *,
    app: str | None = None,
    apps: Sequence[str] | None = None,
    job_id: uuid.UUID | None = None,
    run_id: uuid.UUID | None = None,
    subject: str | None = None,
    step_prefix: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[SearchLog], int]:
    """Newest first. Returns one page and the total count.

    `step_prefix` matches the start of the step, so "search" finds "search:property" and
    "search:people". Its `%` and `_` are plain characters.
    """
    statement = select(SearchLog)
    if app is not None:
        statement = statement.where(SearchLog.app == app)
    if apps is not None:
        statement = statement.where(SearchLog.app.in_(list(apps)))
    if job_id is not None:
        statement = statement.where(SearchLog.job_id == job_id)
    if run_id is not None:
        statement = statement.where(SearchLog.run_id == run_id)
    if step_prefix:
        statement = statement.where(SearchLog.step.startswith(step_prefix, autoescape=True))
    if subject is not None:
        statement = statement.where(func.lower(SearchLog.subject) == subject.lower())
    total = await session.scalar(select(func.count()).select_from(statement.subquery()))
    page = statement.order_by(SearchLog.created_at.desc()).limit(limit).offset(offset)
    return list((await session.scalars(page)).all()), total or 0


@dataclass(frozen=True)
class StepTimes:
    """One step in the request log over the look-back, 30 days unless asked otherwise (PLAN-V31
    choices 11 and 12)."""

    step: str
    requests: int  # every request logged
    timed: int  # those with a time: the requests logged since migration 0039
    usual_ms: int | None  # the median time, or None with fewer than 5 timed requests
    failures: int  # answers that didn't fit the form: cut off, refused or off the form


async def step_times(
    session: AsyncSession, steps: Iterable[str], *, days: int = USUAL_DAYS
) -> dict[str, StepTimes]:
    """Each step's usual time (the median `duration_ms`) and its failures over the last `days`
    days, in one query. Steps match exactly, like "deal_review" or "prep:web".

    Every step asked for is in the answer, with zeros when nothing was logged. One step:
    `(await step_times(session, ["deal_review"]))["deal_review"]`. A request that failed before
    Claude answered (busy, too slow, a cap) has no row, so it isn't a failure here.
    """
    if days < 1:
        raise ValueError(f"days must be 1 or more, not {days}")
    wanted = list(dict.fromkeys(steps))
    if not wanted:
        return {}
    statement = (
        select(
            SearchLog.step,
            func.count(),
            func.count(SearchLog.duration_ms),
            func.percentile_cont(0.5).within_group(SearchLog.duration_ms),
            func.count().filter(SearchLog.answer_ok.is_(False)),
        )
        .where(
            SearchLog.step.in_(wanted),
            SearchLog.created_at >= func.now() - timedelta(days=days),
        )
        .group_by(SearchLog.step)
    )
    found = {row[0]: row for row in (await session.execute(statement)).all()}
    times: dict[str, StepTimes] = {}
    for step in wanted:
        row = found.get(step)
        if row is None:
            times[step] = StepTimes(step, requests=0, timed=0, usual_ms=None, failures=0)
            continue
        _, requests, timed, median, failures = row
        usual = round(median) if timed >= USUAL_MIN_TIMED and median is not None else None
        times[step] = StepTimes(step, requests, timed, usual, failures)
    return times
