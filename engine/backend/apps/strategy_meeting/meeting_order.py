"""The meeting's order and its sums (PLAN-V38 choices 11, 14, 23 and 24). Pure: no database, no
clock of its own.

- **The steps:** step 0 is "Last meeting's actions". Then "Talk about these first", then each
  section in turn: BD this quarter, BD next quarter, BD focus follow-up, CR contract this quarter
  and CR contract next quarter. A project on Talk about these first is shown there only. Inside a
  part, the biggest value comes first, then the deal's name (TBC).
- **The sections** (choice 11, `section_of`): Client relations go by the close date ("Contract
  by"). BD goes by the strategy date when there is one, else the close date. A BD project marked
  Focus follow-up sits in its own section, whatever its date. A date that has passed stays in this
  quarter (and is flagged). No date, or a date after next quarter, is next quarter. Quarters are
  calendar quarters (TBC: Contour's financial year).
- **Talk about these first** (choice 14, `first_cards`): at most `strategy_meeting_first_cards`
  projects, each with code's own reason, like "Contract by passed 12 days ago.". Here: a project
  put first at the last meeting ("Put it first next week"), a date that passed, a late action and
  no activity for `strategy_meeting_quiet_weeks` weeks, in that order, then the biggest value.
- **So far:** the quarter's totals for BD and CR, as the meeting started and with the changes it
  agreed (`totals`).

Seam: Part 2 (Key projects) owns the list's rules. When its section and flag rules are joined,
they replace `section_of` and `flags_of` here, and this module calls them: the meeting keeps its
order and its copy (`meeting_projects`) the same way.
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Final, Literal, get_args

from apps.strategy_meeting.rules import DATE_LABELS

Section = Literal["bd_now", "bd_next", "bd_focus", "cr_now", "cr_next"]
SECTIONS: Final[tuple[Section, ...]] = get_args(Section)
Group = Literal["last", "first", "bd_now", "bd_next", "bd_focus", "cr_now", "cr_next"]

LAST_TITLE: Final = "Last meeting's actions"
FIRST_TITLE: Final = "Talk about these first"
SECTION_TITLES: Final[dict[Section, str]] = {
    "bd_now": "BD this quarter",
    "bd_next": "BD next quarter",
    "bd_focus": "BD focus follow-up",
    "cr_now": "CR contract this quarter",
    "cr_next": "CR contract next quarter",
}
GROUP_TITLES: Final[dict[Group, str]] = {
    "last": LAST_TITLE,
    "first": FIRST_TITLE,
    "bd_now": SECTION_TITLES["bd_now"],
    "bd_next": SECTION_TITLES["bd_next"],
    "bd_focus": SECTION_TITLES["bd_focus"],
    "cr_now": SECTION_TITLES["cr_now"],
    "cr_next": SECTION_TITLES["cr_next"],
}

WEEKDAYS: Final = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
MONTHS: Final = (
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
)

# The flags' order: a person's own pick first, then the dates, the late actions and the quiet ones.
PUT_FIRST: Final = 0
DATE_PASSED: Final = 1
LATE_ACTION: Final = 2
QUIET: Final = 3
PUT_FIRST_WORDS: Final = "Put first at the last meeting."


def short_day(day: date) -> str:
    """A day as the screens say it: "Tue 9 Dec"."""
    return f"{WEEKDAYS[day.weekday()]} {day.day} {MONTHS[day.month - 1]}"


def plural(count: int, word: str, many: str | None = None) -> str:
    """ "1 action", "3 actions"."""
    return f"{count} {word if count == 1 else (many or word + 's')}"


# --- The quarters and the sections ---------------------------------------------------------------


def quarter_end(day: date) -> date:
    """The last day of `day`'s calendar quarter."""
    last_month = ((day.month - 1) // 3) * 3 + 3
    first_after = (
        date(day.year + 1, 1, 1) if last_month == 12 else date(day.year, last_month + 1, 1)
    )
    return first_after - timedelta(days=1)


def dated_by(group: str, close_on: date | None, strategy_on: date | None) -> date | None:
    """The date a project's section goes by: CR's close date; BD's strategy date, else its close
    date."""
    if group == "bd":
        return strategy_on or close_on
    return close_on


def date_label(group: str, strategy_on: date | None) -> str:
    """What the section's date is called in a flag, in Key projects' words (`rules.DATE_LABELS`),
    so the meeting and the list say "Strategy date passed" the same way."""
    return DATE_LABELS["strategy" if group == "bd" and strategy_on is not None else "close"]


def this_quarter(group: str, close_on: date | None, strategy_on: date | None, today: date) -> bool:
    """Whether the project counts in this quarter: its date is in it, or has passed."""
    day = dated_by(group, close_on, strategy_on)
    return day is not None and day <= quarter_end(today)


def section_of(
    group: str, focus: bool, close_on: date | None, strategy_on: date | None, today: date
) -> Section:
    """The project's section (choice 11, see the module text)."""
    if group == "bd" and focus:
        return "bd_focus"
    now = this_quarter(group, close_on, strategy_on, today)
    if group == "bd":
        return "bd_now" if now else "bd_next"
    return "cr_now" if now else "cr_next"


# --- Talk about these first ----------------------------------------------------------------------


@dataclass(frozen=True)
class Candidate:
    """A project as the order reads it. `key` is its id, as text."""

    key: str
    name: str
    group: str
    focus: bool
    amount_cents: int | None
    close_on: date | None
    strategy_on: date | None
    put_first: bool  # "Put it first next week" chose this meeting
    late_since: date | None  # the oldest late action's due day
    last_activity: datetime | None  # the deal's last call, note or meeting in HubSpot's copy


@dataclass(frozen=True)
class Placed:
    """A project's place in the meeting: its step (from 1), its section and why it is first."""

    key: str
    step: int
    section: Section
    first: bool
    flags: tuple[str, ...]


def _days(count: int) -> str:
    return plural(count, "day")


def flags_of(
    item: Candidate, today: date, now: datetime, *, quiet_weeks: int
) -> list[tuple[int, str]]:
    """Why a project would be talked about first, in code's own words, most important first."""
    found: list[tuple[int, str]] = []
    if item.put_first:
        found.append((PUT_FIRST, PUT_FIRST_WORDS))
    day = dated_by(item.group, item.close_on, item.strategy_on)
    if day is not None and day < today:
        label = date_label(item.group, item.strategy_on)
        found.append((DATE_PASSED, f"{label} passed {_days((today - day).days)} ago."))
    if item.late_since is not None and item.late_since < today:
        found.append((LATE_ACTION, f"An action is late: it was due {short_day(item.late_since)}."))
    if item.last_activity is not None and now - item.last_activity >= timedelta(weeks=quiet_weeks):
        weeks = (now - item.last_activity).days // 7
        found.append((QUIET, f"No activity for {plural(weeks, 'week')}."))
    return found


def _bigger_first(item: Candidate) -> tuple[int, str, str]:
    return (-(item.amount_cents or 0), item.name.lower(), item.key)


def place(
    items: Sequence[Candidate],
    today: date,
    now: datetime,
    *,
    first_cards: int,
    quiet_weeks: int,
) -> list[Placed]:
    """Every project's step, in the meeting's order (see the module text)."""
    flagged = {item.key: flags_of(item, today, now, quiet_weeks=quiet_weeks) for item in items}
    first = sorted(
        (item for item in items if flagged[item.key]),
        key=lambda item: (min(rank for rank, _ in flagged[item.key]), *_bigger_first(item)),
    )[: max(first_cards, 0)]
    first_keys = {item.key for item in first}
    placed: list[Placed] = []
    for item in first:
        section = section_of(item.group, item.focus, item.close_on, item.strategy_on, today)
        words = tuple(text for _, text in flagged[item.key])
        placed.append(Placed(item.key, len(placed) + 1, section, True, words))
    rest = [item for item in items if item.key not in first_keys]
    by_section = {
        item.key: section_of(item.group, item.focus, item.close_on, item.strategy_on, today)
        for item in rest
    }
    for section in SECTIONS:
        for item in sorted((i for i in rest if by_section[i.key] == section), key=_bigger_first):
            placed.append(Placed(item.key, len(placed) + 1, section, False, ()))
    return placed


# --- So far: the quarter's totals ----------------------------------------------------------------


@dataclass(frozen=True)
class Valued:
    """A project's value and dates, for the quarter's totals."""

    group: str
    amount_cents: int | None
    close_on: date | None
    strategy_on: date | None


def totals(items: Iterable[Valued], today: date) -> dict[str, int]:
    """This quarter's total for BD and for CR, in cents (`bd`, `cr`)."""
    found = {"bd": 0, "cr": 0}
    for item in items:
        if item.group in found and this_quarter(item.group, item.close_on, item.strategy_on, today):
            found[item.group] += item.amount_cents or 0
    return found
