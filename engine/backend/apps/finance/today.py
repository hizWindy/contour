"""Finance's items on Today (PLAN-V35 T2-4, through Today's hook, `core/today_items.py`).

- **"N claims to approve"**, in Waiting on you, for an approver who may decide (the Approve
  claims tick, signed in, not a Viewer). N is the claims that are Sent, without the approver's
  own: they can never approve those (`claim_store.to_approve`, the one count Home's Finance card
  reads too). Its line says how long the oldest has waited. It opens the approver's list on
  Sent. With none to approve, there is no item.

**The number is said once.** The website puts an item's `count` in front of its `title` when
the count is above 1, and shows the title alone otherwise (`itemTitleWords`). So for many
claims the title is "claims to approve" with the count beside it ("32 claims to approve"), and
for one it is "1 claim to approve" with no count. An item whose title already holds its number,
like the card statement's, sends no count.
- **"Claim sent back: fix it"**, in Next up, for the claim's own person: one item for each of
  their claims that was sent back (the 4 that have waited longest). Its line is what the claim
  was for, its amount, and what needs fixing. It opens that claim.

- **"Card statement: 37 lines to code, due Tue"** (PLAN-V35 T3-5), in Waiting on you, for
  someone who codes the card statement (the tick, signed in, not a Viewer). It is about one
  month: the oldest month that still has lines not exported, from the 1st working day of the
  month after it until every line is exported. While lines are To code it counts those; once all
  are coded it says "83 lines to export". Its line names the month and what else is left. It
  opens Card coding on that month with the same filter. Past its due day it says "was due" and
  weighs more. It is one thing (one statement), so it has no `count`: its title says the number.
  - **"Card statement: load November's, due Tue"**: when last month has no statement yet, from
    the 1st working day of this month to its end, and only once a statement was loaded here
    before, so a team that doesn't code its card in Contour is never asked (TBC).

Fixed rules: it reads Finance's own tables, never Claude and never HubSpot, and writes nothing.
The words are the person's own claim and the approver's note, both saved with any email address
hidden (`claims.py`). A card item holds counts, a month and a day only: never a card line's
words.
"""

from datetime import date, datetime, time
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import claim_store, links, statement_store
from apps.finance.schemas import to_dollars
from apps.finance.statement_store import Stats
from apps.finance.tables import Claim
from core.claim_flags import MELBOURNE, WAIT_DAYS, days_waited, melbourne_day
from core.prefs.service import effective_settings
from core.today_items import COUNT_MAX, LINE_MAX, TodayAsk, TodayItem
from core.working_days import previous_month, statement_due, statement_opens

APPROVE: Final = "finance.approve"
TO_APPROVE: Final = "claims_to_approve"
SENT_BACK: Final = "claim_sent_back"
SENT_BACK_TITLE: Final = "Claim sent back: fix it"
SENT_BACK_MOST: Final = 4  # with "claims to approve", a project's 5 items at most
CARD: Final = "finance.card_coding"
CARD_STATEMENT: Final = "card_statement"
CARD_DUE_AT: Final = time(17, 0)  # due by the end of its working day (TBC), as Ops' handovers
CARD_WEIGHT: Final = 50
CARD_LATE_WEIGHT: Final = 75  # on its due day and after: it stays when Today is full
OPEN_MONTHS_READ: Final = 6  # the oldest open months looked at for the one that has opened
WEEK: Final = 6  # a due day this near is said by its weekday


def waited(days: int) -> str:
    """How long the oldest claim has waited, in whole Melbourne days."""
    if days <= 0:
        return "The oldest was sent today"
    return f"The oldest has waited {days} day{'' if days == 1 else 's'}"


def to_approve_words(count: int) -> tuple[str, int | None]:
    """The title and the count of "claims to approve" (see the module text): the website says
    the count first when there is one. ("claims to approve", 32) reads "32 claims to approve";
    one claim is ("1 claim to approve", None)."""
    if count == 1:
        return "1 claim to approve", None
    return "claims to approve", min(count, COUNT_MAX)


def sent_back_line(claim: Claim) -> str:
    """What the claim was for, its amount, and what needs fixing, on one line."""
    start = f"{claim.what_for} (A${to_dollars(claim.amount_cents):,.2f})"
    note = " ".join((claim.send_back_note or "").split())
    line = f"{start}: {note}" if note else start
    return line if len(line) <= LINE_MAX else f"{line[: LINE_MAX - 1].rstrip()}…"


def due_words(due: date, today: date) -> str:
    """ "due today", "due Tue" (within a week), "due 7 Jan", or "was due 7 Dec"."""
    days = (due - today).days
    if days < 0:
        return f"was due {due.day} {due:%b}"
    if days == 0:
        return "due today"
    return f"due {due:%a}" if days <= WEEK else f"due {due.day} {due:%b}"


def _many(count: int, one: str, many: str) -> str:
    return f"{count:,} {one if count == 1 else many}"


def card_item(month: date, stats: Stats | None, today: date, working_day: int) -> TodayItem | None:
    """The card statement's item for one month (see the module text). `stats` is None when the
    month has no statement yet. None: nothing to do for it today."""
    if today < statement_opens(month):
        return None
    due = statement_due(month, working_day)
    when = due_words(due, today)
    name = f"{month:%B %Y}"

    def item(title: str, line: str, button: str, *, status: str | None = None) -> TodayItem:
        return TodayItem(
            key=f"{CARD_STATEMENT}:{links.month_text(month)}",
            kind=CARD_STATEMENT,
            title=title,
            link=links.card_list(month, {"status": status} if status else None),
            place="waiting",
            line=line,
            due_at=datetime.combine(due, CARD_DUE_AT, tzinfo=MELBOURNE),
            weight=CARD_LATE_WEIGHT if today >= due else CARD_WEIGHT,
            button=button,
            needs=(CARD,),
        )

    if stats is None:
        return item(
            f"Card statement: load {month:%B}'s, {when}",
            f"{name} has no card statement yet.",
            "Load",
        )
    if stats.lines <= stats.exported:
        return None  # closed
    missing = (
        f"{_many(stats.missing_receipts, 'receipt', 'receipts')} missing"
        if stats.missing_receipts
        else None
    )
    if stats.to_code:
        ready = f"{stats.coded:,} coded and ready to export" if stats.coded else None
        return item(
            f"Card statement: {_many(stats.to_code, 'line', 'lines')} to code, {when}",
            ". ".join(part for part in (name, ready, missing) if part) + ".",
            "Code",
            status="to_code",
        )
    return item(
        f"Card statement: {_many(stats.coded, 'line', 'lines')} to export, {when}",
        ". ".join(part for part in (name, "Every line is coded", missing) if part) + ".",
        "Export",
        status="coded",
    )


async def card_items(session: AsyncSession, now: datetime) -> list[TodayItem]:
    """The one card statement item, if there is one today (see the module text). The due day is
    the setting as Admin has it now."""
    today = melbourne_day(now)
    working_day = (await effective_settings(session)).card_export_working_day
    open_months = await statement_store.open_months(session, limit=OPEN_MONTHS_READ)
    for month, stats in open_months.items():  # the oldest first
        found = card_item(month, stats, today, working_day)
        if found is not None:
            return [found]
    last_month = previous_month(today)
    if await statement_store.loaded_months(session, [last_month]):
        return []  # loaded, and every line exported: closed
    if not await statement_store.any_statement(session):
        return []  # nobody codes the card here yet
    found = card_item(last_month, None, today, working_day)
    return [found] if found is not None else []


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
            title, shown = to_approve_words(count)
            found.append(
                TodayItem(
                    key=TO_APPROVE,
                    kind=TO_APPROVE,
                    title=title,
                    link=links.approve_list({"status": "sent"}),
                    place="waiting",
                    line=waited(days),
                    weight=70 if days >= WAIT_DAYS else 50,  # a long wait stays when Today is full
                    count=shown,
                    button="Approve",
                    needs=(APPROVE,),
                )
            )
    if ask.may(CARD) and not ask.viewer:
        found.extend(await card_items(session, ask.now))
    return found
