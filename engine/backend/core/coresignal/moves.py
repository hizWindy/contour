"""What changed between two Core Signal reads of a company: its big moves (PLAN-V30 choices 15
and 17, T2-3 and T2-5).

Pure code: no database, no Core Signal, no clock. The monthly tracking compares each new read
with the company's last snapshot, and a change alert with the snapshot it changes, through the
same rules here, so both make the same kind of move. Every move is big: it makes "Jump on this
now" in My accounts, a line in Today and an item in the Overview's "Needs you today".

**The moves** (every number is TBC with Levi, L5):
- `headcount_jump`: the headcount grew `JUMP_PER_CENT` (15%) or more since the older read, and by
  at least `JUMP_MIN_PEOPLE` (5) people, so 6 to 7 isn't a jump. The count in Australia is used
  when both reads have it in the same scope, since growth overseas doesn't need an office here
  (choice 16); else the whole count.
- `new_leader`: a key executive arrival with a senior title (`leader_role`: a CEO or managing
  director, COO, CFO, or a head of people, HR, property, workplace or facilities) that the older
  read didn't list, from the last `RECENT_DAYS` (180) when its day is known.
- `new_office`: an office in a city the older read didn't list, in Australia or with no country
  given (`OFFICE_COUNTRIES`). Only when the older read listed offices, so a record that gained
  its office list isn't taken for a company that opened ten.
- `capital_raise`: a funding round the older read didn't list, announced in the last
  `RECENT_DAYS`. A round with no day is never a move: it may be years old.

A list (leaders, offices, rounds) is compared only when the older read had Core Signal's details
(`has_details`): a read that fell back to PLAN-V29's fields alone (record.py) lists none, and
everything would look new. No older read (None) means no moves: there is nothing to compare.

`leader_role` and `is_senior_title` are public: the Lead Finder's `new_leader` sign (T2-4) uses
the same matcher. Company numbers and job titles only: never a person's name.
"""

import re
from collections.abc import Iterable
from datetime import date, timedelta
from decimal import Decimal
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, Field

from core.coresignal.record import FundingRound, GrowthRecord, LeaderMove, Office

# --- The numbers (TBC with Levi, L5) -------------------------------------------------------------

JUMP_PER_CENT: Final = 15  # a headcount up this much or more since the older read is a jump
JUMP_MIN_PEOPLE: Final = (
    5  # ... and by at least this many people (TBC: a guard against tiny counts)
)
RECENT_DAYS: Final = 180  # a leader's arrival or a round older than this, at the read, is old news
# A move found stays "Jump on this now" this long: long enough for a monthly read and My accounts'
# monthly scan to meet (TBC with Levi, L5).
MOVE_DAYS: Final = 31
MAX_PER_KIND: Final = 3  # the most moves of one kind kept from one comparison
# Where a new office counts: Australia, or a record that doesn't say (TBC with Levi).
OFFICE_COUNTRIES: Final = frozenset({"australia", "au", "aus"})

JUMP_WORDS: Final = "Jump on this now"

MoveKind = Literal["headcount_jump", "new_leader", "new_office", "capital_raise"]
# The order moves are listed in, most telling first.
MOVE_KINDS: Final[tuple[MoveKind, ...]] = (
    "headcount_jump",
    "new_leader",
    "new_office",
    "capital_raise",
)
Scope = Literal["all", "australia", "australia_new_zealand"]


class Move(BaseModel):
    """One big move, with its plain words and its day when known. Only the fields of its kind
    are set."""

    model_config = ConfigDict(frozen=True, extra="ignore")

    kind: MoveKind
    words: str = Field(examples=["Jump on this now: a new COO"])
    on: date | None = Field(
        description="The move's day when known: a leader's arrival, a round's announcement, or "
        "the read that saw a jump. A new office has none"
    )
    role: str | None = Field(None, examples=["COO"], description="new_leader: the role")
    title: str | None = Field(
        None, examples=["Chief Operating Officer"], description="new_leader: the job title"
    )
    place: str | None = Field(None, examples=["Brisbane"], description="new_office: where")
    before: int | None = Field(None, description="headcount_jump: the older read's count")
    after: int | None = Field(None, description="headcount_jump: the newer read's count")
    change_pct: float | None = Field(
        None, description="headcount_jump: the change in per cent, to one decimal"
    )
    scope: Scope | None = Field(
        None,
        description="headcount_jump: all (the whole headcount), australia, or "
        "australia_new_zealand",
    )
    round_kind: str | None = Field(None, examples=["Series B"], description="capital_raise")
    amount: Decimal | None = Field(None, description="capital_raise: the exact amount")
    currency: str | None = Field(None, examples=["USD"], description="capital_raise")


# --- Who counts as a senior leader ---------------------------------------------------------------

# A title with one of these is someone around a leader, not the leader: "EA to the CEO", "Deputy
# CFO", "Former COO", "Chief of Staff", "HR Business Partner", "Facilities Coordinator".
_NOT_A_LEADER: Final = re.compile(
    r"\b(?:assistant|ea|pa|secretary|coordinator|co ordinator|administrator|associate|analyst"
    r"|intern|graduate|trainee|advisor|adviser|consultant|specialist|business partner|deputy"
    r"|former|ex|office of|chief of staff|non executive)\b"
)
# The top roles, each with its words. The first that matches names the role.
_TOP_ROLES: Final[tuple[tuple[str, re.Pattern[str]], ...]] = (
    ("CEO", re.compile(r"\b(?:ceo|chief executive)\b")),
    ("managing director", re.compile(r"\bmanaging director\b")),  # Australia's usual CEO title
    ("COO", re.compile(r"\b(?:coo|chief operating officer|chief operations officer)\b")),
    (
        "CFO",
        re.compile(
            r"\b(?:cfo|chief financial officer|chief finance officer|finance director"
            r"|director of finance)\b"
        ),
    ),
    ("head of HR", re.compile(r"\bchro\b")),
)
# A head of an area the office belongs to: a level word and an area word, like "Head of People",
# "People and Culture Director", "VP Real Estate" or "Chief People Officer". "Property Manager"
# has no level word, so it isn't one.
_LEVEL: Final = re.compile(
    r"\b(?:head|director|chief|vp|svp|evp|vice president|general manager|gm)\b"
)
_AREAS: Final[tuple[tuple[str, re.Pattern[str]], ...]] = (
    ("head of people", re.compile(r"\bpeople\b")),
    ("head of HR", re.compile(r"\b(?:hr|human resources?)\b")),
    ("head of property", re.compile(r"\b(?:property|real estate)\b")),
    ("head of workplace", re.compile(r"\bworkplace\b")),
    ("head of facilities", re.compile(r"\bfacilit(?:y|ies)\b")),
)


def _plain(title: str) -> str:
    """Lower case, '&' as 'and', every other mark a space: "People & Culture" gives
    "people and culture"."""
    text = title.casefold().replace("&", " and ")
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text).split())


def leader_role(title: str | None) -> str | None:
    """The senior role a job title names, in short words ("CEO", "COO", "CFO", "managing
    director", "head of people", "head of HR", "head of property", "head of workplace", "head of
    facilities"), or None when it isn't a senior leader the office belongs to. "Chief Operating
    Officer" gives "COO"; "Executive Assistant to the CEO" and "Chief Technology Officer" give
    None. Which titles count is TBC with Levi (L5)."""
    if not title:
        return None
    text = _plain(title)
    if not text or _NOT_A_LEADER.search(text):
        return None
    for role, pattern in _TOP_ROLES:
        if pattern.search(text):
            return role
    if _LEVEL.search(text):
        for role, pattern in _AREAS:
            if pattern.search(text):
                return role
    return None


def is_senior_title(title: str | None) -> bool:
    """Whether a job title names a senior leader the office belongs to (`leader_role`)."""
    return leader_role(title) is not None


# --- Comparing two reads -------------------------------------------------------------------------


def has_details(record: GrowthRecord) -> bool:
    """Whether a read had Core Signal's details beyond PLAN-V29's numbers: its id, head office,
    offices, executives, rounds or monthly job ads. A read that fell back to the PLAN-V29 fields
    has none, so its empty lists say nothing."""
    return bool(
        record.coresignal_id is not None
        or record.hq_city
        or record.offices
        or record.leaders_joined
        or record.leaders_left
        or record.funding
        or record.open_jobs_by_month
    )


def _recent(day: date | None, newer_read_on: date | None) -> bool:
    """A known day no more than RECENT_DAYS before the newer read. True without a read day."""
    if day is None or newer_read_on is None:
        return True
    return day >= newer_read_on - timedelta(days=RECENT_DAYS)


def _day_words(day: date) -> str:
    """ "3 Nov"."""
    return f"{day.day} {day:%b}"


def _per_cent(before: int, after: int) -> float:
    return float(round(Decimal(after - before) * 100 / Decimal(before), 1))


def _counts(older: GrowthRecord, newer: GrowthRecord) -> tuple[int, int, Scope] | None:
    """The two headcounts to compare: Australia's when both reads have it in the same scope,
    else the whole counts. None without both."""
    if (
        older.headcount_au is not None
        and newer.headcount_au is not None
        and older.au_scope is not None
        and older.au_scope == newer.au_scope
    ):
        return older.headcount_au, newer.headcount_au, older.au_scope
    if older.headcount_now is not None and newer.headcount_now is not None:
        return older.headcount_now, newer.headcount_now, "all"
    return None


_SCOPE_WORDS: Final[dict[Scope, str]] = {
    "all": "staff",
    "australia": "staff in Australia",
    "australia_new_zealand": "staff in Australia and New Zealand",
}


def _jump(
    older: GrowthRecord,
    newer: GrowthRecord,
    older_read_on: date | None,
    newer_read_on: date | None,
) -> Move | None:
    counts = _counts(older, newer)
    if counts is None:
        return None
    before, after, scope = counts
    if before <= 0 or after - before < JUMP_MIN_PEOPLE:
        return None
    if (after - before) * 100 < JUMP_PER_CENT * before:  # whole numbers: 14.99% is never 15%
        return None
    change = _per_cent(before, after)
    since = f"since {_day_words(older_read_on)}" if older_read_on else "since the last read"
    said = f"{_SCOPE_WORDS[scope]} up {round(change)}%"  # whole in words, as growth.py says it
    return Move(
        kind="headcount_jump",
        words=f"{JUMP_WORDS}: {said} {since} ({before:,} to {after:,})",
        on=newer_read_on,
        before=before,
        after=after,
        change_pct=change,
        scope=scope,
    )


def _known_leader(move: LeaderMove, listed: Iterable[LeaderMove]) -> bool:
    """Whether the older read listed this arrival: the same title, and the same day when both
    have one."""
    title = move.title.casefold()
    return any(
        item.title.casefold() == title
        and (item.on is None or move.on is None or item.on == move.on)
        for item in listed
    )


def _leaders(older: GrowthRecord, newer: GrowthRecord, newer_read_on: date | None) -> list[Move]:
    found: list[Move] = []
    for arrival in newer.leaders_joined:  # newest first
        role = leader_role(arrival.title)
        if role is None or _known_leader(arrival, older.leaders_joined):
            continue
        if not _recent(arrival.on, newer_read_on):
            continue
        found.append(
            Move(
                kind="new_leader",
                words=f"{JUMP_WORDS}: a new {role}",
                on=arrival.on,
                role=role,
                title=arrival.title,
            )
        )
    return found[:MAX_PER_KIND]


def _place(office: Office) -> str | None:
    """Where an office is, by its city, else its state."""
    return office.city or office.state


def _place_key(place: str) -> str:
    return " ".join(place.casefold().split())


def _here(office: Office) -> bool:
    return office.country is None or office.country.strip().casefold() in OFFICE_COUNTRIES


def _offices(older: GrowthRecord, newer: GrowthRecord) -> list[Move]:
    if not older.offices:  # the older read listed none: an office list now isn't news
        return []
    known = {_place_key(place) for office in older.offices if (place := _place(office))}
    if older.hq_city:
        known.add(_place_key(older.hq_city))
    found: list[Move] = []
    for office in newer.offices:
        place = _place(office)
        if place is None or not _here(office) or _place_key(place) in known:
            continue
        known.add(_place_key(place))  # one move a city
        found.append(
            Move(
                kind="new_office",
                words=f"{JUMP_WORDS}: a new office in {place}",
                on=None,
                place=place,
            )
        )
    return found[:MAX_PER_KIND]


def _same_round(one: FundingRound, other: FundingRound) -> bool:
    """The same round: the same day when both have one (a kind or an amount can be filled in
    later), else the same kind and the same amount."""
    if one.announced_on is not None and other.announced_on is not None:
        return one.announced_on == other.announced_on
    kind, other_kind = (one.kind or "").casefold(), (other.kind or "").casefold()
    return kind == other_kind and one.amount == other.amount


def _money(amount: Decimal | None, currency: str | None) -> str | None:
    """ "US$20M", "A$5.5M" or "NZD 750K". None without an amount."""
    if amount is None:
        return None
    for size, letter in ((Decimal(10) ** 9, "B"), (Decimal(10) ** 6, "M"), (Decimal(1000), "K")):
        if amount >= size:
            number = f"{amount / size:.1f}".removesuffix(".0") + letter
            break
    else:
        number = f"{amount:,.0f}"
    code = (currency or "").strip().upper()
    prefix = {"USD": "US$", "AUD": "A$"}.get(code, f"{code} " if code else "")
    return f"{prefix}{number}"


def _rounds(older: GrowthRecord, newer: GrowthRecord, newer_read_on: date | None) -> list[Move]:
    found: list[Move] = []
    for item in newer.funding:  # newest first
        if item.announced_on is None or not _recent(item.announced_on, newer_read_on):
            continue
        if any(_same_round(item, known) for known in older.funding):
            continue
        what = [part for part in (item.kind, _money(item.amount, item.currency)) if part]
        said = f" ({', '.join(what)})" if what else ""
        found.append(
            Move(
                kind="capital_raise",
                words=f"{JUMP_WORDS}: a capital raise{said}",
                on=item.announced_on,
                round_kind=item.kind,
                amount=item.amount,
                currency=item.currency,
            )
        )
    return found[:MAX_PER_KIND]


def moves_between(
    older: GrowthRecord | None,
    newer: GrowthRecord,
    *,
    older_read_on: date | None = None,
    newer_read_on: date | None = None,
) -> tuple[Move, ...]:
    """The big moves from `older` to `newer`, in `MOVE_KINDS` order. None for `older` gives none.

    `older_read_on` is the older read's day, for "since 3 Nov"; `newer_read_on` is the newer
    read's day, the jump's day and where `RECENT_DAYS` counts back from. Without them the words
    say "since the last read" and no move is too old."""
    if older is None:
        return ()
    moves: list[Move] = []
    jump = _jump(older, newer, older_read_on, newer_read_on)
    if jump is not None:
        moves.append(jump)
    if has_details(older):
        moves.extend(_leaders(older, newer, newer_read_on))
        moves.extend(_offices(older, newer))
        moves.extend(_rounds(older, newer, newer_read_on))
    order = {kind: place for place, kind in enumerate(MOVE_KINDS)}
    return tuple(sorted(moves, key=lambda move: order[move.kind]))


def headline(moves: Iterable[Move]) -> str | None:
    """The first move's words, or None with no move."""
    return next((move.words for move in moves), None)
