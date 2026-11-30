"""What a failed research report says (PLAN-V29, `apps/companies/research/words.py`). Pure.

The run's own reason is a sentence of its own, so proper names keep their capitals ("Claude's
daily limit", "HubSpot names") and only a first word in lower case gets a capital. A start
while another run fills the run limit has its own words (PLAN-V29 T3-5).
"""

import pytest

from apps.companies.research.words import BUSY, FAILED_NOTHING, failed_because, research_busy


@pytest.mark.parametrize(
    ("reason", "said"),
    [
        (
            "Claude's daily limit is reached",
            "The research didn't finish. Claude's daily limit is reached. Try again later.",
        ),
        (
            "HubSpot names are not approved",
            "The research didn't finish. HubSpot names are not approved. Try again later.",
        ),
        (
            "the run's cost limit is reached",
            "The research didn't finish. The run's cost limit is reached. Try again later.",
        ),
        (
            "  The run reached its limit of US$20.00.  ",
            "The research didn't finish. The run reached its limit of US$20.00. Try again later.",
        ),
    ],
)
def test_the_runs_reason_keeps_its_capitals(reason: str, said: str) -> None:
    assert failed_because(reason) == said


def test_no_reason_says_it_ended_without_a_report() -> None:
    assert failed_because("   ") == FAILED_NOTHING


def test_a_busy_run_limit_says_try_again_and_never_asks_to_stop_a_run() -> None:
    """A Research-only person can't stop a run, so the words don't ask them to. The code is the
    run manager's own, so the website reads it as before."""
    busy = research_busy("8b0f7a52-0000-4000-8000-000000000001")
    assert (busy.status, busy.code, busy.title, busy.detail) == (
        409,
        "run_already_active",
        "Research is busy",
        "Another research is running. Try again in a few minutes.",
    )
    assert busy.extra == {"run_id": "8b0f7a52-0000-4000-8000-000000000001"}
    assert "stop" not in BUSY.casefold()
    assert research_busy().extra == {} and research_busy(42).extra == {}
