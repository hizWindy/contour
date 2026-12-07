"""What Ops tells Reporting about its jobs (PLAN-V35 T4-4), through core's hook
(`core/dashboard_facts.py`), so Reporting never imports Ops.

`jobs(session, now)` gives how the jobs stand today: every open job, and each Done job handed
over in the last 92 days or with a variation still waiting. Deleted jobs are left out. Each job
comes with what Ops' own rules say (`rules.py`: late, days late, over budget, the handover day),
so the Ops report and the Jobs list never disagree.

It only reads Ops' own tables: no Claude and no HubSpot request.
"""

from datetime import datetime, timedelta
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.ops import job_store, variation_store
from apps.ops.job_store import JobFilters, JobRecord
from apps.ops.rules import (
    DONE,
    STAGE_LABELS,
    STAGES,
    budget_with_variations,
    days_late,
    handover_day,
    is_late,
    is_open,
    is_over_budget,
    stage_label,
    today_of,
)
from core.dashboard_facts import DashboardFacts, JobFact, JobFacts, WaitingVariation

DONE_DAYS: Final = 92  # Done jobs handed over this lately are still counted (this month's)
JOBS_MAX: Final = 2_000  # the most jobs read: far more than Contour runs at once


async def jobs(session: AsyncSession, now: datetime, /) -> JobFacts:
    """See the module text."""
    today = today_of(now)
    found: dict[str, JobRecord] = {}
    for filters in (
        JobFilters(open=True),
        JobFilters(open=False, handover_from=today - timedelta(days=DONE_DAYS)),
        JobFilters(open=False, variations_waiting=True),
    ):
        records, _ = await job_store.find(session, filters, today, limit=JOBS_MAX, offset=0)
        for record in records:
            found.setdefault(str(record.job.id), record)
    with_waiting = [record.job.id for record in found.values() if record.waiting]
    waiting: dict[str, list[WaitingVariation]] = {}
    for variation in await variation_store.of_jobs(session, with_waiting):
        if variation.status == "waiting":
            waiting.setdefault(str(variation.job_id), []).append(
                WaitingVariation(
                    id=str(variation.id),
                    amount_cents=variation.amount_cents,
                    sent_on=variation.sent_on,
                )
            )
    facts: list[JobFact] = []
    for job_id, record in found.items():
        job = record.job
        facts.append(
            JobFact(
                id=job_id,
                client_name=job.client_name,
                site_address=job.site_address,
                hubspot_company_id=job.hubspot_company_id,
                manager_id=job.manager_id,
                manager_name=record.manager_name if job.manager_id is not None else None,
                stage=job.stage,
                stage_label=stage_label(job.stage),
                open=is_open(job.stage),
                agreed_handover=job.agreed_handover,
                handover_day=handover_day(
                    job.handed_over_on, job.expected_handover, job.agreed_handover
                ),
                handed_over_on=job.handed_over_on,
                late=is_late(job.stage, job.agreed_handover, job.expected_handover, today),
                days_late=days_late(job.stage, job.agreed_handover, job.expected_handover, today),
                budget_cents=budget_with_variations(job.budget_cents, record.approved_cents),
                spent_cents=job.spent_cents,
                percent_done=job.percent_done,
                over_budget=is_over_budget(
                    job.budget_cents, record.approved_cents, job.spent_cents
                ),
                waiting=tuple(waiting.get(job_id, ())),
            )
        )
    return JobFacts(
        today=today,
        stages=tuple((stage, STAGE_LABELS[stage]) for stage in STAGES if stage != DONE),
        jobs=tuple(facts),
    )


DASHBOARD_FACTS: Final = DashboardFacts(app="ops", jobs=jobs)
