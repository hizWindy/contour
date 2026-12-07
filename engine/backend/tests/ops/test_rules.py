"""PLAN-V35 choice 28: on time, late and over budget, as plain rules. Every case is worked by
hand. Made-up names only."""

from datetime import UTC, date, datetime

import pytest

from apps.ops.jobs import (
    change_line,
    handed_over_for,
    money,
    percent_for,
    short_day,
    week_day,
)
from apps.ops.rules import (
    budget_with_variations,
    days_late,
    handover_day,
    has_budget,
    is_late,
    is_over_budget,
    stage_label,
    today_of,
)

TODAY = date(2026, 12, 7)
AGREED = date(2026, 12, 18)


@pytest.mark.parametrize(
    ("stage", "agreed", "expected", "late", "days"),
    [
        # On time: expected on or before the agreed date, and that date hasn't passed.
        ("on_site", AGREED, date(2026, 12, 18), False, 0),
        ("on_site", AGREED, date(2026, 12, 10), False, 0),
        ("on_site", AGREED, None, False, 0),
        # Late: expected after the agreed date.
        ("on_site", AGREED, date(2026, 12, 23), True, 5),
        # Late: the agreed date has passed, whatever the expected date says.
        ("handover", date(2026, 12, 4), date(2026, 12, 4), True, 3),
        ("handover", date(2026, 12, 4), None, True, 3),
        # Both: counted to the later of the expected date and today.
        ("ordering", date(2026, 12, 1), date(2026, 12, 3), True, 6),
        ("ordering", date(2026, 12, 1), date(2026, 12, 20), True, 19),
        # The agreed date is today: not passed yet.
        ("on_site", TODAY, None, False, 0),
        # No agreed date: nothing to be late against.
        ("on_site", None, date(2026, 11, 1), False, 0),
        ("on_site", None, None, False, 0),
        # Done: never late, even when it was.
        ("done", date(2026, 11, 1), date(2026, 11, 20), False, 0),
    ],
)
def test_late_follows_choice_28(
    stage: str, agreed: date | None, expected: date | None, late: bool, days: int
) -> None:
    assert is_late(stage, agreed, expected, TODAY) is late
    assert days_late(stage, agreed, expected, TODAY) == days


@pytest.mark.parametrize(
    ("budget", "approved", "spent", "over"),
    [
        (100_000_00, 0, 100_000_00, False),  # spent it all: not over
        (100_000_00, 0, 100_000_01, True),  # one cent more: over
        (100_000_00, 5_000_00, 104_000_00, False),  # an approved variation lifts the budget
        (100_000_00, 5_000_00, 105_000_01, True),
        (100_000_00, -5_000_00, 96_000_00, True),  # an approved credit lowers it
        (None, 0, 50_000_00, False),  # no budget yet: never over
        (0, 0, 1, False),  # a budget of A$0 is no budget: never over
        (0, 5_000_00, 9_000_00, False),  # and an approved variation doesn't make one
    ],
)
def test_over_budget_is_spent_past_the_budget_with_approved_variations(
    budget: int | None, approved: int, spent: int, over: bool
) -> None:
    assert is_over_budget(budget, approved, spent) is over


def test_the_budget_with_variations_and_the_handover_day() -> None:
    assert budget_with_variations(100, 20) == 120
    assert budget_with_variations(None, 20) is None
    assert budget_with_variations(0, 20) is None  # A$0 is no budget, as none is
    assert [has_budget(cents) for cents in (None, 0, 1)] == [False, False, True]
    handed, expected, agreed = date(2026, 12, 2), date(2026, 12, 5), date(2026, 12, 1)
    assert handover_day(handed, expected, agreed) == handed
    assert handover_day(None, expected, agreed) == expected
    assert handover_day(None, None, agreed) == agreed
    assert handover_day(None, None, None) is None


def test_today_is_the_melbourne_day() -> None:
    # 2 pm UTC on the 6th is 1 am on the 7th in Melbourne (summer time).
    assert today_of(datetime(2026, 12, 6, 14, 0, tzinfo=UTC)) == date(2026, 12, 7)
    assert today_of(datetime(2026, 12, 6, 12, 0, tzinfo=UTC)) == date(2026, 12, 6)


def test_a_job_that_starts_out_done_takes_its_handover_date_never_after_today() -> None:
    assert handed_over_for("done", (date(2026, 11, 20), date(2026, 11, 1)), TODAY) == date(
        2026, 11, 20
    )
    assert handed_over_for("done", (None, date(2027, 1, 9)), TODAY) == TODAY
    # With no handover date, today is the day: a Done job always has one, as a stage move gives.
    assert handed_over_for("done", (None, None), TODAY) == TODAY
    # A Done row of the old tool's file with no date keeps none: it wasn't handed over today.
    assert handed_over_for("done", (None, None), TODAY, or_today=False) is None
    assert handed_over_for("done", (None, date(2026, 11, 1)), TODAY, or_today=False) == date(
        2026, 11, 1
    )
    assert handed_over_for("on_site", (date(2026, 11, 20), None), TODAY) is None


def test_a_job_that_starts_out_done_is_fully_done() -> None:
    assert percent_for("done", 0) == 100
    assert percent_for("done", 40) == 100
    assert percent_for("on_site", 40) == 40


def test_the_words() -> None:
    assert stage_label("design_approvals") == "Design and approvals"
    assert stage_label("something else") == "something else"
    assert money(120_000_000) == "A$1,200,000"
    assert money(125_050) == "A$1,250.50"
    assert money(-50_000) == "-A$500"
    assert short_day(date(2027, 3, 5)) == "5 Mar 2027"
    assert week_day(date(2026, 12, 10)) == "Thu 10 Dec"
    assert change_line("created", None, "design_approvals") == "Added, at Design and approvals"
    assert change_line("stage", "ordering", "on_site") == "Stage: Ordering to On site"
    assert (
        change_line("agreed_handover", None, "2027-03-31") == "Agreed handover: none to 31 Mar 2027"
    )
    assert (
        change_line("expected_handover", "2027-03-31", "2027-04-14")
        == "Expected handover: 31 Mar 2027 to 14 Apr 2027"
    )
    assert change_line("budget_cents", "12000000", None) == "Budget: A$120,000 to none"
    assert change_line("manager", None, "Jo Sample") == "Project manager: nobody to Jo Sample"
    assert change_line("deleted", None, None) == "Deleted"
    assert change_line("restored", None, None) == "Brought back"
