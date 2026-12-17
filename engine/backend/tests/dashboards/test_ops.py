"""PLAN-V35 T4-4: the Ops report. Its four KPIs, the two charts, Do next, the answer line and the
notices, each worked out by hand from the made-up jobs below. Fast: pure code over facts.

Today is Wed 2 Dec 2026. Six open jobs:

| Job | Stage | Agreed | Handover day | Late | Budget | Spent | Done |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Northwind | On site | 18 Dec | 23 Dec | 5 days | A$1.25M | A$1M (80%) | 60% |
| Sample Logistics Pty Ltd | Handover | 4 Dec | 4 Dec | no | A$480K | A$500K (104.2%) | 95% |
| Sample Freight | Ordering | 30 Nov | 30 Nov | 2 days | none | A$10K | 10% |
| Sample Legal | Design and approvals | none | none | no | A$200K | A$0 (0%) | 0% |
| Sample Dental | On site | 20 Dec | 15 Dec | no | A$300K | A$90K (30%) | 50% |
| Sample Bakery | Handover | 8 Dec | 8 Dec | no | A$100K | A$100K (100%) | 100% |

Two Done jobs: Sample Vets (handed over 1 Dec) and Sample Florist (20 Nov). Four variations wait:
Sample Vets' A$2,000 (sent 5 Nov, 27 days), Northwind's A$12,000 (10 Nov, 22 days) and A$3,000
(28 Nov, 4 days), and Sample Dental's credit of A$5,000 (1 Dec, 1 day): A$12,000 in all.
"""

import uuid
from dataclasses import replace
from datetime import UTC, date, datetime
from decimal import Decimal as D
from typing import Any

import pytest

from apps.dashboards import actions, ops
from apps.dashboards.modules import MODULES, OPS, check_modules, ordered
from apps.dashboards.schemas import BarsChart, DashboardOut, KpiOut, ProgressChart
from core.config import Settings
from core.dashboard_facts import JobFact, JobFacts, WaitingVariation

NOW = datetime(2026, 12, 2, 10, 0, tzinfo=UTC)  # 9 pm on Wed 2 Dec in Melbourne
TODAY = date(2026, 12, 2)
STAGES = (
    ("design_approvals", "Design and approvals"),
    ("ordering", "Ordering"),
    ("on_site", "On site"),
    ("handover", "Handover"),
)
LABELS = {**dict(STAGES), "done": "Done"}
JO = uuid.UUID(int=1)


def job(key: str, client: str, stage: str, **values: Any) -> JobFact:
    made = JobFact(
        id=key,
        client_name=client,
        site_address="",
        hubspot_company_id=None,
        manager_id=None,
        manager_name=None,
        stage=stage,
        stage_label=LABELS[stage],
        open=stage != "done",
        agreed_handover=None,
        handover_day=None,
        handed_over_on=None,
        late=False,
        days_late=0,
        budget_cents=None,
        spent_cents=0,
        percent_done=0,
        over_budget=False,
    )
    return replace(made, **values)


def waits(key: str, dollars: int, sent: date) -> WaitingVariation:
    return WaitingVariation(id=key, amount_cents=dollars * 100, sent_on=sent)


JOBS = (
    job(
        "a",
        "Northwind",
        "on_site",
        site_address="Level 3, 1 Sample Street, Melbourne",
        hubspot_company_id="301",
        manager_id=JO,
        manager_name="Jo Sample",
        agreed_handover=date(2026, 12, 18),
        handover_day=date(2026, 12, 23),
        late=True,
        days_late=5,
        budget_cents=125_000_000,
        spent_cents=100_000_000,
        percent_done=60,
        waiting=(waits("v1", 12_000, date(2026, 11, 10)), waits("v2", 3_000, date(2026, 11, 28))),
    ),
    job(
        "b",
        "Sample Logistics Pty Ltd",
        "handover",
        manager_name="Pat Sample",
        agreed_handover=date(2026, 12, 4),
        handover_day=date(2026, 12, 4),
        budget_cents=48_000_000,
        spent_cents=50_000_000,
        percent_done=95,
        over_budget=True,
    ),
    job(
        "c",
        "Sample Freight",
        "ordering",
        agreed_handover=date(2026, 11, 30),
        handover_day=date(2026, 11, 30),
        late=True,
        days_late=2,
        spent_cents=1_000_000,
        percent_done=10,
    ),
    job("d", "Sample Legal", "design_approvals", budget_cents=20_000_000),
    job(
        "e",
        "Sample Dental",
        "on_site",
        agreed_handover=date(2026, 12, 20),
        handover_day=date(2026, 12, 15),
        budget_cents=30_000_000,
        spent_cents=9_000_000,
        percent_done=50,
        waiting=(waits("v3", -5_000, date(2026, 12, 1)),),
    ),
    job(
        "f",
        "Sample Bakery",
        "handover",
        agreed_handover=date(2026, 12, 8),
        handover_day=date(2026, 12, 8),
        budget_cents=10_000_000,
        spent_cents=10_000_000,
        percent_done=100,
    ),
    # Done: never late, and not in the over budget count, whatever it spent.
    job(
        "g",
        "Sample Vets",
        "done",
        handover_day=date(2026, 12, 1),
        handed_over_on=date(2026, 12, 1),
        budget_cents=5_000_000,
        spent_cents=6_000_000,
        percent_done=100,
        over_budget=True,
        waiting=(waits("v4", 2_000, date(2026, 11, 5)),),
    ),
    job(
        "h",
        "Sample Florist",
        "done",
        handover_day=date(2026, 11, 20),
        handed_over_on=date(2026, 11, 20),
        percent_done=100,
    ),
)
FACTS = JobFacts(today=TODAY, stages=STAGES, jobs=JOBS)


def settings(**values: Any) -> Settings:
    return Settings(_env_file=None, **values)


def build(facts: JobFacts | None = FACTS, **values: Any) -> DashboardOut:
    return ops.build(facts, "team", settings(**values), NOW)


def cards(dashboard: DashboardOut) -> dict[str, KpiOut]:
    return {card.key: card for card in dashboard.kpis}


def only(*keep: str) -> JobFacts:
    return replace(FACTS, jobs=tuple(found for found in JOBS if found.id in keep))


# --- The four KPIs -------------------------------------------------------------------------------


def test_jobs_on_time_is_the_open_jobs_that_arent_late_out_of_all_open_jobs() -> None:
    found = cards(build())["jobs_on_time"]
    # 6 open jobs; Northwind and Sample Freight are late: 4 of 6. The 4 is the number, the 6 its
    # target, as every report sends "n of m": the words are the number alone.
    assert (found.name, found.value, found.value_text) == ("Jobs on time", D(4), "4")
    assert (found.target, found.target_line) == (D(6), "All 6 open jobs on time")
    # 4 is more than 15% short of 6: Behind.
    assert (found.status, found.status_word, found.amber) == ("behind", "Behind", True)
    assert (found.headline, found.unit, found.period) == (True, "count", None)
    assert found.note == "1 has no agreed handover date yet, so it counts as on time."
    assert found.link == "/ops/jobs?open=true&late=false"
    assert (found.trend, found.change, found.change_line) == ([], None, None)


@pytest.mark.parametrize(
    ("keep", "value", "out_of", "value_text", "status"),
    [
        (("b", "d", "e", "f"), D(4), D(4), "4", "on_track"),  # none late
        (("a", "b", "d", "e", "f", "g"), D(4), D(5), "4", "behind"),  # 1 of 5 late: 20% short
        (("c",), D(0), D(1), "0", "behind"),
        (("g", "h"), None, None, "No open jobs", None),  # only Done jobs: nothing to judge
        ((), None, None, "No open jobs", None),
    ],
)
def test_jobs_on_time_goes_by_the_shared_status_rule(
    keep: tuple[str, ...], value: D | None, out_of: D | None, value_text: str, status: str | None
) -> None:
    found = cards(build(only(*keep)))["jobs_on_time"]
    assert (found.value, found.target) == (value, out_of)
    assert (found.value_text, found.status) == (value_text, status)
    # No open job: no target line either, so the card shows the words alone.
    assert (found.target_line is None) is (out_of is None)


def test_a_cards_words_are_its_number_alone() -> None:
    """The website shows `value_text` as the number and never splits it: "out of" is the
    target's, and anything more is the target line's or the note's."""
    for facts in (FACTS, only("e"), only("b"), only("c", "h"), only()):
        for found in build(facts).kpis:
            if found.value is None:
                assert found.value_text == "No open jobs", found.key
                continue
            assert " " not in found.value_text, (found.key, found.value_text)
            assert found.value_text.lstrip("-").startswith(("A$", *"0123456789")), found.key


def test_one_late_job_in_seven_is_a_watch() -> None:
    more = tuple(job(f"x{n}", f"Sample Company {n}", "on_site") for n in range(6))
    facts = replace(FACTS, jobs=(JOBS[0], *more))  # Northwind is late: 6 of 7, 14% short
    found = cards(build(facts))["jobs_on_time"]
    assert (found.value, found.target, found.status) == (D(6), D(7), "watch")


def test_jobs_over_budget_counts_open_jobs_only() -> None:
    found = cards(build())["jobs_over_budget"]
    # Sample Logistics has spent A$500K of A$480K. Sample Vets is over too, but Done.
    assert (found.value, found.value_text) == (D(1), "1")
    assert (found.status, found.status_word) == ("needs_you", "Needs you")
    assert found.note == "A$20K over in all."
    assert found.link == "/ops/jobs?open=true&over_budget=true"
    none = cards(build(only("a", "d", "g")))["jobs_over_budget"]
    assert (none.value, none.status, none.note) == (D(0), "on_track", None)


def test_variations_waiting_is_the_dollars_and_how_many() -> None:
    found = cards(build())["variations_waiting"]
    # 2,000 + 12,000 + 3,000 - 5,000 (a credit) = 12,000, in 4 variations.
    assert (found.value, found.unit) == (D(12_000), "aud")
    assert (found.value_text, found.target) == ("A$12K", None)
    # The oldest (Sample Vets', sent 5 Nov) has waited 27 days: past the 14 set in Admin.
    assert (found.status, found.note) == (
        "needs_you",
        "4 variations. The oldest has waited 27 days.",
    )
    assert found.link == "/ops/jobs?variations_waiting=true"
    # With 30 days set, 27 isn't old yet.
    assert cards(build(ops_variation_waiting_days=30))["variations_waiting"].status == "on_track"
    young = cards(build(only("e")))["variations_waiting"]
    assert (young.value_text, young.status, young.note) == (
        "-A$5,000",
        "on_track",
        "1 variation. The oldest has waited 1 day.",
    )
    none = cards(build(only("b")))["variations_waiting"]
    assert (none.value, none.value_text, none.status, none.note) == (
        D(0),
        "A$0",
        "on_track",
        "No variation is waiting.",
    )


def test_handovers_this_month_says_done_and_due() -> None:
    found = cards(build())["handovers_month"]
    # Done in December: Sample Vets (1 Dec). Sample Florist was November's. Due in December:
    # Northwind (23), Sample Logistics (4), Sample Dental (15) and Sample Bakery (8). Sample
    # Freight's date was 30 Nov.
    # 1 done, out of 5 done or due this month. It has no status: some still to come isn't behind.
    assert (found.value, found.value_text, found.period) == (D(1), "1", "December 2026")
    assert (found.target, found.target_line) == (D(5), "5 this month: 1 done, 4 due")
    assert (found.status, found.status_word, found.amber, found.note) == (None, None, False, None)
    assert found.link == "/ops/jobs?handover_from=2026-12-01&handover_to=2026-12-31"
    # On 10 Dec, two of those still due are past their date.
    later = cards(build(replace(FACTS, today=date(2026, 12, 10))))["handovers_month"]
    assert later.note == "2 of those due are past their date."
    # Sample Freight's date was November's and Sample Florist was handed over then: none.
    none = cards(build(only("c", "h")))["handovers_month"]
    assert (none.value, none.value_text, none.target, none.target_line) == (D(0), "0", None, None)
    assert none.note == "No handover is done or due this month."
    # Only done ones: all of them, with nothing still to come.
    done = cards(build(only("g")))["handovers_month"]
    assert (done.value, done.target, done.target_line) == (
        D(1),
        D(1),
        "1 this month: 1 done, 0 due",
    )


def test_at_most_one_card_is_lit_the_one_furthest_behind() -> None:
    dashboard = build()
    assert [card.key for card in dashboard.kpis] == [
        "jobs_on_time",
        "jobs_over_budget",
        "variations_waiting",
        "handovers_month",
    ]
    assert [card.lit for card in dashboard.kpis] == [True, False, False, False]
    assert (dashboard.status, dashboard.status_word, dashboard.amber) == ("behind", "Behind", 3)


# --- The charts ----------------------------------------------------------------------------------


def test_open_jobs_by_stage_links_each_bar_to_the_jobs_list() -> None:
    chart = build().charts[0]
    assert isinstance(chart, BarsChart)
    assert (chart.key, chart.title) == ("jobs_by_stage", "Open jobs by stage")
    assert [(bar.key, bar.label, bar.value, bar.link) for bar in chart.bars] == [
        ("design_approvals", "Design and approvals", D(1), "/ops/jobs?stage=design_approvals"),
        ("ordering", "Ordering", D(1), "/ops/jobs?stage=ordering"),
        ("on_site", "On site", D(2), "/ops/jobs?stage=on_site"),
        ("handover", "Handover", D(2), "/ops/jobs?stage=handover"),
    ]
    assert all(bar.rows == [] and bar.status is None for bar in chart.bars)
    assert (chart.target, chart.more) == (None, 0)
    # A stage with no job keeps its bar.
    empty = build(only("a")).charts[0]
    assert isinstance(empty, BarsChart)
    assert [bar.value for bar in empty.bars] == [D(0), D(0), D(1), D(0)]


def test_budget_against_work_puts_the_widest_gap_first() -> None:
    chart = build().charts[1]
    assert isinstance(chart, ProgressChart)
    assert (chart.key, chart.title, chart.more) == (
        "budget_against_work",
        "Budget used against work done",
        0,
    )
    # Sample Freight has no budget, so it isn't on the chart. Done jobs aren't either.
    assert [(bar.label, bar.spent_share, bar.percent_done, bar.gap) for bar in chart.bars] == [
        ("Northwind", D("80.0"), 60, D("20.0")),
        ("Sample Logistics Pty Ltd", D("104.2"), 95, D("9.2")),
        ("Sample Bakery", D("100.0"), 100, D("0.0")),
        ("Sample Legal", D("0.0"), 0, D("0.0")),
        ("Sample Dental", D("30.0"), 50, D("-20.0")),
    ]
    first, second = chart.bars[0], chart.bars[1]
    assert (first.key, first.link) == ("a", "/ops/jobs?job=a")
    assert first.detail == "Level 3, 1 Sample Street, Melbourne"
    assert first.spent_text == "A$1M of A$1.25M"
    assert first.line == "80% of the budget spent, 60% of the work done"
    assert (first.ahead, first.over_budget) == (True, False)
    assert (second.spent_text, second.over_budget, second.detail) == (
        "A$500K of A$480K",
        True,
        None,
    )
    assert [bar.ahead for bar in chart.bars] == [True, True, False, False, False]


def test_the_progress_chart_keeps_25_jobs_and_counts_the_rest() -> None:
    many = tuple(
        job(
            f"x{n:02d}",
            f"Sample Company {n:02d}",
            "on_site",
            budget_cents=10_000,
            spent_cents=n * 100,
        )
        for n in range(30)
    )
    chart = build(replace(FACTS, jobs=many)).charts[1]
    assert isinstance(chart, ProgressChart)
    assert (len(chart.bars), chart.more) == (25, 5)
    assert chart.bars[0].label == "Sample Company 29"  # the most spent, with no work done


# --- Do next -------------------------------------------------------------------------------------


def test_do_next_takes_handovers_late_jobs_and_old_variations_in_turn() -> None:
    rows = build().do_next
    assert [(row.key, row.company.name, row.line) for row in rows] == [
        (
            "handover_due:b",
            "Sample Logistics Pty Ltd",
            "Handover due Fri 4 Dec. 95% done, at Handover.",
        ),
        ("late_job:a", "Northwind", "5 days late. Agreed 18 Dec, now expected 23 Dec."),
        ("variation_waiting:v4", "Sample Vets", "Variation waiting 27 days. A$2,000."),
        ("handover_due:f", "Sample Bakery", "Handover due Tue 8 Dec. 100% done, at Handover."),
        ("late_job:c", "Sample Freight", "2 days late. Agreed 30 Nov, not handed over yet."),
        ("variation_waiting:v1", "Northwind", "Variation waiting 22 days. A$12K."),
        ("variation_waiting:v2", "Northwind", "Variation waiting 4 days. A$3,000."),
        ("variation_waiting:v3", "Sample Dental", "Variation waiting 1 day. -A$5,000."),
    ]
    first = rows[1]
    # The row opens the job in Ops, and names the project manager. Nothing is done from here.
    assert first.company.link == "/ops/jobs?job=a"
    assert (first.company.hubspot_id, first.company.hubspot_url) == ("301", None)
    assert (first.owner, first.owner_id, first.kind) == ("Jo Sample", None, "late_job")
    assert all(row.actions == [] for row in rows)
    assert rows[0].company.hubspot_id == ""  # a client typed by hand


def test_a_late_job_due_this_week_shows_once_as_a_handover() -> None:
    late_and_due = replace(
        JOBS[0], handover_day=date(2026, 12, 5), agreed_handover=date(2026, 11, 28), days_late=7
    )
    rows = build(replace(FACTS, jobs=(late_and_due,))).do_next
    assert [(row.key, row.line) for row in rows] == [
        ("handover_due:a", "Handover due Sat 5 Dec. 60% done, at On site. 7 days late."),
        ("variation_waiting:v1", "Variation waiting 22 days. A$12K."),
        ("variation_waiting:v2", "Variation waiting 4 days. A$3,000."),
    ]


def test_do_next_keeps_8_rows_at_most() -> None:
    many = tuple(
        job(
            f"x{n:02d}",
            f"Sample Company {n:02d}",
            "on_site",
            agreed_handover=date(2026, 11, 1),
            handover_day=date(2026, 11, 1),
            late=True,
            days_late=31 - n,
        )
        for n in range(12)
    )
    rows = build(replace(FACTS, jobs=many)).do_next
    assert len(rows) == 8
    assert rows[0].key == "late_job:x00"  # the most days late first


# --- Who gets the links --------------------------------------------------------------------------


def test_someone_who_can_open_jobs_gets_every_link_and_hint() -> None:
    dashboard = build()
    fitted = ops.for_reader(dashboard, opens=True)
    assert fitted is dashboard  # nothing is taken out
    assert all(card.link is not None and card.link.startswith("/ops/jobs?") for card in fitted.kpis)
    stages, progress = fitted.charts
    assert isinstance(stages, BarsChart)
    assert isinstance(progress, ProgressChart)
    assert stages.how_to_read == (
        "Each bar is the open jobs at that stage. Click a bar to see them in Ops."
    )
    assert progress.how_to_read == (
        "Each job has two bars: the share of its budget spent, and the share of the work done. "
        "Where the money runs ahead of the work, look at the job. Click a job to open it."
    )
    assert all(bar.link is not None for bar in stages.bars)
    assert all(job.link is not None for job in progress.bars)
    assert all(row.company.link is not None for row in fitted.do_next)


def test_someone_who_cant_open_jobs_gets_the_numbers_with_no_way_into_ops() -> None:
    dashboard = build()
    before = dashboard.model_dump(mode="json")
    fitted = ops.for_reader(dashboard, opens=False)
    stages, progress = fitted.charts
    assert isinstance(stages, BarsChart)
    assert isinstance(progress, ProgressChart)
    # No link on a card, a bar, a job or a row, and no "Click ..." sentence.
    assert [card.link for card in fitted.kpis] == [None, None, None, None]
    assert [bar.link for bar in stages.bars] == [None, None, None, None]
    assert [bar.link for bar in progress.bars] == [None, None, None, None, None]
    assert stages.how_to_read == "Each bar is the open jobs at that stage."
    assert progress.how_to_read == (
        "Each job has two bars: the share of its budget spent, and the share of the work done. "
        "Where the money runs ahead of the work, look at the job."
    )
    assert "/ops/jobs" not in fitted.model_dump_json()
    assert "Click" not in fitted.model_dump_json()
    # A row's name opens nothing: neither the job nor its client's page.
    assert [(row.company.link, row.company.hubspot_id) for row in fitted.do_next] == [
        (None, "")
    ] * 8
    # Everything else is the same: the numbers, the words, the rows and their order.
    plain = fitted.model_dump(mode="json")
    for found in (*before["kpis"], *plain["kpis"]):
        found.pop("link")
    for chart in (*before["charts"], *plain["charts"]):
        chart.pop("how_to_read")
        for bar in chart["bars"]:
            bar.pop("link")
    for found in (*before["do_next"], *plain["do_next"]):
        found["company"].pop("link")
        found["company"].pop("hubspot_id")
    assert plain == before
    # The copy counted for everyone (the 5-minute memory) is not changed.
    assert dashboard.model_dump(mode="json")["kpis"][0]["link"] == "/ops/jobs?open=true&late=false"
    assert dashboard.do_next[1].company.hubspot_id == "301"


def test_a_report_with_no_way_into_ops_is_left_as_it_is() -> None:
    empty = build(None)
    plain = ops.for_reader(empty, opens=False)
    assert [card.value_text for card in plain.kpis] == [card.value_text for card in empty.kpis]
    assert (plain.do_next, plain.notices) == ([], empty.notices)
    # Only an address into Jobs is taken off: another page's link stays.
    other = empty.model_copy(
        update={"kpis": [empty.kpis[0].model_copy(update={"link": "/finance/approve?status=sent"})]}
    )
    assert ops.for_reader(other, opens=False).kpis[0].link == "/finance/approve?status=sent"
    assert ops.opens_jobs("/ops/jobs") and ops.opens_jobs("/ops/jobs?job=a")
    assert not ops.opens_jobs("/ops/jobsheet") and not ops.opens_jobs(None)


# --- The answer line, the notices and the whole report -------------------------------------------


def test_the_answer_says_on_time_on_budget_and_what_needs_us_this_week() -> None:
    dashboard = build()
    assert dashboard.question == (
        "Are our jobs on time and on budget, and what needs us this week?"
    )
    # Handovers due from 2 to 8 Dec: Sample Logistics and Sample Bakery. Waited 14 days or more:
    # Sample Vets' and Northwind's first.
    assert (dashboard.answer.verdict, dashboard.answer.line) == (
        "Not yet",
        "Not yet. 4 of 6 open jobs are on time. 1 is over budget. 2 handovers are due this week. "
        "2 variations have waited 14 days or more.",
    )


def test_the_answer_for_other_states() -> None:
    fine = build(only("d", "e")).answer  # nothing late, nothing over, nothing due, a new credit
    assert (fine.verdict, fine.line) == (
        "On track",
        "On track. 2 of 2 open jobs are on time. None is over budget.",
    )
    # On time, but one is over budget: Mostly.
    mostly = build(only("b")).answer
    assert mostly.line == (
        "Mostly. 1 of 1 open job is on time. 1 is over budget. 1 handover is due this week."
    )
    empty = build(only("h")).answer
    assert (empty.verdict, empty.line) == (
        None,
        "No open jobs yet. A job comes from a won deal, or add one in Ops.",
    )


def test_the_notices_say_which_jobs_cant_be_judged() -> None:
    assert build().notices == [
        "1 open job has no budget yet, so it can't be over budget and isn't on the budget "
        "chart. Add the budget in Ops."
    ]
    two = replace(FACTS, jobs=(JOBS[2], replace(JOBS[2], id="c2")))
    assert build(two).notices == [
        "2 open jobs have no budget yet, so they can't be over budget and aren't on the budget "
        "chart. Add the budget in Ops."
    ]
    assert build(only("a")).notices == []


def test_with_no_project_that_keeps_jobs_the_report_says_so() -> None:
    dashboard = build(None)
    assert dashboard.notices == ["Ops isn't switched on here, so there are no jobs to count."]
    assert (dashboard.status, dashboard.kpis[0].value_text, dashboard.do_next) == (
        None,
        "No open jobs",
        [],
    )
    assert dashboard.counted_at == NOW


def test_the_report_is_whole_team_only_and_sits_after_card_coding() -> None:
    dashboard = build()
    assert (dashboard.key, dashboard.title, dashboard.scope, dashboard.scopes) == (
        "ops",
        "Ops",
        "team",
        ["team"],
    )
    assert [module.key for module in ordered(MODULES)] == [
        "overview",
        "bd",
        "sales",
        "claims",
        "card_coding",
        "ops",
        "strategy",  # PLAN-V38 T7-1
    ]
    assert (OPS.feature, OPS.scopes, OPS.hidden) == ("dashboards.ops", ("team",), True)
    assert OPS.settings_used == ("ops_variation_waiting_days",)
    check_modules()
    # No row has a button, so nothing is taken away for anyone.
    assert actions.for_person(dashboard, None) is dashboard
    assert "Dashboard" not in dashboard.model_dump_json()
