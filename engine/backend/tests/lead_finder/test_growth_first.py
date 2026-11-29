"""Growth first (PLAN-V29 T1-3, choice 9: Levi 23 Nov, TBC with him as L3). Pure code with the
sample lead: free, and the same every time.

What it proves (the plan's "Done when"):
- a lead with only office signs (a lease ending, an old office, an agent looking for space, in the
  market) can't be Tier A or B: it is Tier C at most, a Watch, keeps its score and says why;
- growth plus lease news scores above growth alone, and so does growth plus any office sign;
- a decided move never scores: a signed lease, a space committed or a fitout under way is a Drop
  with 0 points, whatever growth and lease news it has. Property Daily's future office and
  discovery's signed lease never become a lease sign (test_past_stage.py).
And: the office's limits (office_constrained) count only beside a growth sign, each growth sign
lifts the cap, and the new strengths. The start-up checks of `score.growth_signs` are in
test_rules.py.
"""

from datetime import date
from typing import Any

import pytest

from apps.lead_finder.fields import ExpectedMove, TriggerFound
from apps.lead_finder.rules import load_rules
from apps.lead_finder.scoring import (
    TIER_CHECK,
    RuleCheck,
    ScoreCheck,
    Verdict,
    has_growth_sign,
    judge,
)
from core.hubspot.matching import HubSpotMatch
from tests.lead_finder.samples import NEWS, fact, make_facts, move

RULES = load_rules()
TODAY = date(2026, 10, 26)
NEW = HubSpotMatch(status="new")
GROWTH = RULES.criteria.score.growth_signs
SECTOR = "Technology and telecommunications"  # a priority sector: the fit earns all its 30
AGENT = "https://news.example.com/acme-appoints-an-agent"  # a page no other sign cites


def sign(id: str, when: str | None = "2026-09-01") -> TriggerFound:
    return TriggerFound(
        id=id, what_happened=f"{id} happened", date=when, source_url=NEWS, label="confirmed"
    )


LEASE = sign("lease_ending", "2028-03")  # ends in 17 months
SPACE = sign("tenant_advisor", "2026-10-01")  # an agent appointed to find space
LOOKING = move("in_market", evidence="appointed an agent to find 3,000 m² in Melbourne", url=AGENT)
OLD_OFFICE = fact("2015")  # 11.3 years at the address, no fitout known: the code's old office sign


def judged(*signs: TriggerFound, **changes: Any) -> Verdict:
    """The sample lead in a priority sector, with only these signs. Fit 30 and access 18 (the warm
    path earns half its 4), so the change part decides the tier."""
    facts = make_facts(tier_group=SECTOR, triggers=list(signs), **changes)
    return judge(facts, NEW, RULES, TODAY)


def check_of(verdict: Verdict, id: str) -> ScoreCheck:
    return next(check for part in verdict.parts for check in part.checks if check.id == id)


def tier_check(verdict: Verdict) -> RuleCheck | None:
    found = [check for check in verdict.checks if check.rule == TIER_CHECK]
    return found[0] if found else None


# --- The signs ---------------------------------------------------------------------------------


def test_the_growth_signs_are_the_plans_words() -> None:
    """Hiring and headcount growth, a merger or takeover, a big new contract, new to Australia, a
    capital raise, or growth in a hot industry. No office sign is one."""
    assert GROWTH == [
        "fast_growth",
        "merger_or_takeover",
        "big_new_contract",
        "new_to_australia",
        "capital_raise",
        "hot_industry_growth",
    ]
    office_signs = {"lease_ending", "long_tenure", "tenant_advisor", "in_market"}
    assert not office_signs & set(GROWTH)
    assert "score.growth_signs" in {note.key for note in RULES.criteria.tbc}  # TBC, L3


def test_growth_moves_up_and_the_lease_moves_down() -> None:
    strength = RULES.criteria.triggers.strength_of
    assert strength("lease_ending") == "medium"  # was very high
    assert strength("fast_growth") == strength("merger_or_takeover") == "very_high"  # were high
    assert strength("hot_industry_growth") == "high"  # was medium
    assert (strength("tenant_advisor"), strength("long_tenure")) == ("high", "very_high")  # kept
    assert {strength(id) for id in GROWTH} == {"very_high", "high"}
    (lease,) = [item for item in RULES.criteria.triggers.every if item.id == "lease_ending"]
    assert lease.label == "Lease ending in 1 to 3 years, no new office chosen"


# --- Only office signs: Tier C at most ---------------------------------------------------------


# Each case: its signs, its other facts, and its score (fit 30 + change + access 18). Every one is
# a Tier B or A by its points.
OFFICE_ONLY: dict[str, tuple[list[TriggerFound], dict[str, Any], int]] = {
    "a lease ending": ([LEASE], {}, 30 + 10 + 18),
    "an agent looking for space": ([SPACE], {}, 30 + 18 + 18),
    "an old office": ([], {"office_since": OLD_OFFICE}, 30 + 25 + 18),
    "in the market": ([], {"expected_move": LOOKING}, 30 + 10 + 18),
    # The old office 25, and two more signs 8 each: 89 points, and still a Watch
    "all four": (
        [LEASE, SPACE],
        {"office_since": OLD_OFFICE, "expected_move": LOOKING},
        30 + (25 + 16) + 18,
    ),
}


@pytest.mark.parametrize("case", list(OFFICE_ONLY))
def test_a_lead_with_only_office_signs_cant_be_tier_a_or_b(case: str) -> None:
    signs, changes, score = OFFICE_ONLY[case]
    result = judged(*signs, **changes)
    assert result.triggers and not has_growth_sign(result.triggers, RULES)
    assert result.score == result.score_before_dampeners == score >= RULES.criteria.score.tiers.b
    assert (result.tier, result.result) == ("C", "watch")
    check = tier_check(result)
    assert check is not None
    assert (check.outcome, check.detail) == (
        "flag",
        f"Tier C at most, a score of {score} with no growth sign yet (like hiring, a merger or a "
        "big contract): watch for one",
    )
    assert check_of(result, "office_constrained").earned == 0  # it adds only to a growth sign


@pytest.mark.parametrize(
    "signs",
    [
        [sign("restructure"), sign("new_ceo", "2026-08"), sign("return_to_office", "2026-07")],
        # Not growth signs in our reading (TBC with Levi, L3)
        [sign("new_business_unit"), sign("growth_list"), sign("hiring_push")],
    ],
    ids=["other news", "a new unit, a growth list and a hiring push"],
)
def test_other_news_without_a_growth_sign_is_tier_c_at_most_too(
    signs: list[TriggerFound],
) -> None:
    result = judged(*signs)
    assert result.score == 30 + (10 + 16) + 18  # a medium sign and two more: a Tier B by points
    assert (result.tier, result.result) == ("C", "watch")


def test_a_lead_held_at_watch_for_another_reason_is_still_tier_c_at_most() -> None:
    """Its city isn't known, so a person checks it, and it has no growth sign: the card says
    both."""
    result = judged(LEASE, SPACE, city=fact(None))
    assert result.score == (12 + 8 + 2 + 5) + (18 + 8) + 18  # the city earns half its 5 for now
    assert (result.tier, result.result) == ("C", "watch")
    outcomes = {check.rule: check.outcome for check in result.checks}
    assert (outcomes["City"], outcomes[TIER_CHECK]) == ("unknown", "flag")


def test_a_director_review_needs_a_growth_sign_too() -> None:
    """A Director sector with only office signs is a Watch, as a Tier C always was."""
    office_only = judged(LEASE, SPACE, industry_group="Education")
    assert (office_only.tier, office_only.result) == ("C", "watch")
    grows = judged(sign("capital_raise"), LEASE, industry_group="Education")
    assert (grows.tier, grows.result) == ("A", "director_review")


def test_a_lead_with_no_sign_at_all_is_tier_c_at_most_as_before() -> None:
    result = judged()
    assert (result.score, result.tier, result.result) == (30 + 0 + 18, "C", "watch")


# --- A growth sign --------------------------------------------------------------------------------


@pytest.mark.parametrize("growth", GROWTH)
def test_one_growth_sign_beside_the_lease_makes_a_good_lead(growth: str) -> None:
    result = judged(sign(growth), LEASE)
    assert has_growth_sign(result.triggers, RULES)
    assert (result.tier, result.result) == ("A", "pass")
    assert tier_check(result) is None


@pytest.mark.parametrize("growth", GROWTH)
def test_growth_plus_lease_news_scores_above_growth_alone(growth: str) -> None:
    alone = judged(sign(growth))
    with_lease = judged(sign(growth), LEASE)
    assert with_lease.score > alone.score
    # The lease adds 8 as another sign, and the office's limits their 9 in place of half of 9
    # while the office's state isn't known
    assert with_lease.score - alone.score == 8 + (9 - 4)
    assert check_of(alone, "strongest_sign").earned == check_of(with_lease, "strongest_sign").earned


@pytest.mark.parametrize("case", list(OFFICE_ONLY))
def test_growth_plus_any_office_sign_scores_above_growth_alone(case: str) -> None:
    signs, changes, _ = OFFICE_ONLY[case]
    alone = judged(sign("big_new_contract"))
    both = judged(sign("big_new_contract"), *signs, **changes)
    assert both.score > alone.score
    assert (both.tier, both.result) == ("A", "pass")


def test_the_strongest_sign_is_still_chosen_by_strength() -> None:
    """Our reading (4), TBC with Levi: beside a high growth sign, an old office (very high) is the
    strongest and earns 25, and the growth sign earns 8 as another sign."""
    result = judged(sign("big_new_contract"), office_since=OLD_OFFICE)
    assert [item.trigger.id for item in result.triggers] == ["long_tenure", "big_new_contract"]
    assert check_of(result, "strongest_sign").earned == 25
    assert check_of(result, "other_signs").earned == 8
    assert check_of(result, "office_constrained").earned == 9  # 8+ years, beside growth
    assert result.score == 30 + (25 + 8 + 9) + 18


def test_the_office_limits_count_only_beside_a_growth_sign() -> None:
    lease_only = check_of(judged(LEASE), "office_constrained")
    assert (lease_only.earned, lease_only.known) == (0, True)
    assert lease_only.detail == "No growth sign yet: the office's limits only add to one"
    old_only = check_of(judged(office_since=OLD_OFFICE), "office_constrained")
    assert (old_only.earned, old_only.known) == (0, True)
    nothing = check_of(judged(), "office_constrained")
    assert (nothing.earned, nothing.known) == (0, True)  # it was half of 9 before growth first
    grows = check_of(judged(sign("fast_growth"), LEASE), "office_constrained")
    assert (grows.earned, grows.known, grows.detail) == (
        9,
        True,
        "Lease timing: the lease ends within 3 years",
    )


# --- A decided move ------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "decided",
    [
        move("committed", "2027", evidence="signed a lease at 1 Sample Street"),
        move("committed", evidence="committed to 3,000 m² at 1 Sample Street"),
        move("under_way", evidence="appointed a designer for its new floors"),
    ],
    ids=["a signed lease", "a space committed", "a fitout under way"],
)
def test_a_decided_move_never_scores(decided: ExpectedMove) -> None:
    """Past the lead stage (T1-1, with `move_stage.past_stage: drop`, today's setting): a Drop
    with 0 points and no parts, though its growth and lease news would make it a Tier A."""
    before = judged(sign("fast_growth"), LEASE)
    assert (before.tier, before.result) == ("A", "pass")
    result = judged(sign("fast_growth"), LEASE, expected_move=decided)
    assert (result.result, result.score, result.score_before_dampeners) == ("drop", 0, 0)
    assert (result.tier, result.parts) == ("discard", [])
    assert result.excluded is not None and result.excluded.label == "Past the lead stage"
