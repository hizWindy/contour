"""Kinder words (PLAN-V36 T3-2, choice 10): a Drop shows as "Not now", the Discard tier as "D".

Only the words a person reads change. The stored values stay `drop` and `discard`, and what goes
to HubSpot stays as it was, so its field and the team's reports don't change under them.
"""

from apps.lead_finder.editables import FIELDS
from apps.lead_finder.hubspot_send import lead_values
from apps.lead_finder.output import _rank
from apps.lead_finder.research import _why
from apps.lead_finder.rules import load_rules
from apps.lead_finder.scoring import RuleCheck
from core.lead_words import LEAD_TIER_WORDS, RESULT_WORDS, TIER_WORDS, why_in_words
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


def test_a_new_cards_why_says_not_now_for_a_drop() -> None:
    city = RuleCheck(rule="City", outcome="ok", detail="Perth")
    assert _why([city], "drop").endswith("Result: Not now.")
    failed = RuleCheck(rule="Healthy", outcome="fail", detail="In administration")
    assert _why([city, failed], "drop") == (
        "City: Perth. Result: Not now. Because: In administration."
    )
    assert _why([city], "director_review").endswith("Result: Director review.")


def test_an_old_cards_drop_sentence_reads_not_now_and_nothing_else_changes() -> None:
    assert why_in_words("City: Perth. Result: Drop.") == "City: Perth. Result: Not now."
    assert why_in_words("Result: Drop. Because: In administration.") == (
        "Result: Not now. Because: In administration."
    )
    for kept in (
        "City: Perth. Result: Watch.",
        "Result: Dropped.",
        "Result: drop.",
        "A Drop. Result: Pass.",
        "",
    ):
        assert why_in_words(kept) == kept
    assert why_in_words(why_in_words("Result: Drop.")) == "Result: Not now."
