"""PLAN-V30 T4-4: `engine dashboards check`, the laptop's week of BD and Sales numbers.

- the week is Monday to Sunday in Melbourne, last week unless said;
- the week's numbers, counted by hand from the same sample facts as the dashboards' tests;
- the command is the Dashboards' own (`AppSpec.commands`), reached through `engine`;
- run as Al-khair runs it, on the test database with made-up names, it prints numbers only:
  no company's, person's, deal's or team's name, and no note's text.
"""

import asyncio
import os
import sys
from dataclasses import replace
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest

from apps.dashboards.app import APP
from apps.dashboards.check import (
    CHECK,
    Calls,
    Deals,
    a_day,
    describe,
    report_of,
    week_of,
)
from apps.dashboards.store import CopyCounts, StageCount
from core.cli import main
from core.config import BACKEND_DIR
from tests.core.auth_world import World
from tests.dashboards.samples import NOW, sales_deal, settings
from tests.dashboards.test_api import a_bd_week, a_sales_quarter, boss  # noqa: F401
from tests.dashboards.test_bd import COMPANIES, PIPELINE
from tests.dashboards.test_sales import SALES

WEEK = week_of(date(2026, 11, 25), NOW)  # Mon 23 Nov to Sun 29 Nov
COPY = CopyCounts(
    calls=2340,
    calls_recent=210,
    calls_owner=2301,
    calls_company=2290,
    newest_call=datetime(2026, 11, 28, 1, tzinfo=UTC),
    meetings=412,
    meetings_cancelled=12,
    meetings_no_company=30,
    first_meeting=datetime(2026, 9, 3, 1, tzinfo=UTC),
    last_meeting=datetime(2027, 1, 31, 1, tzinfo=UTC),
    companies=12000,
    companies_owner=9000,
    accounts_linked=5,
    pipelines={"Sales Pipeline": 3900, "Whales Pipeline": 100, "Leads": 120},
    stages=[
        StageCount("Sales Pipeline", "Qualified Deal", 3, False, 40),
        StageCount("Sales Pipeline", "Ordered - Contract Signed", 12, True, 1815),
        StageCount("Sales Pipeline", "On Hold", 15, False, 9),
        StageCount("Whales Pipeline", "Proposal Submitted 50%", 5, False, 4),
        StageCount("Whales Pipeline", "Archived", 9, True, 2),
    ],
    stage_unknown=10,
)


# --- The week ---------------------------------------------------------------------------------


def test_the_week_is_monday_to_sunday_and_last_week_by_default() -> None:
    assert (WEEK.first, WEEK.last) == (date(2026, 11, 23), date(2026, 11, 29))
    last = week_of(None, NOW)  # Wed 2 Dec: last week is 23 to 29 Nov
    assert (last.first, last.last) == (date(2026, 11, 23), date(2026, 11, 29))
    monday = week_of(None, datetime(2026, 11, 29, 14, tzinfo=UTC))  # 1 am Mon 30 Nov, Melbourne
    assert monday.first == date(2026, 11, 23)
    assert WEEK.starts.isoformat() == "2026-11-23T00:00:00+11:00"
    assert WEEK.ends.isoformat() == "2026-11-30T00:00:00+11:00"
    assert a_day("2026-11-25") == date(2026, 11, 25)
    with pytest.raises(Exception, match="use a day like"):
        a_day("next week")


# --- The week's numbers -------------------------------------------------------------------------


def report() -> list[str]:
    found = report_of(
        WEEK,
        settings(),
        bd_end=PIPELINE,
        bd_now=PIPELINE,
        sales_end=SALES,
        sales_now=SALES,
        copy=COPY,
    )
    # In the week (23 to 29 Nov, Melbourne): Jo's calls on n4 (23 Nov) and n3 (26 Nov); Sam's
    # meeting with n5 (28 Nov), its first; new leads n6 and n8 (HubSpot's) and n9 (the Lead
    # Finder's); and w2 won ($300k).
    assert (found.calls_team, found.calls_everyone) == (Calls(2, 0), Calls(2, 0))
    assert (found.meetings_team, found.first_meetings) == (1, 1)
    assert (found.leads_hubspot, found.leads_lead_finder) == (2, 1)
    assert (found.won, found.lost, found.made) == (
        Deals(1, Decimal(300_000)),
        Deals(0, Decimal(0)),
        Deals(0, Decimal(0)),
    )
    assert (found.open_deals, found.open_no_close, found.open_no_contact) == (9, 1, 1)
    assert found.won_quarter_no_amount == 1  # w4
    assert found.won_undated == 0  # every won deal has a close date or a stage day
    return describe(found)


def test_the_weeks_numbers_are_counted_as_the_dashboards_count_them() -> None:
    lines = report()
    assert lines[0] == (
        "The Dashboards' numbers for the week of Mon 23 Nov to Sun 29 Nov 2026 (Melbourne), "
        "from our HubSpot copy."
    )
    for said in (
        "BD pipeline. The whole team: the 2 owners in the BD team set in Admin settings.",
        "  Calls made by the team: 2 (in our HubSpot copy: 2; logged in Contour only: 0)",
        "  Meetings held by the team (not cancelled): 1",
        "  First meetings with new leads: 1",
        "  New leads: 3 (companies HubSpot got with an owner: 2; sent by the Lead Finder: 1)",
        "  Deals won: 1, A$300K",
        "  Deals lost (closed lost or dissolved): 0, A$0",
        "    Waiting for a follow-up: 2. Target: none. Needs you.",
        "    Pipeline cover (this quarter): 2.3x. Target 1.0x. On track. A$1.39M weighted, from "
        "the open deals due by 31 Dec, against A$600K left to win. 1 open deal has no close "
        "date, so it does not count.",
        "    Proposal: 3 deals, A$3.7M; counts A$600K; 2 gone quiet",
        "  Sales Pipeline",
        "    Qualified Deal: early (20% in the forecast). 40 deals in our copy.",
        "    Ordered - Contract Signed: won. 1,815 deals in our copy.",
        "    On Hold: on hold, counts nothing in the forecast. 9 deals in our copy.",
        "    Archived: closed by HubSpot, neither won nor lost: not counted. 2 deals in our copy.",
        "  HubSpot calls: 2,340; in the last 30 days: 210; with an owner: 2,301; with a company: "
        "2,290; the newest: 28 Nov 2026.",
        "  Meetings: 412, from 3 Sep 2026 to 31 Jan 2027; cancelled: 12; with no company: 30.",
        "  Deals in the Sales and Whales Pipelines whose stage our copy doesn't know: 10.",
        "  Open deals: 9; with no amount: 0; with no close date: 1; with no contact on record: 1.",
        "  Won deals with no close date and no day they entered their stage, so in no quarter: 0.",
        "  Deals in other pipelines, not counted: Leads: 120.",
        "  Accounts linked to a HubSpot user (for Just me): 5.",
    ):
        assert said in lines, said
    week_end = next(line for line in lines if line.startswith("    Won this quarter"))
    assert "Where we should have been then:" in week_end  # never "today", at the week's end


def test_a_won_deal_in_no_quarter_is_a_thin_spot() -> None:
    """A won deal with no close date and no stage day counts in no quarter (`sales.py`): the
    thin spots say how many, as the dashboard's notices do."""
    undated = sales_deal("w8", "s1", "o4", "Ordered - Contract Signed", closed=True)
    now = replace(SALES, deals=(*SALES.deals, undated))
    found = report_of(
        WEEK, settings(), bd_end=PIPELINE, bd_now=PIPELINE, sales_end=now, sales_now=now, copy=COPY
    )
    assert found.won_undated == 1
    assert (
        "  Won deals with no close date and no day they entered their stage, so in no quarter: 1."
        in describe(found)
    )


def test_the_report_names_no_company_or_person() -> None:
    text = "\n".join(report())
    names = [company.name for company in COMPANIES.values()]
    names += [company.name for company in SALES.companies.values()]
    names += [deal.name for deal in SALES.deals]
    names += ["Jo Sample", "Sam Sample", "Kim Sample", "Lee Sample"]
    for name in names:
        assert f" {name}" not in text and f"{name}." not in text, name


# --- The command --------------------------------------------------------------------------------


def test_the_check_is_the_dashboards_own_command(capsys: pytest.CaptureFixture[str]) -> None:
    assert APP.commands == (CHECK,)
    assert CHECK.name == "check"
    with pytest.raises(SystemExit) as done:
        main(["dashboards", "--help"])
    assert done.value.code == 0
    assert "check" in capsys.readouterr().out
    with pytest.raises(SystemExit) as wrong:
        main(["dashboards", "check", "--week-of", "soon"])
    assert wrong.value.code == 2
    assert "use a day like 2026-11-25" in capsys.readouterr().err
    with pytest.raises(SystemExit):  # a project with no commands of its own isn't a command
        main(["companies", "check"])


@pytest.mark.integration
async def test_the_command_prints_numbers_only_from_the_test_database(
    world: World,
    boss: object,  # noqa: F811
) -> None:
    """As Al-khair runs it, on this test database (the environment names it), with made-up names
    in every table it reads."""
    await a_bd_week(world)
    await a_sales_quarter(world, owners=False)
    script = await asyncio.create_subprocess_exec(
        sys.executable,
        "-m",
        "core.cli",
        "dashboards",
        "check",
        "--week-of",
        "2026-12-01",
        cwd=BACKEND_DIR,
        env=os.environ.copy(),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    out, err = await asyncio.wait_for(script.communicate(), timeout=180)
    printed, problems = out.decode(), err.decode()
    assert script.returncode == 0, problems
    # Mon 30 Nov to Sun 6 Dec: Jo's k2 (sent from Contour, counted once from our copy) for the
    # BD team, and Kim's k3 too for everyone; the first meetings m1 and m2; the whale d2, won.
    for said in (
        "The Dashboards' numbers for the week of Mon 30 Nov to Sun 6 Dec 2026 (Melbourne), from "
        "our HubSpot copy.",
        "BD pipeline. The whole team: the 2 owners in the BD team set in Admin settings.",
        "  Calls made by the team: 1 (in our HubSpot copy: 1; logged in Contour only: 0)",
        "  Calls made by everyone: 2 (in our HubSpot copy: 2; logged in Contour only: 0)",
        "  Meetings held by the team (not cancelled): 2",
        "  First meetings with new leads: 2",
        # The KPI at the week's end counts the same 7 days as the week's own number.
        "    Calls made (last 7 days): 1. Target 28: 14 a rep a week, 2 reps. Behind.",
        "  Deals won: 1, A$200K",
        # At midnight after Sun 6 Dec, 67 of the quarter's 92 days were gone: $1.09M.
        "    Won this quarter: A$600K. Target A$1.5M. Where we should have been then: A$1.09M. "
        "Behind.",
        "  Whales Pipeline",
        "    Contract Signed - transfer to main pipeline: won. 1 deal in our copy.",
        "  Deals in the Sales and Whales Pipelines whose stage our copy doesn't know: 1.",
        "  Deals in other pipelines, not counted: Leads: 1.",
        "  Accounts linked to a HubSpot user (for Just me): 1.",
    ):
        assert said in printed.splitlines(), said
    for name in (
        "Northwind",
        "Sample Logistics",
        "Acme Freight",
        "Old Customer",
        "Sample Client",
        "Sample deal",
        "Jo Sample",
        "Sam Sample",
        "Kim Sample",
        "Lee Sample",
        "Sample BD",
        "Sample Sales",
        "Al-khair",
        "office manager",
        "lease ends",
    ):
        assert name not in printed and name not in problems, name
