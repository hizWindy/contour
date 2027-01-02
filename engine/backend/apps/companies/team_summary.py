"""The team's summary (PLAN-V41 T3-7, choice 39): AI reads the weekly reports people sent and writes
three short parts: the wins, where people need help, and the focus for the week that follows. The
job's row in Admin, Schedules is in `weekly_jobs.py` (Mondays at 10:55 am, before the email).

- **Only sent reports are read** (`weekly_store.sent_of_week`), and of those only the three answers.
  A report that isn't sent is its writer's own.
- **Who may read it:** only people who may open everyone's weeks. It goes out through Reporting's
  route behind the BD pipeline tick (`apps/dashboards/weekly.py`), and no route of Companies gives
  it. While the helper is switched off it doesn't show at all.
- **Each line names its reports.** Claude is given each report under a short id, like `r3`, and
  lists the ones a line comes from. Code turns them into the reports' own ids, and the page shows
  whose they are. A line with no report is thrown out. Claude is never told who wrote which.
- **The checks** (`check_summary`), each against only the reports the line names: a number or a day
  none of them holds is thrown out (`core/ai_notes.check_lines`), and so is a line that names a
  company or a person none of them names. So nobody is shown beside somebody else's client.
- **Names** go to Claude only while HubSpot names may (`hubspot_names_to_claude_ok`), else as
  labels, put back by code (`known_names.py`). Email addresses and phone numbers never go. What
  isn't a name of our HubSpot copy goes as typed, like a teammate's first name.
- **2 reports or more.** With fewer, or with no words in them, Claude isn't asked, and the row says
  why. It is there all the same, so the next report can bring it in.
- **Once.** One row a week, taken in one statement (`weekly_store.take_summary`), so two starts at
  once pay once. Nothing new since the last time: nothing is asked.
- **A report sent late** (`LateReports`): Monday's job has run without it, so the summary is written
  again, at most once an hour. It waits in this process, and nobody waits on it: the send is
  answered at once, and a fault here never touches it. A restart in that hour forgets the wait. The
  next late report, or "Run now" in Admin, Schedules, brings the forgotten one in.
- **When it can't be written,** the lines it had stay, and one plain line says why.
- **No database connection is held** while Claude answers.

The prompt is `team_summary.md`; its version changes with every edit of the file. Log lines hold
counts and codes only: never a name or a line.
"""

import asyncio
import contextlib
import logging
import re
import uuid
from collections.abc import Awaitable, Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal

from fastapi import FastAPI
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies import weekly_store as store
from apps.companies.ai_tasks import TEAM_SUMMARY
from apps.companies.facts import scrub
from apps.companies.helper_ask import Prompt, ask_twice, read_prompt, what_stopped
from apps.companies.helper_models import TeamSummary, WeeklyReport
from apps.companies.known_names import (
    KnownNames,
    NameCandidates,
    candidates_for,
    labels_in,
    names_in,
)
from apps.companies.weekly_boxes import KEYS, AnswerKey, answers_of
from apps.companies.weekly_fill import PASSING
from apps.companies.weekly_report import claude_of, json_line, reporters, sessions_of
from apps.companies.weekly_week import Week
from core import work
from core.ai_notes import Facts, check_lines, day_words, may_ask
from core.claude.budget import BudgetSpent
from core.claude.client import ClaudeError, configure_claude
from core.config import Settings
from core.dashboard_facts import WeeklySummaryLine, WeeklyTeamSummary
from core.prefs.service import effective_settings

log = logging.getLogger(__name__)

PROMPT_FILE: Final = Path(__file__).with_name("team_summary.md")
REPORTS_NEEDED: Final = 2  # with fewer there is no team to sum up
LINES_MOST: Final = 5  # the most lines one part keeps
LINE_CHARS: Final = 300
STUCK_MINUTES: Final = 5  # one still being written after this was left behind by a restart
BETWEEN: Final = timedelta(hours=1)  # late reports: Claude is asked at most this often
LOOK_AGAIN: Final = timedelta(seconds=30)  # while another start writes it
# Words that are wrong by the time it is read: the reports say "next week" and mean this one.
STALE: Final = re.compile(rf"{PASSING.pattern}|\bnext\s+week\b", re.IGNORECASE)
SHORT_ID: Final = re.compile(r"\br\d+\b", re.IGNORECASE)  # "r3" says nothing to a reader

# --- Words for a person (plain words: never a setting's name) -------------------------------------

NONE_SENT: Final = "No report was sent for this week. A summary needs 2 or more."
ONE_SENT: Final = "Only 1 report was sent for this week. A summary needs 2 or more."
NO_WORDS: Final = "The reports that were sent have no words in them, so there is nothing to sum up."
NOTHING_SAID: Final = "AI found nothing to sum up in the reports that were sent."
NOT_WRITTEN: Final = "AI couldn't write the team's summary."
NOT_UPDATED: Final = "AI couldn't add the newest reports to the summary."
WHY: Final = {
    "claude_busy": "Claude was busy.",
    "unreachable": "Our server couldn't reach Claude.",
    "claude_setup": "Claude isn't set up correctly. An admin needs to check the Claude key.",
    "timeout": "Claude took too long to answer.",
    "claude_error": "Claude didn't give an answer.",
    "incomplete": "Claude's answer came back incomplete.",
    "nothing_kept": "Its lines didn't pass our checks.",
    "cap": "It has reached its AI limit for today.",
    "daily_limit": "Claude has reached today's limit for all of Contour.",
    "stopped": "Contour stopped while AI was writing.",
    "server": "Something went wrong on our side.",
}


# --- The prompt ----------------------------------------------------------------------------------


@lru_cache
def prompt() -> Prompt:
    """The summary's instructions, read once."""
    return read_prompt(PROMPT_FILE, "team-summary-")


class SummaryLine(BaseModel):
    text: str = Field(description="One short line. Never who wrote it, and never a report's id.")
    reports: list[str] = Field(description="The id of each report that says it, like r3.")


class SummaryAnswer(BaseModel):
    """Claude's form. Every field is required and none may be null (core.claude.forms)."""

    wins: list[SummaryLine] = Field(description="The team's wins: 0 to 5 lines.")
    help: list[SummaryLine] = Field(description="Where people need help: 0 to 5 lines.")
    focus: list[SummaryLine] = Field(description="This week's focus: 0 to 5 lines.")


@dataclass(frozen=True)
class SentReport:
    """The words of one report that was sent."""

    id: str
    parts: Mapping[AnswerKey, tuple[str, str]]  # (the question, the answer): only the filled ones


def words_of(row: WeeklyReport) -> SentReport:
    questions = {
        item.get("key"): str(item.get("text") or "")
        for item in row.questions or ()
        if isinstance(item, Mapping)
    }
    answers = answers_of(row.answers)
    return SentReport(
        str(row.id),
        {
            key: (questions.get(key, ""), answers[key].strip())
            for key in KEYS
            if answers[key].strip()
        },
    )


@dataclass(frozen=True)
class Source:
    """One report as Claude is given it, and what code needs to check a line that names it."""

    id: str  # the report's own id
    facts: Facts
    names: frozenset[str]  # the labels of the companies and people it names


@dataclass(frozen=True)
class SummaryRequest:
    text: str
    sources: Mapping[str, Source]  # by the short id Claude is given
    names: KnownNames
    names_ok: bool


def build_request(
    *, week: Week, reports: Sequence[SentReport], candidates: NameCandidates, names_ok: bool
) -> SummaryRequest:
    """The request for one week's summary. Long reports take a moment: run it in a thread."""
    this_week = week.following()
    days = [week.start, week.end, this_week.start, this_week.end]
    clean = [
        {key: (scrub(question), scrub(answer)) for key, (question, answer) in report.parts.items()}
        for report in reports
    ]
    names = names_in([answer for parts in clean for _, answer in parts.values()], candidates)
    lines: list[str] = []
    sources: dict[str, Source] = {}
    for number, (report, parts) in enumerate(zip(reports, clean, strict=True), start=1):
        hidden = {key: names.hide(answer) for key, (_, answer) in parts.items()}
        goes = {key: answer for key, (_, answer) in parts.items()} if names_ok else hidden
        short = f"r{number}"
        sources[short] = Source(
            id=report.id,
            facts=Facts.of(*goes.values(), days=days, names=names.ways() if names_ok else ()),
            names=labels_in("\n".join(hidden.values())),
        )
        if parts:  # an empty report was sent too: there is nothing of it to read
            said: dict[str, Any] = {"id": short}
            for key, (question, _) in parts.items():
                said[key] = {"question": question, "answer": goes[key]}
            lines.append(json_line(said))
    dates = [
        f"The reports are about last week, from {day_words(week.start)} to {day_words(week.end)}.",
        f"This week runs from {day_words(this_week.start)} to {day_words(this_week.end)}.",
    ]
    text = "\n\n".join(
        [
            "<week>\n" + "\n".join(dates) + "\n</week>",
            "<reports>\n" + "\n".join(lines) + "\n</reports>",
        ]
    )
    return SummaryRequest(text=text, sources=sources, names=names, names_ok=names_ok)


# --- The checks on Claude's answer ---------------------------------------------------------------


@dataclass(frozen=True)
class CheckedSummary:
    lines: Mapping[AnswerKey, list[dict[str, Any]]]  # as the row keeps them
    dropped: int

    @property
    def empty(self) -> bool:
        return not any(self.lines.values())


def _checked_line(
    text: str, sources: Sequence[Source], names: KnownNames, *, names_ok: bool
) -> str | None:
    """The line as the page may show it, or None when something in it isn't in its reports."""
    facts = Facts()
    for source in sources:
        facts = facts.plus(source.facts)
    checked = check_lines([text], facts, line_max=LINE_CHARS)
    words = " ".join(checked.lines)
    if not words or STALE.search(words) or SHORT_ID.search(words):
        return None
    named = labels_in(names.hide(words) if names_ok else words)
    if not named <= frozenset[str]().union(*(source.names for source in sources)):
        return None
    return words if names_ok else names.show(words)


def check_summary(answer: SummaryAnswer, request: SummaryRequest) -> CheckedSummary:
    """Claude's lines after code's checks (see the module text), each with its reports' own ids."""
    kept: dict[AnswerKey, list[dict[str, Any]]] = {}
    dropped = 0
    for key in KEYS:
        lines: list[dict[str, Any]] = []
        for line in getattr(answer, key):
            named = [name.strip() for name in line.reports]
            sources = [request.sources[n] for n in dict.fromkeys(named) if n in request.sources]
            text = (
                _checked_line(line.text, sources, request.names, names_ok=request.names_ok)
                if sources
                else None
            )
            if text is None:
                dropped += 1
            elif len(lines) < LINES_MOST:
                lines.append({"text": text, "reports": [source.id for source in sources]})
        kept[key] = lines
    return CheckedSummary(kept, dropped)


# --- Writing one week's --------------------------------------------------------------------------

# `written`: new lines are on the row. `same`: every sent report was in it already. `too_few`: no
# team to sum up. `busy`: another start writes it. `stopped`: the helper is off or at a limit, and
# the row stays as it was. `failed`: the row says why.
Outcome = Literal["written", "same", "too_few", "busy", "stopped", "failed"]


async def due_people(session: AsyncSession, week: Week) -> int:
    """How many people the week's reports are of: everyone who gets one, and anyone else who has
    one. The "9" in "From 7 of 9 reports.", and in Monday's email."""
    have = await store.people_with_report(session, week.start)
    return len(have | {user.id for user in await reporters(session)})


async def write_summary(app: FastAPI, settings: Settings, week: Week, now: datetime) -> Outcome:
    """Writes the summary of `week` from the reports sent by now. It never raises: what goes wrong
    is said on the row in plain words, and the lines it had stay."""
    sessions = sessions_of(app)
    try:
        async with sessions() as session:
            gate = await may_ask(session, settings, "team_summary", now=now)
            if not gate.ok:
                return "stopped"
            taken = await store.take_summary(
                session,
                week.start,
                now=now,
                stuck_before=store.stuck_before(now, STUCK_MINUTES),
            )
            await session.commit()
    except Exception:
        log.exception("team_summary_failed")
        return "failed"
    if taken is None:
        return "busy"
    outcome: Outcome = "failed"
    try:
        outcome = await _write(app, settings, week, now, taken, left_usd=gate.left_usd)
    except asyncio.CancelledError:
        with contextlib.suppress(Exception):
            await asyncio.shield(_not_written(sessions, week, taken, now, "stopped"))
        raise
    except (BudgetSpent, ClaudeError) as error:
        code = what_stopped(error)
        log.warning("team_summary_failed", extra={"code": code, "why": str(error)})
        await _not_written(sessions, week, taken, now, code)
    except Exception:
        log.exception("team_summary_failed")
        await _not_written(sessions, week, taken, now, "server")
    log.info("team_summary_done", extra={"outcome": outcome})
    return outcome


async def _write(
    app: FastAPI,
    settings: Settings,
    week: Week,
    now: datetime,
    taken: uuid.UUID,
    *,
    left_usd: Decimal,
) -> Outcome:
    sessions = sessions_of(app)
    async with sessions() as session:
        row = await store.summary_of(session, week.start)
        reports = [words_of(report) for report in await store.sent_of_week(session, week.start)]
        ids = [report.id for report in reports]
        due = await due_people(session, week)
        ended: dict[str, Any] = {"status": "ready", "finished_at": now, "reports_due": due}
        if row is not None and row.ai_written and set(ids) == set(row.report_ids):
            note = None if any(row.lines.values()) else NOTHING_SAID
            await store.end_summary(session, taken, started_at=now, error=note, **ended)
            await session.commit()
            return "same"
        why = None
        if len(reports) < REPORTS_NEEDED:
            why = ONE_SENT if reports else NONE_SENT
        elif not any(report.parts for report in reports):
            why = NO_WORDS
        if why is not None:
            await store.end_summary(
                session,
                taken,
                started_at=now,
                error=why,
                lines={},
                report_ids=[],
                ai_written=False,
                written_at=None,
                **ended,
            )
            await session.commit()
            return "too_few"
        candidates = await candidates_for(
            session, " ".join(answer for report in reports for _, answer in report.parts.values())
        )
    names_ok = settings.hubspot_names_to_claude_ok
    request = await asyncio.to_thread(
        build_request, week=week, reports=reports, candidates=candidates, names_ok=names_ok
    )
    answer = await ask_twice(
        claude_of(app),
        sessions,
        settings,
        task=TEAM_SUMMARY,
        prompt=prompt(),
        text=request.text,
        form=SummaryAnswer,
        cap_usd=left_usd,
        row_id=taken,
        paid=store.add_summary_cost,
    )
    if answer is None:
        await _not_written(sessions, week, taken, now, "incomplete")
        return "failed"
    checked = check_summary(answer, request)
    if checked.empty and checked.dropped:
        await _not_written(sessions, week, taken, now, "nothing_kept")
        return "failed"
    async with sessions() as session:
        await store.end_summary(
            session,
            taken,
            started_at=now,
            error=NOTHING_SAID if checked.empty else None,
            lines=dict(checked.lines),
            report_ids=ids,
            ai_written=True,
            written_at=now,
            facts={
                "asked_at": now.isoformat(),
                "dropped": checked.dropped,
                "names_ok": names_ok,
                "prompt_version": prompt().version,
            },
            **ended,
        )
        await session.commit()
    return "written"


async def _not_written(
    sessions: async_sessionmaker[AsyncSession],
    week: Week,
    taken: uuid.UUID,
    now: datetime,
    code: str,
) -> None:
    """Ends a start that wrote nothing: the lines the row had stay, and it says why in plain
    words. It never raises: one it can't end is ended by the next start, after 5 minutes."""
    try:
        async with sessions() as session:
            row = await store.summary_of(session, week.start)
            if row is None:
                return
            facts = {**(row.facts or {}), "error_code": code}
            if code != "stopped":  # the next late report waits its hour from here
                facts["asked_at"] = now.isoformat()
            await store.end_summary(
                session,
                taken,
                started_at=now,
                status="failed",
                finished_at=now,
                error=f"{NOT_UPDATED if row.ai_written else NOT_WRITTEN} {WHY[code]}",
                facts=facts,
            )
            await session.commit()
    except Exception:
        log.exception("team_summary_not_ended")


# --- A report sent late --------------------------------------------------------------------------


def _being_written(row: TeamSummary, now: datetime) -> bool:
    """Another start writes it now. Not one that a restart left behind."""
    return row.status == "drafting" and row.started_at >= store.stuck_before(now, STUCK_MINUTES)


def wait_for(row: TeamSummary | None, sent: Collection[str], now: datetime) -> timedelta | None:
    """How long until the week's summary may be written again, for the sent reports that aren't in
    it. None: every one is in it, or Monday's job hasn't run for that week yet and will read
    them."""
    if row is None or set(sent) <= set(row.report_ids):
        return None
    if _being_written(row, now):
        return LOOK_AGAIN
    asked = (row.facts or {}).get("asked_at")
    if not isinstance(asked, str):  # Claude hasn't been asked for this week yet
        return timedelta(0)
    return max(timedelta(0), datetime.fromisoformat(asked) + BETWEEN - now)


class LateReports:
    """Brings a week's summary up to date after a report that was sent late (see the module text).
    One task a week at most, which brings in every report sent until it writes. It lives on
    `app.state.late_reports`."""

    def __init__(
        self, app: FastAPI, *, pause: Callable[[float], Awaitable[None]] = asyncio.sleep
    ) -> None:
        self._app = app
        self._pause = pause
        self._sent: dict[date, datetime] = {}  # a report was sent since the last look, and when
        self._tasks: dict[date, asyncio.Task[None]] = {}

    def sent(self, week: Week, now: datetime) -> None:
        """A report for this week was sent just now. It returns at once."""
        self._sent[week.start] = now
        if week.start not in self._tasks:
            with work.doing(work.Work()):  # nobody waits on it, and it is nobody's own spending
                self._tasks[week.start] = asyncio.create_task(
                    self._keep_up(week), name=f"team-summary-{week.start.isoformat()}"
                )

    async def _keep_up(self, week: Week) -> None:
        try:
            # A report sent while this one was being written is looked at next.
            while (now := self._sent.pop(week.start, None)) is not None:
                try:
                    await self._update(week, now)
                except Exception:
                    log.exception("team_summary_late_failed")
        finally:
            self._tasks.pop(week.start, None)

    async def _update(self, week: Week, now: datetime) -> None:
        sessions = sessions_of(self._app)
        while True:
            async with sessions() as session:
                settings = await effective_settings(session)
                row = await store.summary_of(session, week.start)
                wait = wait_for(row, await store.sent_ids(session, week.start), now)
            if wait is None or not settings.ai_team_summary_enabled:
                return
            if wait > timedelta(0):
                await self._pause(wait.total_seconds())
                now += wait
                continue  # another start may have written it meanwhile
            configure_claude(settings)
            if await write_summary(self._app, settings, week, now) != "busy":
                return

    async def wait(self) -> None:
        """Until every one is brought in (tests)."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks.values()), return_exceptions=True)

    async def stop(self) -> None:
        running = list(self._tasks.values())
        for task in running:
            task.cancel()
        if running:
            await asyncio.gather(*running, return_exceptions=True)


def late_reports(app: FastAPI) -> LateReports:
    """The app's own, made on first use. The backend stops it when it stops."""
    own: LateReports | None = getattr(app.state, "late_reports", None)
    if own is None:
        own = LateReports(app)
        app.state.late_reports = own
    return own


def report_sent(app: FastAPI, settings: Settings, week: Week, now: datetime) -> None:
    """A weekly report was sent just now. Monday's job reads one sent before the week is over. A
    later one may be late for it. While the helper is off this starts nothing."""
    if settings.ai_team_summary_enabled and week.over(now):
        late_reports(app).sent(week, now)


async def stop_late_reports(app: FastAPI) -> None:
    """When the backend stops: a summary being written keeps the lines it had."""
    own: LateReports | None = getattr(app.state, "late_reports", None)
    if own is not None:
        await own.stop()


# --- For Reporting -------------------------------------------------------------------------------


def _shown(row: TeamSummary, now: datetime) -> WeeklyTeamSummary:
    def part(key: AnswerKey) -> tuple[WeeklySummaryLine, ...]:
        return tuple(
            WeeklySummaryLine(text=str(line["text"]), reports=tuple(line["reports"]))
            for line in (row.lines or {}).get(key, ())
        )

    writing = _being_written(row, now)
    left_behind = row.status == "drafting" and not writing
    return WeeklyTeamSummary(
        wins=part("wins"),
        help=part("help"),
        focus=part("focus"),
        from_reports=len(row.report_ids),
        of_reports=row.reports_due,
        written_at=row.written_at,
        writing=writing,
        note=f"{NOT_UPDATED if row.ai_written else NOT_WRITTEN} {WHY['stopped']}"
        if left_behind
        else row.error,
    )


async def summaries_of(
    session: AsyncSession, weeks: Collection[date], now: datetime
) -> dict[date, WeeklyTeamSummary]:
    """These weeks' summaries, by week, for Reporting. None while the helper is switched off. It
    only reads what is saved."""
    settings = await effective_settings(session)
    if not settings.ai_team_summary_enabled:
        return {}
    return {row.week_start: _shown(row, now) for row in await store.summaries_of(session, weeks)}
