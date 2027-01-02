"""A card's change on Key projects (PLAN-V40 T6-5 and T6-7, choices 45 and 46, K-REVIEW's
decision): "Set a new date" (Strategy by or Contract by) and "Add a next action" save that one
field and nothing else, with a check first and the website's 5-second hold between.

- **The check** (`check`: `POST /updates/preview` with `only` and `value`) carries the new value
  and writes nothing: not to the update, the project or HubSpot. It works out the one change as
  a status update's save would (`change_of`), and seals what it saw (`card_check.py`): the
  project, the field, the value, the update's version and the value there now. A field kept in
  HubSpot is previewed by the replace writer under its own subject
  (`strategy_card:<project id>:<field>:<check>`), which keeps HubSpot's value now. A value that
  is there already says so in plain words (`NOTHING_NEW`).
- **The hold is the website's.** Undo, Esc, a closed tab or leaving the page sends nothing, and
  nothing is left behind.
- **The save** (`save`: `POST /updates/save` with the check's `card_check`) writes exactly what
  was checked, through a status update's save path: a HubSpot field through the replace writer
  (`saving.apply_hubspot`: it reads HubSpot again first, and a field changed there since is
  held), Strategy by kept in Contour HQ through Key projects' own path (`project_edit.apply`),
  and the next action as the one that stands (`saving.keep_action`). Each has a line in the
  list's history saying who and when (`via` update, on the project's update for the meeting,
  made with code's own draft when it has none, as an Edit makes it). If the rep's draft held its
  own unsaved value for that field, the saved one replaces it: a date leaves the draft (it is the
  deal's own now), and a next action takes the saved one's place. Every other unsaved edit, and
  the update's state, stay exactly as they were: a draft stays a draft, a saved one stays saved.
- **Once, by the one who checked:** the save needs the update at the version the check saw, and
  moves it, so a second save of one check is refused in plain words, as is one after the update
  changed. A check is its checker's only, for its project and field, for `card_check.LIVES`. A
  value kept in Contour HQ that changed since the check is refused too.
- **A save that can't be written** (writes off, HubSpot down or refusing, a field changed in
  HubSpot since) leaves everything as it was, and says why in plain words.
- **Who may:** as for a status update (choice 3): a rep their own projects, the Run tick
  anyone's, and a Viewer nothing (the routes' guard).

No database connection waits on HubSpot. Log lines hold ids, fields and counts only.
"""

import logging
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import (
    card_check,
    deal_values,
    drafts,
    project_edit,
    project_store,
    team_store,
    update_store,
)
from apps.strategy_meeting.card_check import CardCheck
from apps.strategy_meeting.saving import (
    APP,
    SAVING_NOW,
    Outcome,
    Words,
    apply_hubspot,
    change_out,
    check_mine,
    invalid,
    keep_action,
    preview_hubspot,
    stuck,
)
from apps.strategy_meeting.schemas import (
    OnlyField,
    StrategyCardValueIn,
    StrategySaveChangeOut,
    StrategySaveIn,
    StrategySaveOut,
    StrategySavePreviewItemOut,
    StrategySavePreviewOut,
    StrategySaveResultOut,
    StrategyUpdatesPreviewIn,
)
from apps.strategy_meeting.tables import Project, Update
from apps.strategy_meeting.update_store import Value
from apps.strategy_meeting.updates import (
    Board,
    Change,
    NextAction,
    action_now,
    action_words,
    card,
    hubspot_ready,
    iso_day,
    list_move,
    live_draft,
    mapped_to,
    read_board,
)
from core.api.errors import Problem
from core.config import Settings
from core.hubspot.mapping import load_field_map
from core.hubspot.models import HubSpotWrite
from core.scrub import scrub

log = logging.getLogger(__name__)

SUBJECT: Final = "strategy_card"  # a check's write: strategy_card:<project id>:<field>:<check>

# Plain words (PLAN-V15 "Words for errors": never a setting's name).
NOTHING_NEW: Final = "There's nothing new to save here."
PART_CHANGED: Final = "This project's update changed since you opened it. Try again."
PART_CHECK_FIRST: Final = "This change needs a fresh check before it is saved. Press Save again."
PART_MOVED: Final = "{named} changed since your check, so this change wasn't saved. Try again."
PART_OFF: Final = (
    "HubSpot can't be updated yet, so this change can't be saved. Ask your Platform admin."
)
PART_DOWN: Final = "HubSpot didn't answer, so this change wasn't saved. Try again in a minute."
PART_NOT_TAKEN: Final = "HubSpot didn't take this change, so it wasn't saved. Try again."
PART_HELD: Final = (
    "HubSpot changed {named} since your check, so this change wasn't saved. Try again."
)
NO_OWNER: Final = "Pick someone on the team for the next action."
NO_WORDS: Final = "Write the next action first."
NO_DAY: Final = "Pick a date."
PART: Final = Words(PART_CHANGED, PART_CHECK_FIRST, PART_OFF, PART_DOWN, PART_NOT_TAKEN, PART_HELD)


# --- The one change ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Wanted:
    """A card's new value: a day (Strategy by or Contract by), or a next action."""

    on: date | None = None
    action: NextAction | None = None


def _asked(field: OnlyField, value: StrategyCardValueIn) -> Wanted:
    """The value the card sent: the request's own check has it for the field named."""
    if field != "next_action":
        return Wanted(on=value.strategy_on if field == "strategy_on" else value.close_on)
    given = value.next_action
    what = given.what.strip() if given is not None else ""
    if given is None or not what:
        raise invalid(NO_WORDS)
    return Wanted(action=NextAction(what, given.due_on, given.owner_id))


def _checked_value(check: CardCheck) -> Wanted:
    if check.field == "next_action" and check.what is not None:
        return Wanted(action=NextAction(check.what, check.due_on, check.owner_id))
    return Wanted(on=check.on)


async def change_of(
    session: AsyncSession,
    settings: Settings,
    board: Board,
    project_id: uuid.UUID,
    field: OnlyField,
    wanted: Wanted,
) -> Change | None:
    """The one change a card's value makes, worked out as a status update's save would make it.
    None: it is the value there now. Raises 422 `update_invalid` in plain words."""
    item = board.listed[project_id]
    project, deal = item.project, item.deal
    if field == "next_action":
        return await _action_change(session, settings, board, project_id, wanted.action)
    if wanted.on is None:
        raise invalid(NO_DAY)
    hubspot: str | None
    if field == "close_date":  # the deal's own: always HubSpot's
        before = iso_day(deal.close_date if deal is not None else None)
        hubspot = load_field_map().deals["close_date"]
    else:
        before = iso_day(deal_values.strategy_on(settings, project, deal))
        hubspot = mapped_to(settings, "strategy_on")
    after = wanted.on.isoformat()
    if before == after:
        return None
    return Change(
        field,
        "hubspot" if hubspot else "contour",
        before,
        after,
        hubspot=hubspot,
        value=Value(on=wanted.on),
    )


async def _action_change(
    session: AsyncSession,
    settings: Settings,
    board: Board,
    project_id: uuid.UUID,
    action: NextAction | None,
) -> Change | None:
    if action is None:
        raise invalid(NO_WORDS)
    names = dict(board.names)
    if action.owner_id is not None:
        found = await team_store.by_ids(session, [action.owner_id])
        if not found:
            raise invalid(NO_OWNER)
        names.update((account.id, account.name) for account in found)
    deal = board.listed[project_id].deal
    last = board.latest.get(project_id)
    if action == action_now(settings, deal, last, names):  # the same isn't a change
        return None
    hubspot = mapped_to(settings, "next_action")
    return Change(
        "next_action",
        "hubspot" if hubspot else "contour",
        deal_values.next_action_now(settings, deal, last),
        action_words(action, names),
        hubspot=hubspot,
    )


def _refused(settings: Settings, board: Board, project_id: uuid.UUID, change: Change) -> str | None:
    """Key projects' own rules for Strategy by kept in Contour HQ, before anything is written."""
    if change.where != "contour" or change.field != "strategy_on":
        return None
    try:
        project_edit.check(settings, board.listed[project_id].project, list_move([change]))
    except Problem as problem:
        return problem.detail or problem.title
    return None


def _field_of(only: Sequence[OnlyField] | None) -> OnlyField:
    if not only:  # the routes send a card's change here only with its field
        raise invalid("Name the field to save.")
    return only[0]


# --- The check -----------------------------------------------------------------------------------


async def check(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    body: StrategyUpdatesPreviewIn,
    *,
    app: FastAPI,
    user_id: uuid.UUID | None,
    runs: bool,
) -> StrategySavePreviewOut:
    """What saving a card's value would change, and where (see the module text). Writes nothing:
    the answer's `card_check` holds what the save writes."""
    field = _field_of(body.only)
    project_id = body.items[0].project_id
    board = await read_board(session, settings, now)
    check_mine(board, [project_id], user_id=user_id, runs=runs)
    if body.value is None:  # the request's own check: it is there
        raise invalid("Send the new value.")
    wanted = _asked(field, body.value)
    row = board.rows.get(project_id)
    update_id = row.id if row is not None else None
    version = row.version if row is not None else 0

    def answer(
        changes: list[StrategySaveChangeOut], problem: str | None, sealed: str | None = None
    ) -> StrategySavePreviewOut:
        item = StrategySavePreviewItemOut(
            project_id=project_id,
            update_id=update_id,
            version=version,
            write_id=None,
            card_check=sealed,
            changes=changes,
            problem=problem,
        )
        return StrategySavePreviewOut(items=[item])

    if row is not None and row.state == "saving" and not stuck(row, now):
        return answer([], SAVING_NOW)
    change = await change_of(session, settings, board, project_id, field, wanted)
    if change is None:
        return answer([], NOTHING_NEW)
    shown = [change_out(change)]
    write_id: uuid.UUID | None = None
    if change.where == "hubspot":
        subject = f"{SUBJECT}:{project_id}:{field}:{uuid.uuid4().hex}"
        checked = await preview_hubspot(
            session, app, settings, board, project_id, subject, [change], PART
        )
        shown = checked.changes
        if checked.problem is not None:
            return answer(shown, checked.problem)
        not_written = [item.reason or PART_NOT_TAKEN for item in shown if not item.written]
        if not_written or checked.write_id is None:
            return answer(shown, not_written[0] if not_written else PART_NOT_TAKEN)
        write_id = checked.write_id
    else:
        refused = _refused(settings, board, project_id, change)
        if refused is not None:
            return answer(shown, refused)
    action = wanted.action
    sealed = card_check.seal(
        CardCheck(
            project_id=project_id,
            field=field,
            meeting_on=board.week.meeting_on,
            version=version,
            by=user_id,
            on=wanted.on,
            what=action.what if action is not None else None,
            due_on=action.due_on if action is not None else None,
            owner_id=action.owner_id if action is not None else None,
            before=card_check.digest(change.before),
            write_id=write_id,
        ),
        settings,
        now,
    )
    log.info(
        "strategy_card_checked",
        extra={"project_id": str(project_id), "field": field, "to_hubspot": write_id is not None},
    )
    return answer(shown, None, sealed)


# --- The save ------------------------------------------------------------------------------------


@dataclass(frozen=True)
class _Back:
    """How the update was before the save, to keep (or put back when HubSpot fails)."""

    state: str
    error: str | None
    updated_at: datetime


def _back_of(row: Update) -> _Back:
    # A save a stopped backend left "saving" is a draft again, as an Edit makes it.
    return _Back("draft" if row.state == "saving" else row.state, row.error, row.updated_at)


async def _held(session: AsyncSession, project_id: uuid.UUID) -> Project | None:
    """The project, held until the caller commits, after the update (a whole save's order)."""
    found: Project | None = await session.get(
        Project, project_id, with_for_update=True, populate_existing=True
    )
    return found


async def _new_row(
    session: AsyncSession, settings: Settings, board: Board, project_id: uuid.UUID, now: datetime
) -> Update | None:
    """The project's update for the meeting, made with code's own draft as an Edit makes it, for
    the saved change's record. None: another save made it first."""
    live = await live_draft(session, settings, board, project_id, now)
    deal = board.listed[project_id].deal
    made = await update_store.add_draft(
        session,
        project_id=project_id,
        meeting_on=board.week.meeting_on,
        owner_id=drafts.owner_of(
            board.standing[project_id], deal.owner_id if deal is not None else None, board.linked
        ),
        code_text=live,
    )
    if not made:
        return None
    return await update_store.locked(session, project_id, board.week.meeting_on)


async def _put_back(
    session: AsyncSession, update_id: uuid.UUID, back: _Back, *, made: bool
) -> None:
    """HubSpot didn't take it: the update is exactly as it was before the save, and one the save
    made for its record is gone again."""
    await session.rollback()  # a failed statement leaves the transaction unusable
    row = await update_store.by_id(session, update_id)
    if row is not None and row.state == "saving":
        if made:
            await update_store.remove(session, update_id)
        else:
            row.state, row.error, row.updated_at = back.state, back.error, back.updated_at
    await session.commit()


async def _record(
    session: AsyncSession,
    settings: Settings,
    row: Update,
    change: Change,
    wanted: Wanted,
    *,
    last: Update | None,
    back: _Back,
    user_id: uuid.UUID | None,
    now: datetime,
) -> Outcome:
    """The saved change's record (see the module text): Strategy by kept in Contour HQ through Key
    projects' own path, the next action as the one that stands, a line in the list's history,
    and the rep's own value for the field on the draft replaced. The update keeps its state, at
    a new version. The caller holds the update and the project. It commits."""
    project_id = row.project_id
    if change.where == "contour" and change.field == "strategy_on":
        project = await session.get(Project, project_id)  # held by the caller
        if project is None:
            await session.rollback()
            return Outcome(False, PART_CHANGED)
        try:  # with its own line in the list's history
            await project_edit.apply(
                session,
                settings,
                project,
                list_move([change]),
                by=user_id,
                now=now,
                via="update",
                update_id=row.id,
            )
        except Problem as problem:  # the project or the field map changed since the check
            await session.rollback()
            return Outcome(False, problem.detail or problem.title)
    else:
        words = change.field == "next_action"  # typed words: no email or phone kept in a line
        before, after = (
            scrub(value, keep_links=True) if words and value else value
            for value in (change.before, change.after)
        )
        project_store.note(
            session,
            project_id,
            change.field,
            before,
            after,
            by=user_id,
            via="update",
            at=now,
            update_id=row.id,
        )
    action = wanted.action
    if change.field == "next_action":
        await keep_action(session, row, action, last=last, now=now)
        if row.next_action is not None and action is not None:  # the draft's own: replaced
            row.next_action, row.next_action_on = action.what, action.due_on
            row.next_action_owner_id = action.owner_id
    else:  # the date is the deal's own now: the draft has no change left for it
        await update_store.drop_field(session, row.id, change.field)
    row.state, row.error = back.state, back.error
    row.version += 1
    row.updated_at = now
    await session.commit()
    log.info(
        "strategy_card_saved",
        extra={"update_id": str(row.id), "field": change.field, "where": change.where},
    )
    return Outcome(True, None, change.where)


async def _save(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    project_id: uuid.UUID,
    field: OnlyField,
    sealed: str,
    *,
    meeting_on: date,
    user_id: uuid.UUID | None,
    now: datetime,
) -> Outcome:
    checked = card_check.unseal(sealed, settings, now)
    if (
        checked is None
        or checked.project_id != project_id
        or checked.field != field
        or checked.by != user_id
        or checked.meeting_on != meeting_on
    ):
        return Outcome(False, PART_CHECK_FIRST)
    row = await update_store.locked(session, project_id, meeting_on)
    if (row.version if row is not None else 0) != checked.version:
        await session.rollback()
        return Outcome(False, PART_CHANGED)  # changed since, or saved once already
    if row is not None and row.state == "saving" and not stuck(row, now):
        await session.rollback()
        return Outcome(False, SAVING_NOW)
    await _held(session, project_id)
    board = await read_board(session, settings, now)  # read again, with both held
    if project_id not in board.standing:
        await session.rollback()
        return Outcome(False, PART_CHANGED)
    wanted = _checked_value(checked)
    try:
        change = await change_of(session, settings, board, project_id, field, wanted)
    except Problem as problem:  # the next action's owner left the team since
        await session.rollback()
        return Outcome(False, problem.detail or problem.title)
    if change is None:
        await session.rollback()
        return Outcome(False, NOTHING_NEW)
    if (change.where == "hubspot") != (checked.write_id is not None):
        await session.rollback()  # the field map moved the field since the check
        return Outcome(False, PART_CHECK_FIRST)
    if change.where == "contour":
        if card_check.digest(change.before) != checked.before:
            await session.rollback()
            return Outcome(False, PART_MOVED.format(named=change.label))
        refused = _refused(settings, board, project_id, change)
        if refused is not None:
            await session.rollback()
            return Outcome(False, refused)
        if row is None:
            row = await _new_row(session, settings, board, project_id, now)
            if row is None:
                await session.rollback()
                return Outcome(False, PART_CHANGED)
        return await _record(
            session,
            settings,
            row,
            change,
            wanted,
            last=board.latest.get(project_id),
            back=_back_of(row),
            user_id=user_id,
            now=now,
        )
    return await _save_to_hubspot(
        session, app, settings, board, row, change, wanted, checked, user_id=user_id, now=now
    )


async def _save_to_hubspot(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    board: Board,
    row: Update | None,
    change: Change,
    wanted: Wanted,
    checked: CardCheck,
    *,
    user_id: uuid.UUID | None,
    now: datetime,
) -> Outcome:
    """The HubSpot part of a card's save: the update is "saving" while HubSpot answers, and no
    connection waits. Called with the update (if any) and the project held."""
    project_id, meeting_on = checked.project_id, checked.meeting_on
    if not hubspot_ready(app, settings):
        await session.rollback()
        return Outcome(False, PART.off)
    preview = await session.get(HubSpotWrite, checked.write_id) if checked.write_id else None
    if (
        preview is None
        or preview.app != APP
        or not preview.subject.startswith(f"{SUBJECT}:{project_id}:{change.field}:")
    ):
        await session.rollback()
        return Outcome(False, PART.check_first)
    write_id = preview.id
    made = row is None
    if row is None:
        row = await _new_row(session, settings, board, project_id, now)
        if row is None:
            await session.rollback()
            return Outcome(False, PART_CHANGED)
    update_id, back = row.id, _back_of(row)
    row.state, row.updated_at = "saving", now
    await session.commit()
    tried = await apply_hubspot(session, app, settings, write_id, PART)
    if tried.write is None:
        await _put_back(session, update_id, back, made=made)
        return Outcome(False, tried.problem or PART.not_taken)
    row = await update_store.locked(session, project_id, meeting_on)
    if row is None or row.id != update_id:  # can't be: it was "saving" all along
        await session.rollback()
        log.warning("strategy_card_saved_unrecorded", extra={"project_id": str(project_id)})
        return Outcome(True, None, "hubspot")
    await _held(session, project_id)
    last = (await update_store.latest_saved(session, [project_id])).get(project_id)
    return await _record(
        session, settings, row, change, wanted, last=last, back=back, user_id=user_id, now=now
    )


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
    """Saves a card's checked change (see the module text) and gives the project's status update
    card back, with where it went."""
    field = _field_of(body.only)
    pick = body.items[0]
    board = await read_board(session, settings, now)
    check_mine(board, [pick.project_id], user_id=user_id, runs=runs)
    meeting_on = board.week.meeting_on
    await session.commit()
    outcome = await _save(
        session,
        app,
        settings,
        pick.project_id,
        field,
        pick.card_check or "",
        meeting_on=meeting_on,
        user_id=user_id,
        now=now,
    )
    fresh = await read_board(session, settings, now)
    if pick.project_id not in fresh.standing:  # taken off the list since: its card from before
        board.rows.update(await update_store.of_meeting(session, [pick.project_id], meeting_on))
        board.latest.update(await update_store.latest_saved(session, [pick.project_id]))
        fresh = board
    shown = await card(
        session,
        settings,
        fresh,
        pick.project_id,
        user_id=user_id,
        runs=runs,
        can_write=True,
        now=now,
    )
    result = StrategySaveResultOut(
        project_id=pick.project_id,
        saved=outcome.saved,
        problem=outcome.problem,
        card=shown,
        where=outcome.where,
    )
    return StrategySaveOut(items=[result])
