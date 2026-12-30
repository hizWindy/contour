"""Changes to the key projects list (PLAN-V38 T2-1, choices 8 and 9): add a deal, set the first
list up, move a project and take it off. Each change adds a line to the list's history, with who,
when and from where.

- **Only the Run tick adds** (the routes say so). A deal must be open in Contour HQ's copy of
  HubSpot. Its group is the person's pick, else a guess from its pipeline (`rules.py`, TBC). A
  deal taken off before comes back as the same row, with its history.
- **A move or a take off** is the Run tick's on any project, and a rep's on their own (choice 3's
  owners, `now.read_standing`). A Viewer changes nothing. A move sends the version it saw: a
  change made since is a 409, never written over. Moving a project to CR ends Focus follow-up,
  which is for BD only. A field the field map keeps in HubSpot is changed there, or with a status
  update (Part 3), not here.
- **One path** (`apply`): a status update's save moves a project or takes it off through the same
  rules and history as Key projects' Move and Take off, its lines saying they came from the
  update (`via` update, with the update's id).
- **The suggested first list** (choice 9): open deals of the rule's value or more that aren't on
  the list, the biggest first. Rules only, no AI.
- **The monthly check** (Part 6, `list_check.py`) adds and takes off through these same changes,
  with its own name in the history ("the monthly check"), and its Undo puts a project it took off
  back as it was (`put_back`).
- **Undo of "Take it off the list"** (PLAN-V40 T6-7, `restore`) puts the same row back the same
  way, for the same people as Take off, and counts a project already back on the list as done.
- **A group kept in HubSpot** (Part 6): while the field map keeps the group in HubSpot, each
  project follows the group the copy has after each HubSpot copy (`follow_hubspot`), with a line
  in the history. A move from BD to CR starts the project's handover note (`moves.moved`) from
  two places only: the one path (`apply`: Key projects' Move and a status update's save) and
  `follow_hubspot`. A field kept in HubSpot never moves through `apply`, so a move starts it once.

No change here writes to HubSpot.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Final, Literal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import deal_store, fields, moves, project_store
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.fields import LABELS, TabField
from apps.strategy_meeting.now import owners_of, read_standing, read_week
from apps.strategy_meeting.project_list import Person, project_not_found
from apps.strategy_meeting.project_store import OnList
from apps.strategy_meeting.rules import GroupKey, cents_of, group_in, group_of_pipeline
from apps.strategy_meeting.schemas import (
    StrategyDealOut,
    StrategyDealsOut,
    StrategyProjectAddIn,
    StrategyProjectMoveIn,
    StrategyProjectStateOut,
    StrategySetUpIn,
    StrategySetUpOut,
    StrategySuggestedOut,
)
from apps.strategy_meeting.tables import Project
from core.api.errors import Problem
from core.config import Settings

log = logging.getLogger(__name__)

LIST_MAX: Final = 200  # projects on the list at once (TBC): far above a weekly meeting's
SUGGEST_MAX: Final = 100
FIND_MAX: Final = 20


# --- Words for errors (plain words: never a setting's name) ---------------------------------------


def deal_not_found() -> Problem:
    return Problem(
        404,
        "Deal not found",
        "That deal isn't open in Contour HQ's copy of HubSpot. Sync with HubSpot, then try again.",
        code="deal_not_found",
    )


def already_on_list() -> Problem:
    return Problem(
        409,
        "Already on the list",
        "That deal is on the key projects list already.",
        code="already_on_list",
    )


def list_full() -> Problem:
    return Problem(
        409,
        "The list is full",
        f"The key projects list holds {LIST_MAX} projects at most. Take some off first.",
        code="list_full",
    )


def project_changed() -> Problem:
    return Problem(
        409,
        "Changed by someone else",
        "Someone changed this project since you opened it. Open it again to see the change.",
        code="project_changed",
    )


def not_your_project() -> Problem:
    return Problem(
        403,
        "Not your project",
        "You can change only your own key projects. A person with the Run tick can change any.",
        code="not_your_project",
    )


def focus_bd_only() -> Problem:
    return Problem(
        422,
        "Focus follow-up is for BD",
        "Only a Business development project can be a Focus follow-up project.",
        code="focus_bd_only",
    )


def field_in_hubspot(field: TabField) -> Problem:
    return Problem(
        409,
        "Kept in HubSpot",
        f"The {LABELS[field]} is kept in HubSpot now. Change it in HubSpot, or with your status "
        "update.",
        code="field_in_hubspot",
    )


# --- The state after a change --------------------------------------------------------------------


def state_of(project: Project) -> StrategyProjectStateOut:
    return StrategyProjectStateOut(
        id=project.id,
        hubspot_deal_id=project.hubspot_deal_id,
        deal_name=project.deal_name,
        company_name=project.company_name,
        group="cr" if project.group_key == "cr" else "bd",
        focus=project.focus,
        rating=project.rating,
        strategy_on=project.strategy_on,
        on_list=project.removed_at is None,
        version=project.version,
    )


def _flag(value: bool) -> str:
    return "true" if value else "false"


def _day(value: date | None) -> str | None:
    return value.isoformat() if value is not None else None


def _number(value: int | None) -> str | None:
    return str(value) if value is not None else None


# --- Add -----------------------------------------------------------------------------------------


async def _put_on(
    session: AsyncSession,
    found: deal_store.OpenDeal,
    group: GroupKey | None,
    focus: bool,
    *,
    by: uuid.UUID | None,
    via: str,
    now: datetime,
) -> Project:
    """Puts an open deal on the list: a new row, or the same row back. The caller checks that it
    isn't on the list, and commits."""
    chosen: GroupKey = group or group_of_pipeline(found.deal.pipeline)
    if focus and chosen != "bd":
        raise focus_bd_only()
    deal_name, company_name = project_store.names_of(found.deal.name, found.company_name)
    project = await project_store.by_deal(session, found.deal.hubspot_deal_id, lock=True)
    if project is None:
        project = Project(
            hubspot_deal_id=found.deal.hubspot_deal_id,
            deal_name=deal_name,
            company_name=company_name,
            group_key=chosen,
            focus=focus,
            added_by=by,
            added_at=now,
            created_at=now,
            updated_at=now,
        )
        session.add(project)
        await session.flush()
    elif project.removed_at is not None:
        project.removed_at = None
        project.removed_by = None
        project.group_key = chosen
        project.focus = focus
        project.deal_name, project.company_name = deal_name, company_name
        project.added_by, project.added_at = by, now
        project.version += 1
        project.updated_at = now
    else:
        raise already_on_list()
    project_store.note(session, project.id, "added", None, chosen, by=by, via=via, at=now)
    return project


async def add(
    session: AsyncSession,
    body: StrategyProjectAddIn,
    *,
    by: uuid.UUID | None,
    now: datetime,
    via: str = "hand",
) -> StrategyProjectStateOut:
    """Adds one deal to the list ("Add to Key projects", or the monthly check's Add)."""
    found = await deal_store.open_deal(session, body.hubspot_deal_id)
    if found is None:
        raise deal_not_found()
    if found.taken_off_at is None and await project_store.by_deal(session, body.hubspot_deal_id):
        raise already_on_list()
    if await project_store.count_on_list(session) >= LIST_MAX:
        raise list_full()
    try:
        project = await _put_on(session, found, body.group, body.focus, by=by, via=via, now=now)
        await session.commit()
    except IntegrityError as error:  # another click added it first
        await session.rollback()
        raise already_on_list() from error
    log.info("key_project_added", extra={"project_id": str(project.id)})
    return state_of(project)


async def set_up(
    session: AsyncSession, body: StrategySetUpIn, *, by: uuid.UUID | None, now: datetime
) -> StrategySetUpOut:
    """Puts the picked deals on the list ("Set up Key projects"), all at once. A deal on the list
    already is counted and left; one that isn't open in the copy is named back."""
    picked = {item.hubspot_deal_id: item for item in body.deals}
    found: list[tuple[deal_store.OpenDeal, StrategyProjectAddIn]] = []
    missing: list[str] = []
    already = 0
    for deal_id, item in picked.items():
        open_deal = await deal_store.open_deal(session, deal_id)
        if open_deal is None:
            missing.append(deal_id)
        elif open_deal.taken_off_at is None and await project_store.by_deal(session, deal_id):
            already += 1
        else:
            found.append((open_deal, item))
    if await project_store.count_on_list(session) + len(found) > LIST_MAX:
        raise list_full()
    try:
        for open_deal, item in found:
            await _put_on(session, open_deal, item.group, item.focus, by=by, via="set_up", now=now)
        await session.commit()
    except IntegrityError as error:  # another click added one of them first
        await session.rollback()
        raise already_on_list() from error
    log.info("key_projects_set_up", extra={"added": len(found), "already": already})
    return StrategySetUpOut(added=len(found), already=already, not_found=missing)


# --- Move and take off ---------------------------------------------------------------------------


async def _to_change(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    project_id: uuid.UUID,
    version: int,
    person: Person,
) -> Project:
    """The project, held for the change, once the person may change it and it is as they saw."""
    project = await project_store.by_id(session, project_id, lock=True)
    if project is None or project.removed_at is not None:
        raise project_not_found()
    if not person.runs:
        week = await read_week(session, settings, now)
        owners = {
            item.project_id: item.owners for item in await read_standing(session, settings, week)
        }
        if person.read_only or person.user_id not in owners.get(project.id, frozenset()):
            raise not_your_project()
    if version != project.version:
        raise project_changed()
    return project


_MOVED_FIELDS: Final[dict[str, TabField]] = {
    "group": "group",
    "focus": "focus",
    "rating": "rating",
    "strategy_on": "strategy_date",
}
MoveField = Literal["group", "focus", "rating", "strategy_on"]
_MOVE_FIELDS: Final[tuple[MoveField, ...]] = ("group", "focus", "rating", "strategy_on")


@dataclass(frozen=True)
class Move:
    """A change to a project's place on the list, from Key projects or a status update. Only the
    fields in `given` change, and one given as None is emptied (a rating or a strategy date).
    `take_off`: it leaves the list."""

    given: frozenset[MoveField] = frozenset()
    group: GroupKey | None = None
    focus: bool | None = None
    rating: int | None = None
    strategy_on: date | None = None
    take_off: bool = False


@dataclass(frozen=True)
class _After:
    group: GroupKey
    focus: bool
    rating: int | None
    strategy_on: date | None


def _after(settings: Settings, project: Project, wanted: Move) -> _After:
    """The project as the move leaves it, by the list's rules (see the module text)."""
    for name in wanted.given:
        if fields.place(settings, _MOVED_FIELDS[name]).hubspot is not None:
            raise field_in_hubspot(_MOVED_FIELDS[name])
    group: GroupKey = (
        wanted.group
        if "group" in wanted.given and wanted.group
        else ("cr" if project.group_key == "cr" else "bd")
    )
    focus = bool(wanted.focus) if "focus" in wanted.given else project.focus
    if group == "cr" and "focus" in wanted.given and focus:
        raise focus_bd_only()
    return _After(
        group=group,
        focus=focus and group == "bd",  # a move to CR ends Focus follow-up
        rating=wanted.rating if "rating" in wanted.given else project.rating,
        strategy_on=wanted.strategy_on if "strategy_on" in wanted.given else project.strategy_on,
    )


def check(settings: Settings, project: Project, wanted: Move) -> None:
    """Whether the list's rules allow the move, before anything is written. Raises as `apply`
    does."""
    _after(settings, project, wanted)


async def apply(
    session: AsyncSession,
    settings: Settings,
    project: Project,
    wanted: Move,
    *,
    by: uuid.UUID | None,
    now: datetime,
    via: str = "hand",
    update_id: uuid.UUID | None = None,
) -> bool:
    """The one path for a move or a take off: Key projects' Move and Take off, a status
    update's save (`via` update, with its `update_id`) and the monthly check's drop (`via`
    list_check, T6-3). Changes the held project's row, with a line in the list's history for each
    change. A move from BD to CR starts the project's handover note in this same transaction
    (`moves.moved`, Part 6). Raises 409 `field_in_hubspot` for a field the field map keeps in
    HubSpot, and 422 `focus_bd_only` for Focus follow-up on a CR project, before anything is
    written. Returns whether anything changed: then the version moves once. The caller holds the
    row and commits."""
    after = _after(settings, project, wanted)
    group_before = project.group_key

    def note(field: str, before: str | None, to: str | None) -> None:
        project_store.note(
            session, project.id, field, before, to, by=by, via=via, at=now, update_id=update_id
        )

    changed = False
    if after.group != project.group_key:
        note("group", project.group_key, after.group)
        project.group_key, changed = after.group, True
    if after.focus != project.focus:
        note("focus", _flag(project.focus), _flag(after.focus))
        project.focus, changed = after.focus, True
    if after.rating != project.rating:
        note("rating", _number(project.rating), _number(after.rating))
        project.rating, changed = after.rating, True
    if after.strategy_on != project.strategy_on:
        note("strategy_on", _day(project.strategy_on), _day(after.strategy_on))
        project.strategy_on, changed = after.strategy_on, True
    if wanted.take_off and project.removed_at is None:
        note("taken_off", project.group_key, None)
        project.removed_at, project.removed_by, changed = now, by, True
    if changed:
        project.version += 1
        project.updated_at = now
    await moves.moved(
        session, project.id, before=group_before, after=project.group_key, by=by, via=via, now=now
    )
    return changed


async def move(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    project_id: uuid.UUID,
    body: StrategyProjectMoveIn,
    person: Person,
) -> StrategyProjectStateOut:
    """Moves a project: its group, Focus follow-up, rating or strategy date (see the module
    text). Only what is sent changes; nothing changed adds no history and keeps the version."""
    sent = body.model_fields_set - {"version"}
    for name in sent:
        if fields.place(settings, _MOVED_FIELDS[name]).hubspot is not None:
            raise field_in_hubspot(_MOVED_FIELDS[name])
    wanted = Move(
        given=frozenset(name for name in _MOVE_FIELDS if name in sent),
        group=body.group,
        focus=body.focus,
        rating=body.rating,
        strategy_on=body.strategy_on,
    )
    try:
        project = await _to_change(session, settings, now, project_id, body.version, person)
        if not await apply(session, settings, project, wanted, by=person.user_id, now=now):
            unchanged = state_of(project)
            await session.rollback()  # lets the row go
            return unchanged
        await session.commit()
        log.info("key_project_moved", extra={"project_id": str(project.id)})
        return state_of(project)
    except BaseException:
        await session.rollback()
        raise


async def take_off(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    project_id: uuid.UUID,
    version: int,
    person: Person,
    *,
    via: str = "hand",
) -> StrategyProjectStateOut:
    """Takes a project off the list. The row stays, with its updates, copies and history, and
    adding the deal again brings it back."""
    try:
        project = await _to_change(session, settings, now, project_id, version, person)
        await apply(
            session, settings, project, Move(take_off=True), by=person.user_id, now=now, via=via
        )
        await session.commit()
    except BaseException:
        await session.rollback()
        raise
    log.info("key_project_taken_off", extra={"project_id": str(project.id)})
    return state_of(project)


async def _back_on(
    session: AsyncSession, project: Project, *, by: uuid.UUID | None, via: str, now: datetime
) -> None:
    """Puts the held project back on the list as it was, with a line in the history. Its group,
    Focus follow-up, rating, strategy date, who added it and when stay as they are. The caller has
    checked who may and the version, and commits."""
    if await project_store.count_on_list(session) >= LIST_MAX:
        raise list_full()
    project.removed_at, project.removed_by = None, None
    project.version += 1
    project.updated_at = now
    project_store.note(
        session, project.id, "added", None, project.group_key, by=by, via=via, at=now
    )


async def put_back(
    session: AsyncSession,
    now: datetime,
    project_id: uuid.UUID,
    version: int,
    person: Person,
    *,
    via: str,
) -> StrategyProjectStateOut:
    """Puts a project that was taken off back on the list as it was: its group, Focus follow-up,
    rating and strategy date (the monthly check's Undo). Its deal may have closed since, so it
    needn't be open. The Run tick's only."""
    try:
        project = await project_store.by_id(session, project_id, lock=True)
        if project is None:
            raise project_not_found()
        if not person.runs or person.read_only:
            raise not_your_project()
        if project.removed_at is None:
            raise already_on_list()
        if version != project.version:
            raise project_changed()
        await _back_on(session, project, by=person.user_id, via=via, now=now)
        await session.commit()
    except BaseException:
        await session.rollback()
        raise
    log.info("key_project_put_back", extra={"project_id": str(project.id)})
    return state_of(project)


async def restore(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    project_id: uuid.UUID,
    version: int,
    person: Person,
) -> StrategyProjectStateOut:
    """Undo of "Take it off the list" (PLAN-V40 T6-7): the same row back on the list, as
    `put_back` does, with who added it and when kept. Its deal needn't be open in the copy any
    more. The same people as Take off: the Run tick on any project, a rep on their own (its
    owners as for a project on the list, `now.owners_of`), never a Viewer. A project on the list
    already (this Undo pressed twice, or someone added it back) is done: it comes back as it is,
    with no new line in the history."""
    try:
        project = await project_store.by_id(session, project_id, lock=True)
        if project is None:
            raise project_not_found()
        if person.read_only:
            raise not_your_project()
        if project.removed_at is None:
            done = state_of(project)
            await session.rollback()  # lets the row go
            return done
        if not person.runs:
            found = (await project_store.listed_by_ids(session, [project.id])).get(project.id)
            owned = await owners_of(
                session, settings, [OnList(project, found.deal if found is not None else None)]
            )
            if person.user_id not in owned.get(project.id, frozenset()):
                raise not_your_project()
        if version != project.version:
            raise project_changed()
        await _back_on(session, project, by=person.user_id, via="hand", now=now)
        await session.commit()
    except BaseException:
        await session.rollback()
        raise
    log.info("key_project_restored", extra={"project_id": str(project.id)})
    return state_of(project)


async def follow_hubspot(session: AsyncSession, settings: Settings, now: datetime) -> int:
    """While the group is a HubSpot field, each project on the list takes the group the copy has
    (a move made in HubSpot, or by a status update saved there): a line in the history (via
    HubSpot), a new version, and Focus follow-up ended on a move to CR. A move from BD to CR starts
    its handover note. The caller commits. How many moved."""
    spot = fields.place(settings, "group")
    if spot.hubspot is None:
        return 0
    count = 0
    for item in await project_store.on_list(session):
        found = group_in(fields.copy_value(item.deal, spot.hubspot)) if item.deal else None
        if found is None or found == item.project.group_key:
            continue
        project = await project_store.by_id(session, item.project.id, lock=True)
        if project is None or project.removed_at is not None or project.group_key == found:
            continue
        before = project.group_key
        project_store.note(
            session, project.id, "group", before, found, by=None, via="hubspot", at=now
        )
        project.group_key = found
        if found == "cr" and project.focus:
            project_store.note(
                session, project.id, "focus", "true", "false", by=None, via="hubspot", at=now
            )
            project.focus = False
        project.version += 1
        project.updated_at = now
        await moves.moved(
            session, project.id, before=before, after=found, by=None, via="hubspot", now=now
        )
        count += 1
    return count


# --- The deals to pick from ----------------------------------------------------------------------


def _deal_out(found: deal_store.OpenDeal) -> StrategyDealOut:
    deal = found.deal
    return StrategyDealOut(
        hubspot_deal_id=deal.hubspot_deal_id,
        deal_name=deal.name,
        company_name=found.company_name,
        amount_cents=cents_of(deal.amount_aud),
        close_on=deal.close_date,
        pipeline=deal.pipeline,
        stage=deal.stage,
        owner=deal.owner,
        group=group_of_pipeline(deal.pipeline),
        taken_off_on=today_of(found.taken_off_at) if found.taken_off_at is not None else None,
    )


async def suggested(session: AsyncSession, settings: Settings) -> StrategySuggestedOut:
    """The suggested first list (choice 9)."""
    least: Decimal = settings.strategy_meeting_min_value_aud
    found = await deal_store.not_listed(session, most=SUGGEST_MAX + 1, min_amount=least)
    return StrategySuggestedOut(
        min_value_cents=cents_of(least) or 0,
        deals=[_deal_out(item) for item in found[:SUGGEST_MAX]],
        more=len(found) > SUGGEST_MAX,
    )


async def find(session: AsyncSession, text: str | None) -> StrategyDealsOut:
    """Open deals that aren't on the list, by the deal's or the company's name ("Add to Key
    projects"). No text: the biggest."""
    found = await deal_store.not_listed(session, most=FIND_MAX, text=text)
    return StrategyDealsOut(deals=[_deal_out(item) for item in found])
