"""The Strategy meeting's rules that are code, not AI (PLAN-V38). Pure: no database.

Part 1 has two, which the Now tile, Today and the later parts share:

- **Ready** (choice 19): a project is ready when it was updated since the last meeting, or
  nothing new happened since its last update. A project never updated isn't ready. Before the
  first meeting, any saved update makes it ready. "Something new" is the deal's last activity in
  HubSpot's copy (its calls, notes and meetings); the drafts' lane may add Contour HQ's own call
  notes.
- **Who owns a project's update** (choice 3): the deal's HubSpot owner (the BD rep), and its
  Client relations rep, each through the account linked to that HubSpot user. A person without a
  HubSpot user owns nothing: they read.

Part 2 adds the key projects list's rules (choices 8 to 14), under its own heading below:

- **The group a deal starts in** (choice 8): a Whales Pipeline deal is BD, a Sales Pipeline deal
  is CR (TBC). Any other pipeline starts in BD (TBC).
- **The section** (choice 11): CR goes by the close date ("Contract by"). BD goes by the strategy
  date when it has one, else the close date. A BD project marked Focus follow-up sits in its own
  section whatever its date. A date in the past stays in "this quarter" and is flagged. No date,
  or a date after next quarter: "next quarter", with its date shown. Quarters are 3-month blocks
  from 1 January, April, July and October (`core/quarters.py`), named by their months.
- **Money** is whole cents. A value that is missing, below zero, too big, or text that isn't an
  amount counts as no value: it never breaks a total, and the totals say how many had none.
  Every total is the sum of its rows.
- **Moved** (choice 14): how often the deciding date changed across the meetings' copies of the
  list, and now. An empty date in between isn't a move.
- **Talk about these first** (choice 14): code's reasons, each with where its fact is from, and
  which cards come first.
- **What changed since the last meeting** (choice 13): each project against the last meeting's
  copy of the list, and the words for the tile.
"""

import re
import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Final, Literal

from apps.strategy_meeting.tables import CENTS_MAX
from core.hubspot.deal_stages import SALES_PIPELINE, words_of
from core.quarters import next_quarter_start, quarter_end, quarter_start, quarter_words

READY_WORDS: Final = "Ready means updated, or nothing new since the last update."


def is_ready(
    *, saved_at: datetime | None, last_meeting_at: datetime | None, new_at: datetime | None
) -> bool:
    """Whether a project is ready (see the module text). `saved_at`: its last saved update.
    `last_meeting_at`: when the last meeting ended (None: no meeting yet). `new_at`: when
    something new last happened on the deal (None: nothing known)."""
    if saved_at is None:
        return False
    if last_meeting_at is None or saved_at >= last_meeting_at:
        return True
    return new_at is None or new_at <= saved_at


def owners(
    deal_owner_id: str | None,
    cr_rep_owner_id: str | None,
    cr_rep_account: uuid.UUID | None,
    linked: Mapping[str, Iterable[uuid.UUID]],
    accounts_with_hubspot: Iterable[uuid.UUID] = (),
) -> frozenset[uuid.UUID]:
    """The accounts that own a project's update. `deal_owner_id`: the deal's HubSpot owner.
    The Client relations rep is a HubSpot owner (`cr_rep_owner_id`, when the field map reads it
    from HubSpot) or an account (`cr_rep_account`, while Contour HQ keeps it). `linked`: the
    accounts linked to each HubSpot owner. `accounts_with_hubspot`: the accounts that have a
    HubSpot user, so a Client relations rep kept in Contour HQ owns only with one."""
    found: set[uuid.UUID] = set()
    for owner_id in (deal_owner_id, cr_rep_owner_id):
        if owner_id:
            found.update(linked.get(owner_id, ()))
    if cr_rep_account is not None and cr_rep_account in set(accounts_with_hubspot):
        found.add(cr_rep_account)
    return frozenset(found)


# --- Part 2: the key projects list (choices 8 to 14) ---------------------------------------------

GroupKey = Literal["bd", "cr"]
SectionKey = Literal["bd_now", "bd_next", "bd_focus", "cr_now", "cr_next"]
QuarterKey = Literal["this", "next"]
DateKind = Literal["strategy", "close"]
Where = Literal["HubSpot", "Contour HQ"]

GROUP_NAMES: Final[Mapping[GroupKey, str]] = {
    "bd": "Business development",
    "cr": "Client relations",
}
# The sheet's sections, in its order (`tables.SECTIONS`).
SECTION_NAMES: Final[Mapping[SectionKey, str]] = {
    "bd_now": "To handover/strategy this quarter",
    "bd_next": "To handover/strategy next quarter",
    "bd_focus": "Focus follow-up projects",
    "cr_now": "To contract this quarter",
    "cr_next": "To contract next quarter",
}
GROUP_SECTIONS: Final[Mapping[GroupKey, tuple[SectionKey, ...]]] = {
    "bd": ("bd_now", "bd_next", "bd_focus"),
    "cr": ("cr_now", "cr_next"),
}
SECTION_QUARTER: Final[Mapping[SectionKey, QuarterKey | None]] = {
    "bd_now": "this",
    "bd_next": "next",
    "bd_focus": None,  # whatever its date
    "cr_now": "this",
    "cr_next": "next",
}
_NOW: Final[Mapping[GroupKey, SectionKey]] = {"bd": "bd_now", "cr": "cr_now"}
_NEXT: Final[Mapping[GroupKey, SectionKey]] = {"bd": "bd_next", "cr": "cr_next"}
DATE_LABELS: Final[Mapping[DateKind, str]] = {"strategy": "Strategy date", "close": "Contract by"}
MONTHS: Final = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def group_of_pipeline(pipeline: str | None) -> GroupKey:
    """The group a deal starts in, by its pipeline's label (choice 8, TBC): the Sales Pipeline is
    CR. The Whales Pipeline is BD, and so is any other."""
    return "cr" if words_of(pipeline) == SALES_PIPELINE else "bd"


# --- Money ---

_SIZES: Final[Mapping[str, Decimal]] = {
    "k": Decimal(1_000),
    "thousand": Decimal(1_000),
    "m": Decimal(1_000_000),
    "million": Decimal(1_000_000),
}
_AMOUNT: Final = re.compile(
    r"(?:aud|au\$|a\$|\$)?(?P<number>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)"
    r"(?P<size>k|thousand|million|m)?(?:aud)?"
)


def _amount_in(text: str) -> Decimal | None:
    """An amount typed as text: "2100000", "2,100,000", "A$2.1M", "$850k" or "2.1 million". None
    for anything else, like "TBC"."""
    found = _AMOUNT.fullmatch("".join(text.lower().split()))
    if found is None:
        return None
    try:
        amount = Decimal(found.group("number").replace(",", ""))
    except InvalidOperation:
        return None
    size = found.group("size")
    return amount * _SIZES[size] if size else amount


def cents_of(value: Decimal | int | str | None) -> int | None:
    """A value as whole cents, or None when it is missing or can't count: below zero, not a
    number (NaN or infinite), more than `CENTS_MAX`, or text that isn't an amount."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, str):
        amount = _amount_in(value)
    elif isinstance(value, int | Decimal):
        amount = Decimal(value)
    else:
        return None
    if amount is None or not amount.is_finite() or amount < 0 or amount * 100 > CENTS_MAX:
        return None
    return int((amount * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


@dataclass(frozen=True)
class Total:
    """Some rows' total: how many, their sum in cents, and how many had no value."""

    count: int = 0
    cents: int = 0
    no_value: int = 0

    def plus(self, other: "Total") -> "Total":
        return Total(
            self.count + other.count, self.cents + other.cents, self.no_value + other.no_value
        )


def total_of(values: Iterable[int | None]) -> Total:
    """The total of rows' values in cents. A row with no value counts as a row, adds nothing, and
    is counted in `no_value`."""
    count = cents = missing = 0
    for value in values:
        count += 1
        if value is None:
            missing += 1
        else:
            cents += value
    return Total(count, cents, missing)


# --- Quarters and sections (choice 11) ---


@dataclass(frozen=True)
class Quarters:
    """This quarter and the next, from today (a Melbourne day)."""

    today: date
    this_first: date
    this_last: date
    next_first: date
    next_last: date

    @classmethod
    def of(cls, today: date) -> "Quarters":
        following = next_quarter_start(today)
        return cls(
            today, quarter_start(today), quarter_end(today), following, quarter_end(following)
        )

    @property
    def this_words(self) -> str:
        return quarter_words(self.this_first)

    @property
    def next_words(self) -> str:
        return quarter_words(self.next_first)


def deciding_date(
    group: GroupKey, strategy_on: date | None, close_on: date | None
) -> tuple[DateKind, date | None]:
    """The date that places a project: CR's close date; BD's strategy date, else its close."""
    if group == "bd" and strategy_on is not None:
        return "strategy", strategy_on
    return "close", close_on


@dataclass(frozen=True)
class Placed:
    """Where a project sits, and its date's marks."""

    section: SectionKey
    kind: DateKind  # which date placed it
    day: date | None  # that date
    date_passed: bool  # before today: it stays in this quarter, flagged
    after_next: bool  # after next quarter: shown in next quarter, with its date


def place(
    group: GroupKey,
    focus: bool,
    strategy_on: date | None,
    close_on: date | None,
    quarters: Quarters,
) -> Placed:
    """The project's section (see the module text)."""
    kind, day = deciding_date(group, strategy_on, close_on)
    passed = day is not None and day < quarters.today
    after_next = day is not None and day > quarters.next_last
    section: SectionKey
    if group == "bd" and focus:
        section = "bd_focus"
    elif day is None or after_next:
        section = _NEXT[group]
    elif passed or day <= quarters.this_last:
        section = _NOW[group]
    else:
        section = _NEXT[group]
    return Placed(section, kind, day, passed, after_next)


def date_moves(values: Sequence[date | None]) -> int:
    """How often a date changed, oldest value first: each value that differs from the one before
    it. An empty date in between isn't a move."""
    moves = 0
    last: date | None = None
    for value in values:
        if value is None:
            continue
        if last is not None and value != last:
            moves += 1
        last = value
    return moves


def short_day(day: date, today: date) -> str:
    """A day as the page writes it: "3 Dec", with the year when it isn't this year's."""
    words = f"{day.day} {MONTHS[day.month - 1]}"
    return words if day.year == today.year else f"{words} {day.year}"


# --- Talk about these first (choice 14) ---

ReasonKind = Literal["put_first", "date_passed", "late_action", "moved", "quiet", "no_next_action"]
# The order of weight: a card's strongest reason decides its place among cards with as many.
REASON_ORDER: Final[tuple[ReasonKind, ...]] = (
    "put_first",
    "date_passed",
    "late_action",
    "moved",
    "quiet",
    "no_next_action",
)


@dataclass(frozen=True)
class Reason:
    """One reason to talk about a project first: code's sentence, and where its fact is from."""

    kind: ReasonKind
    words: str  # "Contract by passed 12 days ago."
    source: str  # "HubSpot: contract by 3 Dec"


@dataclass(frozen=True)
class Signals:
    """What a project's reasons are read from. `*_from` says where each fact is kept."""

    put_first: bool  # a meeting chose to talk about it first at this one (choice 28)
    date_kind: DateKind
    day: date | None  # the deciding date
    day_from: Where
    history: tuple[date | None, ...]  # the deciding date at the last meetings, oldest first
    last_activity: date | None  # the deal's last call, email or meeting in HubSpot
    created_on: date | None  # when the deal was made in HubSpot
    has_next_action: bool
    next_action_on: date | None
    next_action_from: Where


def _days(count: int, unit: str = "day") -> str:
    return f"{count} {unit}" if count == 1 else f"{count} {unit}s"


def reasons_of(
    signals: Signals, today: date, *, quiet_weeks: int, moved_times: int
) -> tuple[Reason, ...]:
    """A project's reasons to talk about it first, strongest first (`REASON_ORDER`)."""
    found: list[Reason] = []
    label = DATE_LABELS[signals.date_kind]
    lower = label[:1].lower() + label[1:]
    if signals.put_first:
        found.append(
            Reason(
                "put_first",
                "The last meeting asked to talk about it first.",
                "Contour HQ: put first for this meeting",
            )
        )
    day = signals.day
    if day is not None and day < today:
        ago = (today - day).days
        when = "yesterday" if ago == 1 else f"{ago} days ago"
        found.append(
            Reason(
                "date_passed",
                f"{label} passed {when}.",
                f"{signals.day_from}: {lower} {short_day(day, today)}",
            )
        )
    due = signals.next_action_on
    if signals.has_next_action and due is not None and due < today:
        late = (today - due).days
        found.append(
            Reason(
                "late_action",
                f"Its next action is {_days(late)} late.",
                f"{signals.next_action_from}: action due {short_day(due, today)}, still open",
            )
        )
    chain = [value for value in (*signals.history, day) if value is not None]
    moves = date_moves(chain)
    if day is not None and moves >= moved_times:
        steps = [short_day(value, today) for value in _changes_only(chain)]
        found.append(
            Reason(
                "moved",
                f"{label} moved {moves} times.",
                f"{signals.day_from}: {lower} was {', then '.join(steps[:-1])}, now {steps[-1]}",
            )
        )
    quiet_days = quiet_weeks * 7
    if signals.last_activity is not None:
        silent = (today - signals.last_activity).days
        if silent >= quiet_days:
            found.append(
                Reason(
                    "quiet",
                    f"No calls, emails or meetings for {silent} days.",
                    f"HubSpot: last activity on {short_day(signals.last_activity, today)}",
                )
            )
    elif signals.created_on is not None and (today - signals.created_on).days >= quiet_days:
        found.append(
            Reason(
                "quiet",
                "No calls, emails or meetings in HubSpot yet.",
                "HubSpot: no activity on the deal",
            )
        )
    if not signals.has_next_action:
        found.append(
            Reason(
                "no_next_action",
                "No next action.",
                "Contour HQ and HubSpot: no next action or next step",
            )
        )
    return tuple(found)


def _changes_only(values: Sequence[date]) -> list[date]:
    """The values without a repeat of the one before: 12 Dec, 12 Dec, 22 Dec is 12 Dec, 22 Dec."""
    kept: list[date] = []
    for value in values:
        if not kept or kept[-1] != value:
            kept.append(value)
    return kept


@dataclass(frozen=True)
class Candidate:
    """A project that may be a card: its reasons, value and name, for the order."""

    project_id: uuid.UUID
    reasons: tuple[Reason, ...]
    cents: int | None
    name: str

    @property
    def put_first(self) -> bool:
        return any(reason.kind == "put_first" for reason in self.reasons)

    def order(self) -> tuple[int, int, int, str, str]:
        strongest = min(REASON_ORDER.index(reason.kind) for reason in self.reasons)
        return (
            -len(self.reasons),
            strongest,
            -(self.cents or 0),
            self.name.lower(),
            str(self.project_id),
        )


def pick_cards(candidates: Iterable[Candidate], most: int) -> list[Candidate]:
    """The cards, in order: every project a meeting put first, then up to `most` more by rules,
    the one with most reasons first, then its strongest reason, then the biggest value."""
    found = [candidate for candidate in candidates if candidate.reasons]
    first = sorted((c for c in found if c.put_first), key=Candidate.order)
    others = sorted((c for c in found if not c.put_first), key=Candidate.order)
    return first + others[: max(most, 0)]


# --- What changed since the last meeting (choice 13) ---

ChangeKind = Literal["new", "value", "strategy_on", "close_on", "section"]


@dataclass(frozen=True)
class Copy:
    """A project's facts as a list holds them: today's, or the last meeting's copy."""

    deal_id: str
    section: str  # one of `SECTION_NAMES`' keys
    cents: int | None
    strategy_on: date | None
    close_on: date | None


@dataclass(frozen=True)
class Change:
    """One thing that changed on a project since the last meeting, from and to."""

    kind: ChangeKind
    from_cents: int | None = None
    to_cents: int | None = None
    from_on: date | None = None
    to_on: date | None = None
    from_section: str | None = None
    to_section: str | None = None

    @property
    def value_up(self) -> bool:
        """A value that rose, or that appeared where there was none."""
        if self.kind != "value" or self.to_cents is None:
            return False
        return self.from_cents is None or self.to_cents > self.from_cents


def changes_of(then: Copy | None, now: Copy) -> tuple[Change, ...]:
    """What changed on one project since the last meeting's copy. None: it wasn't on that list."""
    if then is None:
        return (Change("new"),)
    found: list[Change] = []
    if then.cents != now.cents:
        found.append(Change("value", from_cents=then.cents, to_cents=now.cents))
    if then.strategy_on != now.strategy_on:
        found.append(Change("strategy_on", from_on=then.strategy_on, to_on=now.strategy_on))
    if then.close_on != now.close_on:
        found.append(Change("close_on", from_on=then.close_on, to_on=now.close_on))
    if then.section != now.section:
        found.append(Change("section", from_section=then.section, to_section=now.section))
    return tuple(found)


def value_change(changes: Iterable[Change]) -> int | None:
    """By how many cents the value moved, when it was known before and now."""
    for change in changes:
        if change.kind == "value" and change.from_cents is not None and change.to_cents is not None:
            return change.to_cents - change.from_cents
    return None


@dataclass(frozen=True)
class ChangeCounts:
    """The tile's counts: projects on today's list with a change, and each kind of change."""

    projects: int = 0
    new: int = 0
    taken_off: int = 0
    values_up: int = 0
    values_down: int = 0
    dates_moved: int = 0
    sections_moved: int = 0


def count_changes(rows: Iterable[Sequence[Change]], taken_off: int) -> ChangeCounts:
    """The counts for the tile. A project counts once for each kind it has."""
    projects = new = up = down = dates = sections = 0
    for changes in rows:
        if not changes:
            continue
        projects += 1
        kinds = {change.kind for change in changes}
        new += "new" in kinds
        dates += bool(kinds & {"strategy_on", "close_on"})
        sections += "section" in kinds
        for change in changes:
            if change.kind == "value":
                up += change.value_up
                down += not change.value_up
    return ChangeCounts(projects, new, taken_off, up, down, dates, sections)


def _plural(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def change_words(counts: ChangeCounts) -> str:
    """The tile's line: "2 new, 2 values up and 2 dates moved." or "Nothing changed." """
    parts = [
        (counts.new, "new", "new"),
        (counts.taken_off, "taken off", "taken off"),
        (counts.values_up, "value up", "values up"),
        (counts.values_down, "value down", "values down"),
        (counts.dates_moved, "date moved", "dates moved"),
        (counts.sections_moved, "moved section", "moved section"),
    ]
    said = [_plural(count, one, many) for count, one, many in parts if count]
    if not said:
        return "Nothing changed."
    if len(said) == 1:
        return f"{said[0]}."
    return f"{', '.join(said[:-1])} and {said[-1]}."


# --- A mapped field's text (choice 5): the field map reads these from HubSpot's copy ---

_GROUP_WORDS: Final[Mapping[str, GroupKey]] = {
    "bd": "bd",
    "business development": "bd",
    "cr": "cr",
    "client relations": "cr",
}
_YES: Final = frozenset({"true", "yes", "y", "1", "on"})
_NO: Final = frozenset({"false", "no", "n", "0", "off"})
_RATING: Final = re.compile(r"(?P<n>[1-5])(?:\.0+)?(?:\s*(?:/|of|out of)\s*5)?")


def group_in(text: str | None) -> GroupKey | None:
    """A group as a mapped field gives it: "BD", "Business development", "CR", ..."""
    return _GROUP_WORDS.get(words_of(text)) if text else None


def flag_in(text: str | None) -> bool | None:
    """A yes or no as a mapped field gives it. None when it says neither."""
    words = words_of(text)
    if words in _YES:
        return True
    return False if words in _NO else None


def rating_in(text: str | None) -> int | None:
    """A rating of 1 to 5 as a mapped field gives it: "4", "4.0", "4/5" or "4 of 5"."""
    found = _RATING.fullmatch(words_of(text))
    return int(found.group("n")) if found else None


def day_in(text: str | None) -> date | None:
    """A day as a mapped field gives it: YYYY-MM-DD, a moment in ISO form (its UTC day, as
    HubSpot keeps a date at midnight UTC), or HubSpot's milliseconds since 1970."""
    value = (text or "").strip()
    if not value:
        return None
    if value.isascii() and value.isdigit():
        try:
            return (datetime(1970, 1, 1, tzinfo=UTC) + timedelta(milliseconds=int(value))).date()
        except OverflowError:
            return None
    try:
        if len(value) == 10:
            return date.fromisoformat(value)
        moment = datetime.fromisoformat(value)
    except ValueError:
        return None
    return moment.astimezone(UTC).date() if moment.tzinfo else moment.date()
