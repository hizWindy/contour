"""PLAN-V38 T7-1: the Strategy meeting report. Its four KPIs, the two charts, Do next, the answer
line and who gets the links, each worked out by hand from the made-up list and meetings below.
Fast: pure code over facts.

Today is Thu 17 Dec 2026, and the last meeting was Tue 15 Dec. This quarter is Oct to Dec 2026:
A$3.3M in 3 projects (one with no value), A$300K less than on the last meeting's list.

| Project | Section | Value | Its date | On the last list | Who to ask |
| --- | --- | --- | --- | --- | --- |
| Northwind fit-out | BD this quarter | A$2.1M | 22 Dec | 12 Dec: 10 days later | Jo |
| Northwind level 3 | BD this quarter | none | 5 Dec | 5 Dec | Jo |
| Northwind HQ | BD focus follow-up | A$3M | 1 May 2027 | 1 May 2027 | Jo |
| Northwind warehouse | CR this quarter | A$1.2M | 30 Dec | 30 Dec | Sam |
| Northwind store | CR next quarter | A$850K | 15 Feb 2027 | 20 Dec: 57 days later | Sam |

The store's date left this quarter. Jo and Sam are Jo Sample and Sam Sample.

The last 4 meetings, the newest first: 15 Dec (7 of 9 ready; 1 of 2 actions on time), 8 Dec (8 of
8; 3 of 3), 1 Dec (6 of 8; 1 of 2) and 24 Nov (7 of 7; 1 of 1). Two actions are late: one agreed
on 1 Dec, due 4 Dec (Northwind warehouse, Sam), and one agreed on 15 Dec, due 16 Dec (Northwind
fit-out, Jo).
"""

from dataclasses import replace
from datetime import UTC, date, datetime
from decimal import Decimal as D

from apps.dashboards import actions, strategy
from apps.dashboards.modules import MODULES, STRATEGY, check_modules, ordered
from apps.dashboards.schemas import BarsChart, DashboardOut, KpiOut
from core.dashboard_facts import (
    KeyProjectFact,
    KeySectionFact,
    LateActionFact,
    StrategyFacts,
    StrategyMeetingFact,
)

NOW = datetime(2026, 12, 17, 1, 0, tzinfo=UTC)  # 12 pm on Thu 17 Dec in Melbourne
TODAY = date(2026, 12, 17)
LAST_ON = date(2026, 12, 15)
TAB = "/strategy-meeting"


def project(
    key: str, name: str, section: str, cents: int | None, on: date, **values: object
) -> KeyProjectFact:
    made = KeyProjectFact(
        id=key,
        deal_name=name,
        company_name="Northwind",
        section=section,
        amount_cents=cents,
        date_on=on,
        slipped_from=None,
        left_quarter=False,
        owner_name="Sam Sample" if section.startswith("cr") else "Jo Sample",
    )
    return replace(made, **values)  # type: ignore[arg-type]


def section(key: str, name: str, count: int, cents: int, no_value: int = 0) -> KeySectionFact:
    return KeySectionFact(key=key, name=name, count=count, total_cents=cents, no_value=no_value)


def meeting(
    key: str, on: date, projects: int, ready: int, judged: int, on_time: int
) -> StrategyMeetingFact:
    return StrategyMeetingFact(
        id=key,
        meeting_on=on,
        projects=projects,
        ready=ready,
        actions_judged=judged,
        actions_on_time=on_time,
    )


PROJECTS = (
    project(
        "p9",
        "Northwind fit-out",
        "bd_now",
        210_000_000,
        date(2026, 12, 22),
        slipped_from=date(2026, 12, 12),
    ),
    project("p10", "Northwind level 3", "bd_now", None, date(2026, 12, 5)),
    project("p13", "Northwind HQ", "bd_focus", 300_000_000, date(2027, 5, 1)),
    project("p12", "Northwind warehouse", "cr_now", 120_000_000, date(2026, 12, 30)),
    project(
        "p11",
        "Northwind store",
        "cr_next",
        85_000_000,
        date(2027, 2, 15),
        slipped_from=date(2026, 12, 20),
        left_quarter=True,
    ),
)
SECTIONS = (
    section("bd_now", "To handover/strategy this quarter", 2, 210_000_000, 1),
    section("bd_next", "To handover/strategy next quarter", 0, 0),
    section("bd_focus", "Focus follow-up projects", 1, 300_000_000),
    section("cr_now", "To contract this quarter", 1, 120_000_000),
    section("cr_next", "To contract next quarter", 1, 85_000_000),
)
MEETINGS = (
    meeting("m4", LAST_ON, 9, 7, 2, 1),
    meeting("m3", date(2026, 12, 8), 8, 8, 3, 3),
    meeting("m2", date(2026, 12, 1), 8, 6, 2, 1),
    meeting("m1", date(2026, 11, 24), 7, 7, 1, 1),
)
LATE = (
    LateActionFact(
        id="a1",
        meeting_on=date(2026, 12, 1),
        due_on=date(2026, 12, 4),
        deal_name="Northwind warehouse",
        company_name="Northwind",
        owner_name="Sam Sample",
    ),
    LateActionFact(
        id="a2",
        meeting_on=LAST_ON,
        due_on=date(2026, 12, 16),
        deal_name="Northwind fit-out",
        company_name="Northwind",
        owner_name="Jo Sample",
    ),
)
FACTS = StrategyFacts(
    today=TODAY,
    quarter_words="Oct to Dec 2026",
    quarter_count=3,
    quarter_cents=330_000_000,
    quarter_no_value=1,
    quarter_change_cents=-30_000_000,
    sections=SECTIONS,
    projects=PROJECTS,
    meetings=MEETINGS,
    late_actions=LATE,
)
# Before the first meeting ends: the same list, no change, no slip and no meeting.
FIRST = replace(
    FACTS,
    quarter_change_cents=None,
    projects=tuple(replace(found, slipped_from=None, left_quarter=False) for found in PROJECTS),
    meetings=(),
    late_actions=(),
)


def build(facts: StrategyFacts | None = FACTS) -> DashboardOut:
    return strategy.build(facts, "team", NOW)


def kpi(dashboard: DashboardOut, key: str) -> KpiOut:
    return next(card for card in dashboard.kpis if card.key == key)


def charts(dashboard: DashboardOut) -> tuple[BarsChart, BarsChart]:
    sections, slipped = dashboard.charts
    assert isinstance(sections, BarsChart) and isinstance(slipped, BarsChart)
    return sections, slipped


# --- The cards -----------------------------------------------------------------------------------


def test_the_four_kpis_from_made_up_meetings() -> None:
    dashboard = build()
    assert [card.key for card in dashboard.kpis] == [
        "quarter_total",
        "dates_slipped",
        "actions_on_time",
        "updates_ready",
    ]
    total = kpi(dashboard, "quarter_total")
    assert (total.name, total.period, total.unit, total.value, total.value_text) == (
        "This quarter, BD and CR",
        "Oct to Dec 2026",
        "aud",
        D("3300000"),
        "A$3.3M",
    )
    assert (total.change, total.change_line) == (D("-300000"), "Down A$300K since 15 Dec")
    assert (total.status, total.target, total.headline) == (None, None, True)
    assert total.note == "3 projects, 1 with no value."
    assert total.trend == []

    slipped = kpi(dashboard, "dates_slipped")
    assert (slipped.value, slipped.value_text, slipped.period) == (D(2), "2", "Since 15 Dec")
    assert (slipped.status, slipped.status_word, slipped.amber) == ("needs_you", "Needs you", True)
    assert slipped.note == "1 of them left this quarter."

    done = kpi(dashboard, "actions_on_time")
    assert (done.value, done.target, done.value_text, done.period) == (
        D(6),
        D(8),
        "6",
        "Last 4 meetings",
    )
    assert done.target_line == "All 8 done on time"
    assert (done.status, done.amber) == ("behind", True)  # 6 of 8 is more than 15% short
    assert done.note == "2 are open and past their day."

    ready = kpi(dashboard, "updates_ready")
    assert (ready.value, ready.target, ready.period, ready.target_line) == (
        D(7),
        D(9),
        "Meeting on 15 Dec",
        "All 9 ready",
    )
    assert ready.status == "behind"
    # One card lit: the furthest behind, 2 of 8 short against 2 of 9.
    assert [card.lit for card in dashboard.kpis] == [False, False, True, False]
    # Each card's meaning, then its period: the website joins them ("..., since 15 Dec.").
    assert [(card.meaning, card.period) for card in dashboard.kpis] == [
        (
            "The key projects' value, Business development and Client relations together, as "
            "Key projects adds it up",
            "Oct to Dec 2026",
        ),
        ("Key projects whose date moved later", "Since 15 Dec"),
        ("Actions done by their day, out of those done or past their day", "Last 4 meetings"),
        ("Key projects whose update was ready at the start", "Meeting on 15 Dec"),
    ]


def test_each_card_goes_by_the_rule_every_report_uses() -> None:
    cases = [  # (on time, judged, ready, of), the statuses
        ((8, 8, 9, 9), ("on_track", "on_track")),
        ((7, 8, 8, 9), ("watch", "watch")),  # 12.5% and 11% short: less than 15%
        ((6, 8, 7, 9), ("behind", "behind")),
    ]
    for (on_time, judged, ready, of), expected in cases:
        last = replace(MEETINGS[0], ready=ready, projects=of)
        found = build(
            replace(
                FACTS,
                meetings=(replace(last, actions_judged=judged, actions_on_time=on_time),),
            )
        )
        statuses = (kpi(found, "actions_on_time").status, kpi(found, "updates_ready").status)
        assert statuses == expected, (on_time, judged, ready, of)
    calm = build(replace(FACTS, projects=FIRST.projects))
    assert kpi(calm, "dates_slipped").status == "on_track"  # none slipped
    assert kpi(calm, "dates_slipped").value_text == "0"


def test_fewer_meetings_and_none_due_yet() -> None:
    one = build(
        replace(
            FACTS,
            meetings=(replace(MEETINGS[0], actions_judged=0, actions_on_time=0),),
            late_actions=(),
        )
    )
    done = kpi(one, "actions_on_time")
    assert (done.value, done.value_text, done.period, done.status) == (
        None,
        "None due yet",
        "Last meeting",
        None,
    )
    assert done.note == "An action counts once it is done or past its day."
    two = build(replace(FACTS, meetings=MEETINGS[:2]))
    assert kpi(two, "actions_on_time").period == "Last 2 meetings"
    # The card says its meaning, then its period: "..., last 2 meetings."
    assert kpi(two, "actions_on_time").meaning == (
        "Actions done by their day, out of those done or past their day"
    )
    empty_list = build(replace(FACTS, meetings=(replace(MEETINGS[0], projects=0, ready=0),)))
    assert kpi(empty_list, "updates_ready").value_text == "No key projects then"
    same = build(replace(FACTS, quarter_change_cents=0))
    assert kpi(same, "quarter_total").change_line == "No change since 15 Dec"
    up = build(replace(FACTS, quarter_change_cents=25_000_000))
    assert kpi(up, "quarter_total").change_line == "Up A$250K since 15 Dec"


def test_before_the_first_meeting_it_says_not_enough_meetings_yet() -> None:
    dashboard = build(FIRST)
    total = kpi(dashboard, "quarter_total")
    assert (total.value_text, total.change, total.change_line) == ("A$3.3M", None, None)
    for key in ("dates_slipped", "actions_on_time", "updates_ready"):
        card = kpi(dashboard, key)
        assert (card.value, card.value_text, card.status, card.period) == (
            None,
            "Not enough meetings yet",
            None,
            None,
        ), key
    assert dashboard.answer.verdict is None
    assert dashboard.answer.line == (
        "Not enough meetings yet. This quarter's key projects add up to A$3.3M."
    )
    assert (dashboard.status, dashboard.amber, dashboard.do_next, dashboard.notices) == (
        None,
        0,
        [],
        [],
    )
    _, slipped = charts(dashboard)
    assert (slipped.title, slipped.bars) == ("Dates slipped", [])
    # With no period, each meaning says which meetings.
    assert [card.meaning for card in dashboard.kpis[1:]] == [
        "Key projects whose date moved later since the last meeting",
        "Actions from the last 4 meetings done by their day, out of those done or past their day",
        "Key projects whose update was ready when the last meeting started",
    ]


def test_each_card_opens_the_list_behind_it() -> None:
    links = [card.link for card in build().kpis]
    assert links == [
        TAB,  # Key projects, whose This quarter tile is the same total
        f"{TAB}?changed=1",  # Key projects, showing only what changed since the last meeting
        f"{TAB}/actions?view=everyone",
        f"{TAB}/updates?tab=team",
    ]
    # Before the first meeting nothing has changed since one: Dates slipped opens Key projects.
    assert [card.link for card in build(FIRST).kpis] == [TAB, TAB, *links[2:]]


# --- The charts ----------------------------------------------------------------------------------


def test_each_sections_total_links_to_its_tab_of_key_projects() -> None:
    sections, _ = charts(build())
    assert sections.title == "Key projects by section"
    assert sections.how_to_read == (
        "Each bar is a section's total, as Key projects adds it up. Click a bar to see its "
        "projects."
    )
    assert [(bar.label, bar.value_text, bar.link) for bar in sections.bars] == [
        ("BD · handover/strategy this quarter", "A$2.1M", TAB),
        ("BD · handover/strategy next quarter", "A$0", TAB),
        ("BD · focus follow-up", "A$3M", TAB),
        ("CR · contract this quarter", "A$1.2M", f"{TAB}?tab=cr"),
        ("CR · contract next quarter", "A$850K", f"{TAB}?tab=cr"),
    ]
    assert [bar.value for bar in sections.bars] == [
        D("2100000"),
        D(0),
        D("3000000"),
        D("1200000"),
        D("850000"),
    ]


def test_the_dates_that_slipped_most_days_first_each_opening_its_project() -> None:
    _, slipped = charts(build())
    assert slipped.title == "Dates slipped since 15 Dec"
    assert [(bar.label, bar.value, bar.value_text, bar.link) for bar in slipped.bars] == [
        ("Northwind store", D(57), "57 days later", f"{TAB}?project=p11&tab=cr"),
        ("Northwind fit-out", D(10), "10 days later", f"{TAB}?project=p9"),
    ]
    many = tuple(
        project(
            f"x{n}",
            f"Northwind {n:02}",
            "bd_now",
            None,
            date(2026, 12, 20),
            slipped_from=date(2026, 12, 20 - n % 7 - 1),
        )
        for n in range(30)
    )
    _, long = charts(build(replace(FACTS, projects=many)))
    assert (len(long.bars), long.more) == (25, 5)


# --- Do next -------------------------------------------------------------------------------------


def test_do_next_takes_slipped_dates_and_late_actions_in_turn() -> None:
    rows = build().do_next
    assert [(row.kind, row.company.name, row.owner, row.line) for row in rows] == [
        (
            "slipped_project",
            "Northwind store",
            "Sam Sample",
            "Date moved from 20 Dec to 15 Feb: 57 days later. It left this quarter.",
        ),
        (
            "late_action",
            "Northwind warehouse",
            "Sam Sample",
            "Agreed 1 Dec, due 4 Dec. 13 days late.",
        ),
        (
            "slipped_project",
            "Northwind fit-out",
            "Jo Sample",
            "Date moved from 12 Dec to 22 Dec: 10 days later.",
        ),
        ("late_action", "Northwind fit-out", "Jo Sample", "Agreed 15 Dec, due 16 Dec. 1 day late."),
    ]
    assert [row.company.link for row in rows] == [
        f"{TAB}?project=p11&tab=cr",
        f"{TAB}/actions?view=everyone",
        f"{TAB}?project=p9",
        f"{TAB}/actions?view=everyone",
    ]
    assert all(row.actions == [] and row.company.hubspot_id == "" for row in rows)
    assert len({row.key for row in rows}) == 4
    many = replace(FACTS, late_actions=tuple(replace(LATE[0], id=f"a{n}") for n in range(20)))
    assert len(build(many).do_next) == 8


# --- Who gets the links --------------------------------------------------------------------------


def test_someone_who_can_open_the_tab_gets_every_link_and_hint() -> None:
    dashboard = build()
    assert strategy.for_reader(dashboard, opens=True) is dashboard


def test_someone_who_cant_open_the_tab_gets_the_numbers_with_no_way_in() -> None:
    dashboard = build()
    before = dashboard.model_dump(mode="json")
    fitted = strategy.for_reader(dashboard, opens=False)
    sections, slipped = charts(fitted)
    assert [card.link for card in fitted.kpis] == [None] * 4
    assert [bar.link for bar in (*sections.bars, *slipped.bars)] == [None] * 7
    assert sections.how_to_read == "Each bar is a section's total, as Key projects adds it up."
    assert slipped.how_to_read == (
        "Each bar is a key project whose date moved later since the last meeting, by how many days."
    )
    assert [row.company.link for row in fitted.do_next] == [None] * 4
    assert "/strategy-meeting" not in fitted.model_dump_json()
    assert "Click" not in fitted.model_dump_json()
    # Everything else is the same: the numbers, the words and the rows.
    plain = fitted.model_dump(mode="json")
    for found in (*before["kpis"], *plain["kpis"]):
        found.pop("link")
    for chart in (*before["charts"], *plain["charts"]):
        chart.pop("how_to_read")
        for bar in chart["bars"]:
            bar.pop("link")
    for found in (*before["do_next"], *plain["do_next"]):
        found["company"].pop("link")
    assert plain == before
    # The copy counted for everyone (the 5-minute memory) is not changed.
    assert dashboard.kpis[0].link == TAB


def test_only_an_address_into_the_tab_is_taken_off() -> None:
    dashboard = build()
    other = dashboard.model_copy(
        update={"kpis": [dashboard.kpis[0].model_copy(update={"link": "/ops/jobs?open=true"})]}
    )
    assert strategy.for_reader(other, opens=False).kpis[0].link == "/ops/jobs?open=true"
    # Another report's chart is left alone, even with a key like this report's.
    ops_like = dashboard.model_copy(update={"key": "ops"})
    assert strategy.for_reader(ops_like, opens=False).charts == ops_like.charts
    assert strategy.opens_tab(TAB) and strategy.opens_tab(f"{TAB}?changed=1")
    assert strategy.opens_tab(f"{TAB}/actions?view=everyone")
    assert not strategy.opens_tab("/strategy-meetings") and not strategy.opens_tab(None)


# --- The answer line, the notices and the whole report -------------------------------------------


def test_the_answer_says_the_total_the_slips_the_actions_and_the_updates() -> None:
    dashboard = build()
    assert dashboard.question == "Are the key projects on track this quarter?"
    assert dashboard.answer.verdict == "Not yet"
    assert dashboard.answer.line == (
        "Not yet. This quarter's key projects add up to A$3.3M, down A$300K since 15 Dec. 2 dates "
        "slipped since 15 Dec, 1 out of this quarter. 6 of 8 actions from the last 4 meetings "
        "were done on time. 7 of 9 updates were ready at the last meeting."
    )
    # Its status is the worst of its cards'; the headline has none.
    assert (dashboard.status, dashboard.status_word, dashboard.amber) == (
        "needs_you",
        "Needs you",
        3,
    )


def test_the_answer_for_other_states() -> None:
    calm = replace(
        FACTS,
        projects=FIRST.projects,
        quarter_change_cents=0,
        meetings=(replace(MEETINGS[0], ready=9, actions_judged=1, actions_on_time=1),),
        late_actions=(),
    )
    found = build(calm)
    assert found.answer.line == (
        "On track. This quarter's key projects add up to A$3.3M, the same as on 15 Dec. No date "
        "slipped since 15 Dec. 1 of 1 action from the last meeting was done on time. 9 of 9 "
        "updates were ready at the last meeting."
    )
    assert (found.status, found.amber) == ("on_track", 0)
    mostly = build(replace(calm, meetings=(replace(MEETINGS[0], ready=8, actions_judged=0),)))
    assert mostly.answer.line == (
        "Mostly. This quarter's key projects add up to A$3.3M, the same as on 15 Dec. No date "
        "slipped since 15 Dec. 8 of 9 updates were ready at the last meeting."
    )
    up = build(replace(calm, quarter_change_cents=10_000_000))
    assert "A$3.3M, up A$100K since 15 Dec." in up.answer.line
    none = build(replace(FIRST, quarter_count=0, quarter_cents=0, quarter_no_value=0))
    assert none.answer.line == "Not enough meetings yet. No key projects this quarter."
    assert kpi(none, "quarter_total").note == "No key projects this quarter."


def test_a_total_from_another_quarter_has_no_change_and_says_why() -> None:
    dashboard = build(replace(FACTS, quarter_change_cents=None))
    assert kpi(dashboard, "quarter_total").change_line is None
    assert dashboard.notices == [
        "The last meeting was in another quarter, so this quarter's total has no change to show "
        "yet."
    ]
    assert "since 15 Dec." not in dashboard.answer.line.split(".")[1]


def test_with_no_project_that_keeps_key_projects_the_report_says_so() -> None:
    dashboard = build(None)
    assert dashboard.notices == [
        "The Strategy meeting isn't switched on here, so there are no key projects."
    ]
    assert kpi(dashboard, "quarter_total").value_text == "A$0"
    assert kpi(dashboard, "quarter_total").period is None
    assert dashboard.do_next == []


def test_the_report_is_whole_team_only_and_last_in_the_menu() -> None:
    dashboard = build()
    assert (dashboard.key, dashboard.title, dashboard.scope, dashboard.scopes) == (
        "strategy",
        "Strategy meeting",
        "team",
        ["team"],
    )
    assert [module.key for module in ordered(MODULES)][-2:] == ["ops", "strategy"]
    assert (STRATEGY.feature, STRATEGY.scopes, STRATEGY.hidden) == (
        "dashboards.strategy",
        ("team",),
        True,
    )
    check_modules()
    # No row has a button, so nothing is taken away for anyone.
    assert actions.for_person(dashboard, None) is dashboard
    assert "Dashboard" not in dashboard.model_dump_json()
    assert "Claude" not in dashboard.model_dump_json()
