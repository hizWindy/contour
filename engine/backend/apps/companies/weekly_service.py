"""What the weekly report's pages ask for (PLAN-V35 T5-2): a rep's own reports, one report, its
edits, "Send my report", "Draft it now", everyone's weeks for Reporting's BD pipeline, and the
Today item. The draft itself is `weekly_report.py`; the rows are `weekly_store.py`.

- **Own only.** A person reads, edits and sends their own reports. Someone else's report is "not
  found", never "not allowed", so nobody learns it exists.
- **Sent once.** The first "Send my report" sends it: the numbers are counted once more, then the
  row is marked sent in one statement. A second click answers with the sent report and changes
  nothing. A sent report can't be edited: Levi's email and Reporting show what was sent.
- **It fills itself in** (PLAN-V41 T3-6, `weekly_boxes.py`): AI adds to the three boxes from Monday
  on. So three things are kept apart. AI's daily lines (`daily_only`) don't use up the week's draft.
  A line AI added after the page was opened is never sent unseen (`ai_at`) and never lost under the
  person's own save (`based_on`). And the page opens on last week's report while that one isn't
  sent (`opens_on`), because this week's is always there now.
- **Everyone's weeks** (`team_weeks`): each week with each person's numbers and whether they
  sent, the team's total against the week before, and the team's summary (PLAN-V41 T3-7,
  `team_summary.py`). Reporting reads it through core's hook and shows it behind its BD pipeline
  tick (`apps/dashboards/weekly.py`). The answers go only once a report is sent: a draft is its
  writer's own. A report sent after the week is over may be late for the summary, so the send says
  so (`team_summary.report_sent`), and doesn't wait for it.
- **A week in numbers** (`week_numbers`, PLAN-V41 T3-2): code's four numbers for one of a
  person's weeks, also one with no report yet, and how three of them stand against the week before
  (`weekly_compare.py`).
- **Today** (`weekly_today_items`, through the hook): from Friday 12:00 until it is sent, "Check
  and send your weekly report" in Next up, and Monday's reminder once that has gone. Last week's
  unsent report stays there while this week's isn't due yet. Its link names the report's week. It
  reads the saved row only: no Claude, no HubSpot. Home's "Your weekly report is ready to check"
  card reads the same item from Today's answer, so Home asks nothing more.
- No answer here holds an email address or a phone number: what a rep types is scrubbed like a
  note before it is kept.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from typing import Final, Literal, cast

from fastapi import FastAPI
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import team_summary, weekly_compare
from apps.companies import weekly_store as store
from apps.companies.facts import scrub
from apps.companies.helper_models import WeeklyReport
from apps.companies.weekly_boxes import (
    ANSWER_MAX,
    KEYS,
    AnswerKey,
    answers_json,
    answers_of,
    edited,
)
from apps.companies.weekly_report import (
    CALL_LOGS,
    STEPS,
    WeeklyRunner,
    fail_if_stuck,
    gets_report,
    numbers_words,
    page_of,
    recount,
    so_far_of,
    start_draft,
    why_no_report,
)
from apps.companies.weekly_week import MELBOURNE, Week, WeekNumbers, count_week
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

ReportStatus = Literal["drafting", "ready", "failed", "sent"]

NOT_FOUND_TITLE: Final = "We can't find that weekly report"
NOT_FOUND: Final = "It may have been removed. Open Weekly report again."
SENT_TITLE: Final = "This report is already sent"
SENT: Final = "A sent report can't be changed. Next week's report is yours to edit."
DRAFTING_TITLE: Final = "AI is still writing this draft"
DRAFTING: Final = "Wait a moment, then try again."
AI_ADDED_TITLE: Final = "AI added to your report"
AI_ADDED: Final = (
    "It wrote in your report after you opened this page, so nothing was sent. Check it, then send "
    "it."
)
CHANGED_TITLE: Final = "Your report was changed"
CHANGED: Final = (
    "Its words were changed in another tab or on another device, so nothing was sent. Check it, "
    "then send it."
)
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
    # Added in PLAN-V41 T3-6: always sent, and left optional in the website's types.
    model_config = ConfigDict(json_schema_extra=optional_in_types("waiting"))

    key: AnswerKey = Field(description="wins, help (where I need help) or focus (next week)")
    question: str = Field(description="The question, as Admin has it")
    text: str = Field(
        description="The box as it stands: AI's words, the person's own, or AI's with their edits"
    )
    ai_lines: list[str] = Field(
        description="AI's own lines in this box as it last left them, oldest first: its daily "
        "lines, or the week's draft. The box is still AI's while `text` is these lines and "
        "nothing else. Empty: AI never wrote in it"
    )
    waiting: list[str] = Field(
        description="AI's newer lines that wait beside the box, oldest first, each with 'Add', "
        "because the person changed or cleared it. AI never writes in such a box. To add one, "
        "save the box with the line under its words: it then stops waiting. Empty once sent"
    )


class WeeklyReportOut(OutModel):
    """One person's weekly report for one week. With AI's daily fill switched on it is there from
    Monday 5:00 pm (PLAN-V41 T3-6)."""

    # Added in PLAN-V41 T3-6: always sent, and left optional in the website's types.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types("due_at", "daily_only", "added_today", "ai_at")
    )

    id: uuid.UUID
    week_start: date = Field(description="The week's Monday (Melbourne time)")
    week_end: date = Field(description="The week's Sunday")
    due_at: datetime = Field(
        description="Friday 12:00 of its week (Melbourne time), when it is due. Before it, 'Send "
        "my report' asks once: 'The week isn't over. Send it now?'"
    )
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
        description="AI wrote part of it, in its daily lines or in the week's draft: show "
        "'Written by AI. Check it before you send it.'"
    )
    daily_only: bool = Field(
        description="AI's draft of the whole week isn't written yet: the report holds AI's daily "
        "lines only, or nothing yet. 'Draft it now' stays (with `can_draft`), while `ai_enabled`"
    )
    added_today: int = Field(
        description="How many lines AI put in the boxes today: 'AI added 2 lines today.' 0: say "
        "nothing. Lines that wait beside a box aren't counted. 0 once it is sent"
    )
    ai_at: datetime | None = Field(
        description="When AI last wrote in the boxes. None: never. Give the one on screen back "
        "with 'Send my report', so a line nobody has seen is never sent"
    )
    note: str | None = Field(
        description="One plain line on why AI's draft of the whole week didn't come (AI is off, "
        "its limit is reached, nothing to read, or Claude failed). Show it whenever it is there, "
        "also with AI's daily lines in the boxes. None when there is nothing to say"
    )
    can_edit: bool = Field(description="The answers can be changed: it isn't sent or drafting")
    can_send: bool = Field(description="'Send my report' would send it now")
    can_draft: bool = Field(
        description="'Draft it now' would start AI's draft of the whole week: it isn't sent, and "
        "that draft isn't written yet. AI's daily lines don't use it up"
    )
    drafted_at: datetime | None = Field(
        description="When the week's draft was last written, or failed. None: not drafted yet"
    )
    edited_at: datetime | None
    sent_at: datetime | None
    nudged_at: datetime | None = Field(description="When Monday's reminder went, if it did")


class WeeklyReportsOut(OutModel):
    """A person's own weekly reports: this week first, then the weeks before it."""

    # Added in PLAN-V35 T5-7 and PLAN-V41 T3-6: the API always sends them, and the website's types
    # leave them optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("ai_enabled", "opens_on"))

    week_start: date = Field(description="This week's Monday (Melbourne time)")
    week_end: date
    opens_on: date = Field(
        description="The Monday of the week the page opens on when its address names none: last "
        "week while its report is there and isn't sent, else this week"
    )
    gets_report: bool = Field(description="This person gets a weekly report")
    why_not: str | None = Field(description="Why not, in plain words. None when they get one")
    can_draft: bool = Field(
        description="'Draft it now' would start this week's draft: there is no report for this "
        "week yet, or it isn't sent and holds no draft of the whole week (AI's daily lines "
        "don't count)"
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
    based_on: str | None = Field(
        None,
        max_length=ANSWER_MAX,
        pattern=NO_NUL_PATTERN,
        description="The box's words as the server last gave them to this page, before the "
        "person changed them. If AI has added a line since, it then waits beside the box. Without "
        "this, such a line is lost under the save",
    )


class WeeklyEditIn(BaseModel):
    """The answers to change. One left out stays as it is."""

    model_config = ConfigDict(extra="forbid")

    answers: list[WeeklyAnswerIn] = Field(min_length=1, max_length=len(KEYS))


class WeeklySendIn(BaseModel):
    """What the person saw when they pressed Send."""

    model_config = ConfigDict(extra="forbid")

    ai_at: AwareDatetime | None = Field(
        description="The report's `ai_at` on the page when Send was pressed, null and all. If AI "
        "wrote in the report after that, nothing is sent: 409 `weekly_report_ai_added`"
    )
    edited_at: AwareDatetime | None = Field(
        None,
        description="The report's `edited_at` on the page when Send was pressed, null and all. If "
        "its person changed it after that, in another tab or on a phone, nothing is sent: 409 "
        "`weekly_report_changed`. Left out, it isn't checked",
    )


class WeeklyDraftIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    week_start: date | None = Field(
        None, description="The week's Monday: this week (the default) or last week"
    )


def _answers_out(row: WeeklyReport) -> list[WeeklyAnswerOut]:
    answers, so_far = answers_of(row.answers), so_far_of(row)
    questions = {
        item.get("key"): str(item.get("text") or "")
        for item in row.questions or ()
        if isinstance(item, Mapping)
    }
    return [
        WeeklyAnswerOut(
            key=key,
            question=questions.get(key, ""),
            text=answers[key],
            ai_lines=list(so_far.box(key).lines),
            waiting=[] if row.status == "sent" else list(so_far.box(key).waiting),
        )
        for key in KEYS
    ]


def _numbers_out(row: WeeklyReport) -> WeekNumbersOut:
    return WeekNumbersOut(**WeekNumbers.of(row.numbers).as_json())


def due_at(week: Week) -> datetime:
    """When the week's reports are due (Friday 12:00 in Melbourne), in UTC like every time here."""
    return week.friday_noon.astimezone(UTC)


def ai_at(row: WeeklyReport) -> datetime | None:
    """When AI last wrote in the report's boxes: the daily fill, or the week's draft."""
    moments = (row.filled_at, row.drafted_at if row.ai_written else None)
    return max((at for at in moments if at is not None), default=None)


def report_out(row: WeeklyReport, *, now: datetime, may_draft: bool = True) -> WeeklyReportOut:
    unsent = row.status in store.UNSENT
    week, so_far = Week(row.week_start), so_far_of(row)
    return WeeklyReportOut(
        id=row.id,
        week_start=week.start,
        week_end=week.end,
        due_at=due_at(week),
        status=cast(ReportStatus, row.status),  # the table's check keeps it to these
        stage=row.stage,
        steps=STEPS,
        numbers=_numbers_out(row),
        counted_at=row.counted_at,
        answers=_answers_out(row),
        ai_written=row.ai_written or so_far.ai_wrote,
        daily_only=row.status == "ready" and row.drafted_at is None,
        added_today=so_far.added_today(now.astimezone(MELBOURNE).date()) if unsent else 0,
        ai_at=ai_at(row),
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
            opens_on=week.start,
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
        await fail_if_stuck(session, row, now, running=runner.running)
    gets = gets_report(user)

    async def of_week(start: date) -> WeeklyReport | None:
        found = next((row for row in rows if row.week_start == start), None)
        if found is None and len(rows) < total:  # not on this page of the list
            found = await store.of_week(session, user.id, start)
        return found

    this, last = await of_week(week.start), await of_week(week.previous().start)
    return WeeklyReportsOut(
        week_start=week.start,
        week_end=week.end,
        opens_on=last.week_start if last is not None and last.status != "sent" else week.start,
        gets_report=gets,
        why_not=why_no_report(user),
        can_draft=gets and (this is None or (this.status in store.UNSENT and not this.ai_written)),
        ai_enabled=ai_enabled,
        reports=[report_out(row, now=now, may_draft=gets) for row in rows],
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


async def _mine(
    session: AsyncSession, user: User | None, report_id: uuid.UUID, *, change: bool = False
) -> WeeklyReport:
    """The person's own report. `change`: it is held until the caller commits, so what AI adds at
    the same moment comes before or after, never in between."""
    row = await (store.to_change if change else store.by_id)(session, report_id)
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
    await fail_if_stuck(session, row, now, running=runner.running)
    return report_out(row, now=now, may_draft=user is not None and gets_report(user))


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
    note. What AI did with each box is kept beside it (`weekly_boxes.edited`)."""
    row = await _mine(session, user, report_id, change=True)
    if row.status not in store.UNSENT:
        raise _refuse_change(row)
    answers, so_far = answers_of(row.answers), so_far_of(row)
    boxes = dict(so_far.boxes)
    for item in body.answers:
        text = scrub(item.text.strip(), keep_links=True)
        boxes[item.key] = edited(
            answers[item.key], so_far.box(item.key), text, based_on=item.based_on
        )
        answers[item.key] = text
    row.answers, row.edited_at = answers_json(answers), now
    if any(box != so_far.box(key) for key, box in boxes.items()):
        row.so_far = replace(so_far, boxes=boxes).as_json()
    await session.commit()
    await session.refresh(row)
    return report_out(row, now=now, may_draft=user is not None and gets_report(user))


async def send_report(
    session: AsyncSession,
    user: User | None,
    report_id: uuid.UUID,
    body: WeeklySendIn | None,
    *,
    app: FastAPI,
    settings: Settings,
    now: datetime,
) -> WeeklyReportOut:
    """ "Send my report": sent once. A second click answers with the sent report. A report AI
    wrote in after the page was opened isn't sent, and neither is one changed in another tab: its
    person hasn't seen those words here. `body` is None from a page that doesn't say what it
    showed. `app`: the team's summary is brought up to
    date in its background when this report is late for it, while that helper is on."""
    row = await _mine(session, user, report_id, change=True)
    if row.status == "drafting":
        raise _refuse_change(row)
    if row.status != "sent":
        wrote = ai_at(row)
        if body is not None and wrote is not None and (body.ai_at is None or wrote > body.ai_at):
            raise Problem(409, AI_ADDED_TITLE, AI_ADDED, code="weekly_report_ai_added")
        if body is not None and "edited_at" in body.model_fields_set:
            seen, edited = body.edited_at, row.edited_at
            if edited is not None and (seen is None or edited > seen):
                raise Problem(409, CHANGED_TITLE, CHANGED, code="weekly_report_changed")
        await recount(session, row, now)  # the numbers as they are when it goes
        await session.flush()
        sent = await store.mark_sent(session, row.id, now)
        await session.commit()
        await session.refresh(row)
        if sent:
            team_summary.report_sent(app, settings, Week(row.week_start), now)
    return report_out(row, now=now, may_draft=False)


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
    return report_out(row, now=now), started.new


# --- Everyone's weeks, for Reporting's BD pipeline -----------------------------------------------


async def team_weeks(
    session: AsyncSession, now: datetime, limit: int, offset: int
) -> WeeklyReportWeeks:
    """Each week with a report, the newest first (this week too), with each person's numbers and
    whether they sent, the team's total against the week before, and its summary: Reporting's
    reader (`core/dashboard_facts.py`, `weekly_reports`). A report's answers go only once it is
    sent."""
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
        due={week: due_at(Week(week)) for week in weeks},
        summaries=await team_summary.summaries_of(session, weeks, now),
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
            link=page_of(week.start),
            place="next_up",
            weight=85 if nudged else 70,
            button=CHECK_BUTTON,
            needs=(CALL_LOGS,),
        )
    ]
