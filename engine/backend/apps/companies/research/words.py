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
# The run's own reason is a sentence of its own, so its words keep their capitals: "Claude's daily
# limit is reached" stays as it is, and only a first word in lower case gets a capital.
FAILED_BECAUSE: Final = "The research didn't finish. {reason}. Try again later."
FAILED_RESTARTED: Final = (
    "The research stopped when the backend restarted. Start it again to get a report."
)
FAILED_RUN_GONE: Final = (
    "The research's run is no longer kept, so it has no report. Start it again to get one."
)
REASON_CHARS: Final = 160  # the longest reason a run gives that a report repeats

# Why Mine or My team pick nothing out (the list's `empty_reason`). My team's other cases are the
# Meetings page's own sentences (`meeting_store`), as both read the same HubSpot teams.
NO_ACCOUNT: Final = (
    "Nobody is signed in, so there are no reports of your own to pick out. All shows everyone's."
)


def failed_because(reason: str) -> str:
    """The run's own reason, like "Claude's daily limit is reached", as a sentence of its own.
    Proper names keep their capitals; only a first letter in lower case is made a capital."""
    line = " ".join(reason.split())[:REASON_CHARS].rstrip(" .")
    return FAILED_BECAUSE.format(reason=line[:1].upper() + line[1:]) if line else FAILED_NOTHING


def research_unavailable() -> Problem:
    """No project that researches companies is loaded on this server."""
    return Problem(
        503,
        "Research isn't available",
        "Research isn't set up on this server yet. Ask your Platform admin.",
        code="research_unavailable",
    )


def report_not_found() -> Problem:
    return Problem(
        404,
        "Report not found",
        "That report isn't there any more. Open Research to see the others.",
        code="report_not_found",
    )


def company_not_found() -> Problem:
    """A HubSpot id our copy doesn't have (any more)."""
    return Problem(
        404,
        "Company not found",
        "That company isn't in our HubSpot copy any more. Type its name to research it.",
        code="company_not_found",
    )


def bad_name() -> Problem:
    """A name or city the run can't research (its own field check said no)."""
    return Problem(
        422,
        "That name can't be researched",
        "Use the company's name: 2 to 80 characters and at most 8 words, with a city that is a "
        "place name.",
        code="research_name",
    )


BUSY: Final = "Another research is running. Try again in a few minutes."


def research_busy(run_id: object = None) -> Problem:
    """Another run fills the run limit (409, the run manager's own code). A Research-only person
    can't stop a run, so the words don't ask them to (PLAN-V29 T3-5)."""
    if isinstance(run_id, str):  # the other run, as the run manager names it
        return Problem(409, "Research is busy", BUSY, code="run_already_active", run_id=run_id)
    return Problem(409, "Research is busy", BUSY, code="run_already_active")


def needs_a_name() -> Problem:
    return Problem(
        422,
        "Which company?",
        "Type the company's name, or pick it from HubSpot.",
        code="research_name",
    )
