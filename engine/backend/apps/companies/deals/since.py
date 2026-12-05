"""Since your last contact (PLAN-V32 T2-3, choice 17): the company's news after the deal's last
contact, for the deal page's "Do this week" box. Free, and made by code: no Claude, so it shows on
reviews made in the morning too.

- **The news** is the dated signs of the company's fresh research report (`review.fresh_report`,
  the report the review reads, `REPORT_FRESH_DAYS`), dated after the deal's last contact (the
  row's, a Melbourne day) and up to today in Melbourne, newest first, 3 at most. A sign dated
  "YYYY-MM" counts as the month's first day; a sign with no date, or a date in another form,
  doesn't count. With no contact on record, every dated sign up to today counts.
- **Never a lease sign** (`lease_ending`): its date is when the lease ends, not when something
  happened. Never a date after today, either.
- **Who sees it:** only a person with the Research tick, as the review's research. With no
  fresh report, or no news since, it is left out (TBC, A4).
- **The header** says whether the last contact was a call: a call with the company is logged on
  that day (`by_call`), for "Since your last contact · call on 2 Nov".

No name of a company or a person goes to a log line here.
"""

import logging
import re
from collections.abc import Sequence
from datetime import date, datetime
from typing import Final

from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals import store
from apps.companies.deals.review import fresh_report
from apps.companies.deals.schemas import SinceItem, SinceLastContact
from core.company_leads import CompanyReport, ReportSign
from core.hubspot.models import HubSpotCompany

log = logging.getLogger(__name__)

MAX_SINCE: Final = 3
LEASE_SIGN: Final = "lease_ending"  # the Lead Finder's lease sign: its date is the lease's end
SIGN_DATE: Final = re.compile(r"(\d{4})-(\d{2})(?:-(\d{2}))?")


def sign_day(text: str | None) -> date | None:
    """A sign's day: YYYY-MM-DD, or YYYY-MM as the month's first day. None for no date, or a
    date in another form."""
    found = SIGN_DATE.fullmatch((text or "").strip())
    if found is None:
        return None
    year, month, day = found.groups()
    try:
        return date(int(year), int(month), int(day or 1))
    except ValueError:  # like 2026-13 or 2026-02-30
        return None


def news_since(
    signs: Sequence[ReportSign], last_contact: date | None, today: date
) -> list[SinceItem]:
    """The signs dated after `last_contact` (any, when None) and up to `today`, newest first, 3
    at most. On the same day, the report's order (best first) stays."""
    dated: list[tuple[date, str, ReportSign]] = []
    for sign in signs:
        text = (sign.date or "").strip()
        day = sign_day(text)
        if sign.kind == LEASE_SIGN or day is None or day > today:
            continue
        if last_contact is None or day > last_contact:
            dated.append((day, text, sign))
    dated.sort(key=lambda item: item[0], reverse=True)  # a stable sort keeps the report's order
    return [
        SinceItem(
            date=text,
            label=sign.label,
            what_happened=sign.what_happened,
            source=sign.source,
            source_url=sign.source_url,
        )
        for _, text, sign in dated[:MAX_SINCE]
    ]


async def since_last_contact(
    session: AsyncSession,
    company: HubSpotCompany | None,
    last_contact: date | None,
    *,
    now: datetime,
    today: date,
) -> SinceLastContact | None:
    """The company's news since `last_contact`, or None with no fresh report or no news since.
    The caller checks the Research tick."""
    if company is None:
        return None
    row = await fresh_report(session, company, now)
    if row is None or row.report is None:
        return None
    try:
        report = CompanyReport.model_validate(row.report)
    except ValidationError:
        # A report the page can't read never stops the page: the part is left out.
        log.warning("deal_since_report_unreadable", extra={"report_id": str(row.id)})
        return None
    items = news_since(report.signs, last_contact, today)
    if not items:
        return None
    by_call = last_contact is not None and await store.called_on(
        session, company.hubspot_id, last_contact
    )
    return SinceLastContact(
        last_contact=last_contact, by_call=by_call, report_id=row.id, items=items
    )
