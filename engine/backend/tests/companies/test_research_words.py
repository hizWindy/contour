"""What a failed research report says (PLAN-V29, `apps/companies/research/words.py`). Pure.

The run's own reason is a sentence of its own, so proper names keep their capitals ("Claude's
daily limit", "HubSpot names") and only a first word in lower case gets a capital.
"""

import pytest

from apps.companies.research.words import FAILED_NOTHING, failed_because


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
