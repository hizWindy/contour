"""Every KPI, the status rules and the answer line (PLAN-V30 T3-2, choices 3 to 5).

**One place defines each KPI** (`KpiSpec`): its name, the meaning on its card, its period, how it
is counted (`count`: pure code over the facts, for whom and as of when), its target setting and
its status rule. `evaluate` turns one into its card: the value, the target line, the pace line
when time matters, the change on the period before, the 8-week trend and the status. The BD
pipeline's KPIs (T4-1) and the Sales pipeline's (T4-2) are at the end.

**The status rules** (all TBC with Levi):
- A **target** KPI has no status while its target is blank (the setting is empty). Otherwise its
  value is compared with the pace when time matters (a calendar period, like Sales' quarter),
  else with the target: at or above it is On track; less than 15% short (`WATCH_BAND`) is Watch;
  further short is Behind. Where lower is better, the other way round. A rate with fewer than
  `min_sample` in it has no status: too few to judge. Nor has a KPI whose pace is still 0 (its
  period's first day, like 1 Oct for the quarter): nothing is due yet, so A$0 isn't On track.
- A **problem count** (its target is none, like "Waiting for a follow-up"): none is On track, one
  or more is Needs you.
- A **team target** (`team_target`, like Sales' quarter) is the whole team's: Just me shows no
  target line and no status for it, and its card says why.
- A value **already past its goal** (`Measure.met`, like pipeline cover once the quarter's target
  is won) is On track whatever its number, while its target is set.
- Amber only for Behind and Needs you (choice 4); the words are `STATUS_WORDS`.

**The trend** is the KPI's own value as it stood at the end of each of the last 8 weeks, oldest
first; the last point is today's. A point that can't be known is empty (Sales' pipeline cover and
quiet deals: our copy keeps only how a deal stands now). **The change** is today's value less the
value one period before ("Up 2 on the 30 days before"); a quarter's KPI compares with the same
point last quarter (`change_at`). A count with no period, how things stand now, is compared with
a week ago.

**The answer line** is code's, never Claude's (choice 4): a verdict from the headline KPI's status,
then the facts in a sentence, then the module's own sentence, like "Not yet. 12 of 16 first
meetings booked. Leads stall after the first call." The verdicts (`verdict_of`): On track when the
headline is on track and no other KPI is amber; Mostly when the headline is on track with another
KPI amber, or in the Watch band; Probably when it is short but the forecast still reaches the
target (Sales' question, T4-2); Not yet when it is short. No verdict while the headline has no
status: no target, or a pace still at 0.

**The BD pipeline's KPIs** (T4-1, choice 24) and **the Sales pipeline's** (T4-2, choice 25) are at
the end, with how each is counted. **Claims'** (PLAN-V35 T2-5) are in `claims.py`, made with the
same `KpiSpec` and `evaluate`.

**Nudges** (PLAN-V31 T4-4, choice 31): a count or money with a target says what is left
(`to_go_line`, "4 to go") until it is hit (`target_hit`); and one number on a page is lit, the
furthest behind its pace or target as a share of it (`light`). TBC with Levi.

**Two more numbers** (PLAN-V31 T4-3, choice 30), each TBC with Levi (L2) and left out while its
setting is off: BD's days to first meeting (`days_to_first_meeting`), a note under the funnel
from 5 leads; and Sales' value at risk (`value_at_risk`), the main line of "Deals gone quiet"
(`risk_line`), while the card keeps its count.
"""

import bisect
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final, Literal

from apps.dashboards.facts import (
    BOOKED_AHEAD,
    BdIndex,
    Meeting,
    SalesDeal,
    SalesIndex,
    Who,
    amount_of,
)
from apps.dashboards.quarters import days_gone, quarter_start, same_point_last_quarter, share_gone
from apps.dashboards.schemas import AnswerOut, KpiOut, Status, TrendPoint, Unit
from apps.dashboards.words import (
    count_text,
    melbourne_day,
    money_text,
    percent_text,
    plural,
    ratio_text,
    short_day,
)
from core import bd_counts
from core.config import Settings

Rule = Literal["target", "problems"]

WATCH_BAND: Final = Decimal("0.15")  # less than 15% short of the target or pace: Watch (TBC)
TREND_WEEKS: Final = 8
AMBER: Final[frozenset[Status]] = frozenset({"behind", "needs_you"})
STATUS_WORDS: Final[dict[Status, str]] = {
    "on_track": "On track",
    "watch": "Watch",
    "behind": "Behind",
    "needs_you": "Needs you",
}
ONE_PLACE: Final = Decimal("0.1")


@dataclass(frozen=True)
class Measure:
    """A KPI's value as of one moment, and what it rests on."""

    value: Decimal | None  # None: nothing to count, like a rate with nobody in it
    sample: int | None = None  # a rate: how many it is out of
    items: tuple[str, ...] = ()  # the ids behind it (companies, meetings or deals), urgent first
    ahead: int = 0  # booked for the weeks ahead, not counted yet (first meetings)
    words: str | None = None  # the value in words when it isn't a number, like "Target reached"
    met: bool = False  # past its goal whatever the number (cover once the target is won)


@dataclass(frozen=True)
class AtRisk:
    """The open deals at risk, each once, and the money in them (`value_at_risk`)."""

    value: Decimal  # their amounts added up; a deal with no amount adds nothing
    deals: tuple[str, ...]  # their ids, the biggest first
    quiet: int  # how many of them have gone quiet
    late: int  # how many of them are past their close date


@dataclass(frozen=True)
class KpiSpec[F]:
    """One KPI (see the module text). `F` is what it counts from, like `BdIndex`."""

    key: str
    name: str
    meaning: str
    period: str | None  # like "Last 30 days"; None: how things stand now
    unit: Unit
    count: Callable[[F, Who, datetime], Measure]
    rule: Rule
    change_days: int  # the change compares today with this many days before
    change_words: str  # "the 30 days before", or "a week ago"
    target_setting: str | None = None  # the Admin setting with its target, None for none
    per_rep: bool = False  # the setting is each rep's: the team's is that times the reps
    per_words: str = ""  # each rep's target's period in words, like "a month"
    higher_is_better: bool = True
    min_sample: int = 0  # a rate needs this many in it before it has a status
    # For a calendar period (Sales' quarter): the share of the period gone at a moment, 0 to 1,
    # so the pace is the target times it. None: no pace line.
    pace_share: Callable[[datetime], Decimal] | None = None
    # One more line for the card, when it matters (like where the calls were counted from), for
    # whom it was counted.
    note: Callable[[Measure, F, Who], str | None] | None = None
    # The target is the whole team's (Sales' quarter): Just me has no target line or status.
    team_target: bool = False
    # The meaning when it holds a setting, like the quiet days. None: `meaning` as it is.
    meaning_for: Callable[[Settings], str] | None = None
    # The moment the change compares with, for a calendar period (the same point last quarter).
    # None: `change_days` before now.
    change_at: Callable[[datetime], datetime] | None = None
    # The money at risk behind the card, as of now, for its main line (Sales' quiet deals,
    # PLAN-V31 choice 30). None from it: its setting is off.
    risk: Callable[[F, Who, Settings], AtRisk | None] | None = None
    # The target line's own words, when "Target 7" wouldn't say it, like "Goal: 7 days or fewer"
    # (Claims' days to repay, PLAN-V35 T2-5). None: the usual line.
    target_words: Callable[[Decimal], str] | None = None


@dataclass(frozen=True)
class Evaluated:
    """A KPI as of now: its card, and the measure it rests on (its `items` make lists)."""

    card: KpiOut
    measure: Measure

    @property
    def status(self) -> Status | None:
        return self.card.status


# --- The status rules ----------------------------------------------------------------------------


def status_of(
    value: Decimal | None,
    target: Decimal | None,
    *,
    rule: Rule = "target",
    pace: Decimal | None = None,
    higher_is_better: bool = True,
    sample: int | None = None,
    min_sample: int = 0,
) -> Status | None:
    """The status (see the module text). None: no target, nothing counted, too few to judge, or
    a pace still at 0."""
    if value is None:
        return None
    if rule == "problems":
        return "on_track" if value <= 0 else "needs_you"
    if target is None:
        return None
    if sample is not None and sample < min_sample:
        return None
    if pace is not None and pace <= 0:
        return None  # the period's first day: nothing is due yet, so there is nothing to judge
    reference = pace if pace is not None else target
    if higher_is_better:
        if value >= reference:
            return "on_track"
        return "watch" if value >= reference * (1 - WATCH_BAND) else "behind"
    if value <= reference:
        return "on_track"
    return "watch" if value <= reference * (1 + WATCH_BAND) else "behind"


def pace_of(target: Decimal | None, share: Decimal) -> Decimal | None:
    """Where the number should be today: the target times the share of the period gone (0 to
    1). Example: $1.5M for a quarter, 62 of 92 days gone, is $1.01M."""
    if target is None:
        return None
    share = min(max(share, Decimal(0)), Decimal(1))
    return (target * share).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


# --- Words ---------------------------------------------------------------------------------------


def amount_text(unit: Unit, value: Decimal) -> str:
    """A value as the card shows it: "12", "42%", "A$1.5M" or "1.2x"."""
    if unit == "percent":
        return percent_text(value)
    if unit == "aud":
        return money_text(value)
    if unit == "ratio":
        return ratio_text(value)
    return count_text(value)


def change_line(unit: Unit, change: Decimal | None, words: str) -> str | None:
    """Like "Up 2 on the 30 days before", "Down 5 points on the 30 days before" or "Same as a
    week ago"."""
    if change is None:
        return None
    if change == 0:
        return f"Same as {words}"
    direction = "Up" if change > 0 else "Down"
    size = abs(change)
    if unit == "percent":
        points = int(size.quantize(Decimal(1), rounding=ROUND_HALF_UP))
        if points == 0:
            return f"Same as {words}"
        return f"{direction} {points} {plural(points, 'point', 'points')} on {words}"
    return f"{direction} {amount_text(unit, size)} on {words}"


def target_line[F](
    spec: KpiSpec[F], target: Decimal | None, each: Decimal | None, who: Who
) -> str | None:
    """The target in words. A problem count's target is none; a blank target has no line."""
    if spec.rule == "problems":
        return "Target: none"
    if target is None or each is None:
        return None
    if spec.target_words is not None:
        return spec.target_words(target)
    if spec.per_rep and who.basis == "me":
        return f"Target {amount_text(spec.unit, each)} {spec.per_words}".rstrip()
    if spec.per_rep:
        reps = f"{who.reps} {plural(who.reps, 'rep', 'reps')}"
        each_words = f"{amount_text(spec.unit, each)} a rep {spec.per_words}".rstrip()
        return f"Target {amount_text(spec.unit, target)}: {each_words}, {reps}"
    return f"Target {amount_text(spec.unit, target)}"


# Progress adds up toward a target only for a count or money (PLAN-V31 choice 31).
ADDS_UP: Final[frozenset[Unit]] = frozenset({"count", "aud"})


def to_go_line[F](spec: KpiSpec[F], value: Decimal | None, target: Decimal | None) -> str | None:
    """What is left to reach the period's target (not the pace): "4 to go" or "A$120K to go".
    Only for a count or money where more is better, short of a target. A rate or a ratio has
    none: a share doesn't add up toward its target, so "8 points to go" would mislead."""
    if spec.rule != "target" or spec.unit not in ADDS_UP or not spec.higher_is_better:
        return None
    if value is None or target is None or value >= target:
        return None
    return f"{amount_text(spec.unit, target - value)} to go"


def target_hit[F](
    spec: KpiSpec[F], status: Status | None, value: Decimal | None, target: Decimal | None
) -> bool:
    """A count or money that has reached the period's target itself, not just its pace, and is
    On track: a small win (choice 31). A target of 0 is never hit: there was nothing to reach.
    A rate or a ratio is never marked: its On track says it, and pipeline cover once the
    quarter's target is won says "Target reached" as its value already."""
    if spec.rule != "target" or spec.unit not in ADDS_UP or status != "on_track":
        return False
    if value is None or target is None:
        return False
    if spec.higher_is_better:
        return target > 0 and value >= target
    return value <= target


# --- A KPI's card --------------------------------------------------------------------------------


def target_of[F](
    spec: KpiSpec[F], settings: Settings, who: Who
) -> tuple[Decimal | None, Decimal | None]:
    """(the target for whom, each rep's), from its Admin setting. Blank stays blank, and so does
    a per-rep target with no reps to count, and a team target for Just me."""
    if spec.rule == "problems":
        return Decimal(0), Decimal(0)
    if spec.target_setting is None or (spec.team_target and who.basis == "me"):
        return None, None
    raw = getattr(settings, spec.target_setting)
    if raw is None:
        return None, None
    each = Decimal(raw)
    if not spec.per_rep:
        return each, each
    if who.reps <= 0:
        return None, each
    return each * who.reps, each


def week_ends(now: datetime) -> list[datetime]:
    """The end of each of the last 8 weeks, oldest first: the last is now."""
    return [now - timedelta(weeks=back) for back in range(TREND_WEEKS - 1, -1, -1)]


def evaluate[F](
    spec: KpiSpec[F],
    facts: F,
    who: Who,
    now: datetime,
    settings: Settings,
    *,
    headline: bool = False,
) -> Evaluated:
    """One KPI's card as of now (see the module text)."""
    ends = week_ends(now)
    measures = [spec.count(facts, who, end) for end in ends]
    current = measures[-1]
    then = spec.change_at(now) if spec.change_at else now - timedelta(days=spec.change_days)
    before = spec.count(facts, who, then)
    change = (
        current.value - before.value
        if current.value is not None and before.value is not None
        else None
    )
    target, each = target_of(spec, settings, who)
    pace = pace_of(target, spec.pace_share(now)) if spec.pace_share is not None else None
    status = status_of(
        current.value,
        target,
        rule=spec.rule,
        pace=pace,
        higher_is_better=spec.higher_is_better,
        sample=current.sample,
        min_sample=spec.min_sample,
    )
    if current.met and target is not None:
        status = "on_track"
    risk = spec.risk(facts, who, settings) if spec.risk is not None else None
    at_risk_words = risk_line(risk) if risk is not None else None
    if current.words is not None:
        value_text = current.words
    elif current.value is not None:
        value_text = amount_text(spec.unit, current.value)
    else:
        value_text = "None yet"
    card = KpiOut(
        key=spec.key,
        name=spec.name,
        meaning=spec.meaning_for(settings) if spec.meaning_for else spec.meaning,
        period=spec.period,
        unit=spec.unit,
        value=current.value,
        value_text=value_text,
        target=target,
        target_line=target_line(spec, target, each, who),
        pace=pace,
        pace_line=(
            f"Where we should be today: {amount_text(spec.unit, pace)}"
            if pace is not None
            else None
        ),
        change=change,
        change_line=change_line(spec.unit, change, spec.change_words),
        trend=[
            TrendPoint(day=melbourne_day(end), value=measure.value)
            for end, measure in zip(ends, measures, strict=True)
        ],
        status=status,
        status_word=STATUS_WORDS[status] if status is not None else None,
        amber=status in AMBER,
        # A card's own note gives way to its risk line: "Worth A$600K in all." beside "A$1.05M at
        # risk in 2 quiet or overdue deals" would be two sums of money on one card.
        note=(
            spec.note(current, facts, who)
            if spec.note is not None and at_risk_words is None
            else None
        ),
        headline=headline,
        risk_value=risk.value if risk is not None else None,
        risk_line=at_risk_words,
        to_go_line=to_go_line(spec, current.value, target),
        target_hit=target_hit(spec, status, current.value, target),
    )
    return Evaluated(card, current)


# --- One lit number (PLAN-V31 T4-4, choice 31) --------------------------------------------------


def shortfall(card: KpiOut) -> Decimal | None:
    """How far a card is behind, as a share of where it should be, 0 to 1: the gap between its
    value and its reference, divided by the reference. The reference is the pace when time
    matters (Sales' quarter), else the target. A share, so a count, a rate, money and a ratio
    compare fairly: 2 of 8 first meetings is 0.75 behind, 20% against a 40% target is 0.5, and
    A$900K against a A$1.01M pace is 0.11. Capped at 1.

    None for a card that isn't behind: On track; no status (no target, too few to judge, or a
    quarter's first day); or a count with no target (like Waiting for a follow-up), which has no
    gap to measure, and whose Needs you mark already shows it."""
    if card.status not in ("watch", "behind") or card.value is None:
        return None
    reference = card.pace if card.pace is not None else card.target
    if reference is None:
        return None
    if reference <= 0:
        return Decimal(1)
    return min(abs(reference - card.value) / reference, Decimal(1))


def light(cards: Sequence[KpiOut]) -> list[KpiOut]:
    """The cards with at most one lit: the furthest behind (`shortfall`), the first in the cards'
    order on a tie. None is lit when no card is behind its pace or target. A page's cards are lit
    as a whole, so the Overview lights its own (each module's headline) afresh."""
    gaps = [
        (gap, place) for place, card in enumerate(cards) if (gap := shortfall(card)) is not None
    ]
    chosen = max(gaps, key=lambda pair: (pair[0], -pair[1]))[1] if gaps else -1
    return [card.model_copy(update={"lit": place == chosen}) for place, card in enumerate(cards)]


# --- The answer line -----------------------------------------------------------------------------


def verdict_of(
    headline: Status | None, *, others_amber: bool = False, likely: bool = False
) -> str | None:
    """The answer's first word (see the module text). `likely`: the forecast still reaches the
    target, for a question about the period's end (Sales)."""
    if headline is None:
        return None
    if headline == "on_track":
        return "Mostly" if others_amber else "On track"
    if likely:
        return "Probably"
    if headline == "watch":
        return "Mostly"
    return "Not yet"


def answer_of(verdict: str | None, sentences: Sequence[str | None]) -> AnswerOut:
    """The line: the verdict, then each sentence that has something to say."""
    parts = [f"{verdict}." if verdict else None, *sentences]
    return AnswerOut(verdict=verdict, line=" ".join(part for part in parts if part))


# --- The BD pipeline's KPIs (T4-1, choice 24) ----------------------------------------------------

WINDOW_DAYS: Final = 30  # first meetings, and the call to meeting rate
CALLS_DAYS: Final = 7
FOLLOW_UP_AFTER_DAYS: Final = 2  # a call this recent isn't waiting yet (TBC)
FOLLOW_UP_WITHIN_DAYS: Final = 30  # a call older than this has gone cold, so it leaves the list
RATE_MIN_SAMPLE: Final = 5  # leads called before the rate has a status (TBC)


def first_meetings_in(index: BdIndex, who: Who, since: datetime, until: datetime) -> list[Meeting]:
    """The first meetings with new leads that start after `since`, up to `until`, oldest first:
    each company's first meeting in our copy that wasn't cancelled, owned by someone counted
    here, with a company that had no deal before it (`facts.py`)."""
    return bd_counts.first_meetings_in(
        index.first_meetings, index.first_deal_day, who.has, since, until
    )


def first_meetings(index: BdIndex, who: Who, as_of: datetime) -> Measure:
    """First meetings with new leads in the 30 days to `as_of` (`first_meetings_in`). Its items
    are the meetings, oldest first. `ahead`: the first meetings booked after `as_of`."""
    found = first_meetings_in(index, who, as_of - timedelta(days=WINDOW_DAYS), as_of)
    ahead = first_meetings_in(index, who, as_of, as_of + BOOKED_AHEAD)
    return Measure(
        Decimal(len(found)), items=tuple(meeting.id for meeting in found), ahead=len(ahead)
    )


def calls_made(index: BdIndex, who: Who, as_of: datetime) -> Measure:
    """Calls in the 7 days to `as_of`, in HubSpot and Contour, each once (`facts.py`), made by
    someone counted here."""
    since = as_of - timedelta(days=CALLS_DAYS)
    times = index.call_times
    start, end = bisect.bisect_right(times, since), bisect.bisect_right(times, as_of)
    made = [call for call in index.calls[start:end] if who.has(call.owner_id)]
    return Measure(Decimal(len(made)), items=tuple(call.key for call in made))


def call_to_meeting(index: BdIndex, who: Who, as_of: datetime) -> Measure:
    """Of the leads called in the 30 days to `as_of` by someone counted here, the share (0 to 100)
    that booked a meeting at or after that first call. A lead here had no deal and no meeting
    before the call. Its items are the leads that booked, oldest call first."""
    since = as_of - timedelta(days=WINDOW_DAYS)
    times = index.call_times
    start, end = bisect.bisect_right(times, since), bisect.bisect_right(times, as_of)
    first: dict[str, datetime] = {}
    for call in index.calls[start:end]:
        if call.company_id and who.has(call.owner_id) and call.company_id not in first:
            first[call.company_id] = call.at
    leads = [
        company
        for company, at in first.items()
        if index.is_lead(company, melbourne_day(at)) and not index.met_before(company, at)
    ]
    if not leads:
        return Measure(None, sample=0)
    booked = [company for company in leads if index.meeting_after(company, first[company], as_of)]
    share = (Decimal(len(booked)) * 100 / len(leads)).quantize(ONE_PLACE, rounding=ROUND_HALF_UP)
    return Measure(share, sample=len(leads), items=tuple(booked))


def waiting_for_follow_up(index: BdIndex, who: Who, as_of: datetime) -> Measure:
    """Leads whose last call (by anyone) was 2 to 30 days before `as_of`, made by someone counted
    here, with no meeting booked since and no deal opened. Its items are the companies, the
    oldest call first."""
    newest = as_of - timedelta(days=FOLLOW_UP_AFTER_DAYS)
    oldest = as_of - timedelta(days=FOLLOW_UP_WITHIN_DAYS)
    today = melbourne_day(as_of)
    waiting: list[tuple[datetime, str]] = []
    for company in index.calls_by_company:
        last = index.last_call(company, as_of)
        if last is None or not oldest < last.at <= newest or not who.has(last.owner_id):
            continue
        if index.deal_by(company, today) or index.meeting_after(company, last.at, as_of):
            continue
        waiting.append((last.at, company))
    waiting.sort()
    return Measure(Decimal(len(waiting)), items=tuple(company for _, company in waiting))


CALLS_THIN_NOTE: Final = (
    "Counts calls logged in Contour only: our HubSpot copy has no calls of its own in the last "
    "30 days."
)


def _first_meetings_note(measure: Measure, index: BdIndex, who: Who) -> str | None:
    if measure.ahead <= 0:
        return None
    return f"Plus {measure.ahead} booked for the weeks ahead."


def _calls_note(measure: Measure, index: BdIndex, who: Who) -> str | None:
    return CALLS_THIN_NOTE if index.facts.calls_thin else None


def _rate_note(measure: Measure, index: BdIndex, who: Who) -> str | None:
    if not measure.sample:
        return "No leads called in the last 30 days."
    if measure.sample < RATE_MIN_SAMPLE:
        return f"Too few leads called to judge yet: {measure.sample}."
    return f"{len(measure.items)} of {measure.sample} leads called booked a meeting."


FIRST_MEETINGS: Final = KpiSpec[BdIndex](
    key="first_meetings",
    name="First meetings booked",
    meaning="First meetings with new leads",
    period="Last 30 days",
    unit="count",
    count=first_meetings,
    rule="target",
    change_days=WINDOW_DAYS,
    change_words="the 30 days before",
    target_setting="bd_target_first_meetings",
    per_rep=True,
    per_words="a month",
    note=_first_meetings_note,
)
CALLS_MADE: Final = KpiSpec[BdIndex](
    key="calls_made",
    name="Calls made",
    meaning="Calls in HubSpot and Contour",
    period="Last 7 days",
    unit="count",
    count=calls_made,
    rule="target",
    change_days=CALLS_DAYS,
    change_words="the 7 days before",
    target_setting="bd_target_calls",
    per_rep=True,
    per_words="a week",
    note=_calls_note,
)
CALL_TO_MEETING: Final = KpiSpec[BdIndex](
    key="call_to_meeting",
    name="Call to meeting rate",
    meaning="Of the leads we called, the share that booked a meeting",
    period="Last 30 days",
    unit="percent",
    count=call_to_meeting,
    rule="target",
    change_days=WINDOW_DAYS,
    change_words="the 30 days before",
    target_setting="bd_target_call_to_meeting_pct",
    min_sample=RATE_MIN_SAMPLE,
    note=_rate_note,
)
WAITING: Final = KpiSpec[BdIndex](
    key="waiting",
    name="Waiting for a follow-up",
    meaning="Leads called with no meeting since and no later call",
    period=None,
    unit="count",
    count=waiting_for_follow_up,
    rule="problems",
    change_days=7,
    change_words="a week ago",
)
# In the order the cards show. The first is the headline: the answer line rests on it.
BD_KPIS: Final[tuple[KpiSpec[BdIndex], ...]] = (
    FIRST_MEETINGS,
    CALLS_MADE,
    CALL_TO_MEETING,
    WAITING,
)


# --- Days to first meeting (PLAN-V31 T4-3, choice 30), TBC with Levi (L2) ----------------------
# A note under the BD funnel, not a KPI: it has no target and no status.

MEETING_DAYS: Final = 90  # the first meetings it looks at: those of the last 90 days
FIRST_CALL_DAYS: Final = 90  # how far before its meeting a lead's first call is looked for
MEETING_MIN_SAMPLE: Final = 5  # leads before the note shows: fewer is too few to judge
WHOLE: Final = Decimal(1)


@dataclass(frozen=True)
class DaysToMeeting:
    """The median days from a lead's first call to its first meeting, and how many leads."""

    days: Decimal | None  # whole days; None with no lead
    leads: int


def median_of(values: Sequence[int]) -> Decimal | None:
    """The middle value, or the mean of the middle two rounded half up to a whole number; None
    for none. Example: 3, 9, 12 and 40 give 11 (10.5, rounded up)."""
    if not values:
        return None
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2:
        return Decimal(ordered[middle])
    pair = Decimal(ordered[middle - 1] + ordered[middle]) / 2
    return pair.quantize(WHOLE, rounding=ROUND_HALF_UP)


def days_to_first_meeting(index: BdIndex, who: Who, as_of: datetime) -> DaysToMeeting:
    """The median days from a lead's first call to its first meeting, over the first meetings
    with new leads that started in the 90 days to `as_of`, as "First meetings booked" counts them
    (`first_meetings_in`: not cancelled, owned by someone counted here, with a company that had
    no deal before it). A lead's first call is its first call by anyone in the 90 days before the
    meeting. A lead with none there is left out: it was met before it was called, or called
    longer ago. Days are Melbourne days, so a call and a meeting on the same day are 0 apart."""
    spans: list[int] = []
    for meeting in first_meetings_in(index, who, as_of - timedelta(days=MEETING_DAYS), as_of):
        if meeting.company_id is None:
            continue
        looked_from = meeting.starts_at - timedelta(days=FIRST_CALL_DAYS)
        call = index.first_call_since(meeting.company_id, looked_from, meeting.starts_at)
        if call is not None:
            spans.append((melbourne_day(meeting.starts_at) - melbourne_day(call.at)).days)
    return DaysToMeeting(median_of(spans), len(spans))


def days_to_meeting_note(found: DaysToMeeting) -> str | None:
    """The funnel's note: "9 days from first call to first meeting, the median of the last 90
    days." None with fewer than 5 leads: too few to judge."""
    if found.days is None or found.leads < MEETING_MIN_SAMPLE:
        return None
    days = int(found.days)
    span = "Under a day" if days == 0 else f"{days} {plural(days, 'day', 'days')}"
    return f"{span} from first call to first meeting, the median of the last 90 days."


def funnel_note(index: BdIndex, who: Who, settings: Settings) -> str | None:
    """The funnel's note as of now, while its setting is on (`bd_show_days_to_first_meeting`)."""
    if not settings.bd_show_days_to_first_meeting:
        return None
    return days_to_meeting_note(days_to_first_meeting(index, who, index.now))


# --- The Sales pipeline's KPIs (T4-2, choice 25) -------------------------------------------------
# How each deal counts is in `facts.py` (the day it was won or lost, due this quarter, quiet) and
# `stages.py` (won, lost, open, and the forecast's weights). All TBC with Levi (L2).

WIN_RATE_DAYS: Final = 90
WIN_RATE_MIN_SAMPLE: Final = 5  # deals won or lost before the rate has a status (TBC)
RATIO_PLACES: Final = Decimal("0.01")
TEAM_TARGET_NOTE: Final = "The quarter's target is the team's, so Just me has no target line."
FIRST_DAY_NOTE: Final = "The quarter started today, so there is no pace to judge it by yet."
NEVER_QUIET: Final = 1_000_000  # no contact on record sorts as the longest quiet


def biggest_first(index: SalesIndex, deals: Iterable[SalesDeal]) -> list[SalesDeal]:
    """The biggest amount first (none last), then the longest without contact."""

    def order(deal: SalesDeal) -> tuple[Decimal, int, str]:
        days = index.quiet_for(deal)
        return (-(deal.amount or Decimal(0)), -(NEVER_QUIET if days is None else days), deal.id)

    return sorted(deals, key=order)


def won_this_quarter(index: SalesIndex, who: Who, as_of: datetime) -> Measure:
    """The money won from the first day of the quarter `as_of` is in, to its day, on the deals of
    someone counted here. Its items are the deals, the newest first."""
    day = melbourne_day(as_of)
    won = index.closed_between("won", who, quarter_start(day), day)
    return Measure(amount_of(won), items=tuple(deal.id for deal in reversed(won)))


def left_to_win(index: SalesIndex, who: Who) -> Decimal | None:
    """What is left to win of the quarter's target today; None with no target."""
    if index.target is None:
        return None
    won = index.closed_between("won", who, quarter_start(index.today), index.today)
    return index.target - amount_of(won)


def pipeline_cover(index: SalesIndex, who: Who, as_of: datetime) -> Measure:
    """The open deals due by the quarter's end, weighted by stage, divided by what is left to win
    of the quarter's target. Only today's is known (`facts.py`). For Just me, or with no target
    set, there is none; with the target won, it is met. Its items are the deals that count, the
    most first."""
    if as_of < index.now:
        return Measure(None)
    due = sorted(
        (deal for deal in index.open_for(who) if index.counts(deal) > 0),
        key=lambda deal: (-index.counts(deal), deal.id),
    )
    items = tuple(deal.id for deal in due)
    left = left_to_win(index, who) if who.basis != "me" else None
    if left is None:
        return Measure(None, items=items, words="No target")
    if left <= 0:
        return Measure(None, items=items, words="Target reached", met=True)
    weighted = sum((index.counts(deal) for deal in due), Decimal(0))
    return Measure((weighted / left).quantize(RATIO_PLACES, rounding=ROUND_HALF_UP), items=items)


def win_rate(index: SalesIndex, who: Who, as_of: datetime) -> Measure:
    """Of the deals won or lost in the 90 days to `as_of` (by the day of each), on the deals of
    someone counted here, the share won (0 to 100). Its items are the deals won, the newest
    first."""
    day = melbourne_day(as_of)
    first = day - timedelta(days=WIN_RATE_DAYS - 1)
    won = index.closed_between("won", who, first, day)
    lost = index.closed_between("lost", who, first, day)
    closed = len(won) + len(lost)
    if not closed:
        return Measure(None, sample=0)
    share = (Decimal(len(won)) * 100 / closed).quantize(ONE_PLACE, rounding=ROUND_HALF_UP)
    return Measure(share, sample=closed, items=tuple(deal.id for deal in reversed(won)))


def deals_gone_quiet(index: SalesIndex, who: Who, as_of: datetime) -> Measure:
    """The open deals of someone counted here whose company nobody has talked to for the quiet
    days, or ever (`facts.py`). Only today's is known. Its items are the deals, the biggest
    first, then the longest quiet."""
    if as_of < index.now:
        return Measure(None)
    quiet = biggest_first(index, (deal for deal in index.open_for(who) if index.is_quiet(deal)))
    return Measure(Decimal(len(quiet)), items=tuple(deal.id for deal in quiet))


def _deals(index: SalesIndex, ids: Iterable[str]) -> list[SalesDeal]:
    return [index.by_id[deal_id] for deal_id in ids if deal_id in index.by_id]


def _won_note(measure: Measure, index: SalesIndex, who: Who) -> str | None:
    said = [TEAM_TARGET_NOTE] if who.basis == "me" else []
    if who.basis != "me" and index.target is not None and days_gone(index.today) == 0:
        said.append(FIRST_DAY_NOTE)
    missing = sum(1 for deal in _deals(index, measure.items) if deal.amount is None)
    if missing:
        said.append(
            f"{missing} won {plural(missing, 'deal', 'deals')} this quarter "
            f"{plural(missing, 'has', 'have')} no amount in HubSpot, so "
            f"{plural(missing, 'it adds', 'they add')} nothing."
        )
    return " ".join(said) or None


def _cover_note(measure: Measure, index: SalesIndex, who: Who) -> str | None:
    counted = sum((index.counts(deal) for deal in _deals(index, measure.items)), Decimal(0))
    due = f"due by {short_day(index.quarter_end)}"
    if who.basis == "me":
        said = (
            "Cover needs a target, and the quarter's target is the team's. Your open deals "
            f"{due} count {money_text(counted)} toward the forecast."
        )
    elif measure.met:
        said = "The quarter's target is won: nothing is left to cover."
    elif index.target is None:
        said = (
            f"No target is set for the quarter. The open deals {due} count "
            f"{money_text(counted)} toward the forecast."
        )
    else:
        left = left_to_win(index, who) or Decimal(0)
        said = (
            f"{money_text(counted)} weighted, from the open deals {due}, against "
            f"{money_text(left)} left to win."
        )
    undated = sum(1 for deal in index.open_for(who) if deal.close_date is None)
    if undated:
        said += (
            f" {undated} open {plural(undated, 'deal has', 'deals have')} no close date, so "
            f"{plural(undated, 'it does', 'they do')} not count."
        )
    return said


def _win_rate_note(measure: Measure, index: SalesIndex, who: Who) -> str | None:
    if not measure.sample:
        return "No deals won or lost in the last 90 days."
    if measure.sample < WIN_RATE_MIN_SAMPLE:
        return f"Too few deals won or lost to judge yet: {measure.sample}."
    return f"{len(measure.items)} of {measure.sample} deals won or lost were won."


def _quiet_meaning(settings: Settings) -> str:
    days = settings.today_quiet_days
    return f"Open deals with no contact for {days} {plural(days, 'day', 'days')} or more"


def _quiet_note(measure: Measure, index: SalesIndex, who: Who) -> str | None:
    worth = amount_of(_deals(index, measure.items))
    return f"Worth {money_text(worth)} in all." if worth else None


# --- Value at risk (PLAN-V31 T4-3, choice 30), TBC with Levi (L2) ------------------------------
# The main line of "Deals gone quiet"; the card keeps its own count.


def value_at_risk(index: SalesIndex, who: Who) -> AtRisk:
    """The open deals of someone counted here that have gone quiet (as "Deals gone quiet" counts
    them) or whose close date has passed (as Do next's "Move the date" counts them), each deal
    counted once, and the money in them. Only today's is known, as for quiet deals: our copy
    keeps how a deal stands now. Example: A$2.5M gone quiet, and A$250K both quiet and overdue,
    is A$2.75M in 2 deals, not A$3M in 3."""
    found = biggest_first(
        index,
        (deal for deal in index.open_for(who) if index.is_quiet(deal) or index.is_late(deal)),
    )
    return AtRisk(
        value=amount_of(found),
        deals=tuple(deal.id for deal in found),
        quiet=sum(1 for deal in found if index.is_quiet(deal)),
        late=sum(1 for deal in found if index.is_late(deal)),
    )


def risk_line(risk: AtRisk) -> str | None:
    """The card's main line: "A$240K at risk in 2 quiet deals", "... in 1 overdue deal" or "...
    in 3 quiet or overdue deals". With no amount on any of them: "2 quiet deals at risk, with no
    amount in HubSpot". None when no deal is at risk."""
    count = len(risk.deals)
    if not count:
        return None
    if risk.quiet == count:
        kind = "quiet"
    elif risk.late == count:
        kind = "overdue"
    else:
        kind = "quiet or overdue"
    deals = f"{count} {kind} {plural(count, 'deal', 'deals')}"
    if risk.value <= 0:
        return f"{deals} at risk, with no amount in HubSpot"
    return f"{money_text(risk.value)} at risk in {deals}"


def _quiet_risk(index: SalesIndex, who: Who, settings: Settings) -> AtRisk | None:
    return value_at_risk(index, who) if settings.sales_show_value_at_risk else None


WON_QUARTER: Final = KpiSpec[SalesIndex](
    key="won_quarter",
    name="Won this quarter",
    meaning="Deals won since the quarter started",
    period="This quarter",
    unit="aud",
    count=won_this_quarter,
    rule="target",
    change_days=91,  # about a quarter; `change_at` finds the same day exactly
    change_words="the same day last quarter",
    target_setting="sales_target_quarter_aud",
    team_target=True,
    pace_share=share_gone,
    change_at=same_point_last_quarter,
    note=_won_note,
)
PIPELINE_COVER: Final = KpiSpec[SalesIndex](
    key="pipeline_cover",
    name="Pipeline cover",
    meaning="Open deals weighted by stage, divided by what is left to reach the target",
    period="This quarter",
    unit="ratio",
    count=pipeline_cover,
    rule="target",
    change_days=7,
    change_words="a week ago",
    target_setting="sales_target_cover",
    team_target=True,
    note=_cover_note,
)
WIN_RATE: Final = KpiSpec[SalesIndex](
    key="win_rate",
    name="Win rate",
    meaning="Won, divided by won or lost",
    period="Last 90 days",
    unit="percent",
    count=win_rate,
    rule="target",
    change_days=WIN_RATE_DAYS,
    change_words="the 90 days before",
    target_setting="sales_target_win_rate_pct",
    min_sample=WIN_RATE_MIN_SAMPLE,
    note=_win_rate_note,
)
QUIET_DEALS: Final = KpiSpec[SalesIndex](
    key="quiet_deals",
    name="Deals gone quiet",
    meaning="Open deals with no contact for 14 days or more",
    period=None,
    unit="count",
    count=deals_gone_quiet,
    rule="problems",
    change_days=7,
    change_words="a week ago",
    meaning_for=_quiet_meaning,
    note=_quiet_note,
    risk=_quiet_risk,
)
# In the order the cards show. The first is the headline: the answer line rests on it.
SALES_KPIS: Final[tuple[KpiSpec[SalesIndex], ...]] = (
    WON_QUARTER,
    PIPELINE_COVER,
    WIN_RATE,
    QUIET_DEALS,
)
