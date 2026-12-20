"""Status updates' changes (PLAN-V38 T3-2, choices 3, 12 and 20): a card's choices and Edit, then
saving them.

- **Edit** (`edit`): "Keep the old one" and "Use the draft" (the choice), the rep's own words,
  their next action (what, by when and who on the team) or none (`no_next_action`, T3-5: a save
  then keeps none, never the draft's), "Don't fill" and "Fill it" on AI's fills, and the deal's
  own fields: the place on the list (with "Take it off the list"), strategy by, contract by and
  rating. Nothing goes to HubSpot: the changes wait for the save. A card with no draft saved yet
  gets one first (code's own).
- **Preview** (`preview`), when Save is pressed: for each update, what the save would change and
  where (`updates.pending`). The HubSpot part goes to the core's replace writer
  (`core/hubspot/fills.py`, choice 12) as a preview: HubSpot's value now for each field (the old
  value its log keeps), and whether it will be written. A fill AI suggested is written only into
  an empty field: one HubSpot has filled since is kept, with the reason. Nothing is written.
- **Save** (`save`), after the website's 5-second hold with Undo: the HubSpot part is written as
  previewed (`apply_replace`), then the rest is saved in Contour HQ. A HubSpot failure leaves the
  update "not saved", with the reason, and nothing saved in Contour HQ: Try again previews and
  saves it again. The replace writer reads HubSpot before it writes, and one write's subject
  (`strategy_update:<update id>:<version>`) is written once, so a retry never writes a field
  twice.
- **Who may** (choice 3): a rep changes and saves only their own projects, the Run tick anyone's,
  and a Viewer nothing (the routes' guard). Each change is checked against the version the page
  had, so a change made since is never overwritten.
- **A save a stopped backend left** "saving" for `STUCK_AFTER` may start again (`stuck`). An Edit
  of it puts it back to a draft that waits to be saved, so it never stays "saving".
- **A save of named fields** (PLAN-V40 T6-5, choice 46; `only` on the preview and the save): a
  card on Key projects saves just its date or just its next action, the same way: an Edit puts
  the value on the project's own update, the preview checks it, and the save writes it after the
  website's hold. Only those fields are previewed and written. The status words, the choice and
  the update's other changes and fills stay exactly as they are, and the update isn't marked
  saved: it is in the state it was in. Its write has its own subject
  (`strategy_update:<update id>:<version>:<fields>`), so a whole update's preview can never be
  saved as a part, or a part as a whole. A date that was saved leaves the update (it is the
  deal's own now); the next action stays on it as the rep's own, and is kept as the one that
  stands (`_keep_action`). If HubSpot doesn't take it, nothing changes and the answer says why.
- **Still saved** (`_settle`): an update that was saved for this meeting, and has nothing left
  to save after an Edit or a save of named fields, is "saved" again and not a draft to check.
  So a card's save, or its Undo, never leaves a saved update waiting.

The project's own fields kept in Contour HQ (its place on the list, Take it off the list, the
strategy date and the rating) go through Key projects' own path (`project_edit.apply`): the same
rules, and a line in the list's history for each, saying it came from the update (`via` update,
with its id). No database connection waits on HubSpot. Log lines hold ids, states and
counts only, never a value.
"""

import logging
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import (
    deal_values,
    drafts,
    fields,
    project_edit,
    team_store,
    update_store,
)
from apps.strategy_meeting.schemas import (
    OnlyField,
    SavedWhere,
    StrategyDealFieldsIn,
    StrategySaveChangeOut,
    StrategySaveIn,
    StrategySaveOut,
    StrategySavePreviewItemOut,
    StrategySavePreviewOut,
    StrategySaveResultOut,
    StrategyUpdateEditIn,
    StrategyUpdateOut,
    StrategyUpdatesPreviewIn,
)
from apps.strategy_meeting.tables import Project, Update, UpdateField
from apps.strategy_meeting.update_store import Value
from apps.strategy_meeting.updates import (
    CANT_EMPTY,
    LABELS,
    LIST_FIELDS,
    LIST_IN_HUBSPOT,
    NO_ACTION,
    Board,
    Change,
    NextAction,
    Pending,
    card,
    hubspot_ready,
    list_move,
    live_draft,
    may_change,
    not_yours,
    pending,
    read_board,
)
from core.api.errors import Problem
from core.config import Settings
from core.hubspot import fills as core_fills
from core.hubspot.check import DEALS_WRITE_SCOPE
from core.hubspot.client import HubSpotError, HubSpotNotFound, HubSpotWritesOff
from core.hubspot.connection import learn_write_scope, open_hubspot, write_scope_state
from core.hubspot.models import HubSpotWrite
from core.hubspot.writer import FieldChange, WriteInProgress, WriteNotFound, WriteOut

log = logging.getLogger(__name__)

APP: Final = "strategy_meeting"
SUBJECT: Final = "strategy_update"  # a write's subject: strategy_update:<update id>:<version>
STUCK_AFTER: Final = timedelta(minutes=5)  # a save left "saving" this long may start again

# Plain words (PLAN-V15 "Words for errors": never a setting's name).
CHANGED: Final = "This update changed since you opened it. Check it, then save again."
SAVING_NOW: Final = "This update is being saved right now."
CHECK_FIRST: Final = "This update needs a fresh check before it is saved. Press Save again."
UPDATES_OFF: Final = (
    "HubSpot can't be updated yet, so this update can't be saved. Ask your Platform admin."
)
FILLS_OFF: Final = (
    "HubSpot can't be updated yet, so the fields AI filled can't be saved. Press Don't fill to "
    "save the rest."
)
HUBSPOT_DOWN: Final = "HubSpot didn't answer, so this update wasn't saved. Try again in a minute."
NOT_TAKEN: Final = "HubSpot didn't take this update, so it wasn't saved. Try again."
DEAL_GONE: Final = (
    "This deal isn't in HubSpot. It may have been merged or deleted there. Sync with HubSpot, "
    "then try again."
)
KEPT_FILL: Final = "HubSpot has a value here now, so it is kept."
HELD: Final = (
    "HubSpot changed {named} since your check, so this update wasn't saved. Check it, then save "
    "again."
)
# A save of named fields (PLAN-V40 T6-5): one change from a card, not the whole update.
NOTHING_NEW: Final = "There's nothing new to save here."
PART_CHANGED: Final = "This project's update changed since you opened it. Try again."
PART_CHECK_FIRST: Final = "This change needs a fresh check before it is saved. Press Save again."
PART_OFF: Final = (
    "HubSpot can't be updated yet, so this change can't be saved. Ask your Platform admin."
)
PART_DOWN: Final = "HubSpot didn't answer, so this change wasn't saved. Try again in a minute."
PART_NOT_TAKEN: Final = "HubSpot didn't take this change, so it wasn't saved. Try again."
PART_HELD: Final = (
    "HubSpot changed {named} since your check, so this change wasn't saved. Try again."
)


@dataclass(frozen=True)
class _Words:
    """What a save says when it can't be saved: a whole update's, or a part's."""

    changed: str
    check_first: str
    off: str
    down: str
    not_taken: str
    held: str  # with {named}


WHOLE: Final = _Words(CHANGED, CHECK_FIRST, UPDATES_OFF, HUBSPOT_DOWN, NOT_TAKEN, HELD)
PART: Final = _Words(PART_CHANGED, PART_CHECK_FIRST, PART_OFF, PART_DOWN, PART_NOT_TAKEN, PART_HELD)


def not_on_list() -> Problem:
    return Problem(
        404,
        "Not on the list",
        "This project isn't on the key projects list now. Open Status updates again.",
        code="update_not_on_list",
    )


def update_changed() -> Problem:
    return Problem(409, "This update changed", CHANGED, code="update_changed")


def being_saved() -> Problem:
    return Problem(409, "Being saved", SAVING_NOW, code="update_saving")


def invalid(detail: str) -> Problem:
    return Problem(422, "Check this change", detail, code="update_invalid")


def subject_of(row: Update, only: frozenset[OnlyField] | None = None) -> str:
    """A write's subject. A save of named fields has its own, with the fields in it."""
    whole = f"{SUBJECT}:{row.id}:{row.version}"
    return whole if only is None else f"{whole}:{','.join(sorted(only))}"


def named(only: Sequence[OnlyField] | None) -> frozenset[OnlyField] | None:
    """The fields a request names (`only`). None: the whole update."""
    return frozenset(only) if only is not None else None


def stuck(row: Update, now: datetime) -> bool:
    """A save left "saving" (the backend stopped part way) may start again after a while: the
    replace writer reads HubSpot first, so nothing is written twice."""
    return row.state == "saving" and row.updated_at < now - STUCK_AFTER


# --- The row a change is made on ---------------------------------------------------------------


async def _row(
    session: AsyncSession,
    settings: Settings,
    board: Board,
    project_id: uuid.UUID,
    *,
    version: int,
    now: datetime,
) -> Update | None:
    """The project's update for the meeting, held until the caller commits. One with no draft
    saved yet (`version` 0) gets code's own first. None: it changed since the page had it."""
    meeting_on = board.week.meeting_on
    row = await update_store.locked(session, project_id, meeting_on)
    if row is None and version == 0:
        live = await live_draft(session, settings, board, project_id, now)
        deal = board.listed[project_id].deal
        await update_store.add_draft(
            session,
            project_id=project_id,
            meeting_on=meeting_on,
            owner_id=drafts.owner_of(
                board.standing[project_id], deal.owner_id if deal else None, board.linked
            ),
            code_text=live,
        )
        found = await update_store.locked(session, project_id, meeting_on)
        return found if found is not None and found.version == 1 else None
    if row is None or row.version != version:
        return None
    return row


def _check_mine(
    board: Board, project_ids: Sequence[uuid.UUID], *, user_id: uuid.UUID | None, runs: bool
) -> None:
    for project_id in project_ids:
        if project_id not in board.standing:
            raise not_on_list()
        if not may_change(board, project_id, user_id=user_id, runs=runs):
            raise not_yours()


# --- Edit ----------------------------------------------------------------------------------------


async def _put_fields(
    session: AsyncSession,
    settings: Settings,
    board: Board,
    row: Update,
    given: StrategyDealFieldsIn,
    now: datetime,
) -> None:
    """The deal fields the rep changed in Edit, each checked (only the fields sent)."""
    sent = given.model_fields_set
    project = board.listed[row.project_id].project
    list_mapped = any(fields.place(settings, tab).hubspot for tab in LIST_FIELDS)
    if sent & {"group", "focus", "take_off"} and list_mapped:
        raise invalid(LIST_IN_HUBSPOT)
    for name in ("group", "focus", "take_off", "close_on", "amount_cents"):
        if name in sent and getattr(given, name) is None:
            label = LABELS["close_date"] if name == "close_on" else LABELS["amount"]
            if name in ("close_on", "amount_cents"):
                raise invalid(CANT_EMPTY.format(label=label))
            raise invalid("Pick a value for this field.")
    strategy_mapped = fields.place(settings, "strategy_date").hubspot
    if "strategy_on" in sent and given.strategy_on is None and strategy_mapped:
        raise invalid(CANT_EMPTY.format(label=LABELS["strategy_on"]))
    if "rating" in sent and given.rating is None and fields.place(settings, "rating").hubspot:
        raise invalid(CANT_EMPTY.format(label=LABELS["rating"]))

    kept = {item.field: item for item in await _fields(session, row)}
    moved = kept.get("group")
    will_be = moved.value_text if moved is not None and moved.value_text else project.group_key
    if "group" in sent and given.group is not None:
        will_be = given.group
        changed = given.group != project.group_key
        await _put_or_drop(session, row, "group", Value(text=given.group), changed, now)
        if given.group == "cr":
            await update_store.drop_field(session, row.id, "focus")  # Focus follow-up is BD's
    if "focus" in sent and given.focus is not None:
        if given.focus and will_be != "bd":
            raise invalid("Focus follow-up is for BD projects only.")
        changed = given.focus != project.focus
        await _put_or_drop(session, row, "focus", Value(flag=given.focus), changed, now)
    if "take_off" in sent and given.take_off is not None:
        await _put_or_drop(session, row, "take_off", Value(flag=True), given.take_off, now)
    if "strategy_on" in sent:
        await update_store.put_field(
            session, row.id, "strategy_on", Value(on=given.strategy_on), old_text=None, now=now
        )
    if "close_on" in sent and given.close_on is not None:
        await update_store.put_field(
            session, row.id, "close_date", Value(on=given.close_on), old_text=None, now=now
        )
    if "amount_cents" in sent and given.amount_cents is not None:
        await update_store.put_field(
            session, row.id, "amount", Value(cents=given.amount_cents), old_text=None, now=now
        )
    if "rating" in sent:
        await update_store.put_field(
            session, row.id, "rating", Value(number=given.rating), old_text=None, now=now
        )


async def _fields(session: AsyncSession, row: Update) -> list[UpdateField]:
    return (await update_store.fields_of(session, [row.id])).get(row.id, [])


async def _put_or_drop(
    session: AsyncSession, row: Update, field: str, value: Value, put: bool, now: datetime
) -> None:
    if put:
        await update_store.put_field(session, row.id, field, value, old_text=None, now=now)
    else:
        await update_store.drop_field(session, row.id, field)


async def edit(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    project_id: uuid.UUID,
    body: StrategyUpdateEditIn,
    *,
    user_id: uuid.UUID | None,
    runs: bool,
) -> StrategyUpdateOut:
    """Applies one card's changes (see the module text) and gives the card back."""
    board = await read_board(session, settings, now)
    _check_mine(board, [project_id], user_id=user_id, runs=runs)
    row = await _row(session, settings, board, project_id, version=body.version, now=now)
    if row is None:
        raise update_changed()
    if row.state == "saving" and not stuck(row, now):
        raise being_saved()
    sent = body.model_fields_set
    deal = board.listed[project_id].deal
    last = board.latest.get(project_id)
    if body.choice == "keep_old" and not deal_values.status_now(settings, deal, last):
        raise invalid("There's no old update to keep yet. Use the draft, or write your own.")
    if "own_text" in sent and body.own_text is not None:
        row.own_text = body.own_text.strip() or row.own_text
    if body.choice is not None:
        if body.choice == "own" and not row.own_text:
            raise invalid("Write the update first.")
        row.choice = body.choice
    if body.no_next_action and "next_action" in sent:
        raise invalid("Choose a next action or no next action, not both.")
    if "next_action" in sent:
        action = body.next_action
        owner = action.owner_id if action is not None else None
        if owner is not None and not await team_store.by_ids(session, [owner]):
            raise invalid("Pick someone on the team for the next action.")
        row.next_action = action.what.strip() if action is not None else None
        row.next_action_on = action.due_on if action is not None else None
        row.next_action_owner_id = action.owner_id if action is not None else None
    if body.no_next_action:  # a save keeps none, and never the draft's
        row.next_action, row.next_action_on, row.next_action_owner_id = NO_ACTION, None, None
    for fill in body.fills:
        if not await update_store.set_fill(session, row.id, fill.field, fill.fill, now):
            raise invalid(f"There's no suggested value for {LABELS[fill.field]} to fill.")
    for field in body.undo_fields:
        await update_store.drop_field(session, row.id, field)
    if body.fields is not None:
        await _put_fields(session, settings, board, row, body.fields, now)
    if row.state in ("saved", "not_saved") or stuck(row, now):
        # Changed after a save, or after a save a stopped backend left: it waits to be saved
        # again. Read before the clock below moves, so a stuck save never stays "saving".
        row.state, row.error = "draft", None
    row.version += 1
    row.updated_at = now
    await session.commit()
    log.info("strategy_update_edited", extra={"update_id": str(row.id)})
    fresh = await read_board(session, settings, now)
    if await _settle(session, settings, fresh, project_id, now):
        fresh = await read_board(session, settings, now)
    return await card(
        session, settings, fresh, project_id, user_id=user_id, runs=runs, can_write=True, now=now
    )


async def _settle(
    session: AsyncSession, settings: Settings, board: Board, project_id: uuid.UUID, now: datetime
) -> bool:
    """An update that was saved for this meeting, and has nothing left to save, is "saved" again
    (see the module text). True when this call made it so. It commits."""
    seen = board.rows.get(project_id)
    if seen is None or seen.state != "draft" or seen.saved_at is None:
        return False
    if project_id not in board.listed:
        return False
    live = await live_draft(session, settings, board, project_id, now)
    plan = pending(settings, board, project_id, live=live)
    if plan.refused is not None or any(change.before != change.after for change in plan.changes):
        return False
    row = await update_store.locked(session, project_id, board.week.meeting_on)
    if row is None or row.version != seen.version or row.state != "draft":
        await session.rollback()
        return False
    row.state, row.error = "saved", None
    await session.commit()
    log.info("strategy_update_still_saved", extra={"update_id": str(row.id)})
    return True


# --- Preview -------------------------------------------------------------------------------------


def _change_out(change: Change, written: FieldChange | None = None) -> StrategySaveChangeOut:
    """One change as the save's summary shows it. A HubSpot change shows HubSpot's value now."""
    if written is None:
        return StrategySaveChangeOut(
            field=change.field,
            label=change.label,
            where=change.where,
            before=change.before,
            after=change.after,
            written=True,
            reason=None,
            fill=change.fill,
        )
    return StrategySaveChangeOut(
        field=change.field,
        label=change.label,
        where=change.where,
        before=written.current,
        after=written.value,
        written=written.write,
        reason=written.reason,
        fill=change.fill,
    )


def _kept_fill(change: Change) -> StrategySaveChangeOut:
    return _change_out(change).model_copy(update={"written": False, "reason": KEPT_FILL})


def _request(
    board: Board,
    row: Update,
    changes: Sequence[Change],
    only: frozenset[OnlyField] | None = None,
) -> core_fills.ReplaceRequest:
    item = board.listed[row.project_id]
    project, deal = item.project, item.deal
    return core_fills.ReplaceRequest(
        app=APP,
        subject=subject_of(row, only),
        deal_id=project.hubspot_deal_id,
        company_id=deal.hubspot_company_id if deal is not None else None,
        company_name=project.company_name or project.deal_name,
        fields=[
            core_fills.ReplaceField(
                property=change.hubspot or "", label=change.label, value=change.after or ""
            )
            for change in changes
        ],
    )


@dataclass(frozen=True)
class _Checked:
    """What HubSpot's preview said for one update."""

    write_id: uuid.UUID | None
    changes: list[StrategySaveChangeOut]
    problem: str | None


async def _preview_hubspot(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    board: Board,
    row: Update,
    plan: Pending,
    only: frozenset[OnlyField] | None = None,
) -> _Checked:
    """The HubSpot part of one update, previewed by the replace writer. A fill HubSpot has a
    value for now is taken out and kept. Nothing is written. `only`: a save of named fields."""
    wanted = plan.to_hubspot
    words = WHOLE if only is None else PART
    off = FILLS_OFF if all(change.fill for change in wanted) else words.off
    if not hubspot_ready(app, settings):
        return _Checked(None, [_change_out(change) for change in wanted], off)
    await session.commit()  # no database connection waits on HubSpot
    kept: list[Change] = []
    try:
        async with open_hubspot(app) as hubspot:
            if hubspot is None:
                return _Checked(None, [_change_out(change) for change in wanted], off)
            if await write_scope_state(app, hubspot, DEALS_WRITE_SCOPE, "deals") == "no":
                return _Checked(None, [_change_out(change) for change in wanted], off)
            write = await core_fills.preview_replace(
                session, hubspot, settings, _request(board, row, wanted, only)
            )
            found = {item.property: item for item in write.plan.fields}
            kept = [change for change in wanted if change.fill and _has_value(found, change)]
            if kept:
                wanted = [change for change in wanted if change not in kept]
                if wanted:
                    write = await core_fills.preview_replace(
                        session, hubspot, settings, _request(board, row, wanted, only)
                    )
                    found = {item.property: item for item in write.plan.fields}
    except HubSpotNotFound:
        return _Checked(None, [_change_out(change) for change in plan.to_hubspot], DEAL_GONE)
    except HubSpotError as error:
        log.warning("strategy_update_preview_failed", extra={"error": type(error).__name__})
        return _Checked(None, [_change_out(change) for change in plan.to_hubspot], words.down)
    shown = [_change_out(change, found.get(change.hubspot or "")) for change in wanted]
    shown += [_kept_fill(change) for change in kept]
    if not wanted:
        return _Checked(None, shown, None)
    return _Checked(write.id, shown, SAVING_NOW if write.status == "writing" else None)


def _has_value(found: dict[str, FieldChange], change: Change) -> bool:
    """Whether HubSpot has a value now in the field a fill was for."""
    item = found.get(change.hubspot or "")
    return item is not None and item.current is not None


async def preview(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    body: StrategyUpdatesPreviewIn,
    *,
    app: FastAPI,
    user_id: uuid.UUID | None,
    runs: bool,
) -> StrategySavePreviewOut:
    """What saving these updates would change and where (see the module text). Nothing is
    saved; the HubSpot part is a preview in HubSpot's write log. With `only`, what saving just
    those fields would change."""
    only = named(body.only)
    words = WHOLE if only is None else PART
    board = await read_board(session, settings, now)
    picks = list({pick.project_id: pick for pick in body.items}.values())
    _check_mine(board, [pick.project_id for pick in picks], user_id=user_id, runs=runs)
    stale: dict[uuid.UUID, int] = {}
    for pick in picks:
        row = await _row(session, settings, board, pick.project_id, version=pick.version, now=now)
        if row is None:
            found = await update_store.locked(session, pick.project_id, board.week.meeting_on)
            stale[pick.project_id] = found.version if found is not None else 0
        await session.commit()
    board = await read_board(session, settings, now)
    items: list[StrategySavePreviewItemOut] = []
    for pick in picks:
        row = board.rows.get(pick.project_id)
        if row is None:  # can't be: the update was made above
            raise update_changed()
        if pick.project_id in stale:
            items.append(_preview_item(row, [], words.changed, None))
            continue
        if row.state == "saving" and not stuck(row, now):
            items.append(_preview_item(row, [], SAVING_NOW, None))
            continue
        # Named fields never read the draft's words, so code's draft isn't worked out for them.
        live = (
            await live_draft(session, settings, board, pick.project_id, now) if only is None else ""
        )
        plan = pending(settings, board, pick.project_id, live=live, only=only)
        contour = [_change_out(change) for change in plan.changes if change.where == "contour"]
        if plan.refused is not None:
            items.append(_preview_item(row, contour, plan.refused, None))
            continue
        if only is not None and not plan.changes:
            items.append(_preview_item(row, [], NOTHING_NEW, None))
            continue
        if not plan.to_hubspot:
            items.append(_preview_item(row, contour, None, None))
            continue
        checked = await _preview_hubspot(session, app, settings, board, row, plan, only)
        items.append(
            _preview_item(row, [*checked.changes, *contour], checked.problem, checked.write_id)
        )
    log.info("strategy_updates_previewed", extra={"updates": len(items)})
    return StrategySavePreviewOut(items=items)


def _preview_item(
    row: Update,
    changes: list[StrategySaveChangeOut],
    problem: str | None,
    write_id: uuid.UUID | None,
) -> StrategySavePreviewItemOut:
    return StrategySavePreviewItemOut(
        project_id=row.project_id,
        update_id=row.id,
        version=row.version,
        write_id=write_id,
        changes=changes,
        problem=problem,
    )


# --- Save ----------------------------------------------------------------------------------------


@dataclass(frozen=True)
class _Outcome:
    saved: bool
    problem: str | None
    where: SavedWhere | None = None  # a saved part: where it went


@dataclass(frozen=True)
class _Back:
    """The state an update was in before a save of named fields, to put back if it fails."""

    state: str
    error: str | None


async def _not_saved(
    session: AsyncSession,
    update_id: uuid.UUID,
    why: str,
    now: datetime,
    back: _Back | None = None,
) -> None:
    """HubSpot didn't take it: "not saved", with the reason, and Try again. `back`: a save of
    named fields, which changes nothing: the update is as it was, at a new version, so the next
    try is checked afresh."""
    await session.rollback()  # a failed statement leaves the transaction unusable
    row = await update_store.by_id(session, update_id)
    if row is not None:
        row.state, row.error = ("not_saved", why) if back is None else (back.state, back.error)
        row.version += 1
        row.updated_at = now
        await session.commit()


def _held_words(write: WriteOut, words: _Words = WHOLE) -> str | None:
    held = [name for step in write.steps for name in step.held]
    if not held:
        return None
    labels = {item.property: item.label for item in write.plan.fields}
    return words.held.format(named=", ".join(labels.get(name, name) for name in held))


async def _write_hubspot(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    row: Update,
    write_id: uuid.UUID,
    now: datetime,
    back: _Back | None = None,
) -> tuple[_Outcome, uuid.UUID | None]:
    """Writes the update's HubSpot part as it was previewed. On a failure the update is "not
    saved". The row is "saving" while HubSpot answers, and no connection waits. `back`: a save of
    named fields, which on a failure puts the update back as it was (`_not_saved`)."""
    update_id = row.id
    words = WHOLE if back is None else PART
    row.state, row.updated_at = "saving", now
    await session.commit()

    async def failed(why: str) -> tuple[_Outcome, None]:
        await _not_saved(session, update_id, why, now, back)
        return _Outcome(False, why), None

    try:
        async with open_hubspot(app) as hubspot:
            if hubspot is None:
                return await failed(words.off)
            if await write_scope_state(app, hubspot, DEALS_WRITE_SCOPE, "deals") == "no":
                return await failed(words.off)
            written = await core_fills.apply_replace(session, hubspot, settings, write_id)
    except HubSpotWritesOff:
        return await failed(words.off)
    except WriteInProgress:
        return _Outcome(False, SAVING_NOW), None
    except WriteNotFound:
        return await failed(words.check_first)
    except HubSpotError as error:
        log.warning("strategy_update_save_failed", extra={"error": type(error).__name__})
        return await failed(words.down)
    if core_fills.missing_scope(written):  # the key lost the scope since: nothing was written
        learn_write_scope(app, DEALS_WRITE_SCOPE, "no")
        return await failed(words.off)
    held = _held_words(written, words)
    if held is not None:
        return await failed(held)
    if written.status != "done":
        return await failed(words.not_taken)
    return _Outcome(True, None), written.id


async def _save_one(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    board: Board,
    project_id: uuid.UUID,
    *,
    version: int,
    write_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
    now: datetime,
) -> _Outcome:
    row = await update_store.locked(session, project_id, board.week.meeting_on)
    if row is None or row.version != version:
        await session.rollback()
        return _Outcome(False, CHANGED)
    if row.state == "saving" and not stuck(row, now):
        await session.rollback()
        return _Outcome(False, SAVING_NOW)
    live = await live_draft(session, settings, board, project_id, now)
    plan = pending(settings, board, project_id, live=live)
    if plan.refused is not None:
        await session.rollback()
        return _Outcome(False, plan.refused)
    hubspot_write: uuid.UUID | None = None
    if plan.to_hubspot:
        saved = await session.get(HubSpotWrite, write_id) if write_id is not None else None
        if saved is None or saved.app != APP or saved.subject != subject_of(row):
            await session.rollback()
            return _Outcome(False, CHECK_FIRST)
        if not hubspot_ready(app, settings):
            await _not_saved(session, row.id, UPDATES_OFF, now)
            return _Outcome(False, UPDATES_OFF)
        outcome, hubspot_write = await _write_hubspot(session, app, settings, row, saved.id, now)
        if not outcome.saved:
            return outcome
        fresh = await update_store.locked(session, project_id, board.week.meeting_on)
        if fresh is None:
            return _Outcome(False, CHANGED)
        row = fresh
    project = await session.get(Project, project_id, with_for_update=True, populate_existing=True)
    if project is not None:
        # Key projects' own path, its lines saying they came from this update. A move from BD to
        # CR starts its handover note there (Part 6), in this same transaction.
        try:
            await project_edit.apply(
                session,
                settings,
                project,
                list_move(plan.changes),
                by=user_id,
                now=now,
                via="update",
                update_id=row.id,
            )
        except Problem as problem:  # the project or the field map changed since the check
            why = problem.detail or problem.title
            await _not_saved(session, row.id, why, now)
            return _Outcome(False, why)
    action = plan.next_action
    row.saved_text = plan.status or None
    row.saved_next_action = action.what if action is not None else None
    row.saved_next_action_on = action.due_on if action is not None else None
    row.saved_next_action_owner_id = action.owner_id if action is not None else None
    row.saved_by, row.saved_at = user_id, now
    row.hubspot_write_id = hubspot_write or row.hubspot_write_id
    row.state, row.error = "saved", None
    row.version += 1
    row.updated_at = now
    await session.commit()
    log.info(
        "strategy_update_saved",
        extra={"update_id": str(row.id), "to_hubspot": len(plan.to_hubspot)},
    )
    return _Outcome(True, None)


async def _keep_action(
    session: AsyncSession, board: Board, row: Update, action: NextAction | None, now: datetime
) -> None:
    """The next action as it stands after a save of named fields, kept where every screen reads
    it: on the project's last saved update (`update_store.latest_saved`). A project whose update
    was never saved keeps it on this meeting's update, which stays unsaved (`saved_at` empty).
    The caller holds `row` and commits."""
    last = board.latest.get(row.project_id)
    kept = row
    if last is not None and last.id != row.id:
        kept = await update_store.by_id(session, last.id) or row
        kept.updated_at = now
    kept.saved_next_action = action.what if action is not None else None
    kept.saved_next_action_on = action.due_on if action is not None else None
    kept.saved_next_action_owner_id = action.owner_id if action is not None else None


async def _save_part(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    board: Board,
    project_id: uuid.UUID,
    *,
    only: frozenset[OnlyField],
    version: int,
    write_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
    now: datetime,
) -> _Outcome:
    """Saves the named fields of one update and nothing else (see the module text)."""
    row = await update_store.locked(session, project_id, board.week.meeting_on)
    seen = board.rows.get(project_id)
    if row is None or seen is None or row.version != version or seen.version != version:
        await session.rollback()
        return _Outcome(False, PART.changed)
    if row.state == "saving" and not stuck(row, now):
        await session.rollback()
        return _Outcome(False, SAVING_NOW)
    plan = pending(settings, board, project_id, live="", only=only)
    if plan.refused is not None:
        await session.rollback()
        return _Outcome(False, plan.refused)
    if not plan.changes:
        await session.rollback()
        return _Outcome(False, NOTHING_NEW)
    back = _Back("draft" if row.state == "saving" else row.state, row.error)
    hubspot_write: uuid.UUID | None = None
    if plan.to_hubspot:
        saved = await session.get(HubSpotWrite, write_id) if write_id is not None else None
        if saved is None or saved.app != APP or saved.subject != subject_of(row, only):
            await session.rollback()
            return _Outcome(False, PART.check_first)
        if not hubspot_ready(app, settings):
            await session.rollback()
            return _Outcome(False, PART.off)
        outcome, hubspot_write = await _write_hubspot(
            session, app, settings, row, saved.id, now, back
        )
        if not outcome.saved:
            return outcome
        fresh = await update_store.locked(session, project_id, board.week.meeting_on)
        if fresh is None:
            return _Outcome(False, PART.changed)
        row = fresh
    project = await session.get(Project, project_id, with_for_update=True, populate_existing=True)
    if project is not None:
        try:  # Key projects' own path: the strategy date kept in Contour HQ, with its line
            await project_edit.apply(
                session,
                settings,
                project,
                list_move(plan.changes),
                by=user_id,
                now=now,
                via="update",
                update_id=row.id,
            )
        except Problem as problem:  # the project or the field map changed since the check
            why = problem.detail or problem.title
            await _not_saved(session, row.id, why, now, back)
            return _Outcome(False, why)
    for change in plan.changes:
        if change.field == "next_action":
            await _keep_action(session, board, row, plan.next_action, now)
        else:  # the date is the deal's own now: the update has no change left for it
            await update_store.drop_field(session, row.id, change.field)
    row.hubspot_write_id = hubspot_write or row.hubspot_write_id
    row.state, row.error = back.state, back.error
    row.version += 1
    row.updated_at = now
    await session.commit()
    log.info(
        "strategy_update_part_saved",
        extra={
            "update_id": str(row.id),
            "fields": len(plan.changes),
            "to_hubspot": len(plan.to_hubspot),
        },
    )
    return _Outcome(True, None, "hubspot" if plan.to_hubspot else "contour")


async def save(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    body: StrategySaveIn,
    *,
    app: FastAPI,
    user_id: uuid.UUID | None,
    runs: bool,
) -> StrategySaveOut:
    """Saves the previewed updates, one after the other (see the module text). One that can't be
    saved never stops the next. With `only`, just those fields of each."""
    only = named(body.only)
    board = await read_board(session, settings, now)
    picks = list({pick.project_id: pick for pick in body.items}.values())
    _check_mine(board, [pick.project_id for pick in picks], user_id=user_id, runs=runs)
    await session.commit()
    outcomes: dict[uuid.UUID, _Outcome] = {}
    for pick in picks:
        if only is not None:
            outcomes[pick.project_id] = await _save_part(
                session,
                app,
                settings,
                board,
                pick.project_id,
                only=only,
                version=pick.version,
                write_id=pick.write_id,
                user_id=user_id,
                now=now,
            )
            continue
        outcomes[pick.project_id] = await _save_one(
            session,
            app,
            settings,
            board,
            pick.project_id,
            version=pick.version,
            write_id=pick.write_id,
            user_id=user_id,
            now=now,
        )
    fresh = await read_board(session, settings, now)
    if only is not None:  # a saved update with nothing left to save is still saved
        settled = [
            await _settle(session, settings, fresh, pick.project_id, now)
            for pick in picks
            if outcomes[pick.project_id].saved
        ]
        if any(settled):
            fresh = await read_board(session, settings, now)
    gone = [pick.project_id for pick in picks if pick.project_id not in fresh.standing]
    if gone:  # taken off the list by this save: their cards are read from before, saved
        board.rows.update(await update_store.of_meeting(session, gone, board.week.meeting_on))
        board.latest.update(await update_store.latest_saved(session, gone))
    results: list[StrategySaveResultOut] = []
    for pick in picks:
        outcome = outcomes[pick.project_id]
        shown = await card(
            session,
            settings,
            fresh if pick.project_id in fresh.standing else board,
            pick.project_id,
            user_id=user_id,
            runs=runs,
            can_write=True,
            now=now,
        )
        results.append(
            StrategySaveResultOut(
                project_id=pick.project_id,
                saved=outcome.saved,
                problem=outcome.problem,
                card=shown,
                where=outcome.where,
            )
        )
    return StrategySaveOut(items=results)
