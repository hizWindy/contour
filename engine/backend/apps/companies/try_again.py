"""Who to ring again, and when (PLAN-V41 T3-1, choices 31 to 33): the rules behind Call logs'
Try again tab. Pure code over plain facts: no database here, and no AI. The reads are in
`try_again_store.py`.

- **Who is on the list** (`why_off`): someone whose newest call from me was No answer, Left
  voicemail, Left live message or Busy, in the last 14 days, and nobody at Contour got through
  since. Never a wrong number, someone we meet, someone I pressed "Stop trying" for, or someone
  rung in the last 24 hours, by me or by a teammate. Nobody at a weekend (`at_weekend`).
- **Stop trying** counts until I ring them again: a newer call of mine is a new start.
- **Tries in a row** (`tries_in_a_row`): my calls since anyone last got through. A wrong number
  ends the row too, because the number changed after it. So does a call of mine with no outcome:
  nobody knows how it went, so the list never says more tries than there were.
- **The parts of a day** (`part_at`): morning (9 to 12), midday (12 to 2) and afternoon (2 to 5),
  in the client's own city. A call outside them is a try, in no part.
- **The next part to try** (`suggest`): one they weren't rung in. That is the part it is now, if
  it's one of those; else the one where people pick up most for me; else morning, then
  afternoon, then midday. With all three tried: when that company picked up before, or else
  when people pick up most for me. After 6 tries in a row: an email instead.
- **The order** (`order_key`): a good time right now first. Then people at a company with an open
  deal or on this month's My accounts. Then the newest call.

The three numbers (14 days, 6 tries, 24 hours) are settings (`try_again_days`, `try_again_most`
and `try_again_gap_hours`).
"""

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Final, Literal
from zoneinfo import ZoneInfo

Part = Literal["morning", "midday", "afternoon"]
# Why someone isn't on the list now.
Off = Literal["no_try", "reached", "wrong_number", "met", "stopped", "too_old", "resting"]
# Why this part: not tried yet, they picked up then, people pick up most for me then, or the
# usual order. "enough": an email instead.
Why = Literal["untried", "they_picked_up", "picks_up_most", "usual", "enough"]

MELBOURNE: Final = ZoneInfo("Australia/Melbourne")
PARTS: Final[tuple[Part, ...]] = ("morning", "midday", "afternoon")
# Each part's hours on the client's own clock: from, and up to but not including.
HOURS: Final[Mapping[Part, tuple[int, int]]] = {
    "morning": (9, 12),
    "midday": (12, 14),
    "afternoon": (14, 17),
}
# With nothing to go on. Midday is last: many people are at lunch.
USUAL: Final[tuple[Part, ...]] = ("morning", "afternoon", "midday")
MISSED: Final = frozenset({"No answer", "Left voicemail", "Left live message", "Busy"})
REACHED: Final = "Connected"
WRONG_NUMBER: Final = "Wrong number"
# Fewer calls than this in a part of the day say nothing about it.
ENOUGH_CALLS: Final = 5


@dataclass(frozen=True)
class Ring:
    """One call to someone, made by me or by a teammate. `outcome` as HubSpot names it, or None
    when nobody said how it went."""

    at: datetime
    outcome: str | None
    mine: bool = True


@dataclass(frozen=True)
class Limits:
    days: int = 14  # my newest try is at most this many days old
    most: int = 6  # after this many tries in a row: an email instead
    gap_hours: int = 24  # between two tries


@dataclass(frozen=True)
class PickUps:
    """My own calls by part of the day, and how many of them someone answered."""

    calls: Mapping[Part, int] = field(default_factory=dict)
    answered: Mapping[Part, int] = field(default_factory=dict)

    def share(self, part: Part) -> float | None:
        """The share someone answered, or None with too few calls to say."""
        calls = self.calls.get(part, 0)
        return self.answered.get(part, 0) / calls if calls >= ENOUGH_CALLS else None


@dataclass(frozen=True)
class Suggestion:
    part: Part | None  # None: an email instead
    why: Why


def newest_first(rings: Sequence[Ring]) -> list[Ring]:
    return sorted(rings, key=lambda ring: ring.at, reverse=True)


def at_weekend(now: datetime) -> bool:
    """A Saturday or a Sunday in Melbourne, as every day in Contour HQ is counted."""
    return now.astimezone(MELBOURNE).weekday() >= 5


# --- Who is on the list --------------------------------------------------------------------------


def why_off(
    rings: Sequence[Ring],
    *,
    meeting: bool,
    stopped_at: datetime | None,
    now: datetime,
    limits: Limits,
) -> Off | None:
    """Why this person isn't on the list now, or None: they are on it. `rings`: every call to
    them that we know of, mine and my teammates', in any order. `meeting`: we meet them, or met
    them since my newest try."""
    calls = newest_first(rings)
    mine = next((ring for ring in calls if ring.mine), None)
    if mine is None:
        return "no_try"
    later = [ring for ring in calls if ring.at > mine.at]
    if mine.outcome == REACHED or any(ring.outcome == REACHED for ring in later):
        return "reached"
    if mine.outcome == WRONG_NUMBER or any(ring.outcome == WRONG_NUMBER for ring in later):
        return "wrong_number"
    if mine.outcome not in MISSED:
        return "no_try"
    if meeting:
        return "met"
    if stopped_at is not None and stopped_at >= mine.at:
        return "stopped"
    if now - mine.at > timedelta(days=limits.days):
        return "too_old"
    if now - calls[0].at < timedelta(hours=limits.gap_hours):
        return "resting"
    return None


def tries_in_a_row(rings: Sequence[Ring]) -> list[Ring]:
    """My tries since anyone last got through, the newest first (see the module text)."""
    found: list[Ring] = []
    for ring in newest_first(rings):
        if ring.mine and ring.outcome in MISSED:
            found.append(ring)
        elif ring.mine or ring.outcome in (REACHED, WRONG_NUMBER):
            break
    return found


# --- When to ring them ---------------------------------------------------------------------------


def part_at(moment: datetime, zone: ZoneInfo) -> Part | None:
    """The part of the day it is then, on that city's clock. None: before 9 or from 5."""
    hour = moment.astimezone(zone).hour
    return next((part for part in PARTS if HOURS[part][0] <= hour < HOURS[part][1]), None)


def part_now(now: datetime, zone: ZoneInfo) -> Part | None:
    """The part of the day it is there now. None outside office hours, and at a weekend there."""
    return None if now.astimezone(zone).weekday() >= 5 else part_at(now, zone)


def parts_tried(tries: Sequence[Ring], zone: ZoneInfo) -> Counter[Part]:
    """How many of these tries were in each part of the client's day."""
    return Counter(part for ring in tries if (part := part_at(ring.at, zone)) is not None)


def _most(found: Mapping[Part, float]) -> Part:
    """The part with the most. A tie goes by the usual order."""
    return max(found, key=lambda part: (found[part], -USUAL.index(part)))


def best_for_me(me: PickUps, among: Sequence[Part]) -> Part | None:
    """The part, of these, when people pick up most for me. None when my calls don't say."""
    shares = {part: share for part in among if (share := me.share(part))}
    return _most(shares) if shares else None


def suggest(
    tried: Mapping[Part, int],
    tries: int,
    *,
    now_part: Part | None,
    them: Mapping[Part, int],
    me: PickUps,
    most: int,
) -> Suggestion:
    """What to try next (see the module text). `them`: how often that company picked up in each
    part of its day, whoever rang."""
    if tries >= most:
        return Suggestion(None, "enough")
    untried = [part for part in USUAL if not tried.get(part)]
    if untried:
        if now_part in untried:
            return Suggestion(now_part, "untried")
        return Suggestion(best_for_me(me, untried) or untried[0], "untried")
    picked_up = {part: float(count) for part, count in them.items() if count > 0}
    if picked_up:
        return Suggestion(_most(picked_up), "they_picked_up")
    mine = best_for_me(me, PARTS)
    if mine is not None:
        return Suggestion(mine, "picks_up_most")
    return Suggestion(USUAL[0], "usual")


def order_key(
    *, good_now: bool, first: bool, last_at: datetime, key: str
) -> tuple[bool, bool, float, str]:
    """Sorts the list, the best to ring first. `first`: an open deal, or on My accounts."""
    return (not good_now, not first, -last_at.timestamp(), key)


# --- The words -----------------------------------------------------------------------------------

IN_THE: Final[Mapping[Part, str]] = {
    "morning": "in the morning",
    "midday": "at midday",
    "afternoon": "in the afternoon",
}
THE: Final[Mapping[Part, str]] = {
    "morning": "the morning",
    "midday": "midday",
    "afternoon": "the afternoon",
}
TRY: Final[Mapping[Part, str]] = {
    "morning": "Try a morning",
    "midday": "Try midday",
    "afternoon": "Try an afternoon",
}


def times(count: int) -> str:
    return {1: "once", 2: "twice"}.get(count, f"{count} times")


def words_of(tried: Mapping[Part, int], tries: int, suggestion: Suggestion) -> str:
    """The row's own line, like "You tried twice in the afternoon. Try a morning." After enough
    tries in a row: "6 tries, no answer. Try an email." (PLAN-V41's words)."""
    if suggestion.part is None:
        return f"{tries} {'try' if tries == 1 else 'tries'}, no answer. Try an email."
    used = [part for part in PARTS if tried.get(part)]
    if not used:
        said = "You tried before 9 am or after 5 pm."
    elif len(used) == 1:
        said = f"You tried {times(tried[used[0]])} {IN_THE[used[0]]}."
    elif len(used) == 2:
        said = f"You tried {THE[used[0]]} and {THE[used[1]]}."
    else:
        said = "You tried every part of the day."
    because = {
        "they_picked_up": ": that's when they picked up before",
        "picks_up_most": ": that's when most people pick up for you",
    }.get(suggestion.why, "")
    return f"{said} {TRY[suggestion.part]}{because}."
