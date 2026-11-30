""" "Not now" on a deal's line in Today (PLAN-V29 T5-6, choice 37): `companies.deal_not_now`.

- **"Not now"** hides one deal's line in Today for 7 days (TBC), for the person who pressed it,
  and nobody else. Pressed again, the 7 days start again. "Show it again" (the toast's Undo)
  takes it away at once.
- **Who:** the Deals tick, never a Viewer (they see no deal lines in Today), and only a deal our
  copy has and the person may see (`visibility.may_see_deal`). With sign-in off, nobody signed in
  has one "Not now" of their own (`user_id` None).
- **Today** reads the deals a person has hidden now (`hidden_now`), one query.

No name of a deal, a company or a person goes to a log line here.
"""

import logging
import uuid
from datetime import datetime, timedelta
from typing import Final

from pydantic import Field
from sqlalchemy import ColumnElement, delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals import visibility
from apps.companies.deals.models import DealNotNow
from apps.companies.deals.update import deal_not_found
from apps.companies.deals.visibility import DealAccess
from core.api.models import OutModel
from core.auth.sessions import AuthContext
from core.hubspot.models import HubSpotDeal

log = logging.getLogger(__name__)

NOT_NOW_DAYS: Final = 7  # choice 37, TBC


class DealNotNowOut(OutModel):
    """A deal's line, hidden in Today for me until `hidden_until`."""

    deal_id: str = Field(description="HubSpot's deal id")
    hidden_until: datetime = Field(description="When the line shows in Today again (7 days on)")


def who(auth: AuthContext | None) -> uuid.UUID | None:
    """Whose "Not now" it is: the signed-in person, or nobody with sign-in off."""
    return auth.user.id if auth is not None else None


def _mine(user_id: uuid.UUID | None) -> ColumnElement[bool]:
    column = DealNotNow.user_id
    return column.is_(None) if user_id is None else column == user_id


async def hidden_now(
    session: AsyncSession, auth: AuthContext | None, now: datetime
) -> frozenset[str]:
    """The deals this person has hidden from Today until later than `now`."""
    rows = await session.scalars(
        select(DealNotNow.hubspot_deal_id).where(
            _mine(who(auth)),
            DealNotNow.hidden_until > now,
        )
    )
    return frozenset(rows)


async def _check(session: AsyncSession, auth: AuthContext | None, deal_id: str) -> None:
    """404 `deal_not_found` for a deal our copy hasn't, or one this person may not see."""
    deal = await session.get(HubSpotDeal, deal_id)
    if deal is None or not visibility.may_see_deal(DealAccess.of(auth), deal.owner_id):
        raise deal_not_found()


async def hide(
    session: AsyncSession, auth: AuthContext | None, deal_id: str, now: datetime
) -> DealNotNowOut:
    """Hides the deal's line in Today for 7 days, for this person. Commits."""
    await _check(session, auth, deal_id)
    until = now + timedelta(days=NOT_NOW_DAYS)
    statement = insert(DealNotNow).values(
        user_id=who(auth), hubspot_deal_id=deal_id, hidden_until=until
    )
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=["user_id", "hubspot_deal_id"],
            set_={"hidden_until": statement.excluded["hidden_until"]},
        )
    )
    await session.commit()
    log.info("deal_not_now", extra={"days": NOT_NOW_DAYS})
    return DealNotNowOut(deal_id=deal_id, hidden_until=until)


async def show_again(session: AsyncSession, auth: AuthContext | None, deal_id: str) -> None:
    """Takes this person's "Not now" on the deal away: its line shows in Today again. Commits.
    Nothing to take away is fine."""
    await _check(session, auth, deal_id)
    await session.execute(
        delete(DealNotNow).where(
            _mine(who(auth)),
            DealNotNow.hubspot_deal_id == deal_id,
        )
    )
    await session.commit()
