"""Which words plainly open a deal (PLAN-V29 T5-6, `assistant_form.deal_shortcut`), and how the
name is tidied (`assistant_deals.deal_words`). Pure: no database, no Claude. Made-up names only.

A plain way to start ("what's next on", "open", "show me", "how's"), a name, then "deal" at the
very end: no Claude request. Anything else goes to Claude, which knows `open_deal` too.
"""

import pytest

from apps.companies.assistant_deals import deal_words
from apps.companies.assistant_form import SYSTEM, deal_shortcut
from apps.companies.assistant_schemas import AssistantCardIn

CARD = AssistantCardIn(action="task", boxes=["subject", "due"])


@pytest.mark.parametrize(
    ("words", "name"),
    [
        ("What's next on the Northwind deal?", "Northwind"),
        ("what\u2019s next on the Northwind deal", "Northwind"),  # a typographic apostrophe
        ("whats next for the Sample Logistics deal", "Sample Logistics"),
        ("What is next with the Northwind deal.", "Northwind"),
        ("Open the Northwind deal", "Northwind"),
        ("open the Northwind fit-out deal please", "Northwind fit-out"),
        ("Show me the Sample Freight deal", "Sample Freight"),
        ("Pull up my Northwind deal", "Northwind"),
        ("How's the Northwind deal going?", "Northwind"),
        ("What's happening with the Northwind deal", "Northwind"),
        ("Next steps on the Northwind deal", "Northwind"),
        ("What's next on the deal?", ""),  # none named: the company on screen
    ],
)
def test_plain_words_open_a_deal_with_no_request(words: str, name: str) -> None:
    answer = deal_shortcut(words, None)
    assert answer is not None
    assert (answer.action, answer.company) == ("open_deal", name)


@pytest.mark.parametrize(
    "words",
    [
        "Open deals",  # the Deals tab, not one deal
        "Open the Northwind deal review",  # "deal" isn't at the end
        "What's next on the Northwind deal then email Lee",
        "Research the Northwind deal",  # another action's word
        "Log a call with Jo Sample about the Northwind deal",
        "Open the deal and log a call then email the team about the Northwind deal",
        "What's next",
    ],
)
def test_anything_else_goes_to_claude(words: str) -> None:
    assert deal_shortcut(words, None) is None


def test_never_on_an_open_card() -> None:
    assert deal_shortcut("What's next on the Northwind deal?", CARD) is None


@pytest.mark.parametrize(
    ("heard", "name"),
    [
        ("the Northwind deal", "Northwind"),
        ("Northwind deal", "Northwind"),
        ("our Sample Logistics deal", "Sample Logistics"),
        ("Northwind", "Northwind"),
        ("deal", ""),
    ],
)
def test_the_name_as_heard_loses_the_and_deal(heard: str, name: str) -> None:
    assert deal_words(heard) == name


def test_claude_knows_the_action() -> None:
    assert "- open_deal: open one deal on the Deals tab" in SYSTEM
