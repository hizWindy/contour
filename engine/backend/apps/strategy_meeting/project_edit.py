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
- **The suggested first list** (choice 9): open deals of the rule's value or more that aren't on
  the list, the biggest first. Rules only, no AI.
- **A group kept in HubSpot** (Part 6): while the field map keeps the group in HubSpot, each
  project follows the group the copy has after each HubSpot copy (`follow_hubspot`), with a line
  in the history. A move from BD to CR, made here, by a status update or in HubSpot, starts the
  project's handover note (`moves.moved`).

No change here writes to HubSpot.
"""

import logging
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Final

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import deal_store, fields, moves, project_store
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.fields import LABELS, TabField
from apps.strategy_meeting.now import read_standing, read_week
from apps.strategy_meeting.project_list import Person, project_not_found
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
    session: AsyncSession, body: StrategyProjectAddIn, *, by: uuid.UUID | None, now: datetime
) -> StrategyProjectStateOut:
    """Adds one deal to the list ("Add to Key projects")."""
    found = await deal_store.open_deal(session, body.hubspot_deal_id)
    if found is None:
        raise deal_not_found()
    if found.taken_off_at is None and await project_store.by_deal(session, body.hubspot_deal_id):
        raise already_on_list()
    if await project_store.count_on_list(session) >= LIST_MAX:
        raise list_full()
    try:
        project = await _put_on(session, found, body.group, body.focus, by=by, via="hand", now=now)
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
    try:
        project = await _to_change(session, settings, now, project_id, body.version, person)
        group: GroupKey = (
            body.group
            if "group" in sent and body.group
            else ("cr" if project.group_key == "cr" else "bd")
        )
        focus = bool(body.focus) if "focus" in sent else project.focus
        if group == "cr" and "focus" in sent and focus:
            raise focus_bd_only()
        focus = focus and group == "bd"  # a move to CR ends Focus follow-up
        rating = body.rating if "rating" in sent else project.rating
        strategy_on = body.strategy_on if "strategy_on" in sent else project.strategy_on
        by, at = person.user_id, now
        changed = False
        before = project.group_key
        if group != project.group_key:
            project_store.note(
                session, project.id, "group", project.group_key, group, by=by, via="hand", at=at
            )
            project.group_key, changed = group, True
        if focus != project.focus:
            project_store.note(
                session,
                project.id,
                "focus",
                _flag(project.focus),
                _flag(focus),
                by=by,
                via="hand",
                at=at,
            )
            project.focus, changed = focus, True
        if rating != project.rating:
            project_store.note(
                session,
                project.id,
                "rating",
                _number(project.rating),
                _number(rating),
                by=by,
                via="hand",
                at=at,
            )
            project.rating, changed = rating, True
        if strategy_on != project.strategy_on:
            project_store.note(
                session,
                project.id,
                "strategy_on",
                _day(project.strategy_on),
                _day(strategy_on),
                by=by,
                via="hand",
                at=at,
            )
            project.strategy_on, changed = strategy_on, True
        if not changed:
            unchanged = state_of(project)
            await session.rollback()  # lets the row go
            return unchanged
        project.version += 1
        project.updated_at = now
        await moves.moved(
            session, project.id, before=before, after=group, by=by, via="hand", now=at
        )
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
) -> StrategyProjectStateOut:
    """Takes a project off the list. The row stays, with its updates, copies and history, and
    adding the deal again brings it back."""
    try:
        project = await _to_change(session, settings, now, project_id, version, person)
        project.removed_at, project.removed_by = now, person.user_id
        project.version += 1
        project.updated_at = now
        project_store.note(
            session,
            project.id,
            "taken_off",
            project.group_key,
            None,
            by=person.user_id,
            via="hand",
            at=now,
        )
        await session.commit()
    except BaseException:
        await session.rollback()
        raise
    log.info("key_project_taken_off", extra={"project_id": str(project.id)})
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
