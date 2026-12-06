"""The words the searches use (PLAN-V34 T2-2, choices 15 and 16). Pure code with the rules: free,
and the same every time.

What it proves (the plan's "Done when"):
- the find searches use the words Australian business news writes, and no longer the ones it
  rarely writes;
- each sign still makes one request: its searches (3 at most) are suggestions inside it, so the
  cost stays the same;
- the month-words switch (`month_words` in queries.yaml) fills the searches both ways: on, as
  before, `{month_year}` is today's month, like "December 2026"; off, no search carries month
  words, and no gap is left where they were. The sweeps, the industries and the research's own
  searches follow it.
The paid comparison (the test set, and the two ways) waits for the laptop (M1).
"""

import re
from calendar import month_name
from datetime import date
from pathlib import Path

import pytest

from apps.lead_finder.context import ResearchContext
from apps.lead_finder.params import DiscoveryParams
from apps.lead_finder.research import ResearchRequest, _angle_prompt, _new_job
from apps.lead_finder.rules import LeadFinderRules, load_rules, read_rules
from apps.lead_finder.steps.discover import discover_request
from apps.lead_finder.steps.plan import SWEEPS_MAX, Slice, make_slices, sweep_searches
from core.config import Settings
from tests.lead_finder.test_rules import copy_rules, edit

RULES = load_rules()
SETTINGS = Settings(_env_file=None)
TODAY = date(2026, 12, 6)
SIGNS = sorted(item.id for item in RULES.criteria.searchable_triggers)
MONTH_WORDS = re.compile(rf"\b({'|'.join(month_name[1:])})\b")


def with_month_words(on: bool, rules: LeadFinderRules = RULES) -> LeadFinderRules:
    queries = rules.queries.model_copy(update={"month_words": on})
    return rules.model_copy(update={"queries": queries})


def searches_of(request: str) -> list[str]:
    """The search lines of a discovery request, without their "- "."""
    _, _, searches = request.partition("Searches you could start with:\n")
    return [line.removeprefix("- ") for line in searches.split("\n")]


def every_slice(rules: LeadFinderRules) -> list[Slice]:
    """Each sign in each sweep, and each industry, in Perth."""
    every = DiscoveryParams(
        cities=["Perth"], triggers=SIGNS, industries=rules.queries.industries.ids
    )
    return [item for sweep in range(1, SWEEPS_MAX + 1) for item in make_slices(every, rules, sweep)]


def find_searches(rules: LeadFinderRules) -> list[str]:
    """Every search that finds companies (73 before PLAN-V34): the signs' own, the industries',
    Levi's source groups' and the sweeps'. The check searches (one company's) aren't here."""
    queries = rules.queries
    searches = [t for group in queries.discovery.values() for t in group]
    searches += queries.industries.searches
    searches += [t for group in queries.source_groups.values() for t in group.discovery]
    searches += [t for group in queries.sweeps.sources.values() for t in group]
    return [*searches, *queries.sweeps.sectors, *queries.sweeps.areas]


# What Australian business news writes (the plan's choice 15), and what it rarely writes
NEWS_WORDS = (
    "to create 200 jobs",
    "eyeing a new HQ",
    "sqm",
    "under one roof",
    "hub",
    "Asia Pacific headquarters",
    "weighing a move",
    "shortlisted",
    "capital raising",
    "placement",
    "redevelopment",
    "vacant possession",
    "fit-out",
)
RARE_WORDS = (
    "outgrowing its head office reviewing options",
    "appoints tenant representative",
    "plans to double staff",
)


def test_the_find_searches_use_the_words_australian_business_news_writes() -> None:
    every = find_searches(RULES)
    words = " | ".join([*every, *RULES.queries.sweeps.terms.values()])
    assert [word for word in NEWS_WORDS if word not in words] == []
    assert [word for word in RARE_WORDS if word in words] == []
    assert "redevelopment tenants" in words  # "redevelopment, tenants": a building's tenants
    assert len(every) == 74  # 73 before: the tenant advisor sign has a third search now


@pytest.mark.parametrize("sign", SIGNS)
def test_each_sign_still_makes_one_request_with_its_searches_inside_it(sign: str) -> None:
    """Its searches are suggestions inside its one request, so more words cost nothing more."""
    params = DiscoveryParams(cities=["Perth", "Adelaide"], triggers=[sign])
    slices = make_slices(params, RULES)
    assert [(item.city, item.trigger_id) for item in slices] == [
        ("Perth", sign),
        ("Adelaide", sign),
    ]
    own = RULES.queries.discovery[sign]
    assert 1 <= len(own) <= 3
    request = discover_request(RULES, slices[0], 90, TODAY)
    values = {"city": "Perth", "area": "Perth", "year": 2026, "month_year": "December 2026"}
    assert searches_of(request) == [template.format(**values, company="") for template in own]


def test_month_words_are_on_as_before_and_are_a_rules_setting(tmp_path: Path) -> None:
    assert RULES.queries.month_words is True
    assert RULES.queries.month_year(TODAY) == "December 2026"
    rules_dir = copy_rules(tmp_path)
    edit(rules_dir / "queries.yaml", "month_words: true\n", "month_words: false\n")
    off = read_rules(rules_dir)
    assert off.queries.month_words is False
    assert off.queries.month_year(TODAY) == ""
    # Another rules version, so each run's saved version says which way it searched
    assert off.version != RULES.version


@pytest.mark.parametrize("on", [True, False], ids=["month words on", "month words off"])
def test_the_switch_fills_every_sweeps_searches_both_ways(on: bool) -> None:
    rules = with_month_words(on)
    dated = 0
    for slice_ in every_slice(rules):
        searches = searches_of(discover_request(rules, slice_, 90, TODAY))
        assert searches and all(searches), slice_.id
        for search in searches:
            assert "{" not in search and search == " ".join(search.split()), (slice_.id, search)
            if not on:
                assert MONTH_WORDS.search(search) is None, (slice_.id, search)
        dated += sum("December 2026" in search for search in searches)
    assert (dated > 0) is on


def test_the_sweeps_leave_no_gap_where_the_month_was() -> None:
    off = with_month_words(False)
    values: dict[str, object] = {
        "city": "Perth",
        "area": "Perth",
        "year": 2026,
        "month_year": off.queries.month_year(TODAY),
        "company": "",
    }
    for slice_ in every_slice(off):
        for search in sweep_searches(off, slice_, values):
            assert search == " ".join(search.split()) and "{" not in search, (slice_.id, search)


def test_month_words_off_keeps_every_search_and_only_drops_the_month() -> None:
    on, off = with_month_words(True), with_month_words(False)
    for slice_ in every_slice(RULES):
        with_month = searches_of(discover_request(on, slice_, 90, TODAY))
        without = searches_of(discover_request(off, slice_, 90, TODAY))
        assert len(with_month) == len(without), slice_.id
        for dated, plain in zip(with_month, without, strict=True):
            assert " ".join(dated.replace("December 2026", "").split()) == plain


def test_the_researchs_own_searches_follow_the_switch_too() -> None:
    """No check search names {month_year} today, so this one adds one to see it filled."""
    company = dict(RULES.queries.company)
    company["money"] = [*company["money"], "{company} contract win {month_year} {city}"]
    queries = RULES.queries.model_copy(update={"company": company})
    rules = RULES.model_copy(update={"queries": queries})
    request = ResearchRequest(company="Northwind Advisory", city="Perth")

    def money_searches(on: bool) -> str:
        job = _new_job(request, with_month_words(on, rules), SETTINGS, ResearchContext(), TODAY)
        return _angle_prompt("money", job)

    assert "- Northwind Advisory contract win December 2026 Perth\n" in money_searches(True)
    off = money_searches(False)
    assert "- Northwind Advisory contract win Perth\n" in off
    assert MONTH_WORDS.search(off.partition("Searches you could start with:")[2]) is None
