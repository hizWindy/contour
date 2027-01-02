"""Free times, picked by code (PLAN-V35 T6-3, choice 41), and the week an event belongs to:
fixed calendars, fixed clocks."""

from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest

from apps.calendar import free_times
from apps.calendar.free_times import Block, Hours, Slot
from apps.calendar.microsoft import Event
from apps.calendar.times import in_week, week_window

MELBOURNE = ZoneInfo("Australia/Melbourne")
PERTH = ZoneInfo("Australia/Perth")
LOS_ANGELES = ZoneInfo("America/Los_Angeles")
HOURS = Hours.of("08:30", "17:30")
OFFICE = ("Contour",)
MONDAY = date(2026, 12, 7)


def at(day: date, clock: str, zone: ZoneInfo = MELBOURNE) -> datetime:
    hour, minute = clock.split(":")
    return datetime(day.year, day.month, day.day, int(hour), int(minute), tzinfo=zone)


def event(
    day: date,
    start: str,
    end: str,
    *,
    zone: ZoneInfo = MELBOURNE,
    place: str | None = None,
    **more: object,
) -> Event:
    return Event(
        id=f"{day}-{start}",
        title="Made-up event",
        start=at(day, start, zone).astimezone(UTC),
        end=at(day, end, zone).astimezone(UTC),
        place=place,
        **more,  # type: ignore[arg-type]
    )


def all_day(day: date, **more: object) -> Event:
    """As Outlook gives it: midnight to midnight, as days, not moments."""
    start = datetime(day.year, day.month, day.day, tzinfo=UTC)
    return Event(
        id=f"all-{day}",
        title="Away",
        start=start,
        end=start + timedelta(days=1),
        all_day=True,
        **more,  # type: ignore[arg-type]
    )


def best(
    events: list[Event],
    now: datetime,
    *,
    zone: ZoneInfo = MELBOURNE,
    elsewhere: bool = False,
    minutes: int = 60,
    first: date | None = None,
) -> list[Slot]:
    return free_times.best_slots(
        free_times.busy_blocks(events, zone, OFFICE),
        now=now,
        zone=zone,
        hours=HOURS,
        minutes=minutes,
        travel_minutes=30,
        elsewhere=elsewhere,
        first=first,
    )


def local(slots: list[Slot], zone: ZoneInfo = MELBOURNE) -> list[str]:
    return [slot.start.astimezone(zone).strftime("%a %H:%M") for slot in slots]


def test_an_empty_week_gives_mid_morning_on_three_different_days() -> None:
    slots = best([], at(MONDAY, "08:00"))
    assert local(slots) == ["Mon 10:00", "Tue 10:00", "Wed 10:00"]
    assert all(slot.end - slot.start == timedelta(minutes=60) for slot in slots)
    assert [slot.day for slot in slots] == [MONDAY, date(2026, 12, 8), date(2026, 12, 9)]


def test_mid_afternoon_when_mid_morning_is_taken() -> None:
    tuesday = date(2026, 12, 8)
    busy = [event(tuesday, "09:30", "11:00", place="Contour office")]
    assert local(best(busy, at(MONDAY, "08:00")))[1] == "Tue 14:00"


def test_never_in_the_past_and_never_within_the_next_hour() -> None:
    assert local(best([], at(MONDAY, "13:30")))[0] == "Mon 14:30"
    # 9:01: the 10:00 slot is under an hour away, so mid-afternoon is the best left today.
    assert local(best([], at(MONDAY, "09:01")))[0] == "Mon 14:00"
    # 13:01: both are gone or too soon, so the free slot nearest one of them.
    assert local(best([], at(MONDAY, "13:01")))[0] == "Mon 14:30"
    # Late in the day there is no room left: today is skipped.
    assert local(best([], at(MONDAY, "17:00"))) == ["Tue 10:00", "Wed 10:00", "Thu 10:00"]


def test_slots_stay_inside_the_working_hours() -> None:
    slots = free_times.day_slots(
        MONDAY,
        [],
        zone=MELBOURNE,
        hours=HOURS,
        minutes=60,
        travel_minutes=30,
        earliest=at(MONDAY, "00:00").astimezone(UTC),
    )
    assert local(slots)[0] == "Mon 08:30" and local(slots)[-1] == "Mon 16:30"
    assert len(slots) == 17
    # A meeting longer than the day finds nothing, and doesn't loop.
    assert best([], at(MONDAY, "08:00"), minutes=600) == []


def test_weekends_are_skipped() -> None:
    friday = date(2026, 12, 11)
    assert local(best([], at(friday, "08:00"))) == ["Fri 10:00", "Mon 10:00", "Tue 10:00"]
    saturday = date(2026, 12, 12)
    days = free_times.working_days(at(saturday, "10:00"), MELBOURNE)
    assert days[0] == date(2026, 12, 14) and len(days) == 5 and days[-1] == date(2026, 12, 18)


def test_a_day_that_was_picked_comes_first_with_its_morning_and_its_afternoon() -> None:
    """PLAN-V41 T2-11: the form opened on a day two weeks ahead offered this week's times."""
    now, wednesday = at(MONDAY, "08:00"), date(2026, 12, 23)
    assert local(best([], now, first=wednesday)) == ["Wed 10:00", "Wed 14:00", "Thu 10:00"]
    assert [slot.day for slot in best([], now, first=wednesday)] == [
        wednesday,
        wednesday,
        date(2026, 12, 24),
    ]
    # The two never overlap, and they come in the order of the day.
    morning = event(wednesday, "08:30", "10:30")
    assert local(best([morning], now, first=wednesday)) == ["Wed 10:30", "Wed 14:00", "Thu 10:00"]
    # Room for one that day: the rest are on the days after it.
    full = event(wednesday, "08:30", "16:00")
    assert local(best([full], now, first=wednesday)) == ["Wed 16:00", "Thu 10:00", "Fri 10:00"]
    # No room at all: the best 3 from there.
    assert local(best([all_day(wednesday)], now, first=wednesday)) == [
        "Thu 10:00",
        "Fri 10:00",
        "Mon 10:00",
    ]


def test_a_picked_weekend_day_today_and_a_day_that_has_passed() -> None:
    now = at(MONDAY, "08:00")
    saturday = date(2026, 12, 19)
    days = [slot.day for slot in best([], now, first=saturday)]
    assert days == [date(2026, 12, 21), date(2026, 12, 22), date(2026, 12, 23)]
    # Today has its own two, never within the next hour.
    assert local(best([], now, first=MONDAY)) == ["Mon 10:00", "Mon 14:00", "Tue 10:00"]
    late = at(MONDAY, "13:30")
    assert local(best([], late, first=MONDAY)) == ["Mon 14:30", "Mon 15:30", "Tue 10:00"]
    assert best([], now, first=date(2026, 12, 2)) == best([], now)


def test_what_is_read_of_outlook_starts_on_the_day_that_was_picked() -> None:
    now, wednesday = at(MONDAY, "09:00"), date(2026, 12, 23)
    assert free_times.window(now, MELBOURNE, first=wednesday) == (
        at(wednesday, "00:00"),
        at(date(2026, 12, 30), "00:00"),
    )
    for first in (None, MONDAY, date(2026, 12, 2)):
        assert free_times.window(now, MELBOURNE, first=first)[0] == now


def test_travel_time_is_kept_before_and_after_a_meeting_somewhere_else() -> None:
    tuesday = date(2026, 12, 8)
    morning = event(tuesday, "08:30", "12:30", place="Microsoft Teams Meeting")
    away = event(tuesday, "13:00", "14:00", place="1 Sample Street, Richmond")
    here = event(tuesday, "13:00", "14:00", place="Contour, Level 2")
    # An online meeting right after one across town waits for the 30 minutes back.
    assert local(best([morning, away], at(MONDAY, "08:00")))[1] == "Tue 14:30"
    # After a meeting in our own office there is nothing to wait for.
    assert local(best([morning, here], at(MONDAY, "08:00")))[1] == "Tue 14:00"
    # A new meeting at their office needs the gap from every event, an online one too.
    assert local(best([morning, here], at(MONDAY, "08:00"), elsewhere=True))[1] == "Tue 14:30"
    # Before it too: 12:30 would end at 13:30, inside the trip to the 13:00.
    free = free_times.day_slots(
        tuesday,
        free_times.busy_blocks([away], MELBOURNE, OFFICE),
        zone=MELBOURNE,
        hours=HOURS,
        minutes=60,
        travel_minutes=30,
        earliest=at(MONDAY, "00:00").astimezone(UTC),
    )
    starts = local(free)
    assert "Tue 11:30" in starts and "Tue 12:00" not in starts and "Tue 14:00" not in starts


def test_what_counts_as_somewhere_else() -> None:
    def elsewhere(place: str | None, **more: Any) -> bool:
        return free_times.is_elsewhere(event(MONDAY, "10:00", "11:00", place=place, **more), OFFICE)

    assert elsewhere("1 Sample Street, Richmond")
    assert not elsewhere(None)  # no place: nothing says anyone travels
    assert not elsewhere("Contour office")
    assert not elsewhere("https://teams.example/meet/abc")
    for service in ("Zoom", "WhatsApp call", "FaceTime", "Skype"):
        assert not elsewhere(service)
    assert not elsewhere("1 Sample Street", online=True)


def test_a_person_in_perth_gets_perth_times() -> None:
    slots = best([], at(MONDAY, "07:00", PERTH), zone=PERTH)
    assert local(slots, PERTH) == ["Mon 10:00", "Tue 10:00", "Wed 10:00"]
    assert slots[0].start == datetime(2026, 12, 7, 2, 0, tzinfo=UTC)  # 10:00 in Perth is UTC+8
    # The same moment in Melbourne (UTC+11) is 1:00 pm: the two people's days differ.
    assert slots[0].start.astimezone(MELBOURNE).hour == 13
    busy = [event(MONDAY, "09:00", "11:00", zone=PERTH)]
    assert local(best(busy, at(MONDAY, "07:00", PERTH), zone=PERTH), PERTH)[0] == "Mon 14:00"


def test_the_days_around_a_daylight_saving_change() -> None:
    """Melbourne's clocks go back on Sunday 4 April 2027: Friday is UTC+11, Monday UTC+10. Each
    slot is still 10:00 on the person's own clock."""
    friday = date(2027, 4, 2)
    slots = best([], at(friday, "08:00"))
    assert local(slots) == ["Fri 10:00", "Mon 10:00", "Tue 10:00"]
    assert slots[0].start == datetime(2027, 4, 1, 23, 0, tzinfo=UTC)
    assert slots[1].start == datetime(2027, 4, 5, 0, 0, tzinfo=UTC)
    # And forward on Sunday 4 October 2026: Friday UTC+10, Monday UTC+11.
    slots = best([], at(date(2026, 10, 2), "08:00"))
    assert slots[0].start == datetime(2026, 10, 2, 0, 0, tzinfo=UTC)
    assert slots[1].start == datetime(2026, 10, 4, 23, 0, tzinfo=UTC)
    # The change day itself still has a whole working day of slots, each an hour long.
    sunday = free_times.day_slots(
        date(2027, 4, 4),
        [],
        zone=MELBOURNE,
        hours=HOURS,
        minutes=60,
        travel_minutes=30,
        earliest=datetime(2027, 4, 1, tzinfo=UTC),
    )
    assert len(sunday) == 17 and local(sunday)[0] == "Sun 08:30"


def test_an_all_day_event_blocks_its_day_unless_it_is_shown_as_free() -> None:
    tuesday = date(2026, 12, 8)
    assert local(best([all_day(tuesday)], at(MONDAY, "08:00"))) == [
        "Mon 10:00",
        "Wed 10:00",
        "Thu 10:00",
    ]
    # The day is the person's own: in Perth too, the whole of Tuesday.
    assert local(best([all_day(tuesday)], at(MONDAY, "07:00", PERTH), zone=PERTH), PERTH) == [
        "Mon 10:00",
        "Wed 10:00",
        "Thu 10:00",
    ]
    free = all_day(tuesday, show_as="free")
    assert local(best([free], at(MONDAY, "08:00")))[1] == "Tue 10:00"


def test_tentative_is_busy_and_free_cancelled_and_working_elsewhere_are_not() -> None:
    tuesday = date(2026, 12, 8)
    now = at(MONDAY, "08:00")
    assert (
        local(best([event(tuesday, "09:30", "11:00", show_as="tentative")], now))[1] == "Tue 14:00"
    )
    assert local(best([event(tuesday, "09:30", "11:00", show_as="oof")], now))[1] == "Tue 14:00"
    for quiet in (
        event(tuesday, "09:30", "11:00", show_as="free"),
        event(tuesday, "09:30", "11:00", show_as="workingElsewhere"),
        event(tuesday, "09:30", "11:00", cancelled=True),
    ):
        assert local(best([quiet], now))[1] == "Tue 10:00"


def test_a_day_with_no_room_is_skipped_and_a_full_week_gives_fewer() -> None:
    days = free_times.working_days(at(MONDAY, "08:00"), MELBOURNE)
    full = [event(day, "08:30", "17:30") for day in days[:4]]
    assert local(best(full, at(MONDAY, "08:00"))) == ["Fri 10:00"]
    assert best([*full, event(days[4], "08:30", "17:30")], at(MONDAY, "08:00")) == []


# --- One free time for each of several meetings (PLAN-V41 T2-10) ----------------------------------

BUSY_TO_FRIDAY = [all_day(MONDAY + timedelta(days=n)) for n in range(1, 5)]  # Tuesday to Friday
TWO_HOURS_FREE = [  # Monday has 10:00 to 12:00 free, and nothing else is
    *BUSY_TO_FRIDAY,
    event(MONDAY, "08:30", "10:00", place="Contour office"),
    event(MONDAY, "12:00", "17:30", place="Contour office"),
]


@pytest.mark.parametrize(
    ("events", "most", "elsewhere", "expected"),
    [
        # One a day comes first, each where the best 3 would have it.
        ([], 5, True, ["Mon 10:00", "Tue 10:00", "Wed 10:00", "Thu 10:00", "Fri 10:00"]),
        ([], 2, True, ["Mon 10:00", "Tue 10:00"]),
        # Then a second one a day, from the first day on. They come back in the order of time.
        (
            [],
            7,
            True,
            [
                *("Mon 10:00", "Mon 14:00", "Tue 10:00", "Tue 14:00"),
                *("Wed 10:00", "Thu 10:00", "Fri 10:00"),
            ],
        ),
        # A day that is taken is skipped, and its meeting goes to a day with room.
        (
            [all_day(MONDAY + timedelta(days=2))],
            5,
            True,
            ["Mon 10:00", "Mon 14:00", "Tue 10:00", "Thu 10:00", "Fri 10:00"],
        ),
        # Only one day has room: each keeps the travel time from the ones already taken.
        (
            BUSY_TO_FRIDAY,
            5,
            True,
            ["Mon 08:30", "Mon 10:00", "Mon 11:30", "Mon 14:00", "Mon 15:30"],
        ),
        # Nothing more fits, so there are fewer than asked for.
        (
            BUSY_TO_FRIDAY,
            9,
            True,
            ["Mon 08:30", "Mon 10:00", "Mon 11:30", "Mon 14:00", "Mon 15:30"],
        ),
        # Two online meetings can follow each other. Two across town can't.
        (TWO_HOURS_FREE, 2, False, ["Mon 10:00", "Mon 11:00"]),
        (TWO_HOURS_FREE, 2, True, ["Mon 10:30"]),
        # A full week, and nothing asked for.
        ([all_day(MONDAY), *BUSY_TO_FRIDAY], 5, True, []),
        ([], 0, True, []),
    ],
)
def test_one_free_time_for_each_of_several_meetings(
    events: list[Event], most: int, elsewhere: bool, expected: list[str]
) -> None:
    blocks = free_times.busy_blocks(events, MELBOURNE, OFFICE)
    slots = free_times.one_each(
        blocks,
        most=most,
        now=at(MONDAY, "07:00"),
        zone=MELBOURNE,
        hours=HOURS,
        minutes=60,
        travel_minutes=30,
        elsewhere=elsewhere,
    )
    assert local(slots) == expected
    # Every one of them can be booked: each is clear of the calendar and of all the others.
    for slot in slots:
        others = [Block(one.start, one.end, elsewhere=elsewhere) for one in slots if one != slot]
        taken = [*blocks, *others]
        assert not free_times.clashes(
            slot.start, slot.end, taken, travel_minutes=30, elsewhere=elsewhere
        )


def test_one_each_keeps_the_rules_of_the_best_three() -> None:
    """The same days, hours and notice, so the first three of a free week are the best 3."""
    for now in (at(MONDAY, "08:00"), at(MONDAY, "13:01"), at(date(2026, 12, 11), "08:00")):
        three = free_times.one_each(
            [],
            most=3,
            now=now,
            zone=MELBOURNE,
            hours=HOURS,
            minutes=60,
            travel_minutes=30,
        )
        assert three == best([], now)


def test_public_holidays_are_not_known() -> None:
    """TBC: Christmas Day is offered like any Friday unless the calendar has it as an event."""
    slots = best([], at(date(2026, 12, 24), "16:45"))
    assert local(slots)[0] == "Fri 10:00" and slots[0].day == date(2026, 12, 25)


def test_a_clash_says_whether_it_is_the_event_or_only_its_travel_time() -> None:
    tuesday = date(2026, 12, 8)
    away = event(tuesday, "13:00", "14:00", place="1 Sample Street")
    blocks = free_times.busy_blocks([away], MELBOURNE, OFFICE)

    def found(start: str, end: str, **more: object) -> list[bool]:
        return [
            item.travel
            for item in free_times.clashes(
                at(tuesday, start).astimezone(UTC),
                at(tuesday, end).astimezone(UTC),
                blocks,
                travel_minutes=30,
                **more,  # type: ignore[arg-type]
            )
        ]

    assert found("13:30", "14:30") == [False]
    assert found("14:00", "15:00") == [True]
    assert found("14:30", "15:30") == []
    assert found("13:30", "14:30", ignore_event_id=away.id) == []  # the event being moved


def test_outside_the_working_day_and_the_label() -> None:
    def outside(day: date, start: str, end: str) -> bool:
        return free_times.outside_hours(
            at(day, start).astimezone(UTC), at(day, end).astimezone(UTC), MELBOURNE, HOURS
        )

    assert not outside(MONDAY, "08:30", "09:30") and not outside(MONDAY, "16:30", "17:30")
    assert outside(MONDAY, "08:00", "09:00") and outside(MONDAY, "17:00", "18:00")
    assert outside(date(2026, 12, 12), "10:00", "11:00")  # a Saturday
    assert free_times.label(at(date(2026, 12, 8), "10:00"), MELBOURNE) == "Tue 8 Dec, 10:00 am"
    assert free_times.label(at(date(2026, 12, 8), "14:30"), PERTH) == "Tue 8 Dec, 11:30 am"
    start, end = free_times.window(at(MONDAY, "09:00"), MELBOURNE)
    assert end == at(date(2026, 12, 12), "00:00").astimezone(UTC) and start < end


# --- The week that holds a time (`times.py`, PLAN-V41 T1-3) ---------------------------------------


@pytest.mark.parametrize(
    ("moment", "zone", "monday", "hours"),
    [
        (at(date(2026, 12, 9), "10:00"), MELBOURNE, date(2026, 12, 7), 168),
        (at(date(2026, 12, 7), "00:00"), MELBOURNE, date(2026, 12, 7), 168),  # its first minute
        (at(date(2026, 12, 13), "23:59"), MELBOURNE, date(2026, 12, 7), 168),  # and its last
        # Monday 1:00 am in Melbourne is still Sunday in Perth, and in Los Angeles.
        (at(date(2026, 12, 14), "01:00"), PERTH, date(2026, 12, 7), 168),
        (at(date(2026, 12, 14), "01:00"), LOS_ANGELES, date(2026, 12, 7), 168),
        # The clocks go back on Sunday 4 April 2027, and forward on Sunday 4 October 2026.
        (at(date(2027, 4, 4), "23:30"), MELBOURNE, date(2027, 3, 29), 169),
        (at(date(2026, 10, 4), "23:30"), MELBOURNE, date(2026, 9, 28), 167),
    ],
)
def test_the_week_that_holds_a_time_is_mondays_to_mondays_on_my_own_clock(
    moment: datetime, zone: ZoneInfo, monday: date, hours: int
) -> None:
    begins, ends = week_window(moment, zone)
    assert begins == at(monday, "00:00", zone)
    assert ends == at(monday + timedelta(days=7), "00:00", zone)
    assert ends - begins == timedelta(hours=hours)
    # A day asked for wins over the moment: the view steps from week to week by its first day.
    later = date(2027, 1, 6)
    assert week_window(moment, zone, later)[0] == at(later, "00:00", zone)
    # A day, or the six weeks of a month on the screen (PLAN-V41 T2-1).
    for days in (1, 42):
        window = week_window(moment, zone, later, days)
        assert window == (
            at(later, "00:00", zone),
            at(later + timedelta(days=days), "00:00", zone),
        )


SUNDAY_BEFORE, SUNDAY, MONDAY_AFTER = date(2026, 12, 6), date(2026, 12, 13), date(2026, 12, 14)


@pytest.mark.parametrize(
    ("item", "belongs"),
    [
        (event(MONDAY, "00:00", "00:30"), True),
        (event(SUNDAY, "23:00", "23:59"), True),
        (event(SUNDAY_BEFORE, "22:00", "23:59"), False),  # read for its travel time, not shown
        (event(MONDAY_AFTER, "00:00", "01:00"), False),
        (event(MONDAY, "00:00", "00:00"), True),  # a reminder with no length, at the first minute
        (event(MONDAY_AFTER, "00:00", "00:00"), False),
        (all_day(SUNDAY_BEFORE), False),
        (all_day(MONDAY), True),
        (all_day(SUNDAY), True),
        (all_day(MONDAY_AFTER), False),
    ],
)
@pytest.mark.parametrize("zone", [MELBOURNE, PERTH, LOS_ANGELES])
def test_an_event_belongs_to_the_week_of_its_own_day(
    item: Event, belongs: bool, zone: ZoneInfo
) -> None:
    if not item.all_day:  # the same clock times, in that zone
        shift = at(MONDAY, "12:00", zone) - at(MONDAY, "12:00", MELBOURNE)
        item = replace(item, start=item.start + shift, end=item.end + shift)
    begins, ends = week_window(at(MONDAY, "12:00", zone), zone)
    assert in_week(item, begins, ends, zone) is belongs


def test_an_event_that_is_still_going_as_the_week_begins_belongs_to_it() -> None:
    begins, ends = week_window(at(MONDAY, "12:00"), MELBOURNE)
    late = Event("late", "Night work", at(SUNDAY_BEFORE, "22:00"), at(MONDAY, "02:00"))
    until_midnight = Event("done", "Dinner", at(SUNDAY_BEFORE, "20:00"), at(MONDAY, "00:00"))
    assert in_week(late, begins, ends, MELBOURNE) is True
    assert in_week(until_midnight, begins, ends, MELBOURNE) is False
