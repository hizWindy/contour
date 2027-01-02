"""Free times, picked by code (PLAN-V35 T6-3, choice 41): free, instant, and the same each time.

Pure functions over a list of busy blocks, the person's time zone and "now". No database, no
Microsoft, no AI. The rules:

- **Working days** are Monday to Friday in the person's own time zone. Public holidays aren't
  known (TBC): a holiday is offered like any other weekday unless the calendar has it as an
  event.
- **Working hours** are the settings' start and end (8:30 to 17:30), in the person's time zone.
  A meeting must start and end inside them.
- **The next 5 working days** start with today when today is a working day.
- **Never in the past, and never within the next hour:** the earliest start is 60 minutes from
  now.
- **Slots start on the hour or the half hour,** counted from the working day's start.
- **What counts as busy:** every event that isn't cancelled and isn't shown as free or as
  "working elsewhere". Tentative counts as busy. An all-day event blocks its whole days (read as
  days in the person's time zone, not as moments) unless it is shown as free.
- **Travel time:** an event *somewhere else* keeps the travel time (30 minutes) free before and
  after it. Somewhere else means it has a place, the place isn't online (not an online meeting,
  and no word like Teams, Zoom or a link) and the place doesn't name our own office (the
  settings' office words). When the new meeting itself is somewhere else (their office), it
  needs the same gap from every event. An all-day event adds no travel time.
- **The best 3:** one slot on each of the first three days that have room: the free slot
  nearest 10:00 or 14:00 (mid-morning or mid-afternoon), the earlier one on a tie. A day with no
  room is skipped for the next.
- **A day that was picked** (PLAN-V41 T2-11): that day's best two come first, like its morning's
  and its afternoon's, then one on the next working day. With no room that day, or at a weekend,
  it is the best 3 from there. A day that has passed counts as none.
- **One each** (PLAN-V41 T2-10, choice 27), for several different meetings at once: the same
  slots, one on each of the 5 days first, then a second on each, and so on while there is room.
  Each one counts as taken for the next, with its travel time, so all of them can be booked.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Final
from zoneinfo import ZoneInfo

from apps.calendar.microsoft import Event

WORKING_DAYS: Final = 5
BEST: Final = 3
ON_THE_DAY: Final = 2  # of the best 3, how many are on the day that was picked
NOTICE: Final = timedelta(minutes=60)  # the earliest start is this far from now
STEP_MINUTES: Final = 30
ANCHORS: Final = (10 * 60, 14 * 60)  # mid-morning and mid-afternoon, as minutes after midnight
NOT_BUSY: Final = frozenset({"free", "workingelsewhere"})
# Words in a place that mean nobody travels.
ONLINE_WORDS: Final = (
    "online",
    "teams",
    "zoom",
    "google meet",
    "meet.google",
    "webex",
    "whatsapp",
    "facetime",
    "skype",
    "video call",
    "phone",
    "http://",
    "https://",
)
ELSEWHERE_KINDS: Final = frozenset({"their_office", "other"})
WEEKDAYS: Final = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
MONTHS: Final = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


@dataclass(frozen=True)
class Hours:
    """The working day, as minutes after midnight in the person's time zone."""

    start: int
    end: int

    @classmethod
    def of(cls, start: str, end: str) -> "Hours":
        return cls(_minutes(start), _minutes(end))


@dataclass(frozen=True)
class Block:
    """A stretch of the calendar that is taken. `elsewhere`: travel time applies around it."""

    start: datetime  # UTC
    end: datetime  # UTC
    title: str = ""
    elsewhere: bool = False
    event_id: str | None = None


@dataclass(frozen=True)
class Slot:
    start: datetime  # UTC
    end: datetime  # UTC
    day: date  # in the person's time zone


@dataclass(frozen=True)
class Found:
    """An event the new time clashes with. `travel`: only its travel time overlaps."""

    block: Block
    travel: bool


def _minutes(clock: str) -> int:
    hours, minutes = clock.split(":")
    return int(hours) * 60 + int(minutes)


def is_elsewhere(event: Event, office_words: Sequence[str]) -> bool:
    """Whether getting to this event takes travel: it has a place that isn't online and isn't
    our own office."""
    place = (event.place or "").strip().lower()
    if not place or event.online or event.all_day:
        return False
    if any(word in place for word in ONLINE_WORDS):
        return False
    return not any(word.strip().lower() in place for word in office_words if word.strip())


def busy_blocks(
    events: Sequence[Event], zone: ZoneInfo, office_words: Sequence[str] = ()
) -> list[Block]:
    """The events that take time, the earliest first. An all-day event's two midnights are days:
    it blocks those days in the person's own time zone."""
    blocks: list[Block] = []
    for event in events:
        if event.cancelled or event.show_as.strip().lower() in NOT_BUSY:
            continue
        start, end = event.start, event.end
        if event.all_day:
            first, last = event.start.astimezone(UTC).date(), event.end.astimezone(UTC).date()
            if last <= first:
                last = first + timedelta(days=1)
            start = datetime.combine(first, time.min, tzinfo=zone).astimezone(UTC)
            end = datetime.combine(last, time.min, tzinfo=zone).astimezone(UTC)
        if end <= start:
            continue
        blocks.append(
            Block(
                start=start.astimezone(UTC),
                end=end.astimezone(UTC),
                title=event.title,
                elsewhere=is_elsewhere(event, office_words),
                event_id=event.id,
            )
        )
    return sorted(blocks, key=lambda block: (block.start, block.end))


def working_days(
    now: datetime, zone: ZoneInfo, count: int = WORKING_DAYS, *, first: date | None = None
) -> list[date]:
    """The next `count` working days in the person's time zone, today first when it is one. With
    `first`, a day still ahead, they are counted from that day."""
    day = now.astimezone(zone).date()
    if first is not None:
        day = max(day, first)
    found: list[date] = []
    while len(found) < count:
        if day.weekday() < 5:
            found.append(day)
        day += timedelta(days=1)
    return found


def window(
    now: datetime, zone: ZoneInfo, *, first: date | None = None
) -> tuple[datetime, datetime]:
    """The stretch of the calendar free times read: from now, or from the start of `first` when it
    is ahead, to the end of the fifth working day, in UTC."""
    last = working_days(now, zone, first=first)[-1]
    start = now.astimezone(UTC)
    if first is not None:
        start = max(start, datetime.combine(first, time.min, tzinfo=zone).astimezone(UTC))
    end = datetime.combine(last + timedelta(days=1), time.min, tzinfo=zone)
    return start, end.astimezone(UTC)


def _at(day: date, minutes: int, zone: ZoneInfo) -> datetime:
    """A local time of day as a UTC moment, on a day with any daylight saving offset."""
    local = datetime.combine(day, time(minutes // 60, minutes % 60), tzinfo=zone)
    return local.astimezone(UTC)


def _gap(block: Block, elsewhere: bool, travel: timedelta) -> timedelta:
    return travel if block.elsewhere or elsewhere else timedelta(0)


def clashes(
    start: datetime,
    end: datetime,
    blocks: Sequence[Block],
    *,
    travel_minutes: int,
    elsewhere: bool = False,
    ignore_event_id: str | None = None,
) -> list[Found]:
    """What a meeting from `start` to `end` would clash with: an event it overlaps, or one
    whose travel time it cuts into. `elsewhere`: the new meeting is at their office."""
    travel = timedelta(minutes=travel_minutes)
    found: list[Found] = []
    for block in blocks:
        if ignore_event_id is not None and block.event_id == ignore_event_id:
            continue
        if start < block.end and end > block.start:
            found.append(Found(block, travel=False))
            continue
        gap = _gap(block, elsewhere, travel)
        if gap and start < block.end + gap and end > block.start - gap:
            found.append(Found(block, travel=True))
    return found


def day_slots(
    day: date,
    blocks: Sequence[Block],
    *,
    zone: ZoneInfo,
    hours: Hours,
    minutes: int,
    travel_minutes: int,
    earliest: datetime,
    elsewhere: bool = False,
) -> list[Slot]:
    """Every free slot of one day, the earliest first."""
    length = timedelta(minutes=minutes)
    found: list[Slot] = []
    for begins in range(hours.start, hours.end - minutes + 1, STEP_MINUTES):
        start = _at(day, begins, zone)
        end = start + length
        if start < earliest or end > _at(day, hours.end, zone):
            continue
        if clashes(start, end, blocks, travel_minutes=travel_minutes, elsewhere=elsewhere):
            continue
        found.append(Slot(start, end, day))
    return found


def _rank(slot: Slot, zone: ZoneInfo) -> tuple[int, datetime]:
    local = slot.start.astimezone(zone)
    begins = local.hour * 60 + local.minute
    return min(abs(begins - anchor) for anchor in ANCHORS), slot.start


def best_slots(
    blocks: Sequence[Block],
    *,
    now: datetime,
    zone: ZoneInfo,
    hours: Hours,
    minutes: int,
    travel_minutes: int,
    elsewhere: bool = False,
    first: date | None = None,
) -> list[Slot]:
    """The best 3 free times: one on each of the first three working days with room, the slot
    nearest mid-morning or mid-afternoon. With `first`, the day that was picked, the first two are
    on that day when it has room for both. Fewer when the week has less room; none when the
    working day is shorter than the meeting."""
    earliest = now.astimezone(UTC) + NOTICE
    taken = list(blocks)
    best: list[Slot] = []
    for day in working_days(now, zone, first=first):
        for _ in range(ON_THE_DAY if day == first else 1):
            free = day_slots(
                day,
                taken,
                zone=zone,
                hours=hours,
                minutes=minutes,
                travel_minutes=travel_minutes,
                earliest=earliest,
                elsewhere=elsewhere,
            )
            if not free:
                break
            slot = min(free, key=lambda one: _rank(one, zone))
            best.append(slot)
            taken.append(Block(slot.start, slot.end, elsewhere=elsewhere))
        if len(best) == BEST:
            break
    return sorted(best, key=lambda slot: slot.start)


def one_each(
    blocks: Sequence[Block],
    *,
    most: int,
    now: datetime,
    zone: ZoneInfo,
    hours: Hours,
    minutes: int,
    travel_minutes: int,
    elsewhere: bool = False,
) -> list[Slot]:
    """Up to `most` free times for that many different meetings, the soonest first. One a working
    day, the one the best 3 would take, and then one more a day while there is room. None is at a
    time that another one took, or within its travel time."""
    earliest = now.astimezone(UTC) + NOTICE
    taken = list(blocks)
    found: list[Slot] = []
    room = True
    while room and len(found) < most:
        room = False
        for day in working_days(now, zone):
            free = day_slots(
                day,
                taken,
                zone=zone,
                hours=hours,
                minutes=minutes,
                travel_minutes=travel_minutes,
                earliest=earliest,
                elsewhere=elsewhere,
            )
            if free and len(found) < most:
                slot = min(free, key=lambda one: _rank(one, zone))
                found.append(slot)
                taken.append(Block(slot.start, slot.end, elsewhere=elsewhere))
                room = True
    return sorted(found, key=lambda slot: slot.start)


def outside_hours(start: datetime, end: datetime, zone: ZoneInfo, hours: Hours) -> bool:
    """Whether a meeting falls outside the working day: a weekend, before the start, after the
    end, or across two days."""
    local_start, local_end = start.astimezone(zone), end.astimezone(zone)
    if local_start.weekday() >= 5 or local_start.date() != local_end.date():
        return True
    begins = local_start.hour * 60 + local_start.minute
    ends = local_end.hour * 60 + local_end.minute
    return begins < hours.start or ends > hours.end


def label(moment: datetime, zone: ZoneInfo) -> str:
    """Like "Tue 8 Dec, 10:00 am", in the person's time zone."""
    local = moment.astimezone(zone)
    hour = local.hour % 12 or 12
    half = "am" if local.hour < 12 else "pm"
    return (
        f"{WEEKDAYS[local.weekday()]} {local.day} {MONTHS[local.month - 1]}, "
        f"{hour}:{local.minute:02d} {half}"
    )
