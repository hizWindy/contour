"""AI task 10, the realistic total (PLAN-V38 T6-6, choice 15): the likely range beside this
quarter's total, and the lines under its "Why?", written ahead.

- **Code does the maths** (`total_rules.py`). The page works the range out each time it opens,
  from the meetings' copies and the list as it stands (`project_list.py`), so the range always
  sits beside its own total. It shows only while AI task 10 is switched on, after 12 meetings.
- **AI explains it under "Why?"** in 2 or 3 short lines, naming the projects most at risk that
  code picked. Written after each HubSpot copy (`synced.py`), and again when a meeting ends
  (`write_total`, for Part 4). Only when the facts changed: they have a key (their hash with the
  prompt's version and the names switch), saved with the lines.
- **The page shows AI's lines** while the switch is on and the key is the same. Otherwise, or
  when AI failed or nothing passed the checks, it shows code's own lines
  (`total_rules.code_lines`). With the switch off there is no range at all, and no gap.
- **Names:** the projects' names go to Claude only while HubSpot names may
  (`hubspot_names_to_claude_ok`). Otherwise each is a label, like `{project1}`, and code puts the
  name back. A line with a label code never gave is thrown out.
- **The number check** (`core.ai_notes.check_lines`): a line with a number or a date that isn't
  one of the facts is thrown out.
- **The gate** (`core.ai_notes.may_ask`): the switch, its cap for the day and the daily limit, in
  the jobs lane. A closed gate writes nothing.

It never raises: a failure is saved on the row in plain words, and logged without a name.
"""

import hashlib
import json
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any, Final

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import written_store
from apps.strategy_meeting.ai_tasks import APP, TASKS
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.tables import WrittenAhead
from apps.strategy_meeting.total_rules import AtRisk, Likely, Slips, code_lines, name_of
from core import work
from core.ai_notes import Facts, cents_words, check_lines, day_words, may_ask
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.hidden_names import put_names_back
from core.quarters import quarter_words
from core.searches.service import log_reply

log = logging.getLogger(__name__)

KIND: Final = "realistic_total"
STEP: Final = "strategy_total"
TASK: Final = next(task for task in TASKS if task.key == STEP)
PROMPT_FILE: Final = Path(__file__).with_name("total.md")
LINES_MOST: Final = 3
LINE_MAX: Final = 300
STUCK: Final = timedelta(minutes=10)  # still drafting after this: a restart left it
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

# Words saved on the row (Admin's Data tab shows them). The page shows code's lines either way.
OURS: Final = "so the page shows code's own lines"
NOTHING_KEPT: Final = f"AI's lines didn't pass our checks, {OURS}."
INCOMPLETE: Final = f"AI's answer came back incomplete, {OURS}."
CAP_REACHED: Final = f"The realistic total has reached its AI limit for today, {OURS}."
DAILY_LIMIT: Final = f"AI has reached today's limit for all of Contour, {OURS}."
CLAUDE_FAILED: Final = f"AI couldn't write the lines, {OURS}."
SERVER_FAULT: Final = f"Something went wrong on our side while AI was writing, {OURS}."

type ClaudeSource = Callable[[], Claude]


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # its name and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    digest = hashlib.sha256(raw).hexdigest()[:12]
    return Prompt(raw.decode("utf-8").strip(), f"strategy-total-{digest}")


# --- The facts ---------------------------------------------------------------------------------


def subject_of(day: date) -> str:
    """The quarter the row is about: "2026-Q4"."""
    return f"{day.year:04d}-Q{(day.month - 1) // 3 + 1}"


@dataclass(frozen=True)
class TotalView:
    """What the page worked out for this quarter."""

    first_day: date  # this quarter's first day
    today: date
    likely: Likely
    slips: Slips
    risks: tuple[AtRisk, ...]


@dataclass(frozen=True)
class TotalFacts:
    """The range as Claude is told it, and what checks its lines."""

    subject: str  # "2026-Q4"
    line: dict[str, Any]  # what Claude gets: names, or labels while names may not go
    facts: Facts
    key: str  # the hash of the line, the prompt's version and the names switch
    code_lines: tuple[str, ...]  # code's own lines: the fallback
    back: dict[str, str]  # each label and the name it stands for. Empty while names may go


def _risk_line(risk: AtRisk, said_as: str) -> dict[str, str]:
    view = risk.view
    line = {"project": said_as}
    if view.cents is not None:
        line["value"] = cents_words(view.cents)
    if risk.sign == "moved":
        times = "time" if view.moves == 1 else "times"
        line["sign"] = f"its date moved {view.moves} {times} over recent meetings"
    elif risk.sign == "passed" and view.day is not None:
        kind = "strategy date" if view.date_kind == "strategy" else "contract date"
        line["sign"] = f"its {kind} passed: it was {day_words(view.day)}"
    else:
        line["sign"] = f"no calls, emails or meetings in HubSpot for {view.quiet_days} days"
    return line


def facts_for(view: TotalView, *, names_ok: bool) -> TotalFacts:
    """The range's line for Claude, its facts for the check, and its key."""
    found, slips = view.likely, view.slips
    line: dict[str, Any] = {
        "this_quarter": quarter_words(view.first_day),
        "likely_low": cents_words(found.low_cents),
        "likely_high": cents_words(found.high_cents),
        "meetings_learned_from": str(slips.meetings),
        "first_meeting": day_words(slips.first_on) if slips.first_on else "",
        "dates_checked": str(slips.chances),
        "dates_slipped_out_of_their_quarter": str(slips.slipped),
        "meetings_left_this_quarter": str(found.left),
    }
    back: dict[str, str] = {}
    names: list[str] = []
    risks: list[dict[str, str]] = []
    for number, risk in enumerate(view.risks, 1):
        name = name_of(risk.view)
        if names_ok:
            said_as = name
            names.append(name)
        else:
            said_as = f"{{project{number}}}"
            back[said_as] = name
        risks.append(_risk_line(risk, said_as))
    line["most_at_risk"] = risks
    said = [value for key, value in line.items() if isinstance(value, str)]
    said += [value for risk in risks for key, value in risk.items() if key != "project"]
    days = [day for day in (slips.first_on, view.today) if day is not None]
    days += [risk.view.day for risk in view.risks if risk.view.day is not None]
    key = hashlib.sha256(
        json.dumps(
            {"prompt": prompt().version, "names": names_ok, "line": line},
            sort_keys=True,
            ensure_ascii=False,
        ).encode("utf-8")
    ).hexdigest()
    return TotalFacts(
        subject=subject_of(view.first_day),
        line=line,
        facts=Facts.of(*said, days=days, names=names),
        key=key,
        code_lines=tuple(code_lines(found, slips, view.risks, view.today)),
        back=back,
    )


def shown(row: WrittenAhead | None, facts: TotalFacts) -> tuple[list[str], bool]:
    """(the lines under "Why?", whether AI wrote them): AI's while they were written for these
    facts, else code's own."""
    if row is not None and row.status == "ready" and row.facts_key == facts.key:
        lines = [line for line in (row.lines or []) if isinstance(line, str) and line]
        if lines:
            return lines, True
    return list(facts.code_lines), False


# --- The answer ----------------------------------------------------------------------------------


class TotalAnswer(BaseModel):
    """Claude's form (core.claude.forms): the lines under "Why?"."""

    lines: list[str] = Field(
        description="2 or 3 short sentences, one a line: why the range is what it is, then the "
        "projects most at risk."
    )


def keep(lines: list[str], facts: TotalFacts) -> list[str]:
    """Claude's lines after the checks: every number and date is a fact, no contact details, and
    every label is one code gave (put back as its name)."""
    checked = check_lines(lines, facts.facts, most=LINES_MOST, line_max=LINE_MAX)
    kept: list[str] = []
    for line in checked.lines:
        named = put_names_back(line, facts.back) if facts.back else line
        if named is None or "{" in named or "}" in named:
            continue  # a label code never gave
        kept.append(named)
    return kept


def request_text(facts: TotalFacts, today: date) -> str:
    """The request: today, then the range as one JSON block. Nothing in it can close its block."""
    shown_line = json.dumps(facts.line, ensure_ascii=False, indent=1)
    shown_line = shown_line.replace("<", "\\u003c").replace(">", "\\u003e")
    return f"<today>{day_words(today)}</today>\n<range>\n{shown_line}\n</range>"


# --- Writing it ahead ----------------------------------------------------------------------------


@dataclass(frozen=True)
class Written:
    """What one round did, for the log and the tests."""

    asked: bool = False
    kept: int = 0  # lines that passed the checks
    gate: str = "ok"  # the gate's code when it was closed, or why nothing was asked


def _needs_asking(row: WrittenAhead | None, facts: TotalFacts, now: datetime) -> bool:
    if row is None or row.facts_key != facts.key or row.status == "failed":
        return True
    return row.status == "drafting" and (row.updated_at is None or now - row.updated_at > STUCK)


async def write_total(
    session: AsyncSession,
    settings: Settings,
    claude: ClaudeSource,
    now: datetime,
    facts: TotalFacts | None,
) -> Written:
    """Writes the lines under "Why?" when this quarter's facts changed (see the module text).
    `facts`: None when there is no range to explain. Never raises."""
    if facts is None:
        return Written(gate="no_range")
    try:
        gate = await may_ask(session, settings, STEP, now=now)
        if not gate.ok:
            return Written(gate=gate.code)
        row = await written_store.by_subject(session, KIND, facts.subject)
        if not _needs_asking(row, facts, now):
            return Written(gate="unchanged")
        _claim(session, row, facts, now)
        await session.commit()  # nothing is held while Claude answers
    except Exception:
        log.exception("strategy_total_failed")
        await session.rollback()
        return Written(gate="error")
    try:
        kept = await _ask_and_save(session, settings, claude, facts, gate.left_usd, now)
    except BudgetSpent as error:
        daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
        await _fail(session, facts, DAILY_LIMIT if daily else CAP_REACHED)
        return Written(asked=True, gate="daily_limit" if daily else "cap")
    except ClaudeError as error:
        log.warning("strategy_total_failed", extra={"kind": type(error).__name__})
        await _fail(session, facts, CLAUDE_FAILED)
        return Written(asked=True, gate="claude")
    except Exception:
        log.exception("strategy_total_failed")
        await _fail(session, facts, SERVER_FAULT)
        return Written(asked=True, gate="error")
    return Written(asked=True, kept=kept)


_NAMES: Final = frozenset({"most_at_risk"})


def _claim(
    session: AsyncSession, row: WrittenAhead | None, facts: TotalFacts, now: datetime
) -> None:
    """Marks the quarter's row as being written, with the numbers Claude gets (no names)."""
    if row is None:
        row = WrittenAhead(kind=KIND, subject=facts.subject)
        written_store.add(session, row)
    stored = {key: value for key, value in facts.line.items() if key not in _NAMES}
    stored["most_at_risk"] = [
        {key: value for key, value in risk.items() if key != "project"}
        for risk in facts.line.get("most_at_risk", [])
    ]
    row.status = "drafting"
    row.facts = stored
    row.facts_key = facts.key
    row.code_lines = list(facts.code_lines)
    row.lines = None
    row.ai_written = False
    row.error = None
    row.updated_at = now


async def _ask(
    session: AsyncSession,
    claude: Claude,
    task: AITaskSettings,
    budget: Budget,
    text: str,
    again: SecondTry | None = None,
) -> Reply[TotalAnswer]:
    budget.check()
    with work.waiting_as(STEP):
        reply = await claude.ask(
            system=prompt().text,
            prompt=text,
            form=TotalAnswer,
            model=task.model,
            effort=again.effort if again is not None else task.effort,
            max_continues=1,
            max_tokens=again.max_tokens if again is not None else task.max_tokens,
            thinking=task.thinking,
        )
    budget.record(reply)
    # No subject: the request log names no project.
    log_reply(session, reply, app=APP, step=STEP, prompt_version=prompt().version)
    await session.commit()
    return reply


async def _ask_and_save(
    session: AsyncSession,
    settings: Settings,
    source: ClaudeSource,
    facts: TotalFacts,
    left_usd: Decimal,
    now: datetime,
) -> int:
    claude = source()
    task = ai_task_settings(settings, TASK)
    budget = Budget(cap_usd=left_usd, max_searches=0)
    text = request_text(facts, today_of(now))
    reply = await _ask(session, claude, task, budget, text)
    cost = reply.cost_usd
    if reply.parsed is None:
        # One more try, if the cap allows: a cut-off at low effort, else for the form.
        again = after_cut_off(reply)
        reply = await _ask(
            session, claude, task, budget, text if again is not None else text + FORM_MISS, again
        )
        cost += reply.cost_usd
    row = await written_store.by_subject(session, KIND, facts.subject)
    if row is None or row.status != "drafting" or row.facts_key != facts.key:
        await session.commit()
        return 0  # a later round has it
    lines = keep(reply.parsed.lines, facts) if reply.parsed is not None else []
    row.status = "ready" if reply.parsed is not None else "failed"
    row.lines = lines or None
    row.ai_written = bool(lines)
    row.error = None if lines else (NOTHING_KEPT if reply.parsed is not None else INCOMPLETE)
    row.cost_usd = (row.cost_usd or Decimal(0)) + cost
    row.made_at = now
    row.updated_at = now
    await session.commit()
    return len(lines)


async def _fail(session: AsyncSession, facts: TotalFacts, why: str) -> None:
    """The claimed row ends failed, in plain words. Code's lines stay on the page."""
    try:
        await session.rollback()
        row = await written_store.by_subject(session, KIND, facts.subject)
        if row is not None and row.status == "drafting" and row.facts_key == facts.key:
            row.status, row.error, row.lines = "failed", why, None
        await session.commit()
    except Exception:
        log.exception("strategy_total_not_marked")
