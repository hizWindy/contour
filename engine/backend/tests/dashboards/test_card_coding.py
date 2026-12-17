"""PLAN-V35 T3-5: the Card coding report, counted from fixed made-up facts. No database.

- each KPI against a hand-worked sample: lines left to code, ready to export, missing receipts
  and the export's due day;
- the statuses by the day: on track before the due day, watch on it, behind after it;
- the two charts, each bar's link, the answer line, Do next and the notices;
- with no statement, and with no project that codes a card statement.

The sample: it is Friday 4 December 2026 in Melbourne. November's statement has 120 lines: 37
to code, 83 coded, none exported, 5 spends with no receipt. Its export is due on the 5th working
day of December: Monday 7 December. October still has 2 coded lines that weren't exported.
"""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal as D

import pytest

from apps.dashboards import card_coding as board
from apps.dashboards.modules import CARD_CODING, MODULES, check_modules, ordered
from apps.dashboards.schemas import BarsChart, DashboardOut, KpiOut
from apps.finance import links
from core.config import Settings
from core.dashboard_facts import CardFacts, CardMonthFact, CardSpendFact

NOW = datetime(2026, 12, 4, 9, 0, tzinfo=UTC)  # 8 pm on Friday 4 December in Melbourne
TODAY = date(2026, 12, 4)
NOVEMBER, OCTOBER = date(2026, 11, 1), date(2026, 10, 1)
SETTINGS = Settings(_env_file=None)


def month(
    first: date = NOVEMBER,
    *,
    lines: int = 120,
    to_code: int = 37,
    coded: int = 83,
    exported: int = 0,
    missing: int = 5,
) -> CardMonthFact:
    assert lines == to_code + coded + exported
    return CardMonthFact(first, lines, to_code, coded, exported, missing)


OCTOBER_LEFT = month(OCTOBER, lines=90, to_code=0, coded=2, exported=88, missing=0)
SPEND = (
    CardSpendFact(NOVEMBER, "6-1200", "Travel", 124_000, 12),
    CardSpendFact(NOVEMBER, "6-1300", "Client meals", 30_000, 4),
    CardSpendFact(NOVEMBER, "6-1400", "Tools and materials", -4_015, 1),  # a refund only
    CardSpendFact(OCTOBER, "6-1200", "Travel", 99_000, 9),
    CardSpendFact(OCTOBER, "6-1900", "Software", 20_000, 2),  # last month only
    CardSpendFact(date(2026, 9, 1), "6-1200", "Travel", 55_500, 5),  # too old: not counted
)
SAMPLE = CardFacts(today=TODAY, months=(month(), OCTOBER_LEFT), spend=SPEND)


def build(
    facts: CardFacts | None = SAMPLE, *, now: datetime = NOW, settings: Settings = SETTINGS
) -> DashboardOut:
    if facts is not None:
        facts = CardFacts(
            today=(now + timedelta(hours=11)).date(), months=facts.months, spend=facts.spend
        )
    return board.build(facts, "team", settings, now)


def kpi(dashboard: DashboardOut, key: str) -> KpiOut:
    return next(card for card in dashboard.kpis if card.key == key)


def bars(dashboard: DashboardOut, place: int) -> BarsChart:
    chart = dashboard.charts[place]
    assert isinstance(chart, BarsChart)
    return chart


def only(found: CardMonthFact) -> CardFacts:
    return CardFacts(today=TODAY, months=(found,), spend=())


# --- The four KPIs -------------------------------------------------------------------------------


def test_the_four_kpis_against_the_sample() -> None:
    dashboard = build()
    assert [card.key for card in dashboard.kpis] == [
        "lines_to_code",
        "lines_to_export",
        "missing_receipts",
        "export_due",
    ]
    left = kpi(dashboard, "lines_to_code")
    assert (left.value, left.value_text, left.period) == (D(37), "37 of 120", "November 2026")
    assert (left.target, left.target_line) == (D(0), "None left by Mon 7 Dec")
    assert (left.status, left.status_word, left.headline) == ("on_track", "On track", True)
    ready = kpi(dashboard, "lines_to_export")
    assert (ready.value, ready.value_text, ready.status, ready.note) == (D(83), "83", None, None)
    missing = kpi(dashboard, "missing_receipts")
    assert (missing.value, missing.status, missing.amber) == (D(5), "needs_you", True)
    due = kpi(dashboard, "export_due")
    assert (due.value, due.value_text, due.note, due.status) == (
        D(3),
        "Mon 7 Dec",
        "Due in 3 days.",
        None,
    )
    # Every card says what it is aiming at, so "ask your numbers" has a sentence for it.
    assert (ready.target, ready.target_line) == (None, "All exported by Mon 7 Dec")
    assert (missing.target, missing.target_line) == (D(0), "Target: none")
    assert (due.target, due.target_line) == (None, "Every line exported by Mon 7 Dec")
    # No weekly history is kept: no change and no trend, on any card.
    assert all(card.trend == [] and card.change is None for card in dashboard.kpis)
    assert (dashboard.status, dashboard.amber) == ("on_track", 1)


def test_each_number_opens_finances_list_with_the_same_filter() -> None:
    dashboard = build()
    assert [card.link for card in dashboard.kpis] == [
        "/finance/card?month=2026-11&status=to_code",
        "/finance/card?month=2026-11&status=coded",
        "/finance/card?month=2026-11&receipt=missing",
        "/finance/card?month=2026-11",
    ]
    # Finance makes the same addresses, by the list's own filter names.
    assert dashboard.kpis[0].link == links.card_list(NOVEMBER, {"status": "to_code"})
    assert dashboard.kpis[2].link == links.card_list(NOVEMBER, {"receipt": "missing"})
    assert dashboard.kpis[3].link == links.card_list(NOVEMBER)
    assert board.card_link() == links.card_list() == links.CARD
    assert board.card_link(NOVEMBER, account="6-1200") == links.card_list(
        NOVEMBER, {"account": "6-1200"}
    )


@pytest.mark.parametrize(
    ("day", "status", "due_status", "note"),
    [
        (3, "on_track", None, "Due in 4 days."),
        (6, "on_track", None, "Due in 1 day."),
        (7, "watch", "watch", "Due today."),  # the due day itself
        (8, "behind", "behind", "1 day late."),
        (21, "behind", "behind", "14 days late."),
    ],
)
def test_lines_left_are_on_track_before_the_due_day_watch_on_it_and_behind_after(
    day: int, status: str, due_status: str | None, note: str
) -> None:
    dashboard = build(now=datetime(2026, 12, day, 1, 0, tzinfo=UTC))  # midday in Melbourne
    assert kpi(dashboard, "lines_to_code").status == status
    due = kpi(dashboard, "export_due")
    assert (due.status, due.note, due.value_text) == (due_status, note, "Mon 7 Dec")
    assert dashboard.status == status


def test_the_due_day_follows_the_setting() -> None:
    third = Settings(_env_file=None, card_export_working_day=3)
    dashboard = build(settings=third)
    assert kpi(dashboard, "export_due").value_text == "Thu 3 Dec"
    assert kpi(dashboard, "lines_to_code").status == "behind"  # a day past it
    assert CARD_CODING.settings_used == ("card_export_working_day",)


def test_with_every_line_coded_the_export_is_what_is_left() -> None:
    dashboard = build(only(month(to_code=0, coded=120, missing=0)))
    left = kpi(dashboard, "lines_to_code")
    assert (left.value, left.value_text, left.status, left.note) == (
        D(0),
        "0 of 120",
        "on_track",
        "Every line is coded.",
    )
    ready = kpi(dashboard, "lines_to_export")
    assert (ready.value, ready.status) == (D(120), "needs_you")
    assert ready.note == "Every line is coded. Export them to close the month."
    assert kpi(dashboard, "missing_receipts").status == "on_track"
    assert dashboard.answer.line == (
        "Mostly. November 2026: every line is coded. 120 are ready to export. It is due Mon 7 Dec."
    )


@pytest.mark.parametrize("day", [4, 7, 20])
def test_once_every_line_is_exported_the_month_is_closed_whatever_the_day(day: int) -> None:
    done = only(month(to_code=0, coded=0, exported=120, missing=2))
    dashboard = build(done, now=datetime(2026, 12, day, 1, 0, tzinfo=UTC))
    assert kpi(dashboard, "lines_to_code").status == "on_track"
    assert kpi(dashboard, "lines_to_export").status is None
    due = kpi(dashboard, "export_due")
    assert (due.status, due.value, due.note) == ("on_track", None, "Every line is exported.")
    assert dashboard.do_next == []
    # A missing receipt still shows: an exported line can still take one.
    assert dashboard.answer.line == (
        "Mostly. November 2026: every line is exported. 2 receipts are missing."
    )


# --- The charts ----------------------------------------------------------------------------------


def test_lines_by_step_has_a_bar_for_each_step_with_its_link() -> None:
    chart = bars(build(), 0)
    assert (chart.key, chart.kind) == ("lines_by_status", "bars")
    assert [(bar.key, bar.label, bar.value, bar.link) for bar in chart.bars] == [
        ("to_code", "To code", D(37), "/finance/card?month=2026-11&status=to_code"),
        ("coded", "Coded", D(83), "/finance/card?month=2026-11&status=coded"),
        ("exported", "Exported", D(0), "/finance/card?month=2026-11&status=exported"),
    ]


def test_spend_by_account_is_this_month_beside_the_month_before() -> None:
    chart = bars(build(), 1)
    assert (chart.key, chart.value_label, chart.previous_label) == (
        "spend_by_account",
        "November",
        "October",
    )
    assert [
        (bar.key, bar.label, bar.value, bar.value_text, bar.previous, bar.rows_total)
        for bar in chart.bars
    ] == [
        ("6-1200", "Travel (6-1200)", D("1240"), "A$1,240", D("990"), 12),
        ("6-1300", "Client meals (6-1300)", D("300"), "A$300", D("0"), 4),
        ("6-1900", "Software (6-1900)", D("0"), "A$0", D("200"), 0),  # last month only
        ("6-1400", "Tools and materials (6-1400)", D("-40.15"), "-A$40", D("0"), 1),
    ]
    assert chart.bars[0].link == "/finance/card?month=2026-11&account=6-1200"
    assert chart.more == 0


def test_the_spend_chart_shows_25_accounts_and_says_how_many_more() -> None:
    spend = tuple(
        CardSpendFact(NOVEMBER, f"6-{number:04d}", f"Account {number}", 100 * number, 1)
        for number in range(1, 31)
    )
    chart = bars(build(CardFacts(today=TODAY, months=(month(),), spend=spend)), 1)
    assert (len(chart.bars), chart.more) == (25, 5)
    assert chart.bars[0].key == "6-0030"  # the biggest first


# --- The answer, Do next and the notices ----------------------------------------------------------


def test_the_answer_line_says_what_is_left_and_when_it_is_due() -> None:
    answer = build().answer
    assert answer.verdict == "Mostly"  # on track, and receipts are missing
    assert answer.line == (
        "Mostly. November 2026: 37 of 120 lines are left to code. 83 are ready to export. "
        "5 receipts are missing. It is due Mon 7 Dec."
    )
    late = build(now=datetime(2026, 12, 9, 1, 0, tzinfo=UTC)).answer
    assert late.line == (
        "Not yet. November 2026: 37 of 120 lines are left to code. 83 are ready to export. "
        "5 receipts are missing. It was due Mon 7 Dec."
    )
    one = build(only(month(lines=1, to_code=1, coded=0, missing=1))).answer
    assert one.line == (
        "Mostly. November 2026: 1 of 1 line is left to code. 1 receipt is missing. "
        "It is due Mon 7 Dec."
    )


def test_do_next_has_a_row_for_each_month_that_isnt_closed_the_oldest_first() -> None:
    dashboard = build()
    assert [(row.key, row.kind, row.company.name) for row in dashboard.do_next] == [
        ("card_month:2026-10", "card_month", "October 2026 card statement"),
        ("card_month:2026-11", "card_month", "November 2026 card statement"),
    ]
    october, november = dashboard.do_next
    assert october.line == "2 ready to export. Was due Fri 6 Nov."
    assert november.line == (
        "37 lines to code, 83 ready to export, 5 receipts missing. Due Mon 7 Dec."
    )
    assert october.company.link == "/finance/card?month=2026-10"
    assert november.company.link == links.card_list(NOVEMBER)
    assert all(row.actions == [] and row.person_id is None for row in dashboard.do_next)
    assert dashboard.notices == [
        "1 earlier month still has lines that aren't exported: October 2026."
    ]


def test_the_report_is_about_the_newest_month_that_has_a_statement() -> None:
    closed = month(date(2026, 12, 1), lines=10, to_code=0, coded=0, exported=10, missing=0)
    dashboard = build(CardFacts(today=TODAY, months=(month(), closed), spend=SPEND))
    assert kpi(dashboard, "lines_to_code").period == "December 2026"
    assert [row.key for row in dashboard.do_next] == ["card_month:2026-11"]
    assert dashboard.notices == [
        "1 earlier month still has lines that aren't exported: November 2026."
    ]
    assert bars(dashboard, 1).value_label == "December"


def test_with_no_statement_there_is_nothing_to_judge() -> None:
    dashboard = build(CardFacts(today=TODAY))
    assert (dashboard.status, dashboard.amber, dashboard.do_next, dashboard.notices) == (
        None,
        0,
        [],
        [],
    )
    assert (dashboard.answer.verdict, dashboard.answer.line) == (
        None,
        "No card statement is loaded yet. Load one in Finance, under Card coding.",
    )
    assert [(card.value, card.value_text, card.status) for card in dashboard.kpis] == [
        (None, "No statement", None)
    ] * 4
    assert all(card.link == "/finance/card" for card in dashboard.kpis)
    assert [bar.value for bar in bars(dashboard, 0).bars] == [D(0), D(0), D(0)]
    assert bars(dashboard, 1).bars == []


# --- Who gets the links --------------------------------------------------------------------------


def test_someone_who_codes_the_card_gets_every_link_and_hint() -> None:
    found = build()
    fitted = board.for_reader(found, opens=True)
    assert fitted is found  # nothing is taken out
    assert all(board.opens_card(card.link) for card in fitted.kpis)
    for place in (0, 1):
        chart = bars(fitted, place)
        assert chart.how_to_read.endswith("Click a bar to open its lines in Finance.")
        assert all(bar.link is not None for bar in chart.bars)
    assert all(row.company.link is not None for row in fitted.do_next)


def test_a_reader_who_cant_code_the_card_gets_the_numbers_with_no_way_into_finance() -> None:
    found = build()
    before = found.model_dump(mode="json")
    fitted = board.for_reader(found, opens=False)
    # No link on a card, a bar or a row, and no "Click ..." sentence.
    assert [card.link for card in fitted.kpis] == [None, None, None, None]
    assert [bar.link for bar in bars(fitted, 0).bars] == [None, None, None]
    assert bars(fitted, 1).bars and {bar.link for bar in bars(fitted, 1).bars} == {None}
    assert bars(fitted, 0).how_to_read == (
        "Each bar is the month's card lines at that step. A month is closed when every line is "
        "exported."
    )
    assert bars(fitted, 1).how_to_read == (
        "Each bar is what the month's coded lines add up to for an account, spends less "
        "refunds, beside the month before. A line that isn't coded yet has no account, so it "
        "isn't here."
    )
    assert fitted.do_next and {row.company.link for row in fitted.do_next} == {None}
    assert "/finance/card" not in fitted.model_dump_json()
    assert "Click" not in fitted.model_dump_json()
    # Everything else is the same: the numbers, the words, the rows and their order.
    plain = fitted.model_dump(mode="json")
    for card in (*before["kpis"], *plain["kpis"]):
        card.pop("link")
    for chart in (*before["charts"], *plain["charts"]):
        chart.pop("how_to_read")
        for bar in chart["bars"]:
            bar.pop("link")
    for row in (*before["do_next"], *plain["do_next"]):
        row["company"].pop("link")
    assert plain == before
    # The copy counted for everyone (the 5-minute memory) is not changed.
    assert found.kpis[0].link == "/finance/card?month=2026-11&status=to_code"
    assert bars(found, 0).how_to_read.endswith("in Finance.")


def test_only_an_address_into_the_card_coding_page_is_taken_off() -> None:
    found = build()
    other = found.model_copy(
        update={"kpis": [found.kpis[0].model_copy(update={"link": "/finance/approve?claim=1"})]}
    )
    assert board.for_reader(other, opens=False).kpis[0].link == "/finance/approve?claim=1"
    assert board.opens_card("/finance/card")
    assert board.opens_card("/finance/card?month=2026-11")
    assert not board.opens_card("/finance/cards") and not board.opens_card(None)


def test_with_no_project_that_codes_a_card_statement_it_says_so() -> None:
    dashboard = build(None)
    assert dashboard.notices == [
        "Card coding isn't switched on here, so there is nothing to count."
    ]
    assert dashboard.answer.verdict is None and dashboard.counted_at == NOW


def test_the_report_is_whole_team_only_and_sits_between_claims_and_ops() -> None:
    dashboard = build()
    assert (dashboard.key, dashboard.title, dashboard.question, dashboard.scopes) == (
        "card_coding",
        "Card coding",
        "Is this month's card statement coded and ready to close?",
        ["team"],
    )
    assert [module.key for module in ordered(MODULES)] == [
        "overview",
        "bd",
        "sales",
        "claims",
        "card_coding",
        "ops",
        "strategy",
    ]
    assert (CARD_CODING.feature, CARD_CODING.scopes, CARD_CODING.hidden) == (
        "dashboards.card_coding",
        ("team",),
        True,
    )
    check_modules()
