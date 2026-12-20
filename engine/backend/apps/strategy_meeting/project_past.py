"""One project's actions and meetings (PLAN-V40 T6-2, choice 41): what its panel's Actions and
Meetings tabs read.

- **Actions** (`actions`): the project's actions from every meeting. The open ones come first,
  the soonest due on top, so the late ones lead. Then come the done and closed ones, the newest
  first. Each row is the Actions page's own (`actions.outs`), so a tick works the same way, with
  the same rule for whose action it is.
- **Meetings** (`meetings`): each meeting that had a note, an action or a change for the project,
  newest first: its day, what was said about it, and the actions and changes agreed for it. A
  change reads as the minutes say it (`meeting_words.shown`).
- **Counts** (`counts`): how many of each, for the tabs' "Actions 2" and "Meetings 2". The
  panel's own read carries them. The rows are these two reads, so the panel opens as quickly as
  it did before.

A project that was taken off the list still reads its past here: its row stays, and so do its
actions and the meetings' notes. Only an id that never was a project is a 404.

It reads Contour HQ's own tables only: no AI request, no HubSpot request, and nothing is written.
"""

import uuid
from collections.abc import Mapping, Sequence
from datetime import date, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import (
    action_store,
    agreed_store,
    meeting_store,
    note_store,
    project_store,
)
from apps.strategy_meeting import actions as actions_page
from apps.strategy_meeting.action_store import Fact
from apps.strategy_meeting.actions import EARLIEST, Viewer
from apps.strategy_meeting.agreements import change_kind, change_label, where_of
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.meeting_context import people
from apps.strategy_meeting.meeting_words import shown
from apps.strategy_meeting.project_list import project_not_found
from apps.strategy_meeting.schemas import (
    StrategyPersonOut,
    StrategyProjectActionsOut,
    StrategyProjectAgreedActionOut,
    StrategyProjectAgreedChangeOut,
    StrategyProjectMeetingOut,
    StrategyProjectMeetingsOut,
    StrategyProjectNoteOut,
    StrategyProjectRefOut,
)
from apps.strategy_meeting.tables import Action, AgreedChange, Note
from core.config import Settings


async def _ref(session: AsyncSession, project_id: uuid.UUID) -> StrategyProjectRefOut:
    """The project by its names now, on the list or taken off it. 404 when it never was one."""
    item = (await project_store.listed_by_ids(session, [project_id])).get(project_id)
    if item is None:
        raise project_not_found()
    project, deal = item.project, item.deal
    return StrategyProjectRefOut(
        id=project.id,
        hubspot_deal_id=project.hubspot_deal_id,
        deal_name=deal.name if deal is not None and deal.name.strip() else project.deal_name,
        company_name=(item.company_name or "").strip() or project.company_name,
        on_list=project.removed_at is None,
    )


async def counts(session: AsyncSession, project_id: uuid.UUID) -> tuple[int, int]:
    """How many actions the project has, and how many meetings had something for it."""
    return (
        await action_store.count_of_project(session, project_id),
        await meeting_store.count_about_project(session, project_id),
    )


# --- Actions -------------------------------------------------------------------------------------


def in_order(facts: Sequence[Fact]) -> list[Fact]:
    """The open ones first, the soonest due on top; then the done and closed ones, the newest
    first. The same order as the Actions page's tabs, one after the other."""
    still_open = sorted(
        (fact for fact in facts if fact.status == "open"),
        key=lambda fact: (fact.due_on, fact.meeting_on, fact.made_at, fact.id.hex),
    )
    ended = sorted(
        (fact for fact in facts if fact.status != "open"),
        key=lambda fact: (fact.done_at or EARLIEST, fact.id.hex),
        reverse=True,
    )
    return [*still_open, *ended]


async def actions(
    session: AsyncSession,
    now: datetime,
    project_id: uuid.UUID,
    *,
    viewer: Viewer,
    limit: int,
    offset: int,
) -> StrategyProjectActionsOut:
    """The project's actions from every meeting (see the module text), a page at a time."""
    ref = await _ref(session, project_id)
    today = today_of(now)
    ordered = in_order(await action_store.of_project(session, project_id))
    page = [fact.id for fact in ordered[offset : offset + limit]]
    rows = await actions_page.outs(session, page, now=now, viewer=viewer)
    still_open = [fact for fact in ordered if fact.status == "open"]
    return StrategyProjectActionsOut(
        project=ref,
        today=today,
        items=[rows[action_id] for action_id in page if action_id in rows],
        total=len(ordered),
        open=len(still_open),
        late=sum(1 for fact in still_open if fact.due_on < today),
        done=len(ordered) - len(still_open),
        limit=limit,
        offset=offset,
    )


# --- Meetings ------------------------------------------------------------------------------------


def _note(note: Note, persons: Mapping[uuid.UUID, StrategyPersonOut]) -> StrategyProjectNoteOut:
    return StrategyProjectNoteOut(
        id=note.id,
        body=note.body,
        author=persons.get(note.author_id) if note.author_id is not None else None,
        created_at=note.created_at,
    )


def _agreed(
    action: Action, persons: Mapping[uuid.UUID, StrategyPersonOut], today: date
) -> StrategyProjectAgreedActionOut:
    status = action.status
    return StrategyProjectAgreedActionOut(
        id=action.id,
        what=action.what,
        owner=persons.get(action.owner_id) if action.owner_id is not None else None,
        due_on=action.due_on,
        status="done" if status == "done" else "closed" if status == "closed" else "open",
        late=status == "open" and action.due_on < today,
    )


def _change(
    change: AgreedChange, settings: Settings, moved: Mapping[uuid.UUID, Action]
) -> StrategyProjectAgreedChangeOut:
    """A change as the minutes say it: "Close date", from "Wed 9 Dec 2026" to "Fri 15 Jan 2027"."""
    action = moved.get(change.action_id) if change.action_id is not None else None
    value_field = "task_due" if change.kind == "task_due" else change.field
    return StrategyProjectAgreedChangeOut(
        id=change.id,
        kind=change_kind(change.kind),
        field=change.field,
        field_label=change_label(change),
        from_value=shown(value_field, change.from_value),
        to_value=shown(value_field, change.to_value),
        action_what=action.what if action is not None else None,
        where=where_of(settings, change.field) if change.kind == "deal" else "hubspot",
    )


async def meetings(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    project_id: uuid.UUID,
    *,
    limit: int,
    offset: int,
) -> StrategyProjectMeetingsOut:
    """The meetings that had something for the project (see the module text), a page at a
    time."""
    ref = await _ref(session, project_id)
    today = today_of(now)
    total = await meeting_store.count_about_project(session, project_id)
    held = await meeting_store.about_project(session, project_id, limit=limit, offset=offset)
    ids = [meeting.id for meeting in held]
    notes = await note_store.about_project(session, project_id, ids)
    agreed = await agreed_store.of_project(session, project_id, ids)
    changes = await agreed_store.changes_of_project(session, project_id, ids)
    moved = await agreed_store.actions_by_id(
        session,
        [
            change.action_id
            for found in changes.values()
            for change in found
            if change.action_id is not None
        ],
    )
    persons = await people(
        session,
        [
            *(note.author_id for found in notes.values() for note in found),
            *(action.owner_id for found in agreed.values() for action in found),
        ],
    )
    return StrategyProjectMeetingsOut(
        project=ref,
        today=today,
        items=[
            StrategyProjectMeetingOut(
                meeting_id=meeting.id,
                meeting_on=meeting.meeting_on,
                state="ended" if meeting.state == "ended" else "open",
                minutes_sent_at=meeting.minutes_sent_at,
                notes=[_note(note, persons) for note in notes.get(meeting.id, [])],
                actions=[_agreed(action, persons, today) for action in agreed.get(meeting.id, [])],
                changes=[
                    _change(change, settings, moved) for change in changes.get(meeting.id, [])
                ],
            )
            for meeting in held
        ],
        total=total,
        limit=limit,
        offset=offset,
    )
