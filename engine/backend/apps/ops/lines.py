"""Ops' jobs as rows for the other tabs' pages (PLAN-V35 T4-4), through core's hook
(`core/job_lines.py`): a won deal's job on the deal's page, and a company's jobs on the company's
page. The core's route asks only for someone with the Ops tick.

A row's words: the stage, then the handover, then how it stands:
"On site. Handover due Thu 10 Dec. On time.", "Ordering. Handover due Mon 30 Nov. 2 days late.",
"Done. Handed over 1 Dec 2026." or "Design and approvals. No handover date yet."
Over budget is said too. Deleted jobs are left out. It reads Ops' own tables only.
"""

from datetime import date, datetime
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.ops import job_store
from apps.ops.job_store import JobFilters, JobRecord
from apps.ops.jobs import TICK, days_words, short_day, week_day
from apps.ops.rules import (
    LATE,
    ON_TIME,
    days_late,
    handover_day,
    is_late,
    is_open,
    is_over_budget,
    stage_label,
    today_of,
)
from core.job_lines import JobLine, JobLines, JobLinesFound

JOB_PAGE: Final = "/ops/jobs?job={id}"  # a job's own page on the website
DONE_LABEL: Final = "Done"


def job_link(job_id: object) -> str:
    return JOB_PAGE.format(id=job_id)


def line_of(record: JobRecord, today: date) -> JobLine:
    """One job as a row (see the module text)."""
    job = record.job
    done = not is_open(job.stage)
    late = is_late(job.stage, job.agreed_handover, job.expected_handover, today)
    late_days = days_late(job.stage, job.agreed_handover, job.expected_handover, today)
    over = is_over_budget(job.budget_cents, record.approved_cents, job.spent_cents)
    day = handover_day(job.handed_over_on, job.expected_handover, job.agreed_handover)
    label = stage_label(job.stage)
    if done:
        words = f"{label}. Handed over {short_day(day)}." if day is not None else f"{label}."
    elif day is None:
        words = f"{label}. No handover date yet."
    else:
        state = f"{days_words(late_days)} late" if late else ON_TIME
        words = f"{label}. Handover due {week_day(day)}. {state}."
    if over:
        words += " Over budget."
    return JobLine(
        id=str(job.id),
        client_name=job.client_name,
        site_address=job.site_address,
        stage=job.stage,
        stage_label=label,
        done=done,
        handover_day=day,
        late=late,
        days_late=late_days,
        over_budget=over,
        status_label=DONE_LABEL if done else LATE if late else ON_TIME,
        line=words,
        link=job_link(job.id),
    )


async def job_lines(
    session: AsyncSession,
    now: datetime,
    /,
    *,
    deal_id: str | None,
    company_id: str | None,
    limit: int,
) -> JobLinesFound:
    """That deal's job, or that company's jobs: open ones first, the soonest handover first.
    Asked for neither, it gives none."""
    if deal_id is None and company_id is None:
        return JobLinesFound(lines=(), total=0)
    today = today_of(now)
    filters = JobFilters(deal_id=deal_id, company_id=company_id)
    records, total = await job_store.find(session, filters, today, limit=limit, offset=0)
    return JobLinesFound(lines=tuple(line_of(record, today) for record in records), total=total)


JOB_LINES: Final = JobLines(app="ops", feature=TICK, read=job_lines)
