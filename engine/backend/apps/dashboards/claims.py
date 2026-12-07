"""Claims (PLAN-V35 T2-5, choice 37): "Are staff paid back quickly, and is the spending within
policy?" For the people who approve and pay claims, and for Levi.

It counts Finance's claims through core's hook (`core/dashboard_facts.py`, `ClaimFact`: ids,
cents, days, steps and categories; never what a claim was for, a note or a receipt). Reporting
never imports Finance. Nothing here writes: every number and bar carries a link that opens
Finance's list with the same filter, and the work is done there.

- **The four KPIs** (`CLAIMS_KPIS`):
  - **Days to repay**, the headline: the median of the Melbourne days from when a claim was
    sent to its pay date, over the claims paid in the last 30 days. Lower is better. Its goal is
    a setting (`claims_days_to_repay_target`, 7 to start): at or under it is On track, less
    than 15% over is Watch, further is Behind. A claim that was sent back and sent again counts
    from when it was last sent (TBC).
  - **Money waiting**: the claims that are Sent or Approved and not paid yet, in dollars, with
    how many. No target.
  - **Paid this month**: what was paid with a pay date in this Melbourne month so far, against
    the same point last month. No target.
  - **Problems to check**: the claims not paid yet (Sent or Approved) with a flag: no receipt,
    over the claim limit, or waiting 8 days or more (`core/claim_flags.py`, the same rule
    Finance's list uses). None is On track; one or more is Needs you.
- **The main chart** (`waiting_by_age`): the money waiting by how long ago each claim was sent:
  0 to 2 days, 3 to 7 days, 8 days or more (Melbourne days). The last bar is the one to worry
  about.
- **The side chart** (`spend_by_category`): what was spent in each category this month beside
  last month, by the day of the spend, over the claims that are Sent, Approved or Paid.
- **Do next**: the claims that wait to be approved, the longest wait first, 8 at most. Each row
  is the person's name, the amount, the category and the wait, and it opens that claim in
  Finance. Only someone who may approve it gets the row (`actions.for_person`): the Approve
  claims tick, not a Viewer, and never the claim's own person.
- **The answer line**: the verdict from Days to repay, then "Claims paid in the last 30 days
  took 4 days, against a goal of 7. A$1,240 is waiting in 12 claims. 3 claims need a check."
- **Today only**: Money waiting and Problems to check have no trend and no change. How a claim
  stood on an earlier day isn't kept, so their earlier points are empty.
- **Whole team only**: a claim has no HubSpot owner, so there is no Just me.
- **Only an approver gets a way in** (`for_reader`): the report is counted once for everyone,
  then a reader without the Approve claims tick (`finance.approve`) gets the same numbers with
  no `link` on a card, a bar or a row, and without each chart's "Click ..." sentence: Finance's
  list would refuse them. The Overview's Claims card is fitted the same way.

Pure code: it runs in a thread, from `ClaimsFacts`.
"""

import uuid
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Final
from urllib.parse import urlencode

from apps.dashboards.facts import Who, whole_team
from apps.dashboards.metrics import (
    STATUS_WORDS,
    Evaluated,
    KpiSpec,
    Measure,
    answer_of,
    evaluate,
    light,
    median_of,
    verdict_of,
)
from apps.dashboards.schemas import (
    AnswerOut,
    BarOut,
    BarsChart,
    Chart,
    CompanyRef,
    DashboardOut,
    RowOut,
    Scope,
)
from apps.dashboards.words import count_text, melbourne_day, money_text, plural
from core.claim_flags import OPEN_STATUSES, WAIT_DAYS, Flag, days_waited, flags_of, limit_cents
from core.claim_flags import words as flag_words
from core.config import Settings
from core.dashboard_facts import ClaimFact

TITLE: Final = "Claims"
QUESTION: Final = "Are staff paid back quickly, and is the spending within policy?"
SCOPES: Final[tuple[Scope, ...]] = ("team",)

REPAY_DAYS: Final = 30  # Days to repay looks at the claims paid in the last 30 days
SPEND_STATUSES: Final = ("sent", "approved", "paid")  # what counts as spending
DO_NEXT_MAX: Final = 8
BARS_MAX: Final = 25
CENTS: Final = Decimal(100)
SOMEONE: Final = "Someone who has left"

# Finance's page for the approvers (`apps/finance/links.py` makes the same addresses; a test
# checks the two agree). Its query is the list's own filters.
APPROVE_PAGE: Final = "/finance/approve"
OPEN_FILTER: Final = {"status": list(OPEN_STATUSES)}

APPROVE_TICK: Final = "finance.approve"  # who can open Finance's list, and so gets the links

AGE_KEY: Final = "waiting_by_age"
AGE_TITLE: Final = "Money waiting, by how long"
# How to read a chart, then how to open what it shows: the second is only for someone who can.
AGE_READ: Final = (
    "Each bar is the money in claims that are sent or approved and not paid yet, by the days "
    "since each was sent. The last bar should be empty: those have waited 8 days or more."
)
OPEN_HOW: Final = "Click a bar to open its claims in Finance."
AGE_HOW: Final = f"{AGE_READ} {OPEN_HOW}"
SPEND_KEY: Final = "spend_by_category"
SPEND_TITLE: Final = "Spend by category"
SPEND_READ: Final = (
    "Each bar is what was spent in a category this month, by the day of the spend, beside last "
    "month. It counts claims that are sent, approved or paid."
)
SPEND_HOW: Final = f"{SPEND_READ} {OPEN_HOW}"
READ_ONLY_HOW: Final = {AGE_KEY: AGE_READ, SPEND_KEY: SPEND_READ}
NOT_ON: Final = "Claims aren't on here yet, so there is nothing to count."

# A flag inside a sentence, like "2 no receipt, 1 over the limit".
FLAG_SAID: Final[dict[Flag, str]] = {
    "no_receipt": "no receipt",
    "over_limit": "over the limit",
    "waiting": "waiting 8 days",
}

# The bars of the main chart: its key (the list's `age` filter), its label, and its days.
AGES: Final[tuple[tuple[str, str, int, int | None], ...]] = (
    ("0-2", "0 to 2 days", 0, 2),
    ("3-7", "3 to 7 days", 3, 7),
    ("8+", "8 days or more", WAIT_DAYS, None),
)


def approve_link(filters: Mapping[str, str | Sequence[str]]) -> str:
    """Finance's list for the approvers, with these filters (a list repeats its name)."""
    return f"{APPROVE_PAGE}?{urlencode(filters, doseq=True)}"


def claim_link(claim_id: str) -> str:
    """Finance's list for the approvers, with one claim open."""
    return f"{APPROVE_PAGE}?{urlencode({'claim': claim_id})}"


def dollars(cents: int) -> Decimal:
    """Whole cents as exact dollars."""
    return (Decimal(cents) / CENTS).quantize(Decimal("0.01"))


def exact_money(cents: int) -> str:
    """A claim's amount to the cent, like "A$84.50": a row is about one claim."""
    return f"A${dollars(cents):,.2f}"


def month_start(day: date) -> date:
    return day.replace(day=1)


def month_before(day: date) -> date:
    """The first day of the month before this day's."""
    return month_start(month_start(day) - timedelta(days=1))


def same_point_last_month(now: datetime) -> datetime:
    """The same day of the month before, or that month's last day when it is shorter (31 March
    looks at 28 February). The time of day stays."""
    today = melbourne_day(now)
    first = month_before(today)
    last = month_start(today) - timedelta(days=1)
    day = min(today.day, last.day)
    return now - timedelta(days=(today - first.replace(day=day)).days)


@dataclass(frozen=True)
class ClaimsFacts:
    """Everything Claims counts from, as of `now`."""

    now: datetime
    claims: tuple[ClaimFact, ...]
    names: Mapping[uuid.UUID, str]  # each claimant's name, from `core.users`
    counted: bool = True  # a project gives its claims (Finance is on)


class ClaimsIndex:
    """The claims sorted once, so each count is quick at any day of the trend."""

    def __init__(self, facts: ClaimsFacts, settings: Settings) -> None:
        self.facts = facts
        self.now = facts.now
        self.today = melbourne_day(facts.now)
        self.limit = limit_cents(settings.claim_limit_aud)
        ordered = sorted(facts.claims, key=lambda claim: (claim.sent_at, claim.id))
        # Not paid yet and with Finance: the longest wait first.
        self.waiting = [claim for claim in ordered if claim.status in OPEN_STATUSES]
        self.to_approve = [claim for claim in ordered if claim.status == "sent"]
        self.paid = sorted(
            (claim for claim in ordered if claim.status == "paid" and claim.paid_on is not None),
            key=lambda claim: (claim.paid_on, claim.id),
        )
        self.spent = [claim for claim in ordered if claim.status in SPEND_STATUSES]

    def paid_between(self, first: date, last: date) -> list[ClaimFact]:
        """The claims with a pay date from `first` to `last`, both included."""
        return [
            claim
            for claim in self.paid
            if claim.paid_on is not None and first <= claim.paid_on <= last
        ]

    def flags(self, claim: ClaimFact) -> tuple[Flag, ...]:
        return flags_of(
            status=claim.status,
            amount_cents=claim.amount_cents,
            has_receipt=claim.has_receipt,
            sent_at=claim.sent_at,
            now=self.now,
            limit=self.limit,
        )

    def flagged(self) -> list[ClaimFact]:
        """The claims not paid yet that have a flag, the longest wait first."""
        return [claim for claim in self.waiting if self.flags(claim)]


def _cents(claims: Sequence[ClaimFact]) -> int:
    return sum(claim.amount_cents for claim in claims)


def _ids(claims: Sequence[ClaimFact]) -> tuple[str, ...]:
    return tuple(claim.id for claim in claims)


# --- The four KPIs -------------------------------------------------------------------------------


def repaid_in(index: ClaimsIndex, as_of: datetime) -> list[ClaimFact]:
    """The claims paid in the 30 Melbourne days up to that day."""
    last = melbourne_day(as_of)
    return index.paid_between(last - timedelta(days=REPAY_DAYS - 1), last)


def days_to_repay(index: ClaimsIndex, who: Who, as_of: datetime) -> Measure:
    """The median Melbourne days from sent to paid, over the claims paid in the last 30 days."""
    paid = repaid_in(index, as_of)
    days = [
        max((claim.paid_on - melbourne_day(claim.sent_at)).days, 0)
        for claim in paid
        if claim.paid_on is not None
    ]
    value = median_of(days)
    said = None if value is None else f"{count_text(value)} {plural(int(value), 'day', 'days')}"
    return Measure(value, sample=len(days), items=_ids(paid), words=said)


def money_waiting(index: ClaimsIndex, who: Who, as_of: datetime) -> Measure:
    """The money in claims sent or approved and not paid yet. Today only: how a claim stood on
    an earlier day isn't kept."""
    if as_of != index.now:
        return Measure(None)
    return Measure(dollars(_cents(index.waiting)), items=_ids(index.waiting))


def paid_this_month(index: ClaimsIndex, who: Who, as_of: datetime) -> Measure:
    """What was paid with a pay date in that day's Melbourne month, up to that day."""
    last = melbourne_day(as_of)
    paid = index.paid_between(month_start(last), last)
    return Measure(dollars(_cents(paid)), items=_ids(paid))


def problems(index: ClaimsIndex, who: Who, as_of: datetime) -> Measure:
    """The claims not paid yet with a flag. Today only, as money waiting."""
    if as_of != index.now:
        return Measure(None)
    flagged = index.flagged()
    return Measure(Decimal(len(flagged)), items=_ids(flagged))


def _repay_note(measure: Measure, index: ClaimsIndex, who: Who) -> str | None:
    count = measure.sample or 0
    if not count:
        return f"No claim was paid in the last {REPAY_DAYS} days."
    return f"From {count} {plural(count, 'claim', 'claims')} paid."


def _waiting_note(measure: Measure, index: ClaimsIndex, who: Who) -> str | None:
    count = len(index.waiting)
    if not count:
        return "No claim is waiting."
    to_approve = len(index.to_approve)
    approved = count - to_approve
    return (
        f"{count} {plural(count, 'claim', 'claims')}: {to_approve} to approve, "
        f"{approved} approved and not paid."
    )


def _paid_note(measure: Measure, index: ClaimsIndex, who: Who) -> str | None:
    count = len(measure.items)
    return f"{count} {plural(count, 'claim', 'claims')}." if count else None


def _problems_note(measure: Measure, index: ClaimsIndex, who: Who) -> str | None:
    flagged = index.flagged()
    if not flagged:
        return None
    counts: dict[Flag, int] = defaultdict(int)
    for claim in flagged:
        for flag in index.flags(claim):
            counts[flag] += 1
    parts = [f"{counts[flag]} {said}" for flag, said in FLAG_SAID.items() if counts.get(flag)]
    return f"{', '.join(parts)}." if parts else None


def _problems_meaning(settings: Settings) -> str:
    limit = money_text(Decimal(settings.claim_limit_aud))
    return f"Not paid yet, with no receipt, over {limit}, or waiting {WAIT_DAYS} days or more"


def _goal_words(target: Decimal) -> str:
    days = int(target)
    return f"Goal: {days} {plural(days, 'day', 'days')} or fewer"


DAYS_TO_REPAY: Final = KpiSpec[ClaimsIndex](
    key="days_to_repay",
    name="Days to repay",
    meaning="From sending a claim to being paid, the median",
    period=f"Last {REPAY_DAYS} days",
    unit="count",
    count=days_to_repay,
    rule="target",
    change_days=REPAY_DAYS,
    change_words=f"the {REPAY_DAYS} days before",
    target_setting="claims_days_to_repay_target",
    higher_is_better=False,
    note=_repay_note,
    target_words=_goal_words,
)

MONEY_WAITING: Final = KpiSpec[ClaimsIndex](
    key="money_waiting",
    name="Money waiting",
    meaning="Claims sent or approved, and not paid yet",
    period=None,
    unit="aud",
    count=money_waiting,
    rule="target",  # with no target setting: a number, never a status
    change_days=7,
    change_words="a week ago",
    note=_waiting_note,
)

PAID_THIS_MONTH: Final = KpiSpec[ClaimsIndex](
    key="paid_this_month",
    name="Paid this month",
    meaning="Claims paid, by their pay date",
    period="This month",
    unit="aud",
    count=paid_this_month,
    rule="target",  # with no target setting: a number, never a status
    change_days=REPAY_DAYS,
    change_words="the same point last month",
    change_at=same_point_last_month,
    note=_paid_note,
)

PROBLEMS: Final = KpiSpec[ClaimsIndex](
    key="problems_to_check",
    name="Problems to check",
    meaning="Not paid yet, with no receipt, over the limit, or waiting 8 days or more",
    period=None,
    unit="count",
    count=problems,
    rule="problems",
    change_days=7,
    change_words="a week ago",
    note=_problems_note,
    meaning_for=_problems_meaning,
)

# The headline first: the answer rests on it.
CLAIMS_KPIS: Final[tuple[KpiSpec[ClaimsIndex], ...]] = (
    DAYS_TO_REPAY,
    MONEY_WAITING,
    PAID_THIS_MONTH,
    PROBLEMS,
)


def kpi_links(today: date) -> dict[str, str]:
    """Each card's list in Finance, with the filter the number counts."""
    return {
        "days_to_repay": approve_link({"status": "paid", "paid_days": str(REPAY_DAYS)}),
        "money_waiting": approve_link(OPEN_FILTER),
        "paid_this_month": approve_link({"status": "paid", "paid_month": f"{today:%Y-%m}"}),
        "problems_to_check": approve_link({"flag": "any", **OPEN_FILTER}),
    }


# --- The charts ----------------------------------------------------------------------------------


def age_chart(index: ClaimsIndex) -> BarsChart:
    """The money waiting by the days since each claim was sent (see the module text)."""
    bars: list[BarOut] = []
    for key, label, first, last in AGES:
        claims = [
            claim
            for claim in index.waiting
            if first <= days_waited(claim.sent_at, index.now)
            and (last is None or days_waited(claim.sent_at, index.now) <= last)
        ]
        value = dollars(_cents(claims))
        late = key == AGES[-1][0] and bool(claims)
        bars.append(
            BarOut(
                key=key,
                label=label,
                value=value,
                value_text=money_text(value),
                target=None,
                status="needs_you" if late else None,
                rows_total=len(claims),
                link=approve_link({**OPEN_FILTER, "age": key}),
            )
        )
    return BarsChart(
        key=AGE_KEY,
        title=AGE_TITLE,
        how_to_read=AGE_HOW,
        bars=bars,
        target=None,
        target_line=None,
        more=0,
    )


def spend_chart(index: ClaimsIndex) -> BarsChart:
    """What was spent in each category this month beside last month (see the module text)."""
    this_month = month_start(index.today)
    last_month = month_before(index.today)
    now_cents: dict[str, int] = defaultdict(int)
    then_cents: dict[str, int] = defaultdict(int)
    counts: dict[str, int] = defaultdict(int)
    names: dict[str, str] = {}
    for claim in index.spent:
        if claim.spent_on > index.today or claim.spent_on < last_month:
            continue
        names[claim.category] = claim.category_name
        if claim.spent_on >= this_month:
            now_cents[claim.category] += claim.amount_cents
            counts[claim.category] += 1
        else:
            then_cents[claim.category] += claim.amount_cents
    keys = sorted(
        names, key=lambda key: (-now_cents[key], -then_cents[key], names[key].lower(), key)
    )
    bars = [
        BarOut(
            key=key,
            label=names[key],
            value=dollars(now_cents[key]),
            value_text=money_text(dollars(now_cents[key])),
            target=None,
            status=None,
            rows_total=counts[key],
            link=approve_link(
                {"category": key, "month": f"{this_month:%Y-%m}", "status": list(SPEND_STATUSES)}
            ),
            previous=dollars(then_cents[key]),
            previous_text=money_text(dollars(then_cents[key])),
        )
        for key in keys
    ]
    return BarsChart(
        key=SPEND_KEY,
        title=SPEND_TITLE,
        how_to_read=SPEND_HOW,
        bars=bars[:BARS_MAX],
        target=None,
        target_line=None,
        more=max(len(bars) - BARS_MAX, 0),
        value_label=f"{this_month:%B}",
        previous_label=f"{last_month:%B}",
    )


# --- Do next -------------------------------------------------------------------------------------


def _waited(days: int) -> str:
    if days <= 0:
        return "sent today"
    return "sent yesterday" if days == 1 else f"sent {days} days ago"


def claim_row(index: ClaimsIndex, claim: ClaimFact) -> RowOut:
    """One claim to approve: who it is for, its amount, its category and its wait. It opens the
    claim in Finance; Reporting changes nothing."""
    days = days_waited(claim.sent_at, index.now)
    flags = flag_words(index.flags(claim))
    line = f"{exact_money(claim.amount_cents)} for {claim.category_name}, {_waited(days)}."
    if flags:
        line = f"{line} {', '.join(flags)}."
    return RowOut(
        key=f"claim:{claim.id}",
        kind="claim",
        company=CompanyRef(
            hubspot_id="",
            name=index.facts.names.get(claim.person_id, SOMEONE),
            hubspot_url=None,
            link=claim_link(claim.id),
        ),
        owner_id=None,
        owner=None,
        line=line,
        at=claim.sent_at,
        meeting_id=None,
        contact_id=None,
        deal_id=None,
        form_id=None,
        actions=[],
        person_id=claim.person_id,
    )


def do_next(index: ClaimsIndex) -> list[RowOut]:
    """The claims that wait to be approved, the longest wait first, 8 at most."""
    return [claim_row(index, claim) for claim in index.to_approve[:DO_NEXT_MAX]]


# --- Who gets the links --------------------------------------------------------------------------


def opens_approve(link: str | None) -> bool:
    """This address opens Finance's list for the approvers, or one claim in it."""
    return link is not None and (link == APPROVE_PAGE or link.startswith(f"{APPROVE_PAGE}?"))


def _plain_row(found: RowOut) -> RowOut:
    """A claim's row whose name opens nothing."""
    if not opens_approve(found.company.link):
        return found
    return found.model_copy(update={"company": found.company.model_copy(update={"link": None})})


def _plain_chart(chart: Chart) -> Chart:
    """A Claims chart whose bars open nothing, read without its "Click ..." sentence."""
    if not isinstance(chart, BarsChart) or chart.key not in READ_ONLY_HOW:
        return chart
    bars = [bar.model_copy(update={"link": None}) for bar in chart.bars]
    return chart.model_copy(update={"bars": bars, "how_to_read": READ_ONLY_HOW[chart.key]})


def for_reader(dashboard: DashboardOut, *, opens: bool) -> DashboardOut:
    """The report as this reader gets it. `opens`: they can open Finance's list for the
    approvers (the `finance.approve` tick, or sign-in is off), so everything stays. Anyone else
    gets the same numbers with nothing that opens that list (see the module text). It fits the
    Overview too, which shows the Claims report's headline card. A report with no way into the
    list comes back as it is."""
    if opens:
        return dashboard
    return dashboard.model_copy(
        update={
            "kpis": [
                found.model_copy(update={"link": None}) if opens_approve(found.link) else found
                for found in dashboard.kpis
            ],
            "charts": [_plain_chart(chart) for chart in dashboard.charts],
            "do_next": [_plain_row(found) for found in dashboard.do_next],
        }
    )


# --- The answer, and the whole dashboard ---------------------------------------------------------


def answer(cards: Sequence[Evaluated], index: ClaimsIndex) -> AnswerOut:
    """ "On track. Claims paid in the last 30 days took 4 days, against a goal of 7. A$1,240 is
    waiting in 12 claims. 3 claims need a check." """
    headline, others = cards[0], cards[1:]
    verdict = verdict_of(headline.status, others_amber=any(card.card.amber for card in others))
    took = headline.measure
    if took.value is None:
        repaid = f"No claim was paid in the last {REPAY_DAYS} days."
    else:
        target = headline.card.target
        goal = f", against a goal of {count_text(target)}" if target is not None else ""
        repaid = f"Claims paid in the last {REPAY_DAYS} days took {took.words}{goal}."
    count = len(index.waiting)
    if count:
        cents = _cents(index.waiting)
        many = f"{count} {plural(count, 'claim', 'claims')}"
        waiting = f"{money_text(dollars(cents))} is waiting in {many}."
    else:
        waiting = "No claim is waiting."
    flagged = len(index.flagged())
    check = (
        f"{flagged} {plural(flagged, 'claim needs', 'claims need')} a check." if flagged else None
    )
    return answer_of(verdict, [repaid, waiting, check])


def build(facts: ClaimsFacts, scope: Scope, settings: Settings) -> DashboardOut:
    """Claims, counted from the facts. Pure: it runs in a thread."""
    index = ClaimsIndex(facts, settings)
    who = whole_team()
    cards = [
        evaluate(spec, index, who, facts.now, settings, headline=number == 0)
        for number, spec in enumerate(CLAIMS_KPIS)
    ]
    links = kpi_links(index.today)
    headline = cards[0]
    return DashboardOut(
        key="claims",
        title=TITLE,
        question=QUESTION,
        scope=scope,
        scopes=list(SCOPES),
        answer=answer(cards, index),
        status=headline.status,
        status_word=STATUS_WORDS[headline.status] if headline.status is not None else None,
        amber=sum(1 for card in cards if card.card.amber),
        kpis=light([card.card.model_copy(update={"link": links[card.card.key]}) for card in cards]),
        charts=[age_chart(index), spend_chart(index)],
        do_next=do_next(index),
        notices=[] if facts.counted else [NOT_ON],
        counted_at=facts.now,
    )
