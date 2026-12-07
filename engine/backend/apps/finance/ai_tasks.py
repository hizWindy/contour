"""Finance's row in Admin's AI tasks (PLAN-V35 T3-3, choice 23; PLAN-V31 choice 11).

One kind of request to Claude: the suggested account codes for card lines. It is a small
text-only request with no web search, so it starts on Sonnet 5.5 at low effort (changeable in
Admin, AI tasks). A blank model follows the main model.
"""

from core.ai_tasks import AITask

APP = "finance"

CARD_CODING = AITask(
    app=APP,
    key="card_coding",
    name="Card coding",
    about="Suggests an account for each card line, sure or with one question, from the line's "
    "date, description and amount and the account list. A person confirms each one.",
    steps=("card_coding",),
    model=("model_card_coding", "claude_model"),
    effort=("effort_card_coding",),
    think_first="think_first_card_coding",
    max_tokens="max_tokens_card_coding",
)

TASKS: tuple[AITask, ...] = (CARD_CODING,)
