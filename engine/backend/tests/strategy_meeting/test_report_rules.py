"""The rules the Strategy meeting report reads (PLAN-V38 T7-1 and T7-2), each with a table of
cases: a date that slipped, a project that left this quarter, each meeting's counts, the late
actions and Home's quarter total. Pure: no database. Made-up names only."""

import uuid
from datetime import date

import pytest

from apps.strategy_meeting.action_rules import Judged, Status
from apps.strategy_meeting.dashboard_facts import (
    AgreedAction,
    late_of,
    left_quarter,
    meeting_facts,
    slipped_from,
)
from apps.strategy_meeting.quarter import this_quarter_cents
from apps.strategy_meeting.rules import ChangeKind, DateKind, SectionKey
from apps.strategy_meeting.schemas import StrategyChangeOut

TODAY = date(2026, 12, 17)
DEC_12, DEC_22 = date(2026, 12, 12), date(2026, 12, 22)


def moved(kind: ChangeKind, from_on: date | None, to_on: date | None) -> StrategyChangeOut:
    return StrategyChangeOut(
        kind=kind,
        from_cents=None,
        to_cents=None,
        from_on=from_on,
        to_on=to_on,
        from_section=None,
        to_section=None,
    )


def section(from_section: SectionKey | None, to_section: SectionKey | None) -> StrategyChangeOut:
    return StrategyChangeOut(
        kind="section",
        from_cents=None,
        to_cents=None,
        from_on=None,
        to_on=None,
        from_section=from_section,
        to_section=to_section,
    )


VALUE = StrategyChangeOut(
    kind="value",
    from_cents=100,
    to_cents=200,
    from_on=None,
    to_on=None,
    from_section=None,
    to_section=None,
)


@pytest.mark.parametrize(
    ("kind", "changes", "expected"),
    [
        ("strategy", [moved("strategy_on", DEC_12, DEC_22)], DEC_12),  # later: slipped
        ("strategy", [moved("strategy_on", DEC_22, DEC_12)], None),  # earlier: didn't
        ("strategy", [moved("close_on", DEC_12, DEC_22)], None),  # not the date that places it
        ("close", [moved("close_on", DEC_12, DEC_22)], DEC_12),
        ("close", [moved("strategy_on", DEC_12, DEC_22)], None),
        ("close", [moved("close_on", None, DEC_22)], None),  # not known then
        ("close", [moved("close_on", DEC_12, None)], None),  # not known now
        ("close", [moved("close_on", DEC_12, DEC_12)], None),  # the same day
        ("close", [VALUE, section("cr_now", "cr_next")], None),  # no date change
        ("close", [VALUE, moved("close_on", DEC_12, DEC_22)], DEC_12),
        ("close", [], None),
    ],
)
def test_a_date_slipped_when_the_date_that_places_it_is_later(
    kind: DateKind, changes: list[StrategyChangeOut], expected: date | None
) -> None:
    assert slipped_from(kind, changes) == expected


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ([section("bd_now", "bd_next")], True),
        ([section("cr_now", "cr_next")], True),
        ([section("bd_now", "bd_focus")], True),  # Focus follow-up isn't in this quarter's total
        ([section("bd_next", "bd_now")], False),  # came into this quarter
        ([section("bd_now", "cr_now")], False),  # still this quarter, in the other group
        ([section("bd_focus", "bd_next")], False),
        ([section(None, "bd_next")], False),
        ([moved("new", None, None)], False),
        ([moved("close_on", DEC_12, DEC_22)], False),  # moved, but its section didn't change
        ([], False),
    ],
)
def test_a_project_left_this_quarter_when_its_section_did(
    changes: list[StrategyChangeOut], expected: bool
) -> None:
    assert left_quarter(changes) is expected


M1, M2 = uuid.uuid4(), uuid.uuid4()


def action(
    name: str,
    meeting: uuid.UUID,
    status: Status,
    due_on: date,
    done_on: date | None = None,
) -> AgreedAction:
    return AgreedAction(
        id=name,
        meeting_id=meeting,
        judged=Judged(
            meeting_on=date(2026, 12, 15) if meeting == M1 else date(2026, 12, 8),
            status=status,
            due_on=due_on,
            done_on=done_on,
        ),
        deal_name=f"{name} fit-out",
        company_name="Northwind",
        owner_name="Jo Sample",
    )


ACTIONS = [
    action("a", M1, "done", date(2026, 12, 16), date(2026, 12, 16)),  # on its day: on time
    action("b", M1, "done", date(2026, 12, 16), date(2026, 12, 17)),  # a day late
    action("c", M1, "open", date(2026, 12, 16)),  # open and past its day: counted, late
    action("d", M1, "open", TODAY),  # due today: not counted yet
    action("e", M1, "closed", date(2026, 12, 1)),  # replaced: never judged
    action("f", M2, "done", date(2026, 12, 10), date(2026, 12, 9)),
    action("g", M2, "open", date(2026, 12, 9)),
]


def test_each_meeting_counts_its_list_and_its_actions_done_on_time() -> None:
    found = meeting_facts(
        [(M1, date(2026, 12, 15)), (M2, date(2026, 12, 8))],
        {M1: (9, 7)},  # M2's copy of the list isn't there: nothing on it
        ACTIONS,
        TODAY,
    )
    assert [(fact.id, fact.meeting_on, fact.projects, fact.ready) for fact in found] == [
        (str(M1), date(2026, 12, 15), 9, 7),
        (str(M2), date(2026, 12, 8), 0, 0),
    ]
    assert [(fact.actions_on_time, fact.actions_judged) for fact in found] == [
        (1, 3),  # a, of a, b and c
        (1, 2),  # f, of f and g
    ]


def test_the_late_actions_are_the_open_ones_past_their_day_the_most_days_late_first() -> None:
    late = late_of(ACTIONS, TODAY)
    assert [(item.id, item.due_on, item.meeting_on) for item in late] == [
        ("g", date(2026, 12, 9), date(2026, 12, 8)),
        ("c", date(2026, 12, 16), date(2026, 12, 15)),
    ]
    assert (late[0].deal_name, late[0].company_name, late[0].owner_name) == (
        "g fit-out",
        "Northwind",
        "Jo Sample",
    )
    # The same day: by the project's name, then the action
    twins = [
        action("z", M1, "open", date(2026, 12, 10)),
        action("y", M1, "open", date(2026, 12, 10)),
    ]
    assert [item.id for item in late_of(twins, TODAY)] == ["y", "z"]
    assert late_of([], TODAY) == ()


@pytest.mark.parametrize(
    ("rows", "expected"),
    [
        ([], 0),
        ([("bd_now", 100_00), ("cr_now", 30_00)], 130_00),
        ([("bd_now", 100_00), ("cr_now", None)], 100_00),  # no value adds nothing
        ([("bd_next", 50_00), ("cr_next", 20_00), ("bd_focus", 70_00)], 0),
        ([("bd_now", 1), ("bd_next", 2), ("bd_focus", 4), ("cr_now", 8), ("cr_next", 16)], 9),
    ],
)
def test_homes_quarter_total_adds_up_this_quarters_two_sections(
    rows: list[tuple[SectionKey, int | None]], expected: int
) -> None:
    assert this_quarter_cents(rows) == expected
