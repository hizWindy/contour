"""Every answer the demo's stand-in for Claude can give (PLAN-V39 T4-3).

The samples in the database and the stand-ins' saved records are read by `test_companies.py`.
These are the answers made on a click: a run, "Research a company" with a typed name, a Why
now, a deal review, Reporting's helpers, and the demo's own (call prep's script, a pre-read's
summaries, the weekly report's draft, daily lines and team summary, call tips, a day plan, what a
note promises, the week's summary and a thank-you email). Each goes through the same reader
(`tests/demo/reserved.py`): no website, email address or phone number in an answer, in a page it
says it read or in a search it says it made can reach anyone.

No database, no network: the stand-in answers from saved samples.
"""

import inspect
import re
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from pydantic import BaseModel

from apps.companies.call_tips import CallTipsAnswer, build_request, check_answer
from apps.companies.call_tips_store import MyCall
from apps.companies.day_plan import (
    Day,
    DayPlanAnswer,
    NextMeeting,
    Promised,
    TaskFacts,
    own_order,
)
from apps.companies.day_plan import build_request as build_day
from apps.companies.day_plan import check_answer as check_day
from apps.companies.deals.review import DealReviewAnswer
from apps.companies.known_names import NO_NAMES, NameCandidates
from apps.companies.meeting_form import FormAnswer
from apps.companies.prep import PrepAnswer
from apps.companies.promises import Checked, PromisesAnswer
from apps.companies.promises import build_request as build_note
from apps.companies.promises import check_answer as check_promises
from apps.companies.promises_store import NewPromise, Note
from apps.companies.team_summary import SentReport, SummaryAnswer, check_summary
from apps.companies.team_summary import build_request as build_summary
from apps.companies.thank_you import Draft, Line, ThankYouAnswer
from apps.companies.thank_you import build_request as build_meeting
from apps.companies.thank_you import check_answer as check_thank_you
from apps.companies.week_summary import Known, Lines, Meeting, WeekSummaryAnswer
from apps.companies.week_summary import Week as MeetingWeek
from apps.companies.week_summary import build_request as build_week
from apps.companies.week_summary import check_answer as check_week
from apps.companies.weekly_fill import FillAnswer, build_fill, check_fill
from apps.companies.weekly_report import WeeklyAnswer
from apps.companies.weekly_week import Week, WeekNote
from apps.dashboards.ask import NumbersPick
from apps.dashboards.leads_worked import LeadsWorkedAnswer
from apps.dashboards.notes import WhatChangedAnswer
from apps.lead_finder.deep import DeepAnswer
from apps.lead_finder.fields import COMPANY_FORMS, AngleNotes, Candidates, CompanyFacts
from apps.lead_finder.rivals import RivalCandidates
from apps.lead_finder.why import WhyNowAnswer
from core.claude.client import WebTools
from core.hubspot.tasks import OpenTask
from demo import claude as own
from tests.demo.reserved import could_reach_someone, hosts_in, phones_in
from tests.e2e import samples as shared
from tests.e2e import serve as fake_backend
from tests.lead_finder import samples as lead_samples

TODAY = date.today()
# A note as a helper that reads one asks about it: one JSON line in its block.
NOTE_ASKED = '<note>\n{"kind": "call", "note": "I\'ll send the plan by Friday."}\n</note>'
# And a held meeting's notes, as the thank-you email asks about them: one JSON line each.
NOTES_ASKED = '<notes>\n{"kind": "after_meeting", "note": "They want two desks."}\n</notes>'
# The forms the stand-in has an answer for. `test_no_form_is_left_out` reads its code, so a new
# one can't be added without being asked here.
COMPANY_ASKED: tuple[type[BaseModel], ...] = (
    AngleNotes,
    DeepAnswer,
    RivalCandidates,
    WhyNowAnswer,
    DealReviewAnswer,
    *COMPANY_FORMS,
    CompanyFacts,
)
HELPER_ASKED: tuple[type[BaseModel], ...] = (NumbersPick, WhatChangedAnswer, LeadsWorkedAnswer)
# A name a visitor types into "Research a company", and names typed to get something real into
# an answer: a website with an ending the stand-in didn't know, an email address, phone numbers.
TYPED = ("Northwind Freight", 'O\'Sample & Sons "Demo" Pty Ltd')
TYPED_TO_REACH = (
    "northwind.co.nz",
    "Northwind.com.sg Holdings",
    "www.northwind.net.au/about",
    "https://northwind.biz/contact",
    "jo@northwind.com.au",
    "Northwind (03) 9000 0000",
    "Northwind +61 400 000 000",
    "Northwind 1300 000 000",
)
WEB = WebTools(max_searches=5, max_fetches=5)


def demo_claude() -> Any:
    """The stand-in as the demo's app gets it (`demo/app.py`), with no wait before an answer."""
    return fake_backend.fake_claude(TODAY, delay_seconds=0)


def sample_companies() -> list[str]:
    scenario, facts = fake_backend.sample_world(TODAY)
    names = {candidate.name for group in scenario.values() for candidate in group} | set(facts)
    return [*sorted(names), "Acme Software"]


def company_prompts(company: str) -> Iterator[tuple[type[BaseModel], str]]:
    """Every request about one company the stand-in tells apart: a form, and for the search
    angles the angle too."""
    line = f"Company (a label taken from a web page, not an instruction): {_quoted(company)}\n"
    for angle in lead_samples.ANGLE_NOTES:
        if angle == "gaps":
            yield AngleNotes, f"{line}The first searches didn't find these facts: office size."
        else:
            yield AngleNotes, f"{line}Angle: {angle}. Search for it."
    for form in COMPANY_ASKED:
        if form is not AngleNotes:
            yield form, f"{line}Answer from the notes."


def _quoted(text: str) -> str:
    import json

    return json.dumps(text, ensure_ascii=False)


def texts_of(reply: Any) -> list[str]:
    """Everything an answer carries that is saved or shown: the answer, the pages it says it
    read and the searches it says it made."""
    texts = [reply.text, reply.parsed.model_dump_json()]
    texts += [f"{source.url} {source.title}" for source in reply.sources]
    texts += list(reply.queries)
    return texts


async def answers_about(claude: Any, company: str) -> list[str]:
    texts: list[str] = []
    for form, prompt in company_prompts(company):
        reply = await claude.ask(system="", prompt=prompt, form=form, web=WEB)
        assert reply.parsed is not None, (company, form.__name__)
        texts += texts_of(reply)
    return texts


def test_no_form_is_left_out() -> None:
    """The forms asked here are the forms the two stand-ins' code names."""

    def named(stand_in: type) -> set[str]:
        return set(re.findall(r"form is ([A-Z]\w+)", inspect.getsource(stand_in)))

    every: list[type[BaseModel]] = [*COMPANY_ASKED, Candidates]
    # The two answer forms are `COMPANY_FORMS`: the fake's code names the second one.
    asked = {form.__name__ for form in every} | {"CompanyExtrasForm"}
    assert named(lead_samples.FakeClaude) <= asked, named(lead_samples.FakeClaude) - asked
    assert named(shared.HelperClaude) == {form.__name__ for form in HELPER_ASKED}
    assert demo_claude().reserved_sites


async def test_no_answer_about_a_sample_company_can_reach_anyone() -> None:
    claude = demo_claude()
    texts: list[str] = []
    for company in sample_companies():
        texts += await answers_about(claude, company)

    assert len(texts) > 300
    assert could_reach_someone(texts) == set()
    # The answers do name websites (all reserved): the reader had something to read.
    assert len({host for text in texts for host in hosts_in(text)}) >= 10


async def test_no_discovery_answer_can_reach_anyone() -> None:
    claude = demo_claude()
    scenario, _ = fake_backend.sample_world(TODAY)
    texts: list[str] = []
    found = 0
    for trigger, city in [*scenario, ("lease_ending", "Hobart")]:
        for sweep in (1, 2, 3, 4):
            prompt = f'Trigger: "{trigger}"\nCity: "{city}"\n' + (
                f"Sweep: {sweep}\n" if sweep > 1 else ""
            )
            reply = await claude.ask(system="", prompt=prompt, form=Candidates, web=WEB)
            found += len(reply.parsed.companies)
            texts += texts_of(reply)

    assert found == sum(len(group) for group in scenario.values())  # sweep 1 finds them all
    assert could_reach_someone(texts) == set()


@pytest.mark.parametrize("company", [*TYPED, *TYPED_TO_REACH])
async def test_no_answer_about_a_typed_name_can_reach_anyone(company: str) -> None:
    """A visitor's own words come back in the answer (the sample is told under the name they
    typed). A website, an email address or a phone number among them comes back as a reserved
    one, and the stand-in never makes a new name out of half of one."""
    texts = await answers_about(demo_claude(), company)

    assert could_reach_someone(texts) == set(), company
    assert not {phone for text in texts for phone in phones_in(text)} - {
        lead_samples.RESERVED_NUMBER.replace(" ", "")
    }


async def test_a_plain_typed_name_comes_back_as_it_was_typed() -> None:
    """Moving what could reach someone changes nothing else: a name with no website, email or
    phone in it is told as typed, with its own made-up website under a reserved name."""
    claude = demo_claude()
    for company in TYPED:
        reply = await claude.ask(
            system="", prompt=f"Company: {_quoted(company)}\n", form=CompanyFacts
        )
        assert reply.parsed.name == company
        slug = re.sub(r"[^a-z0-9]+", "", company.casefold())
        assert reply.parsed.website.value == f"{slug}.example.com"
        assert company in reply.parsed.who_they_are[0]


async def test_no_answer_of_reportings_helpers_can_reach_anyone() -> None:
    helper = shared.HelperClaude(demo_claude())
    prompts = {
        NumbersPick: [
            f"<questions>bd.first_meetings bd.calls_made sales.won_quarter sales.win_rate"
            f"</questions><asked>{asked}"
            for asked in (
                "how many meetings did I book last week?",
                "calls made",
                "what did we win?",
                "our win rate",
                "ring 0400 000 000 or see northwind.com.au",
            )
        ],
        WhatChangedAnswer: ["BD pipeline", "Sales pipeline"],
        LeadsWorkedAnswer: ["Leads that worked"],
    }
    texts: list[str] = []
    for form in HELPER_ASKED:
        for prompt in prompts[form]:
            reply = await helper.ask(system="", prompt=prompt, form=form)
            texts += texts_of(reply)
    # Anything else goes to the Lead Finder's stand-in, as in the app.
    texts += texts_of(
        await helper.ask(system="", prompt='Company: "Sample Health"\n', form=WhyNowAnswer)
    )

    assert len(texts) >= 16
    assert could_reach_someone(texts) == set()


def test_the_stand_in_answers_from_the_requests_own_facts() -> None:
    prompt = (
        "The call is a cold call. A cold call: say who you are.\n\nFacts pack:\n"
        "F1 (HubSpot: company): It is a made-up law firm in Melbourne.\n"
        "F2 (HubSpot: Melbourne office): Level 12, 20 Sample Street.\n"
        "F3 (HubSpot: deal): A fitout deal is open.\n"
        "F4 (HubSpot call, 4 Dec 2026): A call that had no answer.\n"
    )

    script = own.call_script(prompt)
    summaries = own.pre_read(prompt)

    assert [fact.id for fact in own.facts_in(prompt)] == ["F1", "F2", "F3", "F4"]
    assert script.opener[0].sources == ["F1"] and "Contour" in script.opener[0].text
    assert [line.sources for line in script.why_now] == [["F3"], ["F4"]]
    assert [item.sources for item in script.questions] == [["F2"], ["F3"], ["F1"]]
    assert (script.still_there, script.news, script.pages) == ("unknown", [], [])
    assert [item.text for item in summaries.what_they_do] == [
        "It is a made-up law firm in Melbourne."
    ]
    assert [item.sources for item in summaries.what_we_know] == [["F2"], ["F3"]]
    assert [item.sources for item in summaries.talks_so_far] == [["F4"]]
    # With no deal, lead or talk in the pack, why now rests on the company's own fact.
    bare = own.call_script("Facts pack:\nF1 (HubSpot: company): Based in Perth.\n")
    assert [line.sources for line in bare.why_now] == [["F1"]]
    assert "Thanks for taking the call" in bare.opener[0].text  # not a cold call
    # A weekly draft holds no digit: the number check would throw such a line out.
    weekly = own.weekly_report("")
    said = (*weekly.wins, *weekly.help, *weekly.focus)
    assert not any(char.isdigit() for line in said for char in line)


def test_the_stand_ins_daily_lines_name_their_day_and_pass_the_checks() -> None:
    """So each weekday adds lines of its own to a demo report (PLAN-V41 T3-6): a line that is in
    the report already wouldn't come again."""
    week, said = Week(date(2026, 11, 2)), []
    for day in (3, 4):
        at = datetime(2026, 11, day, 1, tzinfo=UTC)
        note = WeekNote("call", at, "Sample Health", None, None, "They want 2 floors.", id="call:1")
        request = build_fill(
            week=week,
            questions=[{"key": "wins", "text": "What were your wins this week?"}],
            unread=[note],
            notes=[note],
            names_ok=False,
            candidates=NO_NAMES,
        )
        answer = own.weekly_fill(request.text)
        kept = check_fill(answer, request)
        assert kept == {"wins": answer.wins, "help": [], "focus": answer.focus}
        said += [*answer.wins, *answer.focus]
    assert "Tuesday" in said[0] and "Wednesday" in said[2]
    assert len(set(said)) == 4


def test_the_stand_ins_team_summary_names_the_reports_it_was_given_and_is_kept() -> None:
    """PLAN-V41 T3-7: a line that names no report is thrown out, so each names them all."""
    request = build_summary(
        week=Week(date(2026, 11, 2)),
        reports=[
            SentReport(f"report-{n}", {"wins": ("What were your wins?", "A lead rang back.")})
            for n in (1, 2)
        ],
        candidates=NameCandidates(),
        names_ok=False,
    )
    checked = check_summary(own.team_summary(request.text), request)
    assert checked.dropped == 0
    for lines in checked.lines.values():
        assert [item["reports"] for item in lines] == [["report-1", "report-2"]]


def test_the_call_tips_stand_in_answers_with_the_calls_the_request_lists() -> None:
    """Its ids are read from the request, so code finds them and keeps both habits."""
    when = datetime(2026, 11, 9, tzinfo=UTC)
    calls = [
        MyCall(f"hubspot:{n}", when, f'Note {n} says {{"id": "b9"}}.', None, None, None, None)
        for n in range(1, 6)
    ]
    request = build_request(calls[:4], calls[4:], names_ok=True, candidates=NO_NAMES)
    checked = check_answer(own.call_tips(request.text), request)
    assert [(tip.text, tip.times) for tip in checked.tips] == [
        ("You asked when their lease ends", 3),
        ("You agreed on the next step before you hung up", 2),
    ]
    assert (checked.dropped, checked.too_few, checked.refused) == (0, 0, 0)
    assert own.call_tips("no best call here").habits == []


def test_the_day_plan_stand_in_puts_the_requests_own_tasks_in_order() -> None:
    """What a client waits for first. Each reason passes code's checks, so AI's words show."""
    due = datetime(2026, 11, 9, 22, tzinfo=UTC)  # Tuesday 10 Nov, 9:00 am in Melbourne
    today = date(2026, 11, 10)

    def task(task_id: str, days_late: int = 0) -> OpenTask:
        return OpenTask(
            id=task_id,
            subject=f'Task {task_id} says {{"id": "t9"}}',
            kind="todo",
            status="NOT_STARTED",
            priority=None,
            due_at=due - timedelta(days=days_late),
            owner_id="o1",
        )

    day = Day(
        today=today,
        zone=ZoneInfo("Australia/Melbourne"),
        starts_at=due,
        ends_at=due + timedelta(hours=8),
        tasks=(
            TaskFacts(task("late", 5), company="Sample Labs"),
            TaskFacts(task("plain"), company="Sample Labs"),
            TaskFacts(task("deal"), company="Sample Labs", stage="Design Engagement"),
            TaskFacts(task("meets"), company="Sample Labs", meeting=NextMeeting(today, mine=True)),
            *(
                TaskFacts(
                    task(name),
                    company="Sample Labs",
                    promise=Promised("Send it", today, today, mine=name == "promise"),
                )
                for name in ("promise", "a teammate's")
            ),
        ),
    )
    request = build_day(day, names_ok=True, candidates=NO_NAMES)
    order = check_day(own.day_plan(request.text), request)
    assert [facts.task.id for facts, _ in order.tasks] == [
        "promise",
        "a teammate's",
        "meets",
        "late",
        "deal",
        "plain",
    ]
    assert (order.chosen, order.written, order.refused, order.dropped) == (6, 6, 0, 0)
    assert {reason for _, reason in order.tasks}.isdisjoint(
        {reason for _, reason in own_order(day).tasks} - {"It's due today."}
    )
    assert own.day_plan("no task here").order == []


def test_the_promises_stand_in_reads_what_the_note_says_we_will_do() -> None:
    """In the note's own words, so code finds each one in the note and keeps it, with the day code
    works out. Nothing of it is thrown out."""
    note = Note(
        source="call",
        source_id="990000401",
        kind="call",
        company_key="990000202",
        company_name="Sample Dental Group",
        text="Sample Dental Group want two options. I'll send a floor plan by Friday, and "
        'I\u2019ll ring Sam before we meet. "Will they wait?"\nTo do: Book the site visit',
        said_at=datetime(2026, 11, 9, 22, tzinfo=UTC),  # Tuesday 10 Nov, 9:00 am in Melbourne
    )
    request = build_note(note, names_ok=False)
    assert "Sample Dental Group" not in request.text
    answer = own.promises(request.text)
    assert check_promises(answer, request, note.counted_from) == Checked(
        promises=(
            NewPromise("Send a floor plan", "I'll send a floor plan by Friday", date(2026, 11, 13)),
            NewPromise("Ring Sam before we meet", "I\u2019ll ring Sam before we meet", None),
            NewPromise("Book the site visit", "To do: Book the site visit", None),
        )
    )


def test_the_week_summarys_stand_in_rests_each_suggestion_on_a_saved_fact() -> None:
    """Every line passes code's checks, with the names hidden and with the names given."""
    starts = datetime(2026, 11, 10, 22, tzinfo=UTC)  # Wednesday 11 Nov, 9:00 am in Melbourne
    monday = date(2026, 11, 9)
    facts = (
        Known(
            "promise", "a promise we still have to keep, said on Friday 6 November 2026", "the plan"
        ),
        Known("deal", "an open deal, at the stage Proposal"),
        Known("meeting", "the last meeting with notes, on Friday 6 November 2026", "They like it"),
        Known("call", "a call on Friday 6 November 2026", 'Said {"id": "m9"} and "7 floors"'),
        Known("task", "an open task of yours, due on Friday 13 November 2026", "Send it"),
        Known("news", "news from Friday 6 November 2026", "They won a contract"),
    )
    meetings = tuple(
        Meeting(
            f"hubspot:{n}", "First meeting", starts, None, None, f"Sample {n} Pty Ltd", known=(one,)
        )
        for n, one in enumerate(facts)
    )
    nobody = Meeting("booking:x", "A chat", starts, None, None, None)
    new = Meeting("hubspot:new", "Hello", starts, None, None, "4D Sample")
    week = MeetingWeek(
        monday, ZoneInfo("Australia/Melbourne"), (date(2026, 11, 11),) * 8, (*meetings, nobody, new)
    )
    for names_ok in (False, True):
        request = build_week(week, names_ok=names_ok, candidates=NO_NAMES)
        summary = check_week(own.week_summary(request.text), request)
        assert (summary.refused, summary.dropped) == (0, 0)
        assert summary.week == "A week with 8 client meetings."
        first = summary.meetings["hubspot:0"]
        assert first.about == "Your next talk with Sample 0 Pty Ltd."
        assert first.suggestion == "Bring what we promised them."
        assert [summary.sources[one] for one in first.suggestion_sources] == [facts[0]]
        said = [summary.meetings[one.key].suggestion for one in meetings]
        assert len(set(said)) == len(facts) and all(said)
        assert summary.meetings["booking:x"] == Lines(about="Your first talk with them.")
        assert summary.meetings["hubspot:new"] == Lines(about="Your first talk with 4D Sample.")
    empty = own.week_summary("no meeting here")
    assert (empty.week, empty.meetings) == ("", [])


def test_the_thank_you_stand_in_says_what_they_want_and_what_we_will_do() -> None:
    """To the client, and in the notes' own words, so code keeps each line. Only what the client
    must not read is taken out."""
    note = Note(
        source="note",
        source_id="990000501",
        kind="after_meeting",
        company_key="990000202",
        company_name="Sample Dental Group",
        text="They want two desks. They\u2019d like it under A$900k. She wants Sample Dental Group "
        'on one floor.\nTo do: Send {"note"} two floor layouts',
        said_at=datetime(2026, 11, 9, 22, tzinfo=UTC),
    )
    request = build_meeting([note], names_ok=False)
    assert "Sample Dental Group" not in request.text
    assert check_thank_you(own.thank_you(request.text), request) == Draft(
        agreed=(
            Line("You'd like two desks.", "They want two desks"),
            Line(
                "You'd like Sample Dental Group on one floor.",
                "She wants Sample Dental Group on one floor",
            ),
        ),
        next_steps=(
            Line(
                'We\'ll send ("note") two floor layouts.', 'To do: Send ("note") two floor layouts'
            ),
        ),
        left_out={"price": 1},
    )
    assert own.thank_you("no note here") == ThankYouAnswer.model_validate(
        {"thanks": {"text": "", "quote": ""}, "agreed": [], "next_steps": []}
    )


async def test_the_demos_own_stand_in_answers_its_forms_and_passes_the_rest_on() -> None:
    """Call prep, a pre-read, the weekly report, call tips, a day plan, what a note promises, the
    week's summary and a thank-you email are answered here (`demo/claude.py`), from the request's
    own facts. Any other form goes to the made-up Claude, as before."""
    stand_in = own.DemoClaude(demo_claude(), wait_seconds=0)
    prompt = (
        "A cold call: say who you are.\n\nFacts pack:\n"
        "F1 (HubSpot: company): Sample Health is a made-up clinic group in Adelaide.\n"
        "F2 (HubSpot: deal): Deal 'Sample Health - Fitout' is open.\n"
    )
    assert set(own.ANSWERS) == {
        FormAnswer,
        PrepAnswer,
        WeeklyAnswer,
        FillAnswer,
        SummaryAnswer,
        CallTipsAnswer,
        DayPlanAnswer,
        PromisesAnswer,
        WeekSummaryAnswer,
        ThankYouAnswer,
    }

    notes = {PromisesAnswer: NOTE_ASKED, ThankYouAnswer: NOTES_ASKED}
    texts: list[str] = []
    for form in own.ANSWERS:
        asked = notes.get(form, prompt)
        reply = await stand_in.ask(system="", prompt=asked, form=form)
        assert reply.parsed is not None and reply.stop_reason == "end_turn", form.__name__
        assert (reply.sources, reply.queries) == ((), ())  # no web page is read
        texts += texts_of(reply)
    passed_on = await stand_in.ask(
        system="", prompt='Company: "Sample Health"\n', form=WhyNowAnswer
    )
    assert isinstance(passed_on.parsed, WhyNowAnswer)
    texts += texts_of(passed_on)

    assert could_reach_someone(texts) == set()
