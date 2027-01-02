"""What the weekly report's pages ask for (PLAN-V35 T5-2): a rep's own reports, one report, its
edits, "Send my report", "Draft it now", everyone's weeks for Reporting's BD pipeline, and the
Today item. The draft itself is `weekly_report.py`; the rows are `weekly_store.py`.

- **Own only.** A person reads, edits and sends their own reports. Someone else's report is "not
  found", never "not allowed", so nobody learns it exists.
- **Sent once.** The first "Send my report" sends it: the numbers are counted once more, then the
  row is marked sent in one statement. A second click answers with the sent report and changes
  nothing. A sent report can't be edited: Levi's email and Reporting show what was sent.
- **Everyone's weeks** (`team_weeks`): each week with each person's numbers and whether they
  sent, and the team's total against the week before. Reporting reads it through core's hook and
  shows it behind its BD pipeline tick (`apps/dashboards/weekly.py`). The answers go only once a
  report is sent: a draft is its writer's own.
- **A week in numbers** (`week_numbers`, PLAN-V41 T3-2): code's four numbers for one of a
  person's weeks, also one with no report yet, and how three of them stand against the week before
  (`weekly_compare.py`).
- **Today** (`weekly_today_items`, through the hook): from Friday 12:00 until it is sent, "Check
  and send your weekly report" in Next up, and Monday's reminder once that has gone. Last week's
  unsent report stays there while this week's isn't due yet. It reads the saved row only: no
  Claude, no HubSpot. Home's "Your weekly report is ready to check" card reads
  the same item from Today's answer, so Home asks nothing more.
- No answer here holds an email address or a phone number: what a rep types is scrubbed like a
  note before it is kept.
"""

import uuid
from collections.abc import Mapping, Sequence
from datetime import date, datetime, timedelta
from typing import Any, Final, Literal, cast

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import weekly_compare
from apps.companies import weekly_store as store
from apps.companies.facts import scrub
from apps.companies.helper_models import WeeklyReport
from apps.companies.weekly_report import (
    CALL_LOGS,
    KEYS,
    PAGE_LINK,
    STEPS,
    STUCK,
    STUCK_MINUTES,
    AnswerKey,
    WeeklyRunner,
    answers_json,
    answers_of,
    gets_report,
    numbers_words,
    recount,
    start_draft,
    why_no_report,
)
from apps.companies.weekly_week import Week, WeekNumbers, count_week
from core.api.errors import Problem
from core.api.models import NO_NUL_PATTERN, OutModel, optional_in_types
from core.auth.models import User
from core.config import Settings
from core.dashboard_facts import (
    WeeklyAnswer,
    WeeklyReportRecord,
    WeeklyReportWeeks,
    WeeklyTeamChange,
)
from core.today_items import TodayAsk, TodayItem

PAGE_SIZE: Final = 10
PAGE_MAX: Final = 52  # a year of weeks
ANSWER_MAX: Final = 4000  # one answer, as the rep types it

ReportStatus = Literal["drafting", "ready", "failed", "sent"]

NOT_FOUND_TITLE: Final = "We can't find that weekly report"
NOT_FOUND: Final = "It may have been removed. Open Weekly report again."
SENT_TITLE: Final = "This report is already sent"
SENT: Final = "A sent report can't be changed. Next week's report is yours to edit."
DRAFTING_TITLE: Final = "AI is still writing this draft"
DRAFTING: Final = "Wait a moment, then try again."
NOT_FOR_YOU_TITLE: Final = "Weekly reports aren't set up for you"
SIGN_IN_OFF: Final = "Sign in to see your weekly report."
WRONG_WEEK_TITLE: Final = "That week can't be drafted"
WRONG_WEEK: Final = "You can draft this week's report or last week's."
NO_WEEK_TITLE: Final = "We can't count that week"
NO_WEEK: Final = "Pick a week from the list: this week, or one of the weeks before it."


# --- What the website gets -----------------------------------------------------------------------


class WeekNumbersOut(OutModel):
    """Code's four numbers for one rep's week. Never written by AI."""

    calls: int = Field(description="Calls made, each once (HubSpot's and Contour's)")
    first_meetings: int = Field(description="First meetings with new leads")
    pre_reads_sent: int = Field(description="Pre-reads this person sent")
    deals_moved: int = Field(description="Their active deals that entered a new stage")


class WeekChangeOut(OutModel):
    """How three of a week's numbers stand against the week before: 8 is 8 more, -3 is 3 fewer,
    and 0 is the same. "Deals moved" has none: our copy of HubSpot keeps only a deal's newest
    stage, so a deal that moved in both weeks would count only for the later one."""

    calls: int = Field(description="This week's calls less the week before's")
    first_meetings: int = Field(description="First meetings, this week less the week before")
    pre_reads_sent: int = Field(description="Pre-reads sent, this week less the week before")
    until: datetime | None = Field(
        description="While the week runs: our last copy of HubSpot. This week is counted up to "
        "this moment, and the week before up to the same weekday and time. None: two whole weeks"
    )


class WeekNumbersNowOut(OutModel):
    """One of a person's weeks in numbers, counted when it is asked for."""

    week_start: date = Field(description="The week's Monday (Melbourne time)")
    week_end: date = Field(description="The week's Sunday")
    numbers: WeekNumbersOut = Field(
        description="Code's four numbers up to now, or of the whole week once it is over. A week "
        "with a report shows the report's own numbers instead"
    )
    change: WeekChangeOut | None = Field(
        description="Against the week before. None when there is nothing fair to compare: on a "
        "Monday (our copy of HubSpot has no whole day of the week yet), before our first copy, "
        "in the person's first week, and without a HubSpot user"
    )


class WeeklyAnswerOut(OutModel):
    key: AnswerKey = Field(description="wins, help (where I need help) or focus (next week)")
    question: str = Field(description="The question, as Admin has it")
    text: str = Field(description="The answer as it stands: AI's draft, then the rep's edits")
    ai_lines: list[str] = Field(
        description="AI's checked lines for this answer, as they came. Empty when AI wrote none"
    )


class WeeklyReportOut(OutModel):
    """One person's weekly report for one week."""

    id: uuid.UUID
    week_start: date = Field(description="The week's Monday (Melbourne time)")
    week_end: date = Field(description="The week's Sunday")
    status: ReportStatus = Field(
        description="`drafting`: being written, read it again every 2 seconds. `ready`: to "
        "check and send. `failed`: AI couldn't write, the rep can still write and send. `sent`"
    )
    stage: int = Field(description="While drafting: how many of its `steps` are done")
    steps: int = Field(description="Its steps: counting the week, writing the draft")
    numbers: WeekNumbersOut
    counted_at: datetime | None = Field(description="When the numbers were last counted")
    answers: list[WeeklyAnswerOut] = Field(description="The three answers, in their order")
    ai_written: bool = Field(
        description="AI wrote part of it: show 'Written by AI. Check it before you send it.'"
    )
    note: str | None = Field(
        description="One plain line on why there is no AI text (AI is off, its limit is "
        "reached, nothing to read, or Claude failed). None when AI wrote it"
    )
    can_edit: bool = Field(description="The answers can be changed: it isn't sent or drafting")
    can_send: bool = Field(description="'Send my report' would send it now")
    can_draft: bool = Field(
        description="'Draft it now' would start an AI draft: it isn't sent and has no AI text"
    )
    drafted_at: datetime | None
    edited_at: datetime | None
    sent_at: datetime | None
    nudged_at: datetime | None = Field(description="When Monday's reminder went, if it did")


class WeeklyReportsOut(OutModel):
    """A person's own weekly reports: this week first, then the weeks before it."""

    # Added in PLAN-V35 T5-7: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("ai_enabled"))

    week_start: date = Field(description="This week's Monday (Melbourne time)")
    week_end: date
    gets_report: bool = Field(description="This person gets a weekly report")
    why_not: str | None = Field(description="Why not, in plain words. None when they get one")
    can_draft: bool = Field(
        description="'Draft it now' would start this week's draft: there is no report for this "
        "week yet, or it has no AI text and isn't sent"
    )
    ai_enabled: bool = Field(
        description="AI drafting is switched on (PLAN-V35 T5-7). False: 'Draft it now' makes "
        "the report with code's numbers only, and the answers are the rep's to write"
    )
    reports: list[WeeklyReportOut] = Field(description="The newest week first")
    total: int
    limit: int
    offset: int


class WeeklyAnswerIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: AnswerKey
    text: str = Field(max_length=ANSWER_MAX, pattern=NO_NUL_PATTERN)


class WeeklyEditIn(BaseModel):
    """The answers to change. One left out stays as it is."""

    model_config = ConfigDict(extra="forbid")

    answers: list[WeeklyAnswerIn] = Field(min_length=1, max_length=len(KEYS))


class WeeklyDraftIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    week_start: date | None = Field(
        None, description="The week's Monday: this week (the default) or last week"
    )


def _answers_out(row: WeeklyReport) -> list[WeeklyAnswerOut]:
    answers = answers_of(row.answers)
    questions = {
        item.get("key"): str(item.get("text") or "")
        for item in row.questions or ()
        if isinstance(item, Mapping)
    }
    lines: dict[Any, list[str]] = {
        item.get("key"): [str(line) for line in item.get("lines") or ()]
        for item in row.draft or ()
        if isinstance(item, Mapping)
    }
    return [
        WeeklyAnswerOut(
            key=key, question=questions.get(key, ""), text=answers[key], ai_lines=lines.get(key, [])
        )
        for key in KEYS
    ]


def _numbers_out(row: WeeklyReport) -> WeekNumbersOut:
    return WeekNumbersOut(**WeekNumbers.of(row.numbers).as_json())


def report_out(row: WeeklyReport, *, may_draft: bool = True) -> WeeklyReportOut:
    unsent = row.status in store.UNSENT
    return WeeklyReportOut(
        id=row.id,
        week_start=row.week_start,
        week_end=Week(row.week_start).end,
        status=cast(ReportStatus, row.status),  # the table's check keeps it to these
        stage=row.stage,
        steps=STEPS,
        numbers=_numbers_out(row),
        counted_at=row.counted_at,
        answers=_answers_out(row),
        ai_written=row.ai_written,
        note=row.error,
        can_edit=unsent,
        can_send=unsent,
        can_draft=unsent and not row.ai_written and may_draft,
        drafted_at=row.drafted_at,
        edited_at=row.edited_at,
        sent_at=row.sent_at,
        nudged_at=row.nudged_at,
    )


# --- A person's own reports ----------------------------------------------------------------------


def _not_found() -> Problem:
    return Problem(404, NOT_FOUND_TITLE, NOT_FOUND, code="weekly_report_not_found")


async def _fail_if_stuck(
    session: AsyncSession, row: WeeklyReport, runner: WeeklyRunner, now: datetime
) -> None:
    """A draft a restart left running fails here, in plain words, so the rep isn't left waiting."""
    if row.status == "drafting" and not runner.running(row.id):
        failed = await store.fail_stuck(
            session, row.id, before=store.stuck_before(now, STUCK_MINUTES), why=STUCK
        )
        await session.commit()
        if failed:
            await session.refresh(row)


async def my_reports(
    session: AsyncSession,
    user: User | None,
    *,
    runner: WeeklyRunner,
    now: datetime,
    limit: int,
    offset: int,
    ai_enabled: bool,
) -> WeeklyReportsOut:
    week = Week.of(now)
    if user is None:  # sign-in is off: nobody is "me"
        return WeeklyReportsOut(
            week_start=week.start,
            week_end=week.end,
            gets_report=False,
            why_not=SIGN_IN_OFF,
            can_draft=False,
            ai_enabled=ai_enabled,
            reports=[],
            total=0,
            limit=limit,
            offset=offset,
        )
    rows, total = await store.mine(session, user.id, limit=limit, offset=offset)
    for row in rows:
        await _fail_if_stuck(session, row, runner, now)
    gets = gets_report(user)
    this = next((row for row in rows if row.week_start == week.start), None)
    if this is None and offset:
        this = await store.of_week(session, user.id, week.start)
    return WeeklyReportsOut(
        week_start=week.start,
        week_end=week.end,
        gets_report=gets,
        why_not=why_no_report(user),
        can_draft=gets and (this is None or (this.status in store.UNSENT and not this.ai_written)),
        ai_enabled=ai_enabled,
        reports=[report_out(row, may_draft=gets) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


async def week_numbers(
    session: AsyncSession, user: User | None, week_start: date, *, now: datetime
) -> WeekNumbersNowOut:
    """One of my weeks in numbers, and against the week before (PLAN-V41 T3-2): this week, or one
    of the year before it. It reads our own tables only, and saves nothing."""
    if user is None:
        raise Problem(409, NOT_FOR_YOU_TITLE, SIGN_IN_OFF, code="weekly_report_not_for_you")
    week, this = Week(week_start), Week.of(now)
    if week_start.weekday() != 0 or not (
        this.start - timedelta(weeks=PAGE_MAX) <= week_start <= this.start
    ):
        raise Problem(422, NO_WEEK_TITLE, NO_WEEK, code="weekly_report_week")
    change = await weekly_compare.compare_week(session, user, week, now)
    return WeekNumbersNowOut(
        week_start=week.start,
        week_end=week.end,
        numbers=WeekNumbersOut(**(await count_week(session, user, week, now)).as_json()),
        change=None
        if change is None
        else WeekChangeOut(
            calls=change.change.calls,
            first_meetings=change.change.first_meetings,
            pre_reads_sent=change.change.pre_reads_sent,
            until=change.until,
        ),
    )


async def _mine(session: AsyncSession, user: User | None, report_id: uuid.UUID) -> WeeklyReport:
    row = await store.by_id(session, report_id)
    if row is None or user is None or row.user_id != user.id:
        raise _not_found()
    return row


async def read_report(
    session: AsyncSession,
    user: User | None,
    report_id: uuid.UUID,
    *,
    runner: WeeklyRunner,
    now: datetime,
) -> WeeklyReportOut:
    row = await _mine(session, user, report_id)
    await _fail_if_stuck(session, row, runner, now)
    return report_out(row, may_draft=user is not None and gets_report(user))


def _refuse_change(row: WeeklyReport) -> Problem:
    if row.status == "sent":
        return Problem(409, SENT_TITLE, SENT, code="weekly_report_sent")
    return Problem(409, DRAFTING_TITLE, DRAFTING, code="weekly_report_drafting")


async def edit_report(
    session: AsyncSession,
    user: User | None,
    report_id: uuid.UUID,
    body: WeeklyEditIn,
    *,
    now: datetime,
) -> WeeklyReportOut:
    """Saves the rep's answers. An email address or a phone number typed in is blanked, as in a
    note."""
    row = await _mine(session, user, report_id)
    answers = answers_of(row.answers)
    for item in body.answers:
        answers[item.key] = scrub(item.text.strip())
    if not await store.save_answers(session, row.id, answers_json(answers), now):
        await session.rollback()
        await session.refresh(row)
        raise _refuse_change(row)
    await session.commit()
    await session.refresh(row)
    return report_out(row, may_draft=user is not None and gets_report(user))


async def send_report(
    session: AsyncSession, user: User | None, report_id: uuid.UUID, *, now: datetime
) -> WeeklyReportOut:
    """ "Send my report": sent once. A second click answers with the sent report."""
    row = await _mine(session, user, report_id)
    if row.status == "drafting":
        raise _refuse_change(row)
    if row.status != "sent":
        await recount(session, row, now)  # the numbers as they are when it goes
        await session.flush()
        await store.mark_sent(session, row.id, now)
        await session.commit()
        await session.refresh(row)
    return report_out(row, may_draft=False)


async def draft_now(
    session: AsyncSession,
    user: User | None,
    body: WeeklyDraftIn,
    *,
    settings: Settings,
    runner: WeeklyRunner,
    now: datetime,
) -> tuple[WeeklyReportOut, bool]:
    """ "Draft it now": the rep's own draft for this week (or last week), inside the same switch
    and caps as Friday's job. (the report, whether a draft started). With AI off or at its limit
    the report is still made, with code's numbers and a line saying why."""
    if user is None:
        raise Problem(409, NOT_FOR_YOU_TITLE, SIGN_IN_OFF, code="weekly_report_not_for_you")
    why = why_no_report(user)
    if why is not None:
        raise Problem(409, NOT_FOR_YOU_TITLE, why, code="weekly_report_not_for_you")
    this = Week.of(now)
    week = Week(body.week_start) if body.week_start is not None else this
    if week.start not in (this.start, this.previous().start):
        raise Problem(422, WRONG_WEEK_TITLE, WRONG_WEEK, code="weekly_report_week")
    started = await start_draft(
        session, user, week, trigger="person", made_by=user.id, now=now, running=runner.running
    )
    if started.new:
        runner.start(started.report_id, settings, now=now)
    row = await store.by_id(session, started.report_id)
    if row is None:
        raise _not_found()
    await session.refresh(row)
    return report_out(row), started.new


# --- Everyone's weeks, for Reporting's BD pipeline -----------------------------------------------


async def team_weeks(
    session: AsyncSession, now: datetime, limit: int, offset: int
) -> WeeklyReportWeeks:
    """Each week with a report, the newest first (this week too), with each person's numbers and
    whether they sent, and the team's total against the week before: Reporting's reader
    (`core/dashboard_facts.py`, `weekly_reports`). A report's answers go only once it is sent."""
    weeks, total = await store.weeks_page(
        session, before=Week.of(now).following().start, limit=limit, offset=offset
    )
    reports = []
    people: dict[date, list[User]] = {}
    for row, person in await store.of_weeks(session, weeks):
        people.setdefault(row.week_start, []).append(person)
        numbers = WeekNumbers.of(row.numbers)
        sent = row.status == "sent"
        reports.append(
            WeeklyReportRecord(
                id=str(row.id),
                person=person.name,
                week_start=row.week_start,
                sent_at=row.sent_at if sent else None,
                calls=numbers.calls,
                first_meetings=numbers.first_meetings,
                pre_reads_sent=numbers.pre_reads_sent,
                deals_moved=numbers.deals_moved,
                answers=tuple(
                    WeeklyAnswer(key=answer.key, question=answer.question, text=answer.text)
                    for answer in _answers_out(row)
                )
                if sent
                else (),
            )
        )
    compared = await weekly_compare.compare_team(session, people, now)
    return WeeklyReportWeeks(
        weeks=weeks,
        reports=reports,
        total=total,
        changes={
            week: WeeklyTeamChange(
                calls=one.change.calls,
                first_meetings=one.change.first_meetings,
                pre_reads_sent=one.change.pre_reads_sent,
                until=one.until,
            )
            for week, one in compared.items()
        },
    )


# --- Today (through the hook) --------------------------------------------------------------------

TODAY_KIND: Final = "weekly_report"
CHECK_TITLE: Final = "Check and send your weekly report"
NUDGE_TITLE: Final = "Your weekly report isn't sent yet"
CHECK_BUTTON: Final = "Check it"


async def weekly_today_items(session: AsyncSession, ask: TodayAsk) -> Sequence[TodayItem]:
    """The person's newest report that is drafted and not sent, from Friday 12:00 of its week
    until it is sent (at most until the end of the week after). After Monday's reminder it says
    so. Read from the saved row only.

    Only a week whose Friday 12:00 has passed counts. So this week's report, drafted early with
    "Draft it now" on a Tuesday, doesn't hide last week's that still waits to be sent."""
    user = ask.user
    if user is None or ask.viewer or not ask.may(CALL_LOGS) or not gets_report(user):
        return []
    this = Week.of(ask.now)
    last = this.previous()
    due = this if ask.now >= this.friday_noon else last
    row = await store.newest_unsent(session, user.id, since=last.start, until=due.start)
    if row is None:
        return []
    week = Week(row.week_start)
    nudged = row.nudged_at is not None
    numbers = numbers_words(WeekNumbers.of(row.numbers))
    return [
        TodayItem(
            key=f"weekly_report:{row.week_start.isoformat()}",
            kind=TODAY_KIND,
            title=NUDGE_TITLE if nudged else CHECK_TITLE,
            line=f"Last week: {numbers}." if week.over(ask.now) else f"This week: {numbers}.",
            link=PAGE_LINK,
            place="next_up",
            weight=85 if nudged else 70,
            button=CHECK_BUTTON,
            needs=(CALL_LOGS,),
        )
    ]
