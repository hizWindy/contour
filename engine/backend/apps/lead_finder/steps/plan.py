"""Plan a discovery run: its slices, the watchlist batches and the size check. Pure code.

A slice is one trigger in one city. A discovery run makes one Claude request for each slice
(`steps/discover.py`). The plan needs only the run's params and the rules: no settings, no
database, no Claude. So it is quick to test, and the same params always give the same slices in
the same order (cities first, in the order the person gave them, then triggers).

`check_discovery_size` is the `RunKind.check` function for the discovery mode. It refuses a run
whose slices, each held at the slice reserve, would not fit in the share of the run cap that
discovery may use (422 `discovery_too_large`). It counts sweep 1 only: a later sweep runs only while
discovery's money lasts (PLAN-V21 T1-4).

**Sweeps** (PLAN-V21 T1-3, PLAN-V36 choice 8). A run a person starts may search its signs up to
eight times, each time in a new way, while it has fewer new companies than its target: the signs'
own searches (sweep 1), Levi's source groups for them (2), the signs by sector group (3), by area
(4), by each sector (5), by each place (6), by industry (7) and in press releases (8).
`make_slices(params, rules, sweep)` gives one slice for each city and sign in every sweep; the
sweep only changes the searches its request suggests (`sweep_searches`).

**Industries** (PLAN-V29 T2-2, choice 12, TBC with Levi, L4). Each industry a run picks
(`params.industries`: Levi's top 5, then ten more since PLAN-V34 T2-3) is one more slice in each
place, in sweep 1 only: its companies hiring the roles it hires when it grows (queries.yaml
`industries`). The run's search cap still holds: when the industries don't all fit it,
`within_search_cap` keeps the first ones in the rules' order and says which it left out. The signs
always come first.
"""

import re
import uuid
from collections.abc import Sequence
from decimal import Decimal

from pydantic import BaseModel, ConfigDict

from apps.lead_finder.params import AreaId, DiscoveryParams, LeadFinderRunParams
from apps.lead_finder.rules import SWEEP_IDS, LeadFinderRules, SweepId, load_rules
from core.api.errors import Problem
from core.config import Settings
from core.runs.schemas import RunCaps

WATCHLIST_BATCH_SIZE = 20  # companies in one batch of the watchlist (TBC with Levi)
AREA_WORDS: dict[AreaId, str] = {"cbd": "CBD", "inner": "inner suburbs", "all": "whole city"}
SWEEPS_MAX = len(SWEEP_IDS)  # 8: the signs, the source groups, by sector, by area, then PLAN-V36's
PLACES_MAX = 8  # sweep 6 for all of Australia: the most cities, one search each


class Slice(BaseModel):
    """One trigger in one city: the unit of discovery. JSON-simple, so it can sit in the graph
    state and travel as a `Send` payload (`slice.model_dump()` and `Slice.model_validate(d)`)."""

    model_config = ConfigDict(frozen=True)

    id: str  # like "melbourne:lease_ending". Once in a run, and the same on a resume.
    trigger_id: str
    city: str
    area: AreaId
    label: str  # for people, like "Melbourne (CBD): lease ending"
    # PLAN-V21 T1-3: which sweep it is in, 1 to 8. Sweeps 2 to 8 add ":sweep<n>" to the id and the
    # sweep's words to the label, like "Melbourne: lease ending (by area)".
    sweep: int = 1
    # PLAN-V29 T2-2: one of Levi's top industries, by id, for an industry's slice: its companies
    # hiring the roles it hires when it grows. None for a sign's slice.
    industry: str | None = None

    @property
    def sweep_id(self) -> SweepId:
        return SWEEP_IDS[self.sweep - 1]


def place_slug(text: str) -> str:
    """A place as a slice id starts with it: "gold-coast" for Gold Coast."""
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def _place(city: str, area: AreaId) -> str:
    return city if area == "all" else f"{city} ({AREA_WORDS[area]})"


def _label(city: str, area: AreaId, trigger_id: str) -> str:
    return f"{_place(city, area)}: {trigger_id.replace('_', ' ')}"


def sweep_label(rules: LeadFinderRules, sweep: int) -> str:
    """A sweep in plain words, from queries.yaml (`sweeps.labels`), like "By area"."""
    sweep_id = SWEEP_IDS[sweep - 1]
    return rules.queries.sweeps.labels.get(sweep_id) or sweep_id.capitalize()


def sweeps_for(most: int) -> int:
    """How many sweeps a run may make: `most` (the setting), from 1 to 8."""
    return max(1, min(most, SWEEPS_MAX))


def is_national(params: DiscoveryParams | LeadFinderRunParams, rules: LeadFinderRules) -> bool:
    """True for the all-of-Australia choice (PLAN-V16 T1-2): `cities` is the national name alone."""
    return rules.criteria.cities.national in params.cities


def run_cities(params: DiscoveryParams | LeadFinderRunParams, rules: LeadFinderRules) -> list[str]:
    """The places a run's companies may be in. The cities it names, or every place the rules list
    for the national search (the research then finds each company's city)."""
    if is_national(params, rules):
        return rules.criteria.cities.every
    return list(params.cities)


def web_picked(params: DiscoveryParams | LeadFinderRunParams) -> bool:
    """True when discovery searches the web (PLAN-V16 T1-8): `sources` is left out, or names it."""
    return params.sources is None or "web" in params.sources


def make_slices(
    params: DiscoveryParams | LeadFinderRunParams, rules: LeadFinderRules, sweep: int = 1
) -> list[Slice]:
    """Cities x triggers, city by city, for one sweep (1 to 8, PLAN-V21 T1-3). `params.area`
    narrows a city's focus (see `focus_places`); a city it doesn't list is searched whole. A run
    whose `sources` leave out the web has no slices: its companies come from the property tools'
    feed (`run_sources.py`). Every sweep has the same cities and signs: only its searches differ.

    The national choice (`cities: ["Australia"]`, PLAN-V16 T1-2) is one slice for each sign, not
    one for each city: 20 places x 6 signs would be 120 searches. Its searches say "Australia" in
    place of the city, and the answer form asks Claude which city each company's office is in.

    The params are already checked, so a city or trigger the rules don't know is a bug in the
    caller and raises ValueError.
    """
    if not 1 <= sweep <= SWEEPS_MAX:
        raise ValueError(f"A run has sweeps 1 to {SWEEPS_MAX}, not {sweep}")
    known_triggers = {item.id for item in rules.criteria.triggers.every}
    industries = rules.queries.industries
    national = rules.criteria.cities.national
    slices: list[Slice] = []
    if not web_picked(params):
        return slices
    words = "" if sweep == 1 else f" ({sweep_label(rules, sweep).lower()})"
    suffix = "" if sweep == 1 else f":sweep{sweep}"
    for city in params.cities:
        if city != national and city not in rules.queries.areas:
            raise ValueError(f"The rules have no areas for the city {city!r}")
        area: AreaId = "all" if city == national else params.area.get(city, "all")
        for trigger_id in params.triggers:
            if trigger_id not in known_triggers:
                raise ValueError(f"The rules have no trigger {trigger_id!r}")
            slices.append(
                Slice(
                    id=f"{place_slug(city)}:{trigger_id}{suffix}",
                    trigger_id=trigger_id,
                    city=city,
                    area=area,
                    label=_label(city, area, trigger_id) + words,
                    sweep=sweep,
                )
            )
        if sweep > 1:
            continue  # an industry's searches are its own: they have no other way (PLAN-V29 T2-2)
        for industry_id in params.industries:
            industry = industries.get(industry_id)
            if industry is None:
                raise ValueError(f"The rules have no industry {industry_id!r}")
            slices.append(
                Slice(
                    id=f"{place_slug(city)}:industry:{industry_id}",
                    trigger_id=industries.sign,
                    city=city,
                    area=area,
                    label=f"{_place(city, area)}: {industry.label.lower()} (industry)",
                    industry=industry_id,
                )
            )
    return slices


def _industries_that_fit(
    params: DiscoveryParams | LeadFinderRunParams,
    settings: Settings,
    caps: RunCaps,
    rules: LeadFinderRules,
) -> tuple[list[str], list[str]]:
    """The run's industries that fit its search cap, and the ones left out (`within_search_cap`)."""
    if not params.industries or not web_picked(params):
        return list(params.industries), []
    reserve = settings.slice_reserve_usd
    room = int(caps.discovery_cap_usd // reserve) if reserve > 0 else 0
    signs = len(make_slices(params.model_copy(update={"industries": []}), rules))
    fit = max(0, (room - signs) // len(params.cities))
    return params.industries[:fit], params.industries[fit:]


def within_search_cap[Params: (DiscoveryParams, LeadFinderRunParams)](
    params: Params, settings: Settings, caps: RunCaps, rules: LeadFinderRules
) -> tuple[Params, list[str]]:
    """The run's params with the industries that fit its search cap, and the ones left out, in
    order (PLAN-V29 T2-2). The cap is the size check's: every slice of sweep 1 held at
    `slice_reserve_usd` within discovery's share of the run cap. The signs always come first, and
    the industries are kept in the rules' order, so the last ones go first. Each costs one slice
    in each place. When the signs alone don't fit, every industry is left out, and the size check
    refuses the run as before. Pure."""
    kept, left_out = _industries_that_fit(params, settings, caps, rules)
    if not left_out:
        return params, []
    return params.model_copy(update={"industries": kept}), left_out


def left_out_words(left_out: Sequence[str], asked: int, rules: LeadFinderRules) -> str:
    """The run feed's line for the industries the search cap left out (PLAN-V29 T2-2), like "Left
    out 2 of the run's 5 industries, to stay within its search cap: Defence; Critical minerals.".
    Semicolons part them, because a label can hold "and" ("Engineering and technical services")."""
    industries = rules.queries.industries
    labels = [found.label if (found := industries.get(i)) else i for i in left_out]
    names = "; ".join(labels)
    return (
        f"Left out {len(left_out)} of the run's {asked} industries, to stay within its search "
        f"cap: {names}."
    )


def slice_job_id(run_id: uuid.UUID, slice_: Slice) -> uuid.UUID:
    """The `job_id` of a slice in the search log: the same slice of the same run always gets
    the same id, so a resume logs under it again. `core.searches.job_id` is a UUID."""
    return job_id_of_slice(run_id, slice_.id)


def job_id_of_slice(run_id: uuid.UUID, slice_id: str) -> uuid.UUID:
    """`slice_job_id` from the slice's id alone, as the run's events keep it (the search report)."""
    return uuid.uuid5(run_id, f"slice:{slice_id}")


def focus_places(rules: LeadFinderRules, city: str, area: AreaId) -> list[str]:
    """The places discovery is told to focus on (queries.yaml `areas`).

    `cbd` and `inner` give that list. `all` gives both lists, CBD first. A city with no places
    for the area gives the city's own name, so the focus is never empty.
    """
    places = rules.queries.areas.get(city, {})
    cbd, inner = places.get("cbd", []), places.get("inner", [])
    chosen = cbd if area == "cbd" else inner if area == "inner" else [*cbd, *inner]
    return list(dict.fromkeys(chosen)) or [city]


def area_text(rules: LeadFinderRules, city: str, area: AreaId) -> str:
    """What `{area}` becomes in a search template: the city for `all`, else the places."""
    return city if area == "all" else ", ".join(focus_places(rules, city, area))


def sweep_places(rules: LeadFinderRules, slice_: Slice) -> list[str]:
    """What `{area}` becomes in sweep 4, one search each (PLAN-V21 T1-3): the CBD, then the inner
    suburbs, as the city's area allows. A part with no places is left out, and a city with none
    at all is searched by name. For all of Australia: each priority city by name."""
    if slice_.city == rules.criteria.cities.national:
        return list(rules.criteria.cities.groups["priority"])
    places = rules.queries.areas.get(slice_.city, {})
    parts: tuple[AreaId, ...] = ("cbd", "inner") if slice_.area == "all" else (slice_.area,)
    found = [", ".join(places[part]) for part in parts if part != "all" and places.get(part)]
    return found or [slice_.city]


def each_place(rules: LeadFinderRules, slice_: Slice) -> list[str]:
    """What `{area}` becomes in sweep 6, one search each (PLAN-V36 choice 8): each place of the
    city's area on its own, the CBD first. For all of Australia: each listed city outside the
    priority group, in the rules' order, at most `PLACES_MAX`."""
    cities = rules.criteria.cities
    if slice_.city == cities.national:
        priority = set(cities.groups.get("priority", []))
        return [city for city in cities.every if city not in priority][:PLACES_MAX]
    return focus_places(rules, slice_.city, slice_.area)


def sweep_searches(rules: LeadFinderRules, slice_: Slice, values: dict[str, object]) -> list[str]:
    """The searches a slice's request suggests, filled in (PLAN-V21 T1-3, PLAN-V36 choice 8):

    1. the sign's own searches (`discovery`);
    2. Levi's source groups for the sign, then the sign's own line in `sweeps.sources`;
    3. each sector group, through `sweeps.sectors`;
    4. each area, through `sweeps.areas`;
    5. each priority sector on its own (`sweeps.each_sector`), through `sweeps.sectors`;
    6. each place on its own, through `sweeps.places`;
    7. each industry a run may search, through `sweeps.industries`;
    8. press releases and news wires, through `sweeps.press`.

    `values` holds what every template may use ({city}, {area}, {year}, {month_year} and an empty
    {company}); this adds {sector} and {terms} where a sweep needs them. Nothing here comes from
    what a search found, so a page can't steer another search. An empty value, like {month_year}
    while month words are off (PLAN-V34 choice 16), leaves no gap: each search's spaces are tidied.
    """
    sign = slice_.trigger_id
    wording = rules.queries.sweeps
    if slice_.industry is not None:  # an industry's own searches (PLAN-V29 T2-2)
        industries = rules.queries.industries
        industry = industries.get(slice_.industry)
        if industry is None:
            return []
        filled = {**values, "industry": industry.words, "roles": industry.roles_text}
        return [_filled(template, filled) for template in industries.searches]
    if slice_.sweep == 1:
        return [_filled(template, values) for template in rules.queries.discovery[sign]]
    if slice_.sweep == 2:
        templates = [
            *(t for group in rules.queries.groups_for_sign(sign) for t in group.discovery),
            *wording.sources.get(sign, []),
        ]
        return [_filled(template, values) for template in templates]
    terms = wording.terms.get(sign) or sign.replace("_", " ")
    if slice_.sweep == 3:
        return [
            _filled(template, {**values, "sector": group.words, "terms": terms})
            for group in wording.sector_groups
            for template in wording.sectors
        ]
    if slice_.sweep == 4:
        return [
            _filled(template, {**values, "area": place, "terms": terms})
            for place in sweep_places(rules, slice_)
            for template in wording.areas
        ]
    if slice_.sweep == 5:
        return [
            _filled(template, {**values, "sector": words, "terms": terms})
            for words in wording.each_sector
            for template in wording.sectors
        ]
    if slice_.sweep == 6:
        return [
            _filled(template, {**values, "area": place, "terms": terms})
            for place in each_place(rules, slice_)
            for template in wording.places
        ]
    if slice_.sweep == 7:
        return [
            _filled(template, {**values, "industry": industry.words, "terms": terms})
            for industry in rules.queries.industries.top
            for template in wording.industries
        ]
    return [_filled(template, {**values, "terms": terms}) for template in wording.press]


def _filled(template: str, values: dict[str, object]) -> str:
    """One search, filled in, with single spaces and none at either end."""
    return " ".join(template.format(**values).split())


def watchlist_batches[T](items: Sequence[T], size: int = WATCHLIST_BATCH_SIZE) -> list[list[T]]:
    """The watchlist cut into batches of `size` (20), in the same order."""
    if size < 1:
        raise ValueError("A batch needs at least 1 item")
    return [list(items[start : start + size]) for start in range(0, len(items), size)]


# --- The size check -------------------------------------------------------------------------


def _usd(value: Decimal) -> str:
    return f"US${value:.2f}"


def discovery_reserve_usd(slices: int, settings: Settings) -> Decimal:
    """The money discovery could hold if every slice cost its full reserve."""
    return slices * settings.slice_reserve_usd


def check_discovery_size(
    params: DiscoveryParams | LeadFinderRunParams,
    settings: Settings,
    caps: RunCaps,
    rules: LeadFinderRules | None = None,
) -> None:
    """Raises a 422 `discovery_too_large` when the slices don't fit the discovery share.

    The rule: slices x `slice_reserve_usd` must not exceed `caps.discovery_cap_usd` (the share of
    the run cap that discovery may use). Pure: no await and no database, so the run manager and
    the estimate can both call it. It is the `check` of the discovery `RunKind`. The industries
    never make a run too big: the ones that don't fit are left out (`within_search_cap`).
    """
    rules = rules or load_rules()
    kept, _ = _industries_that_fit(params, settings, caps, rules)
    count = len(make_slices(params.model_copy(update={"industries": kept}), rules))
    reserve = settings.slice_reserve_usd
    needed = discovery_reserve_usd(count, settings)
    room = caps.discovery_cap_usd
    if needed <= room:
        return
    fit = int(room // reserve) if reserve > 0 else 0
    what = (
        f"At most {fit} fit. Choose fewer cities or triggers, or raise the run limit in Settings."
        if fit >= 1
        else "Not even one fits. Raise the run limit in Settings."
    )
    detail = (
        f"This run would make {count} discovery searches. Each can cost up to {_usd(reserve)}, "
        f"so up to {_usd(needed)} in all. Discovery may spend {_usd(room)} of the run's "
        f"{_usd(caps.run_cap_usd)} limit. {what}"
    )
    message = f"{count} searches is too many (the most that fit is {fit}). Choose fewer."
    raise Problem(
        422,
        "The run is too big",
        detail,
        code="discovery_too_large",
        errors=[
            {"field": "body.params.cities", "message": message},
            {"field": "body.params.triggers", "message": message},
        ],
    )
