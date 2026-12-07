"""Reporting's rows in Admin's AI tasks (PLAN-V35 T5-7, choice 38): one for each of its three AI
helpers, with the request log's step and the settings each reads (core/ai_tasks.py).

All three are small, text-only requests with no web search. What changed and Leads that worked
write a few lines from numbers code counted. Ask your numbers only picks a question from the
fixed list, so it starts on the quickest model. A blank model follows the call notes' model.

The step names are the ones the helpers' day caps add up (`core/ai_notes.HELPERS`), and the kinds
Activity's spend shows (`SPEND_KINDS`).
"""

from typing import Final

from core.ai_tasks import AITask

APP: Final = "dashboards"
WHAT_CHANGED_STEP: Final = "what_changed"
ASK_NUMBERS_STEP: Final = "ask_numbers"
LEADS_WORKED_STEP: Final = "leads_worked"

WHAT_CHANGED: Final = AITask(
    app=APP,
    key="what_changed",
    name="What changed",
    about="Writes 2 or 3 lines under a report's answer each Monday: what moved since last week, "
    "why, and one thing to do. The numbers are counted by code.",
    steps=(WHAT_CHANGED_STEP,),
    model=("model_what_changed", "model_notes"),
    effort=("effort_what_changed",),
    think_first="think_first_what_changed",
    max_tokens="max_tokens_what_changed",
)
ASK_NUMBERS: Final = AITask(
    app=APP,
    key="ask_numbers",
    name="Ask your numbers",
    about="Picks which question on Reporting's fixed list someone asked. Code counts the answer.",
    steps=(ASK_NUMBERS_STEP,),
    model=("model_ask_numbers", "model_notes"),
    effort=("effort_ask_numbers",),
    think_first="think_first_ask_numbers",
    max_tokens="max_tokens_ask_numbers",
)
LEADS_WORKED: Final = AITask(
    app=APP,
    key="leads_worked",
    name="Leads that worked",
    about="Writes 3 lines each month on which sources and signs brought leads that became "
    "meetings and deals, from code's own counts.",
    steps=(LEADS_WORKED_STEP,),
    model=("model_leads_worked", "model_notes"),
    effort=("effort_leads_worked",),
    think_first="think_first_leads_worked",
    max_tokens="max_tokens_leads_worked",
)

TASKS: Final[tuple[AITask, ...]] = (WHAT_CHANGED, ASK_NUMBERS, LEADS_WORKED)

# Which kind of spending each step is, on Admin's Activity page.
SPEND_KINDS: Final = {
    WHAT_CHANGED_STEP: "What changed",
    ASK_NUMBERS_STEP: "Ask your numbers",
    LEADS_WORKED_STEP: "Leads that worked",
}
