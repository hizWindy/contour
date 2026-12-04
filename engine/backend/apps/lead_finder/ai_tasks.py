"""The Lead Finder's rows in Admin's AI tasks (PLAN-V31 choice 11): one for each kind of request
it sends to Claude, with the request log's steps and the settings each reads (core/ai_tasks.py).

Discovery owns its model and effort already (`model_discover`, `claude_effort_discover`), and
the rivals search thinks like it (PLAN-V21 T1-1), so it is in the same row. Research, the answer
form and Why now each own their model (`model_search`, `model_extract`, `model_why`) and get an
effort of their own, whose blank follows `claude_effort_research`, the effort the three share
today. The deep research's questions are research steps ("search:deep") with a model of their own
(`model_deep`), so they follow the research row's effort, Think first and output limit.
"""

from core.ai_tasks import AITask

APP = "lead_finder"

DISCOVER = AITask(
    app=APP,
    key="discover",
    name="Discovery",
    about="Searches the web for new companies with a sign of growth, and for a lead's rivals.",
    steps=("discover", "rivals"),
    model=("model_discover", "claude_model"),
    effort=("claude_effort_discover",),
    think_first="think_first_discover",
    max_tokens="max_tokens_discover",
)
RESEARCH = AITask(
    app=APP,
    key="research",
    name="Research",
    about="Searches the web about one company: its office, its people, its money and what "
    "could hold it back.",
    steps=("search:*",),
    model=("model_search", "claude_model"),
    effort=("effort_research", "claude_effort_research"),
    think_first="think_first_research",
    max_tokens="max_tokens_research",
)
EXTRACT = AITask(
    app=APP,
    key="extract",
    name="Answer form",
    about="Turns the research notes into the answer form the score is worked out from.",
    steps=("extract", "extract:*"),
    model=("model_extract", "claude_model"),
    effort=("effort_extract", "claude_effort_research"),
    think_first="think_first_extract",
    max_tokens="max_tokens_extract",
)
WHY = AITask(
    app=APP,
    key="why",
    name="Why now",
    about="Writes a lead's Why now: why call, why now and the questions to ask.",
    steps=("why", "why:*"),
    model=("model_why", "claude_model"),
    effort=("effort_why", "claude_effort_research"),
    think_first="think_first_why",
    max_tokens="max_tokens_why",
)

TASKS: tuple[AITask, ...] = (DISCOVER, RESEARCH, EXTRACT, WHY)
