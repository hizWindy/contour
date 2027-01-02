"""PLAN-V41 T3-1: Try again's rules, each on its own, with a table of cases (choices 31 to 33).
Pure code: no database, no HubSpot and no Claude."""

from collections import Counter
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from apps.companies import try_again as rules
from apps.companies.try_again import Limits, Part, PickUps, Ring, Suggestion
from core.claude.place import CAPITALS, CITIES, capital_near

MELBOURNE = ZoneInfo("Australia/Melbourne")
PERTH = ZoneInfo("Australia/Perth")
NOW = datetime(2026, 11, 19, 10, 0, tzinfo=MELBOURNE)  # a Thursday, 10:00 am


def ago(days: float, outcome: str | None = "No answer", *, mine: bool = True) -> Ring:
    return Ring(NOW - timedelta(days=days), outcome, mine)


def melbourne(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 11, day, hour, minute, tzinfo=MELBOURNE)


# --- Who is on the list --------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("what", "rings", "off"),
    [
        # Each outcome that means nobody got through.
        ("no answer", [ago(2)], None),
        ("a voicemail", [ago(2, "Left voicemail")], None),
        ("a message with someone", [ago(2, "Left live message")], None),
        ("busy", [ago(2, "Busy")], None),
        # My newest call is the one that counts.
        ("I got through", [ago(2, "Connected")], "reached"),
        ("I got through, then nobody answered", [ago(2), ago(5, "Connected")], None),
        ("nobody answered, then I got through", [ago(2, "Connected"), ago(5)], "reached"),
        ("a wrong number", [ago(2, "Wrong number")], "wrong_number"),
        ("the number was fixed since", [ago(2), ago(5, "Wrong number")], None),
        ("nobody said how it went", [ago(2, None), ago(5)], "no_try"),
        ("only a teammate rang", [ago(2, mine=False)], "no_try"),
        ("nobody rang", [], "no_try"),
        # A teammate since my try.
        ("a teammate got through", [ago(3), ago(2, "Connected", mine=False)], "reached"),
        ("a teammate had before", [ago(3), ago(9, "Connected", mine=False)], None),
        (
            "a teammate found it's wrong",
            [ago(3), ago(2, "Wrong number", mine=False)],
            "wrong_number",
        ),
        # 14 days, and 24 hours between two tries, whoever made the last one.
        ("just under 14 days", [ago(13.99)], None),
        ("14 days exactly", [ago(14)], None),
        ("over 14 days", [ago(14.01)], "too_old"),
        ("this morning", [ago(0.05)], "resting"),
        ("just under a day", [ago(0.99)], "resting"),
        ("a day exactly", [ago(1)], None),
        ("a teammate rang this morning", [ago(3), ago(0.1, mine=False)], "resting"),
    ],
)
def test_who_is_on_the_list(what: str, rings: list[Ring], off: str | None) -> None:
    found = rules.why_off(rings, meeting=False, stopped_at=None, now=NOW, limits=Limits())
    assert found == off, what


def test_a_meeting_and_stop_trying_take_them_off() -> None:
    def off(*, meeting: bool = False, stopped_at: datetime | None = None) -> str | None:
        return rules.why_off(
            [ago(2)], meeting=meeting, stopped_at=stopped_at, now=NOW, limits=Limits()
        )

    assert off() is None
    assert off(meeting=True) == "met"
    assert off(stopped_at=NOW - timedelta(days=1)) == "stopped"
    # I rang them again after I had stopped: a new start.
    assert off(stopped_at=NOW - timedelta(days=3)) is None


def test_the_three_numbers_are_settings() -> None:
    def off(rings: list[Ring], limits: Limits) -> str | None:
        return rules.why_off(rings, meeting=False, stopped_at=None, now=NOW, limits=limits)

    assert off([ago(6)], Limits(days=5)) == "too_old"
    assert off([ago(20)], Limits(days=30)) is None
    assert off([ago(0.5)], Limits(gap_hours=6)) is None
    assert off([ago(2)], Limits(gap_hours=72)) == "resting"


@pytest.mark.parametrize(
    ("when", "weekend"),
    [
        (melbourne(20, 23, 59), False),  # Friday
        (melbourne(21, 0), True),  # Saturday
        (melbourne(22, 23, 59), True),  # Sunday
        (melbourne(23, 0), False),  # Monday
        # Saturday in Melbourne, still Friday night in Perth.
        (datetime(2026, 11, 20, 22, 0, tzinfo=PERTH), True),
    ],
)
def test_nobody_at_a_weekend(when: datetime, weekend: bool) -> None:
    assert rules.at_weekend(when) is weekend


# --- How many tries ------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("what", "rings", "tries"),
    [
        ("one", [ago(2)], 1),
        ("three, in any order", [ago(5), ago(2), ago(9, "Left voicemail")], 3),
        ("only since I got through", [ago(2), ago(4), ago(6, "Connected"), ago(8)], 2),
        ("only since a teammate did", [ago(2), ago(4, "Connected", mine=False), ago(6)], 1),
        ("a teammate's tries aren't mine", [ago(2), ago(3, mine=False), ago(4)], 2),
        ("a new number starts again", [ago(2), ago(4, "Wrong number"), ago(6)], 1),
        ("one nobody knows about ends it", [ago(2), ago(4, None), ago(6)], 1),
    ],
)
def test_tries_in_a_row(what: str, rings: list[Ring], tries: int) -> None:
    assert len(rules.tries_in_a_row(rings)) == tries, what


# --- The parts of the day ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("hour", "minute", "part"),
    [
        (8, 59, None),
        (9, 0, "morning"),
        (11, 59, "morning"),
        (12, 0, "midday"),
        (13, 59, "midday"),
        (14, 0, "afternoon"),
        (16, 59, "afternoon"),
        (17, 0, None),
    ],
)
def test_the_parts_of_the_day(hour: int, minute: int, part: Part | None) -> None:
    assert rules.part_at(melbourne(19, hour, minute), MELBOURNE) == part


def test_the_same_moment_is_another_part_in_another_city() -> None:
    moment = melbourne(19, 12, 30)  # 9:30 am in Perth: Melbourne is on summer time
    assert rules.part_at(moment, MELBOURNE) == "midday"
    assert rules.part_at(moment, PERTH) == "morning"
    # Monday at 1:00 am in Melbourne is still Sunday in Perth.
    assert rules.part_now(melbourne(23, 13), PERTH) == "morning"
    assert rules.part_now(melbourne(22, 13), PERTH) is None


def test_the_parts_tried_are_counted_on_their_own_clock() -> None:
    tries = [Ring(melbourne(day, 12, 30), "No answer") for day in (16, 17)]
    tries.append(Ring(melbourne(18, 18), "No answer"))  # 6:00 pm, and 3:00 pm in Perth
    assert rules.parts_tried(tries, MELBOURNE) == Counter({"midday": 2})
    assert rules.parts_tried(tries, PERTH) == Counter({"morning": 2, "afternoon": 1})


# --- What to try next ----------------------------------------------------------------------------

NO_CALLS = PickUps()
# People answer me in the afternoon: 6 of 10, against 2 of 10 in the morning.
AFTERNOONS = PickUps({"morning": 10, "afternoon": 10}, {"morning": 2, "afternoon": 6})
TWO_CALLS = PickUps({"midday": 2}, {"midday": 2})  # too few to say anything


@pytest.mark.parametrize(
    ("what", "tried", "now_part", "them", "me", "expected"),
    [
        (
            "afternoons so far, and it's morning",
            {"afternoon": 2},
            "morning",
            {},
            NO_CALLS,
            "morning",
        ),
        ("afternoons so far, and it's midday", {"afternoon": 2}, "midday", {}, NO_CALLS, "midday"),
        (
            "afternoons so far, and it's afternoon",
            {"afternoon": 2},
            "afternoon",
            {},
            NO_CALLS,
            "morning",
        ),
        ("mornings so far, after hours", {"morning": 1}, None, {}, NO_CALLS, "afternoon"),
        ("nothing in office hours yet", {}, None, {}, NO_CALLS, "morning"),
        ("when people answer me most", {}, None, {}, AFTERNOONS, "afternoon"),
        ("never a part they were rung in", {"afternoon": 1}, None, {}, AFTERNOONS, "morning"),
        ("two calls say nothing", {}, None, {}, TWO_CALLS, "morning"),
    ],
)
def test_it_suggests_a_part_not_tried_yet(
    what: str,
    tried: dict[Part, int],
    now_part: Part | None,
    them: dict[Part, int],
    me: PickUps,
    expected: Part,
) -> None:
    found = rules.suggest(tried, 2, now_part=now_part, them=them, me=me, most=6)
    assert found == Suggestion(expected, "untried"), what


@pytest.mark.parametrize(
    ("what", "them", "me", "expected"),
    [
        (
            "they picked up then before",
            {"midday": 2, "morning": 1},
            AFTERNOONS,
            ("midday", "they_picked_up"),
        ),
        (
            "a tie goes by the usual order",
            {"midday": 1, "afternoon": 1},
            NO_CALLS,
            ("afternoon", "they_picked_up"),
        ),
        ("when people answer me most", {}, AFTERNOONS, ("afternoon", "picks_up_most")),
        ("nothing to go on", {}, TWO_CALLS, ("morning", "usual")),
    ],
)
def test_with_every_part_tried(
    what: str, them: dict[Part, int], me: PickUps, expected: tuple[Part, str]
) -> None:
    every: dict[Part, int] = {"morning": 1, "midday": 1, "afternoon": 1}
    found = rules.suggest(every, 3, now_part="midday", them=them, me=me, most=6)
    assert (found.part, found.why) == expected, what


def test_after_enough_tries_an_email() -> None:
    def suggest(tries: int, most: int = 6) -> Suggestion:
        return rules.suggest(
            {"afternoon": tries}, tries, now_part="morning", them={}, me=NO_CALLS, most=most
        )

    assert suggest(5).part == "morning"
    assert suggest(6) == Suggestion(None, "enough")
    assert suggest(9) == Suggestion(None, "enough")
    assert suggest(3, most=3) == Suggestion(None, "enough")


def test_the_order() -> None:
    """A good time now, then an open deal or My accounts, then the newest call."""
    rows = {
        "old": (False, False, 5),
        "new": (False, False, 1),
        "deal": (False, True, 9),
        "now": (True, False, 12),
        "now and a deal": (True, True, 13),
    }
    ordered = sorted(
        rows,
        key=lambda who: rules.order_key(
            good_now=rows[who][0],
            first=rows[who][1],
            last_at=NOW - timedelta(days=rows[who][2]),
            key=who,
        ),
    )
    assert ordered == ["now and a deal", "now", "deal", "new", "old"]


# --- The words -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("tried", "tries", "suggestion", "words"),
    [
        (
            {"afternoon": 2},
            2,
            ("morning", "untried"),
            "You tried twice in the afternoon. Try a morning.",
        ),
        (
            {"morning": 1},
            1,
            ("afternoon", "untried"),
            "You tried once in the morning. Try an afternoon.",
        ),
        ({"midday": 3}, 3, ("morning", "untried"), "You tried 3 times at midday. Try a morning."),
        (
            {"morning": 1, "midday": 2},
            3,
            ("afternoon", "untried"),
            "You tried the morning and midday. Try an afternoon.",
        ),
        ({}, 1, ("morning", "untried"), "You tried before 9 am or after 5 pm. Try a morning."),
        (
            {"morning": 1, "midday": 1, "afternoon": 2},
            4,
            ("midday", "they_picked_up"),
            "You tried every part of the day. Try midday: that's when they picked up before.",
        ),
        (
            {"morning": 1, "midday": 1, "afternoon": 2},
            4,
            ("afternoon", "picks_up_most"),
            "You tried every part of the day. Try an afternoon: that's when most people pick up "
            "for you.",
        ),
        (
            {"morning": 1, "midday": 1, "afternoon": 1},
            3,
            ("morning", "usual"),
            "You tried every part of the day. Try a morning.",
        ),
        ({"morning": 6}, 6, (None, "enough"), "6 tries, no answer. Try an email."),
        ({"morning": 1}, 1, (None, "enough"), "1 try, no answer. Try an email."),
    ],
)
def test_the_line_on_each_row(
    tried: dict[Part, int], tries: int, suggestion: tuple[Part | None, rules.Why], words: str
) -> None:
    assert rules.words_of(tried, tries, Suggestion(*suggestion)) == words


# --- The client's city ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("city", "state", "capital"),
    [
        ("Perth", "WA", "Perth"),
        (" perth ", None, "Perth"),
        ("Geelong", "VIC", "Melbourne"),
        (None, "nsw", "Sydney"),
        ("Newcastle", "QLD", "Brisbane"),  # its own city isn't a capital: the state decides
        ("Melbourne", "WA", "Melbourne"),  # its own city first
        ("Auckland", None, None),
        (None, None, None),
    ],
)
def test_the_capital_whose_clock_counts(
    city: str | None, state: str | None, capital: str | None
) -> None:
    found = capital_near(city, state)
    assert (found.name if found else None) == capital


def test_every_state_has_its_capital() -> None:
    assert sorted(CAPITALS.values()) == sorted(city.name for city in CITIES)
