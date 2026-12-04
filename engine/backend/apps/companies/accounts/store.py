"""My accounts' database code (PLAN-V29 T4-1): its three tables, and what the scan reads of core's
(people, our HubSpot copy, the property tools' records, the search log and the schedule), read
only. No connection is held while Claude answers: each call here is one short step.
"""

import uuid
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import Date, and_, cast, delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.accounts.models import AccountNews, AccountPick, AccountScan
from apps.companies.notes import MELBOURNE
from core.auth.features import effective_features, feature_app, is_admin
from core.auth.models import User
from core.hubspot.models import HubSpotCompany
from core.schedules.models import Schedule
from core.searches.models import SearchLog
from core.sources.models import PropertyRecordRow

RESEARCH: Final = "companies.research"


# --- Who is scanned ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Owner:
    """A HubSpot owner with a Contour account (PLAN-V23's HubSpot user) and the Research tick."""

    owner_id: str
    # Someone linked to it may see another project's companies (the Lead Finder): only then do
    # Property Daily's and Arealytics' lease ends count, as on the Assistant's research card.
    property_ok: bool


def has_tick(user: User, feature: str) -> bool:
    return is_admin(user.role) or feature in effective_features(user.role, user.features)


def uses_project(user: User, projects: Collection[str]) -> bool:
    return is_admin(user.role) or any(
        feature_app(feature) in projects for feature in effective_features(user.role, user.features)
    )


async def owners(session: AsyncSession, lead_projects: Collection[str]) -> list[Owner]:
    """Each HubSpot user linked to an active account with the Research tick, once. An account
    without a HubSpot user has no accounts, so it gets nothing."""
    users = (
        await session.scalars(
            select(User).where(User.active.is_(True), User.hubspot_owner_id.is_not(None))
        )
    ).all()
    linked: dict[str, list[User]] = {}
    for user in users:
        if user.hubspot_owner_id is not None and has_tick(user, RESEARCH):
            linked.setdefault(user.hubspot_owner_id, []).append(user)
    return [
        Owner(owner_id, property_ok=any(uses_project(user, lead_projects) for user in people))
        for owner_id, people in sorted(linked.items())
    ]


# --- What the free pass reads (read only) --------------------------------------------------------


@dataclass(frozen=True)
class Owned:
    hubspot_id: str
    name: str
    city: str | None
    domain: str | None
    staff: int | None
    last_activity: date | None  # the newest of HubSpot's two, as the Companies list has it


async def owned_companies(session: AsyncSession, owner_id: str) -> list[Owned]:
    company = HubSpotCompany
    last = func.greatest(
        cast(func.timezone(MELBOURNE.key, company.last_activity), Date), company.last_contacted
    )
    rows = await session.execute(
        select(
            company.hubspot_id,
            company.name,
            company.city,
            company.domain,
            company.employees,
            last,
        ).where(company.owner_id == owner_id)
    )
    return [Owned(*row) for row in rows]


async def count_owned(session: AsyncSession, owner_ids: Collection[str]) -> dict[str, int]:
    """How many HubSpot companies each of these owners has."""
    if not owner_ids:
        return {}
    rows = await session.execute(
        select(HubSpotCompany.owner_id, func.count())
        .where(HubSpotCompany.owner_id.in_(sorted(owner_ids)))
        .group_by(HubSpotCompany.owner_id)
    )
    return {owner_id: count for owner_id, count in rows if owner_id is not None}


@dataclass(frozen=True)
class Lease:
    company_key: str  # clean_name of the company, as the tools' records are kept
    city: str | None
    lease_end: date
    source: str  # property_daily or arealytics
    url: str
    day: date  # when the record says it, or when it was read


async def lease_ends(
    session: AsyncSession, keys: Collection[str], window: tuple[date, date]
) -> list[Lease]:
    """The property tools' lease ends between the window's two days, for these company keys."""
    if not keys:
        return []
    record = PropertyRecordRow
    rows = await session.execute(
        select(
            record.company_key,
            record.city,
            record.lease_end,
            record.source,
            record.url,
            record.happened_on,
            record.published_on,
            record.read_at,
        ).where(
            record.company_key.in_(sorted(keys)),
            record.lease_end.is_not(None),
            record.lease_end.between(*window),
        )
    )
    return [
        Lease(key, city, end, source, url, happened or published or read_at.date())
        for key, city, end, source, url, happened, published, read_at in rows
        if end is not None
    ]


async def news_of(
    session: AsyncSession, month: date, hubspot_ids: Collection[str]
) -> dict[str, list[dict[str, Any]]]:
    """This month's saved news of these companies, by HubSpot id."""
    if not hubspot_ids:
        return {}
    rows = await session.execute(
        select(AccountNews.hubspot_id, AccountNews.items).where(
            AccountNews.month == month, AccountNews.hubspot_id.in_(sorted(hubspot_ids))
        )
    )
    return {hubspot_id: list(items) for hubspot_id, items in rows}


async def checked_this_month(session: AsyncSession, month: date) -> set[str]:
    """The companies already checked this month, with an answer that fit its form. One whose
    news is unknown isn't: the next start asks it again (PLAN-V29 T4-4)."""
    rows = await session.scalars(
        select(AccountNews.hubspot_id).where(
            AccountNews.month == month, AccountNews.answered.is_(True)
        )
    )
    return set(rows)


async def unknown_this_month(session: AsyncSession, month: date) -> int:
    """How many companies' news is unknown this month: their answer didn't fit its form."""
    count = await session.scalar(
        select(func.count()).where(AccountNews.month == month, AccountNews.answered.is_(False))
    )
    return int(count or 0)


async def month_spent(
    session: AsyncSession, *, app: str, step: str, start: datetime, end: datetime
) -> Decimal:
    """What the news checks cost in [start, end), from the search log (the daily limit's own
    record of every request)."""
    total = await session.scalar(
        select(func.coalesce(func.sum(SearchLog.cost_usd), 0)).where(
            SearchLog.app == app,
            SearchLog.step == step,
            SearchLog.created_at >= start,
            SearchLog.created_at < end,
        )
    )
    return Decimal(total or 0)


async def schedule_of(session: AsyncSession, job: str) -> Schedule | None:
    return await session.scalar(select(Schedule).where(Schedule.job == job))


# --- The scan's rows -----------------------------------------------------------------------------


async def scan_of(session: AsyncSession, month: date) -> AccountScan | None:
    return await session.scalar(
        select(AccountScan)
        .where(AccountScan.month == month)
        .execution_options(populate_existing=True)
    )


async def scan_by_id(session: AsyncSession, scan_id: uuid.UUID) -> AccountScan | None:
    return await session.get(AccountScan, scan_id, populate_existing=True)


async def save_news(
    session: AsyncSession,
    *,
    month: date,
    hubspot_id: str,
    items: Sequence[dict[str, Any]],
    cost: Decimal,
    answered: bool = True,
) -> None:
    """Keeps one check's news: what it found, or unknown (`answered` false) when Claude's answer
    didn't fit its form. A second check of the month (one of unknown news, asked again) adds its
    cost and keeps the newer answer. Not committed."""
    statement = insert(AccountNews).values(
        month=month, hubspot_id=hubspot_id, items=list(items), cost_usd=cost, answered=answered
    )
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=["month", "hubspot_id"],
            set_={
                # By name: `excluded.items` would be the column collection's own method
                "items": statement.excluded["items"],
                "answered": statement.excluded["answered"],
                "cost_usd": AccountNews.cost_usd + statement.excluded["cost_usd"],
                "checked_at": func.now(),
            },
        )
    )


@dataclass(frozen=True)
class PickRow:
    hubspot_id: str
    company_name: str
    rank: int
    score: int
    jump: bool
    reasons: list[dict[str, Any]]


async def save_picks(
    session: AsyncSession, *, month: date, owner_id: str, picks: Iterable[PickRow]
) -> int:
    """The owner's picks for the month, in place of any it had. How many. Not committed."""
    await session.execute(
        delete(AccountPick).where(AccountPick.month == month, AccountPick.owner_id == owner_id)
    )
    rows = [
        AccountPick(
            month=month,
            owner_id=owner_id,
            hubspot_id=pick.hubspot_id,
            company_name=pick.company_name,
            rank=pick.rank,
            score=pick.score,
            jump=pick.jump,
            reasons=pick.reasons,
        )
        for pick in picks
    ]
    session.add_all(rows)
    await session.flush()
    return len(rows)


# --- What the list reads -------------------------------------------------------------------------


async def newest_covering(session: AsyncSession, owner_id: str) -> AccountScan | None:
    """The newest month's scan that covers this owner."""
    return await session.scalar(
        select(AccountScan)
        .where(AccountScan.owner_ids.contains([owner_id]))
        .order_by(AccountScan.month.desc())
        .limit(1)
    )


@dataclass(frozen=True)
class Shown:
    pick: AccountPick
    name: str | None  # our copy's name now, if the company is still in it
    city: str | None
    domain: str | None
    staff: int | None
    last_activity: date | None


async def picks_page(
    session: AsyncSession, *, owner_id: str, month: date, limit: int, offset: int
) -> tuple[int, list[Shown]]:
    """A page of the owner's picks for the month, best first, with the company as our copy has
    it now."""
    where = (AccountPick.owner_id == owner_id, AccountPick.month == month)
    total = int(await session.scalar(select(func.count()).where(*where)) or 0)
    company = HubSpotCompany
    last = func.greatest(
        cast(func.timezone(MELBOURNE.key, company.last_activity), Date), company.last_contacted
    )
    rows = await session.execute(
        select(
            AccountPick,
            company.name,
            company.city,
            company.domain,
            company.employees,
            last,
        )
        .outerjoin(company, company.hubspot_id == AccountPick.hubspot_id)
        .where(*where)
        .order_by(AccountPick.rank)
        .limit(limit)
        .offset(offset)
    )
    return total, [Shown(*row) for row in rows]


async def pick_ids(session: AsyncSession, *, owner_id: str, month: date) -> list[str]:
    rows = await session.scalars(
        select(AccountPick.hubspot_id)
        .where(AccountPick.owner_id == owner_id, AccountPick.month == month)
        .order_by(AccountPick.rank)
    )
    return list(rows)


async def newest_picks(session: AsyncSession, *, limit: int) -> list[tuple[str, str]]:
    """Every owner's newest picks, as (HubSpot id, our copy's name), for the morning search ahead
    (PLAN-V31 T1-4): each owner's best first (every owner's first pick, then every owner's second,
    and so on), each company once, and only companies still in our copy."""
    if limit <= 0:
        return []
    newest = (
        select(AccountPick.owner_id, func.max(AccountPick.month).label("month"))
        .group_by(AccountPick.owner_id)
        .subquery("newest")
    )
    rows = await session.execute(
        select(AccountPick.hubspot_id, HubSpotCompany.name)
        .join(
            newest,
            and_(AccountPick.owner_id == newest.c.owner_id, AccountPick.month == newest.c.month),
        )
        .join(HubSpotCompany, HubSpotCompany.hubspot_id == AccountPick.hubspot_id)
        .order_by(AccountPick.rank, AccountPick.owner_id, AccountPick.hubspot_id)
    )
    found: dict[str, str] = {}
    for hubspot_id, name in rows:
        found.setdefault(hubspot_id, name)
        if len(found) >= limit:
            break
    return list(found.items())
