"""Kinder words (PLAN-V36 T3-2, choice 10): a Drop shows as "Not now", the Discard tier as "D".

Only the words a person reads change. The stored values stay `drop` and `discard`, and what goes
to HubSpot stays as it was, so its field and the team's reports don't change under them.
"""

from apps.lead_finder.editables import FIELDS
from apps.lead_finder.hubspot_send import lead_values
from apps.lead_finder.output import _rank
from apps.lead_finder.rules import load_rules
from core.lead_words import LEAD_TIER_WORDS, RESULT_WORDS, TIER_WORDS
from tests.lead_finder.factories import make_lead


def test_one_list_says_not_now_and_d() -> None:
    assert RESULT_WORDS == {
        "pass": "Pass",
        "director_review": "Director review",
        "watch": "Watch",
        "drop": "Not now",
    }
    assert TIER_WORDS["discard"] == "D"
    assert LEAD_TIER_WORDS["discard"] == "a D lead"


def test_the_data_tab_keeps_the_stored_value_and_shows_the_new_word() -> None:
    (result,) = [field for field in FIELDS if field.key == "result"]
    assert ("drop", "Not now") in [(choice.value, choice.label) for choice in result.choices]


def test_what_changed_names_the_d_tier() -> None:
    assert _rank("discard", "drop") == (3, "D")
    assert _rank(None, "drop") == (3, "Not now")


def test_hubspot_still_gets_its_own_word() -> None:
    values = lead_values(make_lead("Northwind", city="Perth", result="drop"), load_rules())
    assert values["result"] == "Drop"
