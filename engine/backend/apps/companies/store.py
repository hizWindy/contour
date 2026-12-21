"""The Companies page's reads (PLAN-V10 B2, B3, D1): the list, its filter values, one company and
the prep box's matches. Everything reads our HubSpot copy and, for people with the tick, the
companies another project found (`core/company_leads.py`). Nothing here calls HubSpot or Claude.

The list is filtered, sorted and paged in the database: the HubSpot copy has about 14,000
companies. A project's rows are joined in SQL too, so a page is one query.
"""

import re
import uuid
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final
from zoneinfo import ZoneInfo

from sqlalchemy import (
    Date,
    Integer,
    String,
    Text,
    case,
    cast,
    exists,
    false,
    func,
    literal,
    literal_column,
    null,
    or_,
    select,
    true,
    union,
    union_all,
)
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import ColumnElement

from apps.companies.deals.stages import CLOSED_STAGES, WON_STAGES, DealState, stage_kind
from apps.companies.growth import growth_part
from apps.companies.relationship import Pieces, relationship_of
from apps.companies.schemas import (
    CompanyCall,
    CompanyDeal,
    CompanyDetail,
    CompanyFacets,
    CompanyFacetValue,
    CompanyHit,
    CompanyLead,
    CompanyNote,
    CompanyOffice,
    CompanyPage,
    CompanyPerson,
    CompanyRow,
    CompanySearch,
    CompanySign,
    PersonHit,
    SortKey,
    SortOrder,
    Source,
)
from core.company_leads import (
    NEW_SIGN_DAYS,
    NEW_SIGN_FOR,
    AnySelect,
    CompanyLeadInfo,
    CompanyLeads,
)
from core.hubspot.deals import active_deals, same_stage
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotOffice,
)
from core.memory.models import MemoryItem

MELBOURNE = ZoneInfo("Australia/Melbourne")
PAGE_SIZE = 50
NOTE_DAYS = 30  # saved notes younger than this show on the panel
MAX_NOTES = 20
MAX_CALLS = 20
SEARCH_LIMIT = 4  # people and companies the prep box shows, each
# The cities the filter offers: Contour's own, then the other capitals.
CITIES = ("Melbourne", "Adelaide", "Perth", "Sydney", "Brisbane", "Canberra", "Hobart", "Darwin")
_KEY = re.compile(r"^(lead:[0-9a-fA-F-]{36}|[A-Za-z0-9_-]{1,32})$")


def today() -> date:
    return datetime.now(UTC).astimezone(MELBOURNE).date()


def valid_key(key: str) -> bool:
    return bool(_KEY.match(key))


def _like(text: str) -> str:
    """`text` as an ILIKE pattern that finds it anywhere, with % and _ taken literally."""
    escaped = text.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


@dataclass(frozen=True)
class ListQuery:
    q: str | None = None
    city: str | None = None
    owner: str | None = None
    deal: DealState | None = None
    source: Source | None = None
    sort: SortKey = "last_activity"
    order: SortOrder | None = None
    limit: int = PAGE_SIZE
    offset: int = 0
    # Only these HubSpot companies (My accounts' "Worth a call", PLAN-V29): no leads then.
    only: tuple[str, ...] | None = None
    # Only the HubSpot companies with a new sign (PLAN-V36 choice 9): no leads then.
    new_sign: bool = False


# --- The list ----------------------------------------------------------------------------------


def _offices_summary(on: date) -> Any:
    office = HubSpotOffice
    return (
        select(
            office.hubspot_company_id.label("cid"),
            func.min(office.lease_expiry).filter(office.lease_expiry >= on).label("next_lease"),
        )
        .group_by(office.hubspot_company_id)
        .subquery("offices")
    )


def _deals_summary() -> Any:
    deal = HubSpotDeal
    stage = func.lower(func.coalesce(deal.stage, ""))
    return (
        select(
            deal.hubspot_company_id.label("cid"),
            func.bool_or(stage.not_in(sorted(CLOSED_STAGES))).label("has_open"),
            func.bool_or(stage.in_(sorted(WON_STAGES))).label("has_won"),
        )
        .group_by(deal.hubspot_company_id)
        .subquery("deals")
    )


def _last_activity() -> ColumnElement[Any]:
    """The newest of HubSpot's Last activity date (a time, as its Melbourne date) and Last
    contacted (a date). Postgres's GREATEST skips an empty one; both empty is empty."""
    company = HubSpotCompany
    day = cast(func.timezone(MELBOURNE.key, company.last_activity), Date)
    return func.greatest(day, company.last_contacted)


def _new_signs(since: datetime) -> Any:
    """The newest new sign of each HubSpot company (PLAN-V36 choice 9, `core/company_leads.py`):
    a source note saved since `since` with the company's id under `NEW_SIGN_FOR`, whose sign is
    itself dated since then (its page date, else the day it was saved), so a sign 29 days old when
    saved doesn't show for another 30.

    The key is written inline, not sent as a value, so the query matches the partial index
    `ix_memory_new_sign_for` (T2-6) in every plan, a reused one included."""
    item = MemoryItem
    key: ColumnElement[str] = literal_column(f"'{NEW_SIGN_FOR}'")
    company_id = item.meta[key].astext
    return (
        select(
            company_id.label("cid"),
            item.content.label("sign_text"),
            item.url.label("sign_url"),
            func.coalesce(item.source_date, cast(item.created_at, Date)).label("sign_day"),
        )
        .where(
            item.kind == "source_note",
            item.meta.has_key(key),
            item.created_at >= since,
            func.coalesce(item.source_date, cast(item.created_at, Date)) >= since.date(),
        )
        .order_by(company_id, item.created_at.desc())
        .ext(distinct_on(company_id))
        .subquery("new_signs")
    )


def _hubspot_rows(query: ListQuery, on: date, hook: CompanyLeads | None) -> AnySelect:
    company = HubSpotCompany
    offices = _offices_summary(on)
    deals = _deals_summary()
    signs = _new_signs(datetime.now(UTC) - timedelta(days=NEW_SIGN_DAYS))
    customer = or_(deals.c.has_won.is_(True), func.lower(company.lifecycle_stage) == "customer")
    deal = case((deals.c.has_open.is_(True), "open"), (customer, "customer"), else_="none")
    joined = (
        company.__table__.outerjoin(offices, offices.c.cid == company.hubspot_id)
        .outerjoin(deals, deals.c.cid == company.hubspot_id)
        .outerjoin(signs, signs.c.cid == company.hubspot_id)
    )
    lead_result: ColumnElement[Any] = cast(null(), String(32))
    lead_score: ColumnElement[Any] = cast(null(), Integer)
    if hook is not None:
        leads = hook.by_hubspot().subquery("leads")
        joined = joined.outerjoin(leads, leads.c.hubspot_id == company.hubspot_id)
        lead_result, lead_score = leads.c.result, leads.c.score
    statement = select(
        cast(company.hubspot_id, Text).label("key"),
        company.name.label("name"),
        company.domain.label("domain"),
        company.city.label("city"),
        company.industry.label("industry"),
        company.employees.label("staff"),
        company.owner.label("owner"),
        company.last_contacted.label("last_talk"),
        _last_activity().label("last_activity"),
        offices.c.next_lease.label("next_lease_end"),
        cast(deal, Text).label("deal"),
        cast(literal("hubspot"), Text).label("source"),
        lead_result.label("lead_result"),
        lead_score.label("lead_score"),
        signs.c.sign_text.label("sign_text"),
        signs.c.sign_url.label("sign_url"),
        signs.c.sign_day.label("sign_day"),
    ).select_from(joined)
    if query.only is not None:
        statement = statement.where(company.hubspot_id.in_(query.only))
    if query.new_sign:
        statement = statement.where(signs.c.cid.is_not(None))
    if query.q:
        pattern = _like(query.q)
        statement = statement.where(
            or_(
                company.name.ilike(pattern),
                company.domain.ilike(pattern),
                company.industry.ilike(pattern),
            )
        )
    if query.city:
        # The companies in the city, or with an office there, as ONE list of ids (PLAN-V18
        # T1-6). "city = x OR EXISTS (an office)" made Postgres guess a cost 30 times too high,
        # so it compiled the query (JIT) on every page: 70 ms alone, and 543 ms on a busy laptop.
        city = query.city.strip().lower()
        office = HubSpotOffice
        in_city = union(
            select(company.hubspot_id).where(func.lower(company.city) == city),
            select(office.hubspot_company_id).where(
                or_(func.lower(office.label) == city, func.lower(office.city) == city)
            ),
        )
        statement = statement.where(company.hubspot_id.in_(in_city.scalar_subquery()))
    if query.owner:
        statement = statement.where(company.owner == query.owner)
    if query.deal:
        statement = statement.where(deal == query.deal)
    return statement


def _lead_rows(query: ListQuery, hook: CompanyLeads) -> AnySelect | None:
    """The rows of companies a project found that HubSpot doesn't have. None when a filter can't
    match them (they have no owner, no deal and no new sign)."""
    if query.owner or (query.deal and query.deal != "none") or query.new_sign:
        return None
    leads = hook.lead_only().subquery("lead_only")
    statement = select(
        cast(leads.c.key, Text).label("key"),
        leads.c.name.label("name"),
        leads.c.domain.label("domain"),
        leads.c.city.label("city"),
        leads.c.industry.label("industry"),
        leads.c.staff.label("staff"),
        cast(null(), String(120)).label("owner"),
        cast(null(), Date).label("last_talk"),
        cast(null(), Date).label("last_activity"),
        cast(null(), Date).label("next_lease_end"),
        cast(literal("none"), Text).label("deal"),
        cast(literal("lead"), Text).label("source"),
        leads.c.result.label("lead_result"),
        leads.c.score.label("lead_score"),
        cast(null(), Text).label("sign_text"),
        cast(null(), Text).label("sign_url"),
        cast(null(), Date).label("sign_day"),
    )
    if query.q:
        pattern = _like(query.q)
        statement = statement.where(
            or_(
                leads.c.name.ilike(pattern),
                leads.c.domain.ilike(pattern),
                leads.c.industry.ilike(pattern),
            )
        )
    if query.city:
        statement = statement.where(func.lower(leads.c.city) == query.city.strip().lower())
    return statement


def _ordering(rows: Any, sort: SortKey, order: SortOrder | None) -> list[Any]:
    """The page's order. Name and lease start A to Z (soonest first); staff, last talk and last
    activity (the default) start with the most, or the newest. An empty value always goes last,
    then ties go A to Z by name, then by key, so a page never shuffles."""
    name = func.lower(rows.c.name)
    column = {
        "name": name,
        "staff": rows.c.staff,
        "lease": rows.c.next_lease_end,
        "last_talk": rows.c.last_talk,
        "last_activity": rows.c.last_activity,
    }[sort]
    natural: SortOrder = "asc" if sort in ("name", "lease") else "desc"
    direction = order or natural
    first = column.asc() if direction == "asc" else column.desc()
    if sort != "name":
        first = first.nulls_last()
    return [first, name, rows.c.key]


async def list_companies(
    session: AsyncSession, query: ListQuery, hooks: Sequence[CompanyLeads]
) -> CompanyPage:
    """A page of companies. `hooks` are the projects this person may see (their tick)."""
    hook = hooks[0] if hooks else None  # one project adds companies today: the Lead Finder
    on = today()
    parts: list[AnySelect] = []
    if query.source in (None, "hubspot"):
        parts.append(_hubspot_rows(query, on, hook))
    if hook is not None and query.source in (None, "lead") and query.only is None:
        lead_part = _lead_rows(query, hook)
        if lead_part is not None:
            parts.append(lead_part)
    if not parts:
        return CompanyPage(total=0, items=[], leads_shown=hook is not None)
    rows = (union_all(*parts) if len(parts) > 1 else parts[0]).subquery("rows")
    total = int(await session.scalar(select(func.count()).select_from(rows)) or 0)
    page = await session.execute(
        select(rows)
        .order_by(*_ordering(rows, query.sort, query.order))
        .limit(query.limit)
        .offset(query.offset)
    )
    items = [
        CompanyRow(
            key=row.key,
            name=row.name,
            domain=row.domain,
            city=row.city,
            industry=row.industry,
            staff=row.staff,
            owner=row.owner,
            last_talk=row.last_talk,
            last_activity=row.last_activity,
            next_lease_end=row.next_lease_end,
            deal=row.deal,
            source=row.source,
            lead_result=row.lead_result if hook is not None else None,
            lead_score=row.lead_score if hook is not None else None,
            new_sign=(
                CompanySign(text=row.sign_text, url=row.sign_url, date=row.sign_day)
                if row.sign_text is not None
                else None
            ),
        )
        for row in page
    ]
    return CompanyPage(total=total, items=items, leads_shown=hook is not None)


async def facets(session: AsyncSession, hooks: Sequence[CompanyLeads]) -> CompanyFacets:
    """What the filters offer: the cities, and the owners with the most companies first."""
    owners = await session.execute(
        select(HubSpotCompany.owner, func.count())
        .where(HubSpotCompany.owner.is_not(None))
        .group_by(HubSpotCompany.owner)
        .order_by(func.count().desc(), HubSpotCompany.owner)
        .limit(60)
    )
    office = HubSpotOffice
    company = HubSpotCompany
    cities = []
    for city in CITIES:
        lowered = city.lower()
        count = await session.scalar(
            select(func.count()).where(
                or_(
                    func.lower(company.city) == lowered,
                    exists().where(
                        office.hubspot_company_id == company.hubspot_id,
                        or_(
                            func.lower(office.label) == lowered, func.lower(office.city) == lowered
                        ),
                    ),
                )
            )
        )
        cities.append(CompanyFacetValue(value=city, count=int(count or 0)))
    return CompanyFacets(
        cities=cities,
        owners=[CompanyFacetValue(value=str(name), count=int(count)) for name, count in owners],
        leads_shown=bool(hooks),
    )


# --- One company -------------------------------------------------------------------------------


def _lead_out(hook: CompanyLeads, info: CompanyLeadInfo) -> CompanyLead:
    return CompanyLead(
        title=hook.title,
        lead_id=info.lead_id,
        result=info.result,
        result_label=info.result_label,
        score=info.score,
        score_checked=info.score_checked,
        summary=info.summary,
        best_sign=info.best_sign,
        sign_date=info.sign_date,
        status=info.status,
        found_at=info.found_at,
        link=info.link,
    )


async def notes_about(
    session: AsyncSession, names: Sequence[str], now: datetime
) -> list[CompanyNote]:
    """Saved source notes about the company, from any project, under `NOTE_DAYS` old."""
    wanted = sorted({name.strip().lower() for name in names if name and name.strip()})
    if not wanted:
        return []
    rows = await session.scalars(
        select(MemoryItem)
        .where(
            MemoryItem.kind == "source_note",
            func.lower(MemoryItem.subject).in_(wanted),
            MemoryItem.created_at >= now - timedelta(days=NOTE_DAYS),
        )
        .order_by(MemoryItem.created_at.desc())
        .limit(MAX_NOTES)
    )
    return [
        CompanyNote(
            text=item.content,
            url=item.url,
            date=item.source_date or item.created_at.date(),
            found_by=item.app,
        )
        for item in rows
    ]


async def people_ready(session: AsyncSession) -> bool:
    """True once HubSpot has given us any contact or call: its scopes are there."""
    contact = await session.scalar(select(HubSpotContact.hubspot_id).limit(1))
    call = (
        None
        if contact is not None
        else await session.scalar(select(HubSpotCall.hubspot_id).limit(1))
    )
    return contact is not None or call is not None


async def people_of(session: AsyncSession, hubspot_id: str) -> list[CompanyPerson]:
    rows = await session.scalars(
        select(HubSpotContact)
        .where(HubSpotContact.hubspot_company_id == hubspot_id)
        .order_by(HubSpotContact.last_activity.desc().nulls_last(), HubSpotContact.name)
        .limit(50)
    )
    return [
        CompanyPerson(
            id=person.hubspot_id,
            name=person.name,
            title=person.job_title,
            phone=person.phone or person.mobile,
            last_activity=person.last_activity,
        )
        for person in rows
    ]


async def called_last(session: AsyncSession, limit: int) -> list[tuple[str, str | None]]:
    """The HubSpot companies called last, newest first, each with the person on its last call
    (None: the call named nobody), at most `limit`: the call preps `engine ai-check` tries
    (PLAN-V31 T1-6). With too few calls, the companies with the latest activity fill the rest."""
    last = (
        select(
            HubSpotCall.hubspot_company_id.label("company"),
            HubSpotCall.hubspot_contact_id.label("contact"),
            HubSpotCall.called_at.label("called_at"),
        )
        .join(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotCall.hubspot_company_id)
        .where(HubSpotCall.called_at.is_not(None))
        .ext(distinct_on(HubSpotCall.hubspot_company_id))
        .order_by(
            HubSpotCall.hubspot_company_id, HubSpotCall.called_at.desc(), HubSpotCall.hubspot_id
        )
        .subquery()
    )
    rows = await session.execute(
        select(last.c.company, last.c.contact)
        .order_by(last.c.called_at.desc(), last.c.company)
        .limit(limit)
    )
    picked: list[tuple[str, str | None]] = [(company, contact) for company, contact in rows]
    if len(picked) < limit:
        more = select(HubSpotCompany.hubspot_id)
        if picked:
            more = more.where(HubSpotCompany.hubspot_id.not_in([key for key, _ in picked]))
        found = await session.scalars(
            more.order_by(
                HubSpotCompany.last_activity.desc().nulls_last(), HubSpotCompany.hubspot_id
            ).limit(limit - len(picked))
        )
        picked += [(key, None) for key in found]
    return picked


async def calls_of(
    session: AsyncSession, hubspot_id: str, limit: int = MAX_CALLS
) -> list[CompanyCall]:
    contact = HubSpotContact
    rows = await session.execute(
        select(HubSpotCall, contact.name)
        .outerjoin(contact, contact.hubspot_id == HubSpotCall.hubspot_contact_id)
        .where(HubSpotCall.hubspot_company_id == hubspot_id)
        .order_by(HubSpotCall.called_at.desc().nulls_last())
        .limit(limit)
    )
    return [
        CompanyCall(
            id=call.hubspot_id,
            called_at=call.called_at,
            person=name,
            owner=call.owner,
            minutes=round(call.duration_seconds / 60) if call.duration_seconds else None,
            outcome=call.outcome,
            note=call.note,
            hubspot_url=call.hubspot_url,
        )
        for call, name in rows
    ]


def _deal_rank(deal: HubSpotDeal) -> tuple[int, int]:
    kind = stage_kind(deal.stage)
    order = {"open": 0, "won": 1, "lost": 2, "dissolved": 3}[kind]
    closed = deal.close_date or deal.last_contacted
    return order, -(closed.toordinal() if closed else 0)


async def company_detail(
    session: AsyncSession, key: str, hooks: Sequence[CompanyLeads], now: datetime | None = None
) -> CompanyDetail | None:
    """One company's panel. None when there is no such company, or the person may not see it."""
    now = now or datetime.now(UTC)
    if key.startswith("lead:"):
        return await _lead_only_detail(session, key, hooks, now)
    company = await session.get(HubSpotCompany, key)
    if company is None:
        return None
    on = today()
    offices = list(
        await session.scalars(
            select(HubSpotOffice)
            .where(HubSpotOffice.hubspot_company_id == key)
            .order_by(HubSpotOffice.lease_expiry.asc().nulls_last(), HubSpotOffice.label)
        )
    )
    deals = sorted(
        await session.scalars(select(HubSpotDeal).where(HubSpotDeal.hubspot_company_id == key)),
        key=_deal_rank,
    )
    # The deals Contour's own deal page opens: HubSpot marks their stage open, the same rule as
    # that page's (PLAN-V40 T4-5). The record's `state` reads the stage's label instead.
    active = {
        deal.hubspot_deal_id
        for deal in await session.scalars(
            active_deals().where(HubSpotDeal.hubspot_company_id == key)
        )
    }
    kinds = {stage_kind(deal.stage) for deal in deals}
    customer = "won" in kinds or (company.lifecycle_stage or "").lower() == "customer"
    deal_state: DealState = "open" if "open" in kinds else "customer" if customer else "none"
    ready = await people_ready(session)
    # One more than it shows, to know whether it has older ones (PLAN-V40 T4-5).
    found_calls = await calls_of(session, key, MAX_CALLS + 1) if ready else []
    calls = found_calls[:MAX_CALLS]
    lead: CompanyLead | None = None
    lead_info: CompanyLeadInfo | None = None
    for hook in hooks:
        info = await hook.detail(session, key, None)
        if info is not None:
            lead, lead_info = _lead_out(hook, info), info
            break
    leases = [
        office.lease_expiry
        for office in offices
        if office.lease_expiry and office.lease_expiry >= on
    ]
    deal_rows = [
        CompanyDeal(
            name=deal.name,
            stage=deal.stage,
            state=stage_kind(deal.stage),
            pipeline=deal.pipeline,
            amount_aud=deal.amount_aud,
            close_date=deal.close_date,
            owner=deal.owner,
            next_step=deal.next_step,
            hubspot_url=deal.hubspot_url,
            deal_id=deal.hubspot_deal_id if deal.hubspot_deal_id in active else None,
        )
        for deal in deals
    ]
    people = await people_of(session, key) if ready else []
    stage = relationship_of(
        Pieces(
            source="hubspot",
            deals=deal_rows,
            lifecycle_stage=company.lifecycle_stage,
            last_talk=company.last_contacted,
            calls=calls,
            people=people,
        ),
        on,
    )
    return CompanyDetail(
        key=key,
        source="hubspot",
        name=company.name,
        domain=company.domain,
        website=company.website,
        city=company.city,
        state=company.state,
        industry=company.industry,
        staff=company.employees,
        linkedin_staff=company.linkedin_staff_au,
        description=company.description,
        owner=company.owner,
        lifecycle_stage=company.lifecycle_stage,
        last_talk=company.last_contacted,
        last_talk_note=next((call.note for call in calls if call.note), None),
        next_lease_end=min(leases) if leases else None,
        deal=deal_state,
        hubspot_url=company.hubspot_url,
        offices=[
            CompanyOffice(
                label=office.label,
                city=office.city,
                street=office.street,
                level=office.level,
                lease_end=office.lease_expiry,
                moved_in=office.last_moved,
                office_m2=office.office_m2,
                linkedin_staff=office.linkedin_staff,
                quality=office.quality,
            )
            for office in offices
        ],
        deals=deal_rows,
        notes=await notes_about(session, [company.name], now),
        people=people,
        calls=calls,
        calls_more=len(found_calls) > MAX_CALLS,
        people_status="ready" if ready else "waiting",
        lead=lead,
        relationship=stage,
        growth=await growth_part(
            session,
            name=company.name,
            website=company.domain or company.website,
            hubspot_id=key,
            lead=lead_info,
        ),
    )


async def _lead_only_detail(
    session: AsyncSession, key: str, hooks: Sequence[CompanyLeads], now: datetime
) -> CompanyDetail | None:
    try:
        lead_id = uuid.UUID(key.removeprefix("lead:"))
    except ValueError:
        return None
    for hook in hooks:
        info = await hook.detail(session, None, lead_id)
        if info is None:
            continue
        name = info.name or "Unnamed company"
        return CompanyDetail(
            key=key,
            source="lead",
            name=name,
            domain=info.domain,
            website=info.domain,
            city=info.city,
            state=None,
            industry=info.industry,
            staff=info.staff,
            linkedin_staff=None,
            description=info.summary or None,
            owner=None,
            lifecycle_stage=None,
            last_talk=None,
            last_talk_note=None,
            next_lease_end=None,
            deal="none",
            hubspot_url=None,
            offices=[],
            deals=[],
            notes=await notes_about(session, [name], now),
            people=[],
            calls=[],
            people_status="ready" if await people_ready(session) else "waiting",
            lead=_lead_out(hook, info),
            relationship=relationship_of(Pieces(source="lead"), today()),
            growth=await growth_part(
                session, name=name, website=info.domain, hubspot_id=None, lead=info
            ),
        )
    return None


# --- The prep box ------------------------------------------------------------------------------


async def search(
    session: AsyncSession, q: str, hooks: Sequence[CompanyLeads], limit: int = SEARCH_LIMIT
) -> CompanySearch:
    """Up to `limit` people and `limit` companies whose name matches, best first: a name that
    starts with what was typed, then shorter names."""
    text = q.strip()
    if len(text) < 2:
        return CompanySearch(people=[], companies=[])
    pattern = _like(text)
    starts = func.lower(HubSpotCompany.name).like(f"{text.lower()}%")
    companies = await session.execute(
        select(
            HubSpotCompany.hubspot_id,
            HubSpotCompany.name,
            HubSpotCompany.city,
            HubSpotCompany.industry,
        )
        .where(or_(HubSpotCompany.name.ilike(pattern), HubSpotCompany.domain.ilike(pattern)))
        .order_by(starts.desc(), func.length(HubSpotCompany.name), HubSpotCompany.name)
        .limit(limit)
    )
    hits = [
        CompanyHit(
            key=row.hubspot_id,
            name=row.name,
            city=row.city,
            industry=row.industry,
            source="hubspot",
        )
        for row in companies
    ]
    if hooks and len(hits) < limit:
        leads = hooks[0].lead_only().subquery("lead_only")
        found = await session.execute(
            select(leads.c.key, leads.c.name, leads.c.city, leads.c.industry)
            .where(leads.c.name.ilike(pattern))
            .order_by(func.length(leads.c.name), leads.c.name)
            .limit(limit - len(hits))
        )
        hits += [
            CompanyHit(
                key=row.key, name=row.name, city=row.city, industry=row.industry, source="lead"
            )
            for row in found
        ]
    contact = HubSpotContact
    person_starts = func.lower(contact.name).like(f"{text.lower()}%")
    people = await session.execute(
        select(contact, HubSpotCompany.name)
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == contact.hubspot_company_id)
        .where(contact.name.ilike(pattern))
        .order_by(person_starts.desc(), contact.last_activity.desc().nulls_last(), contact.name)
        .limit(limit)
    )
    return CompanySearch(
        people=[
            PersonHit(
                id=person.hubspot_id,
                name=person.name,
                title=person.job_title,
                company_key=person.hubspot_company_id,
                company_name=company_name,
            )
            for person, company_name in people
        ],
        companies=hits,
    )


# --- Today's deals (PLAN-V22 T1-3) ---------------------------------------------------------------


@dataclass(frozen=True)
class DealToNudge:
    """An open deal that needs a nudge, with its company and when anyone last talked to it."""

    deal_id: str
    name: str
    stage: str | None
    close_date: date | None
    hubspot_url: str | None
    company_key: str
    company_name: str
    last_contact: date | None
    amount_aud: Decimal | None = None  # PLAN-V33 T4-1


async def deals_to_nudge(
    session: AsyncSession,
    owner_id: str | None,
    *,
    on: date,
    quiet_days: int,
    limit: int,
) -> tuple[list[DealToNudge], int]:
    """An owner's open deals whose close date is before `on`, or whose company nobody has talked
    to for `quiet_days` days or more (or ever): close date passed first, the longest passed
    first, then the longest without contact. With `owner_id` None, everyone's (sign-in off).
    The last contact is the newest of the company's last activity (as the Companies list has
    it), its last contacted, and the deal's own last contacted. Also how many there are in all."""
    deal, company = HubSpotDeal, HubSpotCompany
    stage = func.lower(func.trim(func.coalesce(deal.stage, "")))
    last_contact = func.greatest(_last_activity(), deal.last_contacted)
    passed = deal.close_date < on
    quiet = or_(last_contact.is_(None), last_contact <= on - timedelta(days=quiet_days))
    found = (
        select(
            deal.hubspot_deal_id,
            deal.name,
            deal.stage,
            deal.close_date,
            deal.hubspot_url,
            company.hubspot_id,
            company.name.label("company_name"),
            last_contact.label("last_contact"),
            deal.amount_aud,
        )
        .select_from(deal)
        .join(company, company.hubspot_id == deal.hubspot_company_id)
        .where(stage.not_in(sorted(CLOSED_STAGES)), or_(passed, quiet))
    )
    if owner_id is not None:
        found = found.where(deal.owner_id == owner_id)
    total = await session.scalar(select(func.count()).select_from(found.subquery()))
    rows = await session.execute(
        found.order_by(
            case((passed, 0), else_=1),
            case((passed, deal.close_date), else_=None).asc().nulls_last(),
            last_contact.asc().nulls_first(),
            deal.hubspot_deal_id,
        ).limit(limit)
    )
    deals = [
        DealToNudge(
            deal_id=row.hubspot_deal_id,
            name=row.name,
            stage=row.stage,
            close_date=row.close_date,
            hubspot_url=row.hubspot_url,
            company_key=row.hubspot_id,
            company_name=row.company_name,
            last_contact=row.last_contact,
            amount_aud=row.amount_aud,
        )
        for row in rows
        if stage_kind(row.stage) == "open"
    ]
    return deals, total or 0


# --- Today's context (PLAN-V33 T4-1) -------------------------------------------------------------

CONTEXT_NOTE_READ: Final = 1_000  # a note's first characters are enough for one line


@dataclass(frozen=True)
class CompanyContext:
    """What Today says under an item at one HubSpot company: when anyone last talked to it, its
    newest call with a note, and its active deal. The note is as HubSpot has it: the caller
    blanks its email addresses and phone numbers before it goes anywhere."""

    last_contact: date | None
    call_at: datetime | None = None
    call_note: str | None = None
    deal_id: str | None = None
    deal_name: str | None = None
    deal_stage: str | None = None
    deal_amount_aud: Decimal | None = None


async def today_context(
    session: AsyncSession, company_ids: Collection[str], me: str | None
) -> dict[str, CompanyContext]:
    """Each of these HubSpot companies' context, by id, in one query, however many there are
    (PLAN-V33 T4-1). The last contact is the newest of its last activity and last contacted (as
    the Companies list has it). The call is its newest with a note. The deal is its newest active
    one (HubSpot doesn't mark the stage closed, as on the Deals tab), `me`'s first. A company our
    copy doesn't have, or a lead's key, is left out."""
    ids = sorted({key for key in company_ids if key and not key.startswith("lead:")})
    if not ids:
        return {}
    company = HubSpotCompany
    call = (
        select(HubSpotCall.called_at, func.left(HubSpotCall.note, CONTEXT_NOTE_READ).label("note"))
        .where(
            HubSpotCall.hubspot_company_id == company.hubspot_id,
            HubSpotCall.called_at.is_not(None),
            func.btrim(func.coalesce(HubSpotCall.note, "")) != "",
        )
        .order_by(HubSpotCall.called_at.desc(), HubSpotCall.hubspot_id.desc())
        .limit(1)
        .lateral("last_call")
    )
    mine = HubSpotDeal.owner_id == me if me is not None else false()
    deal = (
        select(
            HubSpotDeal.hubspot_deal_id,
            HubSpotDeal.name,
            HubSpotDeal.stage,
            HubSpotDeal.amount_aud,
        )
        .join(HubSpotDealStage, same_stage())
        .where(
            HubSpotDeal.hubspot_company_id == company.hubspot_id,
            HubSpotDealStage.closed.is_(False),
        )
        .order_by(
            case((mine, 0), else_=1),
            HubSpotDeal.created_in_hubspot.desc().nulls_last(),
            HubSpotDeal.hubspot_deal_id,
        )
        .limit(1)
        .lateral("active_deal")
    )
    rows = await session.execute(
        select(
            company.hubspot_id,
            _last_activity().label("last_contact"),
            call.c.called_at,
            call.c.note,
            deal.c.hubspot_deal_id,
            deal.c.name,
            deal.c.stage,
            deal.c.amount_aud,
        )
        .select_from(company)
        .outerjoin(call, true())
        .outerjoin(deal, true())
        .where(company.hubspot_id.in_(ids))
    )
    return {
        row.hubspot_id: CompanyContext(
            last_contact=row.last_contact,
            call_at=row.called_at,
            call_note=row.note,
            deal_id=row.hubspot_deal_id,
            deal_name=row.name,
            deal_stage=row.stage,
            deal_amount_aud=row.amount_aud,
        )
        for row in rows
    }
