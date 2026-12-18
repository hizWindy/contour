"""Sending the minutes (PLAN-V38 T4-4, choices 22, 26 and 27): "What goes out", in four groups, and
one button that sends it.

What goes out (`plan`), each part with its own key:

1. **Tasks** (`task:<action>`): one HubSpot task for each open action this meeting agreed, on its
   deal and the deal's company, owned in HubSpot by the action's owner. An owner with no HubSpot
   user can't have one: the part says so, and isn't sent. An action ticked done on the Actions
   page before the minutes went gets its task too: made, then ticked done in the same send
   (`set_status`), so HubSpot keeps the record (TBC). A closed one gets none.
2. **Changes** (`change:<change>`): a deal's field through the replace writer
   (`core/hubspot/fills.py`), or saved in Contour HQ when the field map keeps it there; a task's
   new due day (`core/hubspot/tasks.move_task`), or an old task closed because a newer action
   replaces it (`set_status`). An action with no task in HubSpot just changes in Contour HQ.
3. **Notes** (`note:<project>`): a note on each deal discussed, with only that deal's lines:
   what was agreed for it, what changed and what was said about it.
4. **Emails** (`email:<person>`): one to each person who came, owns an action from it, or is on
   the minutes' list (Meeting settings), only to a Contour address (`minutes_email.py`).

**Sending** (`send`) takes the parts ticked, by key, in the order above. Each part is claimed in
`sends` first, so a retry never sends a part twice, and a part that failed has its own Try again;
the others aren't sent again. Every HubSpot write goes through the core's writers: preview, then
write once, by its subject (a create that timed out is looked for, never sent again blind). A
task's subject is its action and a note's is its meeting and deal, so a retry never makes a
second one. A deal's change has a subject for what it asks (`change_subject`): a retry of the
same value finishes its write, or gets it back done, and a corrected value, or one HubSpot held,
is planned afresh, so it never shows as sent while HubSpot keeps the old value. The website holds
the click 5 seconds with Undo, so an Undo sends nothing (choice 27). The words after: "Sent: 6
tasks, 3 changes and a note on 14 deals in HubSpot, and 7 emails to the team."

**The minutes are sent** (`minutes_sent`, the one place that says so) once every part for HubSpot
that can go went: each task, change and note without a problem, by one send or several. The
emails don't count, so "Send the summary" alone leaves the minutes waiting. `_settle` keeps that
moment in `meetings.minutes_sent_at`: "Minutes ready to send" (the Now tile and Today) shows until
then, and the head start on each action (AI task 9, T6-5) starts from it. An action or change
added after (from a transcript read later, or by hand) waits for the next send: the time stays
the first one, the action's row says its minutes haven't gone (`action_rules.minutes_went`), and
that send starts its head start. **The summary** counts
as sent once its emails went (`summary_sent_at`), and can't change after (`summary_sent`). The
points Add to the minutes added from the transcript (`added_points`) follow its own points, apart
from the chair's edit.

The log holds ids, keys and counts: never an address (the sender masks it), a note's words or a
field's value.
"""

import hashlib
import logging
import uuid
from collections.abc import Awaitable, Callable, Mapping, Sequence
from contextlib import AbstractAsyncContextManager, nullcontext
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Final, Literal

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import (
    agreed_store,
    finding_store,
    head_start,
    meeting_store,
    note_store,
    send_store,
    team_store,
)
from apps.strategy_meeting.agreements import change_label, hubspot_field
from apps.strategy_meeting.meeting_context import APP, Ask, came_ids, get_meeting
from apps.strategy_meeting.meeting_order import plural, short_day
from apps.strategy_meeting.meeting_words import (
    FIELD_LABELS,
    clock_words,
    day_words,
    read_day,
    read_dollars,
    read_rating,
    shown,
)
from apps.strategy_meeting.minutes_email import Counts, EmailAction, MinutesEmail, build
from apps.strategy_meeting.schemas import (
    StrategyEmailPreviewOut,
    StrategyOutChangeOut,
    StrategyOutEmailOut,
    StrategyOutgoingOut,
    StrategyOutNoteOut,
    StrategyOutTaskOut,
    StrategyPartFailedOut,
    StrategyPartState,
    StrategyPersonOut,
)
from apps.strategy_meeting.tables import (
    Action,
    AgreedChange,
    Finding,
    Meeting,
    MeetingProject,
    Note,
    Send,
)
from core.api.errors import Problem
from core.auth.invites import app_url
from core.config import Settings
from core.email.internal import only_internal
from core.email.sender import EmailError
from core.email.sender import send as send_email
from core.hubspot import activities
from core.hubspot.activities import (
    ALREADY_DETAIL,
    BODY_MAX_CHARS,
    CONTOUR_ZONE,
    TASK_DUE_TIME,
    ActivityRequest,
    NoteIn,
    TaskIn,
)
from core.hubspot.client import HubSpot, HubSpotError, HubSpotWritesOff
from core.hubspot.connection import hubspot_set_up, open_hubspot
from core.hubspot.fills import ReplaceField, ReplaceRequest, apply_replace, preview_replace
from core.hubspot.models import HubSpotDeal
from core.hubspot.tasks import NotYourTask, TaskIsDone, TaskNotFound, move_task, set_status
from core.hubspot.writer import WriteInProgress, WriteNotFound, WriteOut, get_write, write_out

log = logging.getLogger(__name__)

Group = Literal["tasks", "changes", "notes", "emails"]
GROUPS: Final[tuple[Group, ...]] = ("tasks", "changes", "notes", "emails")
CHANGE_SENDS: Final[dict[str, str]] = {
    "task": "task",
    "deal": "deal_change",
    "task_due": "task_change",
    "task_close": "task_change",
    "note": "deal_note",
}

NOT_CONNECTED: Final = "HubSpot isn't connected, so this waits. Try again once it is."
IN_PROGRESS: Final = "It is being sent right now. Try again in a minute."
SEND_FAILED: Final = "It didn't send. Try again."
NO_DEAL: Final = "This deal isn't in Contour HQ's copy of HubSpot, so it can't be sent."
NO_OWNER: Final = "Nobody owns this action, so its task can't go to HubSpot."
GONE_PROJECT: Final = "This project isn't on the list any more, so it wasn't saved."
NOT_CONTOUR: Final = "Not a Contour address, so it isn't sent."
NOTHING_DONE: Final = "Discussed at the strategy meeting. Nothing new was agreed."
CHANGE_SUBJECT: Final = "strategy_change"  # <meeting>:<change>:<what it asks>:<try>
TASK_STATUSES: Final = ("open", "done")  # the actions that get a task: a closed one gets none
NOT_TICKED: Final = "Its task is in HubSpot, but it wasn't ticked done there. Try again."
NOT_TICKED_OWNER: Final = (
    "Its task is in HubSpot, but it belongs to someone else there now, so it wasn't ticked done."
)


def contour_address(email: str | None, settings: Settings) -> str | None:
    """The address as the email goes to it, only when it is a Contour address (`only_internal`):
    else None."""
    allowed = only_internal([email or ""], settings.internal_email_domains).allowed
    return allowed[0] if allowed else None


def no_hubspot_user(name: str) -> str:
    return (
        f"{name} has no HubSpot user, so this can't go to HubSpot. Give it to someone who has "
        "one, or untick it."
    )


def not_ended() -> Problem:
    return Problem(
        409,
        "End the meeting first",
        "The minutes are sent once the meeting has ended.",
        code="meeting_not_ended",
    )


def not_in_minutes() -> Problem:
    return Problem(
        422,
        "Something to send isn't in the minutes",
        "The minutes changed since you opened them. Open them again, then send.",
        code="minutes_part_invalid",
    )


def person_not_found() -> Problem:
    return Problem(
        404,
        "Not in the minutes",
        "This person doesn't get an email from this meeting.",
        code="minutes_person_not_found",
    )


def summary_sent() -> Problem:
    return Problem(
        409,
        "The summary went out already",
        "It was emailed to the team, so it can't change now.",
        code="minutes_summary_sent",
    )


# --- What goes out -----------------------------------------------------------------------------


@dataclass
class Part:
    """One part of what goes out."""

    key: str
    group: Group
    kind: str  # its kind in `sends`
    problem: str | None = None
    action: Action | None = None
    change: AgreedChange | None = None
    project_id: uuid.UUID | None = None
    deal_id: str | None = None
    person: team_store.Account | None = None
    came: bool = False
    lines: list[str] = field(default_factory=list)
    actions: list[Action] = field(default_factory=list)


@dataclass
class Plan:
    """Everything the minutes send, worked out from the tables."""

    meeting: Meeting
    copies: list[MeetingProject]
    names: dict[str, str]  # each deal's name, by its id
    actions: list[Action]
    changes: list[AgreedChange]
    related: dict[uuid.UUID, Action]  # the actions the task changes change
    deals: dict[str, HubSpotDeal]
    hubspot_users: dict[uuid.UUID, str]  # account → HubSpot owner id
    persons: dict[uuid.UUID, StrategyPersonOut]
    sends: dict[str, Send]
    tags: dict[uuid.UUID, str]  # an action's tag, like "From the transcript · 09:24"
    summary: list[str]
    counts: Counts
    parts: list[Part]

    def by_key(self) -> dict[str, Part]:
        return {part.key: part for part in self.parts}


def summary_of(
    meeting: Meeting, added: Sequence[str] = ()
) -> tuple[list[str], Literal["ai", "code", "you"]]:
    """The summary's points, one a line, and who wrote them: edited by a person, AI's, or code's
    own when AI didn't write it (`ai_note` says why). The points added from the transcript
    (`added`, `added_points`) follow, apart from the chair's own edit."""
    if meeting.summary is not None:
        own = _points(meeting.summary)
        by: Literal["ai", "code", "you"] = "you"
    else:
        own = _points(meeting.ai_summary or "")
        by = "code" if meeting.ai_note else "ai"
    return [*own, *(point for point in added if point not in own)], by


def added_points(findings: Sequence[Finding], entries: Mapping[str, Any]) -> list[str]:
    """The points Add to the minutes added from the transcript (a recommendation of kind
    "other"), in the findings' order, from what the transcript's row keeps for each (`entries`).
    They follow the summary, apart from the chair's own edit: Edit and "Back to the AI's
    summary" leave them, and the finding's Undo takes one off."""
    found: list[str] = []
    for finding in findings:
        if finding.state != "added" or finding.recommend_kind != "other":
            continue
        entry = entries.get(str(finding.id))
        point = entry.get("point") if isinstance(entry, Mapping) else None
        if isinstance(point, str) and point and point not in found:
            found.append(point)
    return found


async def added_of(session: AsyncSession, meeting_id: uuid.UUID) -> list[str]:
    """One meeting's points added from the transcript (`added_points`)."""
    findings = await finding_store.of_meeting(session, meeting_id)
    return added_points(findings, await note_store.transcript_entries(session, meeting_id))


def _points(text: str) -> list[str]:
    return [line.strip().lstrip("-•* ").strip() for line in text.splitlines() if line.strip()]


def note_lines(
    copy: MeetingProject,
    actions: Sequence[Action],
    changes: Sequence[AgreedChange],
    related: dict[uuid.UUID, Action],
    notes: Sequence[Note],
    persons: dict[uuid.UUID, StrategyPersonOut],
    meeting_on: date,
) -> list[str]:
    """The note on one deal: only that deal's lines."""
    lines = [f"Strategy meeting, {day_words(meeting_on)}"]
    mine = [a for a in actions if a.project_id == copy.project_id and a.status == "open"]
    if mine:
        lines += ["", "Agreed:"]
        for action in mine:
            who = persons.get(action.owner_id) if action.owner_id is not None else None
            owner = f"{who.name}, " if who is not None else ""
            lines.append(f"- {action.what} ({owner}by {short_day(action.due_on)})")
    changed = [c for c in changes if c.project_id == copy.project_id]
    if changed:
        lines += ["", "Changed:"]
        for change in changed:
            lines.append(f"- {change_words(change, related)}")
    said = [note.body for note in notes if note.project_id == copy.project_id]
    if said:
        lines += ["", "Said in the meeting:"]
        lines += [f"- {body}" for body in said]
    if len(lines) == 1:
        lines.append(NOTHING_DONE)
    return lines


def change_words(change: AgreedChange, related: dict[uuid.UUID, Action]) -> str:
    """A change in a line: "Close date: Fri 29 Jan 2027 to Fri 26 Feb 2027"."""
    if change.kind == "task_close":
        action = related.get(change.action_id) if change.action_id else None
        return f"Close the task: {action.what}" if action is not None else "Close a task"
    value_field = "task_due" if change.kind == "task_due" else change.field
    before = shown(value_field, change.from_value) or "nothing"
    after = shown(value_field, change.to_value) or "nothing"
    if change.kind == "task_due":
        action = related.get(change.action_id) if change.action_id else None
        what = f": {action.what}" if action is not None else ""
        return f"Task moved from {before} to {after}{what}"
    return f"{change_label(change)}: {before} to {after}"


def task_tags(findings: Sequence[Finding]) -> dict[uuid.UUID, str]:
    """The tag on a task that came from the transcript."""
    found: dict[uuid.UUID, str] = {}
    for finding in findings:
        if finding.action_id is None:
            continue
        if finding.kind == "recommend":
            found[finding.action_id] = "AI recommended"
        elif finding.said_at_seconds is not None:
            found[finding.action_id] = f"From the transcript · {at_words(finding.said_at_seconds)}"
        else:
            found[finding.action_id] = "From the transcript"
    return found


def at_words(seconds: int) -> str:
    """When in the meeting, from its start: "09:24", or "1:02:05" past an hour."""
    hours, rest = divmod(seconds, 3600)
    minutes, secs = divmod(rest, 60)
    return f"{hours}:{minutes:02d}:{secs:02d}" if hours else f"{minutes:02d}:{secs:02d}"


async def plan(ask: Ask, meeting: Meeting) -> Plan:
    """What goes out for this meeting (see the module text)."""
    session, settings = ask.session, ask.settings
    copies = await meeting_store.items(session, meeting.id)
    names = {copy.hubspot_deal_id: copy.deal_name for copy in copies}
    actions = await agreed_store.of_meeting(session, meeting.id)
    changes = await agreed_store.changes_of(session, meeting.id)
    related = await agreed_store.actions_by_id(
        session, [c.action_id for c in changes if c.action_id is not None]
    )
    notes = await note_store.of_meeting(session, meeting.id)
    findings = await finding_store.of_meeting(session, meeting.id)
    entries = await note_store.transcript_entries(session, meeting.id)
    sends = await send_store.of_meeting(session, meeting.id)
    open_actions = [action for action in actions if action.status == "open"]
    task_actions = [action for action in actions if action.status in TASK_STATUSES]
    came = came_ids(meeting)
    listed = await team_store.by_emails(session, settings.strategy_meeting_minutes_to)
    wanted = [*came, *owners_ids_of([*actions, *related.values()])]
    if meeting.chair_id is not None:
        wanted.append(meeting.chair_id)
    accounts = {account.id: account for account in await team_store.by_ids(session, wanted)}
    for account in listed:
        accounts.setdefault(account.id, account)
    persons = {
        account.id: StrategyPersonOut(id=account.id, name=account.name)
        for account in accounts.values()
    }
    deal_ids = [copy.hubspot_deal_id for copy in copies]
    deals = await meeting_store.deals(
        session, [*deal_ids, *(action.hubspot_deal_id for action in related.values())]
    )
    hubspot_users = await meeting_store.hubspot_users(session, [*accounts, meeting.chair_id])
    discussed = sum(1 for copy in copies if copy.discussed_at is not None)
    summary, _ = summary_of(meeting, added_points(findings, entries))
    counts = Counts(len(copies), discussed, len(actions), len(changes))
    found = Plan(
        meeting=meeting,
        copies=copies,
        names=names,
        actions=actions,
        changes=changes,
        related=related,
        deals=deals,
        hubspot_users=hubspot_users,
        persons=persons,
        sends=sends,
        tags=task_tags(findings),
        summary=summary,
        counts=counts,
        parts=[],
    )
    for action in task_actions:
        found.parts.append(
            Part(
                key=f"task:{action.id}",
                group="tasks",
                kind="task",
                problem=_task_problem(found, action),
                action=action,
                project_id=action.project_id,
                deal_id=action.hubspot_deal_id,
            )
        )
    for change in changes:
        found.parts.append(
            Part(
                key=f"change:{change.id}",
                group="changes",
                kind=CHANGE_SENDS[change.kind],
                problem=_change_problem(found, change, ask),
                change=change,
                project_id=change.project_id,
                deal_id=change.hubspot_deal_id,
            )
        )
    for copy in copies:
        if copy.discussed_at is None or copy.project_id is None:
            continue
        found.parts.append(
            Part(
                key=f"note:{copy.project_id}",
                group="notes",
                kind="deal_note",
                problem=None if copy.hubspot_deal_id in deals else NO_DEAL,
                project_id=copy.project_id,
                deal_id=copy.hubspot_deal_id,
                lines=note_lines(
                    copy, actions, changes, related, notes, persons, meeting.meeting_on
                ),
            )
        )
    recipients = [*came, *owners_ids_of(open_actions), *(account.id for account in listed)]
    for person_id in dict.fromkeys(recipients):
        person = accounts.get(person_id)
        if person is None:
            continue
        mine = [action for action in open_actions if action.owner_id == person_id]
        found.parts.append(
            Part(
                key=f"email:{person_id}",
                group="emails",
                kind="email" if mine else "summary_email",
                problem=None if contour_address(person.email, settings) else NOT_CONTOUR,
                person=person,
                came=person_id in came,
                actions=mine,
            )
        )
    return found


def owners_ids_of(actions: Sequence[Action]) -> list[uuid.UUID]:
    return [action.owner_id for action in actions if action.owner_id is not None]


def _task_problem(plan: Plan, action: Action) -> str | None:
    if action.owner_id is None or action.owner_id not in plan.persons:
        return NO_OWNER
    if action.owner_id not in plan.hubspot_users:
        return no_hubspot_user(plan.persons[action.owner_id].name)
    if (action.hubspot_deal_id or "") not in plan.deals:
        return NO_DEAL
    return None


def _change_problem(plan: Plan, change: AgreedChange, ask: Ask) -> str | None:
    if change.kind == "deal":
        if hubspot_field(ask.settings, change.field or "") is None:
            return None  # kept in Contour HQ
        return None if (change.hubspot_deal_id or "") in plan.deals else NO_DEAL
    action = plan.related.get(change.action_id) if change.action_id is not None else None
    if action is None or action.hubspot_task_id is None:
        return None  # changed in Contour HQ only
    if action.owner_id is None or action.owner_id not in plan.hubspot_users:
        person = plan.persons.get(action.owner_id) if action.owner_id is not None else None
        return no_hubspot_user(person.name) if person is not None else NO_OWNER
    return None


def _state(plan: Plan, key: str) -> tuple[StrategyPartState, str | None]:
    row = plan.sends.get(key)
    if row is None:
        return "waiting", None
    match row.state:
        case "sent":
            return "sent", None
        case "sending":
            return "sending", None
        case "failed":
            return "failed", row.error
        case _:
            return "waiting", None


def outgoing(plan: Plan, ask: Ask, hubspot_words: str | None) -> StrategyOutgoingOut:
    """What goes out, in its four groups, each part with its state."""
    tasks: list[StrategyOutTaskOut] = []
    changes: list[StrategyOutChangeOut] = []
    notes: list[StrategyOutNoteOut] = []
    emails: list[StrategyOutEmailOut] = []
    for part in plan.parts:
        state, error = _state(plan, part.key)
        problem = part.problem if state != "sent" else None
        if part.action is not None:
            action = part.action
            tasks.append(
                StrategyOutTaskOut(
                    key=part.key,
                    action_id=action.id,
                    project_id=action.project_id,
                    deal_name=plan.names.get(action.hubspot_deal_id or ""),
                    what=action.what,
                    owner=plan.persons.get(action.owner_id) if action.owner_id else None,
                    due_on=action.due_on,
                    tag=plan.tags.get(action.id),
                    done=action.status == "done",
                    state=state,
                    error=error,
                    problem=problem,
                )
            )
        elif part.change is not None:
            change = part.change
            value_field = "task_due" if change.kind == "task_due" else change.field
            changes.append(
                StrategyOutChangeOut(
                    key=part.key,
                    change_id=change.id,
                    kind="deal"
                    if change.kind == "deal"
                    else "task_due"
                    if change.kind == "task_due"
                    else "task_close",
                    project_id=change.project_id,
                    deal_name=plan.names.get(change.hubspot_deal_id or ""),
                    field_label=change_label(change),
                    from_value=shown(value_field, change.from_value),
                    to_value=shown(value_field, change.to_value),
                    where="contour"
                    if change.kind == "deal"
                    and hubspot_field(ask.settings, change.field or "") is None
                    else "hubspot",
                    state=state,
                    error=error,
                    problem=problem,
                )
            )
        elif part.group == "notes" and part.project_id is not None:
            notes.append(
                StrategyOutNoteOut(
                    key=part.key,
                    project_id=part.project_id,
                    deal_name=plan.names.get(part.deal_id or "", ""),
                    lines=part.lines,
                    state=state,
                    error=error,
                    problem=problem,
                )
            )
        elif part.person is not None:
            count = len(part.actions)
            if not part.came and not count:
                words = "Didn't come · gets the summary"
            elif count:
                words = f"{plural(count, 'action')}, then the summary"
            else:
                words = "No actions this time, then the summary"
            emails.append(
                StrategyOutEmailOut(
                    key=part.key,
                    person=StrategyPersonOut(id=part.person.id, name=part.person.name),
                    came=part.came,
                    actions=count,
                    words=words,
                    state=state,
                    error=error,
                    problem=problem,
                )
            )
    return StrategyOutgoingOut(
        tasks=tasks, changes=changes, notes=notes, emails=emails, hubspot_words=hubspot_words
    )


def hubspot_words(app: FastAPI | None, settings: Settings) -> str | None:
    """Why HubSpot's parts can't be sent now, in plain words, or None when they can. It never
    calls HubSpot: it reads the key and the write switch, as call notes do."""
    if app is None:
        return None
    if not hubspot_set_up(app):
        return NOT_CONNECTED
    if not settings.hubspot_write_enabled:
        return HubSpotWritesOff().detail
    return None


# --- The emails --------------------------------------------------------------------------------


def email_of(plan: Plan, part: Part, ask: Ask) -> MinutesEmail:
    """One person's email."""
    if part.person is None:  # pragma: no cover - only an email part is built here
        raise LookupError("not an email")
    names_on = ask.settings.strategy_meeting_project_names_in_emails
    return build(
        name=part.person.name,
        to=part.person.email,
        meeting_on=plan.meeting.meeting_on,
        sent_on=ask.today,
        came=part.came,
        actions=[
            EmailAction(
                what=action.what,
                project=plan.names.get(action.hubspot_deal_id or "") if names_on else None,
                due_on=action.due_on,
            )
            for action in part.actions
        ],
        summary=plan.summary,
        counts=plan.counts,
        names_on=names_on,
        link=f"{app_url(ask.settings)}/strategy-meeting/actions",
        site=app_url(ask.settings),
    )


async def preview(ask: Ask, meeting_id: uuid.UUID, person_id: uuid.UUID) -> StrategyEmailPreviewOut:
    """One person's email as it would go: its subject, its words and its HTML."""
    meeting = await get_meeting(ask, meeting_id)
    planned = await plan(ask, meeting)
    found = planned.by_key().get(f"email:{person_id}")
    if found is None or found.person is None:
        raise person_not_found()
    email = email_of(planned, found, ask)
    return StrategyEmailPreviewOut(
        person=StrategyPersonOut(id=found.person.id, name=found.person.name),
        subject=email.subject,
        preview=email.preview,
        text=email.text,
        html=email.html,
        problem=found.problem,
    )


# --- Sending -----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Sent:
    """What one send did."""

    words: str
    sent: int
    failed: list[StrategyPartFailedOut]


@dataclass
class Sender:
    """One send's context."""

    ask: Ask
    plan: Plan
    hubspot: HubSpot | None
    chair_owner: str | None


def done_words(sent: dict[Group, int], deals: int) -> str:
    """ "Sent: 6 tasks, 3 changes and a note on 14 deals in HubSpot, and 7 emails to the team."."""
    parts: list[str] = []
    if sent["tasks"]:
        parts.append(plural(sent["tasks"], "task"))
    if sent["changes"]:
        parts.append(plural(sent["changes"], "change"))
    if sent["notes"]:
        parts.append(f"a note on {plural(deals, 'deal')}")
    hubspot = ""
    if parts:
        joined = parts[0] if len(parts) == 1 else f"{', '.join(parts[:-1])} and {parts[-1]}"
        hubspot = f"{joined} in HubSpot"
    team = f"{plural(sent['emails'], 'email')} to the team" if sent["emails"] else ""
    if hubspot and team:
        return f"Sent: {hubspot}, and {team}."
    if hubspot or team:
        return f"Sent: {hubspot or team}."
    return "Nothing new to send: those parts went out before."


async def send(ask: Ask, meeting_id: uuid.UUID, keys: Sequence[str]) -> Sent:
    """Sends the ticked parts (see the module text). A part's failure never stops the others."""
    session = ask.session
    meeting = await get_meeting(ask, meeting_id)
    if meeting.state != "ended":
        raise not_ended()
    found = await plan(ask, meeting)
    by_key = found.by_key()
    if any(key not in by_key for key in keys):
        raise not_in_minutes()
    wanted = set(keys)
    chosen = [part for part in found.parts if part.key in wanted]
    chair_owner = found.hubspot_users.get(meeting.chair_id) if meeting.chair_id else None
    await session.commit()  # no connection waits on HubSpot or the email
    sent: dict[Group, int] = dict.fromkeys(GROUPS, 0)
    failed: list[StrategyPartFailedOut] = []
    async with _hubspot(ask, chosen) as hubspot:
        sender = Sender(ask, found, hubspot, chair_owner)
        for part in chosen:
            error = await _send_one(sender, part)
            if error is None:
                sent[part.group] += 1
            elif error != "":
                failed.append(StrategyPartFailedOut(key=part.key, words=error))
    await _settle(ask, meeting.id, chosen)
    # The minutes count as sent now (`_settle`), and not by an emails-only send: AI task 9's head
    # starts start in the background (PLAN-V38 T6-5). A later send, of an action added after the
    # minutes went (from a transcript read later, say), starts them again: only an action with
    # none yet, or whose facts changed, is asked (`head_start.needs_asking`).
    if (
        any(part.group != "emails" for part in chosen)
        and (await get_meeting(ask, meeting.id)).minutes_sent_at is not None
    ):
        head_start.start_after_send(ask, meeting.id)
    log.info(
        "strategy_minutes_sent",
        extra={
            "meeting_id": str(meeting.id),
            **{group: count for group, count in sent.items()},
            "failed": len(failed),
        },
    )
    return Sent(words=answer_words(sent, len(failed)), sent=sum(sent.values()), failed=failed)


def answer_words(sent: dict[Group, int], failed: int) -> str:
    """The send's answer: what went, then how many parts didn't. Nothing went: it says so, and
    never that the parts went out before."""
    didnt = f"{plural(failed, 'part')} didn't go"
    if failed and not any(sent.values()):
        return f"Nothing went: {didnt}. Try again sends only those."
    words = done_words(sent, sent["notes"])
    return f"{words} {didnt}: Try again sends only those." if failed else words


def _hubspot(ask: Ask, chosen: Sequence[Part]) -> AbstractAsyncContextManager[HubSpot | None]:
    """A HubSpot client for the send, only when a HubSpot part was ticked."""
    needs = any(part.group != "emails" and part.problem is None for part in chosen)
    if not needs or ask.app is None:
        return nullcontext(None)
    return open_hubspot(ask.app)


async def _send_one(sender: Sender, part: Part) -> str | None:
    """Sends one part, once. None: sent now. "": sent before, or being sent. Else: why not."""
    ask, session = sender.ask, sender.ask.session
    claimed = await send_store.claim(
        session,
        meeting_id=sender.plan.meeting.id,
        key=part.key,
        kind=part.kind,
        now=ask.now,
        action_id=part.action.id
        if part.action
        else (part.change.action_id if part.change else None),
        change_id=part.change.id if part.change else None,
        project_id=part.project_id,
        person_id=part.person.id if part.person else None,
        hubspot_deal_id=part.deal_id,
    )
    await session.commit()
    if claimed is None:
        return ""
    error: str | None
    write_id: uuid.UUID | None = None
    if part.problem is not None:
        error = part.problem
    else:
        try:
            error, write_id = await SENDERS[part.group](sender, part, claimed)
        except WriteInProgress:
            await session.rollback()
            error = IN_PROGRESS
        except HubSpotError as problem:
            await session.rollback()
            error = f"{problem.title}. {problem.detail}"
        except EmailError as problem:
            await session.rollback()
            error = f"{problem.title}. {problem.detail}"
        except Exception as problem:  # a part's failure never stops the others
            await session.rollback()
            log.warning(
                "strategy_minutes_part_failed",
                extra={"key": part.key, "error": type(problem).__name__},
            )
            error = SEND_FAILED
    await send_store.finish(
        session, claimed.id, error=error, now=ask.now, hubspot_write_id=write_id
    )
    await session.commit()
    return error


def minutes_sent(found: Plan) -> bool:
    """The one place that says the minutes are sent: every part for HubSpot that can go (each
    task, change and note without a problem) went, whichever send took it. The emails don't
    count: "Send the summary" sends only them. See the module text."""
    return all(
        (row := found.sends.get(part.key)) is not None and row.state == "sent"
        for part in found.parts
        if part.group != "emails" and part.problem is None
    )


async def _settle(ask: Ask, meeting_id: uuid.UUID, chosen: Sequence[Part]) -> None:
    """When the minutes and the summary count as sent: the minutes once every part for HubSpot
    went (`minutes_sent`, read afresh, so a send running beside this one counts too); the summary
    once each email chosen went."""
    meeting = await get_meeting(ask, meeting_id, lock=True)
    found = await plan(ask, meeting)
    sends = found.sends
    if meeting.minutes_sent_at is None and minutes_sent(found):
        meeting.minutes_sent_at = ask.now
    emails = [part for part in chosen if part.group == "emails"]
    if emails and all(sends.get(part.key) and sends[part.key].state == "sent" for part in emails):
        meeting.summary_sent_at = ask.now
    meeting.version += 1
    meeting.updated_at = ask.now
    await ask.session.commit()


def _words_of(out: WriteOut) -> str:
    for step in out.steps:
        if step.status not in ("done", "skipped") and step.detail:
            return step.detail
    return out.error or SEND_FAILED


Tried = tuple[str | None, uuid.UUID | None]  # why it didn't go (None: it went), and its write


async def _task(sender: Sender, part: Part, claimed: Send) -> Tried:
    action, hubspot, plan = part.action, sender.hubspot, sender.plan
    if action is None:  # pragma: no cover - a task part has its action
        return SEND_FAILED, None
    if hubspot is None:
        return NOT_CONNECTED, None
    deal = plan.deals[action.hubspot_deal_id or ""]
    owner = plan.hubspot_users[action.owner_id] if action.owner_id else None
    name = plan.names.get(deal.hubspot_deal_id, deal.name)
    request = ActivityRequest(
        app=APP,
        subject=f"strategy_task:{action.id}",
        company_id=deal.hubspot_company_id,
        deal_id=deal.hubspot_deal_id,
        owner_id=sender.chair_owner,
        tasks=[
            TaskIn(
                subject=action.what[:300],
                body=f"From the strategy meeting on {day_words(plan.meeting.meeting_on)}: {name}.",
                due=action.due_on,
                owner_id=owner,
                made_by=sender.ask.user_id,
            )
        ],
    )
    session = sender.ask.session
    out = await activities.preview_activity(session, hubspot, request)
    if out.status != "done":
        out = await activities.apply_activity(session, hubspot, out.id)
    step = next((step for step in out.steps if step.step == "task:1"), None)
    if out.status != "done" or step is None or step.hubspot_id is None:
        return _words_of(out), out.id
    status = await agreed_store.set_task(session, action.id, step.hubspot_id, sender.ask.now)
    await session.commit()
    # Ticked, or closed, before its task was made (even while this send ran): done in HubSpot too.
    if status in ("done", "closed") and owner is not None:
        company = (deal.hubspot_company_id, deal.name) if deal.hubspot_company_id else None
        return await _done_too(sender, hubspot, step.hubspot_id, owner, company), out.id
    return None, out.id


async def _done_too(
    sender: Sender,
    hubspot: HubSpot,
    task_id: str,
    owner: str,
    company: tuple[str, str] | None,
) -> str | None:
    """Ticks a task just made done, for an action ticked done before the minutes went. Safe to
    repeat: a Try again finds the task made and ticks it again, or finds it done."""
    try:
        ticked = await set_status(
            sender.ask.session,
            hubspot,
            app=APP,
            task_id=task_id,
            owner_id=owner,
            done=True,
            company=company,
        )
    except TaskNotFound:
        return NOT_TICKED
    except NotYourTask:
        return NOT_TICKED_OWNER
    if ticked.write.status != "done":
        return _words_of(ticked.write)
    return None


async def _change(sender: Sender, part: Part, claimed: Send) -> Tried:
    change = part.change
    if change is None:  # pragma: no cover - a change part has its change
        return SEND_FAILED, None
    if change.kind == "deal":
        return await _deal_change(sender, change, claimed)
    return await _task_change(sender, change)


def hubspot_value(field: str, value: str | None) -> str | None:
    """A change's value as HubSpot takes it: a day as YYYY-MM-DD, an amount in dollars."""
    if field in ("close_date", "strategy_date"):
        day = read_day(value)
        return day.isoformat() if day is not None else None
    if field == "amount":
        dollars = read_dollars(value)
        return str(dollars) if dollars is not None else None
    rating = read_rating(value)
    return str(rating) if rating is not None else None


def asked_key(field_name: str, value: str) -> str:
    """A short fingerprint of what a deal's change asks HubSpot for: the field and its value."""
    return hashlib.sha256(f"{field_name}={value}".encode()).hexdigest()[:12]


def held_reason(out: WriteOut) -> str | None:
    """Why a replace left its field as HubSpot has it (a value it can't take, or one changed in
    HubSpot since the preview). None when it was written, or HubSpot had it already."""
    for item in out.plan.fields:
        if not item.write and item.reason and item.reason != ALREADY_DETAIL:
            return item.reason
    return None


async def change_subject(
    session: AsyncSession, claimed: Send, change: AgreedChange, asked: str
) -> str:
    """The write's subject for this try of a deal's change. The replace writer gives a finished
    subject's write back as it was, so a subject is never used for a different write: the last
    try's subject again only when it asked for the same value and nothing in it was held (a
    retry: the writer finishes that write, or gives it back done, so it never writes twice); else
    a new one, with this try's number, planned afresh."""
    if claimed.hubspot_write_id is not None:
        try:
            last = await get_write(session, claimed.hubspot_write_id)
        except WriteNotFound:
            last = None
        same = last is not None and last.subject.split(":")[3:4] == [asked]
        if last is not None and same and held_reason(write_out(last)) is None:
            return last.subject
    return f"{CHANGE_SUBJECT}:{change.meeting_id}:{change.id}:{asked}:{claimed.tries}"


async def _deal_change(sender: Sender, change: AgreedChange, claimed: Send) -> Tried:
    ask, plan = sender.ask, sender.plan
    session, settings = ask.session, ask.settings
    field_name = change.field or ""
    name = hubspot_field(settings, field_name)
    if name is None:  # kept in Contour HQ: saved there
        kept: object = read_day(change.to_value) if field_name == "strategy_date" else None
        if field_name == "rating":
            kept = read_rating(change.to_value)
        column = "strategy_on" if field_name == "strategy_date" else "rating"
        if change.project_id is None or not await meeting_store.save_kept(
            session,
            change.project_id,
            column,
            kept,
            by=ask.user_id,
            meeting_id=plan.meeting.id,
            now=ask.now,
        ):
            return GONE_PROJECT, None
        await session.commit()
        return None, None
    if sender.hubspot is None:
        return NOT_CONNECTED, None
    value = hubspot_value(field_name, change.to_value)
    deal = plan.deals[change.hubspot_deal_id or ""]
    if value is None:  # pragma: no cover - a change is checked when it is agreed
        return SEND_FAILED, None
    request = ReplaceRequest(
        app=APP,
        subject=await change_subject(session, claimed, change, asked_key(name, value)),
        deal_id=deal.hubspot_deal_id,
        company_id=deal.hubspot_company_id,
        company_name=plan.names.get(deal.hubspot_deal_id, deal.name)[:300],
        fields=[ReplaceField(property=name, label=FIELD_LABELS[field_name], value=value)],
    )
    out = await preview_replace(session, sender.hubspot, settings, request)
    await send_store.note_write(session, claimed.id, out.id)  # a try cut short is finished next
    await session.commit()
    if out.status != "done":
        out = await apply_replace(session, sender.hubspot, settings, out.id)
    if out.status != "done":
        return _words_of(out), out.id
    return held_reason(out), out.id


async def _task_change(sender: Sender, change: AgreedChange) -> Tried:
    ask, plan = sender.ask, sender.plan
    session = ask.session
    action = plan.related.get(change.action_id) if change.action_id is not None else None
    if action is None:
        return "This action isn't in Contour HQ any more.", None
    day = read_day(change.to_value) if change.kind == "task_due" else None
    if action.hubspot_task_id is None:  # no task in HubSpot: it changes here only
        await _apply_here(ask, action, change.kind, day)
        return None, None
    if sender.hubspot is None:
        return NOT_CONNECTED, None
    owner = plan.hubspot_users.get(action.owner_id) if action.owner_id else None
    if owner is None:  # pragma: no cover - the part's problem says so first
        return NO_OWNER, None
    deal = plan.deals.get(action.hubspot_deal_id or "")
    company = (deal.hubspot_company_id, deal.name) if deal is not None else None
    try:
        if change.kind == "task_due" and day is not None:
            due_at = datetime.combine(day, TASK_DUE_TIME, tzinfo=CONTOUR_ZONE)
            moved = await move_task(
                session,
                sender.hubspot,
                app=APP,
                task_id=action.hubspot_task_id,
                owner_id=owner,
                due_at=due_at,
                company=company,
            )
            write = moved.write
        else:
            ticked = await set_status(
                session,
                sender.hubspot,
                app=APP,
                task_id=action.hubspot_task_id,
                owner_id=owner,
                done=True,
                company=company,
            )
            write = ticked.write
    except TaskNotFound:  # gone from HubSpot: it changes here only
        await _apply_here(ask, action, change.kind, day, gone=True)
        return None, None
    except NotYourTask:
        return "This task belongs to someone else in HubSpot now, so it wasn't changed.", None
    except TaskIsDone:
        return "This task is done in HubSpot, so its day wasn't moved.", None
    if write.status != "done":
        return _words_of(write), write.id
    await _apply_here(ask, action, change.kind, day)
    return None, write.id


async def _apply_here(
    ask: Ask, action: Action, kind: str, day: date | None, *, gone: bool = False
) -> None:
    """The change in Contour HQ's own copy of the action, as it is now (read and held, so a tick
    saved meanwhile is kept: a done action isn't closed)."""
    found = (await agreed_store.actions_by_id(ask.session, [action.id], lock=True)).get(action.id)
    if found is None:
        return
    if kind == "task_due" and day is not None:
        found.due_on = day
    elif found.status == "open":
        found.status = "closed"
        found.done_at = ask.now
        found.done_by = ask.user_id
    if gone:
        found.task_gone_at = ask.now
    found.version += 1
    found.updated_at = ask.now
    await ask.session.commit()


async def _note(sender: Sender, part: Part, claimed: Send) -> Tried:
    if sender.hubspot is None:
        return NOT_CONNECTED, None
    plan = sender.plan
    deal = plan.deals[part.deal_id or ""]
    request = ActivityRequest(
        app=APP,
        subject=f"strategy_note:{plan.meeting.id}:{part.project_id}",
        company_id=deal.hubspot_company_id,
        deal_id=deal.hubspot_deal_id,
        owner_id=sender.chair_owner,
        note=NoteIn(body="\n".join(part.lines)[:BODY_MAX_CHARS]),
    )
    session = sender.ask.session
    out = await activities.preview_activity(session, sender.hubspot, request)
    if out.status != "done":
        out = await activities.apply_activity(session, sender.hubspot, out.id)
    return (None, out.id) if out.status == "done" else (_words_of(out), out.id)


async def _email(sender: Sender, part: Part, claimed: Send) -> Tried:
    if part.person is None:  # pragma: no cover - an email part has its person
        return SEND_FAILED, None
    address = contour_address(part.person.email, sender.ask.settings)
    if address is None:  # checked again as it goes: only ever a Contour address
        return NOT_CONTOUR, None
    email = email_of(sender.plan, part, sender.ask)
    await send_email(
        [address],
        email.subject,
        email.text,
        email.html,
        settings=sender.ask.settings,
        key=f"strategy-minutes-{sender.plan.meeting.id}-{part.person.id}",
    )
    return None, None


SENDERS: Final[dict[Group, Callable[[Sender, Part, Send], Awaitable[Tried]]]] = {
    "tasks": _task,
    "changes": _change,
    "notes": _note,
    "emails": _email,
}


def sent_words(meeting: Meeting, sends: dict[str, Send]) -> str | None:
    """ "Sent to 7 people at 10:02 am", once the emails went."""
    if meeting.summary_sent_at is None:
        return None
    people = sum(
        1 for key, row in sends.items() if key.startswith("email:") and row.state == "sent"
    )
    at = clock_words(meeting.summary_sent_at.astimezone(CONTOUR_ZONE).time())
    return f"Sent to {plural(people, 'person', 'people')} at {at}"
