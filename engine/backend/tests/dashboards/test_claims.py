"""PLAN-V35 T2-5: the Claims dashboard, counted from fixed sample claims worked out by hand
(`claims_samples.py` shows the working). Pure: no database.

- each KPI against its hand-worked number, with its link;
- the status of Days to repay against its goal, and the answer line;
- the two charts, and Do next;
- a card with nothing to count.

Every name is made up.
"""

from datetime import UTC, datetime, timedelta
from decimal import Decimal as D
from typing import Any

import pytest

from apps.dashboards import claims
from apps.dashboards.claims import same_point_last_month
from apps.dashboards.schemas import BarsChart, DashboardOut, KpiOut
from core.config import Settings
from tests.dashboards.claims_samples import CLAIMS, JO, NOW, PAT, SAM, claim, dec, facts, nov

OPEN = "status=sent&status=approved"


def settings(**values: Any) -> Settings:
    return Settings(_env_file=None, **values)


def board(*sample: Any, **values: Any) -> DashboardOut:
    return claims.build(facts(*sample), "team", settings(**values))


def card(found: DashboardOut, key: str) -> KpiOut:
    return next(item for item in found.kpis if item.key == key)


def bars(found: DashboardOut, key: str) -> BarsChart:
    chart = next(item for item in found.charts if item.key == key)
    assert isinstance(chart, BarsChart)
    return chart


def test_the_page_asks_its_question_and_has_the_whole_team_only() -> None:
    found = board()
    assert (found.key, found.title) == ("claims", "Claims")
    assert found.question == "Are staff paid back quickly, and is the spending within policy?"
    assert (found.scope, found.scopes) == ("team", ["team"])
    assert [item.key for item in found.kpis] == [
        "days_to_repay",
        "money_waiting",
        "paid_this_month",
        "problems_to_check",
    ]
    assert [item.headline for item in found.kpis] == [True, False, False, False]
    assert found.notices == [] and found.counted_at == NOW


# --- Each KPI against its hand-worked number ---------------------------------------------------


def test_days_to_repay_is_the_median_of_the_claims_paid_in_the_last_30_days() -> None:
    found = card(board(), "days_to_repay")
    assert (found.value, found.value_text) == (D(3), "3 days")  # 2, 2, 4 and 9
    assert (found.period, found.unit) == ("Last 30 days", "count")
    assert (found.target, found.target_line) == (D(7), "Goal: 7 days or fewer")
    assert (found.status, found.status_word, found.amber) == ("on_track", "On track", False)
    assert found.note == "From 4 claims paid."
    # The 30 days before had 6 and 10: a median of 8.
    assert (found.change, found.change_line) == (D(-5), "Down 5 on the 30 days before")
    # The trend is the same count as it stood at each week's end. A week ago (25 Nov) the claims
    # paid from 27 Oct were P2 (2 days), P5 (10) and P6 (6): a median of 6.
    assert len(found.trend) == 8
    assert (found.trend[-1].value, found.trend[-2].value) == (D(3), D(6))
    assert found.link == "/finance/approve?status=paid&paid_days=30"
    assert found.pace is None and found.to_go_line is None


def test_money_waiting_is_what_is_sent_or_approved_and_not_paid() -> None:
    found = card(board(), "money_waiting")
    assert (found.value, found.value_text) == (D("745.25"), "A$745")
    assert found.note == "5 claims: 3 to approve, 2 approved and not paid."
    assert (found.status, found.target, found.target_line) == (None, None, None)
    assert found.period is None
    # Today only: how a claim stood on an earlier day isn't kept.
    assert [point.value for point in found.trend] == [None] * 7 + [D("745.25")]
    assert (found.change, found.change_line) == (None, None)
    assert found.link == f"/finance/approve?{OPEN}"


def test_paid_this_month_is_by_the_pay_date_against_the_same_point_last_month() -> None:
    found = card(board(), "paid_this_month")
    assert (found.value, found.value_text) == (D("230.50"), "A$231")  # P3 and P4
    assert found.note == "2 claims."
    assert found.change == D("210.50")  # 1 and 2 November had P6, 20.00
    assert found.change_line == "Up A$211 on the same point last month"
    assert (found.status, found.target) == (None, None)
    assert found.link == "/finance/approve?status=paid&paid_month=2026-12"


def test_problems_to_check_counts_each_flagged_claim_once() -> None:
    found = card(board(), "problems_to_check")
    assert (found.value, found.value_text) == (D(4), "4")  # W2, W3, W4 and W5
    assert (found.status, found.status_word, found.amber) == ("needs_you", "Needs you", True)
    assert found.note == "2 no receipt, 1 over the limit, 2 waiting 8 days."
    assert found.meaning == "Not paid yet, with no receipt, over A$500, or waiting 8 days or more"
    assert found.target_line == "Target: none"
    assert found.link == f"/finance/approve?flag=any&{OPEN}"
    # The limit is a setting: at A$10,000 nothing is over it, and W2 has no other flag.
    relaxed = card(board(claim_limit_aud=D(10000)), "problems_to_check")
    assert (relaxed.value, relaxed.note) == (D(3), "2 no receipt, 2 waiting 8 days.")
    # A claim of exactly the limit isn't over it.
    exact = card(board(claim_limit_aud=D(600)), "problems_to_check")
    assert exact.value == D(3)
    strict = card(board(claim_limit_aud=D("39.99")), "problems_to_check")
    assert strict.value == D(5)  # W1 (40.00) too


def test_a_claim_sent_back_or_paid_is_no_problem_and_not_waiting() -> None:
    only = board(
        claim("B1", "sent_back", 40, 99900, "travel", dec(1), receipt=False),
        claim("P1", "paid", 40, 99900, "travel", nov(20), paid_on=dec(1), receipt=False),
    )
    assert card(only, "problems_to_check").value == D(0)
    assert card(only, "problems_to_check").status == "on_track"
    assert card(only, "money_waiting").value == D(0)
    assert card(only, "money_waiting").note == "No claim is waiting."
    assert only.do_next == []


# --- The status of Days to repay, and the answer -----------------------------------------------


def test_the_answer_says_how_fast_what_waits_and_what_to_check() -> None:
    found = board()
    assert found.answer.verdict == "Mostly"  # on track, with another KPI amber
    assert found.answer.line == (
        "Mostly. Claims paid in the last 30 days took 3 days, against a goal of 7. A$745 is "
        "waiting in 5 claims. 4 claims need a check."
    )
    assert (found.status, found.status_word, found.amber) == ("on_track", "On track", 1)


@pytest.mark.parametrize(
    ("goal", "status", "verdict"),
    [
        (7, "on_track", "Mostly"),
        (3, "on_track", "Mostly"),  # exactly the goal
        (2, "behind", "Not yet"),  # 3 days is 50% over 2
        (None, None, None),  # no goal: no status, no verdict
    ],
)
def test_days_to_repay_is_judged_against_its_goal(
    goal: int | None, status: str | None, verdict: str | None
) -> None:
    found = board(claims_days_to_repay_target=goal)
    assert card(found, "days_to_repay").status == status
    assert (found.status, found.answer.verdict) == (status, verdict)
    if goal is None:
        assert card(found, "days_to_repay").target_line is None
        assert found.answer.line.startswith("Claims paid in the last 30 days took 3 days. ")


def test_less_than_15_percent_over_the_goal_is_watch() -> None:
    slow = board(
        claim("P1", "paid", 12, 10000, "travel", nov(20), paid_on=NOW.date() - timedelta(days=4))
    )
    found = card(slow, "days_to_repay")
    assert (found.value, found.value_text) == (D(8), "8 days")  # sent 20 Nov, paid 28 Nov
    assert found.status == "watch"  # 8 against 7: 14% over
    assert slow.answer.line == (
        "Mostly. Claims paid in the last 30 days took 8 days, against a goal of 7. No claim is "
        "waiting."
    )
    assert card(board(*slow_claims(13)), "days_to_repay").status == "behind"  # 9 days


def slow_claims(sent_days_ago: int) -> list[Any]:
    paid = NOW.date() - timedelta(days=4)
    return [claim("P1", "paid", sent_days_ago, 10000, "travel", nov(20), paid_on=paid)]


def test_with_everything_in_order_the_answer_is_on_track() -> None:
    found = board(
        claim("P1", "paid", 5, 10000, "travel", nov(27), paid_on=dec(1)),
        claim("W1", "sent", 1, 4000, "travel", dec(1)),
    )
    assert found.answer.line == (
        "On track. Claims paid in the last 30 days took 4 days, against a goal of 7. A$40 is "
        "waiting in 1 claim."
    )
    assert found.amber == 0


def test_with_no_claims_there_is_nothing_to_judge() -> None:
    found = claims.build(claims.ClaimsFacts(now=NOW, claims=(), names={}), "team", settings())
    repay = card(found, "days_to_repay")
    assert (repay.value, repay.value_text, repay.status) == (None, "None yet", None)
    assert repay.note == "No claim was paid in the last 30 days."
    assert found.answer.verdict is None
    assert found.answer.line == "No claim was paid in the last 30 days. No claim is waiting."
    assert card(found, "paid_this_month").value == D(0)
    assert [bar.value for bar in bars(found, "waiting_by_age").bars] == [D(0)] * 3
    assert bars(found, "spend_by_category").bars == []
    assert (found.do_next, found.notices) == ([], [])
    off = claims.build(
        claims.ClaimsFacts(now=NOW, claims=(), names={}, counted=False), "team", settings()
    )
    assert off.notices == ["Claims aren't on here yet, so there is nothing to count."]


def test_a_claim_sent_and_paid_on_the_same_day_took_no_days() -> None:
    found = board(claim("P1", "paid", 0, 10000, "travel", dec(2), paid_on=dec(2)))
    assert card(found, "days_to_repay").value_text == "0 days"
    one = board(claim("P1", "paid", 1, 10000, "travel", dec(1), paid_on=dec(2)))
    assert card(one, "days_to_repay").value_text == "1 day"


# --- The charts --------------------------------------------------------------------------------


def test_money_waiting_by_how_long_it_has_waited() -> None:
    chart = bars(board(), "waiting_by_age")
    assert chart.title == "Money waiting, by how long"
    assert [
        (bar.key, bar.label, bar.value, bar.value_text, bar.rows_total) for bar in chart.bars
    ] == [
        ("0-2", "0 to 2 days", D("60.00"), "A$60", 2),  # W1 and W5
        ("3-7", "3 to 7 days", D("600.00"), "A$600", 1),  # W2
        ("8+", "8 days or more", D("85.25"), "A$85", 2),  # W3 and W4
    ]
    assert [bar.status for bar in chart.bars] == [None, None, "needs_you"]
    assert [bar.link for bar in chart.bars] == [
        f"/finance/approve?{OPEN}&age=0-2",
        f"/finance/approve?{OPEN}&age=3-7",
        f"/finance/approve?{OPEN}&age=8%2B",
    ]
    # The bars add up to Money waiting.
    assert sum(bar.value for bar in chart.bars) == card(board(), "money_waiting").value
    assert (chart.target, chart.more, chart.previous_label) == (None, 0, None)


def test_the_age_bars_break_at_2_and_3_and_at_7_and_8_days() -> None:
    edge = board(
        claim("A", "sent", 2, 100, "travel", dec(1)),
        claim("B", "sent", 3, 200, "travel", dec(1)),
        claim("C", "approved", 7, 400, "travel", dec(1)),
        claim("D", "sent", 8, 800, "travel", dec(1)),
    )
    chart = bars(edge, "waiting_by_age")
    assert [bar.value for bar in chart.bars] == [D("1.00"), D("6.00"), D("8.00")]


def test_spend_by_category_this_month_beside_last_month() -> None:
    chart = bars(board(), "spend_by_category")
    assert (chart.value_label, chart.previous_label) == ("December", "November")
    assert [
        (bar.key, bar.label, bar.value, bar.previous, bar.rows_total) for bar in chart.bars
    ] == [
        ("travel", "Travel and parking", D("240.00"), D("120.00"), 2),
        ("materials", "Materials and samples", D("0.00"), D("600.00"), 0),
        ("meals", "Meals and entertainment", D("0.00"), D("125.25"), 0),
        ("office", "Office supplies", D("0.00"), D("40.50"), 0),
    ]
    assert (chart.bars[0].value_text, chart.bars[0].previous_text) == ("A$240", "A$120")
    assert chart.bars[0].link == (
        "/finance/approve?category=travel&month=2026-12&status=sent&status=approved&status=paid"
    )
    # A claim sent back (B1, A$999 of travel on 1 Dec) is in neither month.
    assert chart.bars[0].value == D("240.00")


# --- Do next -----------------------------------------------------------------------------------


def test_do_next_is_the_claims_to_approve_the_longest_wait_first() -> None:
    rows = board().do_next
    assert [row.key for row in rows] == ["claim:W4", "claim:W2", "claim:W1"]  # never W3: approved
    assert [row.kind for row in rows] == ["claim"] * 3
    assert [(row.company.name, row.person_id) for row in rows] == [
        ("Sam Sample", SAM),
        ("Pat Sample", PAT),
        ("Jo Sample", JO),
    ]
    assert [row.line for row in rows] == [
        "A$10.00 for Office supplies, sent 12 days ago. No receipt, Waiting 8 days.",
        "A$600.00 for Materials and samples, sent 5 days ago. Over the limit.",
        "A$40.00 for Travel and parking, sent yesterday.",
    ]
    assert [row.company.link for row in rows] == [
        "/finance/approve?claim=W4",
        "/finance/approve?claim=W2",
        "/finance/approve?claim=W1",
    ]
    # A link, never a button: Reporting changes nothing.
    assert [row.actions for row in rows] == [[], [], []]
    assert all(row.company.hubspot_id == "" and row.owner_id is None for row in rows)


def test_do_next_has_8_rows_at_most() -> None:
    many = [claim(f"W{number}", "sent", number, 1000, "travel", dec(1)) for number in range(1, 13)]
    rows = board(*many).do_next
    assert [row.key for row in rows] == [f"claim:W{number}" for number in range(12, 4, -1)]


def test_a_person_who_left_still_has_a_row() -> None:
    import uuid

    gone = claim("W1", "sent", 1, 4000, "travel", dec(1), person=uuid.UUID(int=99))
    assert board(gone).do_next[0].company.name == "Someone who has left"


# --- The dates ---------------------------------------------------------------------------------


# --- Who gets the links --------------------------------------------------------------------------


def test_an_approver_gets_every_link_and_hint() -> None:
    found = board()
    fitted = claims.for_reader(found, opens=True)
    assert fitted is found  # nothing is taken out
    assert all(item.link is not None and claims.opens_approve(item.link) for item in fitted.kpis)
    for key in ("waiting_by_age", "spend_by_category"):
        chart = bars(fitted, key)
        assert chart.how_to_read.endswith("Click a bar to open its claims in Finance.")
        assert all(bar.link is not None for bar in chart.bars)
    assert all(row.company.link is not None for row in fitted.do_next)


def test_a_reader_who_cant_approve_gets_the_numbers_with_no_way_into_finance() -> None:
    found = board()
    before = found.model_dump(mode="json")
    fitted = claims.for_reader(found, opens=False)
    # No link on a card, a bar or a row, and no "Click ..." sentence.
    assert [item.link for item in fitted.kpis] == [None, None, None, None]
    assert [bar.link for bar in bars(fitted, "waiting_by_age").bars] == [None, None, None]
    assert {bar.link for bar in bars(fitted, "spend_by_category").bars} == {None}
    assert bars(fitted, "waiting_by_age").how_to_read == (
        "Each bar is the money in claims that are sent or approved and not paid yet, by the "
        "days since each was sent. The last bar should be empty: those have waited 8 days or "
        "more."
    )
    assert bars(fitted, "spend_by_category").how_to_read == (
        "Each bar is what was spent in a category this month, by the day of the spend, beside "
        "last month. It counts claims that are sent, approved or paid."
    )
    assert fitted.do_next and {row.company.link for row in fitted.do_next} == {None}
    assert "/finance/approve" not in fitted.model_dump_json()
    assert "Click" not in fitted.model_dump_json()
    # Everything else is the same: the numbers, the words, the rows and their order.
    plain = fitted.model_dump(mode="json")
    for item in (*before["kpis"], *plain["kpis"]):
        item.pop("link")
    for chart in (*before["charts"], *plain["charts"]):
        chart.pop("how_to_read")
        for bar in chart["bars"]:
            bar.pop("link")
    for row in (*before["do_next"], *plain["do_next"]):
        row["company"].pop("link")
    assert plain == before
    # The copy counted for everyone (the 5-minute memory) is not changed.
    assert found.kpis[0].link == "/finance/approve?status=paid&paid_days=30"
    assert bars(found, "waiting_by_age").how_to_read.endswith("in Finance.")


def test_only_an_address_into_finances_list_is_taken_off() -> None:
    found = board()
    other = found.model_copy(
        update={"kpis": [found.kpis[0].model_copy(update={"link": "/ops/jobs?open=true"})]}
    )
    assert claims.for_reader(other, opens=False).kpis[0].link == "/ops/jobs?open=true"
    assert claims.opens_approve("/finance/approve")
    assert claims.opens_approve("/finance/approve?claim=abc")
    assert not claims.opens_approve("/finance/approved") and not claims.opens_approve(None)


@pytest.mark.parametrize(
    ("now", "then"),
    [
        ("2026-12-02T10:00", "2026-11-02T10:00"),
        ("2026-03-31T02:00", "2026-02-28T02:00"),  # February is shorter: its last day
        ("2026-01-15T02:00", "2025-12-15T02:00"),  # across the year's end
    ],
)
def test_the_same_point_last_month(now: str, then: str) -> None:
    moment = datetime.fromisoformat(now).replace(tzinfo=UTC)
    assert same_point_last_month(moment) == datetime.fromisoformat(then).replace(tzinfo=UTC)


def test_the_sample_is_the_one_worked_out_by_hand() -> None:
    assert len(CLAIMS) == 12
    assert sum(item.amount_cents for item in CLAIMS if item.status in ("sent", "approved")) == 74525
