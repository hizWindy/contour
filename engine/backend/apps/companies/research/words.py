"""What a person reads about a research (PLAN-V29 Part 3), in plain words that end with what to do
next (PLAN-V15's "Words for errors"). No setting names, commands or file names.

The `FAILED_*` sentences are saved on a report whose run ended without one; the problems are
what a start answers when it can't start.
"""

from typing import Final

from core.api.errors import Problem

# A report whose run ended without one (`error`)
FAILED_STOPPED: Final = (
    "The research was stopped before it finished. Start it again to get a report."
)
FAILED_PROBLEM: Final = (
    "The research stopped because of a problem on our side. Try again in a few minutes."
)
FAILED_NOTHING: Final = "The research ended without a report. Try again in a few minutes."
FAILED_BECAUSE: Final = "The research didn't finish: {reason}. Try again later."
REASON_CHARS: Final = 160  # the longest reason a run gives that a report repeats


def failed_because(reason: str) -> str:
    """The run's own reason, like "Claude's daily limit is reached", in the sentence."""
    line = " ".join(reason.split())[:REASON_CHARS].rstrip(" .")
    return FAILED_BECAUSE.format(reason=line[:1].lower() + line[1:]) if line else FAILED_NOTHING


def research_unavailable() -> Problem:
    """No project that researches companies is loaded on this server."""
    return Problem(
        503,
        "Research isn't available",
        "Research isn't set up on this server yet. Ask your Platform admin.",
        code="research_unavailable",
    )
