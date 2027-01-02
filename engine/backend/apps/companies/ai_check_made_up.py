"""Made-up days and weekly reports for `engine ai-check --own` (PLAN-V41 T3-9). Plan my day and the
team's summary have nothing to read on the laptop: it asks HubSpot for no tasks, and nobody sends
a report there. So each gets five samples that differ in what makes them hard.

Every name is made up, and there is no email address and no phone number. The dates are always the
same, so two checks can be compared. `ai_check_helpers.py` makes the requests.
"""

from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import UTC, date, datetime, time, timedelta
from typing import Final

from apps.companies.day_plan import (
    Day,
    NextMeeting,
    PlanMeeting,
    Promised,
    Taken,
    TaskFacts,
    all_taken,
    in_page_order,
    working_day,
)
from apps.companies.day_plan_job import task_minutes
from apps.companies.known_names import NameCandidates
from apps.companies.team_summary import SentReport
from apps.companies.weekly_boxes import KEYS
from apps.companies.weekly_report import questions_of
from apps.companies.weekly_week import Week
from core.ai_notes import MELBOURNE
from core.config import Settings
from core.hubspot.activities import TaskKind
from core.hubspot.tasks import OpenTask

NORTHWIND: Final = "Northwind"
LOGISTICS: Final = "Sample Logistics"
LABS: Final = "Sample Labs"
HEALTH: Final = "Sample Health"
COMPANIES: Final = {NORTHWIND: "101", LOGISTICS: "102", LABS: "103", HEALTH: "104"}  # HubSpot ids
PEOPLE: Final = ("Jo Sample",)
# The names our copy of HubSpot would find in the reports below.
NAMES: Final = NameCandidates(companies=tuple(COMPANIES), people=PEOPLE)

MON, TUE, WED, THU, FRI = (date(2027, 2, day) for day in range(1, 6))
NEXT_MON, NEXT_WED = date(2027, 2, 8), date(2027, 2, 10)
PLANNED_AT: Final = time(6, 55)  # when the morning's plans are made
QUALIFIED: Final = "Qualified Deal"
PROPOSAL: Final = "Proposal Sent"


# --- Plan my day ---------------------------------------------------------------------------------


def _at(day: date, clock: str) -> datetime:
    """A time on that day in Melbourne, like "13:30"."""
    return datetime.combine(day, time.fromisoformat(clock), tzinfo=MELBOURNE).astimezone(UTC)


def _task(
    kind: TaskKind,
    subject: str,
    due: date,
    company: str | None = None,
    *,
    meeting: NextMeeting | None = None,
    stage: str | None = None,
    promise: Promised | None = None,
) -> TaskFacts:
    return TaskFacts(
        task=OpenTask(
            id="",  # `_day` numbers them
            subject=subject,
            kind=kind,
            status="NOT_STARTED",
            priority=None,
            due_at=_at(due, "09:00"),
            owner_id="301",
            company_id=COMPANIES[company] if company is not None else None,
        ),
        company=company,
        meeting=meeting,
        stage=stage,
        promise=promise,
    )


def _met(day: date, start: str, end: str, company: str, *, travel: bool = False) -> Taken:
    """A client meeting of the day."""
    key = f"meeting:{COMPANIES[company]}"
    return Taken(_at(day, start), _at(day, end), travel, PlanMeeting(key=key, company_name=company))


def _busy(day: date, start: str, end: str) -> Taken:
    """Something else in their calendar."""
    return Taken(_at(day, start), _at(day, end))


def _day(
    settings: Settings,
    today: date,
    tasks: Sequence[TaskFacts],
    meetings: Sequence[Taken] = (),
    busy: Sequence[Taken] = (),
) -> Day:
    """A day as the morning's job knows it, with the hours and the lengths in Settings."""
    starts_at, ends_at = working_day(
        today,
        datetime.combine(today, PLANNED_AT, tzinfo=MELBOURNE),
        MELBOURNE,
        start=settings.calendar_day_start,
        end=settings.calendar_day_end,
    )
    numbered = [
        replace(one, task=replace(one.task, id=str(number)))
        for number, one in enumerate(tasks, start=1)
    ]
    return Day(
        today=today,
        zone=MELBOURNE,
        starts_at=starts_at,
        ends_at=ends_at,
        tasks=tuple(in_page_order(numbered)),
        taken=tuple(all_taken(meetings, busy)),
        travel=timedelta(minutes=settings.calendar_travel_minutes),
        minutes=task_minutes(settings),
        people=PEOPLE,
    )


def days(settings: Settings) -> list[tuple[str, Day]]:
    """Five days that differ, each with what it is."""
    tomorrow = NextMeeting(WED, mine=True)
    busy = _day(
        settings,
        TUE,
        [
            _task("call", "Ring back about the second floor", MON, HEALTH),
            _task("call", "Ask Jo Sample when the lease ends", TUE, NORTHWIND, meeting=tomorrow),
            _task("email", "Send the new floor plan", TUE, LOGISTICS, stage=PROPOSAL),
            _task("todo", "Book the site measure", TUE, LABS, stage=QUALIFIED),
            _task("email", "Who is coming to the workshop?", TUE, NORTHWIND, meeting=tomorrow),
            _task("call", "Ask who signs off the budget", TUE, LOGISTICS, stage=PROPOSAL),
            _task("todo", "Write up the site visit", TUE, HEALTH),
            _task("email", "Reply about the furniture samples", TUE, LABS, stage=QUALIFIED),
            _task("call", "Check if the brief has changed", TUE, LABS, stage=QUALIFIED),
            _task("email", "Send two case studies", TUE, HEALTH),
            _task("todo", "Plan next week's calls with Priya", TUE),
            _task("todo", "Finish my expense claim", TUE),
        ],
        [
            _met(TUE, "10:00", "11:00", LOGISTICS),
            _met(TUE, "13:30", "15:00", HEALTH, travel=True),
        ],
        [_busy(TUE, "16:00", "16:30")],
    )
    two_tasks = _day(
        settings,
        WED,
        [
            _task("call", "Follow up on the workshop", WED, NORTHWIND),
            _task(
                "email",
                "Send the brief back with our questions",
                WED,
                LABS,
                meeting=NextMeeting(FRI, mine=False),
            ),
        ],
    )
    layouts = Promised("Send the two layouts", said_on=TUE, due_on=THU, mine=True)
    a_promise = _day(
        settings,
        THU,
        [
            _task("todo", "Check the lift size for the new floor", WED, LOGISTICS, stage=PROPOSAL),
            _task("call", "Ask how the staff survey went", THU, HEALTH),
            _task("email", "Send Jo Sample the two layouts", THU, NORTHWIND, promise=layouts),
            _task(
                "call", "Ask about a second visit", THU, LABS, meeting=NextMeeting(FRI, mine=True)
            ),
            _task("todo", "Tidy up my contacts", THU),
        ],
        [_met(THU, "11:00", "12:00", LOGISTICS)],
    )
    today = NextMeeting(FRI, mine=True)
    full = _day(
        settings,
        FRI,
        [
            _task("email", "Send the notes from the workshop", FRI, NORTHWIND, meeting=today),
            _task("call", "Check the room is booked for us", FRI, HEALTH, meeting=today),
            _task(
                "todo",
                "Price the extra meeting room",
                FRI,
                LOGISTICS,
                meeting=today,
                stage=PROPOSAL,
            ),
            _task("call", "Book a site visit", FRI, LABS, stage=QUALIFIED),
            _task("email", "Ask Sam for the test fit", FRI),
            _task("todo", "Read the new fire rules", FRI),
        ],
        [
            _met(FRI, "09:00", "10:00", LABS),
            _met(FRI, "10:30", "12:00", NORTHWIND, travel=True),
            _met(FRI, "13:00", "14:00", HEALTH),
            _met(FRI, "14:30", "15:30", LOGISTICS),
        ],
        [_busy(FRI, "14:00", "14:30"), _busy(FRI, "16:00", "17:00")],
    )
    late = _day(
        settings,
        NEXT_MON,
        [
            _task("call", "Ask if they still plan to move", date(2026, 12, 18), LABS),
            _task("email", "Send the case study they asked for", date(2027, 1, 15), HEALTH),
            _task(
                "todo", "Check the cost plan with Sam", date(2027, 1, 28), LOGISTICS, stage=PROPOSAL
            ),
            _task("call", "Ring Jo Sample about the second quote", MON, NORTHWIND, stage=PROPOSAL),
            _task("todo", "Order the carpet samples", FRI, NORTHWIND, stage=PROPOSAL),
            _task("email", "Thank them for Friday's meeting", NEXT_MON, LABS),
            _task(
                "call",
                "Ring back about the furniture",
                NEXT_MON,
                HEALTH,
                meeting=NextMeeting(NEXT_WED, mine=True),
            ),
        ],
    )
    return [
        ("A busy day", busy),
        ("Two tasks", two_tasks),
        ("A promise to keep", a_promise),
        ("A day full of meetings", full),
        ("Late tasks", late),
    ]


# --- The team's summary --------------------------------------------------------------------------

type Written = tuple[str, str, str]  # one report: the wins, where they need help, and the focus

TWO_REPORTS: Final[Sequence[Written]] = (
    (
        "Northwind asked us for a second layout.\nFirst meeting booked with Sample Labs.",
        "I need someone to check the lift size at Northwind.",
        "Send Northwind both layouts, then get ready for Sample Labs.",
    ),
    ("Sample Health said yes to a site visit.", "", "Do the site visit and start the cost plan."),
)
SEVEN_REPORTS: Final[Sequence[Written]] = (
    ("Sample Logistics signed the design agreement.", "", "Kick-off with Sample Logistics."),
    (
        "The meeting with Sample Labs went well. They want to see two offices we finished.",
        "Which of our offices can we show them?",
        "Book both visits for Sample Labs.",
    ),
    (
        "32 calls and 4 first meetings booked.",
        "Two companies asked about government work, and I have no case study to send them.",
        "Get ready for the 4 first meetings.",
    ),
    (
        "",
        "I was on site all week, so my calls are behind. Can someone take six of them?",
        "Catch up on my calls.",
    ),
    (
        "Northwind picked the second layout. Jo Sample takes it to their board on 18 February.",
        "I need a price for the joinery by Wednesday.",
        "Put the joinery price in Northwind's cost plan.",
    ),
    ("Found three companies with a lease that ends this year.", "", "Ring all three."),
    (
        "The site visit at Sample Health is done.",
        "They asked about acoustics and I couldn't answer. Who can join the next call?",
        "Send Sample Health the notes of the visit and book the next call.",
    ),
)
HELP_ASKED_TWICE: Final[Sequence[Written]] = (
    (
        "The kick-off with Sample Logistics is done.",
        "No designer is free until March, so the test fit for Sample Logistics is stuck.\n"
        "I also need the new price list.",
        "Get that test fit moving.",
    ),
    (
        "Two first meetings.",
        "I can't get a designer for Sample Health's test fit. It has waited two weeks.",
        "Chase Sample Health's test fit.",
    ),
    ("Sample Labs liked both offices.", "", "Send Sample Labs a fee proposal."),
    (
        "Northwind's board said yes.",
        "Is there a new price list? Mine is from last year.",
        "Start Northwind's drawings.",
    ),
)
LITTLE_IN_THEM: Final[Sequence[Written]] = (
    ("A quiet week, mostly follow-up calls.", "", "More of the same."),
    ("", "", ""),  # sent with nothing in it
    ("Nothing new.", "Nothing.", "Ring Sample Labs."),
)
ONE_CLIENT_TWICE: Final[Sequence[Written]] = (
    ("Northwind signed off the final layout.", "", "Help Northwind choose the furniture."),
    (
        "Priced all the joinery for Northwind, and it is under their budget.",
        "Northwind's builder needs a start date from us.",
        "Agree the start date with Northwind.",
    ),
    (
        "Sample Labs asked us for a fee proposal.",
        "Priya is away. Who checks the fee proposal?",
        "Send Sample Labs the fee proposal.",
    ),
)
TEAM_WEEKS: Final[Mapping[str, Sequence[Written]]] = {
    "Two reports": TWO_REPORTS,
    "Seven reports": SEVEN_REPORTS,
    "The same help asked for twice": HELP_ASKED_TWICE,
    "Little in them": LITTLE_IN_THEM,
    "One client in two reports": ONE_CLIENT_TWICE,
}


def team_weeks(settings: Settings) -> list[tuple[str, Week, list[SentReport]]]:
    """Five weeks of sent reports that differ, each with what it is. The questions are the ones in
    Settings."""
    questions = [question["text"] for question in questions_of(settings)]
    found: list[tuple[str, Week, list[SentReport]]] = []
    for number, (what, reports) in enumerate(TEAM_WEEKS.items()):
        sent = [
            SentReport(
                id=str(place),
                parts={
                    key: (question, said)
                    for key, question, said in zip(KEYS, questions, report, strict=True)
                    if said
                },
            )
            for place, report in enumerate(reports, start=1)
        ]
        found.append((what, Week(MON + timedelta(weeks=number)), sent))
    return found
