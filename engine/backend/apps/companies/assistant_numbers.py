""" "How many first meetings have we booked?" (PLAN-V35 T5-5, choice 36): the Assistant's
`ask_numbers`, typed or said on any page.

The Assistant only knows it is a question about numbers. Reporting answers it: it keeps the fixed
list of questions, picks the one that fits, checks the asker's own Reporting ticks, and code
counts the number. Reporting is another project, so its answer comes through core's hook
(`core/number_questions.py`), and nothing here imports it.

- **The card** carries Reporting's answer as it is (`numbers`), and its words are the read-back.
  Nothing is written or sent, so there is nothing to confirm.
- **When it can't answer** (switched off, no Reporting tick, a question that isn't on the list, a
  limit), the answer's own plain words say so, and `unsure` gives a few questions it can answer.
- **The words** go on with emails and phone numbers already blanked (`Context.said`).

No word of a question goes to a log line here.
"""

from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.assistant_find import Context
from apps.companies.assistant_schemas import AssistantCommand
from core import demo
from core.api.access import can_use
from core.number_questions import (
    NumbersAnswer,
    NumbersAsk,
    answer_numbers,
    asker_of,
    plain_answer,
)

REPORTING: Final = "dashboards"  # Reporting's project, whose ticks open its numbers
EXAMPLES: Final = 3  # how many questions `unsure` names
NOT_HERE: Final = "I can't reach Reporting's numbers from here. Open Reporting to see them."


def may_ask_numbers(ctx: Context) -> bool:
    """This person has a Reporting tick, and a loaded project answers number questions."""
    specs = list(demo.shown_apps(ctx.app)) if ctx.app is not None else []
    return asker_of(specs) is not None and can_use(ctx.auth, REPORTING)


def examples_line(answer: NumbersAnswer) -> str | None:
    """A few questions it can answer, when this one wasn't answered."""
    if answer.status == "answered" or not answer.can_answer:
        return None
    asked = " ".join(question.words for question in answer.can_answer[:EXAMPLES])
    return f"I can answer questions like: {asked}"


async def numbers_command(session: AsyncSession, ctx: Context) -> AssistantCommand:
    """Reporting's answer to the question, as the card shows it (see the module text)."""
    if ctx.app is None:
        answer = plain_answer("failed", NOT_HERE)
    else:
        asked = NumbersAsk(
            text=ctx.said, auth=ctx.auth, settings=ctx.settings, now=ctx.now, app=ctx.app
        )
        answer = await answer_numbers(session, asked)
    return AssistantCommand(
        action="ask_numbers",
        read_back=answer.text,
        company=None,
        person=None,
        meeting=None,
        note_text=None,
        task=None,
        email=None,
        open=None,
        change=None,
        unsure=examples_line(answer),
        numbers=answer,
    )
