"""The realistic total's maths (PLAN-V38 T6-6, AI task 10): a likely range beside this quarter's
total, from how often dates slipped in past meetings. Pure: no database, no AI, exact fractions.

- **What it learns from:** each meeting's copy of the list (`meeting_projects`), for the last 26
  meetings that ended (TBC). It shows after 12 (`MEETINGS_NEEDED`).
- **A chance and a slip:** for two meetings in a row in the same quarter, each project in a "this
  quarter" section at the first (`bd_now` or `cr_now`, its date known) that is in the second's copy
  too is a chance. It slipped when its date at the second meeting is after the end of the first
  meeting's quarter: it left the quarter. A date that moved inside the quarter, a date cleared, or
  a project taken off isn't a slip. Two meetings in different quarters aren't compared: the
  quarter itself changed. The date is the one that places a project (choice 11): CR's contract
  date, BD's strategy date when it has one, else its contract date.
- **The range:** each project in this quarter's sections counts by its chance of staying in the
  quarter: (1 - the slip rate) for each meeting left before the quarter ends (at least one). The
  high end uses the lower quartile of the pairs' slip rates, and the low end the upper quartile
  (TBC), so the range is as wide as the real slips were uneven. A pair with fewer than 3 chances
  is too small to count in the spread (TBC). Both ends are rounded to the nearest A$10,000, and
  the high end is never more than the total. Every project counts the same chance (TBC: a
  project's own moves could weigh it).
- **The projects most at risk:** up to 3 in this quarter, by code's signs, the strongest first: a
  date that moved (the most moves first), a date that passed, then weeks with no activity; then
  the biggest value.
"""

import math
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from fractions import Fraction
from itertools import pairwise
from typing import Final, Literal

from apps.strategy_meeting.cycle import Schedule, is_meeting_day
from apps.strategy_meeting.rules import DateKind, GroupKey, deciding_date, short_day
from core.quarters import quarter_end, quarter_start

MEETINGS_NEEDED: Final = 12
MEETINGS_READ: Final = 26  # the last meetings that ended, half a year of weekly ones (TBC)
SPREAD_CHANCES: Final = 3  # a pair needs this many chances to count in the spread (TBC)
SPREAD_PAIRS: Final = 4  # and the spread needs this many such pairs (TBC)
LOW_QUARTILE: Final = Fraction(1, 4)
HIGH_QUARTILE: Final = Fraction(3, 4)
ROUND_CENTS: Final = 1_000_000  # A$10,000
AT_RISK_MOST: Final = 3
NOW_SECTIONS: Final = frozenset({"bd_now", "cr_now"})

Sign = Literal["moved", "passed", "quiet"]


# --- What the meetings' copies say ---------------------------------------------------------------


@dataclass(frozen=True)
class Seen:
    """One project in one meeting's copy: its deal, its section and the date that placed it."""

    deal_id: str
    section: str
    day: date | None


@dataclass(frozen=True)
class Held:
    """One meeting that ended, and its copy of the list."""

    on: date
    seen: tuple[Seen, ...]


def seen_of(deal_id: str, section: str, strategy_on: date | None, close_on: date | None) -> Seen:
    """A copy's row as the maths reads it: the date that placed it, by its section's group."""
    group: GroupKey = "cr" if section.startswith("cr") else "bd"
    _, day = deciding_date(group, strategy_on, close_on)
    return Seen(deal_id, section, day)


@dataclass(frozen=True)
class Slips:
    """How often dates slipped out of their quarter between meetings (see the module text)."""

    meetings: int  # meetings read
    first_on: date | None  # the first of them
    pairs: int  # meetings in a row, in one quarter, with at least one chance
    chances: int
    slipped: int
    rates: tuple[Fraction, ...]  # each such pair's rate, when it has `SPREAD_CHANCES` or more

    @property
    def rate(self) -> Fraction | None:
        return Fraction(self.slipped, self.chances) if self.chances else None


def slips_of(held: Sequence[Held]) -> Slips:
    """Every chance and slip in these meetings (see the module text), in any order."""
    ordered = sorted(held, key=lambda meeting: meeting.on)
    pairs = chances = slipped = 0
    rates: list[Fraction] = []
    for before, after in pairwise(ordered):
        if quarter_start(before.on) != quarter_start(after.on):
            continue
        last_day = quarter_end(before.on)
        later = {seen.deal_id: seen for seen in after.seen}
        pair_chances = pair_slipped = 0
        for seen in before.seen:
            then = later.get(seen.deal_id)
            if seen.section not in NOW_SECTIONS or seen.day is None or then is None:
                continue
            pair_chances += 1
            pair_slipped += then.day is not None and then.day > last_day
        if not pair_chances:
            continue
        pairs += 1
        chances += pair_chances
        slipped += pair_slipped
        if pair_chances >= SPREAD_CHANCES:
            rates.append(Fraction(pair_slipped, pair_chances))
    return Slips(
        meetings=len(ordered),
        first_on=ordered[0].on if ordered else None,
        pairs=pairs,
        chances=chances,
        slipped=slipped,
        rates=tuple(rates),
    )


def quartile(values: Sequence[Fraction], q: Fraction) -> Fraction:
    """The value `q` of the way through the sorted values, between two neighbours when it falls
    between them. 0 for no values."""
    ordered = sorted(values)
    if not ordered:
        return Fraction(0)
    place = q * (len(ordered) - 1)
    below = math.floor(place)
    above = min(below + 1, len(ordered) - 1)
    return ordered[below] + (ordered[above] - ordered[below]) * (place - below)


def meetings_left(schedule: Schedule, first: date, last: date) -> int:
    """The meeting days from `first` (the meeting the week is heading to) to `last` (the
    quarter's last day), and never fewer than one: a date can still slip before the quarter
    ends."""
    count = 0
    day = first
    while day <= last:
        count += is_meeting_day(schedule, day)
        day += timedelta(days=1)
    return max(count, 1)


# --- The range ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class Likely:
    """This quarter's likely range, and what it was worked out from."""

    low_cents: int
    high_cents: int
    total_cents: int
    worst_rate: Fraction  # the upper quartile of the pairs' slip rates: the low end
    best_rate: Fraction  # their lower quartile: the high end
    left: int  # meetings left this quarter


def _nearest(cents: Fraction) -> int:
    """To the nearest A$10,000, a half going up."""
    return math.floor(cents / ROUND_CENTS + Fraction(1, 2)) * ROUND_CENTS


def likely(values: Iterable[int | None], slips: Slips, left: int) -> Likely | None:
    """The range for this quarter's projects' values (see the module text). None before 12
    meetings, with too few pairs to learn from, or when this quarter has no value."""
    if slips.meetings < MEETINGS_NEEDED or len(slips.rates) < SPREAD_PAIRS:
        return None
    total = sum(value for value in values if value is not None and value > 0)
    if total <= 0:
        return None
    steps = max(left, 1)
    worst_rate = quartile(slips.rates, HIGH_QUARTILE)
    best_rate = quartile(slips.rates, LOW_QUARTILE)
    low = _nearest(total * (1 - worst_rate) ** steps)
    high = min(_nearest(total * (1 - best_rate) ** steps), total)
    return Likely(
        low_cents=min(low, high),
        high_cents=high,
        total_cents=total,
        worst_rate=worst_rate,
        best_rate=best_rate,
        left=steps,
    )


# --- The projects most at risk -----------------------------------------------------------------


@dataclass(frozen=True)
class AtRiskView:
    """A project in this quarter's sections, as the risk ranking reads it."""

    project_id: uuid.UUID
    company_name: str | None
    deal_name: str
    cents: int | None
    date_kind: DateKind
    day: date | None
    passed: bool  # its date is before today
    moves: int  # how often its date moved over recent meetings
    quiet_days: int | None  # days since its last call, email or meeting. None: not known


@dataclass(frozen=True)
class AtRisk:
    view: AtRiskView
    sign: Sign  # its strongest sign
    words: str  # "date moved 2 times", "contract date passed on 5 Dec", "quiet for 20 days"


def _signs(view: AtRiskView, quiet_days: int) -> list[Sign]:
    found: list[Sign] = []
    if view.moves >= 1:
        found.append("moved")
    if view.passed and view.day is not None:
        found.append("passed")
    if view.quiet_days is not None and view.quiet_days >= quiet_days:
        found.append("quiet")
    return found


_DATE_WORDS: Final = {"strategy": "strategy date", "close": "contract date"}


def sign_words(view: AtRiskView, sign: Sign, today: date) -> str:
    """One sign in a person's words."""
    if sign == "moved":
        return "date moved once" if view.moves == 1 else f"date moved {view.moves} times"
    if sign == "passed" and view.day is not None:
        return f"{_DATE_WORDS[view.date_kind]} passed on {short_day(view.day, today)}"
    return f"quiet for {view.quiet_days} days"


def at_risk(
    views: Iterable[AtRiskView], today: date, *, quiet_days: int, most: int = AT_RISK_MOST
) -> list[AtRisk]:
    """The projects most at risk (see the module text): only those with a sign."""
    ranked: list[tuple[tuple[int, int, int, int, str], AtRisk]] = []
    for view in views:
        signs = _signs(view, quiet_days)
        if not signs:
            continue
        order = (
            -view.moves,
            0 if view.passed else 1,
            -(view.quiet_days or 0),
            -(view.cents or 0),
            f"{view.company_name or ''} {view.deal_name} {view.project_id}".lower(),
        )
        ranked.append((order, AtRisk(view, signs[0], sign_words(view, signs[0], today))))
    ranked.sort(key=lambda item: item[0])
    return [item for _, item in ranked[: max(most, 0)]]


def name_of(view: AtRiskView) -> str:
    """A project as the lines name it: its company and project, or the project alone."""
    company = (view.company_name or "").strip()
    if company and company.lower() not in view.deal_name.lower():
        return f"{company} {view.deal_name}"
    return view.deal_name


# --- Code's own lines under "Why?" -------------------------------------------------------------


def _list(parts: Sequence[str]) -> str:
    if len(parts) <= 1:
        return "".join(parts)
    return f"{', '.join(parts[:-1])} and {parts[-1]}"


def code_lines(found: Likely, slips: Slips, risks: Sequence[AtRisk], today: date) -> list[str]:
    """What shows under "Why?" when AI's lines aren't there."""
    since = short_day(slips.first_on, today) if slips.first_on is not None else ""
    lines = [
        f"Each project counts by its chance of staying in this quarter, learned from the "
        f"{slips.meetings} meetings since {since}.",
        f"{slips.slipped} of {slips.chances} dates slipped out of their quarter by the next "
        f"meeting, and {found.left} {'meeting is' if found.left == 1 else 'meetings are'} left "
        "this quarter.",
    ]
    if risks:
        named = [f"{name_of(risk.view)} ({risk.words})" for risk in risks]
        lines.append(f"Most at risk: {_list(named)}.")
    return lines
