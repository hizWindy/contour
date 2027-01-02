"""Everyone's weekly reports under BD pipeline (PLAN-V35 T5-2, choice 33): each week with a
report, the newest first, with each person's numbers, whether they sent it, and the three answers
of the ones that are sent. PLAN-V41 T3-2 adds the team's total against the week before. It doesn't
rank people. A report may be there from the Monday on (PLAN-V41 T3-6), so a week also says when its
reports are due: one that isn't sent is "Not due yet" until then, and "Not sent" after it.

Reporting never imports a project: the Companies project hands the weeks over through core's
hook (`core/dashboard_facts.py`, `weekly_reports`). It reads saved rows only: no Claude and no
HubSpot when the page opens. Behind the BD pipeline tick.
"""

import uuid
from collections.abc import Sequence
from datetime import date, datetime, timedelta
from typing import Final

from pydantic import ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.models import OutModel, optional_in_types
from core.apps import AppSpec
from core.dashboard_facts import WeeklyReportRecord, WeeklyTeamChange

WEEKS: Final = 4
WEEKS_MAX: Final = 26


class TeamNumbersOut(OutModel):
    """Code's four numbers for one rep's week. Never written by AI."""

    calls: int
    first_meetings: int
    pre_reads_sent: int
    deals_moved: int


class TeamAnswerOut(OutModel):
    key: str = Field(description="wins, help (where I need help) or focus (next week)")
    question: str
    text: str


class TeamReportOut(OutModel):
    """One person's weekly report in a week."""

    id: uuid.UUID
    person: str = Field(description="The person's name")
    sent: bool
    sent_at: datetime | None
    numbers: TeamNumbersOut
    answers: list[TeamAnswerOut] = Field(
        description="The three answers once it is sent. Empty before: a draft is its writer's"
    )


class TeamChangeOut(OutModel):
    """The team's total against the week before, of the people with a report that week: 8 is 8
    more, -3 is 3 fewer, and 0 is the same. "Deals moved" can't be compared: our copy of HubSpot
    keeps only a deal's newest stage."""

    calls: int
    first_meetings: int
    pre_reads_sent: int
    until: datetime | None = Field(
        description="While the week runs: our last copy of HubSpot. The week is counted up to "
        "this moment, and the week before up to the same weekday and time. None: two whole weeks"
    )


class TeamWeekOut(OutModel):
    # Added in PLAN-V41 T3-6: always sent, and left optional in the website's types.
    model_config = ConfigDict(json_schema_extra=optional_in_types("due_at"))

    week_start: date = Field(description="The week's Monday (Melbourne time)")
    week_end: date = Field(description="The week's Sunday")
    due_at: datetime | None = Field(
        description="When the week's reports are due: Friday 12:00 (Melbourne time). A report that "
        "isn't sent says 'Not due yet' before it, and 'Not sent' from then on"
    )
    people: int = Field(description="How many people have a report for the week")
    sent: int = Field(description="How many of them sent it")
    change: TeamChangeOut | None = Field(
        description="The team's total against the week before. None when there is nothing fair to "
        "compare: on a Monday, before our first copy of HubSpot, or when everybody is new"
    )
    reports: list[TeamReportOut] = Field(description="By the person's name")


class TeamWeeksOut(OutModel):
    """Everyone's weekly reports by week, the newest week first."""

    weeks: list[TeamWeekOut]
    total: int = Field(description="How many weeks have a report")
    limit: int
    offset: int


def _report(record: WeeklyReportRecord) -> TeamReportOut:
    return TeamReportOut(
        id=uuid.UUID(record.id),
        person=record.person,
        sent=record.sent_at is not None,
        sent_at=record.sent_at,
        numbers=TeamNumbersOut(
            calls=record.calls,
            first_meetings=record.first_meetings,
            pre_reads_sent=record.pre_reads_sent,
            deals_moved=record.deals_moved,
        ),
        answers=[
            TeamAnswerOut(key=answer.key, question=answer.question, text=answer.text)
            for answer in record.answers
        ],
    )


def _change(change: WeeklyTeamChange | None) -> TeamChangeOut | None:
    if change is None:
        return None
    return TeamChangeOut(
        calls=change.calls,
        first_meetings=change.first_meetings,
        pre_reads_sent=change.pre_reads_sent,
        until=change.until,
    )


async def team_weeks(
    session: AsyncSession, specs: Sequence[AppSpec], *, now: datetime, limit: int, offset: int
) -> TeamWeeksOut:
    """The weeks from the project that keeps weekly reports. With none loaded, no weeks."""
    for spec in specs:
        hook = spec.dashboard_facts
        reader = hook.weekly_reports if hook is not None else None
        if reader is None:
            continue
        page = await reader(session, now, limit, offset)
        by_week: dict[date, list[TeamReportOut]] = {week: [] for week in page.weeks}
        for record in page.reports:
            by_week.setdefault(record.week_start, []).append(_report(record))
        return TeamWeeksOut(
            weeks=[
                TeamWeekOut(
                    week_start=week,
                    week_end=week + timedelta(days=6),
                    due_at=page.due.get(week),
                    people=len(reports),
                    sent=sum(report.sent for report in reports),
                    change=_change(page.changes.get(week)),
                    reports=reports,
                )
                for week, reports in by_week.items()
            ],
            total=page.total,
            limit=limit,
            offset=offset,
        )
    return TeamWeeksOut(weeks=[], total=0, limit=limit, offset=offset)
