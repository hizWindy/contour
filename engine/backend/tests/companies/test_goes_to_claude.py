"""PLAN-V41 T3-9: what of one note goes to Claude, helper by helper (findings 3 and 13).

The note is about Sample Logistics. It names its person, another client and a person there, and it
holds an email address, a phone number and the link to join a meeting. While names may not go,
none of that goes. While they may, the email address, the phone number and the link still don't.

Pure code: no database and no AI. Every name here is made up.
"""

from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from apps.companies import call_tips, day_plan, team_summary, week_summary, weekly_fill
from apps.companies.call_tips_store import MyCall
from apps.companies.known_names import NO_NAMES, NameCandidates
from apps.companies.weekly_report import build_request as weekly_request
from apps.companies.weekly_week import Week, WeekNote, WeekNumbers
from core.hubspot.tasks import OpenTask

NOTE = (
    "Spoke to Jo Sample at Sample Logistics. Priya Example from Northwind Traders will join. "
    "Jo is on jo@sample.example or 0412 345 678. "
    "Join: https://us02web.zoom.us/j/81234567890?pwd=abc. We'll send the floor plan."
)
NAMES = ("Jo Sample", "Sample Logistics", "Priya Example", "Northwind Traders")
CONTACTS = ("@", "sample.example", "0412", "345 678", "zoom", "81234567890", "pwd")
OURS = NameCandidates(("Northwind Traders", "Sample Logistics"), ("Jo Sample", "Priya Example"))
AT = datetime(2027, 1, 4, 1, 0, tzinfo=UTC)  # Monday 4 January, midday in Melbourne
DAY, ZONE = date(2027, 1, 4), ZoneInfo("Australia/Melbourne")
WEEK = Week(DAY)
QUESTIONS = [{"key": "wins", "text": "What were your wins this week?"}]
LOGGED = WeekNote("call", AT, "Sample Logistics", "Jo Sample", None, NOTE, id="contour:1")


def _tips(names_ok: bool, ours: NameCandidates) -> str:
    call = MyCall("contour:1", AT, NOTE, company="Sample Logistics", person="Jo Sample")
    return call_tips.build_request([call], [call], names_ok=names_ok, candidates=ours).text


def _friday(names_ok: bool, ours: NameCandidates) -> str:
    return weekly_request(
        week=WEEK,
        now=AT,
        numbers=WeekNumbers(calls=1),
        questions=QUESTIONS,
        notes=[LOGGED],
        names_ok=names_ok,
        candidates=ours,
    ).text


def _fill(names_ok: bool, ours: NameCandidates) -> str:
    return weekly_fill.build_fill(
        week=WEEK,
        questions=QUESTIONS,
        unread=[LOGGED],
        notes=[LOGGED],
        names_ok=names_ok,
        candidates=ours,
    ).text


def _day(names_ok: bool, ours: NameCandidates) -> str:
    task = OpenTask("701", NOTE, "call", "NOT_STARTED", None, AT, "901", company_id="201")
    promise = day_plan.Promised(NOTE, DAY, mine=True)
    day = day_plan.Day(
        today=DAY,
        zone=ZONE,
        starts_at=AT,
        ends_at=AT + timedelta(hours=8),
        tasks=(day_plan.TaskFacts(task, company="Sample Logistics", promise=promise),),
        taken=(),
        travel=timedelta(minutes=30),
        minutes=None,
        people=("Jo Sample",),
    )
    return day_plan.build_request(day, names_ok=names_ok, candidates=ours).text


def _summary(names_ok: bool, ours: NameCandidates) -> str:
    meeting = week_summary.Meeting(
        key="one",
        title="Sample Logistics with Jo Sample",
        starts_at=AT,
        ends_at=None,
        where="online",
        company="Sample Logistics",
        people=("Jo Sample",),
        about=NOTE,
        known=(week_summary.Known("call", "a call", NOTE, DAY),),
    )
    week = week_summary.Week(DAY, ZONE, (DAY,), (meeting,), ("Jo Sample",))
    return week_summary.build_request(week, names_ok=names_ok, candidates=ours).text


def _team(names_ok: bool, ours: NameCandidates) -> str:
    report = team_summary.SentReport("r1", {"wins": ("What were your wins?", NOTE)})
    return team_summary.build_request(
        week=WEEK, reports=[report, report], candidates=ours, names_ok=names_ok
    ).text


@pytest.mark.parametrize("request_of", [_tips, _friday, _fill, _day, _summary, _team])
def test_no_name_no_contact_detail_and_no_link_goes(
    request_of: Callable[[bool, NameCandidates], str],
) -> None:
    hidden = request_of(False, OURS)
    assert "will join" in hidden and "[link left out]" in hidden  # the note itself goes
    for secret in (*NAMES, *CONTACTS):
        assert secret not in hidden, secret
    named = request_of(True, OURS if request_of is _team else NO_NAMES)
    for name in NAMES:
        assert name in named, name
    for secret in CONTACTS:
        assert secret not in named, secret
