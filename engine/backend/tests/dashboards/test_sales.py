"""PLAN-V30 T4-2: the Sales pipeline. How each stage counts, the quarter and its pace, the four
KPIs (won against pace, pipeline cover, win rate, deals gone quiet), the forecast, the stage list
and its click list, Do next and its buttons, Just me, and the answer line. Fast: pure code over
made-up facts (`samples.py`). Every number below is worked out by hand from the dates in `SALES`.

`NOW` is 2 Dec 2026, 9 pm in Melbourne: the quarter started on 1 Oct and ends on 31 Dec, and 62
of its 92 days are gone, so the pace for the $1.5M target is $1,010,869.57.
"""

import uuid
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal as D

import pytest

from apps.companies.deals.checks import deal_facts
from apps.dashboards import actions, sales
from apps.dashboards.facts import SalesFacts, SalesIndex, Who, me_who, whole_team
from apps.dashboards.metrics import (
    PIPELINE_COVER,
    QUIET_DEALS,
    WIN_RATE,
    WON_QUARTER,
    KpiSpec,
    evaluate,
    value_at_risk,
)
from apps.dashboards.modules import SALES as SALES_MODULE
from apps.dashboards.quarters import (
    days_gone,
    quarter_days,
    quarter_end,
    quarter_start,
    same_point_last_quarter,
    share_gone,
)
from apps.dashboards.schemas import DashboardOut, KpiOut, PaceChart, RowOut, StagesChart
from apps.dashboards.stages import bucket_of, proposal_requested, weight_of
from apps.dashboards.store import last_contact_day
from apps.dashboards.words import MELBOURNE, money_text
from core.auth.models import User, UserSession
from core.auth.sessions import AuthContext
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from tests.dashboards.samples import (
    JO,
    KIM,
    LEE,
    NOW,
    company,
    sales_deal,
    sales_facts,
    settings,
)

SALES_STAGES = [  # PLAN-V29's copy of Contour's Sales Pipeline, in order (3 Nov)
    "Unqualified Information Deal",
    "Verified Information Deal",
    "Contour Validated Deal",
    "Qualified Deal",
    "Strategy Proposal Request",
    "Early Strategy Engagement",
    "Handed Over to Client Relations",
    "Proposal Submitted - <50%",
    "Proposal Submitted - 50%",
    "Proposal Submitted - 70%",
    "Design Engagement",
    "LOI",
    "Ordered - Contract Signed",
    "Closed lost",
    "Dissolved",
    "On Hold",
]
CLOSED_IN_HUBSPOT = {"Ordered - Contract Signed", "Closed lost", "Dissolved"}
WHALES_STAGES = [  # and its Whales Pipeline
    "Unqualified Deal",
    "Validated Whale",
    "Qualified Deal - Pre Hand Over",
    "Handover/Active Pitching",
    "Proposal Submitted <50%",
    "Proposal Submitted 50%",
    "Proposal Submitted 70%",
    "Design Engagement",
    "Contract Signed - transfer to main pipeline",
    "Closed lost",
]
WHALES_CLOSED = {"Contract Signed - transfer to main pipeline", "Closed lost"}


# --- How each stage counts ------------------------------------------------------------------


def test_each_real_stage_counts_by_the_words_in_its_label() -> None:
    sales_buckets = [bucket_of(stage, stage in CLOSED_IN_HUBSPOT) for stage in SALES_STAGES]
    assert sales_buckets == [
        "early",
        "early",
        "early",
        "early",
        "early",  # Strategy Proposal Request: the proposal isn't in yet
        "early",
        "early",  # Handed Over to Client Relations: open in HubSpot (PLAN-V29's L7)
        "proposal",
        "proposal",
        "proposal",
        "negotiation",
        "negotiation",  # LOI
        "won",
        "lost",
        "lost",  # Dissolved
        "on_hold",
    ]
    whales_buckets = [bucket_of(stage, stage in WHALES_CLOSED) for stage in WHALES_STAGES]
    assert whales_buckets == [
        "early",
        "early",
        "early",
        "early",
        "proposal",
        "proposal",
        "proposal",
        "negotiation",
        "won",
        "lost",
    ]


def test_a_stage_our_copy_doesnt_know_or_hubspot_closes_otherwise_isnt_counted() -> None:
    assert bucket_of("Qualified Deal", None) == "unknown"  # an export's row: not open
    assert bucket_of("Ordered - Contract Signed", None) == "won"  # won and lost by name alone
    assert bucket_of("Closed lost", None) == "lost"
    assert bucket_of("Archived", True) == "closed"  # HubSpot closes it: neither won nor lost
    assert bucket_of(None, False) == "unknown"
    assert bucket_of("  proposal   SUBMITTED - 50% ", False) == "proposal"  # case and spaces


def test_a_proposal_request_and_the_weights() -> None:
    assert proposal_requested("Strategy Proposal Request")
    assert not proposal_requested("Proposal Submitted - 50%")
    chosen = settings(sales_weight_early_pct=10)
    assert [weight_of(bucket, chosen) for bucket in ("early", "proposal", "negotiation")] == [
        D(10),
        D(50),
        D(80),
    ]
    assert weight_of("on_hold", chosen) == D(0)  # a paused deal isn't expected to close
    assert weight_of("won", chosen) == D(0)


# --- The quarter ----------------------------------------------------------------------------


def test_quarters_start_in_january_april_july_and_october() -> None:
    assert [quarter_start(date(2026, month, 15)).month for month in range(1, 13)] == [
        1,
        1,
        1,
        4,
        4,
        4,
        7,
        7,
        7,
        10,
        10,
        10,
    ]
    assert [quarter_end(date(2026, month, 1)) for month in (2, 5, 8, 11)] == [
        date(2026, 3, 31),
        date(2026, 6, 30),
        date(2026, 9, 30),
        date(2026, 12, 31),
    ]
    assert [quarter_days(date(2028, month, 1)) for month in (1, 4, 7, 10)] == [91, 91, 92, 92]


def test_the_pace_on_2_december_is_62_of_92_days() -> None:
    """The plan's example: A$1.5M target, 62 of 92 days gone, pace A$1.01M."""
    day = date(2026, 12, 2)
    assert (days_gone(day), quarter_days(day)) == (62, 92)
    assert share_gone(NOW) == D(62) / D(92)
    assert days_gone(date(2026, 10, 1)) == 0  # the first day: nothing is gone yet
    assert money_text(D("1010869.57")) == "A$1.01M"


def test_the_same_point_last_quarter() -> None:
    assert same_point_last_quarter(NOW) == datetime(2026, 9, 1, 21, tzinfo=MELBOURNE)
    late = datetime(2026, 12, 31, 3, tzinfo=MELBOURNE)  # day 92: last quarter had 92 too
    assert same_point_last_quarter(late).date() == date(2026, 9, 30)
    may = datetime(2026, 5, 31, 12, tzinfo=MELBOURNE)  # 60 days after 1 Apr; 1 Jan + 60 days
    assert same_point_last_quarter(may).date() == date(2026, 3, 2)
    last_day = datetime(2026, 6, 30, 12, tzinfo=MELBOURNE)  # day 91: past last quarter's 90
    assert same_point_last_quarter(last_day).date() == date(2026, 3, 31)


# --- The sample: Kim and Lee sell; Jo has one deal -----------------------------------------

D_ = date
SALES = sales_facts(
    companies={f"s{n}": company(f"s{n}", f"Sample Company {n}") for n in range(1, 20)}
    | {"s1": company("s1", "Northwind")},
    deals=(
        # Won (HubSpot closes the stage). Won this quarter: w1 + w2 + w3 = $900k (w4 has no
        # amount). w5 and w6 were won last quarter.
        sales_deal("w1", "s1", KIM, "Ordered - Contract Signed", closed=True, amount=400_000,
                   close=D_(2026, 10, 20), name="Northwind - Fitout"),
        sales_deal("w2", "s2", LEE, "Ordered - Contract Signed", closed=True, amount=300_000,
                   close=D_(2026, 11, 25)),
        sales_deal("w3", "s3", KIM, "Contract Signed - transfer to main pipeline", closed=True,
                   pipeline="Whales Pipeline", amount=200_000, close=D_(2026, 11, 30),
                   name="Sample Bank - Head office"),
        sales_deal("w4", "s4", LEE, "Ordered - Contract Signed", closed=True,
                   close=D_(2026, 11, 10)),
        sales_deal("w5", "s5", KIM, "Ordered - Contract Signed", closed=True, amount=500_000,
                   close=D_(2026, 9, 15)),
        sales_deal("w6", "s6", LEE, "Ordered - Contract Signed", closed=True, amount=250_000,
                   close=D_(2026, 8, 10)),
        # Lost
        sales_deal("l1", "s7", KIM, "Closed lost", closed=True, amount=150_000,
                   close=D_(2026, 11, 5)),
        sales_deal("l2", "s8", LEE, "Dissolved", closed=True, amount=80_000,
                   close=D_(2026, 10, 10)),
        sales_deal("l3", "s9", KIM, "Closed lost", closed=True, pipeline="Whales Pipeline",
                   amount=1_000_000, close=D_(2026, 6, 1)),  # before the last 90 days
        # Open. Due by 31 Dec: o1, o3, o4, o5, o6 (late), o7 (on hold, counts nothing).
        sales_deal("o1", "s10", KIM, "Qualified Deal", amount=300_000, close=D_(2026, 12, 20),
                   contact=D_(2026, 11, 29), order=3),
        sales_deal("o2", "s11", LEE, "Strategy Proposal Request", amount=450_000,
                   close=D_(2027, 1, 15), contact=D_(2026, 11, 27), entered=D_(2026, 11, 27),
                   order=4),
        sales_deal("o3", "s12", KIM, "Proposal Submitted - 50%", amount=500_000,
                   close=D_(2026, 12, 15), contact=D_(2026, 11, 23), order=8),
        sales_deal("o4", "s13", LEE, "Proposal Submitted - 70%", amount=700_000,
                   close=D_(2026, 12, 10), contact=D_(2026, 11, 2), order=9),
        sales_deal("o5", "s14", KIM, "Design Engagement", amount=850_000,
                   close=D_(2026, 12, 18), contact=D_(2026, 11, 30), order=10),
        sales_deal("o6", "s15", LEE, "Qualified Deal", amount=250_000, close=D_(2026, 11, 20),
                   contact=D_(2026, 11, 25), order=3),
        sales_deal("o7", "s16", KIM, "On Hold", amount=400_000, close=D_(2026, 12, 31),
                   contact=D_(2026, 10, 13), order=15),
        sales_deal("o8", "s17", LEE, "Proposal Submitted 50%", pipeline="Whales Pipeline",
                   amount=2_500_000, close=D_(2027, 3, 1), order=5),  # no contact on record
        sales_deal("o9", "s18", JO, "LOI", amount=120_000, contact=D_(2026, 12, 1), order=11),
        # Our copy doesn't know this one's stage: it isn't open.
        sales_deal("u1", "s19", KIM, "Qualified Deal", closed=None, amount=90_000,
                   close=D_(2026, 12, 1)),
    ),
)  # fmt: skip


def index_of(**values: object) -> SalesIndex:
    return SalesIndex(SALES, settings(**values))


def card(spec: KpiSpec[SalesIndex], who: Who | None = None, **values: object) -> KpiOut:
    return evaluate(spec, index_of(**values), who or whole_team(), NOW, settings(**values)).card


def team(**values: object) -> DashboardOut:
    return sales.build(SALES, whole_team(), "team", settings(**values))


def keys(rows: list[RowOut]) -> list[str]:
    return [row.key for row in rows]


def pace_of(dashboard: DashboardOut) -> PaceChart:
    chart = dashboard.charts[0]
    assert isinstance(chart, PaceChart)
    return chart


def stages_of(dashboard: DashboardOut) -> StagesChart:
    chart = dashboard.charts[1]
    assert isinstance(chart, StagesChart)
    return chart


def trend(found: KpiOut) -> list[D | None]:
    return [point.value for point in found.trend]


# --- Won this quarter, against the pace -------------------------------------------------------


def test_won_this_quarter_counts_the_deals_won_since_1_october_against_the_pace() -> None:
    found = card(WON_QUARTER)
    assert (found.value, found.value_text) == (D(900_000), "A$900K")  # w1 + w2 + w3; w4 no amount
    assert (found.target, found.target_line) == (D(1_500_000), "Target A$1.5M")
    assert (found.pace, found.pace_line) == (
        D("1010869.57"),
        "Where we should be today: A$1.01M",
    )
    # $900k is short of the pace by under 15% ($859,239.13 or more): Watch.
    assert (found.status, found.status_word, found.amber) == ("watch", "Watch", False)
    # The week ends are 14 Oct to 2 Dec: w1 on 20 Oct, w2 on 25 Nov, w3 on 30 Nov.
    assert trend(found) == [D(0), *[D(400_000)] * 5, D(700_000), D(900_000)]
    # The same day last quarter is 1 Sep: w6 ($250k) was won by then, w5 (15 Sep) wasn't.
    assert (found.change, found.change_line) == (
        D(650_000),
        "Up A$650K on the same day last quarter",
    )
    assert found.note == "1 won deal this quarter has no amount in HubSpot, so it adds nothing."
    assert (found.name, found.meaning, found.period, found.unit) == (
        "Won this quarter",
        "Deals won since the quarter started",
        "This quarter",
        "aud",
    )


def test_won_this_quarter_is_on_track_or_behind_by_the_pace_and_blank_has_no_status() -> None:
    assert card(WON_QUARTER, sales_target_quarter_aud=D(1_000_000)).status == "on_track"
    assert card(WON_QUARTER, sales_target_quarter_aud=D(2_000_000)).status == "behind"
    blank = card(WON_QUARTER, sales_target_quarter_aud=None)
    assert (blank.target, blank.target_line, blank.pace, blank.status) == (None, None, None, None)


# --- Pipeline cover -------------------------------------------------------------------------


def test_pipeline_cover_is_the_weighted_deals_due_this_quarter_over_what_is_left() -> None:
    """Due by 31 Dec: o1 $300k x 20% = $60k, o3 $500k x 50% = $250k, o4 $700k x 50% = $350k,
    o5 $850k x 80% = $680k, o6 (late) $250k x 20% = $50k; o7 is on hold. $1.39M against
    $600k left: 2.32."""
    found = card(PIPELINE_COVER)
    assert (found.value, found.value_text, found.unit) == (D("2.32"), "2.3x", "ratio")
    assert (found.target, found.target_line, found.status) == (D("1.0"), "Target 1.0x", "on_track")
    assert found.note == (
        "A$1.39M weighted, from the open deals due by 31 Dec, against A$600K left to win. 1 open "
        "deal has no close date, so it does not count."
    )
    assert trend(found) == [None] * 7 + [D("2.32")]  # only today's is known
    assert (found.change, found.change_line) == (None, None)
    assert card(PIPELINE_COVER, sales_target_cover=D("2.6")).status == "watch"  # 11% short
    assert card(PIPELINE_COVER, sales_target_cover=D(3)).status == "behind"  # 23% short
    # o5 at 10%: $85k, not $680k. $795k against $600k: 1.325, so 1.33.
    assert card(PIPELINE_COVER, sales_weight_negotiation_pct=10).value == D("1.33")


def test_pipeline_cover_with_the_target_won_or_blank() -> None:
    won = card(PIPELINE_COVER, sales_target_quarter_aud=D(800_000))
    assert (won.value, won.value_text, won.status) == (None, "Target reached", "on_track")
    assert won.note is not None and won.note.startswith(
        "The quarter's target is won: nothing is left to cover."
    )
    blank = card(PIPELINE_COVER, sales_target_quarter_aud=None)
    assert (blank.value, blank.value_text, blank.status) == (None, "No target", None)
    assert blank.note is not None and blank.note.startswith(
        "No target is set for the quarter. The open deals due by 31 Dec count A$1.39M"
    )
    no_line = card(PIPELINE_COVER, sales_target_cover=None)
    assert (no_line.value, no_line.target_line, no_line.status) == (D("2.32"), None, None)


# --- Win rate --------------------------------------------------------------------------------


def test_the_win_rate_is_won_out_of_won_or_lost_in_the_last_90_days() -> None:
    """4 Sep to 2 Dec: won w5, w1, w4, w2, w3; lost l2, l1. l3 (1 Jun) is older."""
    found = card(WIN_RATE)
    assert (found.value, found.value_text) == (D("71.4"), "71%")
    assert (found.target, found.target_line, found.status) == (D(35), "Target 35%", "on_track")
    assert found.note == "5 of 7 deals won or lost were won."
    # Each week end's 90 days, by hand: 2 of 3, 3 of 4 (three weeks), 3 of 5 (w6 drops out on
    # 14 Aug, l1 comes in), 4 of 6, 5 of 7.
    assert trend(found) == [
        D("66.7"),
        D(75),
        D(75),
        D(75),
        D(60),
        D(60),
        D("66.7"),
        D("71.4"),
    ]
    # The 90 days before (6 Jun to 3 Sep): only w6, won.
    assert (found.change, found.change_line) == (D("-28.6"), "Down 29 points on the 90 days before")


def test_a_win_rate_with_too_few_deals_closed_has_no_status() -> None:
    mine = card(WIN_RATE, me_who(KIM))  # w5, w1, w3 won; l1 lost
    assert (mine.value, mine.status) == (D(75), None)
    assert mine.note == "Too few deals won or lost to judge yet: 4."
    nobody = card(WIN_RATE, me_who(JO))
    assert (nobody.value, nobody.value_text, nobody.status) == (None, "None yet", None)
    assert nobody.note == "No deals won or lost in the last 90 days."


# --- Deals gone quiet ------------------------------------------------------------------------


def test_deals_gone_quiet_are_open_deals_with_no_contact_for_14_days_the_biggest_first() -> None:
    found = evaluate(QUIET_DEALS, index_of(), whole_team(), NOW, settings())
    # o8 never, o4 30 days, o7 50 days. o3 (9 days) and o6 (7 days) aren't quiet yet.
    assert found.card.value == D(3)
    assert found.measure.items == ("o8", "o4", "o7")
    assert (found.card.status, found.card.status_word, found.card.amber) == (
        "needs_you",
        "Needs you",
        True,
    )
    assert (found.card.target, found.card.target_line) == (D(0), "Target: none")
    assert found.card.meaning == "Open deals with no contact for 14 days or more"
    # The money is the risk line's (T4-3), so the card's own sum gives way (one sum a card).
    assert found.card.note is None
    assert found.card.risk_line == "A$3.85M at risk in 4 quiet or overdue deals"
    assert trend(found.card) == [None] * 7 + [D(3)]
    assert card(QUIET_DEALS, today_quiet_days=8).value == D(4)  # o3, 9 days, joins
    assert card(QUIET_DEALS, today_quiet_days=8).meaning == (
        "Open deals with no contact for 8 days or more"
    )


# --- Value at risk (PLAN-V31 T4-3, choice 30) -------------------------------------------------


def test_the_value_at_risk_is_the_quiet_or_overdue_deals_each_once() -> None:
    """o8, o4 and o7 have gone quiet; o6's close date passed (20 Nov). A$2.5M + A$700K + A$400K +
    A$250K. The card keeps its own count: 3 quiet."""
    risk = value_at_risk(index_of(), whole_team())
    assert (risk.value, risk.deals, risk.quiet, risk.late) == (
        D(3_850_000),
        ("o8", "o4", "o7", "o6"),  # the biggest first
        3,
        1,
    )
    quiet = card(QUIET_DEALS)
    assert (quiet.value, quiet.value_text) == (D(3), "3")
    assert (quiet.risk_value, quiet.risk_line) == (
        D(3_850_000),
        "A$3.85M at risk in 4 quiet or overdue deals",
    )
    # At 7 quiet days o6 (7 days) is quiet too, and still counted once; o3 (9 days) joins.
    week = card(QUIET_DEALS, today_quiet_days=7)
    assert (week.value, week.risk_value, week.risk_line) == (
        D(5),
        D(4_350_000),
        "A$4.35M at risk in 5 quiet deals",
    )
    assert all(other.risk_value is None and other.risk_line is None for other in team().kpis[:3])


def test_the_value_at_risk_for_just_me_and_its_words() -> None:
    kims = card(QUIET_DEALS, me_who(KIM))
    assert (kims.risk_value, kims.risk_line) == (D(400_000), "A$400K at risk in 1 quiet deal")
    late = sales_facts(
        deals=(
            sales_deal("x1", "s1", KIM, "Qualified Deal", amount=120_000,
                       close=date(2026, 11, 1), contact=date(2026, 12, 1)),
        )
    )  # fmt: skip
    found = evaluate(QUIET_DEALS, SalesIndex(late, settings()), whole_team(), NOW, settings())
    assert (found.card.value, found.card.risk_line) == (D(0), "A$120K at risk in 1 overdue deal")
    unpriced = sales_facts(
        deals=(
            sales_deal("x2", "s1", KIM, "Qualified Deal", close=date(2027, 2, 1)),
            sales_deal("x3", "s2", KIM, "Qualified Deal", close=date(2026, 11, 1)),
        )
    )  # fmt: skip
    found = evaluate(QUIET_DEALS, SalesIndex(unpriced, settings()), whole_team(), NOW, settings())
    assert (found.card.risk_value, found.card.risk_line) == (
        D(0),
        "2 quiet deals at risk, with no amount in HubSpot",
    )
    calm = sales_facts(
        deals=(
            sales_deal("x4", "s1", KIM, "Qualified Deal", amount=90_000,
                       close=date(2027, 2, 1), contact=date(2026, 12, 1)),
        )
    )  # fmt: skip
    found = evaluate(QUIET_DEALS, SalesIndex(calm, settings()), whole_team(), NOW, settings())
    assert (found.card.risk_value, found.card.risk_line) == (D(0), None)


def test_the_value_at_risk_hides_when_its_setting_is_off() -> None:
    off = card(QUIET_DEALS, sales_show_value_at_risk=False)
    assert (off.value, off.risk_value, off.risk_line) == (D(3), None, None)
    assert off.note == "Worth A$3.6M in all."  # the card is as it was, with its own sum
    assert QUIET_DEALS.risk is not None
    assert "sales_show_value_at_risk" in SALES_MODULE.settings_used  # a change counts again


def test_a_deals_last_contact_is_counted_as_today_and_the_deals_tab_count_it() -> None:
    """Our rule (`store.last_contact_day`) against the Companies project's own (`deal_facts`)."""
    activity = datetime(2026, 11, 20, 14, tzinfo=UTC)  # 21 Nov in Melbourne
    cases = [
        (date(2026, 11, 2), date(2026, 11, 10), activity),
        (date(2026, 11, 25), None, None),
        (None, date(2026, 10, 1), activity),
        (None, None, None),
    ]
    for deal_day, company_day, company_activity in cases:
        theirs = deal_facts(
            HubSpotDeal(hubspot_deal_id="1", hubspot_company_id="2", name="x",
                        last_contacted=deal_day),
            company=HubSpotCompany(hubspot_id="2", name="x", last_contacted=company_day,
                                   last_activity=company_activity),
            contacts=None,
        ).last_contact  # fmt: skip
        assert last_contact_day(deal_day, company_day, company_activity) == theirs
    assert last_contact_day(None, None, activity) == date(2026, 11, 21)


# --- The main chart: won against the pace, and the forecast ----------------------------------


def test_the_main_chart_draws_won_against_the_pace_with_today_and_the_forecast() -> None:
    pace = pace_of(team())
    assert (pace.kind, pace.starts, pace.ends, pace.today) == (
        "pace",
        date(2026, 10, 1),
        date(2026, 12, 31),
        date(2026, 12, 2),
    )
    assert (pace.days_gone, pace.days, len(pace.points)) == (62, 92, 63)  # 1 Oct to 2 Dec
    by_day = {point.day: point.won for point in pace.points}
    assert by_day[date(2026, 10, 19)] == D(0)
    assert by_day[date(2026, 10, 20)] == D(400_000)
    assert by_day[date(2026, 11, 25)] == D(700_000)
    assert pace.points[-1].won == pace.won == D(900_000)
    assert (pace.target, pace.target_line) == (D(1_500_000), "Target A$1.5M by 31 Dec")
    assert (pace.pace, pace.pace_line) == (D("1010869.57"), "Where we should be today: A$1.01M")
    # The forecast: $900k won plus $1.39M weighted.
    assert (pace.forecast, pace.forecast_text) == (D(2_290_000), "A$2.29M")
    assert pace.forecast_line == (
        "Forecast by 31 Dec: A$2.29M, won plus the weighted open deals due by then"
    )
    # Its click list: the deals won this quarter, the newest first.
    assert keys(pace.rows) == ["won_deal:w3", "won_deal:w2", "won_deal:w4", "won_deal:w1"]
    assert pace.rows_total == 4
    newest = pace.rows[0]
    assert (newest.line, newest.company.name, newest.owner) == (
        "Won 2 days ago. A$200K.",
        "Sample Company 3",
        "Kim Sample",
    )
    # Won in the last 7 days, but a whale: it makes no job, so there is nothing to hand over.
    assert newest.actions == []
    assert pace.rows[1].actions == []  # w2, 7 days ago: past the hand-over days
    assert pace.rows[2].line == "Won 22 days ago. No amount."


# --- The side chart: open deals by stage, and its click list -----------------------------------


def test_the_side_chart_shows_open_deals_by_stage_and_what_each_counts() -> None:
    chart = stages_of(team())
    bars = {bar.key: bar for bar in chart.bars}
    assert [bar.key for bar in chart.bars] == ["early", "proposal", "negotiation", "on_hold"]
    assert [bar.label for bar in chart.bars] == [
        "Early stages",
        "Proposal",
        "Negotiation",
        "On hold",
    ]
    assert [(bar.deals, bar.value, bar.counts, bar.quiet) for bar in chart.bars] == [
        (3, D(1_000_000), D(110_000), 0),  # o1, o2 (not due), o6
        (3, D(3_700_000), D(600_000), 2),  # o3, o4, o8 (not due)
        (2, D(970_000), D(680_000), 0),  # o5, o9 (no close date)
        (1, D(400_000), D(0), 1),  # o7
    ]
    assert [(bar.value_text, bar.counts_text) for bar in chart.bars][1] == ("A$3.7M", "A$600K")
    assert bars["proposal"].weight == D(50)
    assert bars["proposal"].weight_line == "Counts 50% of a deal due by 31 Dec"
    assert bars["on_hold"].weight_line == "Counts nothing: a deal on hold isn't expected to close"
    assert (chart.value, chart.value_text, chart.counts, chart.counts_text) == (
        D(6_070_000),
        "A$6.07M",
        D(1_390_000),
        "A$1.39M",
    )
    assert [(part.pipeline, part.stage, part.deals) for part in bars["proposal"].stages] == [
        ("Sales Pipeline", "Proposal Submitted - 50%", 1),
        ("Sales Pipeline", "Proposal Submitted - 70%", 1),
        ("Whales Pipeline", "Proposal Submitted 50%", 1),
    ]
    assert [(part.stage, part.deals, part.value_text) for part in bars["early"].stages] == [
        ("Qualified Deal", 2, "A$550K"),
        ("Strategy Proposal Request", 1, "A$450K"),
    ]


def test_a_click_on_a_stage_lists_its_deals_the_quiet_ones_first() -> None:
    bars = {bar.key: bar for bar in stages_of(team()).bars}
    assert keys(bars["proposal"].rows) == [
        "quiet_deal:o8",  # quiet, the biggest first
        "quiet_deal:o4",
        "deal_follow_up:o3",
    ]
    assert keys(bars["early"].rows) == ["proposal:o2", "deal:o1", "late_deal:o6"]
    assert bars["early"].rows_total == 3
    plain = bars["early"].rows[1]
    assert (plain.line, plain.actions, plain.deal_id) == (
        "Qualified Deal, A$300K. Last contact 3 days ago.",
        [],
        "o1",
    )
    assert plain.deal is not None
    assert (plain.deal.hubspot_deal_id, plain.deal.amount_text, plain.deal.counts) == (
        "o1",
        "A$300K",
        D(60_000),
    )
    assert plain.deal.close_date == date(2026, 12, 20)


# --- Each deal's row and its buttons ---------------------------------------------------------


def test_each_deal_row_says_what_it_needs_and_offers_its_buttons() -> None:
    rows = {row.deal_id: row for row in team().do_next}
    late = rows["o6"]
    assert (late.kind, late.line) == (
        "late_deal",
        "Close date passed 12 days ago. Qualified Deal, A$250K.",
    )
    assert [item.action for item in late.actions] == ["move_date", "draft_nudge"]
    assert [item.label for item in late.actions] == ["Move the date", "Draft a nudge"]
    never = rows["o8"]
    assert (never.kind, never.line) == (
        "quiet_deal",
        "No contact on record. Proposal Submitted 50%, A$2.5M.",
    )
    quiet = rows["o4"]
    assert quiet.line == "No contact for 30 days. Proposal Submitted - 70%, A$700K."
    assert [item.action for item in quiet.actions] == ["draft_nudge", "set_reminder"]
    reminder = quiet.actions[1].reminder
    assert reminder is not None
    assert (reminder.subject, reminder.kind, reminder.due) == (
        "Nudge Sample Company 13",
        "todo",
        date(2026, 12, 3),
    )
    asked = rows["o2"]
    assert (asked.kind, asked.line) == (
        "proposal",
        "Proposal asked for 5 days ago. Strategy Proposal Request, A$450K.",
    )
    assert [item.action for item in asked.actions] == ["send_proposal", "set_reminder"]
    follow = rows["o3"]
    assert (follow.kind, follow.line) == (
        "deal_follow_up",
        "Proposal in, no contact for 9 days. Proposal Submitted - 50%, A$500K.",
    )
    assert [item.action for item in follow.actions] == ["draft_follow_up", "set_reminder"]
    won = rows["w3"]
    assert (won.kind, won.line) == ("won_deal", "Won 2 days ago. A$200K.")
    assert won.actions == []  # a Whales Pipeline deal: see the Hand over tests below


# --- Hand over to Ops (PLAN-V35 T4-4) ----------------------------------------------------------

WON_LATELY = sales_facts(
    companies={"s1": company("s1", "Northwind"), "s3": company("s3", "Sample Company 3")},
    deals=(
        # Won 2 days ago in the Sales Pipeline: it makes a job in Ops.
        sales_deal("n1", "s1", KIM, "Ordered - Contract Signed", closed=True, amount=400_000,
                   close=D_(2026, 11, 30), name="Northwind - Fitout"),
        # Won 3 days ago in the Whales Pipeline: no job, so no button.
        sales_deal("n2", "s3", KIM, "Contract Signed - transfer to main pipeline", closed=True,
                   pipeline="Whales Pipeline", amount=200_000, close=D_(2026, 11, 29)),
        # Won 7 days ago in the Sales Pipeline: past the hand-over days.
        sales_deal("n3", "s1", KIM, "Ordered - Contract Signed", closed=True, amount=100_000,
                   close=D_(2026, 11, 25)),
    ),
)  # fmt: skip


def won_lately() -> DashboardOut:
    return sales.build(WON_LATELY, whole_team(), "team", settings())


def test_hand_over_to_ops_is_on_a_sales_pipeline_deal_won_lately_only() -> None:
    rows = {row.deal_id: row for row in pace_of(won_lately()).rows}
    hand_over = rows["n1"].actions
    assert [(item.action, item.label) for item in hand_over] == [("hand_over", "Hand over to Ops")]
    # It opens the deal's job in Ops (the website asks Ops for it by the row's deal): no HubSpot
    # task any more, so nothing to pre-fill.
    assert hand_over[0].reminder is None
    assert rows["n1"].deal_id == "n1"
    assert rows["n2"].actions == []
    assert rows["n3"].actions == []
    assert keys(won_lately().do_next) == ["won_deal:n1", "won_deal:n2"]


@pytest.mark.parametrize(
    ("role", "features", "shown"),
    [
        ("staff", ["dashboards.sales", "ops.jobs"], True),
        ("admin", [], True),
        # The old button's ticks (the Assistant's) don't show it: it is Ops' job now.
        ("staff", ["dashboards.sales", "companies.call_logs", "companies.meetings"], False),
        ("staff", ["dashboards.sales", "dashboards.ops"], False),
        # A Viewer can't make a job (the route refuses one): no button.
        ("viewer", ["dashboards.sales", "ops.jobs"], False),
    ],
)
def test_hand_over_needs_the_ops_tick_and_is_never_a_viewers(
    role: str, features: list[str], shown: bool
) -> None:
    narrowed = actions.for_person(won_lately(), person(role, features))
    assert ("hand_over" in actions_on(narrowed)) is shown
    assert keys(narrowed.do_next) == ["won_deal:n1", "won_deal:n2"]  # the rows keep their place


def test_a_hidden_projects_sales_buttons_go_for_everyone() -> None:
    """PLAN-V39 T4-3: with Ops hidden on the demo site "Hand over to Ops" goes, the Platform
    admin's too; with the Assistant hidden its cards go and "Move the date" stays; and with
    Companies hidden "Move the date" goes, as the Deals tab is Companies'."""
    admin = person("admin", [])
    won = won_lately()
    assert "hand_over" in actions_on(actions.for_person(won, admin))
    no_ops = actions.for_person(won, admin, frozenset({"ops"}))
    assert "hand_over" not in actions_on(no_ops)
    assert keys(no_ops.do_next) == ["won_deal:n1", "won_deal:n2"]  # the rows keep their place
    assert "hand_over" in actions_on(actions.for_person(won, admin, frozenset({"assistant"})))

    dashboard = team()
    assert actions_on(actions.for_person(dashboard, admin, frozenset({"assistant"}))) == {
        "move_date"
    }
    assert actions_on(actions.for_person(dashboard, admin, frozenset({"companies"}))) == {
        "draft_nudge",
        "set_reminder",
        "send_proposal",
        "draft_follow_up",
    }
    assert actions.for_person(dashboard, admin, frozenset({"ops", "finance"})) == dashboard


# --- Do next ---------------------------------------------------------------------------------


def test_do_next_takes_the_five_lists_in_turn_one_row_per_deal() -> None:
    assert keys(team().do_next) == [
        "late_deal:o6",  # close date passed
        "quiet_deal:o8",  # gone quiet, the biggest first
        "proposal:o2",  # a proposal asked for
        "deal_follow_up:o3",  # a proposal to follow up
        "won_deal:w3",  # won lately: hand it over
        "quiet_deal:o4",
        "quiet_deal:o7",
    ]


def test_do_next_keeps_8_deals_at_most() -> None:
    many = sales_facts(
        deals=tuple(
            sales_deal(f"q{n}", "s1", KIM, "Qualified Deal", amount=1000 * n,
                       close=date(2026, 11, 1))
            for n in range(12)
        )
    )  # fmt: skip
    assert len(sales.build(many, whole_team(), "team", settings()).do_next) == 8


# --- The answer line, the headline and Just me -----------------------------------------------


def test_the_answer_line_and_the_headline() -> None:
    dashboard = team()
    assert dashboard.answer.verdict == "Probably"  # Watch, and the forecast reaches $1.5M
    assert dashboard.answer.line == (
        "Probably. A$900K won of A$1.5M this quarter. Forecast A$2.29M by 31 Dec. 3 deals have "
        "gone quiet."
    )
    assert [card.key for card in dashboard.kpis] == [
        "won_quarter",
        "pipeline_cover",
        "win_rate",
        "quiet_deals",
    ]
    assert [card.headline for card in dashboard.kpis] == [True, False, False, False]
    assert (dashboard.status, dashboard.status_word, dashboard.amber) == ("watch", "Watch", 1)
    assert (dashboard.key, dashboard.title, dashboard.scopes) == (
        "sales",
        "Sales pipeline",
        ["team", "me"],
    )
    assert dashboard.question == (
        "Will we hit this quarter's sales target, and which deals need a push?"
    )
    behind = team(sales_target_quarter_aud=D(5_000_000))
    assert behind.answer.line.startswith("Not yet. A$900K won of A$5M this quarter.")


def test_the_sales_pages_nudges() -> None:
    """PLAN-V31 choice 31. Won this quarter is A$900K against a A$1.01M pace (0.11 behind, Watch),
    so it is lit. Cover (2.32x) and the win rate (71.4%) are on track; Deals gone quiet is a
    count with no target."""
    assert [(card.key, card.lit, card.to_go_line, card.target_hit) for card in team().kpis] == [
        ("won_quarter", True, "A$600K to go", False),  # to the quarter's target, not the pace
        ("pipeline_cover", False, None, False),
        ("win_rate", False, None, False),
        ("quiet_deals", False, None, False),
    ]
    reached = team(sales_target_quarter_aud=D(800_000)).kpis
    won = reached[0]
    assert (won.status, won.to_go_line, won.target_hit) == ("on_track", None, True)
    assert not any(card.lit for card in reached)  # every target is on track
    mine = sales.build(SALES, me_who(KIM), "me", settings())
    assert not any(card.lit for card in mine.kpis)  # Just me: only the win rate, on track


def test_just_me_counts_my_own_deals_with_no_team_target() -> None:
    mine = sales.build(SALES, me_who(KIM), "me", settings())
    won, cover, rate, quiet = mine.kpis
    assert (won.value, won.target, won.target_line, won.pace, won.status) == (
        D(600_000),
        None,
        None,
        None,
        None,
    )  # w1 and w3
    assert won.note == "The quarter's target is the team's, so Just me has no target line."
    assert (cover.value, cover.value_text, cover.target_line, cover.status) == (
        None,
        "No target",
        None,
        None,
    )
    assert cover.note == (
        "Cover needs a target, and the quarter's target is the team's. Your open deals due by 31 "
        "Dec count A$990K toward the forecast."
    )
    assert (rate.value, quiet.value) == (D(75), D(1))  # o7 is Kim's
    assert mine.answer.verdict is None
    assert mine.answer.line == (
        "A$600K won this quarter. Forecast A$1.59M by 31 Dec. 1 deal has gone quiet."
    )
    assert pace_of(mine).target_line is None
    assert keys(mine.do_next) == ["quiet_deal:o7", "deal_follow_up:o3", "won_deal:w3"]
    assert stages_of(mine).value == D(2_050_000)  # o1, o3, o5, o7


# --- Notices ---------------------------------------------------------------------------------


def test_the_notices_say_what_couldnt_be_counted() -> None:
    assert team().notices == [
        "1 deal is at a stage our HubSpot copy doesn't know, so they don't count as open. A full "
        "HubSpot sync fills them in."
    ]
    no_stages = sales.build(
        sales_facts(stages_known=False), whole_team(), "team", settings()
    ).notices
    assert no_stages == [sales.NO_STAGES]
    empty = sales.build(sales_facts(), whole_team(), "team", settings())
    assert empty.notices == [sales.NO_DEALS]
    assert empty.answer.line == ("Not yet. A$0 won of A$1.5M this quarter. Forecast A$0 by 31 Dec.")
    closed = sales_facts(deals=(sales_deal("c1", "s1", KIM, "Archived", closed=True),))
    assert sales.build(closed, whole_team(), "team", settings()).notices == [
        "1 deal is at a stage HubSpot closes that isn't won or lost, so they don't count."
    ]


UNKNOWN_NOTICE = (
    "1 deal is at a stage our HubSpot copy doesn't know, so they don't count as open. A full "
    "HubSpot sync fills them in."
)


def test_a_won_deal_in_no_quarter_is_counted_in_the_notices() -> None:
    """w8 was won with no close date and no day it entered its stage: no quarter can count it, so
    the notices say how many. w9 has no close date but entered its stage on 2 Nov: that is its
    day, so it counts this quarter and needs no notice."""
    undated = sales_deal("w8", "s1", LEE, "Ordered - Contract Signed", closed=True, amount=100_000)
    staged = sales_deal(
        "w9", "s2", LEE, "Ordered - Contract Signed", closed=True, amount=50_000,
        entered=date(2026, 11, 2),
    )  # fmt: skip
    made = sales_facts(companies=SALES.companies, deals=(*SALES.deals, undated, staged))
    found = sales.build(made, whole_team(), "team", settings())
    assert found.kpis[0].value == D(950_000)  # w1 + w2 + w3 and w9; never w8
    assert sales.undated_won(made.deals) == 1
    assert found.notices == [
        UNKNOWN_NOTICE,
        "1 won deal has no close date in HubSpot, so it isn't counted in any quarter. Add its "
        "close date in HubSpot.",
    ]
    two = sales_facts(deals=(undated, replace(undated, id="w10")))
    assert sales.build(two, whole_team(), "team", settings()).notices == [
        "2 won deals have no close date in HubSpot, so they aren't counted in any quarter. Add "
        "their close dates in HubSpot."
    ]


def test_just_mes_notices_count_my_own_deals_only() -> None:
    """u1 (stage unknown) is Kim's; the undated win w8 is Lee's; Jo has neither."""
    undated = sales_deal("w8", "s1", LEE, "Ordered - Contract Signed", closed=True, amount=100_000)
    made = sales_facts(companies=SALES.companies, deals=(*SALES.deals, undated))
    assert sales.build(made, me_who(KIM), "me", settings()).notices == [UNKNOWN_NOTICE]
    assert sales.build(made, me_who(LEE), "me", settings()).notices == [
        "1 won deal has no close date in HubSpot, so it isn't counted in any quarter. Add its "
        "close date in HubSpot."
    ]
    assert sales.build(made, me_who(JO), "me", settings()).notices == []
    # Our copy's own gaps are the copy's, whoever asks.
    assert sales.build(sales_facts(), me_who(JO), "me", settings()).notices == [sales.NO_DEALS]


# --- A quarter's first day ---------------------------------------------------------------------

FIRST_DAY = datetime(2026, 10, 1, 0, 30, tzinfo=MELBOURNE)  # 30 minutes into the quarter


def first_day_facts(now: datetime = FIRST_DAY) -> SalesFacts:
    """One open deal due by 31 Dec (A$500K at 50%), in touch 2 days ago; nothing won yet."""
    return sales_facts(
        now=now,
        companies={"s1": company("s1", "Northwind")},
        deals=(
            sales_deal("o1", "s1", KIM, "Proposal Submitted - 50%", amount=500_000,
                       close=date(2026, 12, 15), contact=date(2026, 9, 29), order=8),
        ),
    )  # fmt: skip


def test_on_a_quarters_first_day_won_this_quarter_has_no_status_and_the_answer_says_why() -> None:
    """At 00:30 on 1 Oct the pace is A$0, so A$0 won isn't On track (and the answer isn't
    "Mostly. A$0 won of A$1.5M this quarter.")."""
    found = sales.build(first_day_facts(), whole_team(), "team", settings())
    won = found.kpis[0]
    assert (won.value, won.pace, won.pace_line) == (D(0), D(0), "Where we should be today: A$0")
    assert (won.status, won.status_word, won.amber) == (None, None, False)
    assert won.note == "The quarter started today, so there is no pace to judge it by yet."
    assert (found.status, found.answer.verdict) == (None, None)
    assert found.answer.line == (
        "The quarter started today: A$0 won of A$1.5M so far. Forecast A$250K by 31 Dec."
    )
    assert pace_of(found).days_gone == 0
    # The next day 1 of 92 days is gone: the pace is A$16.3K, so A$0 won is Behind again.
    next_day = sales.build(
        first_day_facts(FIRST_DAY + timedelta(days=1)), whole_team(), "team", settings()
    )
    assert (next_day.kpis[0].status, next_day.answer.verdict) == ("behind", "Not yet")
    assert next_day.kpis[0].note is None
    assert next_day.answer.line.startswith("Not yet. A$0 won of A$1.5M this quarter.")
    # Just me has no pace on any day: its answer is as before.
    mine = sales.build(first_day_facts(), me_who(KIM), "me", settings())
    assert mine.answer.line == "A$0 won this quarter. Forecast A$250K by 31 Dec."


# --- Only the buttons each person may use ----------------------------------------------------


def person(role: str, features: list[str], *, no_hubspot_user: bool = False) -> AuthContext:
    user = User(
        id=uuid.uuid4(),
        email="pat@example.test",
        name="Pat Sample",
        role=role,
        features=features,
        password_hash="$argon2id$not-a-real-hash",
        no_hubspot_user=no_hubspot_user,
    )
    return AuthContext(user=user, session=UserSession(user_id=user.id))


def actions_on(dashboard: DashboardOut) -> set[str]:
    rows = [
        *dashboard.do_next,
        *pace_of(dashboard).rows,
        *(row for bar in stages_of(dashboard).bars for row in bar.rows),
    ]
    return {item.action for row in rows for item in row.actions}


@pytest.mark.parametrize(
    ("role", "features", "kept"),
    [
        (
            "staff",
            ["dashboards.sales", "companies.deals"],
            {"move_date"},
        ),
        (
            "staff",
            ["dashboards.sales", "companies.call_logs"],
            {"draft_nudge", "set_reminder", "send_proposal", "draft_follow_up"},
        ),
        # Moving the date is a write in HubSpot (the Deals tab refuses a Viewer): no button.
        ("viewer", ["dashboards.sales", "companies.deals", "companies.call_logs"], set()),
    ],
)
def test_each_person_gets_only_the_sales_buttons_they_may_use(
    role: str, features: list[str], kept: set[str]
) -> None:
    dashboard = team()
    every = {"move_date", "draft_nudge", "set_reminder", "send_proposal", "draft_follow_up"}
    assert actions_on(dashboard) == every
    assert actions.for_person(dashboard, person("admin", [])) is dashboard
    narrowed = actions.for_person(dashboard, person(role, features))
    assert actions_on(narrowed) == kept
    assert keys(narrowed.do_next) == keys(dashboard.do_next)  # every row keeps its place


def test_no_hubspot_user_gets_no_reminder_but_keeps_the_cards_that_ask_for_a_teammate() -> None:
    """A reminder for itself is refused (409 `no_hubspot_user`); a nudge, the proposal and a
    follow-up open the Assistant's card, which asks it for a teammate."""
    every_tick = ["dashboards.sales", "companies.deals", "companies.call_logs"]
    marked = actions.for_person(team(), person("staff", every_tick, no_hubspot_user=True))
    assert actions_on(marked) == {"move_date", "draft_nudge", "send_proposal", "draft_follow_up"}


def test_a_deal_closed_long_ago_is_left_out_of_the_windows() -> None:
    """l3 was lost on 1 Jun: in the facts (200 days back), in no window."""
    index = index_of()
    lost = index.closed_between("lost", whole_team(), date(2026, 1, 1), date(2026, 12, 31))
    assert [deal.id for deal in lost] == ["l3", "l2", "l1"]  # the oldest first
    assert NOW - timedelta(days=200) < datetime(2026, 6, 1, tzinfo=UTC)


def test_won_is_read_by_cores_rule_that_ops_reads_too() -> None:
    """PLAN-V35 T4-2: the won rule moved to core, so Reporting and Ops never disagree."""
    from apps.dashboards import stages
    from core.hubspot import deal_stages

    assert stages.WON_WORDS is deal_stages.WON_WORDS
    for label in ("Ordered - Contract Signed", "Contract Sent", "Closed Lost", None):
        assert (stages.bucket_of(label, None) == "won") is deal_stages.is_won_stage(label)
    assert stages.SALES_PIPELINES is deal_stages.SALES_PIPELINES
    # Reporting's Sales pipeline counts both pipelines; Ops makes jobs from the main one only.
    assert stages.is_sales_pipeline("Whales Pipeline") is True
    assert deal_stages.is_main_pipeline("Whales Pipeline") is False
