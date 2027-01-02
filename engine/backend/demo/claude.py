"""The demo's stand-in for Claude outside a run (PLAN-V39 T4-3).

The made-up Claude (`tests/lead_finder/samples.py`) answers a run, a Research, a deal review and
Why now, and Reporting's helpers have their own stand-in. The other features that ask Claude are
switched on in the demo too (`guard.RUNNER_ENV`): call prep's script, a pre-read's summaries, the
weekly report's draft, its daily lines and the team's summary, Call tips, Plan my day, What we
promised, the week's summary and the thank-you email. The made-up Claude has no answer in their
forms, so each one failed.

`DemoClaude` stands in front of the made-up Claude and answers those forms (`ANSWERS`). Each
answer is made from the request's own facts, so every line names the fact it rests on, as each
feature's checks ask:

- **A pre-read's summaries** restate facts of the pack: the company's, its offices' and deals',
  and the calls, meetings and notes so far.
- **A call script** has an opener, why now, three questions, two answers to pushback and a goal,
  each resting on a fact of the pack. It reads no web page: no news, and "still there" unknown.
- **A weekly report's draft** is three short answers with no number, day or name in them, so
  the number check keeps them. **Its daily lines** (PLAN-V41 T3-6) name the weekday of the newest
  note they were given, so each day adds its own.
- **The team's summary** (PLAN-V41 T3-7) is one line a part, from the reports it was given.
- **Call tips** (T3-8) are two habits, each with ids of best calls the request lists, so code finds
  the calls and counts them.
- **A day plan** (T3-5) puts the promises first, then what is before a meeting, then what is late,
  each with a reason from the task's own line.
- **What we promised** (T3-3) is each "I'll ..." of the note, in the note's own words.
- **A thank-you email** (T3-4) has what they want and each "I'll ..." of the meeting's notes, said
  to them.
- **The week's summary** (T2-6) says of each meeting who it is with, and one thing to do that the
  first fact saved about them asks for.

Any other form goes to the made-up Claude as before. No request leaves this process.

Call prep and the pre-read build their own runner around the shared Claude, which the demo
never has (`core.claude.client`). So `wire` gives the app those two runners, with this stand-in.

**The sample pre-reads** (`write_sample_pre_reads`). The samples save two pre-reads as rows
only, with no facts and no summaries, and the page said the facts weren't read. After a start
and after a reset each one is drafted the way a person's press drafts it, with the real runner
and this stand-in. One that was sent stays sent.
"""

import asyncio
import contextlib
import json
import logging
import re
from collections.abc import AsyncIterator, Callable, Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Final

from pydantic import BaseModel
from sqlalchemy import select

from apps.companies.call_tips import CallTipsAnswer, HabitAnswer
from apps.companies.day_plan import DayPlanAnswer, TaskPlace
from apps.companies.meeting_form import FormAnswer, FormSentence, MeetingFormRunner
from apps.companies.meeting_store import MeetingSource
from apps.companies.note_words import CURLY, day_marks
from apps.companies.prep import (
    AnswerFollowUp,
    AnswerLine,
    AnswerObjection,
    AnswerQuestion,
    PrepAnswer,
    PrepRunner,
)
from apps.companies.promises import PromiseAnswer, PromisesAnswer
from apps.companies.tables import MeetingForm
from apps.companies.team_summary import SummaryAnswer, SummaryLine
from apps.companies.thank_you import EmailLine, ThankYouAnswer
from apps.companies.week_summary import MeetingLines, WeekSummaryAnswer
from apps.companies.weekly_fill import FillAnswer
from apps.companies.weekly_report import WeeklyAnswer
from core.booked_meetings import bookings_on
from core.claude.client import Reply
from core.claude.pricing import Usage
from demo.hubspot import SESSIONS

log = logging.getLogger(__name__)

WAIT_SECONDS: Final = 0.3  # long enough to see the page wait
MODEL: Final = "claude-haiku-5-5"
COST_USD: Final = Decimal("0.002")
# A fact as each facts pack writes it in the prompt: "F3 (HubSpot: deal): The deal is ..."
FACT_LINE: Final = re.compile(r"^([FR]\d+) \(([^)\n]*)\): (.+)$", re.MULTILINE)
COLD_CALL: Final = "A cold call:"  # in a call prep's prompt, for a company we don't know yet
NOTE_DAY: Final = re.compile(r'"day": "([A-Z][a-z]+day) ')  # a note's weekday in a weekly report's
# A sent report's id, as the team's summary is given it: {"id": "r1", ...
REPORT_ID: Final = re.compile(r'^\{"id": "(r\d+)"', re.MULTILINE)


@dataclass(frozen=True)
class Said:
    """One fact of a request's facts pack, as the prompt gives it."""

    id: str
    label: str
    text: str


def facts_in(prompt: str) -> list[Said]:
    """The facts a prompt lists, in its order."""
    return [Said(*match.groups()) for match in FACT_LINE.finditer(prompt)]


def about(facts: Sequence[Said], *words: str, most: int) -> list[Said]:
    """The first `most` facts whose label holds one of `words`."""
    found = [fact for fact in facts if any(word in fact.label.casefold() for word in words)]
    return found[:most]


# --- The answers ---------------------------------------------------------------------------------


def pre_read(prompt: str) -> FormAnswer:
    """A pre-read's three summaries: the pack's own facts, each as its sentence."""
    facts = facts_in(prompt)

    def sentences(found: Sequence[Said]) -> list[FormSentence]:
        return [FormSentence(text=fact.text, sources=[fact.id]) for fact in found]

    return FormAnswer(
        what_they_do=sentences(about(facts, "company", "owner", most=2) or facts[:1]),
        what_we_know=sentences(about(facts, "office", "deal", "lead", "research", most=3)),
        talks_so_far=sentences(about(facts, "call", "note", "past meeting", most=3)),
    )


def call_script(prompt: str) -> PrepAnswer:
    """A short call script, each line resting on a fact of the pack. No web page is read."""
    facts = facts_in(prompt)
    company = about(facts, "company", most=1) or facts[:1]
    office = about(facts, "office", "lead", "research", most=1) or company
    deal = about(facts, "deal", most=1) or office
    talk = about(facts, "call", "note", "meeting", most=1)

    def line(text: str, found: Sequence[Said]) -> AnswerLine:
        return AnswerLine(text=text, sources=[fact.id for fact in found])

    def question(text: str, found: Sequence[Said], *follow: tuple[str, str]) -> AnswerQuestion:
        return AnswerQuestion(
            text=text,
            sources=[fact.id for fact in found],
            follow_ups=[AnswerFollowUp(if_they_say=said, ask=ask) for said, ask in follow],
        )

    opener = (
        "I'm calling from Contour. We design and build offices, and I wanted to ask about yours."
        if COLD_CALL in prompt
        else "Thanks for taking the call. I wanted to pick up on your office plans."
    )
    # Why now: a deal, what a lead or a research found, and the last talk. Else the company.
    reasons = [
        *about(facts, "deal", most=1),
        *about(facts, "lead", "research", most=1),
        *talk,
    ] or company
    why_now = [line(fact.text, [fact]) for fact in dict.fromkeys(reasons)]
    return PrepAnswer(
        still_there="unknown",
        still_there_note=AnswerLine(text="", sources=[]),
        news=[],
        opener=[line(opener, company)],
        why_now=why_now[:3],
        questions=[
            question(
                "How is the office working for the team at the moment?",
                office,
                ("It works well", "What would you still change?"),
                ("It's too small", "When do you need more room?"),
            ),
            question(
                "What is planned for the space over the next year or two?",
                deal,
                ("We're staying", "Is a refresh of the space on the cards?"),
                ("We're moving", "What is the timing?"),
            ),
            question(
                "Who else is part of a decision about the office?",
                company,
                ("It's my call", "What would you need to see first?"),
            ),
        ],
        if_they_say=[
            AnswerObjection(
                they_say="We're not looking at the office right now.",
                answer=line("That's fine. When would a short catch-up suit?", company),
            ),
            AnswerObjection(
                they_say="We already have someone for that.",
                answer=line("Good to hear. Would a second view of the plan help?", company),
            ),
        ],
        goal=line("Ask for a short meeting to walk through their plans.", company),
        pages=[],
        tone_line="Keep it short and friendly, and let them talk.",
    )


def weekly_report(prompt: str) -> WeeklyAnswer:
    """A weekly report's three answers. No number, day or name: the number check keeps them."""
    return WeeklyAnswer(
        wins=["The calls of the week are logged, each with how it went."],
        help=["A price guide for a small fit-out would help on the next calls."],
        focus=[
            "Follow up the calls that had no answer.",
            "Send each pre-read before its meeting.",
        ],
    )


def weekly_fill(prompt: str) -> FillAnswer:
    """A day's lines for a weekly report, each with the weekday of the newest note."""
    days = NOTE_DAY.findall(prompt)
    on = f" on {days[-1]}" if days else ""
    return FillAnswer(
        wins=[f"The notes logged{on} each say how the call went."],
        help=[],
        focus=[f"Follow up the next steps agreed{on}."],
    )


def team_summary(prompt: str) -> SummaryAnswer:
    """The team's summary of the sent reports: what the sample reports say, with no number, day or
    name, so the checks keep each line."""
    reports = REPORT_ID.findall(prompt)
    return SummaryAnswer(
        wins=[SummaryLine(text="A meeting is booked, and an old lead rang back.", reports=reports)],
        help=[SummaryLine(text="A price guide is missing for the next calls.", reports=reports)],
        focus=[SummaryLine(text="Send the pre-reads, then follow up.", reports=reports)],
    )


BEST_CALL: Final = re.compile(r'^\{"id": "(b\d+)"', re.MULTILINE)  # a best call in the request


def call_tips(prompt: str) -> CallTipsAnswer:
    """Two habits of the best calls the request lists: one that most of them show, and one that
    every other call shows. With fewer than two listed there is nothing to share."""
    ids = BEST_CALL.findall(prompt)
    if len(ids) < 2:
        return CallTipsAnswer(habits=[])
    return CallTipsAnswer(
        habits=[
            HabitAnswer(habit="You asked when their lease ends", calls=ids[: max(2, len(ids) - 1)]),
            HabitAnswer(habit="You agreed on the next step before you hung up", calls=ids[::2]),
        ]
    )


DAY_TASK: Final = re.compile(r'^\{"id": "t\d+", .*\}$', re.MULTILINE)  # a task in the request


def day_plan(prompt: str) -> DayPlanAnswer:
    """The tasks the request lists, what matters most to a client first, each with a reason that its
    own line backs."""

    def place(task: dict[str, Any]) -> tuple[int, str]:
        if "you promised" in task:
            return 0, "You promised them this, so it comes first."
        if "Contour promised" in task:
            return 0, "Contour promised them this, so it comes first."
        if "with you" in task.get("next meeting", ""):
            return 1, "You meet them next, so have this ready."
        if "late" in task["due"]:
            return 2, "It is late, so it goes early."
        if "deal stage" in task:
            return 3, "Their deal is open, so keep it moving."
        return 4, "It's due today."

    tasks = [json.loads(line) for line in DAY_TASK.findall(prompt)]
    return DayPlanAnswer(
        order=[
            TaskPlace(id=task["id"], reason=place(task)[1])
            for task in sorted(tasks, key=lambda task: place(task)[0])
        ]
    )


# What a note says Contour will do, and the words that end it when they say by when. "To do:" is
# how code gives a task that went with the note.
WILL_DO: Final = re.compile(r"(?:\b(?:I|we)(?:'ll| will)|\bTo do:)\s+([^,.!?;\n]+)", re.IGNORECASE)
BY_WHEN: Final = re.compile(r"\s+((?:by|on|this|next|today|tonight|tomorrow)\b.*)$", re.IGNORECASE)


def promises(prompt: str) -> PromisesAnswer:
    """Each "I'll ..." of the request's note, in its own words, with the day it ends on."""
    note = json.loads(prompt.splitlines()[1])["note"].replace(CURLY, "'")
    found: list[PromiseAnswer] = []
    for said in WILL_DO.finditer(note):
        what, when = said.group(1).strip(), BY_WHEN.search(said.group(1).strip())
        dated = when is not None and bool(day_marks(when.group(1)))
        found.append(
            PromiseAnswer(
                what=what[: when.start()] if when is not None and dated else what,
                whose="ours",
                quote=said.group(0).strip(),
                by_when=when.group(1) if when is not None and dated else "",
            )
        )
    return PromisesAnswer(promises=found)


# One meeting of the week's request is one line. `<week>` counts them, those that are over too.
WEEK_MEETING: Final = re.compile(r'^\{"id": "m\d+", .*$', re.MULTILINE)
WEEK_COUNT: Final = re.compile(r"It has (\d+ client meetings?)\.")
# What a fact saved about a client asks of their next meeting, by how code says what the fact is.
WEEK_ASKS: Final = (
    ("a promise", "Bring what we promised them."),
    ("an open deal", "Ask what has to happen before they can choose."),
    ("the last meeting", "Start from where your last meeting ended."),
    ("a call", "Start from what they said on the phone."),
    ("an open task", "Finish your open task with them before you meet."),
    ("news", "Ask them about their news."),
)


def week_summary(prompt: str) -> WeekSummaryAnswer:
    """The week, and each meeting the request lists: who it is with, and what the first fact saved
    about them asks for. With no fact there is nothing to suggest."""
    lines = []
    for meeting in (json.loads(line) for line in WEEK_MEETING.findall(prompt)):
        known, who = meeting["known"], meeting.get("company", "them")
        ask = next(
            (
                (fact["id"], words)
                for fact in known
                for start, words in WEEK_ASKS
                if fact["is"].startswith(start)
            ),
            None,
        )
        lines.append(
            MeetingLines(
                id=meeting["id"],
                about=f"Your next talk with {who}." if known else f"Your first talk with {who}.",
                about_sources=[],
                suggestion=ask[1] if ask else "",
                suggestion_sources=[ask[0]] if ask else [],
            )
        )
    count = WEEK_COUNT.search(prompt)
    return WeekSummaryAnswer(week=f"A week with {count.group(1)}." if count else "", meetings=lines)


THEY_WANT: Final = re.compile(
    r"\b(?:they|she|he)(?:'d\s+like|\s+would\s+like|\s+wants?)\s+([^,.!?;\n]+)", re.IGNORECASE
)


def thank_you(prompt: str) -> ThankYouAnswer:
    """What they want, and what we'll do next, from each note of the request in its own words."""
    notes = [
        json.loads(line)["note"].replace(CURLY, "'")
        for line in prompt.splitlines()
        if line.startswith("{")
    ]

    def lines(said: re.Pattern[str], start: str) -> list[EmailLine]:
        found = [one for note in notes for one in said.finditer(note)]
        whats = [(one.group(1).strip(), one.group(0).strip()) for one in found]
        return [
            EmailLine(text=f"{start} {what[:1].lower()}{what[1:]}", quote=quote)
            for what, quote in whats
        ]

    return ThankYouAnswer(
        thanks=EmailLine(text="", quote=""),
        agreed=lines(THEY_WANT, "You'd like"),
        next_steps=lines(WILL_DO, "We'll"),
    )


ANSWERS: Final[dict[type[BaseModel], Callable[[str], BaseModel]]] = {
    FormAnswer: pre_read,
    PrepAnswer: call_script,
    WeeklyAnswer: weekly_report,
    CallTipsAnswer: call_tips,
    DayPlanAnswer: day_plan,
    FillAnswer: weekly_fill,
    SummaryAnswer: team_summary,
    PromisesAnswer: promises,
    WeekSummaryAnswer: week_summary,
    ThankYouAnswer: thank_you,
}


class DemoClaude:
    """In front of the made-up Claude: it answers the forms of `ANSWERS`, and passes every other
    request on."""

    def __init__(self, inner: Any, *, wait_seconds: float = WAIT_SECONDS) -> None:
        self.inner = inner  # the made-up Claude: every other form is its to answer
        self._wait_seconds = wait_seconds

    def __getattr__(self, name: str) -> Any:
        return getattr(self.inner, name)

    async def ask(self, *, system: str, prompt: str, form: Any, **more: Any) -> Any:
        answer = ANSWERS.get(form)
        if answer is None:
            return await self.inner.ask(system=system, prompt=prompt, form=form, **more)
        parsed = answer(prompt)
        if self._wait_seconds:
            await asyncio.sleep(self._wait_seconds)
        return Reply(
            model=more.get("model") or MODEL,
            stop_reason="end_turn",
            parsed=parsed,
            text=parsed.model_dump_json(),
            sources=(),
            queries=(),
            usage=Usage(input_tokens=1_500, output_tokens=300),
            cost_usd=COST_USD,
        )


# --- On the app ----------------------------------------------------------------------------------


def wire(app: Any, inner: Any, *, wait_seconds: float | None = None) -> DemoClaude:
    """Puts the stand-in on the app: where the features that ask the app for its Claude look
    (`app.state.claude_provider`), and in the two runners that build their own (call prep and
    the pre-read). `inner` is the made-up Claude. Calling it again gives the app new ones."""
    from core.memory.embedder import get_embedder

    stand_in = DemoClaude(
        inner, wait_seconds=WAIT_SECONDS if wait_seconds is None else wait_seconds
    )

    def claude() -> Any:
        return stand_in

    source = MeetingSource()
    app.state.claude_provider = claude
    app.state.prep_runner = PrepRunner(sessions=SESSIONS, claude=claude, embedder=get_embedder)
    app.state.meeting_source = source
    app.state.meeting_form_runner = MeetingFormRunner(
        sessions=SESSIONS, claude=claude, meetings=source, bookings=bookings_on(app)
    )
    return stand_in


async def write_sample_pre_reads(app: Any) -> int:
    """Drafts each sample pre-read that has never been drafted, with the app's own runner. Says
    how many. One that was sent stays sent, and one that couldn't be drafted is left as it was."""
    runner: MeetingFormRunner = app.state.meeting_form_runner
    async with SESSIONS() as session:
        rows = (
            await session.scalars(
                select(MeetingForm).where(
                    MeetingForm.drafted_at.is_(None),
                    MeetingForm.made_by.is_(None),
                    MeetingForm.status.in_(("draft", "sent")),
                )
            )
        ).all()
        waiting = [(row.id, row.status) for row in rows]
        for row in rows:
            row.status = "drafting"
        await session.commit()
    written = 0
    for form_id, status in waiting:
        failed = await runner.run(form_id, [])
        async with SESSIONS() as session:
            form = await session.get(MeetingForm, form_id)
            if form is None:
                continue
            if failed is not None:
                log.warning("demo_sample_pre_read_not_drafted", extra={"why": failed})
                form.error = None
            else:
                written += 1
            form.status = status
            await session.commit()
    return written


def install(app: Any) -> None:
    """The demo's own wiring, on an app that is built and not yet started: the sample pre-reads
    are drafted as the app starts, after its own start and before it takes any request. A reset
    drafts the new ones itself (`demo/reset.py`)."""
    inner = app.router.lifespan_context

    @contextlib.asynccontextmanager
    async def lifespan(started: Any) -> AsyncIterator[Any]:
        async with inner(started) as state:
            await write_sample_pre_reads(app)
            yield state

    app.router.lifespan_context = lifespan
