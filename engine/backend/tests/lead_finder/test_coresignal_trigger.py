"""Core Signal as a trigger (PLAN-V30 T2-2, choice 14): the pure parts. No database, no Core
Signal: the search's words, which companies are read, the company found, the feed's lines, the
confirmed sign on the card and the rules' own checks. The run itself is in
test_coresignal_trigger_runs.py."""

import json
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from pydantic import ValidationError

from apps.lead_finder import coresignal_company
from apps.lead_finder.context import Signal
from apps.lead_finder.coresignal_company import (
    SOURCE_URL,
    build_details,
    growth_for_card,
    growth_sign,
    is_core_signal_link,
    uses_core_signal,
    with_trigger_signs,
)
from apps.lead_finder.coresignal_trigger import (
    COULD_NOT,
    HEADCOUNT,
    HEADCOUNT_CHANGE_PCT,
    IN_HUBSPOT,
    INDUSTRY,
    NO_GROWTH,
    NOT_USABLE,
    PAST_STAGE,
    TRIGGER_SLICE,
    LeadReason,
    TriggerResult,
    city_for,
    feed_events,
    found_of,
    found_words,
    headcount_band,
    plan_reads,
    search_query,
    seen_past_stage,
    skipped_of,
    trigger_on,
)
from apps.lead_finder.research import add_search_signs
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.scoring import PAST_STAGE_CHECK
from core.config import Settings
from core.coresignal.growth import GrowthSnapshot
from core.coresignal.ledger import month_of
from core.coresignal.record import GrowthRecord, Office, read_record
from core.runs.schemas import CompanySkippedData, RunProblemData
from tests.core.coresignal_fake import (
    GROWING,
    company_answer,
    rules_with_trigger,
    rules_without_coresignal,
)
from tests.lead_finder.samples import make_facts

NOW = datetime(2026, 12, 2, 1, 0, tzinfo=UTC)  # 2 Dec, Melbourne
RULES = rules_with_trigger(load_rules())


def record(
    name: str = "Sample Growing Pty Ltd",
    website: str = "samplegrowing.com.au",
    *,
    counts: tuple[int, ...] = GROWING,
    city: str = "Sydney",
    offices: tuple[Office, ...] = (),
) -> GrowthRecord:
    answer = company_answer(1, name, counts=counts, city=city, website=website)
    return read_record(answer).model_copy(update={"offices": offices})


def snapshot(
    domain: str, *, read_at: datetime, hubspot_id: str | None = None, company_id: int = 1
) -> GrowthSnapshot:
    return GrowthSnapshot(
        domain=domain,
        month=month_of(read_at).first,  # a Melbourne month, as the store keeps it
        coresignal_id=company_id,
        hubspot_company_id=hubspot_id,
        purpose="trigger",
        read_at=read_at,
        record=record(website=domain),
    )


def strings_in(value: Any) -> set[str]:
    """Every text in a JSON value, keys and values."""
    if isinstance(value, dict):
        return {key for key in value} | {s for item in value.values() for s in strings_in(item)}
    if isinstance(value, list):
        return {s for item in value for s in strings_in(item)}
    return {value} if isinstance(value, str) else set()


# --- The switch -----------------------------------------------------------------------------------


def test_the_trigger_is_on_in_the_rules_in_use() -> None:
    rules = load_rules()
    assert rules.criteria.trigger_sources == ["core_signal"]  # on since 4 Dec 2026
    assert trigger_on(rules) and trigger_on(RULES)
    assert not trigger_on(rules_without_coresignal(rules))


def test_the_rules_refuse_the_trigger_without_the_research_reading_the_numbers() -> None:
    data = load_rules().model_dump()
    data["criteria"]["size"]["growth_sources"] = []
    data["criteria"]["trigger_sources"] = ["core_signal"]
    with pytest.raises(ValidationError, match=r"size\.growth_sources must list it too"):
        LeadFinderRules.model_validate(data)
    data["criteria"]["size"]["growth_sources"] = ["core_signal"]
    assert LeadFinderRules.model_validate(data).criteria.trigger_sources == ["core_signal"]


def test_the_rules_refuse_a_source_twice_and_a_sector_that_isnt_a_priority() -> None:
    data = load_rules().model_dump()
    data["criteria"]["size"]["growth_sources"] = ["core_signal"]
    data["criteria"]["trigger_sources"] = ["core_signal", "core_signal"]
    with pytest.raises(ValidationError, match="lists a source twice"):
        LeadFinderRules.model_validate(data)
    data["criteria"]["trigger_sources"] = ["core_signal"]
    data["queries"]["core_signal"]["sectors"]["Hospitals and healthcare"] = ["Hospitals"]
    with pytest.raises(ValidationError, match="aren't priority sectors"):
        LeadFinderRules.model_validate(data)


def test_the_rules_refuse_the_trigger_with_no_industry_names() -> None:
    data = load_rules().model_dump()
    data["criteria"]["size"]["growth_sources"] = ["core_signal"]
    data["criteria"]["trigger_sources"] = ["core_signal"]
    data["queries"]["core_signal"]["sectors"] = {}
    with pytest.raises(ValidationError, match="needs the industry names"):
        LeadFinderRules.model_validate(data)


@pytest.mark.parametrize(
    ("change", "words"),
    [
        ({"left_out": ["Banking", "banking"]}, "left_out lists an industry name twice"),
        ({"left_out": ["Insurance"]}, "is in core_signal.sectors and left_out"),
        ({"sectors": {"Mining and resources": []}}, "has no industry names for"),
    ],
)
def test_the_search_words_are_checked(change: dict[str, Any], words: str) -> None:
    data = load_rules().model_dump()
    data["queries"]["core_signal"].update(change)
    with pytest.raises(ValidationError, match=words):
        LeadFinderRules.model_validate(data)


def test_health_counts_core_signal_on_while_it_is_only_a_trigger(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    off = rules_without_coresignal(load_rules())
    monkeypatch.setattr(coresignal_company, "load_rules", lambda: off)
    assert not uses_core_signal()
    monkeypatch.setattr(coresignal_company, "load_rules", lambda: RULES)
    assert uses_core_signal()


# --- The search: the rules' words only ---------------------------------------------------------


def test_the_size_range_is_halved_for_a_professional_networks_count() -> None:
    assert headcount_band(load_rules()) == (25, 300)


def test_a_sydney_search_asks_for_the_city_the_size_and_the_sectors_and_leaves_out_exclusions() -> (
    None
):
    query = search_query(RULES, ["Sydney"], national=False)
    where, size, industries = query["query"]["bool"]["filter"]
    assert where["bool"]["should"] == [
        {"match_phrase": {"hq_city": "Sydney"}},
        {
            "nested": {
                "path": "company_locations_full",
                "query": {"match_phrase": {"company_locations_full.city": "Sydney"}},
            }
        },
    ]
    assert size == {"range": {HEADCOUNT: {"gte": 25, "lte": 300}}}
    names = {clause["match_phrase"][INDUSTRY] for clause in industries["bool"]["should"]}
    assert "Software Development" in names and "Insurance" in names
    left_out = {clause["match_phrase"][INDUSTRY] for clause in query["query"]["bool"]["must_not"]}
    assert {"Law Practice", "Banking", "Interior Design"} <= left_out
    assert "sort" not in query  # no growth filter until T1-4 says a search can
    assert HEADCOUNT_CHANGE_PCT not in json.dumps(query)


def test_every_word_of_the_search_comes_from_the_rules_or_the_runs_places() -> None:
    query = search_query(RULES, ["Sydney", "Brisbane"], national=False)
    words = RULES.queries.core_signal
    allowed = {
        *(name for names in words.sectors.values() for name in names),
        *words.left_out,
        "Sydney",
        "Brisbane",
    }
    field_names = {
        "query", "bool", "filter", "should", "minimum_should_match", "must_not", "match_phrase",
        "nested", "path", "range", "gte", "lte", "hq_city", "company_locations_full",
        "company_locations_full.city", HEADCOUNT, INDUSTRY,
    }  # fmt: skip
    assert strings_in(query) - field_names <= allowed


def test_the_national_search_asks_for_australia() -> None:
    query = search_query(RULES, RULES.criteria.cities.every, national=True)
    where = query["query"]["bool"]["filter"][0]["bool"]["should"]
    assert where[0] == {"match_phrase": {"hq_country": "Australia"}}
    assert "Sydney" not in json.dumps(query)


def test_with_the_growth_filter_on_the_search_asks_for_the_marks_best_first() -> None:
    query = search_query(
        rules_with_trigger(load_rules(), growth_filter=True), ["Sydney"], national=False
    )
    growth = query["query"]["bool"]["filter"][-1]["bool"]["should"]
    assert {"range": {HEADCOUNT_CHANGE_PCT: {"gte": 20}}} in growth
    assert {"range": {"active_job_postings_count": {"gte": 10}}} in growth
    assert query["sort"] == [{HEADCOUNT_CHANGE_PCT: {"order": "desc"}}]


# --- Which companies are read ------------------------------------------------------------------


def test_only_the_top_few_are_paid_for_and_fresh_snapshots_are_free() -> None:
    old = NOW - timedelta(days=45)
    snapshots = {
        2: snapshot("fresh.com.au", read_at=NOW - timedelta(days=3), company_id=2),
        3: snapshot("hubspotted.com.au", read_at=old, hubspot_id="77", company_id=3),
        4: snapshot("lead.com.au", read_at=old, company_id=4),
        5: snapshot("pastlead.com.au", read_at=old, company_id=5),
        9: snapshot("fresh-late.com.au", read_at=NOW - timedelta(days=1), company_id=9),
    }
    leads: dict[str, LeadReason] = {"lead.com.au": "known", "pastlead.com.au": "past_stage"}
    planned = plan_reads(
        [1, 2, 3, 4, 5, 6, 7, 1, 8, 9], snapshots, leads, now=NOW, fresh_days=30, reads=3
    )
    assert planned == [
        (1, "read"),
        (2, "reuse"),
        (3, "in_hubspot"),
        (4, "known"),
        (5, "past_stage"),
        (6, "read"),
        (7, "read"),
        (9, "reuse"),  # after the third paid read only free snapshots are used
    ]


def test_an_older_snapshot_whose_website_is_in_our_hubspot_copy_is_never_read() -> None:
    """The privacy rule's own test (core/coresignal/privacy.py): a snapshot with no HubSpot id,
    but a website our HubSpot copy has, is a HubSpot company, so it is skipped unread, whatever
    the switch: the trigger looks for new companies (PLAN-V30's review)."""
    old = NOW - timedelta(days=45)
    snapshots = {
        3: snapshot("hubspotted.com.au", read_at=old, company_id=3),
        4: snapshot("new.com.au", read_at=old, company_id=4),
    }
    in_copy = {"hubspotted.com.au": "77"}
    planned = plan_reads([3, 4], snapshots, {}, now=NOW, fresh_days=30, reads=10, hubspot=in_copy)
    assert planned == [(3, "in_hubspot"), (4, "read")]
    # A fresh snapshot is read again from what is saved, for free: nothing is sent
    fresh = {3: snapshot("hubspotted.com.au", read_at=NOW - timedelta(days=2), company_id=3)}
    assert plan_reads([3], fresh, {}, now=NOW, fresh_days=30, reads=10, hubspot=in_copy) == [
        (3, "reuse")
    ]


def test_a_snapshot_from_this_month_is_free_even_when_older_than_the_fresh_days() -> None:
    later = datetime(2026, 12, 20, tzinfo=UTC)
    first_of_december = datetime(2026, 11, 30, 14, 0, tzinfo=UTC)  # 1 Dec, 1 am in Melbourne
    planned = plan_reads(
        [1],
        {1: snapshot("early.com.au", read_at=first_of_december)},
        {},
        now=later,
        fresh_days=1,
        reads=10,
    )
    assert planned == [(1, "reuse")]
    last_of_november = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)  # 30 Nov, 11 pm in Melbourne
    planned = plan_reads(
        [1],
        {1: snapshot("late.com.au", read_at=last_of_november)},
        {},
        now=later,
        fresh_days=1,
        reads=10,
    )
    assert planned == [(1, "read")]  # last month's, and older than a day: read again


def test_no_paid_read_when_the_run_reads_saved_numbers_only() -> None:
    assert plan_reads([1, 2], {}, {}, now=NOW, fresh_days=30, reads=0) == []


# --- The company found --------------------------------------------------------------------------


def test_the_company_found_carries_its_proven_sign_and_core_signals_page() -> None:
    found = found_of(
        record(), "Sample Growing Pty Ltd", "samplegrowing.com.au", NOW, ["Sydney"], RULES,
        national=False,
    )  # fmt: skip
    assert (found.trigger_id, found.url, found.slice_id) == (
        "fast_growth",
        SOURCE_URL,
        TRIGGER_SLICE,
    )
    assert found.what_happened == (
        "Found by Core Signal: its headcount grew 30% in 12 months (100 to 130)."
    )
    assert (found.date, found.published) == ("2026-12-02", "2026-12-02")
    assert (found.website, found.city) == ("samplegrowing.com.au", "Sydney")


def test_the_city_is_the_runs_place_the_company_is_in() -> None:
    melbourne_hq = record(
        city="Melbourne",
        offices=(Office(city="North Sydney", state="NSW", country="Australia", hq=False),),
    )
    assert city_for(melbourne_hq, ["Sydney", "Perth"], RULES, national=False) == "Sydney"
    assert city_for(melbourne_hq, ["Melbourne", "Sydney"], RULES, national=False) == "Melbourne"
    overseas = record(city="London")
    assert city_for(overseas, ["Sydney"], RULES, national=False) == "Sydney"  # the search's place
    assert city_for(overseas, ["Sydney", "Perth"], RULES, national=False) is None
    assert city_for(overseas, RULES.criteria.cities.every, RULES, national=True) is None


def test_a_card_made_before_this_reads_a_saved_past_stage_check() -> None:
    check = {"rule": PAST_STAGE_CHECK, "outcome": "flag", "detail": "Past the lead stage"}
    assert seen_past_stage([check], None)
    excluded = {
        "reason_id": "past_stage",
        "label": "Past the lead stage",
        "evidence": "Signed a lease.",
    }
    assert seen_past_stage([], excluded)
    assert not seen_past_stage([], {**excluded, "overridden_by": "Sam"})
    assert not seen_past_stage(None, None)
    assert not seen_past_stage([{"rule": 1}], "not a card")  # can't be read: says no


# --- The run's feed -----------------------------------------------------------------------------


def test_the_feed_counts_what_was_found_and_why_the_others_were_left_out() -> None:
    result = TriggerResult(
        searched=True,
        no_growth=3,
        in_hubspot=1,
        known=2,
        past_stage=1,
        not_usable=1,
        problem="Core Signal is busy. Core Signal stopped reading after 7 companies.",
    )
    result.found = [
        found_of(record(), "Sample Growing", "samplegrowing.com.au", NOW, ["Sydney"], RULES,
                 national=False)
    ]  # fmt: skip
    events = feed_events(result, Settings(_env_file=None))
    assert events[0] == RunProblemData(message=result.problem)
    assert events[1] == RunProblemData(message="Found by Core Signal: 1")
    skipped = [
        (event.count, event.reason) for event in events[2:] if isinstance(event, CompanySkippedData)
    ]
    assert isinstance(events[2], CompanySkippedData) and events[2].name == "3 companies"
    assert skipped == [
        (3, NO_GROWTH),
        (1, IN_HUBSPOT),
        (2, "found by Core Signal, but already a lead from the last 30 days"),
        (1, PAST_STAGE),
        (1, NOT_USABLE),
    ]
    assert skipped_of(events) == 8


def test_the_feed_says_nothing_found_once_the_search_answered_and_nothing_else_when_it_didnt() -> (
    None
):
    assert feed_events(TriggerResult(searched=True), Settings(_env_file=None)) == [
        RunProblemData(message=found_words(0))
    ]
    assert feed_events(TriggerResult(problem=COULD_NOT), Settings(_env_file=None)) == [
        RunProblemData(message=COULD_NOT)
    ]


# --- On the card: the trigger's sign is confirmed -----------------------------------------------


def a_signal(url: str = SOURCE_URL, trigger: str = "fast_growth") -> Signal:
    return Signal(
        trigger_id=trigger,
        what_happened="Found by Core Signal: its headcount grew 30% in 12 months (100 to 130).",
        url=url,
        date="2026-12-02",
        published="2026-12-02",
    )


def test_core_signals_link_is_known_however_it_is_written() -> None:
    assert is_core_signal_link("https://coresignal.com/")
    assert is_core_signal_link("http://www.coresignal.com")
    assert not is_core_signal_link("https://coresignal.com/blog/post")
    assert not is_core_signal_link("https://www.smh.com.au/business/sample")
    assert not is_core_signal_link(None)


def test_the_trigger_sign_is_confirmed_and_never_from_the_search() -> None:
    facts = make_facts()
    web = a_signal("https://www.smh.com.au/business/sample", trigger="capital_raise")
    signed = with_trigger_signs(facts, [a_signal(), web], RULES)
    added = signed.triggers[len(facts.triggers) :]
    assert [(sign.id, sign.label, sign.source_url) for sign in added] == [
        ("fast_growth", "confirmed", SOURCE_URL)
    ]
    assert added[0].what_happened.startswith("Found by Core Signal:")
    # The search signs leave it alone, and take the web's own
    searched, keys = add_search_signs(signed, [a_signal(), web], RULES)
    assert [sign.id for sign in searched.triggers[len(signed.triggers) :]] == ["capital_raise"]
    assert keys == {("capital_raise", "smh.com.au/business/sample")}


def test_the_numbers_sign_of_the_same_read_is_not_added_twice() -> None:
    read_at = datetime(2026, 12, 2, 1, 0, tzinfo=UTC)
    details = build_details(record(), "samplegrowing.com.au", read_at)
    growth, _ = growth_for_card(details, "Sample Growing Pty Ltd", RULES, record=record())
    sign = growth_sign(growth, RULES)
    assert sign is not None and sign.date == "2026-12-02"
    facts = with_trigger_signs(make_facts(triggers=[]), [a_signal()], RULES)
    again = coresignal_company.with_growth_sign(facts, growth, RULES)
    assert [item.id for item in again.triggers] == ["fast_growth"]


def test_a_trigger_sign_the_rules_dont_know_is_dropped() -> None:
    facts = make_facts(triggers=[])
    assert with_trigger_signs(facts, [a_signal(trigger="made_up")], RULES).triggers == []


@pytest.mark.parametrize("sign", ["office_roles_hiring", "new_leader", "capital_raise"])
def test_only_the_triggers_own_sign_is_found_by_core_signal(sign: str) -> None:
    """PLAN-V30's review: the trigger makes only the growth numbers' sign, so a Core Signal link
    on any other sign is left out, whatever made it. Only the code's own makes \"Found by Core
    Signal\" on the card."""
    assert sign != RULES.criteria.size.growth_numbers.sign
    facts = make_facts(triggers=[])
    assert with_trigger_signs(facts, [a_signal(trigger=sign)], RULES).triggers == []
    signed = with_trigger_signs(facts, [a_signal(trigger=sign), a_signal()], RULES)
    assert [(item.id, item.label) for item in signed.triggers] == [("fast_growth", "confirmed")]


@pytest.mark.parametrize(
    "sign", ["office_roles_hiring", "new_leader", "new_location", "long_tenure", "in_market"]
)
def test_a_search_sign_only_the_code_adds_is_never_added(sign: str) -> None:
    """PLAN-V30's review: a page could make discovery report Core Signal's hiring for the office
    (high, 18 points as the strongest sign). The research adds only the signs a search may report
    (`search_signs`), so it never scores one."""
    assert sign not in RULES.criteria.search_signs
    web = a_signal("https://www.smh.com.au/business/sample", trigger=sign)
    facts = make_facts(triggers=[])
    searched, keys = add_search_signs(facts, [web], RULES)
    assert (searched.triggers, keys) == ([], set())


def test_a_rival_keeps_the_sign_the_rivals_search_gave_it() -> None:
    """The rivals' sign is the code's too, but the rivals search found the company with it
    (PLAN-V9 B5), so it still reaches the card as a search sign."""
    rival = a_signal("https://www.smh.com.au/business/rival", trigger="rival_growth")
    searched, keys = add_search_signs(make_facts(triggers=[]), [rival], RULES)
    assert [(item.id, item.label) for item in searched.triggers] == [("rival_growth", "estimated")]
    assert keys == {("rival_growth", "smh.com.au/business/rival")}
    assert RULES.criteria.search_signs == {
        *(item.id for item in RULES.criteria.searchable_triggers),
        "rival_growth",
    }


def test_the_found_sign_and_the_cards_own_sign_of_one_read_have_the_same_day() -> None:
    """Both are dated the Melbourne day of the read, the day the card shows ("Core Signal, 3
    Dec"), never its UTC day (PLAN-V30's review)."""
    late = datetime(2026, 12, 2, 20, 0, tzinfo=UTC)  # already 3 Dec in Melbourne
    found = found_of(
        record(), "Sample Growing", "samplegrowing.com.au", late, ["Sydney"], RULES, national=False
    )
    assert found.date == found.published == "2026-12-03"
    in_melbourne = late.astimezone(ZoneInfo("Australia/Melbourne"))
    details = build_details(record(), "samplegrowing.com.au", in_melbourne)
    growth, _ = growth_for_card(details, "Sample Growing", RULES, record=record())
    sign = growth_sign(growth, RULES)
    assert sign is not None and sign.date == found.date
    assert growth is not None and growth.read_on is not None
    assert growth.read_on.isoformat() == sign.date
    assert growth.words is not None and growth.words.endswith("(Core Signal, 3 Dec)")
