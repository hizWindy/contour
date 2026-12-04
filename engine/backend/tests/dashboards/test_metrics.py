"""PLAN-V30 T3-2: the metrics file. Each KPI's value, change, 8-week trend and status with fixed
sample data; the status rules; each answer line; and a blank target's card (no line, no status).
PLAN-V31 T4-4: the nudges (the one lit number, "4 to go" and "Target hit").

Fast: pure code over made-up facts (`samples.py`). The sample week ends are 7 days apart, from 49
days back to now, so each trend below is worked out by hand from the dates in its facts.
"""

from decimal import Decimal as D

import pytest

from apps.dashboards.facts import BdFacts, BdIndex, Who, me_who, team_who
from apps.dashboards.metrics import (
    CALL_TO_MEETING,
    CALLS_MADE,
    CALLS_THIN_NOTE,
    FIRST_MEETINGS,
    PIPELINE_COVER,
    WAITING,
    WON_QUARTER,
    KpiSpec,
    Measure,
    answer_of,
    change_line,
    evaluate,
    light,
    pace_of,
    shortfall,
    status_of,
    target_hit,
    to_go_line,
    verdict_of,
)
from apps.dashboards.schemas import KpiOut, Status, Unit
from apps.dashboards.words import count_text, money_text, on_day, percent_text
from tests.dashboards.samples import (
    JO,
    KIM,
    NOW,
    SAM,
    ago,
    ahead,
    call,
    deal,
    facts,
    meeting,
    settings,
)


def card(spec: KpiSpec[BdIndex], made: BdFacts, who: Who | None = None, **values: object) -> KpiOut:
    return evaluate(spec, BdIndex(made), who or team_who(made), NOW, settings(**values)).card


def trend(found: KpiOut) -> list[D | None]:
    return [point.value for point in found.trend]


# --- The status rules ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("value", "target", "status"),
    [
        (D(4), D(4), "on_track"),  # at the target
        (D(5), D(4), "on_track"),
        (D("3.4"), D(4), "watch"),  # 15% short at most
        (D("3.39"), D(4), "behind"),
        (D(0), D(4), "behind"),
        (D(0), D(0), "on_track"),  # a target of none is met
    ],
)
def test_a_target_kpi_is_on_track_watch_or_behind(value: D, target: D, status: str) -> None:
    assert status_of(value, target) == status


def test_a_blank_target_or_nothing_counted_has_no_status() -> None:
    assert status_of(D(3), None) is None
    assert status_of(None, D(4)) is None


def test_a_problem_count_is_on_track_at_none_and_needs_you_from_one() -> None:
    assert status_of(D(0), D(0), rule="problems") == "on_track"
    assert status_of(D(1), D(0), rule="problems") == "needs_you"
    assert status_of(D(12), None, rule="problems") == "needs_you"  # its target is always none


def test_a_rate_with_too_few_in_it_has_no_status() -> None:
    assert status_of(D(0), D(40), sample=4, min_sample=5) is None
    assert status_of(D(0), D(40), sample=5, min_sample=5) == "behind"


def test_the_pace_decides_when_time_matters() -> None:
    """$1.5M a quarter, 62 of 92 days gone: the pace is $1.01M (the plan's example)."""
    pace = pace_of(D("1500000"), D(62) / D(92))
    assert pace == D("1010869.57")
    assert status_of(D("1100000"), D("1500000"), pace=pace) == "on_track"  # ahead of the pace
    assert status_of(D("900000"), D("1500000"), pace=pace) == "watch"
    assert status_of(D("800000"), D("1500000"), pace=pace) == "behind"
    assert pace_of(None, D("0.5")) is None
    assert pace_of(D(100), D(2)) == D("100.00")  # never past the period's end


def test_where_lower_is_better_the_rule_turns_round() -> None:
    assert status_of(D(6), D(7), higher_is_better=False) == "on_track"
    assert status_of(D(8), D(7), higher_is_better=False) == "watch"
    assert status_of(D(9), D(7), higher_is_better=False) == "behind"


# --- First meetings booked ---------------------------------------------------------------------

FIRST = facts(
    meetings=(
        meeting("m1", "c1", JO, -5),
        meeting("m2", "c2", SAM, -40),
        meeting("m3", "c3", JO, -10),  # c3 had a deal before it: not a lead
        meeting("m4a", "c4", JO, -50),
        meeting("m4b", "c4", JO, -3),  # c4's second meeting: not a first
        meeting("m5", "c5", KIM, -2),  # Kim isn't in the BD team
        meeting("m6a", "c6", JO, -8, cancelled=True),
        meeting("m6b", "c6", SAM, -1),  # c6's first that wasn't cancelled
        meeting("m7", "c7", JO, 3),  # booked for the days ahead
        meeting("m8", "c8", SAM, -20),
        meeting("m9", None, JO, -4),  # no company: never a first meeting
    ),
    deals=(deal("d3", "c3", 100),),
)


def test_first_meetings_count_each_companys_first_with_a_new_lead() -> None:
    found = card(FIRST_MEETINGS, FIRST)
    assert (found.value, found.value_text) == (D(3), "3")  # m1, m6b, m8
    assert found.change == D(1)  # m2 and m4a in the 30 days before
    assert found.change_line == "Up 1 on the 30 days before"
    assert trend(found) == [D(1), D(1), D(2), D(2), D(2), D(2), D(1), D(3)]
    assert [point.day.isoformat() for point in found.trend][::7] == ["2026-10-14", "2026-12-02"]
    assert (found.target, found.target_line) == (D(8), "Target 8: 4 a rep a month, 2 reps")
    assert (found.status, found.status_word, found.amber) == ("behind", "Behind", True)
    assert found.note == "Plus 1 booked for the weeks ahead."
    assert (found.name, found.meaning, found.period) == (
        "First meetings booked",
        "First meetings with new leads",
        "Last 30 days",
    )


def test_first_meetings_for_just_me_count_my_own_against_my_own_target() -> None:
    mine = card(FIRST_MEETINGS, FIRST, me_who(JO))
    assert mine.value == D(1)  # m1: m6b and m8 are Sam's
    assert (mine.target, mine.target_line) == (D(4), "Target 4 a month")
    assert mine.status == "behind"
    on_track = card(FIRST_MEETINGS, FIRST, me_who(SAM), bd_target_first_meetings=2)
    assert (on_track.value, on_track.status) == (D(2), "on_track")


def test_a_blank_target_shows_no_target_line_and_no_status() -> None:
    found = card(FIRST_MEETINGS, FIRST, bd_target_first_meetings=None)
    assert (found.target, found.target_line) == (None, None)
    assert (found.status, found.status_word, found.amber) == (None, None, False)
    assert found.value == D(3)  # the number itself still shows


def test_a_per_rep_target_with_no_reps_has_no_line() -> None:
    nobody = facts(team_owners=None)  # everyone counts, and nobody was active
    found = card(FIRST_MEETINGS, nobody)
    assert (found.target, found.target_line, found.status) == (None, None, None)


# --- Calls made --------------------------------------------------------------------------------

CALLS = facts(
    calls=(
        call("c1", JO, 1),
        call("c2", SAM, 3),
        call("c9", KIM, 2),  # Kim isn't in the BD team
        call("c11", JO, 2, source="contour"),  # logged in Contour only
        call("c1", JO, 10),
        call("c10", JO, 12),
        call(None, SAM, 30),  # a call with no company still counts
    ),
)


def test_calls_made_count_hubspots_and_contours_calls_in_the_last_7_days() -> None:
    found = card(CALLS_MADE, CALLS)
    assert found.value == D(3)
    assert (found.change, found.change_line) == (D(1), "Up 1 on the 7 days before")
    assert trend(found) == [D(0), D(0), D(0), D(1), D(0), D(0), D(2), D(3)]
    assert (found.target, found.target_line) == (D(28), "Target 28: 14 a rep a week, 2 reps")
    assert found.status == "behind"
    assert found.note is None
    mine = card(CALLS_MADE, CALLS, me_who(JO))
    assert (mine.value, mine.target_line) == (D(2), "Target 14 a week")
    assert card(CALLS_MADE, CALLS, me_who(JO), bd_target_calls=2).status == "on_track"
    assert card(CALLS_MADE, CALLS, me_who(JO), bd_target_calls=None).target_line is None


def test_calls_made_say_so_when_our_hubspot_copy_has_no_calls_of_its_own() -> None:
    thin = facts(calls=CALLS.calls, calls_thin=True)
    assert card(CALLS_MADE, thin).note == CALLS_THIN_NOTE


# --- The call to meeting rate --------------------------------------------------------------------

RATE = facts(
    calls=(
        call("a1", JO, 20),
        call("a2", SAM, 15),
        call("a3", JO, 12),
        call("a4", JO, 8),  # met before this call: not a lead to book
        call("a5", SAM, 6),  # had a deal before: not a lead
        call("a6", JO, 5),
        call("a7", SAM, 4),
        call("a8", JO, 3),
        call("a9", KIM, 2),  # Kim isn't in the BD team
        call("a10", JO, 40),
        call("a10", JO, 1),
    ),
    meetings=(
        meeting("ma1", "a1", JO, -10),
        meeting("ma2", "a2", SAM, 5),  # booked for the days ahead
        meeting("ma4", "a4", JO, -25),
        meeting("ma7", "a7", SAM, -2, cancelled=True),
        meeting("ma8", "a8", JO, 1),
    ),
    deals=(deal("da5", "a5", 40),),
)


def test_the_call_to_meeting_rate_is_the_share_of_leads_called_that_booked() -> None:
    found = card(CALL_TO_MEETING, RATE)
    assert (found.value, found.value_text) == (D("42.9"), "43%")  # 3 of a1 a2 a3 a6 a7 a8 a10
    assert found.change_line == "Up 43 points on the 30 days before"  # 0 of a10's call then
    assert trend(found) == [None, None, D(0), D(0), D(0), D("66.7"), D("66.7"), D("42.9")]
    assert (found.target, found.target_line) == (D(40), "Target 40%")
    assert found.status == "on_track"
    assert found.note == "3 of 7 leads called booked a meeting."
    assert card(CALL_TO_MEETING, RATE, bd_target_call_to_meeting_pct=50).status == "watch"
    assert card(CALL_TO_MEETING, RATE, bd_target_call_to_meeting_pct=60).status == "behind"


def test_a_rate_with_too_few_leads_called_says_so_and_has_no_status() -> None:
    mine = card(CALL_TO_MEETING, RATE, me_who(SAM))  # a2 and a7 (a5 had a deal)
    assert (mine.value, mine.status) == (D(50), None)
    assert mine.note == "Too few leads called to judge yet: 2."
    nobody = card(CALL_TO_MEETING, facts())
    assert (nobody.value, nobody.value_text, nobody.status) == (None, "None yet", None)
    assert nobody.note == "No leads called in the last 30 days."
    assert nobody.change is None and nobody.change_line is None


# --- Waiting for a follow-up -------------------------------------------------------------------

WAIT = facts(
    calls=(
        call("w1", JO, 5),
        call("w2", SAM, 1),  # too recent to wait
        call("w3", JO, 10),  # a meeting is booked since
        call("w4", JO, 40),  # gone cold
        call("w5", KIM, 8),  # Kim isn't in the BD team
        call("w6", JO, 20),
        call("w6", SAM, 6),
        call("w7", JO, 12),  # a deal was opened since
        call("w8", JO, 3),  # its meeting was before the call
    ),
    meetings=(meeting("mw3", "w3", JO, 3), meeting("mw8", "w8", JO, -20)),
    deals=(deal("dw7", "w7", 3),),
)


def test_waiting_counts_leads_called_with_no_meeting_since_and_needs_you() -> None:
    found = evaluate(WAITING, BdIndex(WAIT), team_who(WAIT), NOW, settings())
    assert found.card.value == D(3)
    assert found.measure.items == ("w6", "w1", "w8")  # the oldest call first
    assert (found.card.change, found.card.change_line) == (D(1), "Up 1 on a week ago")
    assert trend(found.card) == [D(0), D(0), D(1), D(1), D(1), D(2), D(2), D(3)]
    assert (found.card.status, found.card.status_word) == ("needs_you", "Needs you")
    assert found.card.amber is True
    assert (found.card.target, found.card.target_line) == (D(0), "Target: none")
    assert found.card.period is None  # how things stand now
    nothing = card(WAITING, facts())
    assert (nothing.value, nothing.status, nothing.amber) == (D(0), "on_track", False)


# --- The answer line ---------------------------------------------------------------------------


def test_the_verdict_comes_from_the_headline_and_the_other_kpis() -> None:
    assert verdict_of("on_track") == "On track"
    assert verdict_of("on_track", others_amber=True) == "Mostly"
    assert verdict_of("watch") == "Mostly"
    assert verdict_of("behind") == "Not yet"
    assert verdict_of("behind", likely=True) == "Probably"  # Sales: the forecast still reaches it
    assert verdict_of("watch", likely=True) == "Probably"
    assert verdict_of(None) is None  # a blank target: no verdict


def test_the_answer_line_is_the_verdict_then_each_sentence() -> None:
    said = answer_of("Not yet", ["12 of 16 first meetings booked.", None, "Leads stall."])
    assert (said.verdict, said.line) == (
        "Not yet",
        "Not yet. 12 of 16 first meetings booked. Leads stall.",
    )
    plain = answer_of(None, ["3 first meetings booked in the last 30 days."])
    assert plain.line == "3 first meetings booked in the last 30 days."


# --- The words ---------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("value", "text"),
    [
        # The website's own cases (`lib/money.test.ts`, compact, AUD, no cents), word for word.
        (D("9800"), "A$9,800"),
        (D("9999.4"), "A$9,999"),
        (D("0"), "A$0"),
        (D("10000"), "A$10K"),
        (D("12345"), "A$12.3K"),
        (D("45500"), "A$45.5K"),
        (D("850000"), "A$850K"),
        (D("1010000"), "A$1.01M"),
        (D("1500000.00"), "A$1.5M"),
        (D("12345678"), "A$12.3M"),
        (D("150000000"), "A$150M"),
        (D("2400000000"), "A$2.4B"),
        (D("1005000"), "A$1.01M"),
        (D("1004999.99"), "A$1M"),
        (D("99950"), "A$100K"),
        (D("999600"), "A$1M"),
        (D("999499"), "A$999K"),
        (D("-1500000"), "-A$1.5M"),
        # And the edges between the two ways of writing it.
        (D("1010869.57"), "A$1.01M"),  # the plan's pace: $1.5M, 62 of 92 days gone
        (D("9999.5"), "A$10,000"),  # under 10,000 before rounding: in full, as the website
        (D("-0.4"), "A$0"),  # no minus on nothing
        (D("-25000"), "-A$25K"),
        (D("1000000"), "A$1M"),
    ],
)
def test_money_reads_as_the_website_writes_it(value: D, text: str) -> None:
    assert money_text(value) == text


def test_numbers_and_changes_read_plainly() -> None:
    assert (count_text(D(1204)), count_text(D("0.9")), percent_text(D("42.9"))) == (
        "1,204",
        "0.9",
        "43%",
    )
    assert change_line("count", D(-2), "the 7 days before") == "Down 2 on the 7 days before"
    assert change_line("count", D(0), "a week ago") == "Same as a week ago"
    assert (
        change_line("percent", D("1.2"), "the 30 days before") == "Up 1 point on the 30 days before"
    )
    assert change_line("percent", D("0.3"), "the 30 days before") == "Same as the 30 days before"
    assert change_line("aud", D("120000"), "last quarter") == "Up A$120K on last quarter"
    assert change_line("count", None, "a week ago") is None


def test_a_meeting_day_reads_from_today() -> None:
    assert on_day(ahead(0), NOW) == "today"
    assert on_day(ahead(1), NOW) == "tomorrow"
    assert on_day(ago(1), NOW) == "yesterday"
    assert on_day(ahead(7), NOW) == "on Wed 9 Dec"


def test_a_measure_holds_what_it_rests_on() -> None:
    assert Measure(D(1)).items == () and Measure(D(1)).ahead == 0


# --- Nudges (PLAN-V31 T4-4, choice 31) -----------------------------------------------------------


def kpi_card(
    key: str,
    status: Status | None,
    value: D | None,
    target: D | None,
    *,
    pace: D | None = None,
    unit: Unit = "count",
) -> KpiOut:
    return KpiOut(
        key=key,
        name=key,
        meaning="A made-up KPI",
        period=None,
        unit=unit,
        value=value,
        value_text="-",
        target=target,
        target_line=None,
        pace=pace,
        pace_line=None,
        change=None,
        change_line=None,
        trend=[],
        status=status,
        status_word=None,
        amber=status in ("behind", "needs_you"),
        note=None,
        headline=False,
    )


def lit(cards: list[KpiOut]) -> list[str]:
    return [card.key for card in light(cards) if card.lit]


def test_the_lit_number_is_the_furthest_behind_as_a_share_of_its_target() -> None:
    cards = [
        kpi_card("meetings", "behind", D(2), D(8)),  # 6 short of 8: 0.75
        kpi_card("calls", "behind", D(1), D(28)),  # 27 short of 28: 0.96
        kpi_card("rate", "behind", D(20), D(40), unit="percent"),  # 0.5
        kpi_card("waiting", "needs_you", D(9), D(0)),  # no target: no gap to measure
    ]
    assert [shortfall(card) for card in cards] == [D("0.75"), D(27) / D(28), D("0.5"), None]
    assert lit(cards) == ["calls"]
    assert [card.lit for card in light(cards)] == [False, True, False, False]  # exactly one


def test_the_pace_is_the_reference_when_time_matters() -> None:
    won = kpi_card("won", "watch", D(900_000), D(1_500_000), pace=D("1010869.57"), unit="aud")
    gap = shortfall(won)
    assert gap is not None and gap.quantize(D("0.01")) == D("0.11")  # not 0.4 against the target
    rate = kpi_card("rate", "watch", D(36), D(40), unit="percent")  # 0.1
    assert lit([rate, won]) == ["won"]


def test_none_is_lit_when_all_are_on_track_or_none_has_a_target() -> None:
    calm = [
        kpi_card("meetings", "on_track", D(9), D(8)),
        kpi_card("calls", None, D(3), None),  # no target
        kpi_card("rate", None, D(10), D(40), unit="percent"),  # too few to judge
        kpi_card("waiting", "needs_you", D(2), D(0)),  # its Needs you shows it
    ]
    assert lit(calm) == [] and light([]) == []
    stale = [calm[0].model_copy(update={"lit": True})]
    assert [card.lit for card in light(stale)] == [False]  # a page is lit afresh


def test_a_tie_lights_the_first_in_the_cards_order() -> None:
    cards = [
        kpi_card("calls", "behind", D(0), D(28)),  # 1
        kpi_card("meetings", "behind", D(0), D(8)),  # 1
        kpi_card("odd", "behind", D(-5), D(8)),  # capped at 1
    ]
    assert lit(cards) == ["calls"]


def test_the_to_go_line_is_for_a_count_or_money_short_of_its_target() -> None:
    assert to_go_line(FIRST_MEETINGS, D(2), D(8)) == "6 to go"
    assert to_go_line(WON_QUARTER, D(900_000), D(1_500_000)) == "A$600K to go"  # not the pace
    assert to_go_line(FIRST_MEETINGS, D(8), D(8)) is None  # hit
    assert to_go_line(FIRST_MEETINGS, D(2), None) is None  # no target
    assert to_go_line(CALL_TO_MEETING, D(20), D(40)) is None  # a rate doesn't add up
    assert to_go_line(PIPELINE_COVER, D("0.5"), D(1)) is None  # nor does a ratio
    assert to_go_line(WAITING, D(3), D(0)) is None  # a problem count


def test_target_hit_is_a_count_or_money_at_its_target_and_on_track() -> None:
    assert target_hit(FIRST_MEETINGS, "on_track", D(8), D(8))
    assert target_hit(WON_QUARTER, "on_track", D(1_600_000), D(1_500_000))
    assert not target_hit(WON_QUARTER, "on_track", D(900_000), D(1_500_000))  # on pace only
    assert not target_hit(FIRST_MEETINGS, "on_track", D(0), D(0))  # nothing to reach
    assert not target_hit(FIRST_MEETINGS, None, D(8), None)
    assert not target_hit(CALL_TO_MEETING, "on_track", D(60), D(40))  # its On track says it
    assert not target_hit(WAITING, "on_track", D(0), D(0))
