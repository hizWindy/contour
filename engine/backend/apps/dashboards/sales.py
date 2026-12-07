"""The Sales pipeline (PLAN-V30 T4-2, choice 25): "Will we hit this quarter's sales target, and
which deals need a push?" For Sales reps every day, and Levi on Mondays.

- **The four KPIs** are in `metrics.py` (`SALES_KPIS`): won this quarter (against its pace),
  pipeline cover, win rate and deals gone quiet. How each deal counts is in `facts.py` and
  `stages.py`. Deals gone quiet leads with the value at risk (`metrics.value_at_risk`, PLAN-V31
  choice 30): "A$240K at risk in 2 quiet deals", quiet or overdue deals, each once.
- **The main chart** (`pace`): the money won so far this quarter, day by day from its first day,
  against the target's pace, with a Today line and the forecast to the quarter's end: won plus
  the weighted open deals due by then. A click lists the deals won this quarter, the newest first.
- **The side chart** (`stages`): the open deals by stage group (Early stages, Proposal,
  Negotiation, On hold), in dollars, with what each group counts in this quarter's forecast and
  the HubSpot stages in it. A click lists its deals, the quiet ones first, then the biggest.
- **A deal's row** says what it needs, the first that applies (`need_of`): its close date passed
  (Move the date, Draft a nudge), gone quiet (Draft a nudge, Set a reminder), a proposal asked for
  (Send the proposal), a proposal in with no contact for a week (Draft a follow-up), or won in the
  last 7 days in the Sales Pipeline (Hand over to Ops: its job in Ops opens, made if it has none,
  PLAN-V35 T4-4). Any other deal has no button yet.
- **Do next**: at most 8 deals, taken in turn from five lists, each the most urgent first: close
  date passed (the longest first), gone quiet (the biggest first), a proposal asked for (the
  oldest ask first), a proposal to follow up (the longest without contact first), and won lately
  (the newest first).
- **The answer line**: the verdict from won this quarter against its pace (Probably while the
  forecast still reaches the target), then "A$900K won of A$1.5M this quarter. Forecast A$1.6M by
  31 Dec. 3 deals have gone quiet."
- **A quarter's first day**: nothing is due yet (the pace is A$0), so won this quarter has no
  status and the answer no verdict: "The quarter started today: A$0 won of A$1.5M so far. ..."
- **Just me** is the person's own deals. The quarter's target is the team's, so Just me has no
  target line, pace, cover or verdict, and the cards say so (TBC with Levi, L3). Its notices
  count the person's own deals too.
- **The notices** say what our copy can't count: no stages or no deals yet, deals at a stage it
  doesn't know or that HubSpot closes without a win or a loss, and won deals with no close date
  and no day they entered their stage, which fall in no quarter.

Pure code: it runs in a thread, from `SalesFacts` (`facts.py`).
"""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Final, Literal

from apps.dashboards.actions import action
from apps.dashboards.bd import company_ref, in_turn, owner_name, reminder
from apps.dashboards.facts import SalesDeal, SalesFacts, SalesIndex, Who, amount_of
from apps.dashboards.metrics import (
    SALES_KPIS,
    STATUS_WORDS,
    Evaluated,
    answer_of,
    biggest_first,
    evaluate,
    light,
    verdict_of,
)
from apps.dashboards.quarters import days_gone, quarter_days, quarter_start
from apps.dashboards.schemas import (
    ActionOut,
    AnswerOut,
    DashboardOut,
    DealRef,
    KpiOut,
    PaceChart,
    PacePoint,
    RowKind,
    RowOut,
    Scope,
    StageBar,
    StagesChart,
    StageSlice,
)
from apps.dashboards.stages import BUCKET_LABELS, OPEN_BUCKETS, OpenBucket
from apps.dashboards.words import (
    day_ago,
    day_start,
    melbourne_day,
    money_text,
    percent_text,
    plural,
    short_day,
)
from core.config import Settings
from core.hubspot.deal_stages import is_main_pipeline

TITLE: Final = "Sales pipeline"
QUESTION: Final = "Will we hit this quarter's sales target, and which deals need a push?"
SCOPES: Final[tuple[Scope, ...]] = ("team", "me")

FOLLOW_UP_DAYS: Final = 7  # a proposal in with no contact this long wants a follow-up (TBC)
HAND_OVER_DAYS: Final = 7  # a deal won this lately is handed over to Ops (TBC)
ROWS_MAX: Final = 25  # each click list
DO_NEXT_MAX: Final = 8

PACE_TITLE: Final = "Won this quarter against the target's pace"
PACE_HOW: Final = (
    "The rising line is the money won so far. The straight line is where we should be each day "
    "to reach the target. After Today, the forecast: won plus the weighted open deals due by the "
    "quarter's end. Click to see the deals won."
)
STAGES_TITLE: Final = "Open deals by stage"
STAGES_HOW: Final = (
    "Each bar is the open deals at those stages, in dollars. The darker part is what they count "
    "in this quarter's forecast: their stage's share of the deals due by {end}. Click a bar to "
    "see its deals, the quiet ones first."
)
NO_STAGES: Final = (
    "Our HubSpot copy doesn't have the deal stages yet, so no deal counts as open. The next full "
    "HubSpot sync brings them."
)
NO_DEALS: Final = "Our HubSpot copy has no deals in the Sales or Whales Pipeline yet."

# What a deal needs, the first that applies (see the module text).
Need = Literal["late", "quiet", "proposal", "follow_up", "won"]
KINDS: Final[dict[Need | None, RowKind]] = {
    "late": "late_deal",
    "quiet": "quiet_deal",
    "proposal": "proposal",
    "follow_up": "deal_follow_up",
    "won": "won_deal",
    None: "deal",
}


# --- What a deal needs, and its row ------------------------------------------------------------


def wants_follow_up(index: SalesIndex, deal: SalesDeal) -> bool:
    """A proposal is in, and nobody has talked to the company for a week or more."""
    days = index.quiet_for(deal)
    return deal.bucket == "proposal" and days is not None and days >= FOLLOW_UP_DAYS


def won_lately(index: SalesIndex, deal: SalesDeal) -> bool:
    """Won in the last 7 days: Hand over to Ops."""
    day = deal.closed_on
    return (
        deal.bucket == "won"
        and day is not None
        and index.today - timedelta(days=HAND_OVER_DAYS - 1) <= day <= index.today
    )


def need_of(index: SalesIndex, deal: SalesDeal) -> Need | None:
    """What the deal needs now, the first that applies; None: nothing yet."""
    if deal.bucket == "won":
        return "won" if won_lately(index, deal) else None
    if not deal.is_open:
        return None
    if index.is_late(deal):
        return "late"
    if index.is_quiet(deal):
        return "quiet"
    if index.wants_proposal(deal):
        return "proposal"
    if wants_follow_up(index, deal):
        return "follow_up"
    return None


def deal_ref(index: SalesIndex, deal: SalesDeal) -> DealRef:
    return DealRef(
        hubspot_deal_id=deal.id,
        name=deal.name,
        pipeline=deal.pipeline,
        stage=deal.stage,
        amount=deal.amount,
        amount_text=money_text(deal.amount) if deal.amount is not None else None,
        close_date=deal.close_date,
        counts=index.counts(deal),
        hubspot_url=deal.hubspot_url,
    )


def _about(deal: SalesDeal) -> str:
    """Its stage and amount, like "Qualified Deal, A$450K"."""
    stage = deal.stage or "Stage not known"
    amount = money_text(deal.amount) if deal.amount is not None else "no amount"
    return f"{stage}, {amount}"


def _contact_words(index: SalesIndex, deal: SalesDeal) -> str:
    if deal.last_contact is None:
        return "No contact on record"
    return f"Last contact {day_ago(deal.last_contact, index.today)}"


def _line(index: SalesIndex, deal: SalesDeal, need: Need | None) -> tuple[str, datetime | None]:
    """The row's line, and the moment it is about."""
    today = index.today
    contact = day_start(deal.last_contact) if deal.last_contact is not None else None
    if need == "late" and deal.close_date is not None:
        when = day_ago(deal.close_date, today)
        return f"Close date passed {when}. {_about(deal)}.", day_start(deal.close_date)
    if need == "quiet":
        days = index.quiet_for(deal)
        said = "No contact on record" if days is None else f"No contact for {days} days"
        return f"{said}. {_about(deal)}.", contact
    if need == "proposal":
        asked = (
            f"Proposal asked for {day_ago(melbourne_day(deal.stage_entered), today)}"
            if deal.stage_entered is not None
            else "Proposal asked for"
        )
        return f"{asked}. {_about(deal)}.", deal.stage_entered
    if need == "follow_up":
        return f"Proposal in, no contact for {index.quiet_for(deal)} days. {_about(deal)}.", contact
    if deal.bucket == "won":
        won = deal.closed_on
        amount = money_text(deal.amount) if deal.amount is not None else "No amount"
        when = day_ago(won, today) if won is not None else "this quarter"
        return f"Won {when}. {amount}.", day_start(won) if won is not None else None
    return f"{_about(deal)}. {_contact_words(index, deal)}.", contact


def _actions(index: SalesIndex, deal: SalesDeal, need: Need | None, name: str) -> list[ActionOut]:
    now = index.now
    if need == "late":
        return [action("move_date"), action("draft_nudge")]
    if need == "quiet":
        return [
            action("draft_nudge"),
            action("set_reminder", reminder("todo", f"Nudge {name}", now)),
        ]
    if need == "proposal":
        return [
            action("send_proposal"),
            action("set_reminder", reminder("todo", f"Send the proposal to {name}", now)),
        ]
    if need == "follow_up":
        return [
            action("draft_follow_up"),
            action("set_reminder", reminder("todo", f"Follow up with {name}", now)),
        ]
    if need == "won":
        # Its job in Ops, found or made. Only a Sales Pipeline deal makes a job (PLAN-V35 choice
        # 26): a signed whale is moved there as a new deal, and that one is handed over.
        return [action("hand_over")] if is_main_pipeline(deal.pipeline) else []
    return []


def deal_row(index: SalesIndex, deal: SalesDeal) -> RowOut:
    """One deal on a list, with what it needs (see the module text)."""
    facts = index.facts
    need = need_of(index, deal)
    kind: RowKind = "won_deal" if deal.bucket == "won" else KINDS[need]
    company = company_ref(facts, deal.company_id)
    line, at = _line(index, deal, need)
    return RowOut(
        key=f"{kind}:{deal.id}",
        kind=kind,
        company=company,
        owner_id=deal.owner_id,
        owner=owner_name(facts, deal.owner_id),
        line=line,
        at=at,
        meeting_id=None,
        contact_id=None,
        deal_id=deal.id,
        form_id=None,
        actions=_actions(index, deal, need, company.name),
        deal=deal_ref(index, deal),
    )


# --- The main chart: won against the pace ------------------------------------------------------


def pace_chart(index: SalesIndex, who: Who, won: KpiOut) -> PaceChart:
    """The money won so far this quarter, day by day, against the target's pace (see the module
    text). `won` is the headline card: its target and pace (none for Just me)."""
    today = index.today
    start = quarter_start(today)
    deals = index.closed_between("won", who, start, today)
    by_day: dict[date, Decimal] = defaultdict(Decimal)
    for deal in deals:
        if deal.closed_on is not None and deal.amount is not None:
            by_day[deal.closed_on] += deal.amount
    points: list[PacePoint] = []
    running = Decimal(0)
    for offset in range((today - start).days + 1):
        day = start + timedelta(days=offset)
        running += by_day.get(day, Decimal(0))
        points.append(PacePoint(day=day, won=running))
    weighted = sum((index.counts(deal) for deal in index.open_for(who)), Decimal(0))
    forecast = running + weighted
    end = short_day(index.quarter_end)
    rows = [deal_row(index, deal) for deal in reversed(deals)]
    return PaceChart(
        key="won_against_pace",
        title=PACE_TITLE,
        how_to_read=PACE_HOW,
        starts=start,
        ends=index.quarter_end,
        today=today,
        days_gone=days_gone(today),
        days=quarter_days(today),
        points=points,
        won=running,
        won_text=money_text(running),
        target=won.target,
        target_line=(
            f"Target {money_text(won.target)} by {end}" if won.target is not None else None
        ),
        pace=won.pace,
        pace_line=won.pace_line,
        forecast=forecast,
        forecast_text=money_text(forecast),
        forecast_line=(
            f"Forecast by {end}: {money_text(forecast)}, won plus the weighted open deals due by "
            "then"
        ),
        rows=rows[:ROWS_MAX],
        rows_total=len(rows),
    )


# --- The side chart: open deals by stage -------------------------------------------------------


def _slices(deals: Sequence[SalesDeal]) -> list[StageSlice]:
    """The HubSpot stages in a group, in each pipeline's own order."""
    grouped: dict[tuple[str, str], list[SalesDeal]] = defaultdict(list)
    for deal in deals:
        grouped[(deal.pipeline or "", deal.stage or "")].append(deal)

    def order(key: tuple[str, str]) -> tuple[str, int, str]:
        orders = [deal.stage_order for deal in grouped[key] if deal.stage_order is not None]
        return (key[0].lower(), min(orders) if orders else 10_000, key[1].lower())

    return [
        StageSlice(
            pipeline=pipeline or None,
            stage=stage or "Stage not known",
            deals=len(grouped[(pipeline, stage)]),
            value=amount_of(grouped[(pipeline, stage)]),
            value_text=money_text(amount_of(grouped[(pipeline, stage)])),
        )
        for pipeline, stage in sorted(grouped, key=order)
    ]


def _weight_line(index: SalesIndex, bucket: OpenBucket) -> str:
    if bucket == "on_hold":
        return "Counts nothing: a deal on hold isn't expected to close"
    weight = percent_text(index.weights[bucket])
    return f"Counts {weight} of a deal due by {short_day(index.quarter_end)}"


def quiet_first(index: SalesIndex, deals: Sequence[SalesDeal]) -> list[SalesDeal]:
    """The quiet ones first, the biggest first in each part."""
    quiet = [deal for deal in deals if index.is_quiet(deal)]
    rest = [deal for deal in deals if not index.is_quiet(deal)]
    return [*biggest_first(index, quiet), *biggest_first(index, rest)]


def stages_chart(index: SalesIndex, who: Who) -> StagesChart:
    """The open deals by stage group, in dollars, and what each counts (see the module text)."""
    mine = index.open_for(who)
    bars: list[StageBar] = []
    for bucket in OPEN_BUCKETS:
        deals = [deal for deal in mine if deal.bucket == bucket]
        listed = quiet_first(index, deals)
        value = amount_of(deals)
        counts = sum((index.counts(deal) for deal in deals), Decimal(0))
        bars.append(
            StageBar(
                key=bucket,
                label=BUCKET_LABELS[bucket],
                weight=index.weights[bucket],
                weight_line=_weight_line(index, bucket),
                deals=len(deals),
                value=value,
                value_text=money_text(value),
                counts=counts,
                counts_text=money_text(counts),
                quiet=sum(1 for deal in deals if index.is_quiet(deal)),
                stages=_slices(deals),
                rows=[deal_row(index, deal) for deal in listed[:ROWS_MAX]],
                rows_total=len(listed),
            )
        )
    value = amount_of(mine)
    counts = sum((bar.counts for bar in bars), Decimal(0))
    return StagesChart(
        key="open_by_stage",
        title=STAGES_TITLE,
        how_to_read=STAGES_HOW.format(end=short_day(index.quarter_end)),
        bars=bars,
        value=value,
        value_text=money_text(value),
        counts=counts,
        counts_text=money_text(counts),
    )


# --- Do next -----------------------------------------------------------------------------------


def do_next(index: SalesIndex, who: Who) -> list[RowOut]:
    """At most 8 deals, in turn from the five lists (see the module text)."""
    mine = index.open_for(who)
    needs = {deal.id: need_of(index, deal) for deal in mine}

    def needing(need: Need) -> list[SalesDeal]:
        return [deal for deal in mine if needs[deal.id] == need]

    late = sorted(needing("late"), key=lambda deal: (deal.close_date or index.today, deal.id))
    quiet = biggest_first(index, needing("quiet"))
    asks = sorted(
        needing("proposal"),
        key=lambda deal: (deal.stage_entered is None, deal.stage_entered or index.now, deal.id),
    )
    follow_ups = sorted(
        needing("follow_up"), key=lambda deal: (-(index.quiet_for(deal) or 0), deal.id)
    )
    first_day = index.today - timedelta(days=HAND_OVER_DAYS - 1)
    won = list(reversed(index.closed_between("won", who, first_day, index.today)))
    lists = [late, quiet, asks, follow_ups, won]
    return in_turn(
        [[deal_row(index, deal) for deal in deals] for deals in lists],
        DO_NEXT_MAX,
        same=_deal_of,
    )


def _deal_of(row: RowOut) -> str:
    return row.deal_id or row.key


# --- The answer, the notices, and the whole dashboard -------------------------------------------


def answer(cards: Sequence[Evaluated], pace: PaceChart) -> AnswerOut:
    """ "Probably. A$900K won of A$1.5M this quarter. Forecast A$1.6M by 31 Dec. 3 deals have
    gone quiet." (see `metrics.py`). On the quarter's first day the pace is A$0, so won this
    quarter has no status and the answer no verdict: "The quarter started today: A$0 won of
    A$1.5M so far. Forecast ..." """
    headline, others = cards[0], cards[1:]
    target = headline.card.target
    likely = target is not None and pace.forecast >= target
    verdict = verdict_of(
        headline.status, others_amber=any(card.card.amber for card in others), likely=likely
    )
    if target is not None and pace.days_gone == 0:
        said = f"The quarter started today: {pace.won_text} won of {money_text(target)} so far."
    elif target is not None:
        said = f"{pace.won_text} won of {money_text(target)} this quarter."
    else:
        said = f"{pace.won_text} won this quarter."
    forecast = f"Forecast {pace.forecast_text} by {short_day(pace.ends)}."
    quiet = int(cards[3].card.value or 0)
    push = f"{quiet} {plural(quiet, 'deal has', 'deals have')} gone quiet." if quiet else None
    return answer_of(verdict, [said, forecast, push])


def undated_won(deals: Iterable[SalesDeal]) -> int:
    """The won deals with no close date and no day they entered their stage: they fall in no
    quarter, so no KPI counts them (`facts.SalesDeal.closed_on`)."""
    return sum(1 for deal in deals if deal.bucket == "won" and deal.closed_on is None)


def notices(index: SalesIndex, who: Who) -> list[str]:
    """How the deals were counted, when it matters: no stages or deals in our copy yet, the deals
    at a stage that can't be counted, and the won deals in no quarter. Each counts the deals of
    someone counted here (Just me: the person's own)."""
    facts = index.facts
    if not facts.stages_known:
        return [NO_STAGES]
    if not facts.deals:
        return [NO_DEALS]
    mine = [deal for deal in facts.deals if who.has(deal.owner_id)]
    said: list[str] = []
    unknown = sum(1 for deal in mine if deal.bucket == "unknown")
    if unknown:
        said.append(
            f"{unknown} {plural(unknown, 'deal is', 'deals are')} at a stage our HubSpot copy "
            "doesn't know, so they don't count as open. A full HubSpot sync fills them in."
        )
    closed = sum(1 for deal in mine if deal.bucket == "closed")
    if closed:
        said.append(
            f"{closed} {plural(closed, 'deal is', 'deals are')} at a stage HubSpot closes that "
            "isn't won or lost, so they don't count."
        )
    undated = undated_won(mine)
    if undated:
        deals = plural(undated, "deal has", "deals have")
        they = plural(undated, "it isn't", "they aren't")
        dates = plural(undated, "its close date", "their close dates")
        said.append(
            f"{undated} won {deals} no close date in HubSpot, so {they} counted in any quarter. "
            f"Add {dates} in HubSpot."
        )
    return said


def build(facts: SalesFacts, who: Who, scope: Scope, settings: Settings) -> DashboardOut:
    """The Sales pipeline, counted from the facts. Pure: it runs in a thread."""
    index = SalesIndex(facts, settings)
    cards = [
        evaluate(spec, index, who, facts.now, settings, headline=number == 0)
        for number, spec in enumerate(SALES_KPIS)
    ]
    pace = pace_chart(index, who, cards[0].card)
    headline = cards[0]
    return DashboardOut(
        key="sales",
        title=TITLE,
        question=QUESTION,
        scope=scope,
        scopes=list(SCOPES),
        answer=answer(cards, pace),
        status=headline.status,
        status_word=STATUS_WORDS[headline.status] if headline.status is not None else None,
        amber=sum(1 for card in cards if card.card.amber),
        kpis=light([card.card for card in cards]),
        charts=[pace, stages_chart(index, who)],
        do_next=do_next(index, who),
        notices=notices(index, who),
        counted_at=facts.now,
    )
