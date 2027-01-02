"""The weekly report's jobs and two emails (PLAN-V35 T5-2, choice 33). Each is off until a person
switches it on in Admin, Schedules.

- **The daily fill** (`companies.weekly_report_fill`, each weekday at 17:00, PLAN-V41 T3-6): AI
  reads the notes of this week that it hasn't read yet, and adds lines to each report
  (`weekly_fill.py`). On a Monday it first reads what it hasn't read of last week, into the
  reports that aren't sent. The scheduler has no "weekdays", so it starts every day and the job
  itself skips a weekend, as First calls does. While its helper is off or at its cap it starts
  nothing.
- **Friday's draft** (`companies.weekly_report_draft`, Fridays at 12:00 Melbourne time): a report
  for everyone who gets one, one after the other. Each has code's numbers, and AI's draft of the
  three answers when the helper is on and inside its caps (`weekly_report.WeeklyRunner`). A
  person who has a report already (sent, or drafted) is left alone, and two starts at once
  draft each report once. AI's daily lines aren't a draft. A start on time drafts this week from
  Thursday on, so the job can be moved earlier (Friday 11:30, Thursday 16:00) and still draft the
  week that is ending; from Monday to Wednesday it drafts last week's. "Run now" drafts this week
  from Friday 12:00, and last week's before that.
- **Monday's reminder** (`companies.weekly_report_nudge`, Mondays at 9:00): for each of last
  week's reports that is drafted and not sent, once: Today's item turns into the reminder, and
  one email goes to the rep with their numbers and a link. Marking the reminder is one statement
  (`weekly_store.mark_nudged`), so a second start sends nothing.
- **The team's summary** (`companies.team_summary`, Mondays at 10:55, PLAN-V41 T3-7): AI reads the
  reports people sent for last week and writes three short parts (`team_summary.py`). With fewer
  than 2 sent it asks nothing and says so. While its helper is off or at its cap it starts
  nothing. A start with no new report since the last one costs nothing.
- **Monday's email** (`companies.weekly_report_email`, Mondays at 11:00): one email to the
  addresses in Admin, Settings ("Weekly report: who gets Monday's email"; empty as it starts, so
  nothing is sent), with each rep's numbers for last week, who has sent, and a link to
  Reporting's BD pipeline. Once a week: the email's key stops a second copy. It holds nothing of
  the team's summary.
- **Both emails** go to Contour addresses only (`core/email/internal.only_internal`), and hold
  numbers, staff names and a link: never a client's name, a note or an answer. Until an email
  service is set up they are written to the log and nothing is sent.
- Both Monday jobs first count last week's numbers once more, now that the week has ended.

Log lines hold counts and reasons only: never an address or a name.
"""

import asyncio
import html
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, time
from decimal import Decimal
from typing import Any, Final

from fastapi import FastAPI

from apps.companies import weekly_store as store
from apps.companies.links import BD_PIPELINE_PAGE, bd_pipeline_link, weekly_report_link
from apps.companies.meeting_job import email_sender
from apps.companies.team_summary import due_people, write_summary
from apps.companies.weekly_fill import fill_all
from apps.companies.weekly_report import (
    PAGE_LINK,
    gets_report,
    numbers_words,
    reporters,
    sessions_of,
    start_draft,
    weekly_runner,
)
from apps.companies.weekly_report import recount_week as count_again
from apps.companies.weekly_week import MELBOURNE, Week, WeekNumbers, count_week
from core.ai_notes import daily_left, may_ask
from core.auth.models import User
from core.claude.client import configure_claude
from core.config import Settings
from core.email.internal import only_internal
from core.email.sender import EmailError, EmailNotSetUp, EmailSender, send
from core.prefs.service import effective_settings
from core.schedules.calc import Cadence
from core.schedules.jobs import (
    DefaultSchedule,
    JobContext,
    JobEstimate,
    JobPage,
    JobResult,
    JobSettingsError,
    JobSkipped,
    JobSpec,
)

log = logging.getLogger(__name__)

FILL_JOB: Final = "companies.weekly_report_fill"
DRAFT_JOB: Final = "companies.weekly_report_draft"
NUDGE_JOB: Final = "companies.weekly_report_nudge"
SUMMARY_JOB: Final = "companies.team_summary"
EMAIL_JOB: Final = "companies.weekly_report_email"
TYPICAL_DRAFT_USD: Final = Decimal("0.03")  # the plan's estimate: 2 to 3 US cents a report (TBC)
TYPICAL_FILL_USD: Final = Decimal("0.01")  # the plan's estimate: 1 US cent a person a day (TBC)
TYPICAL_SUMMARY_USD: Final = Decimal("0.05")  # the plan's estimate: US$0.20 a month (TBC)
MONDAY: Final = 0
THURSDAY: Final = 3
FRIDAY: Final = 4
SATURDAY: Final = 5

# What the Schedules page says (plain words, PLAN-V15 "Words for errors").
NOBODY: Final = (
    "Nobody gets a weekly report yet. It goes to people with a HubSpot user and Call logs "
    "(Admin, People)."
)
WEEKEND: Final = "It's the weekend. The weekly report fills itself in on weekdays."
STILL_RUNNING: Final = "The last start is still running."
NO_CHOICES: Final = "This job has no choices here. Its time is set above."
NOBODY_TO_EMAIL: Final = (
    "Nobody is set to get this email yet. An admin can add a Contour address in Admin, Settings."
)
NO_CONTOUR_ADDRESS: Final = (
    "None of the addresses set for this email is a Contour address, so it wasn't sent."
)
EMAIL_OFF: Final = "Email isn't switched on yet, so nothing can be sent. An admin can set it up."
NOTHING_TO_REPORT: Final = "Nobody had a weekly report last week, so there is nothing to send."
NOTHING_TO_SUM_UP: Final = "Nobody had a weekly report last week, so there is nothing to sum up."


# --- The app's parts -----------------------------------------------------------------------------


def _state(app: FastAPI) -> dict[str, asyncio.Task[Any] | None]:
    """The task of each job that is running now."""
    state: dict[str, asyncio.Task[Any] | None] | None = getattr(app.state, "weekly_jobs", None)
    if state is None:
        state = {}
        app.state.weekly_jobs = state
    return state


def _running(app: FastAPI, key: str) -> bool:
    task = _state(app).get(key)
    return task is not None and not task.done()


async def _settings(app: FastAPI) -> Settings:
    async with sessions_of(app)() as session:
        return await effective_settings(session)


def _sender(app: FastAPI, settings: Settings) -> EmailSender | None:
    """The email sender, or None while no email service is set up."""
    try:
        return email_sender(app, settings)
    except EmailNotSetUp:
        return None


def _no_choices(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


def draft_week(now: datetime, *, by_hand: bool = False) -> Week:
    """The week Friday's job drafts (see the module text). On time: this week from Thursday on,
    else last week. By hand ("Run now"): this week from Friday 12:00, else last week."""
    week = Week.of(now)
    if by_hand:
        return week if now >= week.friday_noon else week.previous()
    return week if now.astimezone(MELBOURNE).weekday() >= THURSDAY else week.previous()


# --- The daily fill ------------------------------------------------------------------------------


async def start_fill_job(context: JobContext) -> JobResult:
    today = context.now.astimezone(MELBOURNE)
    if today.weekday() >= SATURDAY:
        raise JobSkipped(WEEKEND)
    settings = await _settings(context.app)
    if _running(context.app, FILL_JOB):
        raise JobSkipped(STILL_RUNNING)
    async with sessions_of(context.app)() as session:
        people = await reporters(session)
        gate = await may_ask(session, settings, "weekly_fill", now=context.now)
    if not people:
        raise JobSkipped(NOBODY)
    if gate.words is not None:  # switched off, or at a limit: nothing is made
        raise JobSkipped(gate.words)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    _state(context.app)[FILL_JOB] = asyncio.create_task(
        fill_all(context.app, settings, context.now), name="weekly-report-fill"
    )
    return JobResult(ref=f"weekly-report-fill:{today.date().isoformat()}")


async def fill_job_running(context: JobContext) -> bool:
    return _running(context.app, FILL_JOB)


async def estimate_fill_job(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    async with sessions_of(context.app)() as session:
        people = len(await reporters(session))
        gate = await may_ask(session, settings, "weekly_fill", now=context.now)
        left = max(Decimal(0), await daily_left(session, settings))
    return JobEstimate(
        valid=True,
        problem=NOBODY if not people else gate.words,
        typical_usd=min(gate.left_usd, TYPICAL_FILL_USD * people) if gate.ok else Decimal(0),
        worst_usd=gate.left_usd if gate.ok else Decimal(0),
        cap_usd=settings.ai_weekly_fill_cap_usd,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_FILL_USD:.2f} a person a day (TBC), for {people} "
            f"{'person' if people == 1 else 'people'}, inside this helper's own limit for the "
            "day. A person with no new notes costs nothing."
        ),
    )


def describe_fill_job(settings: dict[str, Any]) -> str:
    return (
        "Adds the day to each rep's weekly report: AI reads the call notes and meetings it "
        "hasn't read yet, and adds a few lines to the three answers. On a Monday it first does the "
        "same for last week's report, unless that was sent. It never changes words the rep wrote."
    )


# --- Friday's draft ------------------------------------------------------------------------------


@dataclass
class Drafted:
    people: int = 0
    drafted: int = 0  # reports this start wrote
    skipped: int = 0  # had a report already, or another start took it

    def log_extra(self) -> dict[str, int]:
        return {"people": self.people, "drafted": self.drafted, "skipped": self.skipped}


async def draft_all(
    app: FastAPI, settings: Settings, now: datetime | None = None, *, by_hand: bool = False
) -> Drafted:
    """One start of Friday's job, to the end: each person's report, one after the other. It never
    raises for one person's report: that one fails in plain words, and the next goes on."""
    now = now or datetime.now(UTC)
    week = draft_week(now, by_hand=by_hand)
    runner = weekly_runner(app)
    sessions = sessions_of(app)
    done = Drafted()
    async with sessions() as session:
        people = await reporters(session)
    done.people = len(people)
    for user in people:
        async with sessions() as session:
            started = await start_draft(
                session, user, week, trigger="job", made_by=None, now=now, running=runner.running
            )
        if not started.new:
            done.skipped += 1
            continue
        await runner.run(started.report_id, settings, now=now)
        done.drafted += 1
    log.info("weekly_report_drafts_done", extra=done.log_extra())
    return done


async def start_draft_job(context: JobContext) -> JobResult:
    settings = await _settings(context.app)
    if _running(context.app, DRAFT_JOB):
        raise JobSkipped(STILL_RUNNING)
    async with sessions_of(context.app)() as session:
        people = await reporters(session)
    if not people:
        raise JobSkipped(NOBODY)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    _state(context.app)[DRAFT_JOB] = asyncio.create_task(
        draft_all(context.app, settings, context.now, by_hand=context.by_hand),
        name="weekly-report-drafts",
    )
    week = draft_week(context.now, by_hand=context.by_hand)
    return JobResult(ref=f"weekly-report:{week.start.isoformat()}")


async def draft_job_running(context: JobContext) -> bool:
    return _running(context.app, DRAFT_JOB)


async def estimate_draft_job(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    cap = settings.ai_weekly_report_cap_usd
    async with sessions_of(context.app)() as session:
        people = len(await reporters(session))
        gate = await may_ask(session, settings, "weekly_report", now=context.now)
        left = max(Decimal(0), await daily_left(session, settings))
    zero = Decimal(0)
    if not gate.ok:
        # It still starts: the reports are made with code's numbers, and cost nothing.
        return JobEstimate(
            valid=True,
            problem=NOBODY if not people else None,
            typical_usd=zero,
            worst_usd=zero,
            cap_usd=cap,
            daily_left_usd=left,
            basis=f"{gate.words} The reports are still made, with the numbers only, for free.",
        )
    return JobEstimate(
        valid=True,
        problem=NOBODY if not people else None,
        typical_usd=min(gate.left_usd, TYPICAL_DRAFT_USD * people),
        worst_usd=gate.left_usd,
        cap_usd=cap,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_DRAFT_USD:.2f} a report (TBC), for {people} "
            f"{'person' if people == 1 else 'people'}, inside the weekly report's own limit for "
            "the day."
        ),
    )


def describe_draft_job(settings: dict[str, Any]) -> str:
    return (
        "Makes each rep's weekly report: code's numbers for the week, and AI's draft of the "
        "three answers when that is switched on. The rep checks it and sends it."
    )


# --- The two emails ------------------------------------------------------------------------------


@dataclass(frozen=True)
class JobEmail:
    subject: str
    text: str
    html: str


def week_words(week: Week) -> str:
    """Like "the week of 7 December"."""
    return f"the week of {week.start.day} {week.start.strftime('%B')}"


def nudge_email(name: str, week: Week, numbers: WeekNumbers, link: str) -> JobEmail:
    """Monday's reminder to one rep: their numbers and a link. No client is named."""
    first = name.split()[0] if name.strip() else ""
    hello = f"Hi {first}," if first else "Hi,"
    line = f"Your weekly report for {week_words(week)} isn't sent yet."
    counted = f"Your numbers: {numbers_words(numbers)}."
    text = f"{hello}\n\n{line} {counted}\n\nCheck it and send it:\n{link}\n"
    page = html.escape(link, quote=True)
    body = (
        f"<p>{html.escape(hello)}</p>"
        f"<p>{html.escape(line)} {html.escape(counted)}</p>"
        f'<p><a href="{page}">Check it and send it</a>.</p>'
    )
    return JobEmail(subject="Your weekly report isn't sent yet", text=text, html=body)


@dataclass(frozen=True)
class TeamLine:
    name: str  # the rep's own name: staff, never a client
    numbers: WeekNumbers
    sent: bool


def team_email(week: Week, lines: list[TeamLine], link: str) -> JobEmail:
    """Monday's email: each rep's numbers for last week, who has sent, and a link."""
    sent = sum(line.sent for line in lines)
    subject = f"Weekly reports for {week_words(week)}: {sent} of {len(lines)} sent"
    rows = [
        f"- {line.name}: {numbers_words(line.numbers)}. {'Sent' if line.sent else 'Not sent yet'}."
        for line in lines
    ]
    text = (
        f"Weekly reports for {week_words(week)}: {sent} of {len(lines)} sent.\n\n"
        + "\n".join(rows)
        + f"\n\nRead them in Reporting:\n{link}\n"
    )
    page = html.escape(link, quote=True)
    cells = "".join(
        "<tr>"
        f"<td>{html.escape(line.name)}</td>"
        f"<td>{line.numbers.calls}</td>"
        f"<td>{line.numbers.first_meetings}</td>"
        f"<td>{line.numbers.pre_reads_sent}</td>"
        f"<td>{line.numbers.deals_moved}</td>"
        f"<td>{'Sent' if line.sent else 'Not sent yet'}</td>"
        "</tr>"
        for line in lines
    )
    body = (
        f"<p>Weekly reports for {html.escape(week_words(week))}: {sent} of {len(lines)} sent.</p>"
        "<table><tr><th>Rep</th><th>Calls</th><th>First meetings</th><th>Pre-reads sent</th>"
        f"<th>Deals moved</th><th>Report</th></tr>{cells}</table>"
        f'<p><a href="{page}">Read them in Reporting</a>.</p>'
    )
    return JobEmail(subject=subject, text=text, html=body)


# --- Monday's reminder ---------------------------------------------------------------------------


@dataclass
class Nudged:
    nudged: int = 0  # reports whose reminder went now
    emailed: int = 0
    not_contour: int = 0  # the rep's address isn't a Contour one: Today's item only
    failed: int = 0

    def log_extra(self) -> dict[str, int]:
        return {
            "nudged": self.nudged,
            "emailed": self.emailed,
            "not_contour": self.not_contour,
            "failed": self.failed,
        }


async def nudge_all(app: FastAPI, settings: Settings, now: datetime | None = None) -> Nudged:
    """One start of Monday's reminder, to the end (see the module text)."""
    now = now or datetime.now(UTC)
    week = Week.of(now).previous()
    sessions = sessions_of(app)
    sender = _sender(app, settings)
    link = weekly_report_link(settings)
    done = Nudged()
    async with sessions() as session:
        await count_again(session, week, now)
        await session.commit()
        waiting = [
            (report.id, WeekNumbers.of(report.numbers), user.name, user.email)
            for report, user in await store.of_everyone(session, week.start)
            if report.status in store.UNSENT and report.nudged_at is None and gets_report(user)
        ]
    for report_id, numbers, name, address in waiting:
        async with sessions() as session:
            mine = await store.mark_nudged(session, report_id, now)
            await session.commit()
        if not mine:  # another start told them, or they sent it meanwhile
            continue
        done.nudged += 1
        if sender is None:
            continue
        if not only_internal([address], settings.internal_email_domains).allowed:
            done.not_contour += 1
            continue
        email = nudge_email(name, week, numbers, link)
        try:
            await send(
                [address],
                email.subject,
                email.text,
                email.html,
                sender=sender,
                key=f"weekly-nudge:{report_id}",
            )
        except EmailError as error:  # its title is plain words, and holds no address
            log.warning("weekly_report_nudge_not_sent", extra={"why": error.title})
            done.failed += 1
            continue
        done.emailed += 1
    log.info("weekly_report_nudge_done", extra=done.log_extra())
    return done


async def start_nudge_job(context: JobContext) -> JobResult:
    settings = await _settings(context.app)
    if _running(context.app, NUDGE_JOB):
        raise JobSkipped(STILL_RUNNING)
    _state(context.app)[NUDGE_JOB] = asyncio.create_task(
        nudge_all(context.app, settings, context.now), name="weekly-report-nudge"
    )
    week = Week.of(context.now).previous()
    return JobResult(ref=f"weekly-report-nudge:{week.start.isoformat()}")


async def nudge_job_running(context: JobContext) -> bool:
    return _running(context.app, NUDGE_JOB)


def _free(basis: str, problem: str | None = None) -> JobEstimate:
    zero = Decimal(0)
    return JobEstimate(
        valid=True,
        problem=problem,
        typical_usd=zero,
        worst_usd=zero,
        cap_usd=zero,
        daily_left_usd=zero,
        basis=basis,
    )


async def estimate_nudge_job(context: JobContext) -> JobEstimate:
    return _free("The reminder is free: one email a person, with no Claude and no HubSpot.")


def describe_nudge_job(settings: dict[str, Any]) -> str:
    return (
        "Reminds each rep whose weekly report for last week isn't sent: a line in Today and one "
        "email with their numbers and a link. Once a report."
    )


# --- The team's summary --------------------------------------------------------------------------


async def start_summary_job(context: JobContext) -> JobResult:
    settings = await _settings(context.app)
    if _running(context.app, SUMMARY_JOB):
        raise JobSkipped(STILL_RUNNING)
    week = Week.of(context.now).previous()
    async with sessions_of(context.app)() as session:
        people = await due_people(session, week)
        gate = await may_ask(session, settings, "team_summary", now=context.now)
    if not people:
        raise JobSkipped(NOTHING_TO_SUM_UP)
    if gate.words is not None:  # switched off, or at a limit
        raise JobSkipped(gate.words)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    _state(context.app)[SUMMARY_JOB] = asyncio.create_task(
        write_summary(context.app, settings, week, context.now), name="team-summary"
    )
    return JobResult(ref=f"team-summary:{week.start.isoformat()}")


async def summary_job_running(context: JobContext) -> bool:
    return _running(context.app, SUMMARY_JOB)


async def estimate_summary_job(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    async with sessions_of(context.app)() as session:
        gate = await may_ask(session, settings, "team_summary", now=context.now)
        left = max(Decimal(0), await daily_left(session, settings))
    return JobEstimate(
        valid=True,
        problem=gate.words,
        typical_usd=min(gate.left_usd, TYPICAL_SUMMARY_USD) if gate.ok else Decimal(0),
        worst_usd=gate.left_usd if gate.ok else Decimal(0),
        cap_usd=settings.ai_team_summary_cap_usd,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_SUMMARY_USD:.2f} a week (TBC): one request that reads every "
            "report people sent, inside this helper's own limit for the day. With fewer than 2 "
            "sent it costs nothing."
        ),
    )


def describe_summary_job(settings: dict[str, Any]) -> str:
    return (
        "AI reads the weekly reports people sent for last week and writes three short parts: the "
        "wins, where people need help, and this week's focus. Each line says whose report it "
        "comes from. It needs 2 sent reports or more, and a report sent late updates it."
    )


# --- Monday's email ------------------------------------------------------------------------------


def recipients(settings: Settings) -> tuple[list[str], int]:
    """(the Contour addresses Monday's email goes to, how many set addresses aren't Contour's)."""
    typed = [part for part in (settings.weekly_report_to or "").split(",") if part.strip()]
    checked = only_internal(typed, settings.internal_email_domains)
    return checked.allowed, len(checked.refused)


async def team_lines(app: FastAPI, week: Week, now: datetime) -> list[TeamLine]:
    """Last week, a line a rep: everyone who gets a report (with the numbers counted now when
    they have none) and anyone else who has one for the week, by name."""
    async with sessions_of(app)() as session:
        await count_again(session, week, now)
        await session.commit()
        have = await store.of_everyone(session, week.start)
        lines = {
            user.id: TeamLine(user.name, WeekNumbers.of(report.numbers), report.status == "sent")
            for report, user in have
        }
        people: list[User] = await reporters(session)
        for user in people:
            if user.id not in lines:
                numbers = await count_week(session, user, week, now)
                lines[user.id] = TeamLine(user.name, numbers, sent=False)
    return sorted(lines.values(), key=lambda line: line.name.casefold())


async def email_team(app: FastAPI, settings: Settings, now: datetime | None = None) -> bool:
    """One start of Monday's email, to the end. True when it went."""
    now = now or datetime.now(UTC)
    week = Week.of(now).previous()
    to, _ = recipients(settings)
    sender = _sender(app, settings)
    if not to or sender is None:
        return False
    lines = await team_lines(app, week, now)
    if not lines:
        log.info("weekly_report_email_not_sent", extra={"why": "no reports"})
        return False
    email = team_email(week, lines, bd_pipeline_link(settings))
    try:
        await send(
            to,
            email.subject,
            email.text,
            email.html,
            sender=sender,
            key=f"weekly-team:{week.start.isoformat()}",
        )
    except EmailError as error:
        log.warning("weekly_report_email_not_sent", extra={"why": error.title})
        return False
    log.info("weekly_report_email_done", extra={"reps": len(lines), "to": len(to)})
    return True


def _email_problem(app: FastAPI, settings: Settings) -> str | None:
    """Why Monday's email wouldn't go now, in plain words."""
    to, refused = recipients(settings)
    if not to:
        return NO_CONTOUR_ADDRESS if refused else NOBODY_TO_EMAIL
    if _sender(app, settings) is None:
        return EMAIL_OFF
    return None


async def start_email_job(context: JobContext) -> JobResult:
    settings = await _settings(context.app)
    problem = _email_problem(context.app, settings)
    if problem is not None:
        raise JobSkipped(problem)
    if _running(context.app, EMAIL_JOB):
        raise JobSkipped(STILL_RUNNING)
    _state(context.app)[EMAIL_JOB] = asyncio.create_task(
        email_team(context.app, settings, context.now), name="weekly-report-email"
    )
    week = Week.of(context.now).previous()
    return JobResult(ref=f"weekly-report-email:{week.start.isoformat()}")


async def email_job_running(context: JobContext) -> bool:
    return _running(context.app, EMAIL_JOB)


async def estimate_email_job(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    return _free(
        "The email is free: one email, with no Claude and no HubSpot.",
        _email_problem(context.app, settings),
    )


def describe_email_job(settings: dict[str, Any]) -> str:
    return (
        "Emails last week's numbers for each rep, who has sent their weekly report, and a link "
        "to Reporting. It goes to the Contour addresses set in Admin, Settings."
    )


# Who sees them run, in the top bar's Running list (PLAN-V36 choice 18).
CALL_LOGS: Final = ("companies.call_logs",)
PAGES: Final = (JobPage(PAGE_LINK, CALL_LOGS),)  # the Weekly report page
BD_PIPELINE: Final = ("dashboards.bd",)  # the team's summary: only who may open everyone's weeks

JOBS: Final = (
    JobSpec(
        key=FILL_JOB,
        project="companies",
        title="Weekly report: fills itself in",
        start=start_fill_job,
        running=fill_job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="days", at=time(17, 0)), enabled=False
        ),
        estimate=estimate_fill_job,
        describe=describe_fill_job,
        check_settings=_no_choices,
        ticks=CALL_LOGS,
        pages=PAGES,
    ),
    JobSpec(
        key=DRAFT_JOB,
        project="companies",
        title="Weekly report: Friday's draft",
        start=start_draft_job,
        running=draft_job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="weeks", at=time(12, 0), weekday=FRIDAY), enabled=False
        ),
        estimate=estimate_draft_job,
        describe=describe_draft_job,
        check_settings=_no_choices,
        ticks=CALL_LOGS,
        pages=PAGES,
    ),
    JobSpec(
        key=NUDGE_JOB,
        project="companies",
        title="Weekly report: Monday's reminder",
        start=start_nudge_job,
        running=nudge_job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="weeks", at=time(9, 0), weekday=MONDAY), enabled=False
        ),
        estimate=estimate_nudge_job,
        describe=describe_nudge_job,
        check_settings=_no_choices,
        ticks=CALL_LOGS,
        pages=PAGES,
    ),
    JobSpec(
        key=SUMMARY_JOB,
        project="companies",
        title="Weekly report: team summary",
        start=start_summary_job,
        running=summary_job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="weeks", at=time(10, 55), weekday=MONDAY), enabled=False
        ),
        estimate=estimate_summary_job,
        describe=describe_summary_job,
        check_settings=_no_choices,
        ticks=BD_PIPELINE,
        pages=(JobPage(BD_PIPELINE_PAGE, BD_PIPELINE),),
    ),
    JobSpec(
        key=EMAIL_JOB,
        project="companies",
        title="Weekly report: Monday's email",
        start=start_email_job,
        running=email_job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="weeks", at=time(11, 0), weekday=MONDAY), enabled=False
        ),
        estimate=estimate_email_job,
        describe=describe_email_job,
        check_settings=_no_choices,
        ticks=CALL_LOGS,
        pages=PAGES,
    ),
)


async def stop_weekly_jobs(app: FastAPI) -> None:
    """When the backend stops: the jobs start nothing more. A draft being written stops with the
    runner (`weekly_report.stop_weekly_reports`). The daily fill leaves the report it was on as it
    was, and its notes unread. The team's summary keeps the lines it had."""
    for task in list(_state(app).values()):
        if task is not None and not task.done():
            task.cancel()
    waiting = [task for task in _state(app).values() if task is not None]
    if waiting:
        await asyncio.gather(*waiting, return_exceptions=True)
