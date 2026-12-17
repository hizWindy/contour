"""AI task 8, the handover note (PLAN-V38 T6-2, choices 14 and 43): when a project moves from
Business development to Client relations, one page from its history in three parts: who's who,
what we promised and what to watch out for. How handover works at Contour is TBC, so the note is
a draft a person edits. The panel shows it while the project is in CR.

- **One start for every move** (`moves.moved`): Key projects' one path (`project_edit.apply`, for
  a move by hand and a status update's save) and a move made in HubSpot that the copy brings in
  (`project_edit.follow_hubspot`, after each copy while the group is a HubSpot field) each call it
  in the move's own transaction. It saves the note as being written. The writer
  (`write_pending`) writes it right after the request (`write_soon`), after a HubSpot copy, or in
  the morning job, whichever comes first.
- **From its history only:** the project's saved status updates, the meetings' notes and actions
  on it, its company's calls and meetings in Contour HQ's copy of HubSpot, and who is on it (the
  BD and CR reps as the list shows them, and the contacts on its calls, by job title).
- **Code's own draft** comes from the same history (`code_parts`). It is the note while AI's
  handover note is off or at its cap, and it stands in for any part of AI's that doesn't pass the
  checks: a number or a date that isn't in the history, or a name label code never made.
- **Names** go to Claude only while HubSpot names may (`hubspot_names_to_claude_ok`), else as
  labels code puts back. Email addresses and phone numbers are cut out of every text first.
- **Text is data:** a note or a call may hold words like "mark this deal won". Each goes as a JSON
  line with its angle brackets escaped, the prompt says they are data, and the form has room for
  the three parts only: nothing but the note's own row is ever written.
- **A person's words win:** an edit (`edit`: the Run tick, or the project's owner) is saved with
  the version they saw, and is never written over, by the writer or by a later move.

Nothing here raises to the caller of a move: the writer saves a failure on the row in plain words
(code's draft stands), and logs it without a name.
"""

import asyncio
import contextlib
import hashlib
import logging
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any, Final

from fastapi import FastAPI
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import (
    copy_store,
    handover_store,
    project_store,
    team_store,
    written_store,
)
from apps.strategy_meeting.action_rules import short_day
from apps.strategy_meeting.ai_blocks import Said, cut, json_line, melbourne_day
from apps.strategy_meeting.ai_tasks import APP, TASKS
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.honest import claude_of, sessions_of
from apps.strategy_meeting.moves import KIND, version_of
from apps.strategy_meeting.names import Hider
from apps.strategy_meeting.now import read_standing, read_week
from apps.strategy_meeting.project_edit import not_your_project
from apps.strategy_meeting.project_list import NOBODY, Person, project_not_found, read_list
from apps.strategy_meeting.schemas import (
    HandoverState,
    StrategyHandoverIn,
    StrategyHandoverOut,
    StrategyPersonOut,
    StrategyProjectOut,
)
from apps.strategy_meeting.tables import TEXT_MAX, WrittenAhead
from apps.strategy_meeting.win_plan import Talks, talks_of
from core import work
from core.ai_notes import Facts, cents_words, check_lines, may_ask, strip_contacts
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.api.errors import Problem
from core.auth.clock import utcnow
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.prefs.service import effective_settings
from core.searches.service import log_reply

log = logging.getLogger(__name__)

STEP: Final = "strategy_handover"
TASK: Final = next(task for task in TASKS if task.key == STEP)
PROMPT_FILE: Final = Path(__file__).with_name("handover.md")
WRITER: Final = "strategy_handover_writer"  # the writer's task, on the app's state
AGAIN: Final = "strategy_handover_again"  # a note came while it wrote: it looks again
UPDATES_MOST: Final = 4
NOTES_MOST: Final = 6
ACTIONS_MOST: Final = 6  # the open ones, and as many done
CONTACTS_MOST: Final = 4
NOTE_CHARS: Final = 600
TEXT_CHARS: Final = 500
ACTION_CHARS: Final = 200
PART_CHARS: Final = 700  # one part as it is saved: well inside what a person may write
WRITE_MOST: Final = 5  # notes one pass writes (TBC): a move from BD to CR is rare
STUCK: Final = timedelta(minutes=10)  # a writer that took a note this long ago stopped
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."
PART_NAMES: Final = ("who", "promised", "watch")
BD_NAME: Final = "Business development"
CR_NAME: Final = "Client relations"

# What the panel says while the note is written (plain words: never a setting's name).
WRITING: Final = "AI is writing the handover note."
DRAFTING: Final = "The handover note is being drafted from its history."

# Words saved on a row (Admin's Data tab shows them). Code's draft is the note meanwhile.
NOTHING_KEPT: Final = "AI's handover note didn't pass our checks, so the note is code's draft."
INCOMPLETE: Final = "Claude's answer came back incomplete, so the note is code's draft."
CAP_REACHED: Final = "The handover note has reached its AI limit for today."
DAILY_LIMIT: Final = "Claude has reached today's limit for all of Contour."
CLAUDE_FAILED: Final = "Claude couldn't write the handover note, so the note is code's draft."
SERVER_FAULT: Final = "Something went wrong on our side while AI was writing."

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
    return Prompt(raw.decode("utf-8").strip(), f"strategy-handover-{digest}")


# --- Words for errors (plain words: never a setting's name) ---------------------------------------


def handover_not_found() -> Problem:
    return Problem(
        404,
        "No handover note",
        "This project has no handover note. It gets one when it moves from BD to CR.",
        code="handover_not_found",
    )


def handover_changed() -> Problem:
    return Problem(
        409,
        "Changed by someone else",
        "The handover note changed since you opened it. Open it again to see the change, then "
        "make your edit.",
        code="handover_changed",
    )


# --- Its history ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class History:
    """What one project's note is written from."""

    project_id: uuid.UUID
    company: str | None
    deal_name: str
    stage: str | None
    cents: int | None
    close_on: date | None
    bd_rep: str | None  # as the list shows them
    cr_rep: str | None
    updates: tuple[handover_store.Saved, ...] = ()
    notes: tuple[handover_store.MeetingNote, ...] = ()
    actions: tuple[handover_store.Agreed, ...] = ()
    talks: Talks = field(default_factory=Talks)


async def history_of(
    session: AsyncSession, project_id: uuid.UUID, row: StrategyProjectOut | None, now: datetime
) -> History | None:
    """One project's history. `row`: the project as the list shows it (None: it is off the
    list). None: the project is gone."""
    project = await project_store.by_id(session, project_id)
    if project is None:
        return None
    company_id = await copy_store.company_of_deal(session, project.hubspot_deal_id)
    actions = await handover_store.actions(session, project_id, most=ACTIONS_MOST)
    return History(
        project_id=project_id,
        company=(row.company_name if row is not None else None) or project.company_name,
        deal_name=row.deal_name if row is not None else project.deal_name,
        stage=row.stage if row is not None else None,
        cents=row.amount_cents if row is not None else None,
        close_on=row.close_on if row is not None else None,
        bd_rep=row.bd_rep.name if row is not None and row.bd_rep is not None else None,
        cr_rep=row.cr_rep.name if row is not None and row.cr_rep is not None else None,
        updates=tuple(await handover_store.saved_updates(session, project_id, most=UPDATES_MOST)),
        notes=tuple(await handover_store.notes(session, project_id, most=NOTES_MOST)),
        actions=tuple(actions),
        talks=await talks_of(session, company_id, now),
    )


def _first(name: str | None) -> str | None:
    words = (name or "").split()
    return words[0] if words else None


def contacts_of(talks: Talks) -> list[tuple[str, str | None]]:
    """The contacts on the company's calls and meetings, the newest first: (name, job title)."""
    contacts = talks.contacts or {}
    ids = [call.hubspot_contact_id for call in talks.calls]
    ids += [contact for meeting in talks.meetings for contact in meeting.contact_ids]
    found: list[tuple[str, str | None]] = []
    for contact_id in dict.fromkeys(item for item in ids if item):
        contact = contacts.get(contact_id)
        if contact is not None and contact.name.strip():
            found.append((" ".join(contact.name.split()), contact.job_title))
    return found[:CONTACTS_MOST]


# --- Code's own draft ----------------------------------------------------------------------------


@dataclass(frozen=True)
class Parts:
    who: str
    promised: str
    watch: str

    def as_list(self) -> list[str]:
        return [self.who, self.promised, self.watch]


def _sentence(text: str) -> str:
    text = text.strip()
    return text if text.endswith((".", "!", "?")) else f"{text}."


def _joined(lines: Sequence[str]) -> str:
    return cut(" ".join(_sentence(line) for line in lines if line.strip()), PART_CHARS)


def _actions(actions: Sequence[handover_store.Agreed], today: date) -> str:
    """Up to 3 actions in words: "Send the plans (due 9 Dec); Book the visit (due 12 Dec)"."""
    return "; ".join(
        f"{cut(action.what, ACTION_CHARS).rstrip('.')} (due {short_day(action.due_on, today)})"
        for action in actions[:3]
    )


def code_parts(history: History, today: date) -> Parts:
    """The note from its history in fixed words, no AI (see the module text). Pure."""
    who: list[str] = []
    bd, cr = history.bd_rep, history.cr_rep
    if bd and cr:
        who.append(f"{bd} ran it in {BD_NAME}, and {cr} takes it on in {CR_NAME}")
    elif bd:
        who.append(f"{bd} ran it in {BD_NAME}. Its {CR_NAME} rep isn't set yet")
    elif cr:
        who.append(f"{cr} takes it on in {CR_NAME}")
    contacts = contacts_of(history.talks)
    if contacts:
        named = [
            f"{name} ({title.strip()})" if title and title.strip() else name
            for name, title in contacts
        ]
        who.append("On their side: " + ", ".join(named))
    else:
        who.append("No contact is named on its calls or meetings yet")

    promised: list[str] = []
    last = history.updates[0] if history.updates else None
    if last is not None and last.text and last.text.strip():
        on = short_day(melbourne_day(last.saved_at), today)
        promised.append(f"Last status update, {on}: {cut(strip_contacts(last.text), TEXT_CHARS)}")
    open_actions = [action for action in history.actions if not action.done]
    if open_actions:
        promised.append("Open actions: " + _actions(open_actions, today))
    elif last is not None and last.next_action and last.next_action.strip():
        due = f", due {short_day(last.next_action_on, today)}" if last.next_action_on else ""
        promised.append(f"Next action: {cut(last.next_action, ACTION_CHARS).rstrip('.')}{due}")
    if not promised:
        promised.append("Nothing promised is written down yet")

    watch: list[str] = []
    late = [action for action in open_actions if action.due_on < today]
    if late:
        count = len(late)
        late_words = "action is" if count == 1 else "actions are"
        watch.append(f"{count} {late_words} late: " + _actions(late, today))
    if history.close_on is not None:
        on = short_day(history.close_on, today)
        watch.append(
            f"Its contract date, {on}, has passed"
            if history.close_on < today
            else f"Contract by {on}"
        )
    if not watch:
        watch.append("Nothing in its history flags a risk yet")
    return Parts(_joined(who), _joined(promised), _joined(watch))


# --- The request ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class Request:
    """What Claude is asked for one note, and what code needs to check the answer."""

    project_id: uuid.UUID
    text: str
    facts: Facts
    hider: Hider
    key: str  # the hash of the text, the prompt's version and the names switch
    counts: Mapping[str, int]  # what was given: the row's facts


def build_request(history: History, *, names_ok: bool, today: date) -> Request:
    """The request for one project's note (see the module text). Pure."""
    contacts = contacts_of(history.talks)
    people = [name for name in (history.bd_rep, history.cr_rep) if name]
    people += [name for name, _ in contacts]
    hider = Hider(names_ok=names_ok, company=history.company, people=people)
    said = Said(hider)

    project: dict[str, Any] = {}
    if history.company:
        project["company"] = said.clean(history.company, 150)
    if names_ok and (deal_name := said.clean(history.deal_name, 150)):
        project["project"] = deal_name
    if (stage := said.say(history.stage, 150)) is not None:
        project["stage"] = stage
    if history.cents is not None:
        project["value"] = cents_words(history.cents)
        said.texts.append(project["value"])
    if history.close_on is not None:
        project["contract_by"] = said.day(history.close_on)

    team: list[str] = []
    for role, name in (("Our BD rep", history.bd_rep), ("Our CR rep", history.cr_rep)):
        if name:
            team.append(json_line({"role": role, "name": said.clean(name, 80)}))
    for name, title in contacts:
        values = {"role": said.say(title, 80) or "Contact", "name": said.clean(name, 80)}
        team.append(json_line(values))

    updates: list[str] = []
    for update in history.updates:
        values = {"day": said.day(melbourne_day(update.saved_at))}
        if (text := said.say(update.text, TEXT_CHARS)) is not None:
            values["said"] = text
        if (action := said.say(update.next_action, ACTION_CHARS)) is not None:
            values["next_action"] = action
            if update.next_action_on is not None:
                values["due"] = said.day(update.next_action_on)
        updates.append(json_line(values))

    notes = [
        json_line(
            {"meeting": said.day(note.meeting_on), "note": said.say(note.body, NOTE_CHARS) or ""}
        )
        for note in history.notes
    ]
    actions = [
        json_line(
            {
                "what": said.say(action.what, ACTION_CHARS) or "",
                "due": said.day(action.due_on),
                "done": action.done,
                **({"late": True} if not action.done and action.due_on < today else {}),
            }
        )
        for action in history.actions
    ]

    calls: list[str] = []
    contact_titles = {key: item.job_title for key, item in (history.talks.contacts or {}).items()}
    for call in history.talks.calls:
        values = {"kind": "call"}
        if call.called_at is not None:
            values["day"] = said.day(melbourne_day(call.called_at))
        title = contact_titles.get(call.hubspot_contact_id or "")
        if (with_title := said.say(title, 60)) is not None:
            values["with"] = with_title
        values["note"] = said.say(call.note, NOTE_CHARS) or ""
        calls.append(json_line(values))
    for meeting in history.talks.meetings:
        values = {"kind": "meeting", "day": said.day(melbourne_day(meeting.starts_at))}
        if names_ok and (heading := said.say(meeting.title, 150)) is not None:
            values["title"] = heading  # a meeting's title often names a person
        values["note"] = said.say(meeting.notes, NOTE_CHARS) or ""
        calls.append(json_line(values))

    def block(name: str, lines: Sequence[str]) -> str:
        return f"<{name}>\n" + "\n".join(lines) + f"\n</{name}>"

    body = "\n".join(
        [
            block("project", [json_line(project)]),
            block("people", team),
            block("updates", updates),
            block("notes", notes),
            block("actions", actions),
            block("calls", calls),
        ]
    )
    said.days.add(today)
    text = f"<today>{said.day(today)}</today>\n{body}"
    key_text = f"{prompt().version}\n{names_ok}\n{text}"
    deal_names = [history.deal_name] if names_ok and history.deal_name.strip() else []
    return Request(
        project_id=history.project_id,
        text=text,
        facts=Facts.of(*said.texts, days=said.days, names=[*hider.names(), *deal_names]),
        hider=hider,
        key=hashlib.sha256(key_text.encode("utf-8")).hexdigest(),
        counts={
            "updates": len(updates),
            "notes": len(notes),
            "actions": len(actions),
            "calls": len(history.talks.calls),
            "meetings": len(history.talks.meetings),
        },
    )


# --- The answer and its checks -------------------------------------------------------------------


class HandoverAnswer(BaseModel):
    """Claude's form (core.claude.forms)."""

    who: str = Field(description="Who's who: 1 to 3 short sentences, in one paragraph.")
    promised: str = Field(description="What we promised: 1 to 3 short sentences.")
    watch: str = Field(description="What to watch out for: 1 to 3 short sentences.")


def check_answer(answer: HandoverAnswer, request: Request, code: Parts) -> tuple[Parts, int]:
    """Claude's parts after code's checks (see the module text), with code's part in place of
    one that didn't pass, and how many of Claude's passed."""
    kept: dict[str, str] = {}
    for name in PART_NAMES:
        text = " ".join(str(getattr(answer, name)).split())
        checked = check_lines([text], request.facts, most=1, line_max=PART_CHARS)
        named = request.hider.back_in(checked.lines[0]) if not checked.empty else None
        if named is not None and "{" not in named and "}" not in named and named.strip():
            kept[name] = named.strip()
    parts = Parts(
        kept.get("who", code.who),
        kept.get("promised", code.promised),
        kept.get("watch", code.watch),
    )
    return parts, len(kept)


# --- Writing it ----------------------------------------------------------------------------------


@dataclass
class Wrote:
    """What one pass did, in counts: for the log and the tests."""

    notes: int = 0  # taken to write
    asked: int = 0  # sent to Claude
    by_ai: int = 0  # with at least one of AI's parts
    by_code: int = 0  # code's draft only
    gate: str = "ok"  # why AI wasn't asked: the gate's code, claude or error


def _claimed_lately(row: WrittenAhead, now: datetime) -> bool:
    claimed = (row.extra or {}).get("claimed_at")
    if not isinstance(claimed, str):
        return False
    try:
        return now - datetime.fromisoformat(claimed) < STUCK
    except ValueError:
        return False


async def _claim(session: AsyncSession, now: datetime, most: int) -> list[tuple[uuid.UUID, int]]:
    """Takes the notes waiting to be written, so two writers never write the same one."""
    taken: list[tuple[uuid.UUID, int]] = []
    for row in await written_store.drafting(session, KIND, most=most * 2):
        if row.project_id is None or _claimed_lately(row, now):
            continue
        row.extra = {**(row.extra or {}), "claimed_at": now.isoformat()}
        taken.append((row.project_id, version_of(row)))
        if len(taken) >= most:
            break
    await session.commit()
    return taken


async def _finish(
    session: AsyncSession,
    project_id: uuid.UUID,
    version: int,
    parts: Parts,
    code: Parts,
    *,
    history: History | None,
    by_ai: bool,
    cost: Decimal,
    error: str | None,
    request: Request | None,
    now: datetime,
) -> bool:
    """Saves the note, unless a later move or a person's edit has it now. True: saved."""
    row = await written_store.of_project(session, KIND, project_id, lock=True)
    if row is None or row.status != "drafting" or row.edited_at is not None:
        await session.commit()
        return False
    if version_of(row) != version:
        await session.commit()
        return False  # it moved again since: the next pass writes it
    row.cost_usd = (row.cost_usd or Decimal(0)) + cost
    row.status = "ready"
    row.lines = parts.as_list()
    row.code_lines = code.as_list()
    row.ai_written = by_ai
    row.error = error
    row.made_at = now
    row.updated_at = now
    if request is not None:
        row.facts, row.facts_key = dict(request.counts), request.key
    extra = {key: value for key, value in (row.extra or {}).items() if key != "claimed_at"}
    if history is not None:
        extra["from_name"] = _first(history.bd_rep)
        extra["to_name"] = _first(history.cr_rep)
    extra["version"] = version + 1
    row.extra = extra
    await session.commit()
    return True


async def _ask(
    session: AsyncSession,
    claude: Claude,
    task: AITaskSettings,
    budget: Budget,
    text: str,
    again: SecondTry | None = None,
) -> Reply[HandoverAnswer]:
    budget.check()
    with work.waiting_as(STEP):
        reply = await claude.ask(
            system=prompt().text,
            prompt=text,
            form=HandoverAnswer,
            model=task.model,
            effort=again.effort if again is not None else task.effort,
            max_continues=1,
            max_tokens=again.max_tokens if again is not None else task.max_tokens,
            thinking=task.thinking,
        )
    budget.record(reply)
    # No subject: the request log never names a project.
    log_reply(session, reply, app=APP, step=STEP, prompt_version=prompt().version)
    await session.commit()
    return reply


async def _write_one(
    session: AsyncSession,
    settings: Settings,
    claude: Callable[[], Claude],
    task: AITaskSettings,
    project_id: uuid.UUID,
    version: int,
    row: StrategyProjectOut | None,
    now: datetime,
    done: Wrote,
) -> None:
    """One note: code's draft, then AI's while its gate is open. Raises BudgetSpent and
    ClaudeError after saving code's draft."""
    today = today_of(now)
    history = await history_of(session, project_id, row, now)
    if history is None:
        return
    code = code_parts(history, today)
    gate = await may_ask(session, settings, STEP, now=now)
    if not gate.ok:
        done.gate = gate.code
        words = None if gate.code == "off" else gate.words
        await _finish(
            session,
            project_id,
            version,
            code,
            code,
            history=history,
            by_ai=False,
            cost=Decimal(0),
            error=words,
            request=None,
            now=now,
        )
        done.by_code += 1
        return
    request = build_request(history, names_ok=settings.hubspot_names_to_claude_ok, today=today)
    await session.commit()  # nothing is held while Claude answers
    budget = Budget(cap_usd=gate.left_usd, max_searches=0)
    cost = Decimal(0)
    try:
        reply = await _ask(session, claude(), task, budget, request.text)
        cost += reply.cost_usd
        if reply.parsed is None:
            # One more try, if the cap allows: a cut-off at low effort, else for the form.
            again = after_cut_off(reply)
            text = request.text if again is not None else request.text + FORM_MISS
            reply = await _ask(session, claude(), task, budget, text, again)
            cost += reply.cost_usd
    except (BudgetSpent, ClaudeError) as error:
        daily = isinstance(error, BudgetSpent) and isinstance(error, ClaudeError)
        words = (
            DAILY_LIMIT
            if daily
            else CAP_REACHED
            if isinstance(error, BudgetSpent)
            else CLAUDE_FAILED
        )
        await session.rollback()
        await _finish(
            session,
            project_id,
            version,
            code,
            code,
            history=history,
            by_ai=False,
            cost=cost,
            error=words,
            request=request,
            now=now,
        )
        done.by_code += 1
        raise
    done.asked += 1
    error_words: str | None = INCOMPLETE
    parts, kept = code, 0
    if reply.parsed is not None:
        parts, kept = check_answer(reply.parsed, request, code)
        error_words = None if kept else NOTHING_KEPT
    saved = await _finish(
        session,
        project_id,
        version,
        parts,
        code,
        history=history,
        by_ai=kept > 0,
        cost=cost,
        error=error_words,
        request=request,
        now=now,
    )
    if saved and kept:
        done.by_ai += 1
    elif saved:
        done.by_code += 1


async def write_pending(
    session: AsyncSession,
    settings: Settings,
    claude: ClaudeSource,
    now: datetime,
    *,
    most: int = WRITE_MOST,
) -> Wrote:
    """Writes the notes waiting since a move (see the module text), one after the other. Never
    raises. A note it can't write stays waiting for the next pass."""
    done = Wrote()
    try:
        taken = await _claim(session, now, most)
        if not taken:
            return done
        done.notes = len(taken)
        listing = await read_list(session, settings, now, NOBODY)
        await session.commit()
    except Exception:
        log.exception("strategy_handover_failed")
        await session.rollback()
        done.gate = "error"
        return done
    task = ai_task_settings(settings, TASK)
    asker: Claude | None = None

    def claude_once() -> Claude:
        nonlocal asker
        asker = asker or claude()
        return asker

    stopped = False
    for project_id, version in taken:
        try:
            if stopped:  # the cap or Claude stopped AI: the rest get code's draft
                await _write_code_only(
                    session, project_id, version, listing.rows.get(project_id), now
                )
                done.by_code += 1
                continue
            await _write_one(
                session,
                settings,
                claude_once,
                task,
                project_id,
                version,
                listing.rows.get(project_id),
                now,
                done,
            )
        except BudgetSpent as error:
            done.gate = "daily_limit" if isinstance(error, ClaudeError) else "cap"
            stopped = True
        except ClaudeError as error:
            log.warning("strategy_handover_failed", extra={"kind": type(error).__name__})
            done.gate = "claude"
            stopped = True
        except Exception:
            log.exception("strategy_handover_failed")
            await session.rollback()
            done.gate = "error"
    log.info(
        "strategy_handover_done",
        extra={
            "notes": done.notes,
            "asked": done.asked,
            "by_ai": done.by_ai,
            "by_code": done.by_code,
            "gate": done.gate,
        },
    )
    return done


async def _write_code_only(
    session: AsyncSession,
    project_id: uuid.UUID,
    version: int,
    row: StrategyProjectOut | None,
    now: datetime,
) -> None:
    history = await history_of(session, project_id, row, now)
    if history is None:
        return
    code = code_parts(history, today_of(now))
    await _finish(
        session,
        project_id,
        version,
        code,
        code,
        history=history,
        by_ai=False,
        cost=Decimal(0),
        error=None,
        request=None,
        now=now,
    )


# --- Right after the request ---------------------------------------------------------------------


def write_soon(app: FastAPI) -> None:
    """Starts the writer in the background, in the jobs lane, unless it is writing already: then
    it looks again when it ends. Call it after the move's commit."""
    task: asyncio.Task[None] | None = getattr(app.state, WRITER, None)
    if task is not None and not task.done():
        setattr(app.state, AGAIN, True)
        return
    setattr(app.state, AGAIN, False)
    with work.doing(work.Work()):  # nobody waits on it
        setattr(app.state, WRITER, asyncio.create_task(_write_loop(app), name="strategy-handover"))


def _now(app: FastAPI) -> datetime:
    """The time now, by the app's clock (a test moves it), as the request's own `now` is."""
    clock: Callable[[], datetime] | None = getattr(app.state, "clock", None)
    return (clock or utcnow)()


async def _write_loop(app: FastAPI) -> None:
    while True:
        setattr(app.state, AGAIN, False)
        try:
            async with sessions_of(app)() as session:
                settings = await effective_settings(session)
                await session.commit()
                await write_pending(session, settings, lambda: claude_of(app), _now(app))
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("strategy_handover_failed")
        if not getattr(app.state, AGAIN, False):
            return


async def wait_for_writer(app: FastAPI) -> None:
    """Waits for the notes this backend is writing (tests, and a clean shutdown)."""
    task: asyncio.Task[None] | None = getattr(app.state, WRITER, None)
    if task is not None:
        await asyncio.gather(task, return_exceptions=True)


async def stop_writer(app: FastAPI) -> None:
    """When the backend stops: the writer stops. A note it was writing waits for the next pass."""
    task: asyncio.Task[None] | None = getattr(app.state, WRITER, None)
    if task is not None and not task.done():
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task


# --- Reading it ----------------------------------------------------------------------------------


def _parts_of(raw: object) -> Parts | None:
    if isinstance(raw, dict):
        values = [raw.get(name) for name in PART_NAMES]
    elif isinstance(raw, list) and len(raw) == len(PART_NAMES):
        values = list(raw)
    else:
        return None
    if not all(isinstance(value, str) for value in values):
        return None
    return Parts(*(str(value) for value in values))


def _moved_at(row: WrittenAhead) -> datetime:
    found = (row.extra or {}).get("moved_at")
    try:
        return datetime.fromisoformat(found) if isinstance(found, str) else row.created_at
    except ValueError:
        return row.created_at


def _handed(row: WrittenAhead, on: str) -> str:
    extra = row.extra or {}
    giver, taker = extra.get("from_name"), extra.get("to_name")
    giver = giver if isinstance(giver, str) and giver else None
    taker = taker if isinstance(taker, str) and taker else None
    if giver and taker:
        return f"when {giver} handed it to {taker} on {on}"
    if giver:
        return f"when {giver} handed it to {CR_NAME} on {on}"
    if taker:
        return f"when it was handed to {taker} on {on}"
    return f"when it moved from {BD_NAME} to {CR_NAME} on {on}"


def handover_out(
    row: WrittenAhead,
    *,
    can_edit: bool,
    editor: StrategyPersonOut | None,
    today: date,
    ai_on: bool,
) -> StrategyHandoverOut:
    """The note as the panel shows it, from its row. `ai_on`: AI's handover note is on."""
    moved_on = melbourne_day(_moved_at(row))
    edited = _parts_of((row.extra or {}).get("edited")) if row.edited_at is not None else None
    written = _parts_of(row.lines) or _parts_of(row.code_lines)
    state: HandoverState = "writing" if row.status == "drafting" and edited is None else "ready"
    shown = edited or written or Parts("", "", "")
    on = short_day(moved_on, today)
    if state == "writing":
        line = WRITING if ai_on else DRAFTING
    elif row.ai_written:
        line = f"Written by AI {_handed(row, on)}."
    else:
        line = f"Drafted from its history {_handed(row, on)}."
    return StrategyHandoverOut(
        state=state,
        who=shown.who if state == "ready" else "",
        promised=shown.promised if state == "ready" else "",
        watch=shown.watch if state == "ready" else "",
        ai_written=row.ai_written,
        ai_writing=state == "writing" and ai_on,
        edited=edited is not None,
        edited_by=editor if edited is not None else None,
        edited_at=row.edited_at if edited is not None else None,
        moved_on=moved_on,
        line=line,
        can_edit=can_edit,
        version=version_of(row),
    )


async def _editor(session: AsyncSession, row: WrittenAhead) -> StrategyPersonOut | None:
    if row.edited_by is None:
        return None
    found = await team_store.by_ids(session, [row.edited_by])
    return StrategyPersonOut(id=found[0].id, name=found[0].name) if found else None


async def panel_read(
    session: AsyncSession, settings: Settings, project: StrategyProjectOut, now: datetime
) -> StrategyHandoverOut | None:
    """A project's note for its panel: none while it is in BD, or before it ever moved."""
    if project.group != "cr":
        return None
    row = await written_store.of_project(session, KIND, project.id)
    if row is None:
        return None
    return handover_out(
        row,
        can_edit=project.can_change,
        editor=await _editor(session, row),
        today=today_of(now),
        ai_on=settings.ai_strategy_handover_enabled,
    )


# --- A person's edit -----------------------------------------------------------------------------


async def _may_edit(
    session: AsyncSession, settings: Settings, now: datetime, project_id: uuid.UUID, person: Person
) -> bool:
    """The Run tick on any project, a rep on their own (choice 3's owners). Never a Viewer."""
    if person.runs:
        return True
    if person.read_only or person.user_id is None:
        return False
    week = await read_week(session, settings, now)
    owners = {item.project_id: item.owners for item in await read_standing(session, settings, week)}
    return person.user_id in owners.get(project_id, frozenset())


def _clean_part(text: str) -> str:
    """A part as it is saved: no email address or phone number, no space at the ends."""
    lines = [" ".join(strip_contacts(line).split()) for line in text.strip().splitlines()]
    return "\n".join(lines).strip()


async def edit(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    project_id: uuid.UUID,
    body: StrategyHandoverIn,
    person: Person,
) -> StrategyHandoverOut:
    """Saves a person's edit of the note, with the version they saw (see the module text)."""
    try:
        project = await project_store.by_id(session, project_id)
        if project is None or project.removed_at is not None:
            raise project_not_found()
        if not await _may_edit(session, settings, now, project_id, person):
            raise not_your_project()
        row = await written_store.of_project(session, KIND, project_id, lock=True)
        if row is None:
            raise handover_not_found()
        if body.version != version_of(row):
            raise handover_changed()
        parts = Parts(_clean_part(body.who), _clean_part(body.promised), _clean_part(body.watch))
        joined = "\n\n".join(
            f"{title}\n{text}"
            for title, text in zip(
                ("Who's who", "What we promised", "Watch out for"), parts.as_list(), strict=True
            )
            if text
        )
        row.extra = {
            **{key: value for key, value in (row.extra or {}).items() if key != "claimed_at"},
            "edited": {name: getattr(parts, name) for name in PART_NAMES},
            "version": version_of(row) + 1,
        }
        row.edited_text = joined[: TEXT_MAX * 2]
        row.edited_by, row.edited_at = person.user_id, now
        if row.status == "drafting":
            row.status = "ready"  # a person's words end the writing
            row.made_at = row.made_at or now
        row.updated_at = now
        await session.commit()
    except BaseException:
        await session.rollback()
        raise
    log.info("strategy_handover_edited", extra={"project_id": str(project_id)})
    editor = await _editor(session, row)
    return handover_out(
        row,
        can_edit=True,
        editor=editor,
        today=today_of(now),
        ai_on=settings.ai_strategy_handover_enabled,
    )
