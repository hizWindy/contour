"""Everyone's weekly reports under BD pipeline (PLAN-V35 T5-2, choice 33): each week with a
report, the newest first, with each person's numbers, whether they sent it, and the three answers
of the ones that are sent. PLAN-V41 T3-2 adds the team's total against the week before. It doesn't
rank people. A report may be there from the Monday on (PLAN-V41 T3-6), so a week also says when its
reports are due: one that isn't sent is "Not due yet" until then, and "Not sent" after it.

**The team's summary** (PLAN-V41 T3-7) is AI's, written ahead from the sent reports only: three
short parts, and each line names the reports it comes from. This is the one route that gives it, so
nobody without the BD pipeline tick reads it. A line whose reports are all gone isn't shown.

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
from core.dashboard_facts import (
    WeeklyReportRecord,
    WeeklySummaryLine,
    WeeklyTeamChange,
    WeeklyTeamSummary,
)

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


class TeamSummaryLineOut(OutModel):
    """One line of the team's summary, and whose reports it comes from."""

    text: str
    reports: list[uuid.UUID] = Field(
        min_length=1,
        description="The `id` of each of the week's `reports` that says it, one or more: open them "
        "from here",
    )
    people: list[str] = Field(
        description="The names of the people who wrote those reports, in the same order: show them "
        "beside the line"
    )


class TeamSummaryOut(OutModel):
    """What AI wrote about the team's week, from the reports people sent. Mark it as AI's."""

    wins: list[TeamSummaryLineOut] = Field(description="The team's wins, at most 5 lines")
    help: list[TeamSummaryLineOut] = Field(description="Where people need help, at most 5 lines")
    focus: list[TeamSummaryLineOut] = Field(
        description="The focus for the week after this one, at most 5 lines: on the Monday it is "
        "written, that is 'This week's focus'"
    )
    from_reports: int = Field(
        description="How many sent reports it read: the 7 in 'From 7 of 9 reports.'"
    )
    of_reports: int = Field(
        description="How many people were due a report: the 9. It can be more than the week's "
        "`people`, because somebody may have no report"
    )
    written_at: datetime | None = Field(
        description="When AI last wrote it. None: nothing is written yet, and `note` says why"
    )
    writing: bool = Field(
        description="AI is writing it now. The lines are the ones from before, so they can stay "
        "on the page meanwhile"
    )
    note: str | None = Field(
        description="One plain line to show: why there is no summary (fewer than 2 reports are "
        "sent, or Claude failed), or why the newest reports aren't in it yet. None: nothing to say"
    )


class TeamWeekOut(OutModel):
    # Added in PLAN-V41 T3-6 and T3-7: always sent, and left optional in the website's types.
    model_config = ConfigDict(json_schema_extra=optional_in_types("due_at", "summary"))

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
    summary: TeamSummaryOut | None = Field(
        description="The team's summary, written by AI on the Monday after the week. None: show "
        "nothing (it is switched off, or the week's summary hasn't been asked for yet)"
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


def _summary(
    summary: WeeklyTeamSummary | None, reports: Sequence[TeamReportOut]
) -> TeamSummaryOut | None:
    """The summary with each line's people by name, from the week's own reports."""
    if summary is None:
        return None
    writers = {str(report.id): report for report in reports if report.sent}

    def part(lines: Sequence[WeeklySummaryLine]) -> list[TeamSummaryLineOut]:
        shown = []
        for line in lines:
            sources = [writers[name] for name in line.reports if name in writers]
            if sources:
                shown.append(
                    TeamSummaryLineOut(
                        text=line.text,
                        reports=[source.id for source in sources],
                        people=[source.person for source in sources],
                    )
                )
        return shown

    return TeamSummaryOut(
        wins=part(summary.wins),
        help=part(summary.help),
        focus=part(summary.focus),
        from_reports=summary.from_reports,
        of_reports=summary.of_reports,
        written_at=summary.written_at,
        writing=summary.writing,
        note=summary.note,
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
                    summary=_summary(page.summaries.get(week), reports),
                    reports=reports,
                )
                for week, reports in by_week.items()
            ],
            total=page.total,
            limit=limit,
            offset=offset,
        )
    return TeamWeeksOut(weeks=[], total=0, limit=limit, offset=offset)
