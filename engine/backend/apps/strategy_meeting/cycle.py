"""The meeting's week (PLAN-V38 choices 6, 7, 15 and 21): when the next meeting is, the day before
it, and where today is for the Now tile. Pure: no database, and no clock of its own.

- **The day and the time** are the settings' (Tuesday, 9:00 am), in Melbourne, like the
  schedules.
- **Weekly:** every week. **Every two weeks:** the weeks an even number of weeks from the week of
  `strategy_meeting_count_from` (weeks start on Monday). Blank, they count from `COUNT_FROM`'s
  week (TBC: Meeting settings always saves a day, so only a hand-set setting is blank).
- **A meeting starts when someone presses Start meeting** (choice 7). The settings only drive the
  reminders, the drafts and Today. A meeting day nobody started (a public holiday) leaves
  nothing behind: the next day, the next meeting is simply the next one on the calendar. A
  moved or extra meeting needs no set-up: it starts when someone presses Start.
- **The day before** is the calendar day before the meeting (TBC: a Monday meeting's is
  Sunday).
- **Where today is** (`where_today`), in this order:
  1. `day`: a meeting is open (started and not ended), whatever day it is; or today is a meeting
     day and today's meeting hasn't ended.
  2. `day_before`: tomorrow is a meeting day.
  3. `after`: the last meeting ended and its minutes aren't sent yet, for a person with the Run
     tick. It lasts until they're sent, unless the day before or the day of the next meeting
     comes first.
  4. `otherwise`: the person's own actions this week.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Final, Literal, get_args
from zoneinfo import ZoneInfo

from core.config import MeetingDay, MeetingEvery, Settings, clock_minutes

MELBOURNE: Final = ZoneInfo("Australia/Melbourne")
WEEK_DAYS: Final[tuple[MeetingDay, ...]] = get_args(MeetingDay)  # Monday is 0, as in `weekday()`
# Two-weekly meetings with no day to count from count from this Monday's week.
COUNT_FROM: Final = date(2026, 1, 5)
LOOK_AHEAD: Final = 14  # days: a two-weekly meeting is always inside two weeks

Phase = Literal["day_before", "day", "after", "otherwise"]
PHASES: Final[tuple[Phase, ...]] = get_args(Phase)


@dataclass(frozen=True)
class Schedule:
    """When meetings fall, from the meeting's own settings."""

    day: MeetingDay
    at: time  # Melbourne's time
    every: MeetingEvery
    count_from: date | None = None  # two-weekly: a day in a meeting week. None: `COUNT_FROM`

    @property
    def weekday(self) -> int:
        return WEEK_DAYS.index(self.day)


@dataclass(frozen=True)
class MeetingFacts:
    """What the tables say about the meetings, as the Now tile and Today need it."""

    open_on: date | None = None  # the day of the meeting that is open now. None: none is
    last_held_on: date | None = None  # the day of the last meeting that ended
    minutes_waiting: bool = False  # the last meeting ended and its minutes aren't sent


def schedule_of(settings: Settings) -> Schedule:
    """The meeting's schedule from the settings in use."""
    minutes = clock_minutes(settings.strategy_meeting_time)
    count_from = settings.strategy_meeting_count_from
    return Schedule(
        day=settings.strategy_meeting_day,
        at=time(minutes // 60, minutes % 60),
        every=settings.strategy_meeting_every,
        count_from=date.fromisoformat(count_from) if count_from else None,
    )


def today_of(now: datetime) -> date:
    """Melbourne's day at `now`."""
    return now.astimezone(MELBOURNE).date()


def monday_of(day: date) -> date:
    return day - timedelta(days=day.weekday())


def week_of(day: date) -> tuple[date, date]:
    """The Monday and the Sunday of `day`'s week."""
    monday = monday_of(day)
    return monday, monday + timedelta(days=6)


def is_meeting_day(schedule: Schedule, day: date) -> bool:
    """Whether a meeting falls on `day` by the settings."""
    if day.weekday() != schedule.weekday:
        return False
    if schedule.every == "weekly":
        return True
    weeks = (monday_of(day) - monday_of(schedule.count_from or COUNT_FROM)).days // 7
    return weeks % 2 == 0


def first_on_or_after(schedule: Schedule, day: date) -> date:
    """The first meeting day on `day` or after it."""
    for ahead in range(LOOK_AHEAD):
        found = day + timedelta(days=ahead)
        if is_meeting_day(schedule, found):
            return found
    raise ValueError("no meeting day within two weeks")  # never: every schedule has one


def next_meeting(schedule: Schedule, today: date, facts: MeetingFacts) -> date:
    """The meeting the week is heading to: the open one, today's while it hasn't ended, else the
    next one on the calendar."""
    if facts.open_on is not None:
        return facts.open_on
    start = today + timedelta(days=1) if facts.last_held_on == today else today
    return first_on_or_after(schedule, start)


def day_before(meeting_on: date) -> date:
    """The day the reminder and the drafts are for: the calendar day before (TBC)."""
    return meeting_on - timedelta(days=1)


def starts_at(schedule: Schedule, meeting_on: date) -> datetime:
    """When the meeting on `meeting_on` starts, in UTC."""
    return datetime.combine(meeting_on, schedule.at, tzinfo=MELBOURNE).astimezone(UTC)


def where_today(schedule: Schedule, today: date, facts: MeetingFacts, *, runs: bool) -> Phase:
    """Where today is in the meeting's week, for a person (`runs`: they have the Run tick). See
    the module text."""
    if facts.open_on is not None:
        return "day"
    if is_meeting_day(schedule, today) and facts.last_held_on != today:
        return "day"
    if is_meeting_day(schedule, today + timedelta(days=1)):
        return "day_before"
    if facts.minutes_waiting and runs:
        return "after"
    return "otherwise"
