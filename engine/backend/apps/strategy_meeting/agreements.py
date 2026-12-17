"""What the meeting agrees (PLAN-V38 T4-2, choices 25 and 26): its actions and its HubSpot changes.
The chair adds each one: from what AI heard in a note ("Add", "Add both"), from what AI found in
a transcript ("Add to the minutes", `transcript.py`), or by hand. Nothing goes to HubSpot here:
the minutes send it (`send.py`).

- **An action** has an owner on the team and a due day, today or later, on a project of the
  meeting's list. An owner AI wasn't sure of is asked ("Who owns this?"), never guessed: the
  chair picks someone, or the action isn't added.
- **A deal change** is one of four fields, inside choice 12's named list: the close date, the
  amount, the strategy date and the rating. Never the stage. The close date and the amount go to
  HubSpot through the replace writer; so do the strategy date and the rating when the field map
  names their HubSpot field, and else they are kept in Contour HQ. Its "from" is the value the
  card showed, or this meeting's own change before it. A second change to the same field before
  the minutes are sent takes the first one's place.
- **A task change:** an open action's new due day, or an old action closed because a newer one
  replaces it. An action this meeting made and hasn't sent simply changes.
- **Taking one back:** an action or a change that hasn't gone out can be taken back, and the
  suggestion it came from is shown again.

Each change keeps its values in one plain form (`meeting_words.py`).
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from copy import deepcopy
from datetime import date
from typing import Any, Final, Literal

from sqlalchemy.orm.attributes import flag_modified

from apps.strategy_meeting import agreed_store, fields, finding_store, note_store, send_store
from apps.strategy_meeting.meeting_context import (
    Ask,
    copy_of,
    get_meeting,
    not_on_meeting,
    not_on_team,
    team,
)
from apps.strategy_meeting.meeting_order import Valued
from apps.strategy_meeting.meeting_words import (
    FIELD_LABELS,
    TASK_CLOSE_LABEL,
    TASK_DUE_LABEL,
    plain_value,
    read_day,
    read_dollars,
    shown,
)
from apps.strategy_meeting.schemas import (
    StrategyActionIn,
    StrategyAgreedChangeOut,
    StrategyChangeIn,
    StrategyKeysIn,
    StrategyNoteAddIn,
)
from apps.strategy_meeting.tables import Action, AgreedChange, Meeting, MeetingProject, Note
from core.ai_notes import strip_contacts
from core.api.errors import Problem
from core.config import Settings
from core.hubspot.mapping import DealColumn, load_field_map

ChangeField = Literal["close_date", "amount", "strategy_date", "rating"]
CHANGE_FIELDS: Final[tuple[ChangeField, ...]] = ("close_date", "amount", "strategy_date", "rating")
# Our copy's column for the two fields a replace may always change (fields.yaml).
DEAL_COLUMNS: Final[dict[str, DealColumn]] = {"close_date": "close_date", "amount": "amount_aud"}
# The tab's own field for the two kept in Contour HQ until the field map names them.
TAB_FIELDS: Final[dict[str, fields.TabField]] = {
    "strategy_date": "strategy_date",
    "rating": "rating",
}
WHAT_MAX: Final = 500
GONE_STATES: Final = frozenset({"sent", "sending"})

VALUE_WORDS: Final[dict[str, str]] = {
    "close_date": "Give the close date as a day, like 2027-02-26.",
    "strategy_date": "Give the strategy date as a day, like 2027-02-26.",
    "amount": "Give the amount in whole dollars, like 2400000.",
    "rating": "Give a rating from 1 to 5.",
}


# --- Problems, in plain words ------------------------------------------------------------------


def sent_already() -> Problem:
    return Problem(
        409,
        "It went out already",
        "This was sent with the minutes, so it can't be taken back here.",
        code="meeting_part_sent",
    )


def bad_value(field: str) -> Problem:
    label = FIELD_LABELS.get(field, "value").lower()
    return Problem(
        422,
        f"That isn't a {label}",
        VALUE_WORDS.get(field, "Check the value, then add it again."),
        code="meeting_value_invalid",
    )


def no_change() -> Problem:
    return Problem(
        422,
        "Nothing changes",
        "The project has that value already.",
        code="meeting_no_change",
    )


def day_passed() -> Problem:
    return Problem(
        422,
        "Pick a day from today on",
        "An action is due today or later.",
        code="meeting_day_passed",
    )


def not_open_action() -> Problem:
    return Problem(
        422,
        "That action isn't open",
        "Only an open action's task can move or close.",
        code="meeting_action_invalid",
    )


def no_words() -> Problem:
    return Problem(
        422,
        "Say what to do",
        "The action has no words left once email addresses and phone numbers are cut out.",
        code="meeting_action_blank",
    )


def not_found(what: str) -> Problem:
    return Problem(
        404,
        f"{what} not found",
        f"This {what.lower()} isn't in this meeting. Open the meeting again.",
        code="meeting_item_not_found",
    )


def bad_change() -> Problem:
    return Problem(
        422,
        "That change isn't complete",
        "A deal's change needs its project, its field and the new value. A task's change needs "
        "its action, and a new day to move it.",
        code="meeting_change_invalid",
    )


# --- Where a field goes, and its values --------------------------------------------------------


def hubspot_field(settings: Settings, field: str) -> str | None:
    """HubSpot's name for one of the meeting's fields, or None while Contour HQ keeps it."""
    column = DEAL_COLUMNS.get(field)
    if column is not None:
        return load_field_map().deals.get(column)
    tab = TAB_FIELDS.get(field)
    return fields.place(settings, tab).hubspot if tab is not None else None


def where_of(settings: Settings, field: str | None) -> Literal["hubspot", "contour"]:
    if field is None or hubspot_field(settings, field) is not None:
        return "hubspot"
    return "contour"


def copy_value(copy: MeetingProject, field: str) -> str | None:
    """The card's value when the meeting started, in a change's plain form."""
    if field == "close_date":
        return copy.close_on.isoformat() if copy.close_on else None
    if field == "strategy_date":
        return copy.strategy_on.isoformat() if copy.strategy_on else None
    if field == "amount":
        return str(copy.amount_cents // 100) if copy.amount_cents is not None else None
    if field == "rating":
        return str(copy.rating) if copy.rating is not None else None
    return None


def _changes(change: AgreedChange, copy: MeetingProject, field: str) -> bool:
    return change.kind == "deal" and change.project_id == copy.project_id and change.field == field


def current_value(copy: MeetingProject, changes: Iterable[AgreedChange], field: str) -> str | None:
    """The value now: this meeting's last change to it, else the card's."""
    found = copy_value(copy, field)
    for change in changes:
        if _changes(change, copy, field):
            found = change.to_value
    return found


def effective_values(
    copies: Sequence[MeetingProject], changes: Sequence[AgreedChange]
) -> list[Valued]:
    """Each project's value and dates with the meeting's changes, for the quarter's totals."""
    found: list[Valued] = []
    for copy in copies:
        close_on = read_day(current_value(copy, changes, "close_date"))
        strategy_on = read_day(current_value(copy, changes, "strategy_date"))
        cents = copy.amount_cents  # exact, to the cent, until the meeting changes it
        if any(_changes(change, copy, "amount") for change in changes):
            dollars = read_dollars(current_value(copy, changes, "amount"))
            cents = dollars * 100 if dollars is not None else None
        group = "cr" if copy.section.startswith("cr") else "bd"
        found.append(Valued(group, cents, close_on, strategy_on))
    return found


def change_label(change: AgreedChange) -> str:
    if change.kind == "task_due":
        return TASK_DUE_LABEL
    if change.kind == "task_close":
        return TASK_CLOSE_LABEL
    return FIELD_LABELS.get(change.field or "", change.field or "")


def change_kind(value: str) -> Literal["deal", "task_due", "task_close"]:
    if value == "task_due":
        return "task_due"
    return "task_close" if value == "task_close" else "deal"


def change_out(
    change: AgreedChange,
    *,
    names: Mapping[str, str],
    actions: Mapping[uuid.UUID, Action],
    gone: set[str],
    settings: Settings,
) -> StrategyAgreedChangeOut:
    """A change as the screens show it. `gone`: the keys that were sent or are sending."""
    action = actions.get(change.action_id) if change.action_id is not None else None
    value_field = "task_due" if change.kind == "task_due" else change.field
    return StrategyAgreedChangeOut(
        id=change.id,
        kind=change_kind(change.kind),
        project_id=change.project_id,
        deal_name=names.get(change.hubspot_deal_id or ""),
        field=change.field,
        field_label=change_label(change),
        from_value=shown(value_field, change.from_value),
        to_value=shown(value_field, change.to_value),
        action_id=change.action_id,
        action_what=action.what if action is not None else None,
        where=where_of(settings, change.field) if change.kind == "deal" else "hubspot",
        can_remove=f"change:{change.id}" not in gone,
    )


async def gone_keys(ask: Ask, meeting_id: uuid.UUID) -> set[str]:
    """The meeting's parts that were sent, or are being sent."""
    sends = await send_store.of_meeting(ask.session, meeting_id)
    return {key for key, row in sends.items() if row.state in GONE_STATES}


# --- Adding ------------------------------------------------------------------------------------


def clean_what(text: str) -> str:
    what = " ".join(strip_contacts(text).split())[:WHAT_MAX].strip()
    if not what:
        raise no_words()
    return what


async def check_owner(ask: Ask, owner_id: uuid.UUID | None) -> uuid.UUID:
    if owner_id is None or owner_id not in {member.id for member in await team(ask.session)}:
        raise not_on_team()
    return owner_id


async def add_action(
    ask: Ask,
    meeting: Meeting,
    copy: MeetingProject,
    *,
    what: str,
    owner_id: uuid.UUID | None,
    due_on: date,
    note_id: uuid.UUID | None = None,
) -> Action:
    """A new action, checked: an owner on the team and a day from today on."""
    owner = await check_owner(ask, owner_id)
    if due_on < ask.today:
        raise day_passed()
    action = Action(
        id=uuid.uuid4(),
        meeting_id=meeting.id,
        project_id=copy.project_id,
        note_id=note_id,
        hubspot_deal_id=copy.hubspot_deal_id,
        what=clean_what(what),
        owner_id=owner,
        due_on=due_on,
        status="open",
        created_by=ask.user_id,
        created_at=ask.now,
        updated_at=ask.now,
    )
    ask.session.add(action)
    await ask.session.flush()
    return action


async def add_deal_change(
    ask: Ask,
    meeting: Meeting,
    copy: MeetingProject,
    *,
    field: str,
    to_value: str | None,
    note_id: uuid.UUID | None = None,
) -> AgreedChange | None:
    """A change to one of the deal's four fields. A change of the same field not sent yet takes
    the new value; changed back to the value it had, that change is dropped instead (None), so
    the minutes never show "30 Jun to 30 Jun"."""
    if field not in CHANGE_FIELDS:
        raise bad_value(field)
    plain = plain_value(field, to_value)
    if plain is None:
        raise bad_value(field)
    changes = await agreed_store.changes_of(ask.session, meeting.id)
    gone = await gone_keys(ask, meeting.id)
    if plain == current_value(copy, changes, field):
        raise no_change()
    for earlier in changes:
        same = earlier.kind == "deal" and earlier.field == field
        if same and earlier.project_id == copy.project_id and f"change:{earlier.id}" not in gone:
            if plain == earlier.from_value:  # changed back: nothing is left to change
                await agreed_store.remove_change(ask.session, earlier)
                return None
            earlier.to_value = plain
            earlier.note_id = note_id or earlier.note_id
            return earlier
    change = AgreedChange(
        id=uuid.uuid4(),
        meeting_id=meeting.id,
        project_id=copy.project_id,
        note_id=note_id,
        hubspot_deal_id=copy.hubspot_deal_id,
        kind="deal",
        field=field,
        from_value=current_value(copy, changes, field),
        to_value=plain,
        created_by=ask.user_id,
        created_at=ask.now,
    )
    ask.session.add(change)
    await ask.session.flush()
    return change


async def add_task_change(
    ask: Ask,
    meeting: Meeting,
    action: Action,
    *,
    kind: Literal["task_due", "task_close"],
    due_on: date | None = None,
    note_id: uuid.UUID | None = None,
) -> AgreedChange | None:
    """A new due day for an open action, or the action closed. An action this meeting made and
    hasn't sent simply changes (a close takes it back): None."""
    if action.status != "open":
        raise not_open_action()
    if kind == "task_due" and (due_on is None or due_on < ask.today):
        raise day_passed()
    if action.meeting_id == meeting.id and action.hubspot_task_id is None:
        if kind == "task_due" and due_on is not None:
            action.due_on = due_on
            action.version += 1
            action.updated_at = ask.now
        else:
            await take_back(ask, meeting, action)
        return None
    changes = await agreed_store.changes_of(ask.session, meeting.id)
    gone = await gone_keys(ask, meeting.id)
    to_value = due_on.isoformat() if kind == "task_due" and due_on is not None else None
    for earlier in changes:
        if (
            earlier.action_id == action.id
            and earlier.kind == kind
            and f"change:{earlier.id}" not in gone
        ):
            earlier.to_value = to_value
            return earlier
    change = AgreedChange(
        id=uuid.uuid4(),
        meeting_id=meeting.id,
        project_id=action.project_id,
        note_id=note_id,
        action_id=action.id,
        hubspot_deal_id=action.hubspot_deal_id,
        kind=kind,
        from_value=action.due_on.isoformat() if kind == "task_due" else None,
        to_value=to_value,
        created_by=ask.user_id,
        created_at=ask.now,
    )
    ask.session.add(change)
    await ask.session.flush()
    return change


async def replace_with(
    ask: Ask, meeting: Meeting, old: Action, new: Action, note_id: uuid.UUID | None
) -> None:
    """A newer action replaces an older one: the older one's task closes when the minutes are
    sent."""
    if old.status != "open" or old.id == new.id:
        return
    old.replaced_by_id = new.id
    old.updated_at = ask.now
    await add_task_change(ask, meeting, old, kind="task_close", note_id=note_id)


# --- By hand -----------------------------------------------------------------------------------


async def by_hand_action(ask: Ask, meeting_id: uuid.UUID, body: StrategyActionIn) -> Action:
    meeting = await get_meeting(ask, meeting_id, lock=True)
    copy = await copy_of(ask, meeting.id, body.project_id)
    if copy is None:  # pragma: no cover - a project id is required here
        raise not_on_meeting()
    action = await add_action(
        ask, meeting, copy, what=body.what, owner_id=body.owner_id, due_on=body.due_on
    )
    await ask.session.commit()
    return action


async def by_hand_change(ask: Ask, meeting_id: uuid.UUID, body: StrategyChangeIn) -> None:
    meeting = await get_meeting(ask, meeting_id, lock=True)
    if body.kind == "deal":
        if body.project_id is None or body.field is None or body.to_value is None:
            raise bad_change()
        copy = await copy_of(ask, meeting.id, body.project_id)
        if copy is None:  # pragma: no cover - checked above
            raise not_on_meeting()
        await add_deal_change(ask, meeting, copy, field=body.field, to_value=body.to_value)
    else:
        if body.action_id is None:
            raise bad_change()
        action = await _open_action(ask, meeting, body.action_id)
        due_on = read_day(body.to_value) if body.kind == "task_due" else None
        if body.kind == "task_due" and due_on is None:
            raise bad_change()
        await add_task_change(ask, meeting, action, kind=body.kind, due_on=due_on)
    await ask.session.commit()


async def _open_action(ask: Ask, meeting: Meeting, action_id: uuid.UUID) -> Action:
    """An action on one of the meeting's projects, or one it made."""
    action = (await agreed_store.actions_by_id(ask.session, [action_id])).get(action_id)
    if action is None:
        raise not_found("Action")
    if action.meeting_id != meeting.id:
        on_list = action.project_id is not None and (
            await copy_of(ask, meeting.id, action.project_id)
        )
        if not on_list:
            raise not_found("Action")
    return action


# --- Taking back -------------------------------------------------------------------------------


async def take_back(ask: Ask, meeting: Meeting, action: Action) -> None:
    """Takes back an action this meeting made: the older action it replaced is open again, and
    its suggestion is shown again."""
    gone = await gone_keys(ask, meeting.id)
    if action.hubspot_task_id is not None or f"task:{action.id}" in gone:
        raise sent_already()
    replaced = (await agreed_store.replaced(ask.session, [action.id])).get(action.id)
    if replaced is not None:
        replaced.replaced_by_id = None
        for change in await agreed_store.changes_of(ask.session, meeting.id):
            closing = change.action_id == replaced.id and change.kind == "task_close"
            if closing and f"change:{change.id}" not in gone:
                await agreed_store.remove_change(ask.session, change)
    await _reopen_suggestion(ask, meeting.id, action_id=action.id)
    for finding in await finding_store.of_meeting(ask.session, meeting.id):
        if finding.action_id == action.id:
            finding.action_id = None
            finding.state = "new"
            finding.decided_by = None
            finding.decided_at = None
    await agreed_store.remove_action(ask.session, action)


async def take_back_action(ask: Ask, meeting_id: uuid.UUID, action_id: uuid.UUID) -> None:
    meeting = await get_meeting(ask, meeting_id, lock=True)
    action = await agreed_store.get_action(ask.session, meeting.id, action_id)
    if action is None:
        raise not_found("Action")
    await take_back(ask, meeting, action)
    await ask.session.commit()


async def take_back_change(ask: Ask, meeting_id: uuid.UUID, change_id: uuid.UUID) -> None:
    meeting = await get_meeting(ask, meeting_id, lock=True)
    change = await agreed_store.get_change(ask.session, meeting.id, change_id)
    if change is None:
        raise not_found("Change")
    if f"change:{change.id}" in await gone_keys(ask, meeting.id):
        raise sent_already()
    if change.kind == "task_close" and change.action_id is not None:
        old = (await agreed_store.actions_by_id(ask.session, [change.action_id])).get(
            change.action_id
        )
        if old is not None:
            old.replaced_by_id = None
    await _reopen_suggestion(ask, meeting.id, change_id=change.id)
    await agreed_store.remove_change(ask.session, change)
    await ask.session.commit()


async def _reopen_suggestion(
    ask: Ask,
    meeting_id: uuid.UUID,
    *,
    action_id: uuid.UUID | None = None,
    change_id: uuid.UUID | None = None,
) -> None:
    """A note's suggestion that became this action or change is shown as new again."""
    for note in await note_store.of_meeting(ask.session, meeting_id):
        if not note.ai_result:
            continue
        result = deepcopy(note.ai_result)
        changed = False
        for item in result.get("actions", []):
            if action_id is not None and item.get("action_id") == str(action_id):
                item.update(state="new", action_id=None)
                changed = True
        for item in result.get("changes", []):
            if change_id is not None and item.get("change_id") == str(change_id):
                item.update(state="new", change_id=None)
                changed = True
        if changed:
            save_result(note, result, ask)


# --- A note's suggestions: Add, Add both and Not now -------------------------------------------


def proposals(result: Mapping[str, Any]) -> dict[str, dict[str, Any]]:
    """A note's suggestions by their key (in `result`, its `ai_result`)."""
    found: dict[str, dict[str, Any]] = {}
    for part in ("actions", "changes", "already_open"):
        for item in result.get(part, []):
            if isinstance(item, dict) and isinstance(item.get("key"), str):
                found[item["key"]] = item
    return found


def gone_suggestion() -> Problem:
    return Problem(
        422,
        "That suggestion isn't in this note",
        "Add the action or the change by hand instead.",
        code="meeting_suggestion_invalid",
    )


async def add_picks(
    ask: Ask, meeting_id: uuid.UUID, note_id: uuid.UUID, body: StrategyNoteAddIn
) -> None:
    """Add, or Add both: each picked suggestion becomes an action or a change, with the chair's
    own edits. One already added is left as it is."""
    meeting = await get_meeting(ask, meeting_id, lock=True)
    note = await note_store.get(ask.session, meeting.id, note_id, lock=True)
    if note is None:
        raise not_found("Note")
    result = deepcopy(note.ai_result or {})
    found = proposals(result)
    for pick in body.picks:
        item = found.get(pick.key)
        if item is None:
            raise gone_suggestion()
        if item.get("state") == "added":
            continue
        if pick.key.startswith("o"):  # "Already open": OK
            item.update(state="added")
            continue
        project_id = _uuid(item.get("project_id")) or pick.project_id
        copy = await copy_of(ask, meeting.id, project_id)
        if pick.key.startswith("a"):
            if copy is None:
                raise not_on_meeting()
            owner = pick.owner_id or _uuid(item.get("owner_id"))
            due_on = pick.due_on or read_day(item.get("due_on"))
            if due_on is None:  # pragma: no cover - code always gives a day
                raise day_passed()
            action = await add_action(
                ask,
                meeting,
                copy,
                what=pick.what or str(item.get("what") or ""),
                owner_id=owner,
                due_on=due_on,
                note_id=note.id,
            )
            old_id = _uuid(item.get("replaces"))
            if old_id is not None:
                old = (await agreed_store.actions_by_id(ask.session, [old_id])).get(old_id)
                if old is not None:
                    await replace_with(ask, meeting, old, action, note.id)
            item.update(state="added", action_id=str(action.id))
        else:
            change = await _add_suggested_change(ask, meeting, copy, item, pick.to_value, note.id)
            item.update(state="added", change_id=str(change.id) if change else None)
    save_result(note, result, ask)
    await ask.session.commit()


async def _add_suggested_change(
    ask: Ask,
    meeting: Meeting,
    copy: MeetingProject | None,
    item: Mapping[str, Any],
    to_value: str | None,
    note_id: uuid.UUID,
) -> AgreedChange | None:
    kind = str(item.get("kind") or "deal")
    if kind == "deal":
        if copy is None:
            raise not_on_meeting()
        return await add_deal_change(
            ask,
            meeting,
            copy,
            field=str(item.get("field") or ""),
            to_value=to_value or item.get("to_value"),
            note_id=note_id,
        )
    action_id = _uuid(item.get("action_id"))
    if action_id is None:
        raise gone_suggestion()
    action = await _open_action(ask, meeting, action_id)
    if kind == "task_due":
        due_on = read_day(to_value) or read_day(item.get("to_value"))
        return await add_task_change(
            ask, meeting, action, kind="task_due", due_on=due_on, note_id=note_id
        )
    return await add_task_change(ask, meeting, action, kind="task_close", note_id=note_id)


async def leave(ask: Ask, meeting_id: uuid.UUID, note_id: uuid.UUID, body: StrategyKeysIn) -> None:
    """Not now: the suggestions are left, and nothing is added."""
    meeting = await get_meeting(ask, meeting_id, lock=True)
    note = await note_store.get(ask.session, meeting.id, note_id, lock=True)
    if note is None:
        raise not_found("Note")
    result = deepcopy(note.ai_result or {})
    found = proposals(result)
    for key in body.keys:
        item = found.get(key)
        if item is None:
            raise gone_suggestion()
        if item.get("state") != "added":
            item.update(state="not_now")
    save_result(note, result, ask)
    await ask.session.commit()


async def undo_leave(
    ask: Ask, meeting_id: uuid.UUID, note_id: uuid.UUID, body: StrategyKeysIn
) -> None:
    """Undo a Not now: the suggestions left are shown again, as new. One added stays added (take
    the action or change back instead), and one shown already stays as it is, so a second Undo
    changes nothing."""
    meeting = await get_meeting(ask, meeting_id, lock=True)
    note = await note_store.get(ask.session, meeting.id, note_id, lock=True)
    if note is None:
        raise not_found("Note")
    result = deepcopy(note.ai_result or {})
    found = proposals(result)
    for key in body.keys:
        item = found.get(key)
        if item is None:
            raise gone_suggestion()
        if item.get("state") == "not_now":
            item.update(state="new")
    save_result(note, result, ask)
    await ask.session.commit()


def save_result(note: Note, result: dict[str, Any], ask: Ask) -> None:
    """A note's suggestions, changed: saved whole, so the database sees the change."""
    note.ai_result = result
    flag_modified(note, "ai_result")
    note.updated_at = ask.now


def _uuid(value: object) -> uuid.UUID | None:
    if isinstance(value, uuid.UUID):
        return value
    if isinstance(value, str) and value:
        try:
            return uuid.UUID(value)
        except ValueError:
            return None
    return None
