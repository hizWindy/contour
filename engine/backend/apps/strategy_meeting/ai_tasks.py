"""The Strategy meeting's rows in Admin's AI tasks (PLAN-V38 choice 43): one for each of its ten AI
tasks, with the request log's steps and the settings each reads (core/ai_tasks.py).

Each task's switch and its cap for one day are in `core/ai_notes.HELPERS` (the same keys and
steps), so all ten refuse the same way. All start off. A blank model follows the call notes'
model, as Reporting's helpers do. The lanes that build each task read its row with
`core.ai_tasks.ai_task_settings` and log each request under one of its steps.

| Task | Key | Steps in the request log |
|---|---|---|
| 1 The drafts | strategy_drafts | strategy_drafts |
| 2 The question to ask | strategy_question | strategy_question |
| 3 Meeting notes | strategy_notes | strategy_notes, strategy_minutes, strategy_transcript |
| 4 The win plan | strategy_win_plan | strategy_win_plan |
| 5 Keep Actions honest | strategy_honest | strategy_honest |
| 6 News that matters | strategy_news | strategy_news |
| 7 Keep the list right | strategy_list_check | strategy_list_check |
| 8 The handover note | strategy_handover | strategy_handover |
| 9 A head start | strategy_head_start | strategy_head_start |
| 10 The realistic total | strategy_total | strategy_total |
"""

from typing import Final

from core.ai_notes import STRATEGY_HELPERS
from core.ai_tasks import AITask

APP: Final = "strategy_meeting"

# What each one does, in one plain sentence (Admin's AI tasks).
ABOUT: Final[dict[str, str]] = {
    "strategy_drafts": "Drafts each key project's status update and next action the day before "
    "the meeting, from its calls, call notes and meetings.",
    "strategy_question": "Writes the question to ask on each Talk about these first card.",
    "strategy_notes": "Turns what is said in the meeting into actions and HubSpot changes, writes "
    "the minutes' summary, and reads an uploaded transcript.",
    "strategy_win_plan": "Writes a project's win plan: who decides, what to pitch, the main risk, "
    "and questions to ask.",
    "strategy_honest": "Matches HubSpot meetings, call logs and deal changes to open actions each "
    "morning, and marks one Looks done with its proof.",
    "strategy_news": "Searches the web each week for news that matters at each key project's "
    "company, with its source.",
    "strategy_list_check": "Checks deals against the list's rules each month and suggests what to "
    "add or drop.",
    "strategy_handover": "Drafts a handover note when a project moves from BD to CR.",
    "strategy_head_start": "Gives each action a head start once the minutes are sent: an email to "
    "copy, call prep or free times.",
    "strategy_total": "Explains the likely range beside the quarter's total, which code works out.",
}


def _row(key: str, name: str, steps: tuple[str, ...]) -> AITask:
    short = name.removeprefix("The ").removeprefix("A ")  # "The win plan" is "Win plan" here
    return AITask(
        app=APP,
        key=key,
        name=short[0].upper() + short[1:],
        about=ABOUT[key],
        steps=steps,
        model=(f"model_{key}", "model_notes"),
        effort=(f"effort_{key}",),
        think_first=f"think_first_{key}",
        max_tokens=f"max_tokens_{key}",
    )


TASKS: Final[tuple[AITask, ...]] = tuple(_row(*helper) for helper in STRATEGY_HELPERS)

# Which kind of spending each step is, on Admin's Activity page.
SPEND_KINDS: Final[dict[str, str]] = {step: task.name for task in TASKS for step in task.steps}
