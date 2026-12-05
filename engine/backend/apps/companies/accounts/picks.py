"""Reading My accounts (PLAN-V29 choice 27, for T4-2's screens). Free: our database only.

- **Whose:** the signed-in person's, by their HubSpot user (PLAN-V23). Two accounts linked to one
  HubSpot user see one list. Nobody signed in, or no HubSpot user: none, with why in plain words.
- **Which month:** the newest scan that covers me, or the `month` asked for. A covering scan that
  kept nothing for me says that no company showed a change.
- **Lead Finder facts:** the property tools' lease ends show only to people who may see another
  project's companies (the Lead Finder tick, `LeadsDep`), as on the Assistant's research card.
- **The Companies page's "Worth a call" filter** takes the same month's companies (`pick_ids`).
- **Each pick's context** (PLAN-V33 T4-1), for Today's Next up: the last contact, the newest
  call's note on one line with email addresses and phone numbers blanked, and the active deal, as
  Today's items have it (`today_tiles.context_of`). One query reads it for the whole page
  (`today_context`). It fails on its own: the picks still show, without it.
"""

import logging
from collections.abc import Sequence
from datetime import date, datetime
from typing import Any, cast

from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.accounts import store, words
from apps.companies.accounts.job import ACCOUNT_SCAN
from apps.companies.accounts.models import AccountScan
from apps.companies.accounts.scan import first_monday, is_final, month_of, next_month
from apps.companies.accounts.schemas import (
    AccountNewsState,
    AccountPickOut,
    AccountPicksPage,
    AccountReason,
    AccountScanOut,
    AccountScanStatus,
)
from apps.companies.notes import MELBOURNE
from apps.companies.store import CompanyContext, today_context
from apps.companies.today_tiles import context_of, on_its_own
from core.auth.sessions import AuthContext
from core.company_leads import CompanyLeads
from core.hubspot.owners import hubspot_user

log = logging.getLogger(__name__)


def scan_out(scan: AccountScan) -> AccountScanOut:
    said: list[str] = []
    if scan.status in ("stopped", "failed") and scan.error:
        said.append(scan.error)
    elif scan.status == "done":
        if scan.news is not None and scan.news in words.NEWS_WORDS:
            said.append(words.NEWS_WORDS[scan.news])
        if scan.news_unknown:
            said.append(words.unknown_news(scan.news_unknown))
    return AccountScanOut(
        id=scan.id,
        month=scan.month,
        status=cast(AccountScanStatus, scan.status),  # the table's check keeps it to the list
        news=cast(AccountNewsState | None, scan.news),
        words=" ".join(said) or None,
        finished_at=scan.finished_at,
    )


def reasons_out(saved: Sequence[dict[str, Any]], *, property_ok: bool) -> list[AccountReason]:
    shown: list[AccountReason] = []
    for reason in saved:
        if reason.get("kind") == "lease_end" and not property_ok:
            continue  # the property tools' facts go with the Lead Finder tick
        try:
            shown.append(AccountReason.model_validate(reason))
        except ValidationError:
            log.warning("account_pick_bad_reason", extra={"kind": str(reason.get("kind"))})
    return shown


async def next_scan(session: AsyncSession, now: datetime) -> tuple[bool, date | None]:
    """Whether the monthly scan is on, and the day it scans next: the first Monday of next month
    once this month's is done for good (`scan.is_final`), else the schedule's next day. A month
    cut short by the daily limit, or with news still unknown, carries on next Monday."""
    schedule = await store.schedule_of(session, ACCOUNT_SCAN)
    if schedule is None or not schedule.enabled or schedule.next_run_at is None:
        return False, None
    month = month_of(now)
    current = await store.scan_of(session, month.first)
    if current is not None and is_final(current):
        return True, first_monday(next_month(month.first))
    return True, schedule.next_run_at.astimezone(MELBOURNE).date()


async def my_month(
    session: AsyncSession, owner_id: str, month: date | None
) -> tuple[date | None, AccountScan | None]:
    """The month to show, and its scan."""
    if month is not None:
        return month, await store.scan_of(session, month)
    scan = await store.newest_covering(session, owner_id)
    return (scan.month, scan) if scan is not None else (None, None)


def _empty(on: bool, next_on: date | None, reason: str) -> AccountPicksPage:
    return AccountPicksPage(
        month=None,
        scan=None,
        scan_on=on,
        next_scan_on=next_on,
        total=0,
        items=[],
        empty_reason=reason,
    )


async def picks_page(
    session: AsyncSession,
    *,
    auth: AuthContext | None,
    leads: Sequence[CompanyLeads],
    now: datetime,
    limit: int,
    offset: int,
    month: date | None = None,
) -> AccountPicksPage:
    """My list of the month, a page at a time (see the module text)."""
    on, next_on = await next_scan(session, now)
    if auth is None:
        return _empty(on, next_on, words.NO_SIGN_IN)
    link = hubspot_user(auth.user)
    owner_id = auth.user.hubspot_owner_id
    if link == "none":
        return _empty(on, next_on, words.NO_HUBSPOT_USER)
    if owner_id is None:
        return _empty(on, next_on, words.NOT_LINKED)
    shown, scan = await my_month(session, owner_id, month)
    if shown is None:
        today = now.astimezone(MELBOURNE).date()
        waiting = words.waiting(next_on, today) if next_on is not None else words.SCAN_OFF
        return _empty(on, next_on, waiting if on else words.SCAN_OFF)
    total, rows = await store.picks_page(
        session, owner_id=owner_id, month=shown, limit=limit, offset=offset
    )
    ids = [row.pick.hubspot_id for row in rows]
    nothing: dict[str, CompanyContext] = {}
    contexts = await on_its_own(
        session, "picks_context", lambda: today_context(session, ids, owner_id), nothing
    )
    property_ok = bool(leads)
    items = [
        AccountPickOut(
            rank=row.pick.rank,
            hubspot_id=row.pick.hubspot_id,
            company=row.name or row.pick.company_name,
            city=row.city,
            domain=row.domain,
            staff=row.staff,
            last_activity=row.last_activity,
            score=row.pick.score,
            jump=row.pick.jump,
            reasons=reasons_out(row.pick.reasons, property_ok=property_ok),
            context=context_of(contexts.get(row.pick.hubspot_id)),
        )
        for row in rows
    ]
    reason: str | None = None
    if total == 0:
        if scan is None or owner_id not in scan.owner_ids:
            reason = words.NOT_IN_SCAN
        elif scan.status == "running":
            reason = words.PICKING
        else:
            reason = words.NO_CHANGE
    return AccountPicksPage(
        month=shown,
        scan=scan_out(scan) if scan is not None else None,
        scan_on=on,
        next_scan_on=next_on,
        total=total,
        items=items,
        empty_reason=reason,
    )


async def pick_ids(session: AsyncSession, auth: AuthContext | None) -> list[str]:
    """My companies worth a call, from the newest month that covers me. None without a HubSpot
    user."""
    owner_id = auth.user.hubspot_owner_id if auth is not None else None
    if owner_id is None:
        return []
    shown, _ = await my_month(session, owner_id, None)
    if shown is None:
        return []
    return await store.pick_ids(session, owner_id=owner_id, month=shown)
