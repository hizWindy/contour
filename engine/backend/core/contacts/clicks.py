"""The click log and each month's cap (PLAN-V34 T5-3, choice 37).

A click is booked before anything is sent (`reserve`): its price counts against this Melbourne
month's credits of its kind (`contact_email_month_credits`, `contact_phone_month_credits`), under a
lock, so two clicks at once can't both take the last credits. A cap of 0 (the default) means off:
every click is refused with the cap's words. Once the service answers, the row is settled
(`settle`): found keeps its price; nothing found or a refusal gives it back; an answer that may
have been charged (a timeout, a lost connection) keeps it, like Core Signal's own call log. A
phone's row stays `asked` until Signal Hire's callback settles it.

The rows hold who asked, when, the project, its reference, the company's name, the kind, how it
went and the credits. Never the email or the phone. The caller commits.
"""

import uuid
from datetime import datetime, timedelta
from typing import Final

from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.contacts.models import ClickStatus, ContactClick, ContactKind
from core.coresignal.ledger import MONTH_ZONE, month_of

CLICKS_LOCK: Final = 7_244_634  # one lock for every click's booking (pg_advisory_xact_lock)
COMPANY_CHARS: Final = 200
REF_CHARS: Final = 80


class CreditsUsedUp(Exception):
    """This month's credits for the kind are used up, or its cap is 0 (off)."""

    def __init__(self, kind: ContactKind) -> None:
        super().__init__(kind)
        self.kind = kind


def month_start(now: datetime) -> datetime:
    """The first moment of `now`'s Melbourne month, as a UTC-aware time."""
    first = month_of(now).first
    return datetime(first.year, first.month, 1, tzinfo=MONTH_ZONE)


async def month_used(session: AsyncSession, kind: ContactKind, now: datetime) -> int:
    """The credits this Melbourne month's clicks of `kind` cost, or hold while asked."""
    start = month_start(now)
    end = (start + timedelta(days=32)).replace(day=1)
    used = await session.scalar(
        select(func.coalesce(func.sum(ContactClick.credits), 0)).where(
            ContactClick.kind == kind, ContactClick.at >= start, ContactClick.at < end
        )
    )
    return int(used or 0)


async def used_up(
    session: AsyncSession, kind: ContactKind, *, price: int, cap: int, now: datetime
) -> bool:
    """Whether one more click of `kind` wouldn't fit this month's cap (always, with a cap of 0)."""
    return cap <= 0 or await month_used(session, kind, now) + price > cap


async def reserve(
    session: AsyncSession,
    *,
    kind: ContactKind,
    price: int,
    cap: int,
    user_id: uuid.UUID | None,
    app: str,
    ref: str,
    company: str,
    now: datetime,
) -> ContactClick:
    """Books one click at its price, under the lock, and commits. Raises `CreditsUsedUp` when it
    doesn't fit this month's cap; nothing is booked then."""
    await session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": CLICKS_LOCK})
    if await used_up(session, kind, price=price, cap=cap, now=now):
        await session.rollback()
        raise CreditsUsedUp(kind)
    click = ContactClick(
        at=now,
        user_id=user_id,
        app=app,
        ref=ref[:REF_CHARS],
        company=(company or "-")[:COMPANY_CHARS],
        kind=kind,
        status="asked",
        credits=price,
    )
    session.add(click)
    await session.commit()
    return click


async def settle(
    session: AsyncSession, click_id: int, *, status: ClickStatus, credits: int
) -> None:
    """How one click went, and what it cost. Commits."""
    await session.execute(
        update(ContactClick)
        .where(ContactClick.id == click_id)
        .values(status=status, credits=max(0, credits))
        .execution_options(synchronize_session=False)
    )
    await session.commit()
