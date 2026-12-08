"""The plan of a discovery run: slices, focus places, watchlist batches and the size check."""

import uuid
from decimal import Decimal
from typing import Any

import pytest

from apps.lead_finder.params import DiscoveryParams, LeadFinderRunParams
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.steps.plan import (
    PLACES_MAX,
    WATCHLIST_BATCH_SIZE,
    Slice,
    area_text,
    check_discovery_size,
    discovery_reserve_usd,
    each_place,
    focus_places,
    is_national,
    make_slices,
    run_cities,
    slice_job_id,
    sweep_places,
    sweep_searches,
    sweeps_for,
    watchlist_batches,
)
from core.api.errors import Problem
from core.config import Settings
from core.runs.schemas import RunCaps
from core.runs.types import CapsOverride, make_caps

RULES = load_rules()


def settings(**values: Any) -> Settings:
    return Settings(_env_file=None, **values)


def with_areas(areas: dict[str, dict[str, list[str]]]) -> LeadFinderRules:
    """The rules with other places, to try an empty list."""
    queries = RULES.queries.model_copy(update={"areas": areas})
    return RULES.model_copy(update={"queries": queries})


# --- Slices ---------------------------------------------------------------------------------


SIX_SIGNS = [
    "lease_ending",
    "merger_or_takeover",
    "big_new_contract",
    "fast_growth",
    "new_to_australia",
    "hot_industry_growth",
]
# The two new high signs of Levi's section 4 (PLAN-V16 T1-4) are main signs, so a default run
# searches 8
EIGHT_SIGNS = [*SIX_SIGNS, "capital_raise", "tenant_advisor"]


def test_the_default_run_is_one_city_times_the_eight_main_signs() -> None:
    slices = make_slices(DiscoveryParams(), RULES)
    assert len(slices) == 8
    assert [s.city for s in slices] == ["Melbourne"] * 8
    assert [s.trigger_id for s in slices] == EIGHT_SIGNS


def test_three_cities_go_city_by_city() -> None:
    params = DiscoveryParams(cities=["Melbourne", "Adelaide", "Perth"], triggers=["fast_growth"])
    assert [s.city for s in make_slices(params, RULES)] == ["Melbourne", "Adelaide", "Perth"]


def test_the_first_default_slice_is_melbournes_lease_ending() -> None:
    slices = make_slices(DiscoveryParams(), RULES)
    assert slices[0] == Slice(
        id="melbourne:lease_ending",
        trigger_id="lease_ending",
        city="Melbourne",
        area="all",
        label="Melbourne: lease ending",
    )


def test_a_national_run_of_six_signs_plans_six_slices() -> None:
    """PLAN-V16 T1-2: all of Australia is one search for each sign, not one for each place (20
    places x 6 signs would be 120). With the default signs it is 8."""
    params = DiscoveryParams(cities=["Australia"], triggers=SIX_SIGNS)
    slices = make_slices(params, RULES)
    assert len(slices) == len(params.triggers) == 6
    default = DiscoveryParams(cities=["Australia"])
    assert [s.trigger_id for s in make_slices(default, RULES)] == EIGHT_SIGNS
    assert {s.city for s in slices} == {"Australia"}
    assert {s.area for s in slices} == {"all"}
    assert slices[0] == Slice(
        id="australia:lease_ending",
        trigger_id="lease_ending",
        city="Australia",
        area="all",
        label="Australia: lease ending",
    )
    assert is_national(params, RULES)
    assert not is_national(DiscoveryParams(cities=["Perth"]), RULES)


def test_a_national_run_may_find_companies_in_every_place_and_a_city_run_only_in_its_own() -> None:
    assert run_cities(DiscoveryParams(cities=["Australia"]), RULES) == RULES.criteria.cities.every
    assert run_cities(DiscoveryParams(cities=["Perth", "Sydney"]), RULES) == ["Perth", "Sydney"]


def test_a_national_slice_focuses_on_the_whole_country() -> None:
    assert focus_places(RULES, "Australia", "all") == ["Australia"]
    assert area_text(RULES, "Australia", "all") == "Australia"


def test_a_new_place_is_searched_by_its_cbd() -> None:
    params = DiscoveryParams(cities=["Geelong"], area={"Geelong": "cbd"}, triggers=["fast_growth"])
    (only,) = make_slices(params, RULES)
    assert only.label == "Geelong (CBD): fast growth"
    assert focus_places(RULES, "Geelong", "cbd") == ["Geelong CBD"]


def test_a_slice_follows_the_order_the_person_gave() -> None:
    params = DiscoveryParams(cities=["Perth", "Melbourne"], triggers=["new_ceo", "lease_ending"])
    assert [s.id for s in make_slices(params, RULES)] == [
        "perth:new_ceo",
        "perth:lease_ending",
        "melbourne:new_ceo",
        "melbourne:lease_ending",
    ]


def test_every_slice_id_is_different_and_the_same_params_give_the_same_slices() -> None:
    params = DiscoveryParams(
        cities=["Melbourne", "Adelaide", "Perth", "Sydney"],
        triggers=[item.id for item in RULES.criteria.searchable_triggers],
    )
    first = make_slices(params, RULES)
    assert len({s.id for s in first}) == len(first) == 4 * len(RULES.criteria.searchable_triggers)
    assert make_slices(params, RULES) == first


def test_area_narrows_a_city_and_a_city_not_listed_is_searched_whole() -> None:
    params = DiscoveryParams(
        cities=["Melbourne", "Perth"], triggers=["lease_ending"], area={"Melbourne": "cbd"}
    )
    melbourne, perth = make_slices(params, RULES)
    assert melbourne.area == "cbd"
    assert melbourne.label == "Melbourne (CBD): lease ending"
    assert perth.area == "all"
    assert perth.label == "Perth: lease ending"


def test_the_inner_label_says_inner_suburbs() -> None:
    params = DiscoveryParams(
        cities=["Adelaide"], triggers=["restructure"], area={"Adelaide": "inner"}
    )
    assert make_slices(params, RULES)[0].label == "Adelaide (inner suburbs): restructure"


def test_the_full_params_model_works_too() -> None:
    assert len(make_slices(LeadFinderRunParams(), RULES)) == 8


def test_sydney_is_a_slice_like_any_city() -> None:
    params = DiscoveryParams(cities=["Sydney"], triggers=["lease_ending"])
    assert make_slices(params, RULES)[0].id == "sydney:lease_ending"


@pytest.mark.parametrize(
    ("changes", "message"),
    [({"cities": ["Atlantis"]}, "Atlantis"), ({"triggers": ["moon_base"]}, "moon_base")],
)
def test_a_city_or_trigger_the_rules_do_not_know_is_a_bug_and_raises(
    changes: dict[str, Any], message: str
) -> None:
    values: dict[str, Any] = {
        "cities": ["Melbourne"],
        "area": {},
        "triggers": ["lease_ending"],
        "since_days": 30,
    } | changes
    params = DiscoveryParams.model_construct(**values)
    with pytest.raises(ValueError, match=message):
        make_slices(params, RULES)


def test_a_slice_is_json_simple_and_frozen() -> None:
    first = make_slices(DiscoveryParams(), RULES)[0]
    assert Slice.model_validate(first.model_dump(mode="json")) == first
    with pytest.raises(ValueError, match="frozen"):
        first.city = "Perth"  # type: ignore[misc]


def test_a_slice_job_id_is_stable_for_a_run_and_different_between_slices_and_runs() -> None:
    run = uuid.UUID("11111111-2222-3333-4444-555555555555")
    other = uuid.UUID("11111111-2222-3333-4444-555555555556")
    first, second = make_slices(DiscoveryParams(), RULES)[:2]
    assert slice_job_id(run, first) == slice_job_id(run, first)
    assert slice_job_id(run, first) != slice_job_id(run, second)
    assert slice_job_id(run, first) != slice_job_id(other, first)
    assert isinstance(slice_job_id(run, first), uuid.UUID)


# --- Where to focus -------------------------------------------------------------------------


def test_cbd_and_inner_give_their_own_places_and_all_gives_both() -> None:
    assert focus_places(RULES, "Melbourne", "cbd") == ["Melbourne CBD", "Docklands", "Southbank"]
    assert focus_places(RULES, "Perth", "inner") == [
        "West Perth",
        "East Perth",
        "Subiaco",
        "Northbridge",
    ]
    assert focus_places(RULES, "Adelaide", "all") == [
        "Adelaide CBD",
        "North Adelaide",
        "Kent Town",
        "Keswick",
        "Mile End",
    ]


def test_a_city_with_no_places_for_the_area_is_focused_by_its_own_name() -> None:
    rules = with_areas({"Melbourne": {"cbd": [], "inner": ["Richmond"]}})
    assert focus_places(rules, "Melbourne", "cbd") == ["Melbourne"]
    assert focus_places(rules, "Melbourne", "inner") == ["Richmond"]
    assert focus_places(rules, "Melbourne", "all") == ["Richmond"]
    assert focus_places(with_areas({"Melbourne": {}}), "Melbourne", "all") == ["Melbourne"]


def test_a_place_in_both_lists_is_said_once() -> None:
    rules = with_areas({"Melbourne": {"cbd": ["Richmond", "Docklands"], "inner": ["Richmond"]}})
    assert focus_places(rules, "Melbourne", "all") == ["Richmond", "Docklands"]


def test_the_area_in_a_template_is_the_city_for_all_and_the_places_otherwise() -> None:
    assert area_text(RULES, "Melbourne", "all") == "Melbourne"
    assert area_text(RULES, "Melbourne", "cbd") == "Melbourne CBD, Docklands, Southbank"


# --- Watchlist batches ----------------------------------------------------------------------


def test_the_watchlist_is_cut_into_batches_of_twenty_in_order() -> None:
    items = list(range(47))
    batches = watchlist_batches(items)
    assert WATCHLIST_BATCH_SIZE == 20
    assert [len(batch) for batch in batches] == [20, 20, 7]
    assert [x for batch in batches for x in batch] == items


@pytest.mark.parametrize(
    ("count", "size", "expected"),
    [(0, 20, []), (1, 20, [1]), (20, 20, [20]), (21, 20, [20, 1]), (5, 2, [2, 2, 1])],
)
def test_batch_sizes(count: int, size: int, expected: list[int]) -> None:
    assert [len(b) for b in watchlist_batches(list(range(count)), size)] == expected


def test_a_batch_needs_at_least_one_item() -> None:
    with pytest.raises(ValueError, match="at least 1"):
        watchlist_batches([1, 2, 3], 0)


def test_batches_are_copies() -> None:
    items = [1, 2, 3]
    watchlist_batches(items, 2)[0].append(9)
    assert items == [1, 2, 3]


# --- The size check -------------------------------------------------------------------------


def caps_of(base: Settings, **override: Any) -> RunCaps:
    return make_caps(base, CapsOverride(**override) if override else None)


def params_of(cities: int, triggers: int) -> DiscoveryParams:
    return DiscoveryParams(
        cities=["Melbourne", "Adelaide", "Perth", "Sydney"][:cities],
        triggers=[t.id for t in RULES.criteria.searchable_triggers][:triggers],
    )


@pytest.mark.parametrize(
    ("cities", "triggers", "fits"),
    [
        (1, 1, True),
        (2, 4, True),  # 8 slices x US$0.60 = US$4.80
        (3, 4, True),  # 12 slices, US$7.20: the default Start page choice fits the defaults
        (2, 7, False),  # 14 slices, US$8.40: over the discovery cap of US$8.00
        (4, 9, False),
    ],
)
def test_the_slices_must_fit_the_discovery_cap_with_the_default_settings(
    cities: int, triggers: int, fits: bool
) -> None:
    base = settings()
    assert caps_of(base).discovery_cap_usd == Decimal("8.00")
    params = params_of(cities, triggers)
    if fits:
        check_discovery_size(params, base, caps_of(base))
        return
    with pytest.raises(Problem) as caught:
        check_discovery_size(params, base, caps_of(base))
    assert caught.value.status == 422
    assert caught.value.code == "discovery_too_large"
    assert caught.value.title == "The run is too big"


def test_the_message_has_the_numbers_and_what_to_do() -> None:
    base = settings()
    with pytest.raises(Problem) as caught:
        check_discovery_size(params_of(4, 4), base, caps_of(base))
    problem = caught.value
    assert problem.detail == (
        "This run would make 16 discovery searches. Each can cost up to US$0.60, so up to "
        "US$9.60 in all. Discovery may spend US$8.00 of the run's US$20.00 limit. "
        "At most 13 fit. Choose fewer cities or triggers, or raise the run limit in Settings."
    )
    assert problem.extra["errors"] == [
        {
            "field": "body.params.cities",
            "message": "16 searches is too many (the most that fit is 13). Choose fewer.",
        },
        {
            "field": "body.params.triggers",
            "message": "16 searches is too many (the most that fit is 13). Choose fewer.",
        },
    ]


def test_the_reserve_and_the_run_cap_change_the_answer() -> None:
    params = params_of(3, 4)  # 12 slices
    cheap = settings(slice_reserve_usd=Decimal("0.60"))  # 12 x 0.60 = 7.20 <= 8.00
    check_discovery_size(params, cheap, caps_of(cheap))
    dear = Decimal("1.00")
    with pytest.raises(Problem):  # 12 x 1.00 = 12.00 is over the default 8.00
        check_discovery_size(params, settings(slice_reserve_usd=dear), caps_of(settings()))
    bigger = settings(run_cap_usd=Decimal("30"), slice_reserve_usd=dear)  # cap 12.00: fits
    check_discovery_size(params, bigger, caps_of(bigger))
    share = settings(discovery_share=0.60, slice_reserve_usd=dear)  # 20 x 0.6 = 12.00
    check_discovery_size(params, share, caps_of(share))


def test_a_lower_run_cap_chosen_by_the_person_lowers_what_fits() -> None:
    base = settings()
    caps = caps_of(base, run_cap_usd=Decimal("10"))  # discovery cap 4.00
    check_discovery_size(params_of(2, 3), base, caps)  # 6 x 0.60 = 3.60
    with pytest.raises(Problem) as caught:
        check_discovery_size(params_of(2, 4), base, caps)  # 8 x 0.60 = 4.80
    assert "At most 6 fit" in str(caught.value.detail)
    assert "US$4.00 of the run's US$10.00 limit" in str(caught.value.detail)


def test_when_not_even_one_slice_fits_it_says_so() -> None:
    base = settings(slice_reserve_usd=Decimal("1.00"))
    caps = RunCaps(
        run_cap_usd=Decimal("1.00"),
        max_companies=1,
        company_cap_usd=Decimal("1.00"),
        discovery_cap_usd=Decimal("0.50"),
    )
    with pytest.raises(Problem) as caught:
        check_discovery_size(params_of(1, 1), base, caps)
    assert "Not even one fits. Raise the run limit in Settings." in str(caught.value.detail)
    assert "(the most that fit is 0)" in caught.value.extra["errors"][0]["message"]


def test_the_check_takes_the_rules_it_is_given() -> None:
    base = settings()
    check_discovery_size(params_of(2, 4), base, caps_of(base), RULES)


def test_the_reserve_is_slices_times_the_slice_reserve() -> None:
    assert discovery_reserve_usd(12, settings()) == Decimal("7.20")
    assert discovery_reserve_usd(0, settings()) == Decimal("0")
    assert discovery_reserve_usd(3, settings(slice_reserve_usd=Decimal("0.25"))) == Decimal("0.75")


def test_the_check_fits_the_run_kind_hook() -> None:
    """RunKind.check is called with (params, settings, caps): the extra argument is optional."""
    base = settings()
    hook = check_discovery_size
    hook(params_of(1, 1), base, caps_of(base))


# --- Sweeps (PLAN-V21 T1-3) ----------------------------------------------------------------------

VALUES: dict[str, object] = {
    "city": "Melbourne",
    "area": "Melbourne",
    "year": 2026,
    "month_year": "November 2026",
    "company": "",
}


@pytest.mark.parametrize("sweep", [1, 2, 3, 4, 5, 6, 7, 8])
def test_every_sweep_has_one_slice_for_each_city_and_sign(sweep: int) -> None:
    params = DiscoveryParams(cities=["Melbourne", "Perth"], triggers=["fast_growth", "new_ceo"])
    slices = make_slices(params, RULES, sweep)
    assert [(s.city, s.trigger_id) for s in slices] == [
        ("Melbourne", "fast_growth"),
        ("Melbourne", "new_ceo"),
        ("Perth", "fast_growth"),
        ("Perth", "new_ceo"),
    ]
    assert {s.sweep for s in slices} == {sweep}
    suffix = "" if sweep == 1 else f":sweep{sweep}"
    assert slices[0].id == f"melbourne:fast_growth{suffix}"  # never the same as another sweep's
    words = {
        1: "",
        2: " (levi's source groups)",
        3: " (by sector)",
        4: " (by area)",
        5: " (each sector)",  # PLAN-V36 choice 8
        6: " (each place)",
        7: " (by industry)",
        8: " (press releases)",
    }[sweep]
    assert slices[0].label == f"Melbourne: fast growth{words}"


def test_no_sweep_but_1_to_8() -> None:
    """8 since PLAN-V36 (choice 8): a run sweeps on until it has its target of new companies."""
    with pytest.raises(ValueError, match="sweeps 1 to 8"):
        make_slices(DiscoveryParams(), RULES, 9)
    assert [sweeps_for(most) for most in (0, 1, 3, 4, 8, 9)] == [1, 1, 3, 4, 8, 8]


def test_sweep_1_is_the_signs_own_searches_and_sweep_2_the_source_groups() -> None:
    first, second = (
        make_slices(DiscoveryParams(triggers=["lease_ending"]), RULES, sweep)[0] for sweep in (1, 2)
    )
    own = [t.format(**VALUES) for t in RULES.queries.discovery["lease_ending"]]
    assert sweep_searches(RULES, first, VALUES) == own
    groups = [
        t.format(**VALUES) for t in RULES.queries.source_groups["leases_and_tenure"].discovery
    ]
    assert sweep_searches(RULES, second, VALUES) == groups


def test_a_sign_no_group_covers_has_its_own_sweep_2_searches() -> None:
    second = make_slices(DiscoveryParams(triggers=["big_new_contract"]), RULES, 2)[0]
    searches = sweep_searches(RULES, second, VALUES)
    assert searches == [
        t.format(**VALUES) for t in RULES.queries.sweeps.sources["big_new_contract"]
    ]
    assert any("AusTender" in search for search in searches)


def test_sweep_3_has_one_search_for_each_sector_group_with_the_signs_words() -> None:
    third = make_slices(DiscoveryParams(triggers=["capital_raise"]), RULES, 3)[0]
    searches = sweep_searches(RULES, third, VALUES)
    assert len(searches) == len(RULES.queries.sweeps.sector_groups) == 3
    assert all("capital raising or placement to fund growth" in search for search in searches)
    assert searches[0].startswith("Melbourne energy, renewables, defence or engineering company")


def test_sweep_4_goes_from_the_cbd_to_the_inner_suburbs_as_the_area_allows() -> None:
    whole = make_slices(DiscoveryParams(triggers=["restructure"]), RULES, 4)[0]
    assert sweep_places(RULES, whole) == [
        "Melbourne CBD, Docklands, Southbank",
        "St Kilda Road, Richmond, Cremorne, Collingwood, South Melbourne",
    ]
    cbd = make_slices(DiscoveryParams(area={"Melbourne": "cbd"}), RULES, 4)[0]
    assert sweep_places(RULES, cbd) == ["Melbourne CBD, Docklands, Southbank"]
    regional = make_slices(DiscoveryParams(cities=["Geelong"]), RULES, 4)[0]
    assert sweep_places(RULES, regional) == ["Geelong CBD"]  # no inner suburbs listed
    searches = sweep_searches(RULES, whole, VALUES)
    assert searches[0] == "Melbourne CBD, Docklands, Southbank company restructure 2026"
    assert len(searches) == 2 * len(RULES.queries.sweeps.areas)


def test_the_national_sweep_4_names_each_priority_city() -> None:
    national = make_slices(DiscoveryParams(cities=["Australia"]), RULES, 4)[0]
    assert sweep_places(RULES, national) == ["Melbourne", "Adelaide", "Perth"]


# --- Sweeps 5 to 8 (PLAN-V36 choice 8) ------------------------------------------------------------


def test_sweep_5_searches_each_priority_sector_on_its_own() -> None:
    fifth = make_slices(DiscoveryParams(triggers=["capital_raise"]), RULES, 5)[0]
    searches = sweep_searches(RULES, fifth, VALUES)
    wording = RULES.queries.sweeps
    assert len(searches) == len(wording.each_sector) * len(wording.sectors)
    assert searches[0] == (
        "Melbourne energy and renewables company capital raising or placement to fund growth 2026"
    )
    assert any(" defence company " in search for search in searches)


def test_sweep_6_searches_each_place_on_its_own() -> None:
    whole = make_slices(DiscoveryParams(triggers=["restructure"]), RULES, 6)[0]
    assert each_place(RULES, whole) == [
        "Melbourne CBD",
        "Docklands",
        "Southbank",
        "St Kilda Road",
        "Richmond",
        "Cremorne",
        "Collingwood",
        "South Melbourne",
    ]
    searches = sweep_searches(RULES, whole, VALUES)
    assert searches[:2] == [
        "Melbourne CBD company restructure 2026",
        "Docklands company restructure 2026",
    ]
    cbd = make_slices(DiscoveryParams(area={"Melbourne": "cbd"}), RULES, 6)[0]
    assert each_place(RULES, cbd) == ["Melbourne CBD", "Docklands", "Southbank"]


def test_the_national_sweep_6_names_the_cities_outside_the_priority_group() -> None:
    national = make_slices(DiscoveryParams(cities=["Australia"]), RULES, 6)[0]
    places = each_place(RULES, national)
    assert places[:2] == ["Sydney", "Brisbane"]
    assert len(places) == PLACES_MAX
    assert not {"Melbourne", "Adelaide", "Perth"} & set(places)


def test_sweep_7_searches_each_industry_and_sweep_8_the_press_releases() -> None:
    seventh, eighth = (
        make_slices(DiscoveryParams(triggers=["fast_growth"]), RULES, sweep)[0] for sweep in (7, 8)
    )
    industries = sweep_searches(RULES, seventh, VALUES)
    assert len(industries) == len(RULES.queries.industries.top)
    assert industries[0] == "Melbourne energy transition company expansion and hiring 2026"
    press = sweep_searches(RULES, eighth, VALUES)
    assert press == [
        "Melbourne company media release expansion and hiring 2026",
        "Melbourne business news company announces expansion and hiring November 2026",
    ]


def test_the_size_check_counts_sweep_1_only() -> None:
    """A later sweep runs only while discovery's money lasts (PLAN-V21 T1-4), so the check at the
    start counts the first sweep's searches alone."""
    params = DiscoveryParams()  # 8 searches in each sweep
    check_discovery_size(params, settings(), make_caps(settings()))  # 8 x US$0.60 fits US$8.00
