"""Finance's items on Today (PLAN-V35 T2-4, through Today's hook, `core/today_items.py`).

- **"N claims to approve"**, in Waiting on you, for an approver who may decide (the Approve
  claims tick, signed in, not a Viewer). N is the claims that are Sent, without the approver's
  own: they can never approve those. Its line says how long the oldest has waited. It opens the
  approver's list on Sent. With none to approve, there is no item.
- **"Claim sent back: fix it"**, in Next up, for the claim's own person: one item for each of
  their claims that was sent back (the 4 that have waited longest). Its line is what the claim
  was for, its amount, and what needs fixing. It opens that claim.

Fixed rules: it reads Finance's own table, never Claude and never HubSpot, and writes nothing.
The words are the person's own claim and the approver's note, both saved with any email address
hidden (`claims.py`).
"""

from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import claim_store, links
from apps.finance.schemas import to_dollars
from apps.finance.tables import Claim
from core.claim_flags import WAIT_DAYS, days_waited
from core.today_items import COUNT_MAX, LINE_MAX, TodayAsk, TodayItem

APPROVE: Final = "finance.approve"
TO_APPROVE: Final = "claims_to_approve"
SENT_BACK: Final = "claim_sent_back"
SENT_BACK_TITLE: Final = "Claim sent back: fix it"
SENT_BACK_MOST: Final = 4  # with "claims to approve", a project's 5 items at most


def waited(days: int) -> str:
    """How long the oldest claim has waited, in whole Melbourne days."""
    if days <= 0:
        return "The oldest was sent today"
    return f"The oldest has waited {days} day{'' if days == 1 else 's'}"


def to_approve_title(count: int) -> str:
    return f"{count:,} claim{'' if count == 1 else 's'} to approve"


def sent_back_line(claim: Claim) -> str:
    """What the claim was for, its amount, and what needs fixing, on one line."""
    start = f"{claim.what_for} (A${to_dollars(claim.amount_cents):,.2f})"
    note = " ".join((claim.send_back_note or "").split())
    line = f"{start}: {note}" if note else start
    return line if len(line) <= LINE_MAX else f"{line[: LINE_MAX - 1].rstrip()}…"


async def items(session: AsyncSession, ask: TodayAsk) -> list[TodayItem]:
    """This person's Finance items (see the module text). Nobody is "me" while sign-in is off:
    no items."""
    me = ask.user_id
    if me is None:
        return []
    found: list[TodayItem] = []
    for claim in await claim_store.sent_back_to(session, me, limit=SENT_BACK_MOST):
        found.append(
            TodayItem(
                key=f"{SENT_BACK}:{claim.id}",
                kind=SENT_BACK,
                title=SENT_BACK_TITLE,
                link=links.my_claim(claim.id),
                place="next_up",
                line=sent_back_line(claim),
                weight=60,
                button="Fix it",
            )
        )
    if ask.may(APPROVE) and not ask.viewer:
        count, oldest = await claim_store.to_approve(session, not_by=me)
        if count and oldest is not None:
            days = days_waited(oldest, ask.now)
            found.append(
                TodayItem(
                    key=TO_APPROVE,
                    kind=TO_APPROVE,
                    title=to_approve_title(count),
                    link=links.approve_list({"status": "sent"}),
                    place="waiting",
                    line=waited(days),
                    weight=70 if days >= WAIT_DAYS else 50,  # a long wait stays when Today is full
                    count=min(count, COUNT_MAX),
                    button="Approve",
                    needs=(APPROVE,),
                )
            )
    return found
