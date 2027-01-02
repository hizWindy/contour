"""Companies' part of a person's AI work (PLAN-V31 T2-4, choice 19): the deal reviews, call
preps, pre-reads, call notes and research the person started.

`GET /api/v1/running` (core/ai_work.py) lists them for the top bar's "Running: 2" while they
run, and for 10 minutes after they end, so the website can say "Deal review ready: Northwind".
Each kind reads the person's own rows in one small query, on its table's index of who made it,
with only the columns it needs. Never a job's: the morning search ahead's preps and the morning
job's pre-reads have no person behind them.

- **The steps** are each kind's own `stage` (T2-2), out of 3 (2 for call notes). Research has none
  here: its report's page and its run's feed show how it goes.
- **A restart** can leave a task running with nothing behind it. After its kind's 5 minutes it
  shows as failed, from the moment it got stuck, with the words its page gives once opened.
  Nothing here writes: the page fails it for good when it is opened.
- **Links** are the website pages that show each task. A research opens its report for people
  with the Research tick, else its run.
"""

import uuid
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Final, Protocol
from urllib.parse import quote

from fastapi import FastAPI
from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from apps.companies import (
    day_plan_job,
    meeting_form,
    notes,
    prep,
    thank_you_store,
    thank_you_writer,
    week_summary_job,
    weekly_report,
)
from apps.companies.deals import review
from apps.companies.deals.models import DealReview
from apps.companies.helper_models import DayPlan, ThankYou, WeeklyReport, WeekSummary
from apps.companies.meeting_store import FORM_STEPS, form_stage
from apps.companies.research.models import ResearchReport
from apps.companies.tables import CallNote, MeetingForm, Prep
from core.ai_work import MOST, AiKind, AiStatus, AiWorkPart, WorkAsk, WorkItem, whose
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from core.runs.models import Run

RUN_GOING: Final = ("queued", "running")
RESEARCH_TICK: Final = "companies.research"


class _Runner(Protocol):
    def running(self, task_id: uuid.UUID, /) -> bool: ...


def _running(app: FastAPI, name: str) -> Callable[[uuid.UUID], bool]:
    """Whether this backend's runner (in `app.state`) runs a task. No runner yet: none runs."""
    runner: _Runner | None = getattr(app.state, name, None)
    if runner is None:
        return lambda _: False
    return runner.running


def _mine(made_by: InstrumentedAttribute[uuid.UUID | None], ask: WorkAsk) -> ColumnElement[bool]:
    """The person's own rows. With sign-in off, the rows nobody signed in made. For the Platform
    admin's "Everyone's work" (`ask.others`), everyone else's (PLAN-V36 T5-1)."""
    return whose(made_by, ask)


def _stuck_at(running: bool, since: datetime, minutes: int, now: datetime) -> datetime | None:
    """When a task with nothing behind it got stuck: `minutes` after `since`, once that has
    passed. None while it may still be running."""
    stuck = since + timedelta(minutes=minutes)
    return None if running or stuck > now else stuck


class _Task:
    """One task's facts, made into an item once its status is known."""

    def __init__(
        self,
        kind: AiKind,
        task_id: uuid.UUID,
        subject: str,
        started_at: datetime,
        link: str,
        by: uuid.UUID | None = None,
    ) -> None:
        self.kind = kind
        self.task_id = task_id
        self.subject = subject
        self.started_at = started_at
        self.link = link
        self.by = by  # who started it

    def running(self, stage: int | None, steps: int | None) -> WorkItem:
        return WorkItem(
            kind=self.kind,
            id=self.task_id,
            subject=self.subject,
            status="running",
            started_at=self.started_at,
            link=self.link,
            stage=stage,
            steps=steps,
            by=self.by,
        )

    def ended(
        self,
        ask: WorkAsk,
        status: AiStatus,
        finished_at: datetime | None,
        *,
        stage: int | None,
        steps: int | None,
        error: str | None = None,
    ) -> WorkItem | None:
        """The ended task, or None when it ended before `ask.since`."""
        if finished_at is None or finished_at < ask.since:
            return None
        return WorkItem(
            kind=self.kind,
            id=self.task_id,
            subject=self.subject,
            status=status,
            started_at=self.started_at,
            link=self.link,
            stage=stage,
            steps=steps,
            finished_at=finished_at,
            error=error if status == "failed" else None,
            by=self.by,
        )


def _kept(items: list[WorkItem | None]) -> list[WorkItem]:
    return [item for item in items if item is not None]


async def deal_reviews(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The person's deal reviews running now or ended since `ask.since`. With sign-in off this
    includes the morning job's (`made_by` None too; see `core.ai_work`, TBC). The subject is the
    deal's company, else the deal's name."""
    running = _running(ask.app, "deal_review_runner")
    rows = await session.execute(
        select(
            DealReview.id,
            DealReview.hubspot_deal_id,
            DealReview.status,
            DealReview.stage,
            DealReview.error,
            DealReview.created_at,
            DealReview.finished_at,
            DealReview.made_by,
            HubSpotCompany.name.label("company"),
            HubSpotDeal.name.label("deal"),
        )
        .outerjoin(HubSpotDeal, HubSpotDeal.hubspot_deal_id == DealReview.hubspot_deal_id)
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
        .where(
            _mine(DealReview.made_by, ask),
            or_(DealReview.status == "reviewing", DealReview.finished_at >= ask.since),
        )
        .order_by(DealReview.created_at.desc())
        .limit(MOST)
    )
    items: list[WorkItem | None] = []
    for row in rows.all():
        task = _Task(
            "deal_review",
            row.id,
            row.company or row.deal or "a deal",
            row.created_at,
            f"/deals/{quote(row.hubspot_deal_id, safe='')}",
            row.made_by,
        )
        if row.status == "reviewing":
            stuck = _stuck_at(running(row.id), row.created_at, review.STUCK_MINUTES, ask.now)
            items.append(
                task.running(row.stage, review.STEPS)
                if stuck is None
                else task.ended(
                    ask, "failed", stuck, stage=row.stage, steps=review.STEPS, error=review.STUCK
                )
            )
        else:
            status: AiStatus = "ready" if row.status == "ready" else "failed"
            items.append(
                task.ended(
                    ask,
                    status,
                    row.finished_at,
                    stage=row.stage,
                    steps=review.STEPS,
                    error=row.error,
                )
            )
    return _kept(items)


async def call_preps(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The person's call preps running now or ended since `ask.since`. The link is the company's
    page: the item's id is the prep's, for the website to open it there."""
    running = _running(ask.app, "prep_runner")
    rows = await session.execute(
        select(
            Prep.id,
            Prep.company_key,
            Prep.company_name,
            Prep.status,
            Prep.stage,
            Prep.error,
            Prep.created_at,
            Prep.finished_at,
            Prep.made_by,
        )
        .where(
            _mine(Prep.made_by, ask),
            Prep.trigger == "person",
            or_(Prep.status == "searching", Prep.finished_at >= ask.since),
        )
        .order_by(Prep.created_at.desc())
        .limit(MOST)
    )
    items: list[WorkItem | None] = []
    for row in rows.all():
        task = _Task(
            "call_prep",
            row.id,
            row.company_name,
            row.created_at,
            f"/companies/{quote(row.company_key, safe='')}",
            row.made_by,
        )
        if row.status == "searching":
            stuck = _stuck_at(running(row.id), row.created_at, prep.STUCK_MINUTES, ask.now)
            items.append(
                task.running(row.stage, prep.STEPS)
                if stuck is None
                else task.ended(
                    ask, "failed", stuck, stage=row.stage, steps=prep.STEPS, error=prep.STUCK_ERROR
                )
            )
        else:
            status: AiStatus = "ready" if row.status == "ready" else "failed"
            items.append(
                task.ended(
                    ask, status, row.finished_at, stage=row.stage, steps=prep.STEPS, error=row.error
                )
            )
    return _kept(items)


async def pre_reads(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The pre-reads the person asked for, drafting now or ended since `ask.since`. A draft ends
    when it is drafted; a failed one when it failed (its last change). A redraft keeps the
    pre-read's first start."""
    running = _running(ask.app, "meeting_form_runner")
    rows = await session.execute(
        select(
            MeetingForm.id,
            MeetingForm.company_name,
            MeetingForm.status,
            (func.jsonb_array_length(MeetingForm.facts) > 0).label("has_facts"),
            MeetingForm.error,
            MeetingForm.created_at,
            MeetingForm.updated_at,
            MeetingForm.drafted_at,
            MeetingForm.made_by,
        )
        .where(
            _mine(MeetingForm.made_by, ask),
            MeetingForm.trigger == "person",
            or_(
                MeetingForm.status == "drafting",
                and_(
                    MeetingForm.status.in_(("draft", "sent")),
                    MeetingForm.drafted_at >= ask.since,
                ),
                and_(MeetingForm.status == "failed", MeetingForm.updated_at >= ask.since),
            ),
        )
        .order_by(MeetingForm.created_at.desc())
        .limit(MOST)
    )
    items: list[WorkItem | None] = []
    for row in rows.all():
        task = _Task(
            "pre_read",
            row.id,
            row.company_name,
            row.created_at,
            f"/assistant/meetings/{row.id}",
            row.made_by,
        )
        stage = form_stage(row.status, has_facts=bool(row.has_facts))
        if row.status == "drafting":
            minutes = meeting_form.STUCK_MINUTES
            stuck = _stuck_at(running(row.id), row.updated_at, minutes, ask.now)
            error = meeting_form.STUCK_ERROR
            items.append(
                task.running(stage, FORM_STEPS)
                if stuck is None
                else task.ended(ask, "failed", stuck, stage=stage, steps=FORM_STEPS, error=error)
            )
        elif row.status == "failed":
            items.append(
                task.ended(
                    ask, "failed", row.updated_at, stage=stage, steps=FORM_STEPS, error=row.error
                )
            )
        else:
            items.append(task.ended(ask, "ready", row.drafted_at, stage=stage, steps=FORM_STEPS))
    return _kept(items)


async def call_notes(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The person's call notes Claude sorts now or sorted since `ask.since`. A failed sort is
    one that went to the rep's batch to be sorted by hand: its words are on the card."""
    running = _running(ask.app, "note_sorter")
    rows = await session.execute(
        select(
            CallNote.id,
            CallNote.company_name,
            CallNote.status,
            CallNote.stage,
            CallNote.card["unsure"].astext.label("unsure"),
            CallNote.created_at,
            CallNote.sorted_at,
            CallNote.made_by,
        )
        .where(
            _mine(CallNote.made_by, ask),
            CallNote.stage.is_not(None),
            or_(CallNote.status == "sorting", CallNote.sorted_at >= ask.since),
        )
        .order_by(CallNote.created_at.desc())
        .limit(MOST)
    )
    items: list[WorkItem | None] = []
    for row in rows.all():
        task = _Task(
            "call_notes",
            row.id,
            row.company_name or "a call",
            row.created_at,
            "/assistant/call-logs",
            row.made_by,
        )
        if row.status == "sorting":
            stuck = _stuck_at(running(row.id), row.created_at, notes.STUCK_MINUTES, ask.now)
            items.append(
                task.running(row.stage, notes.STEPS)
                if stuck is None
                else task.ended(
                    ask,
                    "failed",
                    stuck,
                    stage=row.stage,
                    steps=notes.STEPS,
                    error=notes.SORT_STOPPED,
                )
            )
        elif row.stage == notes.STEPS:
            items.append(
                task.ended(ask, "ready", row.sorted_at, stage=row.stage, steps=notes.STEPS)
            )
        else:
            error = row.unsure or notes.SORT_FAILED
            items.append(
                task.ended(
                    ask, "failed", row.sorted_at, stage=row.stage, steps=notes.STEPS, error=error
                )
            )
    return _kept(items)


async def research(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The person's research of one company, from the Research tab or the Assistant: running
    while its run is going, or ended since `ask.since`. A report whose run has ended but isn't
    filled yet isn't listed: its page fills it when opened."""
    reports = ask.may(RESEARCH_TICK)
    rows = await session.execute(
        select(
            ResearchReport.id,
            ResearchReport.company_name,
            ResearchReport.status,
            ResearchReport.error,
            ResearchReport.run_id,
            ResearchReport.created_at,
            ResearchReport.finished_at,
            ResearchReport.made_by,
        )
        .outerjoin(Run, Run.id == ResearchReport.run_id)
        .where(
            _mine(ResearchReport.made_by, ask),
            or_(
                and_(ResearchReport.status == "running", Run.status.in_(RUN_GOING)),
                ResearchReport.finished_at >= ask.since,
            ),
        )
        .order_by(ResearchReport.created_at.desc())
        .limit(MOST)
    )
    items: list[WorkItem | None] = []
    for row in rows.all():
        if reports:
            link = f"/research/{row.id}"
        elif row.run_id is not None:
            link = f"/runs/{row.run_id}"
        else:
            continue  # no page this person may open
        task = _Task("research", row.id, row.company_name, row.created_at, link, row.made_by)
        if row.status == "running":
            items.append(task.running(None, None))
        else:
            status: AiStatus = "ready" if row.status == "done" else "failed"
            items.append(
                task.ended(ask, status, row.finished_at, stage=None, steps=None, error=row.error)
            )
    return _kept(items)


async def weekly_reports(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The weekly report drafts the person started with "Draft it now", running now or ended
    since `ask.since` (PLAN-V35 T5-2). Never Friday's job's. The subject is the week."""
    if ask.user_id is None:
        return []  # sign-in is off: nobody has a weekly report
    running = _running(ask.app, "weekly_report_runner")
    rows = await session.execute(
        select(
            WeeklyReport.id,
            WeeklyReport.week_start,
            WeeklyReport.status,
            WeeklyReport.stage,
            WeeklyReport.error,
            WeeklyReport.created_at,
            WeeklyReport.draft_started_at,
            WeeklyReport.drafted_at,
            WeeklyReport.made_by,
        )
        .where(
            WeeklyReport.trigger == "person",
            _mine(WeeklyReport.made_by, ask),
            or_(WeeklyReport.status == "drafting", WeeklyReport.drafted_at >= ask.since),
        )
        .order_by(WeeklyReport.week_start.desc())
        .limit(MOST)
    )
    items: list[WorkItem | None] = []
    for row in rows.all():
        started = row.draft_started_at or row.created_at
        subject = f"the week of {row.week_start.day} {row.week_start.strftime('%B')}"
        link = weekly_report.page_of(row.week_start)
        task = _Task("weekly_report", row.id, subject, started, link, row.made_by)
        steps = weekly_report.STEPS
        if row.status == "drafting":
            stuck = _stuck_at(running(row.id), started, weekly_report.STUCK_MINUTES, ask.now)
            items.append(
                task.running(row.stage, steps)
                if stuck is None
                else task.ended(
                    ask, "failed", stuck, stage=row.stage, steps=steps, error=weekly_report.STUCK
                )
            )
        else:
            status: AiStatus = "failed" if row.status == "failed" else "ready"
            items.append(
                task.ended(
                    ask, status, row.drafted_at, stage=row.stage, steps=steps, error=row.error
                )
            )
    return _kept(items)


async def day_plans(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The day plans the person asked for with "Plan the rest of my day", being made now or ended
    since `ask.since` (PLAN-V41 T3-5). Never the morning job's. The subject is the day."""
    if ask.user_id is None:
        return []  # sign-in is off: nobody has a plan
    running = _running(ask.app, "day_plan_runner")
    rows = await session.execute(
        select(
            DayPlan.id,
            DayPlan.day,
            DayPlan.status,
            DayPlan.stage,
            DayPlan.error,
            DayPlan.started_at,
            DayPlan.finished_at,
            DayPlan.made_by,
        )
        .where(
            DayPlan.trigger == "person",
            _mine(DayPlan.made_by, ask),
            or_(DayPlan.status == "drafting", DayPlan.finished_at >= ask.since),
        )
        .order_by(DayPlan.day.desc())
        .limit(MOST)
    )
    items: list[WorkItem | None] = []
    for row in rows.all():
        subject = f"{row.day:%A} {row.day.day} {row.day:%B}"
        task = _Task(
            "day_plan", row.id, subject, row.started_at, day_plan_job.PAGE_LINK, row.made_by
        )
        steps = day_plan_job.STEPS
        if row.status == "drafting":
            minutes = int(day_plan_job.STUCK.total_seconds() // 60)
            stuck = _stuck_at(running(row.id), row.started_at, minutes, ask.now)
            error = day_plan_job.STUCK_WORDS
            items.append(
                task.running(row.stage, steps)
                if stuck is None
                else task.ended(ask, "failed", stuck, stage=row.stage, steps=steps, error=error)
            )
        else:
            status: AiStatus = "failed" if row.status == "failed" else "ready"
            items.append(
                task.ended(
                    ask, status, row.finished_at, stage=row.stage, steps=steps, error=row.error
                )
            )
    return _kept(items)


async def week_summaries(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The week's summaries the person asked for with "Write it again", being written now or ended
    since `ask.since` (PLAN-V41 T2-6). Never the morning job's, nor one written again after a
    meeting changed. The subject is the week, and the link opens its Summary."""
    if ask.user_id is None:
        return []  # sign-in is off: nobody has a summary
    running = _running(ask.app, "week_summary_runner")
    rows = await session.execute(
        select(
            WeekSummary.id,
            WeekSummary.week_start,
            WeekSummary.status,
            WeekSummary.stage,
            WeekSummary.error,
            WeekSummary.started_at,
            WeekSummary.finished_at,
            WeekSummary.made_by,
        )
        .where(
            WeekSummary.trigger == "person",
            _mine(WeekSummary.made_by, ask),
            or_(WeekSummary.status == "drafting", WeekSummary.finished_at >= ask.since),
        )
        .order_by(WeekSummary.week_start.desc())
        .limit(MOST)
    )
    items: list[WorkItem | None] = []
    for row in rows.all():
        subject = f"The week of {row.week_start.day} {row.week_start:%B}"
        link, steps = week_summary_job.summary_link(row.week_start), week_summary_job.STEPS
        task = _Task("week_summary", row.id, subject, row.started_at, link, row.made_by)
        if row.status == "drafting":
            minutes = int(week_summary_job.STUCK.total_seconds() // 60)
            stuck = _stuck_at(running(row.id), row.started_at, minutes, ask.now)
            error = week_summary_job.STUCK_WORDS
            items.append(
                task.running(row.stage, steps)
                if stuck is None
                else task.ended(ask, "failed", stuck, stage=row.stage, steps=steps, error=error)
            )
        else:
            status: AiStatus = "failed" if row.status == "failed" else "ready"
            items.append(
                task.ended(
                    ask, status, row.finished_at, stage=row.stage, steps=steps, error=row.error
                )
            )
    return _kept(items)


async def thank_yous(session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
    """The thank-you emails of the person's meetings, being written now or ended since `ask.since`
    (PLAN-V41 T3-4). The subject is who it greets, else the client. The link opens "How did it go?"
    in Calendar for a meeting booked there, else the meeting in Meetings."""
    running = _running(ask.app, "thank_you_writer")
    rows = await session.execute(
        select(
            ThankYou.id,
            ThankYou.booking_id,
            ThankYou.company_name,
            ThankYou.person_name,
            ThankYou.status,
            ThankYou.stage,
            ThankYou.error,
            ThankYou.started_at,
            ThankYou.finished_at,
            ThankYou.user_id,
        )
        .where(
            _mine(ThankYou.user_id, ask),
            or_(ThankYou.status == "drafting", ThankYou.finished_at >= ask.since),
        )
        .order_by(ThankYou.started_at.desc())
        .limit(MOST)
    )
    items: list[WorkItem | None] = []
    for row in rows.all():
        if row.booking_id is not None and ask.may("calendar.book"):
            link = f"/calendar?follow_up={row.booking_id}"
        else:
            link = f"/assistant/meetings?when=past&q={quote(row.company_name)}"
        subject = row.person_name or row.company_name
        task = _Task("thank_you", row.id, subject, row.started_at, link, row.user_id)
        steps = thank_you_store.STEPS
        if row.status == "drafting":
            stuck = _stuck_at(
                running(row.id), row.started_at, thank_you_writer.STUCK_MINUTES, ask.now
            )
            error = thank_you_writer.STOPPED
            items.append(
                task.running(row.stage, steps)
                if stuck is None
                else task.ended(ask, "failed", stuck, stage=row.stage, steps=steps, error=error)
            )
        else:
            status: AiStatus = "failed" if row.status == "failed" else "ready"
            items.append(
                task.ended(
                    ask, status, row.finished_at, stage=row.stage, steps=steps, error=row.error
                )
            )
    return _kept(items)


AI_WORK: Final = (
    AiWorkPart(kind="deal_review", ticks=("companies.deals",), read=deal_reviews),
    AiWorkPart(kind="call_prep", ticks=("companies.call_prep",), read=call_preps),
    AiWorkPart(kind="pre_read", ticks=("companies.meetings",), read=pre_reads),
    AiWorkPart(kind="call_notes", ticks=("companies.call_logs",), read=call_notes),
    # A research's page is its report (the Research tick), else its run (a Lead Finder tick).
    AiWorkPart(
        kind="research",
        ticks=(RESEARCH_TICK, "lead_finder.results", "lead_finder.start_run"),
        read=research,
    ),
    AiWorkPart(kind="weekly_report", ticks=("companies.call_logs",), read=weekly_reports),
    AiWorkPart(kind="day_plan", ticks=day_plan_job.TICKS, read=day_plans),
    AiWorkPart(kind="thank_you", ticks=(thank_you_writer.TICK,), read=thank_yous),
    # It opens on Calendar, so the top bar shows it to people who have that.
    AiWorkPart(kind="week_summary", ticks=("calendar.book",), read=week_summaries),
)
