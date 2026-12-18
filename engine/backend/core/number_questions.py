"""Ask your numbers, as a hook (PLAN-V35 T5-5, choice 36).

Reporting answers a question about its numbers: it keeps a fixed list of questions, picks the one
that fits, and code reads the answer from the report's own numbers with the asker's own ticks.
The Assistant offers the same from any page ("how many first meetings have we booked?"). The
Assistant lives in another project, and a project never imports another, so the project that
answers hands its function over in `AppSpec.number_questions`, and the Assistant calls it through
this module.

- **The answer** (`NumbersAnswer`) is one shape for both doors: Reporting's own route and the
  Assistant's card. It always has words to show (`text`), whatever happened, so a box is never
  empty.
- **Nothing here asks Claude or reads a table.** The project that answers does, behind its own
  switch and caps.
- **With no project that answers loaded,** `answer_numbers` says so in plain words.
"""

from collections.abc import Awaitable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Final, Literal, Protocol

from fastapi import FastAPI
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from core import demo
from core.api.models import OutModel
from core.auth.sessions import AuthContext
from core.config import Settings

if TYPE_CHECKING:
    from core.apps import AppSpec

# answered: `text` holds the number. not_on_list: no question on the list fits (or a Viewer typed
# one: they pick from the list). no_access: the asker has no Reporting tick. off: the helper is
# switched off. limit: AI can't read a new question now (the asker's own limit for the minute or
# the day, or AI's limit for the day), but one picked from the list still works. failed: the
# question or its number couldn't be read just now.
NumbersStatus = Literal["answered", "not_on_list", "no_access", "off", "limit", "failed"]
NumbersScope = Literal["team", "me"]
NumbersWhen = Literal["now", "week_ago"]

NOT_LOADED: Final = "Reporting isn't part of this Contour, so there are no numbers to ask about."


class NumbersQuestion(OutModel):
    """One question Ask your numbers can answer for this person."""

    key: str = Field(description="The question's own key, to ask it again", examples=["bd.calls"])
    words: str = Field(examples=["How many calls have we made?"])
    report: str = Field(description="The report it is counted on", examples=["BD pipeline"])


class NumbersAnswer(OutModel):
    """What Ask your numbers says (PLAN-V35 T5-5). Every number in it was counted by code, from
    the same count as the report's own page."""

    status: NumbersStatus = Field(
        description="answered: `text` holds the number. not_on_list: nothing on the list fits "
        "(or a Viewer typed a question: they pick from the list), and `can_answer` lists what "
        "it can answer. no_access: this person has no Reporting "
        "tick. off: Ask your numbers is switched off. limit: AI can't read a new question right "
        "now, but one picked from `can_answer` still works; `text` says when to type one "
        "again: in a minute (this person's 10 a minute), or tomorrow (this person's 50 a day, "
        "or AI's own limit for the day). failed: it couldn't be read or counted just now"
    )
    text: str = Field(
        description="The answer in one or two plain sentences, ready to show or say. Never empty",
        examples=["First meetings booked: 12 in the last 30 days, for the whole team."],
    )
    question: str | None = Field(
        description="The key of the question it answered. Empty unless answered",
        examples=["bd.first_meetings"],
    )
    asked: str | None = Field(
        description="That question in the list's own words",
        examples=["How many first meetings have we booked?"],
    )
    name: str | None = Field(
        description="The number's name on its report. Empty for a report's answer line",
        examples=["First meetings booked"],
    )
    value_text: str | None = Field(
        description="The number as its report shows it. Empty for a report's answer line, and "
        "when the number isn't kept for the time asked",
        examples=["12"],
    )
    period: str | None = Field(description="The period it counts", examples=["Last 30 days"])
    scope: NumbersScope | None = Field(
        description="Whose number it is: team (the whole team) or me (just the asker)"
    )
    when: NumbersWhen | None = Field(
        description="now: as it stands. week_ago: as it stood a week ago, from the report's "
        "trend. A report's own question is never kept from a week ago: asked for then, it "
        "comes back as now, and `text` says so"
    )
    lines: list[str] = Field(
        description="More to show under the answer, each a short sentence from the report's own "
        "card: its target, its change, its status, and why another scope was used",
        examples=[["Target 16: 4 a rep, 4 reps.", "Up 2 on the 30 days before.", "Behind."]],
    )
    report: str | None = Field(description="The report's title", examples=["BD pipeline"])
    link: str | None = Field(
        description="The report's page in this app, with the scope answered",
        examples=["/reporting/bd?scope=me"],
    )
    can_answer: list[NumbersQuestion] = Field(
        description="The questions it can answer for this person, by their ticks: for 'I can "
        "answer questions like…'. Empty with no_access and off"
    )
    ai_picked: bool = Field(
        description="AI chose the question from the list. False: the words matched one, or the "
        "question was picked by its key, so nothing was asked of AI"
    )


def plain_answer(
    status: NumbersStatus, text: str, *, can_answer: Sequence[NumbersQuestion] = ()
) -> NumbersAnswer:
    """An answer with words only: no number."""
    return NumbersAnswer(
        status=status,
        text=text,
        question=None,
        asked=None,
        name=None,
        value_text=None,
        period=None,
        scope=None,
        when=None,
        lines=[],
        report=None,
        link=None,
        can_answer=list(can_answer),
        ai_picked=False,
    )


@dataclass(frozen=True)
class NumbersAsk:
    """One question, and who asks."""

    text: str  # the question as said, with emails and phone numbers already blanked
    auth: AuthContext | None  # None: sign-in is off
    settings: Settings
    now: datetime
    app: FastAPI  # the backend, for the projects loaded and the answering project's own parts


class NumbersAsker(Protocol):
    """(session, ask): the answer. It checks the asker's ticks itself, and never raises for a
    question it can't answer: it says so in the answer."""

    def __call__(self, session: AsyncSession, ask: NumbersAsk, /) -> Awaitable[NumbersAnswer]: ...


def asker_of(specs: "Sequence[AppSpec]") -> NumbersAsker | None:
    """The loaded project that answers number questions, if any."""
    return next(
        (spec.number_questions for spec in specs if spec.number_questions is not None), None
    )


async def answer_numbers(session: AsyncSession, ask: NumbersAsk) -> NumbersAnswer:
    """The answer from the project that answers number questions. With none loaded, plain words."""
    # A person's question: Reporting doesn't answer while the demo site hides it.
    asker = asker_of(list(demo.shown_apps(ask.app)))
    if asker is None:
        return plain_answer("off", NOT_LOADED)
    return await asker(session, ask)
