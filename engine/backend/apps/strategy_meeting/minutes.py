"""The minutes (PLAN-V38 T4-2's End, choices 25, 26 and 28): End meeting, the summary and the
Minutes page.

- **End meeting** (`end`): the Run tick ends the open meeting. The list stays as it stood when
  the meeting started (its copy, `meeting_projects`), with each project's mark. Ending twice ends
  once.
- **The summary**, one point a line (AI task 3's `strategy_minutes` step, choice 43). Code writes
  its own points first and saves them with the end, so the minutes are never empty. Then, when
  the task's switch is on and its cap allows, AI writes the summary from what was said and
  agreed, inside 60 seconds (TBC: M1 measures it). Code checks every number in it against what
  AI was given: a point with a made-up number is thrown out. AI off, slow or failed: code's
  points stay, and the card says why.
- **What Claude sees:** the notes said, the actions (what, the owner's first name and the day)
  and the changes agreed, by project. A deal's name only while `hubspot_names_to_claude_ok` is
  on; else a label, like {project2}, which code turns back into the name. Never an email address
  or a phone number. The notes are data, never instructions.
- **Edit** saves the chair's own points; "Back to the AI's summary" clears them. The points Add
  to the minutes added from the transcript follow, apart from both: the finding's Undo takes one
  off. Every email uses these words. Once Send the summary sent it, the summary can't change.
- **The Minutes page** (`minutes_out`, `meetings_list`): one meeting's tiles, what goes out
  (`send.py`), what AI found in its transcript (`transcript.py`) and the summary; and the
  earlier meetings.
"""

import asyncio
import json
import logging
import re
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Final

from pydantic import BaseModel, Field

from apps.strategy_meeting import (
    agreed_store,
    finding_store,
    meeting_store,
    note_store,
)
from apps.strategy_meeting import send as sending
from apps.strategy_meeting import transcript as transcripts
from apps.strategy_meeting.agreements import effective_values
from apps.strategy_meeting.ai_tasks import TASKS
from apps.strategy_meeting.meeting_context import (
    Ask,
    came_ids,
    first_name,
    get_meeting,
    people,
    team,
)
from apps.strategy_meeting.meeting_order import SECTION_TITLES, Valued, plural, short_day, totals
from apps.strategy_meeting.notes import Prompt, as_data, ask_twice, failed_words, read_prompt
from apps.strategy_meeting.schemas import (
    StrategyMeetingListItemOut,
    StrategyMeetingListOut,
    StrategyMinutesOut,
    StrategyPersonOut,
    StrategySummaryIn,
    StrategySummaryOut,
    StrategyTranscriptSource,
)
from apps.strategy_meeting.tables import Action, AgreedChange, Meeting, MeetingProject, Note
from core.ai_notes import Facts, check_lines, day_words, may_ask, strip_contacts, tidy
from core.ai_tasks import ai_task_settings
from core.api.errors import Problem
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import ClaudeError
from core.claude.daily import DailyLimitReached

log = logging.getLogger(__name__)

PROMPT_FILE: Final = Path(__file__).with_name("minutes.md")
STEP: Final = "strategy_minutes"
TASK: Final = next(task for task in TASKS if task.key == "strategy_notes")
SUMMARY_SECONDS: Final = 60.0  # the longest wait for AI's summary (TBC: M1 measures it)
MOST_POINTS: Final = 8
CODE_POINTS_MAX: Final = 30
EDIT_LINES_MAX: Final = 30
SAID_MAX: Final = 3_000  # a project's notes AI is given, in characters at most
LIST_POINTS: Final = 3  # an earlier meeting's first points, folded

WRITING_WORDS: Final = "AI didn't finish the summary, so these are code's own points."
OFF_WORDS: Final = "AI is off, so these are code's own points. Edit them as you like."
SLOW_WORDS: Final = "AI took too long to write the summary, so these are code's own points."
FAILED_WORDS: Final = "AI couldn't write the summary, so these are code's own points."
CHECKED_WORDS: Final = (
    "AI's summary had numbers nobody said, so these are code's own points instead."
)
RETRY: Final = "\n\nYour last answer didn't fit the form. Answer again with the form's fields only."
_LABEL: Final = re.compile(r"\{project(\d+)\}")
TITLES: Final[dict[str, str]] = {key: title for key, title in SECTION_TITLES.items()}


def blank_summary() -> Problem:
    return Problem(
        422,
        "Nothing to save",
        "The summary has no words left once email addresses and phone numbers are cut out. "
        "Use Back to the AI's summary instead.",
        code="minutes_summary_blank",
    )


def only_added() -> Problem:
    return Problem(
        422,
        "Nothing to save",
        "Only the points added from the transcript are left, and they stay either way. Keep a "
        "point of your own, or use Back to the AI's summary.",
        code="minutes_summary_blank",
    )


def not_ended() -> Problem:
    return Problem(
        409,
        "End the meeting first",
        "The summary is written when the meeting ends.",
        code="meeting_not_ended",
    )


# --- What was said and agreed --------------------------------------------------------------------


@dataclass
class Held:
    """What the meeting said and agreed, from the tables."""

    meeting: Meeting
    copies: list[MeetingProject]
    actions: list[Action]
    changes: list[AgreedChange]
    related: dict[uuid.UUID, Action]
    notes: list[Note]
    persons: dict[uuid.UUID, StrategyPersonOut]
    last: Meeting | None
    last_done: int
    last_total: int


async def held(ask: Ask, meeting: Meeting) -> Held:
    session = ask.session
    copies = await meeting_store.items(session, meeting.id)
    actions = await agreed_store.of_meeting(session, meeting.id)
    changes = await agreed_store.changes_of(session, meeting.id)
    related = await agreed_store.actions_by_id(
        session, [change.action_id for change in changes if change.action_id is not None]
    )
    notes = await note_store.of_meeting(session, meeting.id)
    last = await meeting_store.last_ended(session, before=meeting.started_at)
    counted = (await agreed_store.counts(session, [last.id])).get(last.id) if last else None
    persons = await people(
        session,
        [
            meeting.chair_id,
            meeting.summary_edited_by,
            *came_ids(meeting),
            *(action.owner_id for action in [*actions, *related.values()]),
        ],
    )
    return Held(
        meeting=meeting,
        copies=copies,
        actions=actions,
        changes=changes,
        related=related,
        notes=notes,
        persons=persons,
        last=last,
        last_done=counted.done if counted is not None else 0,
        last_total=counted.total if counted is not None else 0,
    )


def _owner(action: Action, persons: Mapping[uuid.UUID, StrategyPersonOut]) -> str | None:
    person = persons.get(action.owner_id) if action.owner_id is not None else None
    return first_name(person.name) if person is not None else None


def code_points(found: Held) -> list[str]:
    """Code's own summary: what was discussed and agreed, a point a line."""
    copies = found.copies
    discussed = sum(1 for copy in copies if copy.discussed_at is not None)
    points = [f"{discussed} of {plural(len(copies), 'project')} discussed."]
    if found.actions or found.changes:
        points.append(
            f"{plural(len(found.actions), 'action')} and "
            f"{plural(len(found.changes), 'HubSpot change')} agreed."
        )
    else:
        points.append("No new actions or HubSpot changes were agreed.")
    for copy in copies:
        for action in found.actions:
            if action.project_id == copy.project_id and action.status == "open":
                who = _owner(action, found.persons)
                by = f"{who}, by" if who else "by"
                points.append(f"{copy.deal_name}: {action.what} ({by} {short_day(action.due_on)}).")
        for change in found.changes:
            if change.project_id == copy.project_id:
                points.append(f"{copy.deal_name}: {sending.change_words(change, found.related)}.")
    if found.last is not None and found.last_total:
        points.append(
            f"{found.last_done} of {plural(found.last_total, 'action')} from "
            f"{short_day(found.last.meeting_on)} done."
        )
    return points[:CODE_POINTS_MAX]


# --- AI's summary ---------------------------------------------------------------------------------


class SummaryAnswer(BaseModel):
    """The minutes' summary (core.claude.forms)."""

    points: list[str] = Field(
        description="The summary's points, the most important first, at most 8. Each is one or "
        "two short plain sentences"
    )


@lru_cache
def prompt() -> Prompt:
    return read_prompt(PROMPT_FILE, "meeting-minutes")


@dataclass(frozen=True)
class Asked:
    """What AI is given for the summary, what its labels stand for, and the facts it may use."""

    text: str
    labels: dict[str, str]  # {project2}'s number → the deal's name
    facts: Facts


def summary_request(found: Held, *, names_ok: bool) -> Asked:
    """The meeting's projects that came up, each with what was said and agreed, as data."""
    labels: dict[str, str] = {}
    rows: list[str] = []
    said_all: list[str] = []
    days: list[date] = [found.meeting.meeting_on]
    for number, copy in enumerate(found.copies, 1):
        said = [note.body for note in found.notes if note.project_id == copy.project_id]
        agreed = [a for a in found.actions if a.project_id == copy.project_id]
        changed = [c for c in found.changes if c.project_id == copy.project_id]
        if copy.discussed_at is None and not (said or agreed or changed):
            continue
        labels[str(number)] = copy.deal_name
        notes_text = "\n".join(said)[:SAID_MAX]
        agreed_rows = [
            {
                "what": action.what,
                "owner": _owner(action, found.persons) or "nobody yet",
                "due": day_words(action.due_on),
            }
            for action in agreed
        ]
        changed_rows = [sending.change_words(change, found.related) for change in changed]
        days += [action.due_on for action in agreed]
        said_all += [notes_text, *(a.what for a in agreed), *changed_rows]
        row = {
            "project": copy.deal_name if names_ok else f"{{project{number}}}",
            "section": TITLES.get(copy.section, copy.section),
            "discussed": copy.discussed_at is not None,
            "said": notes_text,
            "agreed": agreed_rows,
            "changed": changed_rows,
        }
        rows.append(as_data(json.dumps(row, ensure_ascii=False)))
    general = "\n".join(note.body for note in found.notes if note.project_id is None)[:SAID_MAX]
    said_all.append(general)
    last = ""
    if found.last is not None and found.last_total:
        last = (
            f"{found.last_done} of {found.last_total} actions from the last meeting, on "
            f"{day_words(found.last.meeting_on)}, are done."
        )
        said_all.append(last)
        days.append(found.last.meeting_on)
    discussed = sum(1 for copy in found.copies if copy.discussed_at is not None)
    opening = (
        f"The strategy meeting on {day_words(found.meeting.meeting_on)}. "
        f"{discussed} of {len(found.copies)} projects were discussed. {last}"
    ).strip()
    said_all.append(opening)
    text = "\n".join(
        [
            "<meeting>",
            as_data(opening),
            "</meeting>",
            "",
            "<projects>",
            *(rows or ["No project came up."]),
            "</projects>",
            "",
            "<general_notes>",
            as_data(json.dumps(general, ensure_ascii=False)) if general else "none",
            "</general_notes>",
        ]
    )
    names = [*(person.name for person in found.persons.values()), *labels.values()]
    return Asked(text, labels, Facts.of(*said_all, days=days, names=names))


def named_points(points: Sequence[str], labels: Mapping[str, str]) -> list[str]:
    """AI's points with each label turned back into its deal's name. A point with a label that
    isn't one is thrown out: AI made it up."""
    kept: list[str] = []
    for point in points:
        numbers = _LABEL.findall(point)
        if any(number not in labels for number in numbers):
            continue
        kept.append(_LABEL.sub(lambda found: labels[found.group(1)], point))
    return kept


# --- End meeting -------------------------------------------------------------------------------


async def end(ask: Ask, meeting_id: uuid.UUID) -> Meeting:
    """Ends the meeting (see the module text). Ending twice ends once."""
    session = ask.session
    meeting = await get_meeting(ask, meeting_id, lock=True)
    if meeting.state == "ended":
        await session.commit()
        return meeting
    found = await held(ask, meeting)
    gate = await may_ask(session, ask.settings, "strategy_notes", now=ask.now)
    meeting.state = "ended"
    meeting.ended_at = ask.now
    meeting.ai_summary = "\n".join(code_points(found))
    meeting.ai_note = (
        WRITING_WORDS if gate.ok else (OFF_WORDS if gate.code == "off" else gate.words)
    )
    meeting.version += 1
    meeting.updated_at = ask.now
    asked = summary_request(found, names_ok=ask.settings.hubspot_names_to_claude_ok)
    await session.commit()  # ended, with code's points, before AI writes: no connection waits
    log.info("strategy_meeting_ended", extra={"meeting_id": str(meeting.id)})
    if gate.ok:
        await write_summary(ask, meeting.id, asked, gate.left_usd)
    return await get_meeting(ask, meeting.id)


async def write_summary(ask: Ask, meeting_id: uuid.UUID, asked: Asked, left_usd: Decimal) -> None:
    """AI's summary, checked, in place of code's points. Never raises for AI's sake: a failure
    keeps code's points, with why in plain words."""
    budget = Budget(cap_usd=left_usd, max_searches=0)
    words: str | None = None
    points: list[str] = []
    try:
        async with asyncio.timeout(SUMMARY_SECONDS):
            reply = await ask_twice(
                ask,
                system=prompt().text,
                text=asked.text,
                form=SummaryAnswer,
                budget=budget,
                task=ai_task_settings(ask.settings, TASK),
                step=STEP,
                version=prompt().version,
                job_id=meeting_id,
                reminder=RETRY,
            )
    except (TimeoutError, DailyLimitReached, BudgetSpent, ClaudeError) as error:
        log.warning(
            "strategy_minutes_not_written",
            extra={"meeting_id": str(meeting_id), "why": type(error).__name__},
        )
        words = SLOW_WORDS if isinstance(error, TimeoutError) else failed_summary(error)
    else:
        if reply.parsed is None:
            words = FAILED_WORDS
        else:
            checked = check_lines(reply.parsed.points, asked.facts, most=MOST_POINTS)
            points = named_points(checked.lines, asked.labels)
            if not points:
                words = CHECKED_WORDS
            log.info(
                "strategy_minutes_written",
                extra={
                    "meeting_id": str(meeting_id),
                    "points": len(points),
                    "dropped": checked.dropped,
                    "cost_usd": str(budget.spent_usd),
                },
            )
    meeting = await get_meeting(ask, meeting_id, lock=True)
    if points:
        meeting.ai_summary = "\n".join(points)
    meeting.ai_note = words
    meeting.cost_usd += budget.spent_usd
    meeting.version += 1
    meeting.updated_at = ask.now
    await ask.session.commit()


def failed_summary(error: BaseException) -> str:
    words = failed_words(error)
    return words if isinstance(error, DailyLimitReached) else FAILED_WORDS


# --- The summary's edit ------------------------------------------------------------------------


async def edit_summary(ask: Ask, meeting_id: uuid.UUID, body: StrategySummaryIn) -> Meeting:
    """The chair's own points, a point a line, or None: back to the AI's summary. The points
    added from the transcript stay apart, so a line that is one of them isn't kept as the
    chair's. Once Send the summary sent it, it can't change (409 `minutes_summary_sent`)."""
    meeting = await get_meeting(ask, meeting_id, lock=True)
    if meeting.state != "ended":
        raise not_ended()
    if meeting.summary_sent_at is not None:
        raise sending.summary_sent()
    if body.text is None:
        meeting.summary = None
        meeting.summary_edited_by = None
        meeting.summary_edited_at = None
    else:
        added = set(await sending.added_of(ask.session, meeting.id))
        kept = (tidy(strip_contacts(line)) for line in body.text.splitlines())
        written = [line for line in kept if line]
        lines = [line for line in written if line not in added][:EDIT_LINES_MAX]
        if not lines:
            raise only_added() if written else blank_summary()
        meeting.summary = "\n".join(lines)
        meeting.summary_edited_by = ask.user_id
        meeting.summary_edited_at = ask.now
    meeting.version += 1
    meeting.updated_at = ask.now
    await ask.session.commit()
    return meeting


def summary_out(
    meeting: Meeting, persons: Mapping[uuid.UUID, StrategyPersonOut], *, added: Sequence[str]
) -> StrategySummaryOut:
    """The summary card. `added`: the points added from the transcript (`sending.added_points`),
    which follow its own points."""
    lines, by = sending.summary_of(meeting, added)
    editor = meeting.summary_edited_by
    return StrategySummaryOut(
        lines=lines,
        by=by,
        note=meeting.ai_note if by != "you" else None,
        edited_by=persons.get(editor) if editor is not None else None,
        edited_at=meeting.summary_edited_at,
        can_go_back=meeting.summary is not None and meeting.summary_sent_at is None,
        added=[point for point in added if point in lines],
    )


# --- The Minutes page --------------------------------------------------------------------------


def _start_totals(copies: Sequence[MeetingProject], today: date) -> dict[str, int]:
    return totals(
        (
            Valued(
                "cr" if copy.section.startswith("cr") else "bd",
                copy.amount_cents,
                copy.close_on,
                copy.strategy_on,
            )
            for copy in copies
        ),
        today,
    )


def _minutes_long(meeting: Meeting, ask: Ask) -> int:
    until = meeting.ended_at or ask.now
    return max(0, int((until - meeting.started_at).total_seconds() // 60))


def _source(meeting: Meeting) -> StrategyTranscriptSource | None:
    match meeting.transcript_source:
        case "teams" | "zoom" | "meet" | "other" | "pasted":
            return meeting.transcript_source
        case _:
            return None


async def minutes_out(ask: Ask, meeting: Meeting) -> StrategyMinutesOut:
    """One meeting's minutes, as the Minutes page shows them."""
    session = ask.session
    found = await held(ask, meeting)
    planned = await sending.plan(ask, meeting)
    findings = await finding_store.of_meeting(session, meeting.id)
    entries = await transcripts.entries_of(ask, meeting.id)
    members = {member.id: member for member in await team(session)}
    persons = {**members, **found.persons, **planned.persons}
    names = {copy.project_id: copy.deal_name for copy in found.copies if copy.project_id}
    copies = found.copies
    day = meeting.meeting_on
    now_totals = totals(effective_values(copies, found.changes), day)
    start = _start_totals(copies, day)
    last_words = "No actions from the last meeting."
    if found.last is not None and found.last_total:
        last_words = (
            f"{found.last_done} of {plural(found.last_total, 'action')} from "
            f"{short_day(found.last.meeting_on)} done"
        )
    emails = [part for part in planned.parts if part.group == "emails" and part.problem is None]
    sends = planned.sends
    ended = meeting.state == "ended"
    return StrategyMinutesOut(
        id=meeting.id,
        meeting_on=meeting.meeting_on,
        state="ended" if ended else "open",
        chair=persons.get(meeting.chair_id) if meeting.chair_id is not None else None,
        started_at=meeting.started_at,
        ended_at=meeting.ended_at,
        minutes_long=_minutes_long(meeting, ask),
        came=[persons[person] for person in came_ids(meeting) if person in persons],
        projects=len(copies),
        discussed=sum(1 for copy in copies if copy.discussed_at is not None),
        not_discussed=[copy.deal_name for copy in copies if copy.discussed_at is None],
        actions=len(found.actions),
        changes=len(found.changes),
        last_words=last_words,
        bd_now_cents=now_totals["bd"],
        bd_now_start_cents=start["bd"],
        summary=summary_out(meeting, persons, added=sending.added_points(findings, entries)),
        outgoing=sending.outgoing(planned, ask, sending.hubspot_words(ask.app, ask.settings)),
        findings=[
            transcripts.finding_out(
                finding, entries.get(str(finding.id), {}), names=names, persons=persons
            )
            for finding in findings
        ],
        transcript_source=_source(meeting),
        transcript_read_at=meeting.transcript_read_at,
        source_words=transcripts.source_words(meeting),
        minutes_sent_at=meeting.minutes_sent_at,
        summary_sent_at=meeting.summary_sent_at,
        sent_words=sending.sent_words(meeting, sends),
        goes_to=len(emails),
        can_send=ask.runs and ended,
        version=meeting.version,
    )


async def latest(ask: Ask) -> Meeting | None:
    """The meeting the Minutes page opens on: the latest one."""
    found = await meeting_store.recent(ask.session, limit=1)
    return found[0] if found else None


async def meetings_list(ask: Ask) -> StrategyMeetingListOut:
    """The latest meetings, newest first, each folded: its counts and its summary's first
    points. Its words count the ones before the latest."""
    session = ask.session
    meetings = await meeting_store.recent(session)
    ids = [meeting.id for meeting in meetings]
    copies_of: dict[uuid.UUID, list[MeetingProject]] = {}
    for copy in await meeting_store.items_of(session, ids):
        copies_of.setdefault(copy.meeting_id, []).append(copy)
    counted = await agreed_store.counts(session, ids)
    changes_of = await agreed_store.changes_of_many(session, ids)
    items: list[StrategyMeetingListItemOut] = []
    for meeting in meetings:
        copies = copies_of.get(meeting.id, [])
        count = counted.get(meeting.id, agreed_store.Counted(0, 0, 0))
        lines, _ = sending.summary_of(meeting)
        items.append(
            StrategyMeetingListItemOut(
                id=meeting.id,
                meeting_on=meeting.meeting_on,
                state="ended" if meeting.state == "ended" else "open",
                came=len(came_ids(meeting)),
                projects=len(copies),
                discussed=sum(1 for copy in copies if copy.discussed_at is not None),
                actions=count.total,
                actions_done=count.done,
                actions_on_time=count.on_time,
                bd_now_cents=totals(
                    effective_values(copies, changes_of.get(meeting.id, [])), meeting.meeting_on
                )["bd"],
                points=lines[:LIST_POINTS],
                minutes_sent_at=meeting.minutes_sent_at,
            )
        )
    return StrategyMeetingListOut(meetings=items, words=list_words(items), can_run=ask.runs)


def list_words(items: Sequence[StrategyMeetingListItemOut]) -> str:
    """ "5 since 11 Nov · 26 of 32 actions on time": the meetings before the latest."""
    earlier = list(items[1:])
    if not earlier:
        return "No earlier meetings yet."
    oldest = min(item.meeting_on for item in earlier)
    total = sum(item.actions for item in earlier)
    on_time = sum(item.actions_on_time for item in earlier)
    return (
        f"{len(earlier)} since {short_day(oldest)} · {on_time} of {plural(total, 'action')} on time"
    )
