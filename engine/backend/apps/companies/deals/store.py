"""Deals from our copy of HubSpot (PLAN-V29 T5-5): each deal with its company and the contacts on
it, as the checks read them (`checks.deal_facts`). It reads our copy only, never HubSpot.

- **Active** means HubSpot doesn't mark the deal's stage closed (`core.hubspot.deals`, choice 30).
  A deal whose stage our copy doesn't know (an export row) isn't active.
- **Contacts** are None while our copy holds no contacts, or no links between deals and
  contacts, at all: the key can't read contacts yet (A4), so the checks that need them wait
  instead of guessing. Once both are copied, a deal with no link has no contacts.
- **The list** reads every active deal for one owner (or everyone) in three queries: the deals
  with their companies, the contacts on them, and nothing per deal.
- **Calls** (PLAN-V32 T2-3): each contact's newest logged call, for all of a deal's contacts in
  one query (`last_calls`), and whether a call with the company was logged on a day
  (`called_on`), for "Since your last contact · call on 2 Nov".
- **Engagement** (PLAN-V40 T1-3, choice 7): the connected calls and the held meetings with each
  deal's company (`company_touches`), for every company of a list in two queries, calls and
  meetings, never one a deal. `scores.yaml` says which outcomes count. None while our copy holds
  no calls and no meetings at all, so nothing is judged. Each company's offices' lease ends come
  with the deals, in their own query's row.
- **Calls and meetings each on their own** (PLAN-V40 T1-5): the two queries also say which of
  the two tables holds any row at all (`Touches.calls_copied`, `meetings_copied`). Meetings have
  their own HubSpot permission, so our copy can hold calls and no meetings: then no meeting in
  the copy is no finding, and the checks and the score leave meetings out.
- **In short** (PLAN-V41 T2-10): `open_deals` is one owner's active deals in one query, with no
  calls, contacts or checks, for a list that needs none (`deals_no_meeting.py`). `only_contacts`
  gives the one person on a deal to invite, when there is exactly one.
"""

import re
from collections import defaultdict
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import (
    ColumnElement,
    Date,
    DateTime,
    Row,
    Select,
    String,
    and_,
    cast,
    exists,
    func,
    null,
    or_,
    select,
    true,
    union_all,
)
from sqlalchemy.dialects.postgresql import ARRAY, distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals.checks import (
    MELBOURNE,
    DealFacts,
    Touch,
    deal_facts,
    engagement_facts,
    melbourne_day,
)
from apps.companies.deals.scores import load_scores
from core.hubspot.deals import same_stage
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotOffice,
    HubSpotOwner,
)


@dataclass(frozen=True)
class DealRecord:
    """One deal as our copy has it: the deal, its company, the contacts on it (None while none
    are copied), and whether it is active. Since PLAN-V40 also its company's connected calls and
    held meetings (`touches`, None while our copy holds no calls and no meetings at all) and its
    offices' lease ends."""

    deal: HubSpotDeal
    company: HubSpotCompany | None
    contacts: tuple[HubSpotContact, ...] | None
    active: bool
    touches: tuple[Touch, ...] | None = None
    lease_ends: tuple[date, ...] = ()
    # Which of the two our copy holds at all (PLAN-V40 T1-5): the other isn't judged.
    calls_copied: bool = True
    meetings_copied: bool = True

    @property
    def facts(self) -> DealFacts:
        return deal_facts(
            self.deal,
            company=self.company,
            contacts=self.contacts,
            engagement=engagement_facts(
                self.touches, calls_known=self.calls_copied, meetings_known=self.meetings_copied
            ),
            lease_ends=self.lease_ends,
        )


async def contacts_copied(session: AsyncSession) -> bool:
    """Whether our copy holds contacts and links between deals and contacts at all."""
    contact = await session.scalar(select(HubSpotContact.hubspot_id).limit(1))
    if contact is None:
        return False
    link = await session.scalar(select(HubSpotDealContact.hubspot_deal_id).limit(1))
    return link is not None


def _contacts_where(on: ColumnElement[bool]) -> Select[str, HubSpotContact]:
    """The contacts on the deals `on` picks, by name (no name last), each with its deal."""
    return (
        select(HubSpotDealContact.hubspot_deal_id, HubSpotContact)
        .join(HubSpotContact, HubSpotContact.hubspot_id == HubSpotDealContact.hubspot_contact_id)
        .where(on)
        .order_by(HubSpotContact.name.asc().nulls_last(), HubSpotContact.hubspot_id)
    )


async def deal_contacts(session: AsyncSession, deal_id: str) -> tuple[HubSpotContact, ...] | None:
    """The contacts on one deal, or None while our copy holds no contacts at all."""
    if not await contacts_copied(session):
        return None
    rows = await session.execute(_contacts_where(HubSpotDealContact.hubspot_deal_id == deal_id))
    return tuple(contact for _, contact in rows.all())


@dataclass(frozen=True)
class LastCall:
    """A contact's newest logged call: when, and how it went, as HubSpot says it."""

    called_at: datetime
    outcome: str | None  # like "Connected" or "No answer"


async def last_calls(session: AsyncSession, contact_ids: Collection[str]) -> dict[str, LastCall]:
    """Each contact's newest call with a time, by contact id, in one query for them all. A
    contact with no call logged isn't in it."""
    ids = sorted({contact_id for contact_id in contact_ids if contact_id})
    if not ids:
        return {}
    rows = await session.execute(
        select(HubSpotCall.hubspot_contact_id, HubSpotCall.called_at, HubSpotCall.outcome)
        .where(HubSpotCall.hubspot_contact_id.in_(ids), HubSpotCall.called_at.is_not(None))
        .ext(distinct_on(HubSpotCall.hubspot_contact_id))
        .order_by(
            HubSpotCall.hubspot_contact_id,
            HubSpotCall.called_at.desc(),
            HubSpotCall.hubspot_id.desc(),
        )
    )
    return {
        contact_id: LastCall(called_at=called_at, outcome=outcome)
        for contact_id, called_at, outcome in rows.all()
        if contact_id is not None and called_at is not None
    }


async def called_on(session: AsyncSession, company_id: str, day: date) -> bool:
    """Whether a call with the company is logged on that Melbourne day."""
    start = datetime.combine(day, time(), tzinfo=MELBOURNE)
    end = datetime.combine(day + timedelta(days=1), time(), tzinfo=MELBOURNE)
    found = await session.scalar(
        select(HubSpotCall.hubspot_id)
        .where(
            HubSpotCall.hubspot_company_id == company_id,
            HubSpotCall.called_at >= start,
            HubSpotCall.called_at < end,
        )
        .limit(1)
    )
    return found is not None


# A call's or a meeting's row: the company, the meeting, the contact, their title, and when.
TouchRow = Row[str | None, str | None, str | None, str | None, datetime | None]


def _copied(
    table: type[HubSpotCall] | type[HubSpotMeeting],
) -> Select[str, str, str, str, datetime]:
    """One row of nothing, only when the table holds any row at all: it rides along with a
    company's rows, so "our copy has none yet" costs no query of its own."""
    return select(
        cast(null(), String).label("company"),
        cast(null(), String).label("meeting"),
        cast(null(), String).label("contact"),
        cast(null(), String).label("title"),
        cast(null(), DateTime(timezone=True)).label("at"),
    ).where(exists(select(table.hubspot_id)))


@dataclass(frozen=True)
class Touches:
    """The connected calls and held meetings of some companies, by company id, and which of the
    two tables our copy holds any row of. A company with neither isn't in `companies`."""

    calls_copied: bool = True
    meetings_copied: bool = True
    companies: Mapping[str, tuple[Touch, ...]] = field(default_factory=dict)

    def of(self, company_id: str) -> tuple[Touch, ...] | None:
        """One company's, `()` for a quiet one. None while our copy holds no calls and no
        meetings at all: then nothing can be judged."""
        if not (self.calls_copied or self.meetings_copied):
            return None
        return self.companies.get(company_id, ())


async def company_touches(
    session: AsyncSession, company_ids: Collection[str], *, now: datetime | None = None
) -> Touches:
    """Each company's connected calls and held meetings up to `now` (PLAN-V40 choice 7), by
    company id, in two queries however many companies: the calls, then the meetings. A company
    with neither isn't in it. Each query also says whether its table holds any row at all
    (`calls_copied`, `meetings_copied`): with neither, nothing can be judged, and with one, the
    other isn't judged (T1-5).

    - **A connected call** has one of `scores.yaml`'s `connected_outcomes`. Only each person's
      newest one is read (and the newest with no person on it), which is all the facts need.
    - **A held meeting** started before `now` and its outcome isn't one of `not_held_outcomes`.
      One still marked "Scheduled", or with no outcome, counts (TBC). Each person on it is a row.

    A contact's job title comes with them, for `senior_titles`. Never a name."""
    ids = sorted({company_id for company_id in company_ids if company_id})
    if not ids:
        return Touches()
    now = now or datetime.now(UTC)
    counts = load_scores().engagement

    calls = (
        select(
            HubSpotCall.hubspot_company_id.label("company"),
            cast(null(), String).label("meeting"),
            HubSpotCall.hubspot_contact_id.label("contact"),
            func.max(HubSpotContact.job_title).label("title"),
            func.max(HubSpotCall.called_at).label("at"),
        )
        .outerjoin(HubSpotContact, HubSpotContact.hubspot_id == HubSpotCall.hubspot_contact_id)
        .where(
            HubSpotCall.hubspot_company_id.in_(ids),
            HubSpotCall.called_at.is_not(None),
            HubSpotCall.called_at <= now,
            func.lower(func.btrim(HubSpotCall.outcome)).in_(counts.connected_outcomes),
        )
        .group_by(HubSpotCall.hubspot_company_id, HubSpotCall.hubspot_contact_id)
    )
    person = (
        func.unnest(HubSpotMeeting.contact_ids).table_valued("id").render_derived(name="person")
    )
    held = or_(
        HubSpotMeeting.outcome.is_(None),
        func.lower(func.btrim(HubSpotMeeting.outcome)).not_in(counts.not_held_outcomes),
    )
    meetings = (
        select(
            HubSpotMeeting.hubspot_company_id.label("company"),
            HubSpotMeeting.hubspot_id.label("meeting"),
            person.c.id.label("contact"),
            HubSpotContact.job_title.label("title"),
            HubSpotMeeting.starts_at.label("at"),
        )
        .select_from(HubSpotMeeting)
        .outerjoin(person, true())  # a meeting with nobody on it is still one row
        .outerjoin(HubSpotContact, HubSpotContact.hubspot_id == person.c.id)
        .where(
            HubSpotMeeting.hubspot_company_id.in_(ids),
            HubSpotMeeting.starts_at <= now,
            held,
        )
    )

    found: dict[str, list[Touch]] = defaultdict(list)
    copied: list[bool] = []
    for query, table in ((calls, HubSpotCall), (meetings, HubSpotMeeting)):
        rows: Sequence[TouchRow] = (await session.execute(union_all(_copied(table), query))).all()
        copied.append(bool(rows))  # the row of nothing, or a real one
        for company, meeting, contact, title, at in rows:
            if company is not None and at is not None:
                found[company].append(Touch(at=at, meeting=meeting, contact=contact, title=title))
    return Touches(
        calls_copied=copied[0],
        meetings_copied=copied[1],
        companies={company: tuple(touches) for company, touches in found.items()},
    )


async def lease_ends(session: AsyncSession, company_id: str) -> tuple[date, ...]:
    """The lease end of each of one company's offices that has one."""
    rows = await session.scalars(
        select(HubSpotOffice.lease_expiry).where(
            HubSpotOffice.hubspot_company_id == company_id,
            HubSpotOffice.lease_expiry.is_not(None),
        )
    )
    return tuple(sorted(day for day in rows if day is not None))


async def is_active(session: AsyncSession, deal: HubSpotDeal) -> bool:
    """Whether HubSpot marks the deal's stage open. A stage our copy doesn't know isn't."""
    closed = await session.scalar(
        select(HubSpotDealStage.closed).where(
            HubSpotDealStage.pipeline_id == deal.pipeline_id,
            HubSpotDealStage.stage_id == deal.stage_id,
        )
    )
    return closed is False


async def one_deal(
    session: AsyncSession, deal_id: str, *, now: datetime | None = None
) -> DealRecord | None:
    """One deal in our copy, active or not, or None when our copy hasn't it. `now` is the moment
    its company's calls and meetings are read up to (the real one when left out)."""
    deal = await session.get(HubSpotDeal, deal_id)
    if deal is None:
        return None
    company = await session.get(HubSpotCompany, deal.hubspot_company_id)
    touches = await company_touches(session, [deal.hubspot_company_id], now=now)
    return DealRecord(
        deal=deal,
        company=company,
        contacts=await deal_contacts(session, deal_id),
        active=await is_active(session, deal),
        touches=touches.of(deal.hubspot_company_id),
        lease_ends=await lease_ends(session, deal.hubspot_company_id),
        calls_copied=touches.calls_copied,
        meetings_copied=touches.meetings_copied,
    )


def _active(owner_id: str | None) -> Select[str]:
    """The ids of the active deals: one owner's, or everyone's with `owner_id` None."""
    found = (
        select(HubSpotDeal.hubspot_deal_id)
        .join(HubSpotDealStage, same_stage())
        .where(HubSpotDealStage.closed.is_(False))
    )
    return found.where(HubSpotDeal.owner_id == owner_id) if owner_id is not None else found


async def latest_active(session: AsyncSession, limit: int) -> list[str]:
    """The ids of the active deals changed last in HubSpot, newest first, at most `limit`: the
    deal reviews `engine ai-check` tries (PLAN-V31 T1-6)."""
    found = await session.scalars(
        _active(None)
        .order_by(HubSpotDeal.hubspot_updated_at.desc().nulls_last(), HubSpotDeal.hubspot_deal_id)
        .limit(limit)
    )
    return list(found)


async def active_records(
    session: AsyncSession,
    *,
    owner_id: str | None,
    where: ColumnElement[bool] | None = None,
    limit: int | None = None,
    now: datetime | None = None,
) -> list[DealRecord]:
    """Every active deal of one owner (or everyone's, with `owner_id` None), with its company,
    the contacts on it, and its company's lease ends, connected calls and held meetings up to
    `now` (the real one when left out), in no order: the caller sorts by the checks. `where`
    keeps only the deals it picks, at most `limit`. The calls and the meetings are two queries
    for the whole list (`company_touches`)."""
    ids = _active(owner_id)
    if where is not None:
        ids = ids.where(where)
    if limit is not None:
        ids = ids.order_by(HubSpotDeal.hubspot_deal_id).limit(limit)
    leases = (
        select(func.array_agg(HubSpotOffice.lease_expiry, type_=ARRAY(Date)))
        .where(
            HubSpotOffice.hubspot_company_id == HubSpotDeal.hubspot_company_id,
            HubSpotOffice.lease_expiry.is_not(None),
        )
        .correlate(HubSpotDeal)
        .scalar_subquery()
    )
    rows = await session.execute(
        select(HubSpotDeal, HubSpotCompany, leases)
        .join(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
        .where(HubSpotDeal.hubspot_deal_id.in_(ids))
    )
    pairs = rows.all()
    touches = await company_touches(
        session, {deal.hubspot_company_id for deal, _, _ in pairs}, now=now
    )
    contacts: dict[str, list[HubSpotContact]] | None = None
    if await contacts_copied(session):
        contacts = defaultdict(list)
        linked = _contacts_where(HubSpotDealContact.hubspot_deal_id.in_(ids))
        for deal_id, contact in (await session.execute(linked)).all():
            contacts[deal_id].append(contact)
    return [
        DealRecord(
            deal=deal,
            company=company,
            contacts=None if contacts is None else tuple(contacts.get(deal.hubspot_deal_id, ())),
            active=True,
            touches=touches.of(deal.hubspot_company_id),
            lease_ends=tuple(sorted(ended or ())),
            calls_copied=touches.calls_copied,
            meetings_copied=touches.meetings_copied,
        )
        for deal, company, ended in pairs
    ]


# --- In short (PLAN-V41 T2-10) -------------------------------------------------------------------


@dataclass(frozen=True)
class OpenDeal:
    """One active deal, as a short list shows it."""

    id: str
    name: str
    company_id: str
    company_name: str
    stage: str | None
    amount_aud: Decimal | None
    close_date: date | None
    next_activity: date | None  # HubSpot's next activity on the deal, as a Melbourne day


async def open_deals(session: AsyncSession, owner_id: str) -> list[OpenDeal]:
    """One owner's active deals in short, in no order, in one query."""
    rows = await session.execute(
        select(
            HubSpotDeal.hubspot_deal_id,
            HubSpotDeal.name,
            HubSpotDeal.hubspot_company_id,
            HubSpotCompany.name,
            HubSpotDeal.stage,
            HubSpotDeal.amount_aud,
            HubSpotDeal.close_date,
            HubSpotDeal.next_activity_at,
        )
        .join(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
        .where(HubSpotDeal.hubspot_deal_id.in_(_active(owner_id)))
    )
    return [
        OpenDeal(deal_id, name, key, company, stage, amount, close_date, melbourne_day(next_at))
        for deal_id, name, key, company, stage, amount, close_date, next_at in rows.all()
    ]


async def only_contacts(
    session: AsyncSession, deal_ids: Collection[str]
) -> dict[str, tuple[str, str]]:
    """The one person on each of these deals who works at its company, by deal: their HubSpot id
    and their name. A deal with nobody like that, or with two, isn't in it: code never picks."""
    rows = await session.execute(
        select(
            HubSpotDeal.hubspot_deal_id,
            func.min(HubSpotContact.hubspot_id),
            func.min(HubSpotContact.name),
        )
        .join(HubSpotDealContact, HubSpotDealContact.hubspot_deal_id == HubSpotDeal.hubspot_deal_id)
        .join(
            HubSpotContact,
            and_(
                HubSpotContact.hubspot_id == HubSpotDealContact.hubspot_contact_id,
                HubSpotContact.hubspot_company_id == HubSpotDeal.hubspot_company_id,
            ),
        )
        .where(HubSpotDeal.hubspot_deal_id.in_(sorted(deal_ids)))
        .group_by(HubSpotDeal.hubspot_deal_id)
        .having(func.count() == 1)
    )
    return {deal_id: (contact_id, name) for deal_id, contact_id, name in rows.all()}


MATCH_MAX = 50  # the most deals a command's words may pick
WORD = re.compile(r"[^\W_]+")  # a word: letters and digits


def _like(words: str) -> str:
    """`words` as an ILIKE pattern that finds them anywhere, with % and _ taken literally."""
    escaped = words.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


async def active_matching(
    session: AsyncSession, *, company_keys: Sequence[str], words: str, now: datetime | None = None
) -> list[DealRecord]:
    """The active deals of these companies, and those whose own name holds every word of 2 letters
    or more (the Assistant's `open_deal`, PLAN-V29 T5-6), at most `MATCH_MAX`, with their
    companies and the contacts on them, in no order."""
    wanted: list[ColumnElement[bool]] = []
    if company_keys:
        wanted.append(HubSpotDeal.hubspot_company_id.in_(sorted(set(company_keys))))
    tokens = [token for token in WORD.findall(words.casefold()) if len(token) >= 2]
    if tokens:  # every word in the deal's name: "Northwind fit-out" finds "Northwind - Fitout"
        wanted.append(
            and_(*(HubSpotDeal.name.ilike(_like(token), escape="\\") for token in tokens))
        )
    if not wanted:
        return []
    return await active_records(
        session, owner_id=None, where=or_(*wanted), limit=MATCH_MAX, now=now
    )


async def active_counts(session: AsyncSession) -> dict[str | None, int]:
    """How many active deals each owner has (None: deals with no owner)."""
    rows = await session.execute(
        select(HubSpotDeal.owner_id, func.count())
        .join(HubSpotDealStage, same_stage())
        .where(HubSpotDealStage.closed.is_(False))
        .group_by(HubSpotDeal.owner_id)
    )
    return {owner_id: count for owner_id, count in rows.all()}


async def owner_state(session: AsyncSession, owner_id: str) -> tuple[str | None, bool]:
    """One owner in our copy of HubSpot's owners: their name, and whether they are active (in
    our copy and not archived). A task can go only to an active owner (PLAN-V40 T2-3)."""
    row = (
        await session.execute(
            select(HubSpotOwner.name, HubSpotOwner.archived).where(
                HubSpotOwner.owner_id == owner_id
            )
        )
    ).first()
    if row is None:
        return None, False
    return row[0], not row[1]


async def owner_names(session: AsyncSession, ids: Sequence[str]) -> dict[str, str | None]:
    """Owner id -> name, from our copy of HubSpot's owners."""
    wanted = sorted({owner for owner in ids if owner})
    if not wanted:
        return {}
    rows = await session.execute(
        select(HubSpotOwner.owner_id, HubSpotOwner.name).where(HubSpotOwner.owner_id.in_(wanted))
    )
    return {owner_id: name for owner_id, name in rows.all()}
