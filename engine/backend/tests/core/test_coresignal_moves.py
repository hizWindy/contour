"""What changed between two Core Signal reads (PLAN-V30 T2-3 and T2-5): the big moves that make
"Jump on this now". Pure code, so every test is fast. Made-up companies and titles only.
"""

from datetime import date
from decimal import Decimal

import pytest

from core.coresignal.moves import (
    JUMP_MIN_PEOPLE,
    JUMP_PER_CENT,
    MOVE_KINDS,
    RECENT_DAYS,
    has_details,
    headline,
    is_senior_title,
    leader_role,
    moves_between,
)
from core.coresignal.record import FundingRound, GrowthRecord, LeaderMove, Office

OCT = date(2026, 11, 3)  # the older read's day
DEC = date(2026, 12, 2)  # the newer read's day
SYDNEY = Office(city="Sydney", state="New South Wales", country="Australia", hq=True)
MELBOURNE = Office(city="Melbourne", state="Victoria", country="Australia", hq=False)
BRISBANE = Office(city="Brisbane", state="Queensland", country="Australia", hq=False)
LONDON = Office(city="London", state=None, country="United Kingdom", hq=False)


def read(**values: object) -> GrowthRecord:
    """Sample Scaling Pty Ltd as one read saw it: an id (so its lists count), 200 staff and an
    office in Sydney, unless changed."""
    base: dict[str, object] = {
        "name": "Sample Scaling Pty Ltd",
        "website": "samplescaling.com.au",
        "coresignal_id": 4401,
        "headcount_now": 200,
        "offices": (SYDNEY,),
    }
    return GrowthRecord.model_validate({**base, **values})


def kinds(older: GrowthRecord | None, newer: GrowthRecord) -> list[str]:
    return [move.kind for move in moves_between(older, newer, newer_read_on=DEC)]


# --- No moves -------------------------------------------------------------------------------------


def test_no_older_read_means_no_moves() -> None:
    newer = read(
        headcount_now=400,
        leaders_joined=(LeaderMove(title="Chief Operating Officer", on=date(2026, 11, 20)),),
        offices=(SYDNEY, BRISBANE),
    )
    assert moves_between(None, newer) == ()
    assert headline(moves_between(None, newer)) is None


def test_the_same_read_twice_has_no_moves() -> None:
    same = read(
        leaders_joined=(LeaderMove(title="Chief Operating Officer", on=date(2026, 9, 1)),),
        funding=(
            FundingRound(
                kind="Series B", announced_on=date(2026, 8, 1), amount=None, currency=None
            ),
        ),
        offices=(SYDNEY, MELBOURNE),
    )
    assert moves_between(same, same, newer_read_on=DEC) == ()


# --- A headcount jump -----------------------------------------------------------------------------


def test_a_jump_of_15_per_cent_is_a_move_and_just_under_is_not() -> None:
    older = read(headcount_now=200)
    (jump,) = moves_between(older, read(headcount_now=230), older_read_on=OCT, newer_read_on=DEC)
    assert JUMP_PER_CENT == 15
    assert jump.kind == "headcount_jump"
    assert (jump.before, jump.after, jump.change_pct, jump.scope) == (200, 230, 15.0, "all")
    assert jump.words == "Jump on this now: staff up 15% since 3 Nov (200 to 230)"
    assert jump.on == DEC
    assert kinds(older, read(headcount_now=229)) == []  # 14.5%


def test_a_jump_of_a_few_people_is_not_a_move() -> None:
    """6 to 7 is 17% more, but one person on a professional network isn't a move."""
    assert JUMP_MIN_PEOPLE == 5
    assert kinds(read(headcount_now=6), read(headcount_now=7)) == []
    assert kinds(read(headcount_now=20), read(headcount_now=24)) == []  # 20%, 4 people
    assert kinds(read(headcount_now=20), read(headcount_now=25)) == ["headcount_jump"]


def test_a_fall_or_no_count_is_not_a_jump() -> None:
    assert kinds(read(headcount_now=300), read(headcount_now=200)) == []
    assert kinds(read(headcount_now=None), read(headcount_now=400)) == []
    assert kinds(read(headcount_now=200), read(headcount_now=None)) == []
    assert kinds(read(headcount_now=0), read(headcount_now=50)) == []


def test_the_count_in_australia_decides_when_both_reads_have_it() -> None:
    """Growth overseas doesn't need an office here: 1,000 to 1,300 staff, but 100 to 104 in
    Australia, is no jump. The words say whose count it was."""
    older = read(headcount_now=1000, headcount_au=100, au_scope="australia")
    flat_here = read(headcount_now=1300, headcount_au=104, au_scope="australia")
    assert kinds(older, flat_here) == []

    (jump,) = moves_between(older, read(headcount_now=1000, headcount_au=120, au_scope="australia"))
    assert jump.scope == "australia"
    assert (
        jump.words == "Jump on this now: staff in Australia up 20% since the last read (100 to 120)"
    )

    region = read(headcount_now=900, headcount_au=50, au_scope="australia_new_zealand")
    (jump,) = moves_between(
        region, read(headcount_now=900, headcount_au=60, au_scope="australia_new_zealand")
    )
    assert "staff in Australia and New Zealand up 20%" in jump.words


def test_counts_in_two_scopes_fall_back_to_the_whole_headcount() -> None:
    older = read(headcount_now=200, headcount_au=50, au_scope="australia_new_zealand")
    newer = read(headcount_now=240, headcount_au=40, au_scope="australia")
    (jump,) = moves_between(older, newer)
    assert (jump.scope, jump.before, jump.after) == ("all", 200, 240)


# --- A new senior leader --------------------------------------------------------------------------


def test_a_new_coo_is_a_move_with_its_day() -> None:
    older = read(leaders_joined=(LeaderMove(title="Head of Sales", on=date(2026, 6, 1)),))
    arrived = LeaderMove(title="Chief Operating Officer", on=date(2026, 11, 20))
    newer = read(leaders_joined=(arrived, *older.leaders_joined))
    (move,) = moves_between(older, newer, newer_read_on=DEC)
    assert move.kind == "new_leader"
    assert move.words == "Jump on this now: a new COO"
    assert (move.role, move.title, move.on) == (
        "COO",
        "Chief Operating Officer",
        date(2026, 11, 20),
    )


def test_a_leader_the_older_read_listed_is_not_new() -> None:
    known = LeaderMove(title="Chief Financial Officer", on=date(2026, 10, 1))
    older = read(leaders_joined=(known,))
    assert kinds(older, read(leaders_joined=(known,))) == []
    # The day filled in later is still the same arrival.
    undated = read(leaders_joined=(LeaderMove(title="chief financial officer", on=None),))
    assert kinds(undated, read(leaders_joined=(known,))) == []
    # A second CFO, years after the first, is new.
    first = read(leaders_joined=(LeaderMove(title="CFO", on=date(2023, 2, 1)),))
    again = read(leaders_joined=(LeaderMove(title="CFO", on=date(2026, 11, 2)),))
    assert kinds(first, again) == ["new_leader"]


def test_a_title_that_isnt_senior_or_an_old_arrival_is_not_a_move() -> None:
    older = read()
    juniors = read(
        leaders_joined=(
            LeaderMove(title="Executive Assistant to the CEO", on=date(2026, 11, 1)),
            LeaderMove(title="Chief Technology Officer", on=date(2026, 11, 1)),
        )
    )
    assert kinds(older, juniors) == []
    long_ago = DEC.replace(year=2025)
    old = read(leaders_joined=(LeaderMove(title="CEO", on=long_ago),))
    assert (DEC - long_ago).days > RECENT_DAYS
    assert kinds(older, old) == []
    # An arrival with no day is new to us, so it counts.
    assert kinds(older, read(leaders_joined=(LeaderMove(title="CEO", on=None),))) == ["new_leader"]


def test_an_older_read_without_details_compares_no_lists() -> None:
    """A read that fell back to PLAN-V29's fields lists no leaders, offices or rounds: what the
    next read lists isn't news. The headcount still compares."""
    bare = GrowthRecord(name="Sample Scaling Pty Ltd", headcount_now=200)
    assert not has_details(bare)
    newer = read(
        headcount_now=240,
        leaders_joined=(LeaderMove(title="CEO", on=date(2026, 11, 20)),),
        offices=(SYDNEY, BRISBANE),
        funding=(
            FundingRound(kind="Seed", announced_on=date(2026, 11, 1), amount=None, currency=None),
        ),
    )
    assert has_details(newer)
    assert kinds(bare, newer) == ["headcount_jump"]


@pytest.mark.parametrize(
    ("title", "role"),
    [
        ("Chief Executive Officer", "CEO"),
        ("Co-Founder & CEO", "CEO"),
        ("Interim CEO, Australia & New Zealand", "CEO"),
        ("Managing Director", "managing director"),
        ("Chief Operating Officer", "COO"),
        ("COO", "COO"),
        ("Chief Financial Officer", "CFO"),
        ("Finance Director", "CFO"),
        ("CHRO", "head of HR"),
        ("Chief People Officer", "head of people"),
        ("Head of People & Culture", "head of people"),
        ("General Manager, People and Culture", "head of people"),
        ("HR Director", "head of HR"),
        ("Director of Human Resources", "head of HR"),
        ("Head of Property", "head of property"),
        ("VP Real Estate", "head of property"),
        ("Head of Workplace Experience", "head of workplace"),
        ("Facilities Director", "head of facilities"),
    ],
)
def test_senior_titles(title: str, role: str) -> None:
    assert leader_role(title) == role
    assert is_senior_title(title)


@pytest.mark.parametrize(
    "title",
    [
        None,
        "",
        "Executive Assistant to the CEO",
        "EA to the COO",
        "Deputy CFO",
        "Former CEO",
        "Chief of Staff",
        "Office of the CEO",
        "Chief Technology Officer",
        "Head of Sales",
        "Property Manager",
        "Facilities Coordinator",
        "HR Business Partner",
        "People Analyst",
        "Cooper Technician",
        "Non-Executive Director",
    ],
)
def test_titles_that_are_not_senior_leaders(title: str | None) -> None:
    assert leader_role(title) is None
    assert not is_senior_title(title)


# --- A new office ---------------------------------------------------------------------------------


def test_a_new_city_in_australia_is_a_move() -> None:
    older = read(offices=(SYDNEY, MELBOURNE))
    (move,) = moves_between(older, read(offices=(SYDNEY, MELBOURNE, BRISBANE)))
    assert move.kind == "new_office"
    assert move.words == "Jump on this now: a new office in Brisbane"
    assert (move.place, move.on) == ("Brisbane", None)


def test_an_office_overseas_or_already_known_is_not_a_move() -> None:
    older = read(offices=(SYDNEY, MELBOURNE))
    assert kinds(older, read(offices=(SYDNEY, MELBOURNE, LONDON))) == []
    sydney_again = Office(city="sydney ", state=None, country="Australia", hq=False)
    assert kinds(older, read(offices=(sydney_again, MELBOURNE))) == []
    # The head office's city counts as known, listed as an office or not.
    hq_only = read(offices=(MELBOURNE,), hq_city="Sydney")
    assert kinds(hq_only, read(offices=(MELBOURNE, SYDNEY))) == []
    # An office with no country given counts.
    perth = Office(city="Perth", state=None, country=None, hq=False)
    assert kinds(older, read(offices=(SYDNEY, MELBOURNE, perth))) == ["new_office"]


def test_offices_listed_for_the_first_time_are_not_a_move() -> None:
    assert kinds(read(offices=()), read(offices=(SYDNEY, BRISBANE))) == []


# --- A capital raise ------------------------------------------------------------------------------


def test_a_new_round_is_a_capital_raise() -> None:
    older = read(
        funding=(
            FundingRound(kind="Seed", announced_on=date(2024, 5, 1), amount=None, currency=None),
        )
    )
    series_b = FundingRound(
        kind="Series B", announced_on=date(2026, 11, 12), amount=Decimal(20_000_000), currency="USD"
    )
    newer = read(funding=(series_b, *older.funding))
    (move,) = moves_between(older, newer, newer_read_on=DEC)
    assert move.kind == "capital_raise"
    assert move.words == "Jump on this now: a capital raise (Series B, US$20M)"
    assert (move.round_kind, move.amount, move.currency, move.on) == (
        "Series B",
        Decimal(20_000_000),
        "USD",
        date(2026, 11, 12),
    )


def test_a_known_old_or_undated_round_is_not_a_move() -> None:
    known = FundingRound(kind=None, announced_on=date(2026, 11, 12), amount=None, currency=None)
    filled = FundingRound(
        kind="Series A", announced_on=date(2026, 11, 12), amount=Decimal("5500000"), currency="AUD"
    )
    assert kinds(read(funding=(known,)), read(funding=(filled,))) == []
    old = FundingRound(kind="Series A", announced_on=date(2025, 1, 10), amount=None, currency=None)
    assert kinds(read(), read(funding=(old,))) == []
    undated = FundingRound(kind="Series C", announced_on=None, amount=None, currency=None)
    assert kinds(read(), read(funding=(undated,))) == []


def test_a_raise_says_its_amount_plainly() -> None:
    def words(amount: str | None, currency: str | None) -> str:
        raised = FundingRound(
            kind=None,
            announced_on=date(2026, 11, 1),
            amount=None if amount is None else Decimal(amount),
            currency=currency,
        )
        (move,) = moves_between(read(), read(funding=(raised,)))
        return move.words

    assert words("5500000", "AUD") == "Jump on this now: a capital raise (A$5.5M)"
    assert words("750000", "NZD") == "Jump on this now: a capital raise (NZD 750K)"
    assert words("1200000000", None) == "Jump on this now: a capital raise (1.2B)"
    assert words(None, None) == "Jump on this now: a capital raise"


# --- Many moves at once ---------------------------------------------------------------------------


def test_moves_come_in_a_fixed_order_and_the_headline_is_the_first() -> None:
    older = read(headcount_now=200, offices=(SYDNEY,))
    newer = read(
        headcount_now=260,
        offices=(SYDNEY, BRISBANE),
        leaders_joined=(LeaderMove(title="Head of Property", on=date(2026, 11, 25)),),
        funding=(
            FundingRound(
                kind="Series A", announced_on=date(2026, 11, 2), amount=None, currency=None
            ),
        ),
    )
    moves = moves_between(older, newer, newer_read_on=DEC)
    assert [move.kind for move in moves] == list(MOVE_KINDS)
    assert headline(moves) == "Jump on this now: staff up 30% since the last read (200 to 260)"
    for move in moves:
        assert move.words.startswith("Jump on this now: ")
    # A move round-trips through JSON, as it is saved.
    assert [type(move).model_validate_json(move.model_dump_json()) for move in moves] == list(moves)
