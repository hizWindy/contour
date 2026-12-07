"""What changed and why (PLAN-V35 T5-4, choice 35): 2 or 3 lines under a report's answer line on
what moved since last week, the reason in our numbers, and one thing to do.

- **Written ahead.** The Monday job (`jobs.py`) counts each report for the whole team, saves
  code's own lines, then asks Claude (`note_runner.py`). A report only reads the saved row: one
  small query, never a Claude request, when a page opens.
- **Which reports.** BD pipeline and Sales pipeline each get a note of their own (`NOTED`). The
  Overview's note is gathered when it is read: the first line of the note of each report this
  person may see. So nobody reads a Sales number without the Sales tick, the same way the
  Overview's cards are gathered. Claims and Ops have no note yet (TBC).
- **The whole team only.** A note is counted for the whole team, so Just me shows none.
- **This week's only.** A note is for the week that starts on its Monday (Melbourne). Before the
  job has run in a week, no note shows.
- **What moved** is each number as it stands against a week ago: the last two points of its own
  8-week trend, so the note and the card can't disagree. A number our copy can't know for a week
  ago (pipeline cover, deals gone quiet) has nothing to compare.
- **What Claude sees:** counts, states and code's own words only (the numbers' names, the funnel's
  steps, the stage groups, how many rows wait in Do next, the page's buttons). Never a company's,
  a deal's or a person's name, a row's line, a HubSpot stage's own name or the BD team's name. So
  nothing a person typed in HubSpot reaches Claude here.
- **Its lines are checked** (`core/ai_notes.check_lines`): a sentence with a number or a day that
  wasn't given is thrown out. With none left, code's lines show.
- **One thing to do** is a button the page already has: Claude answers with the `id` of one of
  the buttons on the page's Do next rows, and an `id` that isn't on the list keeps code's own
  pick (the first row's main button). When the note is read, the button is shown only if this
  person has it on a row now (`actions.for_person`), with that row's key.
- **The answer line stays code's.** The note never changes it.
"""

import json
import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, get_args

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards import note_store as store
from apps.dashboards.actions import LABELS
from apps.dashboards.ai_tasks import WHAT_CHANGED
from apps.dashboards.metrics import amount_text, change_line
from apps.dashboards.note_runner import Kept, NoteRequest, Prompt, read_prompt
from apps.dashboards.schemas import (
    ActionKey,
    DashboardOut,
    FunnelChart,
    KpiOut,
    ModuleKey,
    PaceChart,
    ReportNoteAction,
    ReportNoteLine,
    ReportNoteOut,
    RowKind,
    RowOut,
    Scope,
    StagesChart,
)
from apps.dashboards.tables import DashboardNote
from apps.dashboards.words import melbourne_day, plural
from core.ai_notes import Facts, check_lines, day_words

log = logging.getLogger(__name__)

KIND: Final = "what_changed"
TITLE: Final = "What changed"
# The reports with a note of their own. The Overview's is gathered from these when it is read.
NOTED: Final[tuple[ModuleKey, ...]] = ("bd", "sales")
GATHERS: Final[ModuleKey] = "overview"
LINES_MOST: Final = 3
LINE_CHARS: Final = 300
A_WEEK_AGO: Final = "a week ago"
NOTHING_TO_COMPARE: Final = "There is nothing to compare with last week yet."
PROMPT_FILE: Final = Path(__file__).with_name("what_changed.md")
ACTION_KEYS: Final[frozenset[str]] = frozenset(get_args(ActionKey))
NO_ACTION: Final = "none"

# What a Do next row is about, for one and for many: code's own words, never the row's line.
KIND_WORDS: Final[Mapping[RowKind, tuple[str, str]]] = {
    "call": ("new lead not called yet", "new leads not called yet"),
    "follow_up": ("lead called with no meeting since", "leads called with no meeting since"),
    "pre_read": (
        "first meeting coming with no pre-read sent",
        "first meetings coming with no pre-read sent",
    ),
    "open_deal": ("lead met with no deal yet", "leads met with no deal yet"),
    "late_deal": ("open deal past its close date", "open deals past their close date"),
    "quiet_deal": ("open deal gone quiet", "open deals gone quiet"),
    "proposal": ("deal waiting for its proposal", "deals waiting for their proposal"),
    "deal_follow_up": (
        "proposal sent with no contact for a week",
        "proposals sent with no contact for a week",
    ),
    "won_deal": ("deal won in the last 7 days", "deals won in the last 7 days"),
}


def week_start(now: datetime) -> date:
    """The Monday of the week it is in Melbourne: a note's period."""
    today = melbourne_day(now)
    return today - timedelta(days=today.weekday())


# --- What moved ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Moved:
    """One number on the page, today against a week ago."""

    card: KpiOut
    then: Decimal | None  # its value a week ago. None: not known then
    change: Decimal | None  # today's less a week ago's. None: one of them isn't known

    @property
    def then_text(self) -> str | None:
        return amount_text(self.card.unit, self.then) if self.then is not None else None

    @property
    def change_words(self) -> str | None:
        """Like "Up 2 on a week ago" or "Same as a week ago". None: nothing to compare."""
        return change_line(self.card.unit, self.change, A_WEEK_AGO)

    @property
    def line(self) -> str | None:
        """Code's own line: "First meetings booked: 12. Up 2 on a week ago." """
        words = self.change_words
        return f"{self.card.name}: {self.card.value_text}. {words}." if words else None


def moved_of(card: KpiOut) -> Moved:
    """A card against a week ago: the last two points of its own trend (`metrics.week_ends`)."""
    then = card.trend[-2].value if len(card.trend) >= 2 else None
    change = card.value - then if card.value is not None and then is not None else None
    return Moved(card, then, change)


def code_lines(moves: Sequence[Moved]) -> list[str]:
    """Code's own lines, at most 3: the numbers that moved first, in the page's order (the
    headline first), then those that stayed the same. Never empty."""
    known = [move for move in moves if move.change is not None]
    ordered = [m for m in known if m.change != 0] + [m for m in known if m.change == 0]
    lines = [line for move in ordered if (line := move.line) is not None][:LINES_MOST]
    return lines or [NOTHING_TO_COMPARE]


# --- The page's buttons --------------------------------------------------------------------------


@dataclass(frozen=True)
class Option:
    """A button the page's Do next rows have: one thing the note may suggest."""

    id: str  # what Claude answers with, like "a1"
    action: ActionKey
    rows: int  # how many Do next rows have it as their main button

    @property
    def label(self) -> str:
        return LABELS[self.action]


def options_of(rows: Sequence[RowOut]) -> list[Option]:
    """The main button of each Do next row, each button once, the most urgent row's first."""
    counts: dict[ActionKey, int] = {}
    for row in rows:
        if row.actions:
            main = row.actions[0].action
            counts[main] = counts.get(main, 0) + 1
    return [
        Option(id=f"a{place}", action=action, rows=count)
        for place, (action, count) in enumerate(counts.items(), start=1)
    ]


def saved_action(option: Option | None) -> dict[str, Any] | None:
    return {"action": option.action, "label": option.label} if option is not None else None


# --- What Claude is asked ------------------------------------------------------------------------


class WhatChangedAnswer(BaseModel):
    """Claude's form: its lines, and the one button it suggests (core.claude.forms)."""

    lines: list[str] = Field(description="2 or 3 short lines on what moved since last week.")
    action: str = Field(
        description="The id of one button from the list, like a1, or none when no button fits."
    )


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    return read_prompt(PROMPT_FILE, "what-changed")


@dataclass(frozen=True)
class Changes:
    """One report's week, as code counted it: what Claude is asked, and what checks its answer."""

    module: ModuleKey
    code_lines: tuple[str, ...]
    options: tuple[Option, ...]
    text: str  # the request
    said: tuple[str, ...]  # every fact in the request, as it was said: counts and states only
    facts: Facts

    @property
    def code_action(self) -> Option | None:
        """Code's own pick: the most urgent row's main button."""
        return self.options[0] if self.options else None


class _Said:
    """Builds the request's lines, and keeps every fact said in them for the number check."""

    def __init__(self) -> None:
        self.facts: list[str] = []

    def line(self, values: Mapping[str, str | bool | None], *, quiet: Sequence[str] = ()) -> str:
        """One JSON line that can't close the block it sits in. Every text value is a fact said,
        except the keys in `quiet` (an id is not a number)."""
        kept = {key: value for key, value in values.items() if value is not None}
        self.facts += [
            value for key, value in kept.items() if isinstance(value, str) and key not in quiet
        ]
        text = json.dumps(kept, ensure_ascii=False)
        return text.replace("<", "\\u003c").replace(">", "\\u003e")


def _number_line(said: _Said, move: Moved) -> str:
    card = move.card
    return said.line(
        {
            "number": card.name,
            "counts": card.period or "how things stand now",
            "today": card.value_text,
            "a_week_ago": move.then_text,
            "change": move.change_words,
            "status": card.status_word,
            "target": card.target_line,
            "pace": card.pace_line,
            "to_go": card.to_go_line,
            "at_risk": card.risk_line,
            "headline": card.headline or None,
        }
    )


def _more_lines(said: _Said, dashboard: DashboardOut) -> list[str]:
    """The counts behind the numbers: code's own labels and counts, never a row or a name."""
    lines: list[str] = []
    for chart in dashboard.charts:
        if isinstance(chart, FunnelChart):
            lines += [
                said.line(
                    {
                        "funnel_step": step.label,
                        "leads": f"{step.count}",
                        "went_on": step.went_on_line,
                        "stopped_here": f"{step.stopped}",
                        "biggest_drop": step.biggest_drop or None,
                    }
                )
                for step in chart.steps
            ]
        elif isinstance(chart, StagesChart):
            # The group's own name ("Proposal"), never a HubSpot stage's name.
            lines += [
                said.line(
                    {
                        "stage_group": bar.label,
                        "open_deals": f"{bar.deals}",
                        "worth": bar.value_text,
                        "counts_in_forecast": bar.counts_text,
                        "gone_quiet": f"{bar.quiet}",
                    }
                )
                for bar in chart.bars
            ]
        elif isinstance(chart, PaceChart):
            lines.append(
                said.line(
                    {
                        "won_this_quarter": chart.won_text,
                        "target": chart.target_line,
                        "pace": chart.pace_line,
                        "forecast": chart.forecast_line,
                    }
                )
            )
    kinds: dict[RowKind, int] = {}
    for row in dashboard.do_next:
        kinds[row.kind] = kinds.get(row.kind, 0) + 1
    for kind, count in kinds.items():
        words = KIND_WORDS.get(kind)
        if words is not None:
            lines.append(said.line({"do_next": plural(count, *words), "rows": f"{count}"}))
    return lines


def changes_of(dashboard: DashboardOut, now: datetime) -> Changes | None:
    """One report's week from its own answer for the whole team (see the module text). None for
    a report with no number to write about."""
    if not dashboard.kpis:
        return None
    moves = [moved_of(card) for card in dashboard.kpis]
    options = options_of(dashboard.do_next)
    today = melbourne_day(now)
    before = today - timedelta(days=7)
    said = _Said()
    today_line = f"Today is {day_words(today)}. A week ago was {day_words(before)}."
    report = said.line(
        {
            "report": dashboard.title,
            "question": dashboard.question,
            "answer_today": dashboard.answer.line,
        }
    )
    numbers = [_number_line(said, move) for move in moves]
    more = _more_lines(said, dashboard)
    buttons = [
        said.line(
            {"id": option.id, "button": option.label, "rows": f"{option.rows}"}, quiet=("id",)
        )
        for option in options
    ]
    text = "\n\n".join(
        [
            f"<today>\n{today_line}\n</today>",
            f"<report>\n{report}\n</report>",
            "<numbers>\n" + "\n".join(numbers) + "\n</numbers>",
            "<more>\n" + "\n".join(more) + "\n</more>",
            "<actions>\n" + "\n".join(buttons) + "\n</actions>",
        ]
    )
    facts = Facts.of(today_line, *said.facts, days=(today, before))
    return Changes(
        module=dashboard.key,
        code_lines=tuple(code_lines(moves)),
        options=tuple(options),
        text=text,
        said=(today_line, *said.facts),
        facts=facts,
    )


def keep(answer: WhatChangedAnswer, changes: Changes) -> Kept:
    """Claude's answer after code's checks: its lines through the number check, and its button
    only when it is one of the page's own."""
    checked = check_lines(answer.lines, changes.facts, most=LINES_MOST, line_max=LINE_CHARS)
    wanted = answer.action.strip().lower()
    picked = next((option for option in changes.options if option.id == wanted), None)
    refused = 0 if picked is not None or wanted in ("", NO_ACTION) else 1
    extra: dict[str, Any] = {}
    if picked is not None:
        extra = {"action": saved_action(picked), "action_by": "ai"}
    return Kept(lines=checked.lines, extra=extra, dropped=checked.dropped + refused)


def request_of(changes: Changes) -> NoteRequest[WhatChangedAnswer]:
    return NoteRequest(
        helper="what_changed",
        task=WHAT_CHANGED,
        prompt=prompt(),
        text=changes.text,
        form=WhatChangedAnswer,
        keep=lambda answer: keep(answer, changes),
    )


async def start_note(
    session: AsyncSession, changes: Changes, period: date, *, retake: uuid.UUID | None = None
) -> tuple[uuid.UUID, NoteRequest[WhatChangedAnswer]] | None:
    """Saves this report's note for the week with code's lines and code's own button in it, ready
    for Claude to look at. None when the week has one already (another start made it).
    `retake`: the week's note that has no AI text, taken for a new go with the lines as they
    count now (None when another start took it first, or it has AI text by now). Asks Claude
    nothing."""
    code = list(changes.code_lines)
    facts: dict[str, Any] = {"said": list(changes.said)}
    extra = {"action": saved_action(changes.code_action), "action_by": "code"}
    made: uuid.UUID | None
    if retake is None:
        made = await store.add(
            session,
            module=changes.module,
            kind=KIND,
            period_start=period,
            code_lines=code,
            facts=facts,
            extra=extra,
        )
    else:
        facts["retaken"] = True
        took = await store.retake(session, retake, code_lines=code, facts=facts, extra=extra)
        made = retake if took else None
    await session.commit()
    return (made, request_of(changes)) if made is not None else None


# --- Reading a note for a page (free: one query, no Claude request) ------------------------------


def lines_of(row: DashboardNote) -> list[str]:
    """The lines a note shows: Claude's checked ones, else code's own."""
    kept = row.lines if row.ai_written and row.lines else row.code_lines
    return [str(line) for line in kept or () if str(line).strip()]


def _button(
    row: DashboardNote, do_next: Sequence[RowOut], *, of_module: ModuleKey | None
) -> ReportNoteAction | None:
    """The note's button, when this person has it on a Do next row now: on the Overview, a row
    of the note's own report (`of_module`). None otherwise: never a button the page lacks."""
    saved = (row.extra or {}).get("action")
    key = saved.get("action") if isinstance(saved, dict) else None
    if key not in ACTION_KEYS:
        return None
    for line in do_next:
        if of_module is not None and line.module != of_module:
            continue
        found = next((item for item in line.actions if item.action == key), None)
        if found is not None:
            return ReportNoteAction(
                action=found.action, label=found.label, row_key=line.key, module=of_module
            )
    return None


def note_of(
    dashboard: DashboardOut, rows: Sequence[DashboardNote], period: date
) -> ReportNoteOut | None:
    """The note under this page's answer line, from the saved rows of its week. On a report of
    its own: its row. On the Overview: the first line of each row, in the reports' order."""
    by_module = {row.module: row for row in rows}
    gathered = dashboard.key == GATHERS
    lines: list[ReportNoteLine] = []
    shown: list[DashboardNote] = []
    action: ReportNoteAction | None = None
    for module in NOTED:
        row = by_module.get(module)
        if row is None or (not gathered and module != dashboard.key):
            continue
        texts = lines_of(row)
        if not texts:
            continue
        shown.append(row)
        lines += [
            ReportNoteLine(text=text, module=module if gathered else None)
            for text in (texts[:1] if gathered else texts[:LINES_MOST])
        ]
        if action is None:
            action = _button(row, dashboard.do_next, of_module=module if gathered else None)
    if not shown:
        return None
    return ReportNoteOut(
        kind=KIND,
        title=TITLE,
        week_start=period,
        lines=lines,
        ai_written=any(row.ai_written for row in shown),
        reason=next((row.error for row in shown if row.error and not row.ai_written), None),
        action=action,
        made_at=min(row.finished_at or row.created_at for row in shown),
    )


def modules_for(dashboard: DashboardOut, visible: Sequence[str]) -> list[str]:
    """Whose notes this page reads: its own, or on the Overview those of the reports this
    person may see."""
    if dashboard.key == GATHERS:
        return [module for module in NOTED if module in visible]
    return [dashboard.key] if dashboard.key in NOTED else []


async def with_note(
    dashboard: DashboardOut,
    *,
    session: AsyncSession,
    scope: Scope,
    now: datetime,
    visible: Sequence[str],
) -> DashboardOut:
    """The page with this week's note under its answer line, when there is one for it (see the
    module text). One small query, and never a Claude request. A note that can't be read leaves
    the page as it is: the report still opens."""
    wanted = modules_for(dashboard, visible) if scope == "team" else []
    if not wanted:
        return dashboard
    period = week_start(now)
    try:
        rows = await store.of_period(session, modules=wanted, kind=KIND, period_start=period)
    except Exception:
        log.exception("report_note_read_failed", extra={"dashboard": dashboard.key})
        await session.rollback()
        return dashboard
    note = note_of(dashboard, rows, period)
    return dashboard.model_copy(update={"note": note}) if note is not None else dashboard
