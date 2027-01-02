"""PLAN-V41 T3-9: the AI helpers' samples for `engine ai-check --own`, which M1's paid check sends.

- **Each request is the one the helper itself sends.** The same facts go through the real job with
  a made-up Claude, and what Claude was asked is the sample, word for word.
- **By HubSpot's owners:** as on the laptop, most owners here have no account.
- **At most as many as asked for.** With too little in the copy there are fewer, never an error. An
  empty copy gives none, but for the two helpers whose samples are made up.
- **While HubSpot's names may not go to Claude,** no client's name is in any request.
- **Free:** nothing is sent, saved or logged.

It is Wednesday 6 Jan 2027, 8:30 am in Melbourne. Every company and person here is made up.
"""

import json
import logging
import uuid
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, cast

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import (
    after_notes,
    ai_check_helpers,
    ai_check_made_up,
    ai_check_store,
    call_tips_job,
    promises_job,
    team_summary,
    week_summary_job,
    weekly_fill,
)
from apps.companies.ai_check import AI_CHECKS
from apps.companies.ai_tasks import REP_TASKS
from apps.companies.call_tips import CallTipsAnswer
from apps.companies.day_plan import (
    TASKS_MOST,
    DayPlanAnswer,
    NoOrder,
    ask_order,
    build_request,
    in_page_order,
)
from apps.companies.day_plan_job import worth_asking
from apps.companies.facts import scrub
from apps.companies.helper_models import WeeklyReport
from apps.companies.promises import PromisesAnswer
from apps.companies.team_summary import SummaryAnswer
from apps.companies.thank_you import EmailLine, ThankYouAnswer
from apps.companies.thank_you_writer import stop_thank_yous, writer_of
from apps.companies.week_summary import WeekSummaryAnswer
from apps.companies.weekly_boxes import KEYS
from apps.companies.weekly_fill import FillAnswer
from apps.companies.weekly_report import questions_of
from apps.companies.weekly_week import Week
from core import ai_check, cli
from core.ai_check import OWN_SAMPLES, SampleRequest
from core.ai_notes import MELBOURNE
from core.apps import load_apps
from core.auth.models import User
from core.booked_meetings import MeetingWent, follow_up_subject
from core.claude.budget import Budget
from core.claude.client import Claude, Reply, claude_holder
from core.claude.pricing import Usage
from core.config import Settings
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotMeeting,
    HubSpotMeetingRead,
    HubSpotOwner,
)
from core.prefs import service as prefs
from core.searches.models import SearchLog
from tests.companies.helpers import add
from tests.companies.test_call_notes_history import a_note
from tests.companies.test_promises_job import a_write
from tests.companies.test_weekly_report import rep
from tests.core.auth_world import World

CHECKS = {check.task: check for check in AI_CHECKS if check.helper}
FROM_THE_COPY = ("week_summary", "promises", "thank_you", "weekly_fill", "call_tips")
MADE_UP = ("day_plan", "team_summary")

DAY, HOUR = timedelta(days=1), timedelta(hours=1)
COMPANIES = {
    1: "Northwind",
    2: "Sample Logistics",
    3: "Sample Labs",
    4: "Sample Health",
    5: "Northwind Pty Ltd",
}
CLIENT = "Jo Sample"
ELSEWHERE = "Mia Example"  # at a company that no note is about
GUEST = "Priya Sample"
OWNERS = {1: "Sam", 2: "Priya", 3: None, 4: None, 5: None}  # HubSpot has no name for three


def at(year: int, month: int, day: int, hour: int = 10) -> datetime:
    return datetime.combine(date(year, month, day), time(hour), tzinfo=MELBOURNE)


NOW = datetime.combine(date(2027, 1, 6), time(8, 30), tzinfo=MELBOURNE)
TOMORROW = at(2027, 1, 7)

# One owner's 20 calls. The fullest week is the one of 9 November, and its fullest day is Tuesday.
# A meeting came within 21 days of the last two only: those are the two best ones.
CALLS = (
    *(at(2026, 10, day) for day in (12, 13, 14, 15, 16, 19, 20, 21, 22, 23, 26, 27, 28)),
    at(2026, 11, 9),
    *(at(2026, 11, 10, hour) for hour in (10, 11, 12)),
    at(2026, 11, 11),
    at(2026, 12, 8),
    at(2026, 12, 10),
)
HELD = at(2026, 12, 15, 14)


# --- The made-up Claude --------------------------------------------------------------------------

NOTHING: dict[type, Any] = {  # an answer with nothing in it, for each form
    WeekSummaryAnswer: WeekSummaryAnswer(week="", meetings=[]),
    PromisesAnswer: PromisesAnswer(promises=[]),
    ThankYouAnswer: ThankYouAnswer(thanks=EmailLine(text="", quote=""), agreed=[], next_steps=[]),
    DayPlanAnswer: DayPlanAnswer(order=[]),
    FillAnswer: FillAnswer(wins=[], help=[], focus=[]),
    SummaryAnswer: SummaryAnswer(wins=[], help=[], focus=[]),
    CallTipsAnswer: CallTipsAnswer(habits=[]),
}


@dataclass
class Recorder:
    """Keeps what each helper asked, and answers with nothing."""

    asked: list[dict[str, Any]] = field(default_factory=list)

    async def ask(self, **options: Any) -> Reply[Any]:
        self.asked.append(options)
        return Reply(
            model="claude-sonnet-5-5",
            stop_reason="end_turn",
            parsed=NOTHING[options["form"]],
            text="",
            sources=(),
            queries=(),
            usage=Usage(input_tokens=1_000, output_tokens=100),
            cost_usd=Decimal("0.01"),
            request_id=f"req_{uuid.uuid4().hex[:8]}",
        )


@pytest.fixture
def claude(world: World) -> Iterator[Recorder]:
    fake = Recorder()
    world.clock.now = NOW
    world.app.state.claude_provider = lambda: fake
    claude_holder._daily = None  # no other test's spend is remembered
    yield fake
    claude_holder._daily = None


@pytest.fixture
def settings(monkeypatch: pytest.MonkeyPatch) -> Settings:
    """Every helper is on, HubSpot's names may not go to Claude, and it is Wednesday morning."""
    switches: dict[str, Any] = {f"ai_{task.key}_enabled": True for task in REP_TASKS}
    chosen = Settings(
        _env_file=None,
        anthropic_api_key=None,
        auth_required=True,
        hubspot_names_to_claude_ok=False,
        **switches,
    )
    monkeypatch.setattr(prefs, "get_settings", lambda: chosen)
    monkeypatch.setattr(ai_check_helpers, "_now", lambda: NOW)
    return chosen


def with_names(settings: Settings) -> Settings:
    return settings.model_copy(update={"hubspot_names_to_claude_ok": True})


def asked_for(one: dict[str, Any]) -> tuple[Any, ...]:
    """What a helper sent to Claude."""
    return one["system"], one["prompt"], one["form"], one["max_continues"]


def would_ask(task: str, sample: SampleRequest) -> tuple[Any, ...]:
    """What the check sends for one sample of this helper."""
    return sample.system, sample.prompt, CHECKS[task].form, CHECKS[task].max_continues


# --- The made-up copy of HubSpot -----------------------------------------------------------------


def said(place: int) -> str:
    return (
        f"{CLIENT} at {COMPANIES[place]} wants a plan, and so does {ELSEWHERE}. "
        "I'll send the two layouts on Friday."
    )


def a_call(call_id: str, place: int, called_at: datetime, **more: Any) -> HubSpotCall:
    """A call to the company with this number by the owner with the same number."""
    values: dict[str, Any] = {
        "hubspot_company_id": f"10{place}",
        "hubspot_contact_id": f"20{place}",
        "owner_id": f"90{place}",
        "outcome": "Connected",
        "note": said(place),
        **more,
    }
    return HubSpotCall(hubspot_id=call_id, called_at=called_at, **values)


def a_meeting(meeting_id: str, place: int, starts_at: datetime, **more: Any) -> HubSpotMeeting:
    values: dict[str, Any] = {
        "hubspot_company_id": f"10{place}",
        "contact_ids": [f"20{place}"],
        "owner_id": f"90{place}",
        "title": f"{COMPANIES[place]} and Contour",
        "ends_at": starts_at + HOUR,
        **more,
    }
    return HubSpotMeeting(hubspot_id=meeting_id, starts_at=starts_at, **values)


def clients() -> list[object]:
    """Five companies, one person at each, and five HubSpot owners. Nobody has an account."""
    return [
        *(
            HubSpotCompany(hubspot_id=f"10{place}", name=name, source="api")
            for place, name in COMPANIES.items()
        ),
        *(
            HubSpotContact(hubspot_id=f"20{place}", hubspot_company_id=f"10{place}", name=CLIENT)
            for place in COMPANIES
        ),
        HubSpotContact(hubspot_id="299", hubspot_company_id="777", name=ELSEWHERE),
        *(HubSpotOwner(owner_id=f"90{place}", name=name) for place, name in OWNERS.items()),
        HubSpotMeetingRead(kind="full", state="done", started_at=NOW, finished_at=NOW),
    ]


def a_full_copy() -> list[object]:
    """Enough for five samples of each helper: each owner has 20 calls with one company, two of
    them just before a meeting that was held, and a meeting tomorrow."""
    rows = clients()
    for place in COMPANIES:
        rows += [a_call(f"{place}{n:02}", place, when) for n, when in enumerate(CALLS, start=1)]
        rows += [
            a_meeting(f"held{place}", place, HELD, notes=said(place), outcome="COMPLETED"),
            a_meeting(f"soon{place}", place, TOMORROW, outcome="SCHEDULED"),
        ]
    return rows


# --- What is checked, and how --------------------------------------------------------------------


def test_the_seven_helpers_are_checked_in_the_plans_order() -> None:
    helpers = [check for check in AI_CHECKS if check.helper]
    assert [(check.task, check.name) for check in helpers] == [
        (task.key, task.name) for task in REP_TASKS
    ]
    assert {check.app for check in helpers} == {"companies"}
    assert set(CHECKS) == {*FROM_THE_COPY, *MADE_UP}


def test_one_of_each_comes_before_a_second_one() -> None:
    turns = ai_check_helpers._in_turns(["a1", "a2", "a3", "b1", "c1", "c2"], lambda item: item[0])
    assert turns == ["a1", "b1", "c1", "a2", "c2", "a3"]


def test_a_weeks_fill_is_the_one_with_the_most_new_notes() -> None:
    week = Week(date(2026, 11, 9))

    def fill(*times: datetime, now: datetime = NOW) -> tuple[datetime, datetime] | None:
        return ai_check_helpers._fullest_fill(week, times, now)

    friday_before, monday, tuesday, thursday, friday = (
        at(2026, 11, day, 17) for day in (6, 9, 10, 12, 13)
    )
    assert fill(at(2026, 11, 9), at(2026, 11, 9, 18), at(2026, 11, 10)) == (monday, tuesday)
    assert fill(week.starts_at) == (friday_before, monday)  # a call saved with a day and no time
    # Two alike: the last one. What came after Friday's fill is in none.
    assert fill(at(2026, 11, 9), at(2026, 11, 13)) == (thursday, friday)
    assert fill(at(2026, 11, 13, 18), at(2026, 11, 14)) is None
    # A fill that is still to come doesn't count.
    early = tuesday - HOUR
    assert fill(at(2026, 11, 9), at(2026, 11, 10), now=early) == (friday_before, monday)
    assert fill(at(2026, 11, 9), now=monday - HOUR) is None


def test_the_fullest_week_of_each_person_comes_first() -> None:
    first, second = at(2026, 11, 2), at(2026, 11, 9)
    noted = [("901", first), *[("901", second)] * 3, *[("902", first)] * 2, ("903", second)]
    found = ai_check_helpers._fullest_weeks(noted)
    assert [(owner, week.start.day, len(times)) for owner, week, times in found] == [
        ("901", 9, 3),
        ("902", 2, 2),
        ("903", 9, 1),
        ("901", 2, 1),
    ]


# --- The two that are made up --------------------------------------------------------------------


def test_each_made_up_day_is_one_the_helper_would_ask_about(settings: Settings) -> None:
    days = dict(ai_check_made_up.days(settings))
    assert list(days) == [
        "A busy day",
        "Two tasks",
        "A promise to keep",
        "A day full of meetings",
        "Late tasks",
    ]
    for day in days.values():
        assert worth_asking(day)
        assert list(day.tasks) == in_page_order(day.tasks) and len(day.tasks) <= TASKS_MOST
        assert day.starts_at.astimezone(MELBOURNE).time() == time(8, 30)  # as in Settings
        assert (day.length("call"), day.length("email"), day.length("todo")) == (10, 15, 30)
        for subject in (one.task.subject for one in day.tasks):
            assert scrub(subject) == subject  # no email address, no phone number
    assert len(days["A busy day"].tasks) == 12 and len(days["Two tasks"].tasks) == 2
    promised = [task for task in days["A promise to keep"].tasks if task.promise is not None]
    assert len(promised) == 1
    full = days["A day full of meetings"]
    assert sum(one.meeting is not None for one in full.taken) == 4
    late = [
        task
        for task in days["Late tasks"].tasks
        if task.task.due_at < days["Late tasks"].starts_at - DAY
    ]
    assert len(late) == 5


def test_the_made_up_weeks_differ_in_what_makes_them_hard(settings: Settings) -> None:
    weeks = {what: reports for what, _, reports in ai_check_made_up.team_weeks(settings)}
    assert {what: len(reports) for what, reports in weeks.items()} == {
        "Two reports": 2,
        "Seven reports": 7,
        "The same help asked for twice": 4,
        "Little in them": 3,
        "One client in two reports": 3,
    }
    asked_for_help = " ".join(
        report.parts["help"][1]
        for report in weeks["The same help asked for twice"]
        if "help" in report.parts
    )
    assert asked_for_help.count("designer") == asked_for_help.count("price list") == 2
    for answer in (
        said for every in weeks.values() for one in every for _, said in one.parts.values()
    ):
        assert scrub(answer) == answer
    assert any(not report.parts for report in weeks["Little in them"])
    naming = [
        report
        for report in weeks["One client in two reports"]
        if any("Northwind" in answer for _, answer in report.parts.values())
    ]
    assert len(naming) == 2


@pytest.mark.integration
async def test_plan_my_day_asks_the_same_about_such_days(
    world: World, session: AsyncSession, settings: Settings, claude: Recorder
) -> None:
    samples = await CHECKS["day_plan"].samples(session, settings, OWN_SAMPLES)
    for (what, day), sample in zip(ai_check_made_up.days(settings), samples, strict=True):
        assert sample.subject == what
        with pytest.raises(NoOrder):  # the made-up Claude picks nothing
            await ask_order(
                world.factory,
                lambda: cast(Claude, claude),
                uuid.uuid4(),
                build_request(day, names_ok=False, candidates=ai_check_made_up.NAMES),
                settings,
                Budget(cap_usd=Decimal(1), max_searches=0),
            )
        assert asked_for(claude.asked[-1]) == would_ask("day_plan", sample)


@pytest.mark.integration
async def test_the_teams_summary_asks_the_same_about_such_reports(
    world: World, session: AsyncSession, settings: Settings, claude: Recorder
) -> None:
    """The made-up reports, sent by seven people, with their names in our copy of HubSpot."""
    await add(world, *clients())
    people = [await rep(world, f"r{number}", owner=f"80{number}") for number in range(1, 8)]
    weeks = ai_check_made_up.team_weeks(settings)
    samples = await CHECKS["team_summary"].samples(session, settings, OWN_SAMPLES)
    assert [sample.subject for sample in samples] == [what for what, _, _ in weeks]
    for (_, week, reports), sample in zip(weeks, samples, strict=True):
        sent_at = datetime.combine(week.end, time(9), tzinfo=MELBOURNE)
        await add(
            world,
            *(
                WeeklyReport(
                    user_id=person.id,
                    week_start=week.start,
                    status="sent",
                    trigger="job",
                    stage=2,
                    questions=questions_of(settings),
                    answers=[
                        {"key": key, "text": report.parts.get(key, ("", ""))[1]} for key in KEYS
                    ],
                    numbers={},
                    counted_at=sent_at,
                    sent_at=sent_at,
                )
                for person, report in zip(people, reports, strict=False)
            ),
        )
        await team_summary.write_summary(world.app, settings, week, sent_at + DAY)
        assert asked_for(claude.asked[-1]) == would_ask("team_summary", sample)
    assert len(claude.asked) == len(weeks)


# --- The five from our copy of HubSpot -----------------------------------------------------------


@pytest.mark.integration
async def test_the_weeks_summary_asks_the_same(
    world: World, session: AsyncSession, settings: Settings, claude: Recorder
) -> None:
    await add(
        world,
        *clients(),
        a_meeting("held", 1, HELD, notes=f"{said(1)} Sample Health has one.", outcome="COMPLETED"),
        a_call("c1", 1, at(2026, 12, 17)),
        a_meeting("soon", 1, TOMORROW),
        a_meeting("first", 3, TOMORROW + HOUR, owner_id="901", contact_ids=[]),
        a_meeting("shared", 2, TOMORROW, attendee_owner_ids=["903"]),
        a_meeting("off", 4, TOMORROW, outcome="CANCELED"),
        a_meeting("over", 5, NOW - DAY),
    )
    await rep(world, "sam", owner="901", features=("companies.meetings", "calendar.book"))
    samples = await CHECKS["week_summary"].samples(session, settings, OWN_SAMPLES)
    # Sam has two meetings to come, and Priya and the third owner share one. The fourth's is
    # cancelled, and the fifth's is over.
    assert [sample.subject for sample in samples] == [
        "Sam Sample, the week of Monday 4 January 2027",
        "Priya, the week of Monday 4 January 2027",
        "HubSpot owner 903, the week of Monday 4 January 2027",
        "Sam Sample, the week of Monday 14 December 2026",
    ]
    await week_summary_job.write_all(world.app, settings, NOW)
    (asked,) = claude.asked  # the only account
    assert asked_for(asked) == would_ask("week_summary", samples[0])


@pytest.mark.integration
async def test_with_few_meetings_to_come_earlier_weeks_are_read_as_they_were(
    world: World, session: AsyncSession, settings: Settings
) -> None:
    """Next week comes after this week, then the weeks before, each as on its Monday morning."""
    await add(
        world,
        *clients(),
        a_meeting("next", 2, NOW + 7 * DAY),
        a_meeting("held", 1, at(2026, 12, 8), notes="They liked both layouts."),
        a_meeting("older", 3, at(2026, 11, 24)),
        a_call("before", 1, at(2026, 12, 4), note="They asked for a plan."),
        a_call("after", 1, at(2026, 12, 9), note="They picked the second one."),
    )
    samples = await CHECKS["week_summary"].samples(session, settings, OWN_SAMPLES)
    assert [sample.subject for sample in samples] == [
        "Priya, the week of Monday 11 January 2027",
        "Sam, the week of Monday 7 December 2026",
        "HubSpot owner 903, the week of Monday 23 November 2026",
    ]
    december = samples[1].prompt
    assert "They asked for a plan." in december
    assert "both layouts" not in december and "second one" not in december


@pytest.mark.integration
async def test_what_we_promised_reads_the_same_notes(
    world: World, session: AsyncSession, settings: Settings, claude: Recorder
) -> None:
    await add(
        world,
        *clients(),
        *(
            a_call(f"c{place}", place, at(2026, 12, place), note=f"{said(place)} As Northwind did.")
            for place in (1, 2, 3)
        ),
        *(a_meeting(f"soon{place}", place, NOW + (4 - place) * DAY) for place in (1, 2, 3)),
    )
    samples = await CHECKS["promises"].samples(session, settings, OWN_SAMPLES)
    assert [sample.subject for sample in samples] == [
        "Sample Labs",  # met first
        "Sample Logistics",
        "Northwind",
    ]
    await promises_job.read_all(world.app, settings, NOW)
    assert [asked_for(one) for one in claude.asked] == [
        would_ask("promises", sample) for sample in samples
    ]


@pytest.mark.integration
async def test_with_no_meeting_soon_the_notes_are_of_the_companies_called_last(
    world: World, session: AsyncSession, settings: Settings
) -> None:
    await add(
        world,
        *clients(),
        a_call("new", 1, at(2026, 12, 17), note="I'll send the plan."),
        a_call("old", 1, at(2026, 12, 3), note="I'll book the visit."),
        a_call("labs", 3, at(2026, 12, 10), note="I'll ask Sam."),
        a_call("missed", 2, at(2026, 12, 18), outcome="No answer", note="I'll ring again."),
        a_call("short", 4, at(2026, 12, 18), note="Ok."),
    )
    samples = await CHECKS["promises"].samples(session, settings, OWN_SAMPLES)
    notes = [json.loads(sample.prompt.splitlines()[1])["note"] for sample in samples]
    # One of each company before a second one.
    assert notes == ["I'll send the plan.", "I'll ask Sam.", "I'll book the visit."]
    assert [s.subject for s in samples] == ["Northwind", "Sample Labs", "Northwind"]


@pytest.mark.integration
async def test_the_thank_you_email_asks_the_same_about_such_an_answer(
    world: World, session: AsyncSession, settings: Settings, claude: Recorder
) -> None:
    """HubSpot's own notes of a meeting, and the same words as an answer to "How did it go?". The
    guest isn't at the company in HubSpot, and the notes name them and a third company too."""
    notes = f"{said(1)} {GUEST} asked what Sample Labs paid for theirs."
    await add(
        world,
        *clients(),
        HubSpotContact(hubspot_id="301", hubspot_company_id="104", name=GUEST),
        a_meeting("first", 1, at(2026, 12, 1), notes="An older one that isn't read."),
        a_meeting("held", 1, HELD, notes=notes, contact_ids=["301"], outcome="COMPLETED"),
        a_meeting("noshow", 2, HELD, notes=said(2), outcome="NO_SHOW"),
        a_meeting("empty", 3, HELD, notes=" "),
        a_meeting("later", 4, TOMORROW, notes=said(4)),
        a_meeting("short", 5, HELD, notes="Good."),
    )
    (sample,) = await CHECKS["thank_you"].samples(session, settings, OWN_SAMPLES)
    assert sample.subject == "Northwind"

    sam = await rep(world, "sam", owner="901", features=("companies.meetings",))
    booking_id = uuid.uuid4()
    words = f"Meeting held: Northwind and Contour (Tue 15 Dec).\n{notes}"
    await add(world, a_write(follow_up_subject(booking_id), app="calendar", note="71", said=words))
    went = MeetingWent(
        booking_id=booking_id,
        user_id=sam.id,
        went="held",
        title="Northwind and Contour",
        starts_at=HELD,
        ends_at=HELD + HOUR,
        company_id="101",
        company_name="Northwind",
        contact_id="301",
        contact_name=GUEST,
        hubspot_meeting_id="held",
        notes=notes,
        next_step=None,
    )
    world.clock.now = HELD + 2 * HOUR
    after_notes.meeting_went(world.app, went)
    await writer_of(world.app).wait()
    await stop_thank_yous(world.app)
    (asked,) = [one for one in claude.asked if one["form"] is ThankYouAnswer]
    assert asked_for(asked) == would_ask("thank_you", sample)


@pytest.mark.integration
async def test_the_weekly_report_fills_itself_in_from_the_same_notes(
    world: World, session: AsyncSession, settings: Settings, claude: Recorder
) -> None:
    """The fill of Tuesday 10 November, which has the most new notes. Monday's were read by then,
    and Wednesday's weren't there yet. Sam has an account, so a note logged in Contour HQ goes, and
    it names a client of Monday's."""
    sam = await rep(world, "sam", owner="901")
    await add(
        world,
        *clients(),
        *(a_call(f"c{n}", 1, when) for n, when in enumerate(CALLS)),
        a_call("monday", 4, at(2026, 11, 9, 11), owner_id="901"),
        a_meeting("tuesday", 1, at(2026, 11, 10, 14), notes="They liked the second layout."),
        a_note(
            sam.id,
            at(2026, 11, 10, 15),
            "We agreed on a site visit, as at Sample Health.",
            company=("103", "Sample Labs"),
        ),
    )
    (sample,) = await CHECKS["weekly_fill"].samples(session, settings, 1)
    assert sample.subject == "Sam Sample, Tuesday 10 November 2026"
    assert sample.prompt.count('"kind"') == 5  # three calls, the meeting and the note
    for day in (9, 10):
        await weekly_fill.fill_all(world.app, settings, at(2026, 11, day, 17))
    assert len(claude.asked) == 2
    assert asked_for(claude.asked[-1]) == would_ask("weekly_fill", sample)


@pytest.mark.integration
async def test_call_tips_ask_the_same_of_the_same_calls(
    world: World, session: AsyncSession, settings: Settings, claude: Recorder
) -> None:
    await add(
        world,
        *clients(),
        # Sam has enough calls, and two of them led to a meeting.
        *(a_call(f"a{n}", 1, when) for n, when in enumerate(CALLS)),
        a_meeting("held", 1, HELD, notes=said(1)),
        # Priya has enough, and none led anywhere. The third owner has one too few.
        *(a_call(f"b{n}", 2, when) for n, when in enumerate(CALLS)),
        *(a_call(f"c{n}", 3, when) for n, when in enumerate(CALLS[1:])),
        a_meeting("held3", 3, HELD, notes=said(3)),
    )
    await rep(world, "sam", owner="901")
    (sample,) = await CHECKS["call_tips"].samples(session, settings, OWN_SAMPLES)
    assert sample.subject == "Sam Sample"
    await call_tips_job.write_all(world.app, settings, NOW)
    (asked,) = claude.asked
    assert asked_for(asked) == would_ask("call_tips", sample)


@pytest.mark.integration
async def test_an_owner_is_their_newest_account_or_somebody_made_up(
    world: World, session: AsyncSession
) -> None:
    await add(world, *clients())
    await rep(world, "jo", owner="901")
    world.clock.advance(days=1)
    newest = await rep(world, "sam", owner="901")
    people = await ai_check_store.people_of(session, ["903", "902", "901"])
    assert [(owner, user.name) for owner, user in people.items()] == [
        ("901", "Sam Sample"),
        ("902", "Priya"),  # by the name our copy has
        ("903", "HubSpot owner 903"),
    ]
    assert people["901"].id == newest.id
    assert await ai_check_store.people_of(session, []) == {}


# --- All seven -----------------------------------------------------------------------------------


@pytest.mark.integration
async def test_an_empty_copy_gives_only_the_made_up_ones(
    world: World, session: AsyncSession, settings: Settings, tmp_path: Path
) -> None:
    made = {task: len(await CHECKS[task].samples(session, settings, 5)) for task in CHECKS}
    assert made == {**dict.fromkeys(FROM_THE_COPY, 0), **dict.fromkeys(MADE_UP, 5)}
    # And one of the five alone says so.
    folder, specs = tmp_path / "out", load_apps(["companies"])
    text, ok = await ai_check.free(
        folder, 5, sessions=world.factory, settings=settings, specs=specs, task="call_tips"
    )
    assert not ok and not folder.exists()
    assert text == (
        "No samples: the HubSpot copy has nothing to take them from yet. Copy HubSpot first "
        "(engine hubspot-sync)."
    )


@pytest.mark.integration
async def test_no_more_than_asked_for_and_nothing_is_saved_or_logged(
    world: World, session: AsyncSession, settings: Settings, caplog: pytest.LogCaptureFixture
) -> None:
    await add(world, *a_full_copy())
    for name in ("apps", "core"):
        caplog.set_level(logging.DEBUG, logger=name)
    for task, check in CHECKS.items():
        for count in (1, 2, 5):
            assert len(await check.samples(session, settings, count)) == count, (task, count)
    assert not session.new and not session.dirty
    assert await session.scalar(select(func.count()).select_from(User)) == 0  # no made-up account
    for name in (*COMPANIES.values(), CLIENT, "layouts"):
        assert name not in caplog.text


@pytest.mark.integration
async def test_a_clients_name_goes_only_while_hubspots_names_may(
    world: World, session: AsyncSession, settings: Settings
) -> None:
    await add(world, *a_full_copy())

    async def prompts(task: str, chosen: Settings) -> str:
        samples = await CHECKS[task].samples(session, chosen, OWN_SAMPLES)
        assert len(samples) == OWN_SAMPLES
        return "\n".join(sample.prompt for sample in samples)

    for task in CHECKS:
        hidden, named = await prompts(task, settings), await prompts(task, with_names(settings))
        for name in ("Northwind", "Sample Logistics", "Sample Labs", "Sample Health", CLIENT):
            assert name not in hidden, (task, name)
        assert "{company1}" in hidden and "{company1}" not in named, task
        assert "Northwind" in named, task
        assert "@" not in hidden + named


@pytest.mark.integration
async def test_the_free_part_makes_35_samples_and_sends_nothing(
    world: World,
    session: AsyncSession,
    settings: Settings,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """`engine ai-check --own`, on a copy of HubSpot with enough in it."""
    await add(world, *a_full_copy())

    def no_claude() -> Any:
        raise AssertionError("the free part asked for Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    text, ok = await cli._ai_check_send(
        tmp_path, OWN_SAMPLES, paid=False, specs=load_apps(["companies"]), own=True
    )
    assert ok, text
    counted = ", ".join(f"5 for {task.name}" for task in REP_TASKS)
    assert text.splitlines()[0] == f"Built the samples: {counted}."
    assert "The paid part sends 35 requests (7 tasks, each with its own setup" in text
    assert text.endswith("Nothing was sent. To send them: engine ai-check --own --yes")
    samples = json.loads((tmp_path / "own-samples.json").read_text(encoding="utf-8"))
    assert [(row["task"], row["number"]) for row in samples] == [
        (task.key, number) for task in REP_TASKS for number in range(1, 6)
    ]
    assert all(row["system"] and row["prompt"] and row["subject"] for row in samples)
    for name in (*COMPANIES.values(), CLIENT, "HubSpot owner"):
        assert name not in text  # the words on screen can go in the Log
    assert (await session.scalars(select(SearchLog))).all() == []
