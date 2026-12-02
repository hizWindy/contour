"""Every KPI, the status rules and the answer line (PLAN-V30 T3-2, choices 3 to 5).

**One place defines each KPI** (`KpiSpec`): its name, the meaning on its card, its period, how it
is counted (`count`: pure code over the facts, for whom and as of when), its target setting and
its status rule. `evaluate` turns one into its card: the value, the target line, the pace line
when time matters, the change on the period before, the 8-week trend and the status. Sales
(T4-2) adds its own specs here, the same way.

**The status rules** (all TBC with Levi):
- A **target** KPI has no status while its target is blank (the setting is empty). Otherwise its
  value is compared with the pace when time matters (a calendar period, like Sales' quarter),
  else with the target: at or above it is On track; less than 15% short (`WATCH_BAND`) is Watch;
  further short is Behind. Where lower is better, the other way round. A rate with fewer than
  `min_sample` in it has no status: too few to judge.
- A **problem count** (its target is none, like "Waiting for a follow-up"): none is On track, one
  or more is Needs you.
- Amber only for Behind and Needs you (choice 4); the words are `STATUS_WORDS`.

**The trend** is the KPI's own value as it stood at the end of each of the last 8 weeks, oldest
first; the last point is today's. **The change** is today's value less the value one period
before ("Up 2 on the 30 days before"). A count with no period, how things stand now, is compared
with a week ago.

**The answer line** is code's, never Claude's (choice 4): a verdict from the headline KPI's status,
then the facts in a sentence, then the module's own sentence, like "Not yet. 12 of 16 first
meetings booked. Leads stall after the first call." The verdicts (`verdict_of`): On track when the
headline is on track and no other KPI is amber; Mostly when the headline is on track with another
KPI amber, or in the Watch band; Probably when it is short but the forecast still reaches the
target (Sales' question, T4-2); Not yet when it is short. No verdict while the headline has no
target.

**The BD pipeline's KPIs** (T4-1, choice 24) are at the end, with how each is counted.
"""

import bisect
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final, Literal

from apps.dashboards.facts import BOOKED_AHEAD, BdIndex, Meeting, Who
from apps.dashboards.schemas import AnswerOut, KpiOut, Status, TrendPoint, Unit
from apps.dashboards.words import (
    count_text,
    melbourne_day,
    money_text,
    percent_text,
    plural,
)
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
    items: tuple[str, ...] = ()  # the ids behind it (companies or meetings), the most urgent first
    ahead: int = 0  # booked for the weeks ahead, not counted yet (first meetings)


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
    # One more line for the card, when it matters (like where the calls were counted from).
    note: Callable[[Measure, F], str | None] | None = None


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
    """The status (see the module text). None: no target, nothing counted, or too few to
    judge."""
    if value is None:
        return None
    if rule == "problems":
        return "on_track" if value <= 0 else "needs_you"
    if target is None:
        return None
    if sample is not None and sample < min_sample:
        return None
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
    """A value as the card shows it: "12", "42%" or "$1.5M"."""
    if unit == "percent":
        return percent_text(value)
    if unit == "aud":
        return money_text(value)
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
    if spec.per_rep and who.basis == "me":
        return f"Target {amount_text(spec.unit, each)} {spec.per_words}".rstrip()
    if spec.per_rep:
        reps = f"{who.reps} {plural(who.reps, 'rep', 'reps')}"
        each_words = f"{amount_text(spec.unit, each)} a rep {spec.per_words}".rstrip()
        return f"Target {amount_text(spec.unit, target)}: {each_words}, {reps}"
    return f"Target {amount_text(spec.unit, target)}"


# --- A KPI's card --------------------------------------------------------------------------------


def target_of[F](
    spec: KpiSpec[F], settings: Settings, who: Who
) -> tuple[Decimal | None, Decimal | None]:
    """(the target for whom, each rep's), from its Admin setting. Blank stays blank, and so does
    a per-rep target with no reps to count."""
    if spec.rule == "problems":
        return Decimal(0), Decimal(0)
    if spec.target_setting is None:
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
    before = spec.count(facts, who, now - timedelta(days=spec.change_days))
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
    value_text = amount_text(spec.unit, current.value) if current.value is not None else "None yet"
    card = KpiOut(
        key=spec.key,
        name=spec.name,
        meaning=spec.meaning,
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
        note=spec.note(current, facts) if spec.note is not None else None,
        headline=headline,
    )
    return Evaluated(card, current)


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
    return [
        meeting
        for meeting in index.first_meetings
        if meeting.company_id is not None
        and since < meeting.starts_at <= until
        and who.has(meeting.owner_id)
        and index.is_lead(meeting.company_id, melbourne_day(meeting.starts_at))
    ]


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


def _first_meetings_note(measure: Measure, index: BdIndex) -> str | None:
    if measure.ahead <= 0:
        return None
    return f"Plus {measure.ahead} booked for the weeks ahead."


def _calls_note(measure: Measure, index: BdIndex) -> str | None:
    return CALLS_THIN_NOTE if index.facts.calls_thin else None


def _rate_note(measure: Measure, index: BdIndex) -> str | None:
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
