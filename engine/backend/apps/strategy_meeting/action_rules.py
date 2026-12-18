"""Actions' rules that are code, not AI (PLAN-V38 choice 29). Pure: no database, and no clock of its
own. The Actions page, its tiles and the morning job read them from here, so they always agree.

- **Where a row goes** (`group_of`): an open action due before today is late; one due from today
  to Sunday is due this week (Melbourne's week, Monday to Sunday, as the Now tile counts it); one
  due after Sunday is later. Done and closed ones are done.
- **The date mark** (`mark_of`): "Late · due Fri 5 Dec", "Today", "Tomorrow", "Thu 18 Dec",
  "Done · in HubSpot" (its HubSpot task is done too), "Done" (ticked in Contour HQ only: it has
  no task, or its task was deleted in HubSpot) and "Closed" (a newer action replaces it). A day
  more than 300 days away carries its year.
- **Done on time** (`on_time`, `tally`): a done action is on time when it was done on or before
  its due day, in Melbourne. "26 of 32" counts every action that is done, or open and past its
  day. An open one not due yet can still be on time, so it isn't counted yet. A closed one (a
  newer action replaces it) isn't judged either way.
- **Replaced** (`replacements`): code's own rule, so it works with AI off. A late open action is
  replaced by a newer action on the same project, for the same person, agreed at a later
  meeting, that isn't closed itself. The newest such action is named. A replacement the meeting
  set, or a close named (`replaced_by_id`), comes first, for any action not done. Nothing is
  closed without a person's click ("Close this one", or "Close both" on the Late tile).
- **The Done tab** (`done_since`) lists what was done since the older of the last two meetings
  ("5 since 9 Dec"), so it holds about the last two meetings' worth.
- **The words** each tile, tab and row shows, so the page and the tests read one wording.
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Final, Literal, get_args

from apps.strategy_meeting.cycle import week_of

Status = Literal["open", "done", "closed"]
Group = Literal["late", "this_week", "later", "done"]
MarkKind = Literal["late", "today", "tomorrow", "this_week", "later", "done", "closed"]
Tab = Literal["now", "later", "done"]
View = Literal["mine", "everyone"]
TaskState = Literal["none", "sent", "gone"]  # no task yet, sent to HubSpot, deleted in HubSpot
Where = Literal["hubspot", "here_only", "nothing"]  # where a change was made
ChangeKind = Literal["done", "close", "reopen"]  # what several at once may do
TABS: Final[tuple[Tab, ...]] = get_args(Tab)
# Which groups each tab lists: To do now is the late ones, then this week's.
TAB_GROUPS: Final[Mapping[Tab, tuple[Group, ...]]] = {
    "now": ("late", "this_week"),
    "later": ("later",),
    "done": ("done",),
}
YEAR_AFTER_DAYS: Final = 300  # a day further away than this says its year
NAMES_SAID: Final = 3  # a tile names this many companies or people, then "and 2 more"
BOTH: Final = 2  # two of a thing are "both"


def day_words(day: date, today: date | None = None) -> str:
    """A day as a row says it: "Fri 5 Dec", with its year when it is far from today."""
    words = f"{day:%a} {day.day} {day:%b}"
    if today is not None and abs((day - today).days) > YEAR_AFTER_DAYS:
        words += f" {day.year}"
    return words


def short_day(day: date, today: date | None = None) -> str:
    """A meeting's day as a row says it: "9 Dec", with its year when it is far from today."""
    words = f"{day.day} {day:%b}"
    if today is not None and abs((day - today).days) > YEAR_AFTER_DAYS:
        words += f" {day.year}"
    return words


def sunday_of(day: date) -> date:
    """The Sunday that ends `day`'s week (weeks start on Monday), as the Now tile counts it."""
    return week_of(day)[1]


def group_of(status: Status, due_on: date, today: date) -> Group:
    """Where an action's row goes (see the module text)."""
    if status != "open":
        return "done"
    if due_on < today:
        return "late"
    if due_on <= sunday_of(today):
        return "this_week"
    return "later"


@dataclass(frozen=True)
class Mark:
    """The mark for a row's date: its kind, for the colour, and its words."""

    kind: MarkKind
    words: str


def mark_of(status: Status, due_on: date, today: date, *, in_hubspot: bool) -> Mark:
    """The date mark (see the module text). `in_hubspot`: its HubSpot task is there, so a done
    action is done in HubSpot too."""
    if status == "done":
        return Mark("done", "Done · in HubSpot" if in_hubspot else "Done")
    if status == "closed":
        return Mark("closed", "Closed")
    if due_on < today:
        return Mark("late", f"Late · due {day_words(due_on, today)}")
    if due_on == today:
        return Mark("today", "Today")
    if due_on == today + timedelta(days=1):
        return Mark("tomorrow", "Tomorrow")
    kind: MarkKind = "this_week" if due_on <= sunday_of(today) else "later"
    return Mark(kind, day_words(due_on, today))


def on_time(status: Status, due_on: date, done_on: date | None) -> bool | None:
    """Whether a done action was done on time. None: it isn't done (open or closed)."""
    if status != "done" or done_on is None:
        return None
    return done_on <= due_on


@dataclass(frozen=True)
class Judged:
    """What "Done on time" reads of one action."""

    meeting_on: date  # the day of the meeting it was agreed at
    status: Status
    due_on: date
    done_on: date | None  # the Melbourne day it was done


@dataclass(frozen=True)
class Tally:
    """How many were done on time, of how many are counted: "26 of 32"."""

    on_time: int
    of: int


def counted(item: Judged, today: date) -> bool:
    """Whether an action counts in "Done on time": done, or open and past its day."""
    return item.status == "done" or (item.status == "open" and item.due_on < today)


def tally(items: Iterable[Judged], today: date) -> Tally:
    """Done on time, of the actions counted (see the module text)."""
    judged = [item for item in items if counted(item, today)]
    good = sum(1 for item in judged if on_time(item.status, item.due_on, item.done_on))
    return Tally(on_time=good, of=len(judged))


def last_meeting_on(days: Iterable[date], today: date) -> date | None:
    """The day of "From the last meeting": the newest meeting held before today, else the newest
    one (a meeting held today has nothing due yet, so the one before says more). None: none."""
    found = sorted(set(days), reverse=True)
    before = [day for day in found if day < today]
    if before:
        return before[0]
    return found[0] if found else None


def done_since(days: Iterable[date]) -> date | None:
    """The Done tab's first day: the older of the last two meetings, else the only one. None:
    no meeting has actions yet."""
    found = sorted(set(days), reverse=True)
    if len(found) >= BOTH:
        return found[1]
    return found[0] if found else None


@dataclass(frozen=True)
class ActionFacts:
    """What the replaced rule reads of one action."""

    id: uuid.UUID
    project: str | None  # its project's id, else its deal's HubSpot id. None: neither
    owner_id: uuid.UUID | None
    meeting_on: date
    made_at: datetime
    status: Status
    due_on: date
    replaced_by_id: uuid.UUID | None = None  # set by the meeting, or by "Close this one"


def _newest(action: ActionFacts) -> tuple[date, datetime, str]:
    return action.meeting_on, action.made_at, str(action.id)


def replacements(actions: Sequence[ActionFacts], today: date) -> dict[uuid.UUID, uuid.UUID]:
    """Each action a newer one replaces, with the one that replaces it (see the module text).
    Closed actions keep the one their close named, so the Done tab can say it."""
    by_id = {action.id: action for action in actions}
    by_project: dict[tuple[str, uuid.UUID], list[ActionFacts]] = {}
    for action in actions:
        if action.project is not None and action.owner_id is not None:
            by_project.setdefault((action.project, action.owner_id), []).append(action)
    found: dict[uuid.UUID, uuid.UUID] = {}
    for action in actions:
        named = by_id.get(action.replaced_by_id) if action.replaced_by_id is not None else None
        if named is not None and named.id != action.id:
            if action.status != "done":
                found[action.id] = named.id
            continue
        if action.status != "open" or action.due_on >= today:
            continue
        if action.project is None or action.owner_id is None:
            continue
        newer = [
            other
            for other in by_project[(action.project, action.owner_id)]
            if other.id != action.id
            and other.meeting_on > action.meeting_on
            and other.status != "closed"
        ]
        if newer:
            found[action.id] = max(newer, key=_newest).id
    return found


# --- Words ---------------------------------------------------------------------------------------


def join_and(names: Sequence[str]) -> str:
    """Names joined as a sentence says them: "Jo", "Jo and Sam", "Jo, Sam and Kim"."""
    if len(names) <= 1:
        return "".join(names)
    return f"{', '.join(names[:-1])} and {names[-1]}"


def some_names(names: Iterable[str]) -> str:
    """Up to three names, then how many more: "Quillstone, Coastline, Kestrel and 2 more"."""
    found = list(dict.fromkeys(name for name in names if name))
    if len(found) <= NAMES_SAID:
        return join_and(found)
    return f"{', '.join(found[:NAMES_SAID])} and {len(found) - NAMES_SAID} more"


def first_name(name: str) -> str:
    parts = name.split()
    return parts[0] if parts else name


def from_words(where: str | None, meeting_on: date, today: date) -> str:
    """Where a row is from: "Northwind · from the 9 Dec meeting"."""
    meeting = f"from the {short_day(meeting_on, today)} meeting"
    return f"{where} · {meeting}" if where else meeting[0].upper() + meeting[1:]


def replaced_words(meeting_on: date, what: str, today: date) -> str:
    """A replaced row's line: "A newer action from 16 Dec replaces this: Send the second layout
    option."."""
    end = "" if what.endswith((".", "!", "?")) else "."
    return f"A newer action from {short_day(meeting_on, today)} replaces this: {what}{end}"


def late_words(
    count: int, meeting_days: Sequence[date], owners: Sequence[str], replaced: int, *, mine: bool
) -> str:
    """The Late tile's line: "Jo: 2 from 9 Dec. Newer actions replace both." Under Mine it
    names nobody: "2 from 9 Dec."."""
    if count == 0:
        return "All your actions are on time." if mine else "Every action is on time."
    days = sorted(set(meeting_days))
    if len(days) <= BOTH:
        source = "from " + join_and([short_day(day) for day in days])
    else:
        source = f"from {len(days)} meetings"
    who = "" if mine or not owners else some_names(first_name(name) for name in owners) + ": "
    words = f"{who}{count} {source}."
    if replaced == 1:
        words += " A newer action replaces one."
    elif replaced == BOTH:
        words += " Newer actions replace both."
    elif replaced > BOTH:
        words += " Newer actions replace them."
    return words


def close_button(count: int) -> str | None:
    """The Late tile's button: "Close it", "Close both" or "Close all 3". None: nothing to close."""
    if count <= 0:
        return None
    if count == 1:
        return "Close it"
    return "Close both" if count == BOTH else f"Close all {count}"


def week_words(due_tomorrow: int, tomorrow: date, head_starts: int = 0) -> str:
    """The Due this week tile's line: "3 due tomorrow, Wed 17 Dec." or "Nothing due tomorrow.",
    then "AI has a head start on 4." while AI task 9 has some to show (Part 6)."""
    if due_tomorrow == 0:
        words = "Nothing due tomorrow."
    else:
        words = f"{due_tomorrow} due tomorrow, {day_words(tomorrow)}."
    return f"{words} AI has a head start on {head_starts}." if head_starts > 0 else words


def looks_count_words(count: int) -> str:
    """The Looks done tile's number: "None", "1 action" or "2 actions"."""
    if count == 0:
        return "None"
    return "1 action" if count == 1 else f"{count} actions"


def looks_words(companies: Sequence[str]) -> str:
    """The Looks done tile's line: "Quillstone and Coastline: AI found proof in a call note or
    HubSpot."."""
    if not companies:
        return "Nothing to check right now."
    return f"{some_names(companies)}: AI found proof in a call note or HubSpot."


def mark_button(count: int) -> str | None:
    """The Looks done tile's button: "Mark it done" or "Mark 2 done". None: nothing to mark."""
    if count <= 0:
        return None
    return "Mark it done" if count == 1 else f"Mark {count} done"


def on_time_words(since: date | None, last: Tally, last_on: date | None) -> str:
    """The Done on time tile's line: "Since 11 Nov. From the last meeting: 5 of 7."."""
    if since is None:
        return "No actions from a meeting yet."
    words = f"Since {short_day(since)}."
    if last_on is not None and last.of:  # nothing from the last meeting is due yet: no "0 of 0"
        words += f" From the last meeting: {last.on_time} of {last.of}."
    return words


def now_tab_words(open_count: int, late: int) -> str:
    """To do now's line: "10 open · 2 late" or "4 open · none late"."""
    return f"{open_count} open · {f'{late} late' if late else 'none late'}"


def later_tab_words(open_count: int) -> str:
    """Later's line: "12 open · after this week"."""
    return f"{open_count} open · after this week"


def done_tab_words(count: int, since: date | None) -> str:
    """Done's line: "5 since 9 Dec", or "None yet"."""
    if since is None:
        return "None yet"
    return f"{count} since {short_day(since)}"


def minutes_went(created_at: datetime, sent_at: datetime | None) -> bool:
    """Whether an action's minutes went with it in them: its meeting's minutes count as sent
    (`send.minutes_sent`), and it was there then. One added after (from a transcript read later,
    or by hand) waits for the next send, like an action before the first."""
    return sent_at is not None and created_at <= sent_at
