"""Calendar's row in Admin's AI tasks (PLAN-V35 T6-8): the one kind of request it sends to
Claude, sorting a rep's answer to "How did it go?" after a booked meeting.

Its model follows call notes' (`model_notes`) while its own is blank. Its switch and its cap are
call notes' own (`call_notes_ai_enabled`, `notes_cap_usd`): the same spend rules.
"""

from typing import Final

from core.ai_tasks import AITask

APP: Final = "calendar"
FOLLOW_UP_STEP: Final = "follow_up:sort"
SPEND_WORDS: Final = "Meeting follow-ups"

MEETING_FOLLOW_UP = AITask(
    app=APP,
    key="meeting_follow_up",
    name="Meeting follow-up",
    about="Sorts what a rep says after a booked meeting into the outcome, notes and tasks.",
    steps=(FOLLOW_UP_STEP,),
    model=("model_meeting_follow_up", "model_notes"),
    effort=("effort_meeting_follow_up",),
    think_first="think_first_meeting_follow_up",
    max_tokens="max_tokens_meeting_follow_up",
)
TASKS: Final = (MEETING_FOLLOW_UP,)
SPEND_KINDS: Final = {FOLLOW_UP_STEP: SPEND_WORDS}
