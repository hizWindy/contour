"""Companies' rows in Admin's AI tasks (PLAN-V31 choice 11): one for each kind of request it
sends to Claude, with the request log's steps and the settings each reads (core/ai_tasks.py).

Each request reads its row with `ai_task_settings(settings, ROW)`. A row's own settings come
first, then the shared ones a blank one follows, so with nothing set each sends what it sent
before PLAN-V31: call prep, deal reviews and account news use `model_prep` (else the main model)
at `claude_effort`, call notes and the Assistant use `model_notes`, and the pre-read, call notes
and the Assistant keep the efforts they had in code (medium, medium and low).
"""

from core.ai_tasks import AITask

APP = "companies"

DEAL_REVIEW = AITask(
    app=APP,
    key="deal_review",
    name="Deal review",
    about="Reads one open deal on the Deals tab and suggests its next steps, what's missing and "
    "an email.",
    steps=("deal_review",),
    model=("model_deal_review", "model_prep", "claude_model"),
    effort=("effort_deal_review", "claude_effort"),
    think_first="think_first_deal_review",
    max_tokens="max_tokens_deal_review",
)
PREP_WEB = AITask(
    app=APP,
    key="prep_web",
    name="Call prep (web)",
    about="Searches the web for a company's news before a call, and writes the call script.",
    steps=("prep:web",),
    model=("model_prep_web", "model_prep", "claude_model"),
    effort=("effort_prep_web", "claude_effort"),
    think_first="think_first_prep_web",
    max_tokens="max_tokens_prep_web",
)
PREP_SCRIPT = AITask(
    app=APP,
    key="prep_script",
    name="Call prep (script)",
    about="Writes the call script from what we know, without the web: when the company's news "
    "was checked lately, and for a second try.",
    steps=("prep:script",),
    model=("model_prep_script", "model_prep", "claude_model"),
    effort=("effort_prep_script", "claude_effort"),
    think_first="think_first_prep_script",
    max_tokens="max_tokens_prep_script",
)
MEETING_FORM = AITask(
    app=APP,
    key="meeting_form",
    name="Pre-read",
    about="Drafts the pre-read before a client meeting, from HubSpot.",
    steps=("meetings:form",),
    model=("model_meeting_form",),
    effort=("effort_meeting_form",),
    think_first="think_first_meeting_form",
    max_tokens="max_tokens_meeting_form",
)
CALL_NOTES = AITask(
    app=APP,
    key="call_notes",
    name="Call notes",
    about="Sorts what a rep said after a call into calls, field changes and tasks.",
    steps=("notes:sort",),
    model=("model_call_notes", "model_notes"),
    effort=("effort_call_notes",),
    think_first="think_first_call_notes",
    max_tokens="max_tokens_call_notes",
)
ASSISTANT = AITask(
    app=APP,
    key="assistant",
    name="Assistant command",
    about="Turns what someone says or types to the Assistant into a card to check.",
    steps=("assistant:command",),
    model=("model_assistant", "model_notes"),
    effort=("effort_assistant",),
    think_first="think_first_assistant",
    max_tokens="max_tokens_assistant",
)
ACCOUNT_NEWS = AITask(
    app=APP,
    key="account_news",
    name="Account news",
    about="Checks a company in My accounts for news on the web, in the monthly scan.",
    steps=("account_news",),
    model=("model_account_news", "model_prep", "claude_model"),
    effort=("effort_account_news", "claude_effort"),
    think_first="think_first_account_news",
    max_tokens="max_tokens_account_news",
)
# PLAN-V35 Part 5: two AI helpers. Both are small, text-only requests with no web search, so
# they start on the cheaper model (choice 35) and follow the call notes' model when blank.
WEEKLY_REPORT = AITask(
    app=APP,
    key="weekly_report",
    name="Weekly report",
    about="Drafts a rep's answers to the weekly report's three questions, from their week of "
    "call notes and meetings. The numbers are counted by code.",
    steps=("weekly_report",),
    model=("model_weekly_report", "model_notes"),
    effort=("effort_weekly_report",),
    think_first="think_first_weekly_report",
    max_tokens="max_tokens_weekly_report",
)
FIRST_CALLS = AITask(
    app=APP,
    key="first_calls",
    name="First calls",
    about="Picks each rep's three first calls of the day from code's list, with why now and a "
    "first line.",
    steps=("first_calls",),
    model=("model_first_calls", "model_notes"),
    effort=("effort_first_calls",),
    think_first="think_first_first_calls",
    max_tokens="max_tokens_first_calls",
)

TASKS: tuple[AITask, ...] = (
    DEAL_REVIEW,
    PREP_WEB,
    PREP_SCRIPT,
    MEETING_FORM,
    CALL_NOTES,
    ASSISTANT,
    ACCOUNT_NEWS,
    WEEKLY_REPORT,
    FIRST_CALLS,
)
