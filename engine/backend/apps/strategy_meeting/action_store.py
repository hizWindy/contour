"""The actions' table (`strategy_meeting.actions`). Part 1 reads a person's own for the Now tile
and Today; Part 5 adds the Actions page's reads, the tick and its Undo, the task check, and
"Looks done" (PLAN-V38 choice 29). PLAN-V40 Part 6 adds one project's actions, for its panel
(`of_project`, `count_of_project`), and the Actions page's search (`found_by`).

Every status change is made only from the status it was read in (`change_status`), so two
clicks at once change it once. Lane M makes the actions and sets their HubSpot task when the
minutes are sent (Part 4); nothing here makes one.
"""

import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Final, cast

from sqlalchemy import ColumnElement, Select, and_, func, or_, select, update
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from apps.strategy_meeting.action_rules import ActionFacts, Judged, Status, minutes_went
from apps.strategy_meeting.cycle import MELBOURNE
from apps.strategy_meeting.tables import Action, Meeting, Project
from core.auth.models import User
from core.hubspot.models import HubSpotCompany, HubSpotDeal

# The most open actions, and the most done or closed ones, one page read holds (TBC: about two
# years of weekly meetings each). The tiles and tabs count inside them.
OPEN_READ: Final = 2_000
DONE_READ: Final = 2_000
TASKS_READ: Final = 1_000  # the most open actions' tasks one check reads (as the core's read)
# The most actions one project's panel reads (TBC: far above ten years of weekly meetings).
PROJECT_READ: Final = 500


@dataclass(frozen=True)
class Late:
    """A person's late actions: how many, and the oldest one's due day."""

    count: int
    oldest_due: date | None


async def due_between(session: AsyncSession, owner_id: uuid.UUID, first: date, last: date) -> int:
    """How many of the person's open actions are due from `first` to `last`, both included."""
    found = await session.scalar(
        select(func.count())
        .select_from(Action)
        .where(
            Action.owner_id == owner_id,
            Action.status == "open",
            Action.due_on >= first,
            Action.due_on <= last,
        )
    )
    return int(found or 0)


async def late(session: AsyncSession, owner_id: uuid.UUID, today: date) -> Late:
    """The person's open actions due before `today`."""
    row = (
        await session.execute(
            select(func.count(), func.min(Action.due_on)).where(
                Action.owner_id == owner_id, Action.status == "open", Action.due_on < today
            )
        )
    ).one()
    return Late(count=int(row[0] or 0), oldest_due=row[1])


# --- The page's reads (Part 5) -------------------------------------------------------------------


def shows_proof() -> ColumnElement[bool]:
    """An open action whose "Looks done" shows: found, and Not yet wasn't pressed since."""
    return and_(
        Action.status == "open",
        Action.looks_done.is_not(None),
        or_(
            Action.looks_done_dismissed_at.is_(None),
            Action.looks_done_dismissed_at < Action.looks_done_at,
        ),
    )


def deal_of() -> ColumnElement[Any]:
    """An action's deal: its own, else its project's. Needs the project joined."""
    return func.coalesce(Action.hubspot_deal_id, Project.hubspot_deal_id)


@dataclass(frozen=True)
class Fact:
    """What the tiles, the tabs and the rules read of one action."""

    id: uuid.UUID
    meeting_on: date
    deal_id: str | None  # its deal's HubSpot id, which stands for its project
    owner_id: uuid.UUID | None
    status: Status
    due_on: date
    done_at: datetime | None
    made_at: datetime
    replaced_by_id: uuid.UUID | None
    shows_proof: bool

    @property
    def done_on(self) -> date | None:
        return self.done_at.astimezone(MELBOURNE).date() if self.done_at is not None else None

    def rules(self) -> ActionFacts:
        return ActionFacts(
            id=self.id,
            project=self.deal_id,
            owner_id=self.owner_id,
            meeting_on=self.meeting_on,
            made_at=self.made_at,
            status=self.status,
            due_on=self.due_on,
            replaced_by_id=self.replaced_by_id,
        )

    def judged(self) -> Judged:
        return Judged(self.meeting_on, self.status, self.due_on, self.done_on)


def _facts() -> Select[Any]:
    """What `Fact` reads of each action, with its meeting's day and its deal."""
    return (
        select(
            Action.id,
            Meeting.meeting_on,
            deal_of(),
            Action.owner_id,
            Action.status,
            Action.due_on,
            Action.done_at,
            Action.created_at,
            Action.replaced_by_id,
            shows_proof(),
        )
        .join(Meeting, Meeting.id == Action.meeting_id)
        .outerjoin(Project, Project.id == Action.project_id)
    )


def _fact(row: Sequence[Any]) -> Fact:
    return Fact(
        id=row[0],
        meeting_on=row[1],
        deal_id=row[2],
        owner_id=row[3],
        status=cast(Status, row[4]),
        due_on=row[5],
        done_at=row[6],
        made_at=row[7],
        replaced_by_id=row[8],
        shows_proof=bool(row[9]),
    )


async def facts(session: AsyncSession) -> list[Fact]:
    """Every open action, and the newest done or closed ones (`OPEN_READ`, `DONE_READ`)."""
    base = _facts()
    found: list[Fact] = []
    for query in (
        base.where(Action.status == "open").order_by(Action.due_on, Action.id).limit(OPEN_READ),
        base.where(Action.status != "open")
        .order_by(Action.done_at.desc(), Action.id)
        .limit(DONE_READ),
    ):
        found += [_fact(row) for row in (await session.execute(query)).all()]
    return found


# --- One project's actions (PLAN-V40 T6-2) -------------------------------------------------------


async def of_project(session: AsyncSession, project_id: uuid.UUID) -> list[Fact]:
    """One project's actions from every meeting, whether it is on the list or was taken off.
    `PROJECT_READ` at most: the open ones first, then the newest."""
    rows = await session.execute(
        _facts()
        .where(Action.project_id == project_id)
        .order_by(Action.status != "open", Action.created_at.desc(), Action.id)
        .limit(PROJECT_READ)
    )
    return [_fact(row) for row in rows.all()]


async def count_of_project(session: AsyncSession, project_id: uuid.UUID) -> int:
    """How many actions a project has, from every meeting: its panel's "Actions 2"."""
    found = await session.scalar(
        select(func.count()).select_from(Action).where(Action.project_id == project_id)
    )
    return min(int(found or 0), PROJECT_READ)


@dataclass(frozen=True)
class Row:
    """One action as its row shows it, with its deal, company and people by name."""

    action: Action
    meeting_on: date
    deal_name: str | None
    company_id: str | None
    company_name: str | None
    owner_name: str | None
    done_by_name: str | None
    minutes_sent: bool = False  # its minutes went with it in them (`minutes_went`)


async def rows(session: AsyncSession, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, Row]:
    """These actions, by id, as their rows show them. One that isn't there is left out."""
    wanted = list(dict.fromkeys(ids))
    if not wanted:
        return {}
    owner = aliased(User)
    done_by = aliased(User)
    query = (
        select(
            Action,
            Meeting.meeting_on,
            Meeting.minutes_sent_at,
            func.coalesce(HubSpotDeal.name, Project.deal_name),
            HubSpotDeal.hubspot_company_id,
            func.coalesce(HubSpotCompany.name, Project.company_name),
            owner.name,
            done_by.name,
        )
        .join(Meeting, Meeting.id == Action.meeting_id)
        .outerjoin(Project, Project.id == Action.project_id)
        .outerjoin(HubSpotDeal, HubSpotDeal.hubspot_deal_id == deal_of())
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
        .outerjoin(owner, owner.id == Action.owner_id)
        .outerjoin(done_by, done_by.id == Action.done_by)
        .where(Action.id.in_(wanted))
        .execution_options(populate_existing=True)
    )
    found: dict[uuid.UUID, Row] = {}
    for action, meeting_on, sent_at, deal_name, company_id, company_name, owner_name, by_name in (
        await session.execute(query)
    ).all():
        found[action.id] = Row(
            action=action,
            meeting_on=meeting_on,
            minutes_sent=minutes_went(action.created_at, sent_at),
            deal_name=deal_name,
            company_id=company_id,
            company_name=company_name,
            owner_name=owner_name,
            done_by_name=by_name,
        )
    return found


# --- The page's search (PLAN-V40 T6-4) -----------------------------------------------------------


def search_words(text: str | None) -> list[str]:
    """A search, as the words to look for: "  Jo   northwind " is ["Jo", "northwind"]."""
    return (text or "").split()


async def found_by(
    session: AsyncSession, ids: Iterable[uuid.UUID], words: Sequence[str]
) -> set[uuid.UUID]:
    """Of these actions, the ones a search finds: each word is in the action's own words, its
    project's name, its company's name or its owner's name, as its row shows them (`rows`).
    Capitals don't matter, and a % or an _ is looked for as it is."""
    wanted = list(dict.fromkeys(ids))
    if not wanted or not words:
        return set()
    owner = aliased(User)
    deal_name = func.coalesce(HubSpotDeal.name, Project.deal_name)
    company_name = func.coalesce(HubSpotCompany.name, Project.company_name)
    query = (
        select(Action.id)
        .outerjoin(Project, Project.id == Action.project_id)
        .outerjoin(HubSpotDeal, HubSpotDeal.hubspot_deal_id == deal_of())
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
        .outerjoin(owner, owner.id == Action.owner_id)
        .where(Action.id.in_(wanted))
    )
    for word in words:
        query = query.where(
            or_(
                Action.what.icontains(word, autoescape=True),
                deal_name.icontains(word, autoescape=True),
                company_name.icontains(word, autoescape=True),
                owner.name.icontains(word, autoescape=True),
            )
        )
    return set((await session.scalars(query)).all())


# --- The tick, its Undo, a close and Not yet (Part 5) --------------------------------------------


async def change_status(
    session: AsyncSession,
    action_id: uuid.UUID,
    *,
    was: Status,
    to: Status,
    by: uuid.UUID | None,
    now: datetime,
    replaced_by: uuid.UUID | None = None,
    no_task: bool = False,
) -> bool:
    """Moves one action from `was` to `to`, only if it is still `was`. Done or closed: when and
    by whom (`by`; None: HubSpot's copy, or sign-in is off). Open again: neither. A close names
    the newer action that replaces it (`replaced_by`); an Undo keeps it, for its history.
    `no_task`: only while it still has no HubSpot task (a change made here only, so one the
    minutes' send made meanwhile isn't left behind: `agreed_store.set_task`). False: it wasn't
    `was` any more, or it has a task now. The caller commits."""
    values: dict[str, Any] = {
        "status": to,
        "done_at": None if to == "open" else now,
        "done_by": None if to == "open" else by,
        "version": Action.version + 1,
        "updated_at": now,
    }
    if to == "closed" and replaced_by is not None:
        values["replaced_by_id"] = replaced_by
    query = update(Action).where(Action.id == action_id, Action.status == was)
    if no_task:
        query = query.where(Action.hubspot_task_id.is_(None))
    changed = await session.execute(query.values(**values).returning(Action.id))
    return changed.first() is not None


async def done_in_hubspot(
    session: AsyncSession, done: Sequence[tuple[uuid.UUID, datetime]], now: datetime
) -> int:
    """Open actions whose task is done in HubSpot, done here too, as of when HubSpot says. Only
    open ones: a copy never opens one again. How many changed. The caller commits."""
    changed = 0
    for action_id, done_at in done:
        moved = await session.execute(
            update(Action)
            .where(Action.id == action_id, Action.status == "open")
            .values(
                status="done",
                done_at=min(done_at, now),
                done_by=None,
                version=Action.version + 1,
                updated_at=now,
            )
            .returning(Action.id)
        )
        changed += moved.first() is not None
    return changed


async def mark_gone(session: AsyncSession, ids: Iterable[uuid.UUID], now: datetime) -> int:
    """Actions whose task isn't in HubSpot any more (deleted there). How many are newly so. The
    caller commits."""
    wanted = list(dict.fromkeys(ids))
    if not wanted:
        return 0
    changed = await session.execute(
        update(Action)
        .where(Action.id.in_(wanted), Action.task_gone_at.is_(None))
        .values(task_gone_at=now, version=Action.version + 1, updated_at=now)
        .returning(Action.id)
    )
    return len(changed.all())


async def mark_found(session: AsyncSession, ids: Iterable[uuid.UUID], now: datetime) -> None:
    """Actions whose task HubSpot has again (it was only slow to show a new one). The caller
    commits."""
    wanted = list(dict.fromkeys(ids))
    if wanted:
        await session.execute(
            update(Action)
            .where(Action.id.in_(wanted), Action.task_gone_at.is_not(None))
            .values(task_gone_at=None, version=Action.version + 1, updated_at=now)
        )


@dataclass(frozen=True)
class WithTask:
    id: uuid.UUID
    task_id: str
    gone: bool


async def open_with_tasks(session: AsyncSession) -> list[WithTask]:
    """Open actions with a HubSpot task, the soonest due first (`TASKS_READ` at most)."""
    found = await session.execute(
        select(Action.id, Action.hubspot_task_id, Action.task_gone_at.is_not(None))
        .where(Action.status == "open", Action.hubspot_task_id.is_not(None))
        .order_by(Action.due_on, Action.id)
        .limit(TASKS_READ)
    )
    return [WithTask(row[0], str(row[1]), bool(row[2])) for row in found.all()]


async def not_yet(session: AsyncSession, action_id: uuid.UUID, now: datetime) -> bool:
    """Not yet: the action's "Looks done" stops showing, until the job finds newer proof. False:
    it wasn't showing. The caller commits."""
    changed = await session.execute(
        update(Action)
        .where(Action.id == action_id, shows_proof())
        .values(looks_done_dismissed_at=now, version=Action.version + 1, updated_at=now)
        .returning(Action.id)
    )
    return changed.first() is not None


async def save_proof(
    session: AsyncSession, action_id: uuid.UUID, proof: str, now: datetime
) -> bool:
    """AI task 5's proof that an open action looks done. Only while it is open and no proof
    shows: a person's Not yet stays until there's newer proof. False: not saved. The caller
    commits."""
    changed = await session.execute(
        update(Action)
        .where(Action.id == action_id, Action.status == "open", ~shows_proof())
        .values(looks_done=proof, looks_done_at=now, version=Action.version + 1, updated_at=now)
        .returning(Action.id)
    )
    return changed.first() is not None


# --- Part 2: the key projects grid (lane K) ------------------------------------------------------


async def first_open(
    session: AsyncSession, project_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, Action]:
    """Each project's open action that is due first. A project with none is left out."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.scalars(
        select(Action)
        .where(Action.project_id.in_(wanted), Action.status == "open")
        .order_by(Action.project_id, Action.due_on, Action.created_at, Action.id)
        .ext(distinct_on(Action.project_id))
    )
    return {row.project_id: row for row in rows if row.project_id is not None}
