"""How My accounts ranks a person's HubSpot companies (PLAN-V29 choices 24 and 26). Pure code: the
same companies always get the same order, with no Claude request and no database. Free text from
elsewhere (a report sign's words) loses any email address or phone number (`scrub`).

- **Reasons** are the changes we know of, each with its source and link:
  - Property Daily's (or Arealytics') lease end, 1 to 3 years away: 25 points within 2 years,
    15 after that;
  - a fresh research report's signs, by strength: 25, 18, 10 or 4;
  - the news pass's items: growth 30, a merger 30, a new top leader 25 and office news 20, and
    10 more for a strong one;
  - Core Signal's saved numbers (PLAN-V30 T1-3), when the newest snapshot read in the last 92 days
    meets the rules' growth marks (the headcount up 20% or more in 12 months, or 10 or more job
    ads open): 20 points, as for office news. The snapshot is read free: nothing asks Core Signal.
  - a big move Core Signal saw (PLAN-V30 T2-3: the monthly tracking's comparison of two reads, or
    a change alert, core/coresignal/moves.py) in the last 31 days: a headcount jump, a new senior
    leader, a new office or a capital raise. 30 points, and always "Jump on this now".
  Core Signal's two say their change only, like "A new COO.", as Today does: the source under
  the words names Core Signal, so the words don't say it again.
- **The score** is the best reason's points, 5 more for each of the next two, and the last
  activity's: worked in the last 30 days, 10 fewer (someone is on it); quiet for 6 months to 2
  years, 10 more; quiet for longer, or never worked, 5 more.
- **The order:** "Jump on this now" first, then the score, then the bigger company, then A to Z.
- **The pick** is the first `how_many` with at least one reason: a company with no change isn't
  worth a call this month, whatever its last activity.
- **Jump on this now:** a new top leader, or a strong growth sign or merger, from the last 14
  days (choice 26), or a big move Core Signal saw in the last 31 days (PLAN-V30 T2-3).

Signal Hire's saved headcount isn't a reason: its saved copy keeps one count, with no history.
Every number here is TBC with Levi (the growth reason's 20 points and 92 days, and a move's 30
points and 31 days, are PLAN-V30's, L5).
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Final, Literal, get_args

from apps.companies.facts import scrub
from core.coresignal.moves import JUMP_WORDS, MOVE_DAYS, Move, MoveKind

ReasonKind = Literal["lease_end", "report_sign", "growth", "leader", "merger", "office"]
NewsKind = Literal["growth", "leader", "merger", "office"]
NEWS_KINDS: Final[tuple[str, ...]] = get_args(NewsKind)

LEASE_FROM_DAYS: Final = 365  # a lease end 1 to 3 years away (choice 24)
LEASE_SOON_DAYS: Final = 2 * 365
LEASE_TO_DAYS: Final = 3 * 365
LEASE_POINTS: Final = {"soon": 25, "later": 15}
SIGN_POINTS: Final[dict[str | None, int]] = {"very_high": 25, "high": 18, "medium": 10, "low": 4}
UNRATED_SIGN_POINTS: Final = 4
NEWS_POINTS: Final[dict[str, int]] = {"growth": 30, "merger": 30, "leader": 25, "office": 20}
STRONG_POINTS: Final = 10
GROWTH_POINTS: Final = 20  # Core Signal's saved numbers meet the growth marks (TBC with Levi, L5)
GROWTH_DAYS: Final = 92  # a snapshot read longer ago than this is no reason (TBC with Levi, L5)
GROWTH_SOURCE: Final = "Core Signal"
MOVE_POINTS: Final = 30  # a big move Core Signal saw (PLAN-V30 T2-3, TBC with Levi, L5)
# A move's reason kind, as the list shows it: a new leader and a new office as the news's own.
MOVE_KINDS: Final[dict[MoveKind, ReasonKind]] = {
    "headcount_jump": "growth",
    "new_leader": "leader",
    "new_office": "office",
    "capital_raise": "growth",
}
NEXT_POINTS: Final = 5  # for each of the next two reasons
NEXT_REASONS: Final = 2
JUMP_DAYS: Final = 14
JUMP_KINDS: Final = frozenset({"growth", "merger"})  # with `strong`; a new top leader always


@dataclass(frozen=True)
class Reason:
    """One change we know of, as the list shows it."""

    kind: ReasonKind
    text: str
    day: date | None  # when it happened (for a lease: when the record says so)
    source: str  # like Property Daily, Research, or the news page's site
    url: str | None
    points: int
    jump: bool = False

    def as_json(self) -> dict[str, Any]:
        """How a pick keeps it."""
        return {
            "kind": self.kind,
            "text": self.text,
            "day": self.day.isoformat() if self.day is not None else None,
            "source": self.source,
            "url": self.url,
            "jump": self.jump,
        }


@dataclass(frozen=True)
class Candidate:
    """One HubSpot company of the owner, and what we know of it."""

    hubspot_id: str
    name: str
    staff: int | None
    last_activity: date | None  # Melbourne date
    reasons: tuple[Reason, ...] = ()


@dataclass(frozen=True)
class Ranked:
    candidate: Candidate
    score: int
    jump: bool

    @property
    def reasons(self) -> list[Reason]:
        """The reasons as the list shows them: Jump first, then the best."""
        return sorted(self.candidate.reasons, key=lambda reason: (not reason.jump, -reason.points))


def month_words(day: date) -> str:
    """'March 2028'."""
    return f"{day:%B %Y}"


def activity_points(last: date | None, today: date) -> int:
    if last is None:
        return 5
    quiet = (today - last).days
    if quiet < 30:
        return -10
    if quiet < 183:
        return 0
    if quiet <= 2 * 365:
        return 10
    return 5


def lease_reason(
    lease_end: date, *, source: str, url: str | None, day: date | None, today: date
) -> Reason | None:
    """Property Daily's (or Arealytics') lease end, when it is 1 to 3 years away."""
    away = (lease_end - today).days
    if not LEASE_FROM_DAYS <= away <= LEASE_TO_DAYS:
        return None
    points = LEASE_POINTS["soon"] if away <= LEASE_SOON_DAYS else LEASE_POINTS["later"]
    return Reason(
        kind="lease_end",
        text=f"{source}: the lease ends {month_words(lease_end)}.",
        day=day,
        source=source,
        url=url,
        points=points,
    )


def sign_day(text: str | None) -> date | None:
    """A report sign's date, YYYY-MM-DD or YYYY-MM (the month's first day)."""
    if not text:
        return None
    try:
        return date.fromisoformat(text if len(text) == 10 else f"{text}-01")
    except ValueError:
        return None


def sign_reason(
    what: str, *, strength: str | None, day_text: str | None, url: str | None
) -> Reason | None:
    """One sign of a fresh research report. Its words lose any email address or phone number,
    as the news's do, whatever the report holds (PLAN-V29 T4-4)."""
    words = scrub(" ".join(what.split())).rstrip(" .")
    if not words:
        return None
    return Reason(
        kind="report_sign",
        text=f"Research: {words}.",
        day=sign_day(day_text),
        source="Research",
        url=url,
        points=SIGN_POINTS.get(strength, UNRATED_SIGN_POINTS),
    )


def growth_reason(words: str, *, read_on: date, today: date) -> Reason | None:
    """Core Signal's saved numbers that met the rules' growth marks (PLAN-V30 T1-3), in words
    that leave Core Signal out, since the source under them names it, like "Its headcount grew
    24% in 12 months (250 to 310).". Dated the day Core Signal was read. None when that was more
    than `GROWTH_DAYS` ago: older numbers are no change this month. Core Signal has no page for
    each company, so there is no link."""
    if read_on > today or (today - read_on).days > GROWTH_DAYS:
        return None
    return Reason(
        kind="growth",
        text=words,
        day=read_on,
        source=GROWTH_SOURCE,
        url=None,
        points=GROWTH_POINTS,
    )


def sentence(words: str) -> str:
    """Words as a sentence: a capital first letter and one full stop, the rest as it is, so "a
    new COO" gives "A new COO." (never "A new coo.")."""
    said = words.strip().rstrip(" .")
    return f"{said[:1].upper()}{said[1:]}."


def move_reason(move: Move, *, found_on: date, today: date) -> Reason | None:
    """A big move Core Signal saw (PLAN-V30 T2-3), in its words without "Jump on this now" and
    without Core Signal, which the source under them names, like "A new COO.": Today's words for
    the same move. Always Jump on this now, while it was found in the last `MOVE_DAYS`; dated the
    move's own day when known, else the day it was found. No link: Core Signal has no page for
    each company."""
    if found_on > today or (today - found_on).days > MOVE_DAYS:
        return None
    return Reason(
        kind=MOVE_KINDS[move.kind],
        text=sentence(move.words.removeprefix(f"{JUMP_WORDS}: ")),
        day=move.on or found_on,
        source=GROWTH_SOURCE,
        url=None,
        points=MOVE_POINTS,
        jump=True,
    )


def site_of(url: str) -> str:
    """The page's site, like news.example.com, to say where an item is from."""
    host = url.split("//", 1)[-1].split("/", 1)[0].split("@")[-1].split(":", 1)[0].lower()
    return host.removeprefix("www.") or "The news"


def is_jump(kind: str, strong: bool, day: date | None, today: date) -> bool:
    """A new top leader, or a strong growth sign or merger, from the last 14 days."""
    if day is None or day > today or (today - day).days > JUMP_DAYS:
        return False
    return kind == "leader" or (kind in JUMP_KINDS and strong)


def news_reason(item: Mapping[str, Any], today: date) -> Reason | None:
    """One saved news item (`news.py` checked it before it was saved)."""
    kind = item.get("kind")
    what = " ".join(str(item.get("what") or "").split()).rstrip(" .")
    url = item.get("url")
    if kind not in NEWS_KINDS or not what or not isinstance(url, str):
        return None
    day = sign_day(item.get("day"))
    strong = bool(item.get("strong"))
    return Reason(
        kind=kind,
        text=f"{what}.",
        day=day,
        source=site_of(url),
        url=url,
        points=NEWS_POINTS[kind] + (STRONG_POINTS if strong else 0),
        jump=is_jump(kind, strong, day, today),
    )


def score_of(candidate: Candidate, today: date) -> int:
    points = sorted((reason.points for reason in candidate.reasons), reverse=True)
    best = points[0] if points else 0
    more = NEXT_POINTS * min(NEXT_REASONS, max(0, len(points) - 1))
    return best + more + activity_points(candidate.last_activity, today)


def rank(candidates: Iterable[Candidate], today: date) -> list[Ranked]:
    """Every company, best first (see the module text)."""
    ranked = [
        Ranked(
            candidate=candidate,
            score=score_of(candidate, today),
            jump=any(reason.jump for reason in candidate.reasons),
        )
        for candidate in candidates
    ]
    return sorted(
        ranked,
        key=lambda item: (
            not item.jump,
            -item.score,
            -(item.candidate.staff or 0),
            item.candidate.name.casefold(),
            item.candidate.hubspot_id,
        ),
    )


def pick(ranked: Sequence[Ranked], how_many: int) -> list[Ranked]:
    """The first `how_many` with a change."""
    return [item for item in ranked if item.candidate.reasons][:how_many]


def news_queue(lists: Sequence[Sequence[Ranked]], per_owner: int) -> list[Candidate]:
    """The companies to check, in turns: each owner's best, then each owner's second, and so on,
    so a cap reached part way still leaves everyone their best ones checked."""
    tops = [list(ranked[:per_owner]) for ranked in lists]
    queue: list[Candidate] = []
    seen: set[str] = set()
    for place in range(max((len(top) for top in tops), default=0)):
        for top in tops:
            if place < len(top) and top[place].candidate.hubspot_id not in seen:
                seen.add(top[place].candidate.hubspot_id)
                queue.append(top[place].candidate)
    return queue


def lease_window(today: date) -> tuple[date, date]:
    """The lease ends that count: 1 to 3 years from today."""
    return today + timedelta(days=LEASE_FROM_DAYS), today + timedelta(days=LEASE_TO_DAYS)
