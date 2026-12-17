"""The monthly check's rules that are code (PLAN-V38 T6-3, check_rules.py): code's two rules, what
it suggests to add and to drop, the words, and when a month is done. Pure: no database, no AI.
Today is Thursday 17 Dec 2026: this quarter is Oct to Dec, the next Jan to Mar 2027.
"""

import uuid
from datetime import date

import pytest

from apps.strategy_meeting.check_rules import (
    AiPart,
    Counts,
    Dated,
    Deal,
    DropFact,
    Judged,
    RuleKey,
    SavedCheck,
    SavedRule,
    SavedSuggestion,
    SuggestKind,
    Verdict,
    code_why,
    counts,
    drop_facts,
    judged_all,
    may_add,
    month_done,
    month_key,
    next_month,
    pick,
    rule_names,
    rules_words,
    saved_of,
    short_money,
    timing_rule,
    value_rule,
)
from apps.strategy_meeting.rules import Quarters

TODAY = date(2026, 12, 17)
QUARTERS = Quarters.of(TODAY)
MILLIONS_2 = 200_000_000  # A$2M, the rule's value


def deal(
    deal_id: str = "9",
    *,
    on_list: bool = False,
    in_copy: bool = True,
    closed: bool | None = False,
    taken_off_on: date | None = None,
    cents: int | None = 250_000_000,
    day: date | None = date(2027, 3, 1),
    kind: str = "close",
    focus: bool = False,
) -> Deal:
    return Deal(
        deal_id=deal_id,
        project_id=uuid.uuid4() if on_list else None,
        on_list=on_list,
        in_copy=in_copy,
        closed=closed,
        taken_off_on=taken_off_on,
        cents=cents,
        group="bd",
        section="bd_next",
        dated=Dated("strategy" if kind == "strategy" else "close", day, focus),
    )


def ai(
    fit: Verdict = "met", connection: Verdict = "met", growth: Verdict = "met"
) -> dict[RuleKey, Judged]:
    said: dict[RuleKey, Verdict] = {"fit": fit, "connection": connection, "growth": growth}
    return {
        rule: Judged(
            rule, verdict, "no warm connection yet" if verdict == "not_met" else None, "ai"
        )
        for rule, verdict in said.items()
    }


@pytest.mark.parametrize(
    ("cents", "words"),
    [
        (200_000_000, "A$2M"),
        (250_000_000, "A$2.5M"),
        (140_000_000, "A$1.4M"),
        (85_000_000, "A$850k"),
        (90_000, "A$900"),
        (123_456_789_00, "A$123.46M"),
    ],
)
def test_money_is_said_short(cents: int, words: str) -> None:
    assert short_money(cents) == words


def test_the_rules_are_named_in_the_sheets_order() -> None:
    assert list(rule_names(MILLIONS_2).values()) == [
        "A$2M or more",
        "a Contour-style project we can win",
        "good timing",
        "a good connection",
        "a growing business",
    ]


@pytest.mark.parametrize(
    ("cents", "verdict", "words"),
    [
        (None, "unknown", "no value in HubSpot"),
        (MILLIONS_2, "met", None),
        (199_999_999, "not_met", "under A$2M"),
    ],
)
def test_the_value_rule(cents: int | None, verdict: str, words: str | None) -> None:
    found = value_rule(cents, MILLIONS_2)
    assert (found.verdict, found.words, found.by) == (verdict, words, "code")


@pytest.mark.parametrize(
    ("dated", "verdict", "words"),
    [
        (Dated("close", None, focus=True), "unknown", "Focus follow-up, whatever its date"),
        (Dated("close", None), "unknown", "no contract date yet"),
        (Dated("strategy", None), "unknown", "no strategy date yet"),
        (Dated("close", date(2026, 12, 5)), "not_met", "the contract date passed on 5 Dec"),
        (Dated("strategy", date(2026, 4, 1)), "not_met", "the strategy date passed on 1 Apr"),
        (Dated("close", date(2027, 4, 1)), "not_met", "the contract date is after next quarter"),
        (Dated("close", TODAY), "met", None),
        (Dated("close", date(2026, 12, 31)), "met", None),
        (Dated("close", date(2027, 3, 31)), "met", None),
    ],
)
def test_the_timing_rule(dated: Dated, verdict: str, words: str | None) -> None:
    found = timing_rule(dated, QUARTERS)
    assert (found.verdict, found.words) == (verdict, words)


@pytest.mark.parametrize(
    ("found", "facts"),
    [
        (deal(on_list=False), ()),  # not on the list: nothing to drop
        (deal(on_list=True), ()),
        (deal(on_list=True, closed=True), ("closed",)),
        (deal(on_list=True, in_copy=False, closed=None), ("gone",)),
        (deal(on_list=True, cents=140_000_000), ("value",)),
        (deal(on_list=True, day=date(2026, 9, 16)), ("stale",)),  # 92 days ago
        (deal(on_list=True, day=date(2026, 9, 17)), ()),  # 91 days ago: not yet
        (deal(on_list=True, day=date(2026, 6, 1), focus=True), ()),  # Focus: whatever its date
        (
            deal(on_list=True, closed=True, cents=100_000_000, day=date(2026, 1, 5)),
            ("closed", "value", "stale"),
        ),
    ],
)
def test_what_code_sees_to_take_a_project_off(found: Deal, facts: tuple[str, ...]) -> None:
    assert drop_facts(found, MILLIONS_2, QUARTERS) == facts


@pytest.mark.parametrize(
    ("found", "added"),
    [
        (deal(), True),
        (deal(on_list=True), False),
        (deal(in_copy=False), False),
        (deal(closed=True), False),
        (deal(closed=None), False),  # a stage our copy doesn't know isn't open
        (deal(cents=None), False),
        (deal(cents=199_000_000), False),
        (deal(day=None), False),
        (deal(day=date(2027, 4, 1)), False),
        (deal(taken_off_on=date(2026, 11, 1)), False),  # taken off 46 days ago
        (deal(taken_off_on=date(2026, 9, 19)), False),  # 89 days ago: not yet
        (deal(taken_off_on=date(2026, 9, 18)), True),  # 90 days ago
    ],
)
def test_what_code_suggests_adding(found: Deal, added: bool) -> None:
    assert may_add(found, MILLIONS_2, QUARTERS) is added


def test_adds_come_biggest_first_and_drops_surest_first() -> None:
    deals = [
        deal("1", cents=210_000_000),
        deal("2", cents=900_000_000),
        deal("3", cents=500_000_000),
        deal("4", on_list=True, cents=100_000_000),  # under the value
        deal("5", on_list=True, closed=True, cents=50_000_000),  # closed
        deal("6", on_list=True, in_copy=False, closed=None, cents=None),  # gone
        deal("7", on_list=True, cents=300_000_000),  # nothing to drop it for
        deal("8", cents=50_000_000),  # under the value: not added
    ]
    picked = pick(deals, MILLIONS_2, QUARTERS, None)
    assert [(item.kind, item.deal.deal_id) for item in picked] == [
        ("add", "2"),
        ("add", "3"),
        ("add", "1"),
        ("drop", "5"),
        ("drop", "6"),
        ("drop", "4"),
    ]
    assert [item.facts for item in picked if item.kind == "drop"] == [
        ("closed", "value"),
        ("gone",),
        ("value",),
    ]
    assert [len(item.judged) for item in picked] == [5] * 6
    assert len(pick(deals, MILLIONS_2, QUARTERS, None, add_most=1, drop_most=1)) == 2


def test_ais_verdicts_take_out_an_add_and_put_in_a_drop() -> None:
    deals = [
        deal("1", cents=900_000_000),
        deal("2", cents=500_000_000),
        deal("3", on_list=True, cents=300_000_000),
        deal("4", on_list=True, cents=400_000_000),
    ]
    verdicts = {
        "1": ai(connection="not_met", growth="not_met"),  # misses 2: left out
        "2": ai(connection="not_met"),  # misses 1: it meets 4 of 5, so it stays
        "3": ai(fit="not_met", growth="not_met"),  # misses 2: suggested to drop
        "4": ai(fit="unknown", growth="unknown"),  # unknown is no miss
    }
    picked = pick(deals, MILLIONS_2, QUARTERS, verdicts)
    assert [(item.kind, item.deal.deal_id, item.facts) for item in picked] == [
        ("add", "2", ()),
        ("drop", "3", ("ai",)),
    ]
    assert [found.verdict for found in picked[0].judged] == [
        "met",
        "met",
        "met",
        "not_met",
        "met",
    ]


@pytest.mark.parametrize(
    ("verdicts", "part", "words"),
    [
        ({}, "judged", "Meets all 5 rules."),
        (
            {"connection": ("not_met", "no warm connection yet")},
            "judged",
            "Meets 4 of 5: no warm connection yet.",
        ),
        (
            {
                "value": ("not_met", "under A$2M"),
                "timing": ("not_met", "the timing is up to the landlord"),
            },
            "judged",
            "Meets 3 of 5: under A$2M, and the timing is up to the landlord.",
        ),
        (
            {
                "fit": ("unknown", None),
                "connection": ("unknown", None),
                "growth": ("unknown", None),
            },
            "off",
            "Meets both rules checked. AI checks the other 3 when it is on.",
        ),
        (
            {
                "value": ("not_met", "under A$2M"),
                "fit": ("unknown", None),
                "connection": ("unknown", None),
                "growth": ("unknown", None),
            },
            "missed",
            "Meets 1 of the 2 rules checked: under A$2M. AI didn't check the other 3 this time.",
        ),
        (
            {"growth": ("unknown", None)},
            "judged",
            "Meets all 4 rules checked. AI couldn't judge one from what we have.",
        ),
        (
            {
                "value": ("unknown", "no value in HubSpot"),
                "timing": ("unknown", "no contract date yet"),
                "fit": ("unknown", None),
                "connection": ("unknown", None),
                "growth": ("unknown", None),
            },
            "off",
            "None of the rules could be checked. Not known: no value in HubSpot, and no "
            "contract date yet. AI checks the other 3 when it is on.",
        ),
    ],
)
def test_the_rules_line(
    verdicts: dict[RuleKey, tuple[Verdict, str | None]], part: AiPart, words: str
) -> None:
    rules: tuple[RuleKey, ...] = ("value", "fit", "timing", "connection", "growth")
    judged = [
        Judged(
            rule,
            verdicts.get(rule, ("met", None))[0],
            verdicts.get(rule, ("met", None))[1],
            "code" if rule in ("value", "timing") else "ai",
        )
        for rule in rules
    ]
    assert rules_words(judged, ai=part) == words


def test_judged_all_fills_ais_rules_as_not_known() -> None:
    found = judged_all((value_rule(MILLIONS_2, MILLIONS_2),), None)
    assert [(item.rule, item.verdict, item.by) for item in found] == [
        ("value", "met", "code"),
        ("fit", "unknown", "ai"),
        ("timing", "unknown", "code"),
        ("connection", "unknown", "ai"),
        ("growth", "unknown", "ai"),
    ]
    said = judged_all((value_rule(1, MILLIONS_2),), ai(growth="not_met"))
    assert [(item.verdict, item.words) for item in said] == [
        ("not_met", "under A$2M"),
        ("met", None),
        ("unknown", None),
        ("met", None),
        ("not_met", "no warm connection yet"),
    ]


@pytest.mark.parametrize(
    ("kind", "found", "facts", "words"),
    [
        ("add", deal(), (), "Worth A$2.5M, with the contract date on 1 Mar 2027, next quarter."),
        (
            "add",
            deal(day=date(2026, 12, 22), kind="strategy"),
            (),
            "Worth A$2.5M, with the strategy date on 22 Dec, this quarter.",
        ),
        ("drop", deal(on_list=True, closed=True), ("closed",), "The deal is closed in HubSpot."),
        (
            "drop",
            deal(on_list=True, in_copy=False),
            ("gone",),
            "The deal isn't in Contour HQ's copy of HubSpot any more.",
        ),
        (
            "drop",
            deal(on_list=True, cents=140_000_000),
            ("value",),
            "Worth A$1.4M, under A$2M.",
        ),
        (
            "drop",
            deal(on_list=True, day=date(2026, 8, 3)),
            ("stale",),
            "The contract date passed on 3 Aug, more than 3 months ago.",
        ),
        ("drop", deal(on_list=True), ("ai",), "It misses 2 of the rules AI checks."),
    ],
)
def test_codes_own_reason(
    kind: SuggestKind, found: Deal, facts: tuple[DropFact, ...], words: str
) -> None:
    assert code_why(kind, found, facts, MILLIONS_2, QUARTERS) == words


def test_code_says_how_many_of_ais_rules_a_drop_misses() -> None:
    found = deal(on_list=True)
    assert code_why("drop", found, ("ai",), MILLIONS_2, QUARTERS, ai_misses=3) == (
        "It misses 3 of the rules AI checks."
    )


def saved(*kinds: tuple[SuggestKind, str]) -> SavedCheck:
    return SavedCheck(
        checked_on=TODAY,
        month="2026-12",
        ai=False,
        min_cents=MILLIONS_2,
        deals_checked=12,
        suggestions=[
            SavedSuggestion(
                deal_id=deal_id,
                kind=kind,
                group="bd",
                section="bd_next",
                rules=[SavedRule(rule="value", verdict="met", by="code")],
                code_why="Worth A$2.5M.",
            )
            for kind, deal_id in kinds
        ],
    )


def test_the_tile_counts_what_is_still_to_do() -> None:
    check = saved(("add", "14"), ("add", "17"), ("drop", "10"))
    assert counts(check, ["9", "10"]) == Counts(2, 1)
    assert counts(check, ["9", "10"]).words == "2 to add, 1 to drop"
    assert counts(check, ["10", "14"]).words == "1 to add, 1 to drop"  # 14 was added
    assert counts(check, ["14", "17"]).words == "All done"  # added both, took 10 off
    assert Counts(1, 0).words == "1 to add" and Counts(0, 2).words == "2 to drop"


def test_a_saved_check_is_read_back_and_a_broken_one_is_none() -> None:
    check = saved(("add", "14"))
    assert saved_of(check.model_dump(mode="json")) == check
    assert saved_of({}) is None
    assert saved_of(None) is None
    assert saved_of({"month": "2026-12"}) is None


@pytest.mark.parametrize(
    ("saved_month", "status", "ai_written", "ai_open", "done"),
    [
        (None, None, False, False, False),  # never checked
        ("2026-11", "ready", True, False, False),  # last month's
        ("2026-12", "failed", False, False, False),
        ("2026-12", "drafting", False, False, False),
        ("2026-12", "ready", True, True, True),
        ("2026-12", "ready", False, False, True),  # AI is off or at its limit: done for now
        ("2026-12", "ready", False, True, False),  # AI could add its part now
    ],
)
def test_when_a_month_is_done(
    saved_month: str | None, status: str | None, ai_written: bool, ai_open: bool, done: bool
) -> None:
    assert (
        month_done(
            month="2026-12",
            saved_month=saved_month,
            status=status,
            ai_written=ai_written,
            ai_open=ai_open,
        )
        is done
    )


def test_months() -> None:
    assert month_key(TODAY) == "2026-12"
    assert next_month(TODAY) == date(2027, 1, 1)
    assert next_month(date(2027, 1, 31)) == date(2027, 2, 1)
