"""The laptop's check of the Dashboards' numbers (PLAN-V30 T4-4): `engine dashboards check`.

From engine/backend, at the laptop, after a HubSpot sync:

    uv run engine dashboards check                      # last week
    uv run engine dashboards check --week-of 2026-11-25 # the week of that day

Free and read only: it reads our database in a read-only transaction, never HubSpot, and needs no
key. It prints numbers only, never a company's or a person's name, so its answer can go in the
plan's Log; the stage and pipeline names it prints are HubSpot's set-up, not a client's. Al-khair
compares the numbers with HubSpot's own reports for the same week, and the Log keeps the
differences.

- **The week** is Monday to Sunday in Melbourne: last week, unless `--week-of` names a day of
  another.
- **BD pipeline**, in the week: the calls made by the BD team and by everyone (from our HubSpot
  copy, and from Contour's call logs that never reached it), the team's meetings held, its first
  meetings, and the new leads; then its KPIs at the week's end, as the dashboard would have shown
  them.
- **Sales pipeline**, in the week: the deals won, lost and made, with their money; then won this
  quarter and the win rate at the week's end. (Pipeline cover and quiet deals can't be known for
  a past day: our copy keeps a deal as it is now.)
- **Today**, as the dashboards show them now: each KPI, and the open deals by stage.
- **How each number is counted**, in plain words, and how each Sales and Whales stage counts.
- **The thin spots in our copy**: how many HubSpot calls, meetings, companies and deals it holds,
  and what they lack (like won deals with no close date and no stage day, which fall in no
  quarter), and how many accounts are linked to a HubSpot user.

The counting is the Dashboards' own (`bd.py`, `sales.py`, `metrics.py`), from the same reads.
"""

import argparse
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Final

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards import bd, gather, sales, store
from apps.dashboards.facts import (
    BdFacts,
    BdIndex,
    SalesDeal,
    SalesFacts,
    SalesIndex,
    Who,
    amount_of,
    team_who,
    whole_team,
)
from apps.dashboards.metrics import amount_text, first_meetings_in
from apps.dashboards.quarters import quarter_start
from apps.dashboards.schemas import KpiOut, StageBar, StagesChart
from apps.dashboards.stages import (
    BUCKET_LABELS,
    OPEN_BUCKETS,
    bucket_of,
    is_sales_pipeline,
    weight_of,
)
from apps.dashboards.words import (
    day_start,
    melbourne_day,
    money_text,
    percent_text,
    plural,
    short_day,
)
from core.apps import AppCommand, AppSpec
from core.config import Settings

EVERYONE: Final = Who("everyone", None, 0)
HOW_COUNTED: Final = (
    "A call: each call in our HubSpot copy, and each call logged in Contour that never reached "
    "it, once. A meeting's notes logged as a call aren't a call.",
    "A first meeting: a company's first meeting in our copy that wasn't cancelled, with no deal "
    "opened before it. Our copy keeps meetings from 90 days back to 60 ahead, so a company last "
    "met before that counts again (TBC).",
    "A new lead: a company HubSpot got in the week with an owner, or one the Lead Finder sent "
    "there. A company with a deal opened before isn't one (TBC).",
    "A won deal: one at Ordered - Contract Signed, or a whale's Contract Signed - transfer to "
    "main pipeline, on its close date (else the day it entered its stage). A lost deal: Closed "
    "lost or Dissolved. A whale moved to the main pipeline as a new deal would count twice "
    "(TBC).",
    "An open deal: one in the Sales or Whales Pipeline at a stage HubSpot doesn't close. It counts "
    "toward the quarter's forecast when its close date is by the quarter's end. It has gone quiet "
    "when nobody has talked to its company for the quiet days on the Settings page.",
)


@dataclass(frozen=True)
class Week:
    """Monday to Sunday, in Melbourne."""

    first: date
    last: date

    @property
    def starts(self) -> datetime:
        return day_start(self.first)

    @property
    def ends(self) -> datetime:
        """Midnight at the end of its Sunday."""
        return day_start(self.last + timedelta(days=1))

    def has(self, day: date | None) -> bool:
        return day is not None and self.first <= day <= self.last


def week_of(day: date | None, now: datetime) -> Week:
    """The week holding `day`; with none, last week."""
    if day is None:
        today = melbourne_day(now)
        day = today - timedelta(days=today.weekday() + 7)
    first = day - timedelta(days=day.weekday())
    return Week(first, first + timedelta(days=6))


@dataclass(frozen=True)
class Calls:
    """Calls made: from our HubSpot copy, and logged in Contour only."""

    copy: int
    contour: int

    @property
    def total(self) -> int:
        return self.copy + self.contour


@dataclass(frozen=True)
class Deals:
    """Some deals, and their money (one with no amount adds nothing)."""

    count: int
    amount: Decimal


@dataclass(frozen=True)
class Report:
    """Everything the check prints, as numbers (see the module text)."""

    week: Week
    team: str  # how the BD team was counted, in words
    calls_team: Calls
    calls_everyone: Calls
    meetings_team: int
    first_meetings: int
    leads_hubspot: int
    leads_lead_finder: int
    bd_week_end: Sequence[KpiOut]
    won: Deals
    lost: Deals
    made: Deals
    sales_week_end: Sequence[KpiOut]
    bd_today: Sequence[KpiOut]
    sales_today: Sequence[KpiOut]
    stage_bars: Sequence[StageBar]
    weights: dict[str, Decimal]
    open_deals: int
    open_no_amount: int
    open_no_close: int
    open_no_contact: int
    won_quarter_no_amount: int
    won_undated: int  # won with no close date and no stage day: in no quarter
    copy: store.CopyCounts


# --- Counting ----------------------------------------------------------------------------------


def team_words(facts: BdFacts, who: Who) -> str:
    if who.basis == "team":
        count = len(who.owners or ())
        owners = plural(count, "owner", "owners")
        return f"the {count} {owners} in the BD team set in Admin settings"
    why = (
        "HubSpot has no team by the name set in Admin settings"
        if facts.team_name
        else "the BD team isn't set in Admin settings"
    )
    return f"everyone who made a call or booked a meeting in the last 30 days ({why})"


def calls_in(index: BdIndex, week: Week, who: Who) -> Calls:
    made = [
        call
        for call in index.calls
        if week.starts < call.at <= week.ends and who.has(call.owner_id)
    ]
    copy = sum(1 for call in made if call.source == "hubspot")
    return Calls(copy=copy, contour=len(made) - copy)


def deals_of(found: Sequence[SalesDeal]) -> Deals:
    return Deals(len(found), amount_of(found))


def report_of(
    week: Week,
    settings: Settings,
    *,
    bd_end: BdFacts,
    bd_now: BdFacts,
    sales_end: SalesFacts,
    sales_now: SalesFacts,
    copy: store.CopyCounts,
) -> Report:
    """The report from the facts at the week's end and now (pure: the tests give the facts)."""
    index = BdIndex(bd_end)
    who = team_who(bd_end)
    meetings = [
        meeting
        for meeting in bd_end.meetings
        if not meeting.cancelled
        and week.starts < meeting.starts_at <= week.ends
        and who.has(meeting.owner_id)
    ]
    leads = [lead for lead in bd_end.new_leads if week.starts <= lead.since < week.ends]
    deals = sales_end.deals
    won = [deal for deal in deals if deal.bucket == "won" and week.has(deal.closed_on)]
    lost = [deal for deal in deals if deal.bucket == "lost" and week.has(deal.closed_on)]
    made = [deal for deal in deals if week.has(deal.created)]
    sales_end_kpis = sales.build(sales_end, whole_team(), "team", settings).kpis
    today = sales.build(sales_now, whole_team(), "team", settings)
    now_index = SalesIndex(sales_now, settings)
    open_deals = now_index.open
    quarter_won = now_index.closed_between(
        "won", whole_team(), quarter_start(now_index.today), now_index.today
    )
    bars = next((chart.bars for chart in today.charts if isinstance(chart, StagesChart)), [])
    return Report(
        week=week,
        team=team_words(bd_end, who),
        calls_team=calls_in(index, week, who),
        calls_everyone=calls_in(index, week, EVERYONE),
        meetings_team=len(meetings),
        first_meetings=len(first_meetings_in(index, who, week.starts, week.ends)),
        leads_hubspot=len({lead.company_id for lead in leads if lead.via == "hubspot"}),
        leads_lead_finder=len({lead.company_id for lead in leads if lead.via == "lead_finder"}),
        bd_week_end=bd.build(bd_end, who, "team", settings).kpis,
        won=deals_of(won),
        lost=deals_of(lost),
        made=deals_of(made),
        sales_week_end=[card for card in sales_end_kpis if card.key in ("won_quarter", "win_rate")],
        bd_today=bd.build(bd_now, team_who(bd_now), "team", settings).kpis,
        sales_today=today.kpis,
        stage_bars=bars,
        weights={bucket: weight_of(bucket, settings) for bucket in OPEN_BUCKETS},
        open_deals=len(open_deals),
        open_no_amount=sum(1 for deal in open_deals if deal.amount is None),
        open_no_close=sum(1 for deal in open_deals if deal.close_date is None),
        open_no_contact=sum(1 for deal in open_deals if deal.last_contact is None),
        won_quarter_no_amount=sum(1 for deal in quarter_won if deal.amount is None),
        won_undated=sales.undated_won(sales_now.deals),
        copy=copy,
    )


async def gather_report(
    session: AsyncSession,
    specs: Sequence[AppSpec],
    settings: Settings,
    now: datetime,
    week: Week,
) -> Report:
    """Reads everything the check needs: the facts at the week's end and now, and our copy's
    counts."""
    return report_of(
        week,
        settings,
        bd_end=await gather.bd_facts(session, specs, settings, week.ends),
        bd_now=await gather.bd_facts(session, specs, settings, now),
        sales_end=await gather.sales_facts(session, week.ends),
        sales_now=await gather.sales_facts(session, now),
        copy=await store.copy_counts(session, now),
    )


# --- Words -------------------------------------------------------------------------------------


def _n(count: int) -> str:
    return f"{count:,}"


def _deals(found: Deals) -> str:
    return f"{_n(found.count)}, {money_text(found.amount)}"


def _kpi(card: KpiOut, *, then: bool = False) -> str:
    """Like "First meetings booked (last 30 days): 11. Target 8: 4 a rep a month, 2 reps.
    Behind." Its note too, when it has one. `then`: counted at the week's end, so the pace is
    where we should have been then."""
    period = card.period or ""
    shown = f" ({period.lower()})" if period and period.lower() not in card.name.lower() else ""
    parts = [f"{card.name}{shown}: {card.value_text}."]
    if card.target_line:
        parts.append(f"{card.target_line}.")
    if card.pace is not None and then:
        parts.append(f"Where we should have been then: {amount_text(card.unit, card.pace)}.")
    elif card.pace_line:
        parts.append(f"{card.pace_line}.")
    if card.status_word:
        parts.append(f"{card.status_word}.")
    if card.note:
        parts.append(card.note)
    return " ".join(parts)


def _day(moment: datetime | None) -> str:
    if moment is None:
        return "none"
    day = melbourne_day(moment)
    return f"{short_day(day)} {day.year}"


def _stage_words(stage: store.StageCount, weights: dict[str, Decimal]) -> str:
    bucket = bucket_of(stage.stage, stage.closed)
    if bucket in ("won", "lost"):
        return bucket
    if bucket == "closed":
        return "closed by HubSpot, neither won nor lost: not counted"
    if bucket == "on_hold":
        return "on hold, counts nothing in the forecast"
    if bucket in BUCKET_LABELS:
        return f"{bucket} ({percent_text(weights[bucket])} in the forecast)"
    return "not known: not counted"


def describe(report: Report) -> list[str]:
    """The check's lines: numbers, fixed words, and HubSpot's stage and pipeline names only."""
    week, copy = report.week, report.copy
    first, last = week.first, week.last
    lines = [
        f"The Dashboards' numbers for the week of Mon {short_day(first)} to Sun "
        f"{short_day(last)} {last.year} (Melbourne), from our HubSpot copy.",
        "Free and read only. Numbers only: no company or person is named.",
        "Compare each one with HubSpot's own report for the same week.",
        "",
        f"BD pipeline. The whole team: {report.team}.",
        f"  Calls made by the team: {_n(report.calls_team.total)} (in our HubSpot copy: "
        f"{_n(report.calls_team.copy)}; logged in Contour only: {_n(report.calls_team.contour)})",
        f"  Calls made by everyone: {_n(report.calls_everyone.total)} (in our HubSpot copy: "
        f"{_n(report.calls_everyone.copy)}; logged in Contour only: "
        f"{_n(report.calls_everyone.contour)})",
        f"  Meetings held by the team (not cancelled): {_n(report.meetings_team)}",
        f"  First meetings with new leads: {_n(report.first_meetings)}",
        f"  New leads: {_n(report.leads_hubspot + report.leads_lead_finder)} (companies HubSpot "
        f"got with an owner: {_n(report.leads_hubspot)}; sent by the Lead Finder: "
        f"{_n(report.leads_lead_finder)})",
        "  At the week's end, as the dashboard would have shown them:",
        *(f"    {_kpi(card, then=True)}" for card in report.bd_week_end),
        "",
        "Sales pipeline. The whole team: every owner's deals in the Sales and Whales Pipelines.",
        f"  Deals won: {_deals(report.won)}",
        f"  Deals lost (closed lost or dissolved): {_deals(report.lost)}",
        f"  Deals made: {_deals(report.made)}",
        "  At the week's end:",
        *(f"    {_kpi(card, then=True)}" for card in report.sales_week_end),
        "",
        "Today, as the dashboards show them:",
        "  BD pipeline:",
        *(f"    {_kpi(card)}" for card in report.bd_today),
        "  Sales pipeline:",
        *(f"    {_kpi(card)}" for card in report.sales_today),
        "  Open deals by stage:",
        *(
            f"    {bar.label}: {_n(bar.deals)} {plural(bar.deals, 'deal', 'deals')}, "
            f"{bar.value_text}; counts {bar.counts_text}; {_n(bar.quiet)} gone quiet"
            for bar in report.stage_bars
        ),
        "",
        "How each number is counted (TBC: compare with HubSpot):",
        *(f"  {said}" for said in HOW_COUNTED),
        "",
        "How each stage counts (TBC with Levi, L2):",
    ]
    pipeline = None
    for stage in copy.stages:
        if stage.pipeline != pipeline:
            pipeline = stage.pipeline
            lines.append(f"  {pipeline}")
        lines.append(
            f"    {stage.stage}: {_stage_words(stage, report.weights)}. "
            f"{_n(stage.deals)} {plural(stage.deals, 'deal', 'deals')} in our copy."
        )
    if not copy.stages:
        lines.append("  Our copy has no stages for the Sales or Whales Pipeline yet: sync first.")
    others = {
        label: count for label, count in copy.pipelines.items() if not is_sales_pipeline(label)
    }
    lines += [
        "",
        "The thin spots in our copy:",
        f"  HubSpot calls: {_n(copy.calls)}; in the last 30 days: {_n(copy.calls_recent)}; "
        f"with an owner: {_n(copy.calls_owner)}; with a company: {_n(copy.calls_company)}; the "
        f"newest: {_day(copy.newest_call)}.",
        f"  Meetings: {_n(copy.meetings)}, from {_day(copy.first_meeting)} to "
        f"{_day(copy.last_meeting)}; cancelled: {_n(copy.meetings_cancelled)}; with no "
        f"company: {_n(copy.meetings_no_company)}.",
        f"  HubSpot companies: {_n(copy.companies)}; with an owner: {_n(copy.companies_owner)}.",
        f"  Deals in the Sales and Whales Pipelines whose stage our copy doesn't know: "
        f"{_n(copy.stage_unknown)}.",
        f"  Open deals: {_n(report.open_deals)}; with no amount: {_n(report.open_no_amount)}; "
        f"with no close date: {_n(report.open_no_close)}; with no contact on record: "
        f"{_n(report.open_no_contact)}.",
        f"  Deals won this quarter with no amount: {_n(report.won_quarter_no_amount)}.",
        f"  Won deals with no close date and no day they entered their stage, so in no quarter: "
        f"{_n(report.won_undated)}.",
        *(
            f"  Deals in other pipelines, not counted: {label or 'no pipeline'}: {_n(count)}."
            for label, count in sorted(others.items())
        ),
        f"  Accounts linked to a HubSpot user (for Just me): {_n(copy.accounts_linked)}.",
    ]
    return lines


# --- The command -------------------------------------------------------------------------------


def a_day(said: str) -> date:
    try:
        return date.fromisoformat(said)
    except ValueError:
        raise argparse.ArgumentTypeError("use a day like 2026-11-25") from None


def arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--week-of",
        type=a_day,
        default=None,
        help="Any day of the week to check, like 2026-11-25 (Monday to Sunday, Melbourne). "
        "Default: last week.",
    )


async def run(args: argparse.Namespace) -> tuple[str, bool]:
    """Reads our database in a read-only transaction and prints the report."""
    from core.apps import load_apps
    from core.auth.clock import utcnow
    from core.config import get_settings
    from core.db.engine import get_engine, get_sessionmaker
    from core.prefs.service import effective_settings

    specs = load_apps(get_settings().apps)
    now = utcnow()
    week = week_of(args.week_of, now)
    try:
        async with get_sessionmaker()() as session:
            # Nothing here may write: Postgres refuses any change in this transaction.
            await session.execute(text("SET TRANSACTION READ ONLY"))
            settings = await effective_settings(session)
            report = await gather_report(session, specs, settings, now, week)
    finally:
        await get_engine().dispose()
    return "\n".join(describe(report)), True


CHECK: Final = AppCommand(
    name="check",
    help=(
        "Last week's BD and Sales numbers from our HubSpot copy, to compare with HubSpot's own "
        "reports. Free, read only, numbers only."
    ),
    run=run,
    arguments=arguments,
)
