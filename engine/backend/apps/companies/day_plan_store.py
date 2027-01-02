"""Plan my day from our own tables (PLAN-V41 T3-5): who gets a plan, what we know about a task's
company, and the one row a person and day has in `companies.day_plans`. Table code only: what a plan
is, is in `day_plan.py`. It asks HubSpot, Outlook and Claude nothing. The day's client meetings come
from Calendar's own reader (`meeting_range.py`), so the two pages always agree.

- **About a task's company,** from our copy of HubSpot: its next meeting, whoever has it, the stage
  of its open deal (the person's own deal first, then the newest), and its people's names, which
  may have to be hidden from Claude. And the promise the task keeps (`companies.promises`).
- **The row** is taken in one statement (`take`), so two starts at once make one plan and pay once.
  Every save after that is an UPDATE of a row that is still being made: a person deleted meanwhile
  took theirs with them, and nothing may put it back.
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Final, Literal

from sqlalchemy import ColumnElement, and_, case, false, func, literal, or_, select, update
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.helper_models import DayPlan, Promise
from apps.companies.meeting_step import CANCELLED
from core.auth.features import effective_features, is_admin, is_viewer
from core.auth.models import User
from core.hubspot.deals import same_stage
from core.hubspot.models import (
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotMeeting,
)

TASK_TICKS: Final = frozenset({"companies.call_logs", "companies.meetings"})  # either opens Tasks
NAMES_READ: Final = 500  # people's names read to hide them: more than 15 companies have (TBC)
REMAKES: Final = 6  # "Plan the rest of my day", at most this often a day


def gets_plan(user: User) -> bool:
    """Whether the job makes this person a plan: they have a HubSpot user, they may open Tasks, and
    they can do a task there (a Viewer can't)."""
    if not user.active or not user.hubspot_owner_id or user.no_hubspot_user:
        return False
    if is_viewer(user.role):
        return False
    return is_admin(user.role) or bool(
        TASK_TICKS & set(effective_features(user.role, user.features))
    )


async def people(session: AsyncSession) -> list[User]:
    """Everyone who gets a plan, by name."""
    found = await session.scalars(
        select(User)
        .where(User.active.is_(True), User.hubspot_owner_id.is_not(None))
        .order_by(func.lower(User.name), User.id)
    )
    return [user for user in found if gets_plan(user)]


# --- What we know about the tasks' companies -----------------------------------------------------


async def next_meetings(
    session: AsyncSession, company_ids: Collection[str], owner: str, now: datetime
) -> dict[str, tuple[datetime, bool]]:
    """The next meeting with each of these companies, and whether this owner is on it."""
    met = HubSpotMeeting
    rows = await session.execute(
        select(met.hubspot_company_id, met.starts_at, met.owner_id, met.attendee_owner_ids)
        .where(
            met.hubspot_company_id.in_(sorted(company_ids)),
            met.starts_at > now,
            func.upper(func.btrim(func.coalesce(met.outcome, ""))).not_in(sorted(CANCELLED)),
        )
        .ext(distinct_on(met.hubspot_company_id))
        .order_by(met.hubspot_company_id, met.starts_at, met.hubspot_id)
    )
    return {
        company: (starts_at, owner_id == owner or owner in (on_it or ()))
        for company, starts_at, owner_id, on_it in rows.all()
        if company is not None
    }


async def open_stages(
    session: AsyncSession, company_ids: Collection[str], owner: str
) -> dict[str, str]:
    """The stage of each company's open deal: this owner's own first, then the newest."""
    deal = HubSpotDeal
    rows = await session.execute(
        select(deal.hubspot_company_id, deal.stage)
        .join(HubSpotDealStage, same_stage())
        .where(
            deal.hubspot_company_id.in_(sorted(company_ids)),
            HubSpotDealStage.closed.is_(False),
            deal.stage.is_not(None),
        )
        .ext(distinct_on(deal.hubspot_company_id))
        .order_by(
            deal.hubspot_company_id,
            case((deal.owner_id == owner, 0), else_=1),
            deal.created_in_hubspot.desc().nulls_last(),
            deal.hubspot_deal_id,
        )
    )
    return {company: stage for company, stage in rows.all() if company and stage}


async def promises_of(session: AsyncSession, task_ids: Collection[str]) -> dict[str, Promise]:
    """The open promise each of these HubSpot tasks keeps, whoever made it. With two for one task,
    the newest."""
    found = await session.scalars(
        select(Promise)
        .where(Promise.hubspot_task_id.in_(sorted(task_ids)), Promise.state == "open")
        .order_by(Promise.said_at, Promise.id)
    )
    return {one.hubspot_task_id: one for one in found if one.hubspot_task_id}


async def still_open(
    session: AsyncSession, promises: Collection[uuid.UUID]
) -> frozenset[uuid.UUID]:
    """Which of these promises are still open. One that is gone isn't in it."""
    if not promises:
        return frozenset()
    rows = await session.scalars(
        select(Promise.id).where(Promise.id.in_(sorted(promises)), Promise.state == "open")
    )
    return frozenset(rows)


async def people_names(session: AsyncSession, company_ids: Collection[str]) -> list[str]:
    """The names of these companies' people in our copy of HubSpot, the last ones heard from
    first."""
    names = await session.scalars(
        select(HubSpotContact.name)
        .where(
            HubSpotContact.hubspot_company_id.in_(sorted(company_ids)),
            HubSpotContact.name.is_not(None),
        )
        .order_by(HubSpotContact.last_activity.desc().nulls_last(), HubSpotContact.hubspot_id)
        .limit(NAMES_READ)
    )
    return [name for name in dict.fromkeys(names) if name]


# --- The one row a person and day has ------------------------------------------------------------


async def of_day(session: AsyncSession, user_id: uuid.UUID, day: date) -> DayPlan | None:
    return await session.scalar(
        select(DayPlan).where(DayPlan.user_id == user_id, DayPlan.day == day)
    )


async def take(
    session: AsyncSession,
    user_id: uuid.UUID,
    day: date,
    *,
    now: datetime,
    stuck_before: datetime,
    made_by: uuid.UUID | None = None,
    missing_too: bool = False,
) -> uuid.UUID | None:
    """Takes this person's plan for the day, to make it. None: there is nothing to make, or
    another start is making it, or the account is deleted or switched off.

    - **The job** (no `made_by`) makes the day's first plan, and one that a restart left half made.
      With `missing_too` ("Run now" in Admin), also one made while HubSpot didn't answer.
    - **A person** (`made_by`) makes theirs again at any time, 6 times a day. A plan whose tasks
      are missing doesn't count: that was HubSpot's fault.

    The plan from before stays in the row until the new one is saved over it. One statement, so two
    starts at once take it once. The caller commits."""
    trigger = "job" if made_by is None else "person"
    somebody = select(
        literal(uuid.uuid4()),
        User.id,
        literal(day),
        literal("drafting"),
        literal(trigger),
        literal(made_by, type_=DayPlan.made_by.type),
        literal(0 if made_by is None else 1),
        literal(now),
    ).where(User.id == user_id, User.active.is_(True))
    being_made = and_(DayPlan.status == "drafting", DayPlan.started_at >= stuck_before)
    half_made = and_(DayPlan.status == "drafting", DayPlan.started_at < stuck_before)
    wanted: ColumnElement[bool]
    if made_by is not None:
        wanted = and_(~being_made, or_(DayPlan.remakes < REMAKES, DayPlan.tasks_missing.is_(True)))
    else:
        again = and_(DayPlan.status != "drafting", DayPlan.tasks_missing.is_(True))
        wanted = or_(half_made, again if missing_too else false())
    counted = case((DayPlan.tasks_missing.is_(True), 0), else_=1) if made_by is not None else 0
    taken: uuid.UUID | None = await session.scalar(
        insert(DayPlan)
        .from_select(
            ["id", "user_id", "day", "status", "trigger", "made_by", "remakes", "started_at"],
            somebody,
        )
        .on_conflict_do_update(
            index_elements=[DayPlan.user_id, DayPlan.day],
            set_={
                "status": "drafting",
                "trigger": trigger,
                "made_by": made_by,
                "stage": 0,
                "remakes": DayPlan.remakes + counted,
                "started_at": now,
                "finished_at": None,
                "error": None,
                "updated_at": func.now(),
            },
            where=wanted,
        )
        .returning(DayPlan.id)
    )
    return taken


def _being_made(plan_id: uuid.UUID) -> ColumnElement[bool]:
    return and_(DayPlan.id == plan_id, DayPlan.status == "drafting")


@dataclass(frozen=True)
class Saved:
    """A plan as the row keeps it."""

    items: Sequence[Mapping[str, Any]]
    did_not_fit: Sequence[Mapping[str, Any]]


async def save_own(
    session: AsyncSession,
    plan_id: uuid.UUID,
    plan: Saved,
    *,
    facts: Mapping[str, Any],
    tasks_missing: bool,
    planned_from: datetime,
    copied_at: datetime | None,
    now: datetime,
) -> bool:
    """Code's plan takes the place of the one from before, while Claude is asked for an order.
    False: the row is gone, or no longer being made. The caller commits."""
    saved = await session.scalar(
        update(DayPlan)
        .where(_being_made(plan_id))
        .values(
            items=[dict(item) for item in plan.items],
            did_not_fit=[dict(task) for task in plan.did_not_fit],
            facts=dict(facts),
            tasks_missing=tasks_missing,
            planned_from=planned_from,
            copied_at=copied_at,
            ai_written=False,
            stage=1,
            written_at=now,
        )
        .returning(DayPlan.id)
        .execution_options(synchronize_session=False)
    )
    return saved is not None


async def finish(
    session: AsyncSession,
    plan_id: uuid.UUID,
    *,
    status: Literal["ready", "failed"],
    now: datetime,
    error: str | None = None,
    facts: Mapping[str, Any] | None = None,
    plan: Saved | None = None,
) -> None:
    """The plan is done. `plan`: with Claude's order, in place of code's. `error`: one plain line on
    why it is code's. The caller commits."""
    values: dict[str, Any] = {"status": status, "error": error, "finished_at": now}
    if plan is not None:
        values |= {
            "items": [dict(item) for item in plan.items],
            "did_not_fit": [dict(task) for task in plan.did_not_fit],
            "ai_written": True,
            "written_at": now,
            "stage": 2,
        }
    elif status == "ready":
        values["stage"] = 2
    if facts:
        values["facts"] = DayPlan.facts.op("||")(literal(dict(facts), type_=DayPlan.facts.type))
    await session.execute(
        update(DayPlan)
        .where(_being_made(plan_id))
        .values(**values)
        .execution_options(synchronize_session=False)
    )


async def add_cost(session: AsyncSession, plan_id: uuid.UUID, cost_usd: Decimal) -> None:
    """Adds one request's cost to the row, if it is still there. The caller commits."""
    await session.execute(
        update(DayPlan)
        .where(DayPlan.id == plan_id)
        .values(cost_usd=DayPlan.cost_usd + cost_usd)
        .execution_options(synchronize_session=False)
    )
