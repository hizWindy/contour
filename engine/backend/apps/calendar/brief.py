"""Ready before the meeting (PLAN-V35 T6-7, choice 45): the brief for a booked client meeting,
built by code from saved data only.

Nothing here asks Claude, HubSpot, Outlook or a website: every part is read from our own
tables, so Today can build it each time it opens.

- **The meeting itself** (`booking`): with what it's about, in the rep's own words, and for an
  online one its platform and the link to join (PLAN-V41 T2-8). The brief is only for the person
  who booked it, so the link is too.
- **Who's coming:** the guest, by name and job title, from our copy of HubSpot. Never their
  email or phone number.
- **The last contact and what was said:** the newest of the company's calls and past meetings
  in our copy (not this meeting, not a cancelled one), with its note cut short and every email
  address and phone number left out.
- **The deal:** the booking's deal, else the company's only open deal, with its stage, amount
  and next step.
- **News since:** the big moves Core Signal saw at the company since that last contact, or in
  the last 31 days when there was none (and never further back than 180 days).
- **The pre-read** is linked by its id (`meeting_form_id`): the website knows its page.

The text of a call note or a meeting's title is shown as data. Nothing reads it as an
instruction, because no AI reads it here.
"""

from datetime import datetime, timedelta
from math import ceil
from typing import Final
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar.booking_schemas import (
    BookingBriefDeal,
    BookingBriefNews,
    BookingBriefOut,
    BookingBriefPerson,
    BookingBriefTalk,
    BookingOut,
)
from apps.calendar.microsoft import zone_of
from apps.calendar.tables import Booking
from core.coresignal.changes import moves_for_companies
from core.hubspot.deals import active_deals
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotMeeting,
    HubSpotOwner,
)
from core.scrub import scrub

SAID_CHARS: Final = 300
ABOUT_CHARS: Final = 120  # of "What it's about", in the one line
NEWS_MOST: Final = 3
NEWS_DAYS: Final = 31  # with no last contact, the news of this many days
NEWS_DAYS_MOST: Final = 180  # news is never read further back than this
CANCELLED: Final = "CANCELED"
MONTHS: Final = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def cut(text: str | None, limit: int = SAID_CHARS) -> str | None:
    """Words from a note as the brief shows them: one run of plain text, no email address or
    phone number, cut to fit. None when empty."""
    cleaned = " ".join(scrub(text or "").split())
    if not cleaned:
        return None
    return cleaned if len(cleaned) <= limit else f"{cleaned[: limit - 3].rstrip()}..."


def day_words(moment: datetime, zone: ZoneInfo) -> str:
    """'3 Dec', in the person's time zone."""
    local = moment.astimezone(zone)
    return f"{local.day} {MONTHS[local.month - 1]}"


async def _who(session: AsyncSession, row: Booking) -> list[BookingBriefPerson]:
    if row.hubspot_contact_id is not None:
        found = await session.get(HubSpotContact, row.hubspot_contact_id)
        if found is not None:
            return [BookingBriefPerson(name=found.name, job_title=found.job_title)]
    if row.contact_name:
        return [BookingBriefPerson(name=row.contact_name, job_title=None)]
    return []


async def _last_contact(
    session: AsyncSession, row: Booking, company_id: str, now: datetime
) -> BookingBriefTalk | None:
    """The newest call or past meeting with the company, from our copy."""
    call = await session.scalar(
        select(HubSpotCall)
        .where(
            HubSpotCall.hubspot_company_id == company_id,
            HubSpotCall.called_at.is_not(None),
            HubSpotCall.called_at < now,
        )
        .order_by(HubSpotCall.called_at.desc(), HubSpotCall.hubspot_id)
        .limit(1)
    )
    meeting = await session.scalar(
        select(HubSpotMeeting)
        .where(
            HubSpotMeeting.hubspot_company_id == company_id,
            HubSpotMeeting.starts_at < now,
            HubSpotMeeting.starts_at < row.starts_at,
            HubSpotMeeting.hubspot_id != (row.hubspot_meeting_id or ""),
            HubSpotMeeting.outcome.is_distinct_from(CANCELLED),
        )
        .order_by(HubSpotMeeting.starts_at.desc(), HubSpotMeeting.hubspot_id)
        .limit(1)
    )
    called_at = call.called_at if call is not None else None
    if meeting is not None and (called_at is None or meeting.starts_at > called_at):
        by: str | None = None
        if meeting.owner_id:
            by = await session.scalar(
                select(HubSpotOwner.name).where(HubSpotOwner.owner_id == meeting.owner_id)
            )
        return BookingBriefTalk(
            kind="meeting",
            at=meeting.starts_at,
            by=by,
            title=cut(meeting.title, 120),
            outcome=meeting.outcome,
            said=cut(meeting.notes),
        )
    if call is None or called_at is None:
        return None
    return BookingBriefTalk(
        kind="call",
        at=called_at,
        by=call.owner,
        title=cut(call.title, 120),
        outcome=call.outcome,
        said=cut(call.note),
    )


async def _deal(session: AsyncSession, row: Booking, company_id: str) -> BookingBriefDeal | None:
    found: HubSpotDeal | None = None
    if row.hubspot_deal_id is not None:
        found = await session.get(HubSpotDeal, row.hubspot_deal_id)
    if found is None:
        rows = list(
            await session.scalars(
                active_deals().where(HubSpotDeal.hubspot_company_id == company_id).limit(2)
            )
        )
        found = rows[0] if len(rows) == 1 else None
    if found is None:
        return None
    return BookingBriefDeal(
        id=found.hubspot_deal_id,
        name=found.name,
        stage=found.stage,
        amount_aud=found.amount_aud,
        close_date=found.close_date,
        next_step=cut(found.next_step, 200),
    )


async def _news(session: AsyncSession, company_id: str, since: datetime) -> list[BookingBriefNews]:
    domain = await session.scalar(
        select(HubSpotCompany.domain).where(HubSpotCompany.hubspot_id == company_id)
    )
    found = (await moves_for_companies(session, [(company_id, domain)], since)).get(company_id, [])
    news: list[BookingBriefNews] = []
    for item in found:
        for move in item.moves:
            words = cut(move.words, 200)
            if words:
                news.append(BookingBriefNews(words=words, on=move.on, found_at=item.found_at))
    return news[:NEWS_MOST]


def line_of(
    who: list[BookingBriefPerson],
    talk: BookingBriefTalk | None,
    deal: BookingBriefDeal | None,
    news: list[BookingBriefNews],
    zone: ZoneInfo,
    about: str | None = None,
) -> str:
    """The brief in one line, for Today: who, what it's about, the last contact, the deal, then the
    news."""
    parts: list[str] = []
    if who:
        parts.append(f"With {who[0].name}.")
    said = cut(about, ABOUT_CHARS)
    if said:
        parts.append(f"About: {said if said.endswith(('.', '?', '!')) else f'{said}.'}")
    if talk is not None:
        what = "a call" if talk.kind == "call" else "a meeting"
        parts.append(f"Last contact {day_words(talk.at, zone)}, {what}.")
    else:
        parts.append("No contact on record.")
    if deal is not None:
        stage = f", {deal.stage}" if deal.stage else ""
        parts.append(f"Deal: {deal.name}{stage}.")
    if news:
        parts.append(f"News: {news[0].words.rstrip('.')}.")
    return " ".join(parts)


async def build(
    session: AsyncSession, row: Booking, shown: BookingOut, now: datetime
) -> BookingBriefOut:
    """The brief for one booking, as it is now. Our own tables only."""
    zone = ZoneInfo(zone_of(row.time_zone))
    company_id = row.hubspot_company_id
    who = await _who(session, row)
    talk = await _last_contact(session, row, company_id, now) if company_id else None
    deal = await _deal(session, row, company_id) if company_id else None
    earliest = now - timedelta(days=NEWS_DAYS_MOST)
    since = max(talk.at, earliest) if talk is not None else now - timedelta(days=NEWS_DAYS)
    news = await _news(session, company_id, since) if company_id else []
    left = (row.starts_at - now).total_seconds()
    return BookingBriefOut(
        booking=shown,
        starts_in_minutes=ceil(left / 60) if left > 0 else None,
        who=who,
        last_contact=talk,
        deal=deal,
        news=news,
        news_since=since,
        meeting_form_id=row.meeting_form_id,
        line=line_of(who, talk, deal, news, zone, row.about),
    )
