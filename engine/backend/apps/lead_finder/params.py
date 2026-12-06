"""What a person can ask a Lead Finder run to do (the `params` of `POST /runs`).

One model for each mode, built from shared parts, and `LeadFinderRunParams` which holds every
part with its default (the Start page shows these defaults). All of them refuse unknown keys,
so a typo is a 422 instead of being ignored.

The checks here need only the rules files, never the settings or the database:
- cities and triggers must exist in the rules, once each;
- `area` keys must be cities of the run (spelled like the rules, the same as `cities`). The check
  is a validator on `area` itself, so the 422 names `body.params.area`;
- `companies` belongs to the `company` mode only, 1 to 25 names, each name passing the
  sanitiser (a bad name is a 422 that names the field, never a crash);
- caps are above zero. They can only LOWER the settings. `runs.caps_override` hands them to
  `make_caps` (core/runs/types.py), which ignores a value above the settings' limit. The
  estimate shows the cap that really applies;
- `sources` names the web, Property Daily or Arealytics, each once. Whether a tool is ready needs
  the settings, so `run_sources.check_sources` checks that when the run starts (PLAN-V16 T1-8).
"""

import re
from decimal import Decimal
from typing import Literal
from urllib.parse import urlsplit

from pydantic import ConfigDict, Field, ValidationInfo, field_validator
from pydantic_core import PydanticCustomError

from apps.lead_finder.context import Focus
from apps.lead_finder.rules import INDUSTRIES_MAX, industry_name_key, load_rules
from apps.lead_finder.sanitize import clean_city, clean_company_name, clean_domain, normalize
from core.api.models import OutModel, no_default_in_types, optional_in_types
from core.hubspot.matching import clean_name

AreaId = Literal["cbd", "inner", "all"]  # the part of a city to look in; "all" is the whole city
# How far back a discovery run looks. The Start page offers 7, 30, 90 and 180 days, with 90 first
# (`options.py`, PLAN-V21 T1-2, TBC with Levi: his notes count a sign for 18 months, and the score
# gives older news fewer points). 14 is for a schedule that runs every 2 weeks (PLAN-V6 D2). An
# automatic run decides its own when it starts (PLAN-V29 T2-1, `jobs.look_back_days`): the rules'
# `automatic_look_back`, 180 days on a place's first run in 60 days, then 30. The same days as
# `rules.LookBackDays` (a test keeps them the same).
SinceDays = Literal[7, 14, 30, 90, 180]
SINCE_DAYS_DEFAULT: SinceDays = 90  # a run a person starts (PLAN-V21 choice 5)
SINCE_DAYS_CHOICES = (7, 30, 90, 180)  # what Start offers
# Where discovery looks for companies (PLAN-V16 T1-8, the contract part 2)
RunSource = Literal["web", "property_daily", "arealytics"]
RUN_SOURCES: tuple[RunSource, ...] = ("web", "property_daily", "arealytics")
COMPANIES_MIN = 1
COMPANIES_MAX = 25
# The most places one run may name. The rules list 20, so this only stops a long list of repeats;
# how many slices fit is checked by `steps/plan.check_discovery_size`.
CITIES_MAX = 24
# The most signs one run may name. The rules have 18 that a search can look for (PLAN-V16 T1-4)
TRIGGERS_MAX = 24
WATCHLIST_LIMIT_MAX = 200
WATCHLIST_INDUSTRIES_MAX = 20  # a lease and tenure run's industries (PLAN-V11 C2)
# How many companies a discovery run tries to research (PLAN-V21 T1-4). The top is the highest
# company limit (`RunCapsIn.max_companies`); the run's own limit is checked when it starts.
TARGET_MIN = 5
TARGET_MAX = 100
INDUSTRY_MAX_CHARS = 120
PLACE_MAX_CHARS = 60
NAME_MESSAGE = (
    "Use 2 to 80 characters and at most 8 words: letters, digits, spaces and & ' . , - ( ) /"
)
_PLACE_CHARS = re.compile(r"[^\W\d_](?:[^\W\d_]|[ '\u2019.,-])*")


def known_cities() -> list[str]:
    """Every place the rules know, the priority group first (`criteria.cities.groups`). The
    national choice is not one of them: see `national_name`."""
    return load_rules().criteria.cities.every


def national_name() -> str:
    """The name of the run choice that searches all of Australia at once ("Australia")."""
    return load_rules().criteria.cities.national


def known_trigger_ids() -> list[str]:
    """The signs a run may search for. The rivals' sign and the old office's are not: they have
    no search."""
    return [trigger.id for trigger in load_rules().criteria.searchable_triggers]


def default_cities() -> list[str]:
    """The first priority city (Melbourne). Runs go one city at a time since PLAN-V9 C4 (one
    schedule for each city), and the 8 main signs in all 3 priority cities would make 24 searches,
    more than the default limits allow (13). Every other place, and all of Australia, are a
    person's choice."""
    return load_rules().criteria.cities.groups["priority"][:1]


def default_triggers() -> list[str]:
    """The main triggers a search can look for. The old office's sign is main but has no search:
    the code adds it from the office dates (PLAN-V11 C1)."""
    criteria = load_rules().criteria
    searchable = {trigger.id for trigger in criteria.searchable_triggers}
    return [trigger.id for trigger in criteria.triggers.main if trigger.id in searchable]


# --- Typed values: a person typed them, so a bad one is an error and never repaired --------


def clean_typed_city(value: str | None) -> str | None:
    """A place name a person typed: the rules' spelling of a known city, else plain place text.

    Only letters, spaces and ' . , - are allowed, at most 60 characters. Anything else is an
    error: the text goes into prompts and onto pages.
    """
    if value is None:
        return None
    text = normalize(value)
    if not text:
        return None
    known = clean_city(text, known_cities())
    if known is not None:
        return known
    if len(text) > PLACE_MAX_CHARS or not _PLACE_CHARS.fullmatch(text):
        raise PydanticCustomError(
            "city",
            "Use a city name: letters, spaces and ' . , - only, at most 60 characters",
        )
    return text


def clean_typed_domain(value: str | None) -> str | None:
    """A website a person typed, as a bare domain like acme.com.au. A full address is cut to
    its host. Anything that is not a plain domain is an error."""
    if value is None:
        return None
    text = value.strip()
    if not text:
        return None
    if re.match(r"https?://", text, re.IGNORECASE):
        try:
            text = urlsplit(text).hostname or ""
        except ValueError:
            text = ""
    domain = clean_domain(text)
    if domain is None:
        raise PydanticCustomError(
            "website", "Use the company's domain, like acme.com.au (no path, no spaces)"
        )
    return domain


# --- Parts ---------------------------------------------------------------------------------


class Strict(OutModel):
    model_config = ConfigDict(extra="forbid")


class RunCapsIn(Strict):
    """Lower limits for one run. Missing means the settings' limits."""

    run_cap_usd: Decimal | None = Field(
        None,
        gt=0,
        le=1000,
        max_digits=7,
        decimal_places=2,
        description="The most this run may spend, in US dollars. It can only lower the setting.",
    )
    max_companies: int | None = Field(
        None,
        gt=0,
        le=100,
        description="The most companies to research. It can only lower the setting.",
    )


class CompanyIn(Strict):
    """A company a person names."""

    name: str = Field(max_length=300, examples=["Culture Amp"])
    city: str | None = Field(None, max_length=120, examples=["Melbourne"])
    website: str | None = Field(None, max_length=300, examples=["cultureamp.com"])

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        cleaned = clean_company_name(value)
        if cleaned is None:
            raise PydanticCustomError("company_name", NAME_MESSAGE)
        return cleaned

    @field_validator("city")
    @classmethod
    def _city(cls, value: str | None) -> str | None:
        return clean_typed_city(value)

    @field_validator("website")
    @classmethod
    def _website(cls, value: str | None) -> str | None:
        return clean_typed_domain(value)


def watchlist_cities() -> list[str]:
    """The cities the watchlist counts staff in (`count_cities` in watchlist.yaml)."""
    return list(load_rules().watchlist.count_cities)


class WatchlistOptions(Strict):
    """Which HubSpot companies the watchlist run researches, and what it asks first."""

    include_unlikely: bool = Field(
        True, description="Include companies in industries that rarely work in an office"
    )
    include_director: bool = Field(
        False, description="Also research the Director review list (hospitals, law firms...)"
    )
    limit: int | None = Field(
        None,
        ge=1,
        le=WATCHLIST_LIMIT_MAX,
        description="Research only the first N. Missing: as many as the run limits allow.",
    )
    focus: Focus = Field(
        "growth",
        description=(
            "growth: today's research, signs of growth and change. tenure: the lease and tenure "
            "run (Old offices on the Start page, PLAN-V11 C2). It asks the office questions first "
            "(the address, since when, any move or fitout since), and takes the most staff first."
        ),
    )
    city: str | None = Field(
        None,
        max_length=PLACE_MAX_CHARS,
        description=(
            "Only the companies whose biggest office is in this city: one of the watchlist's "
            "cities (Melbourne, Adelaide, Perth, Sydney, Brisbane). Missing: every city."
        ),
        examples=["Adelaide"],
    )
    industries: list[str] = Field(
        default_factory=list,
        max_length=WATCHLIST_INDUSTRIES_MAX,
        description=(
            "Only the companies in these HubSpot industries, as HubSpot names them. Case, "
            "punctuation, '&' and 'and' don't matter. Empty: every industry."
        ),
        examples=[["Information Technology & Services"]],
    )

    @field_validator("city")
    @classmethod
    def _city(cls, value: str | None) -> str | None:
        if value is None:
            return None
        known = watchlist_cities()
        match = clean_city(value, known)
        if match is None:
            raise PydanticCustomError(
                "city",
                "Unknown city {city}. Choose from: {known}",
                {"city": value[:60], "known": ", ".join(known)},
            )
        return match

    @field_validator("industries")
    @classmethod
    def _industries(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        seen: set[str] = set()
        for name in value:
            text = " ".join(name.split())
            key = industry_name_key(text)
            if not key or len(text) > INDUSTRY_MAX_CHARS:
                raise PydanticCustomError(
                    "industry", "Each industry needs 1 to {most} characters", {"most": 120}
                )
            if key in seen:
                raise PydanticCustomError(
                    "industry", "List each industry once ({name} is there twice)", {"name": text}
                )
            seen.add(key)
            cleaned.append(text)
        return cleaned


class _Caps(Strict):
    caps: RunCapsIn = Field(
        default_factory=RunCapsIn,
        description="Used by every mode (discovery, watchlist, company, testset). Lower limits.",
    )


class _Discovery(Strict):
    cities: list[str] = Field(
        default_factory=default_cities,
        min_length=1,
        max_length=CITIES_MAX,
        description=(
            "Used by mode discovery only. Places to search, each once: any place in the rules "
            "(Melbourne, Adelaide, Perth, Sydney, Brisbane and the other cities and regional "
            'centres), or `["Australia"]` alone, which searches all of Australia at once: one '
            "search for each sign, and the research finds each company's city. The default is "
            "Melbourne."
        ),
        examples=[["Melbourne", "Adelaide"]],
    )
    area: dict[str, AreaId] = Field(
        default_factory=dict,
        max_length=8,
        description=(
            "Used by mode discovery only. Narrow a city to its CBD or inner suburbs. "
            "A city not listed uses all. Each key must be one of `cities`."
        ),
        examples=[{"Melbourne": "cbd"}],
    )
    triggers: list[str] = Field(
        default_factory=default_triggers,
        min_length=1,
        max_length=TRIGGERS_MAX,
        description=(
            "Used by mode discovery only. Trigger ids to look for, each once. "
            "The default is the main triggers."
        ),
    )
    since_days: SinceDays = Field(
        SINCE_DAYS_DEFAULT,
        description=(
            "Used by mode discovery only. Only events from the last 7, 14, 30, 90 or 180 days. "
            "The Start page offers 7, 30, 90 and 180 (6 months), with 90 first. An automatic run "
            "decides its own when it starts, whatever its schedule saved: 180 days on a place's "
            "first run in 60 days, then 30 (the rules' `automatic_look_back`, PLAN-V29 T2-1)."
        ),
    )
    industries: list[str] = Field(
        default_factory=list,
        max_length=INDUSTRIES_MAX,
        description=(
            "Used by mode discovery only (PLAN-V29 T2-2). The industries to search, by id "
            "(`industries` in the run options), each once: Levi's top 5, then 10 more, best first "
            "(PLAN-V34 T2-3), so 15 at most. Each makes one more discovery request "
            "in each place: its companies hiring the roles it hires when it grows. Empty or left "
            "out: none. An automatic run searches all of them, whatever its schedule saved. When "
            "they don't all fit the run's search cap, the run keeps the first ones in the rules' "
            "order, and its feed says which it left out."
        ),
        examples=[["energy_transition", "defence"]],
        json_schema_extra=no_default_in_types,  # the Start page may leave it out (PLAN-V29 T2-2)
    )
    sources: list[RunSource] | None = Field(
        None,
        min_length=1,
        max_length=len(RUN_SOURCES),
        description=(
            "Used by mode discovery only. Where discovery looks for companies: `web`, "
            "`property_daily` and `arealytics`, each once. Left out, every source that is ready "
            "(see `sources` in the run options). A tool that isn't ready is a 422 "
            "`source_not_ready`. Without `web`, the run makes no web searches for companies: they "
            "come from the tools' new items, free. The research of each company still uses every "
            "tool that is switched on (PLAN-V16 T1-8)."
        ),
        examples=[["web", "property_daily"]],
    )
    goal_leads: int | None = Field(
        None,
        description=(
            "Used by mode discovery only, and no longer used (PLAN-V20). It is still accepted so a "
            "page that was open before the change can start a run, and then ignored: no run "
            "stops for a goal of good leads. A run researches every company it chooses, up to "
            "its company limit and its money limits."
        ),
        examples=[20],
    )
    target_companies: int | None = Field(
        None,
        ge=TARGET_MIN,
        le=TARGET_MAX,
        description=(
            "Used by mode discovery only (PLAN-V21 T1-4). How many companies the run tries to "
            "research, from 5 to the run's company limit. A run with fewer searches again in a new "
            "way (a sweep), while discovery's money lasts. It is not a goal of good leads and "
            "never ends a run early. Left out: `target_companies.default` in the run options."
        ),
        examples=[50],
    )
    top_up: bool = Field(
        False,
        description=(
            "Used by mode discovery only, and no longer used (PLAN-V27 choice 5): a short run is "
            "not topped up from the HubSpot watchlist any more. It is still accepted so a saved "
            "run or schedule still loads."
        ),
    )

    @field_validator("cities")
    @classmethod
    def _cities(cls, value: list[str]) -> list[str]:
        national = national_name()
        known = [national, *known_cities()]
        cleaned: list[str] = []
        for city in value:
            match = clean_city(city, known)
            if match is None:
                raise PydanticCustomError(
                    "city",
                    "Unknown city {city}. Choose from: {known}",
                    {"city": city[:60], "known": ", ".join(known)},
                )
            if match in cleaned:
                raise PydanticCustomError(
                    "city", "List each city once ({city} is there twice)", {"city": match}
                )
            cleaned.append(match)
        if national in cleaned and len(cleaned) > 1:
            raise PydanticCustomError(
                "city",
                "{national} is a search of its own. Choose it alone, or choose places",
                {"national": national},
            )
        return cleaned

    @field_validator("industries")
    @classmethod
    def _industries(cls, value: list[str]) -> list[str]:
        """Known ids, each once, put in the rules' order: the order a run keeps them in."""
        known = load_rules().queries.industries.ids
        for industry in value:
            if industry not in known:
                raise PydanticCustomError(
                    "industry",
                    "Unknown industry {industry}. Choose from: {known}",
                    {"industry": industry[:60], "known": ", ".join(known)},
                )
        if len(set(value)) != len(value):
            raise PydanticCustomError("industry", "List each industry once")
        return [industry for industry in known if industry in value]

    @field_validator("sources")
    @classmethod
    def _sources(cls, value: list[RunSource] | None) -> list[RunSource] | None:
        if value is not None and len(set(value)) != len(value):
            raise PydanticCustomError("source", "List each source once")
        return value

    @field_validator("triggers")
    @classmethod
    def _triggers(cls, value: list[str]) -> list[str]:
        known = known_trigger_ids()
        for trigger in value:
            if trigger not in known:
                raise PydanticCustomError(
                    "trigger",
                    "Unknown trigger {trigger}. Choose from: {known}",
                    {"trigger": trigger[:60], "known": ", ".join(known)},
                )
        if len(set(value)) != len(value):
            raise PydanticCustomError("trigger", "List each trigger once")
        return value

    @field_validator("area")
    @classmethod
    def _area(cls, value: dict[str, AreaId], info: ValidationInfo) -> dict[str, AreaId]:
        """Each key is a city of the run, spelled like the rules (the same as `cities`).

        `cities` is checked first (it comes first in the model). When it failed there is no
        list to compare with, so only the spelling is checked and that error is not repeated.
        """
        chosen: list[str] | None = info.data.get("cities")
        known = known_cities()
        cleaned: dict[str, AreaId] = {}
        outside: list[str] = []
        for key, area in value.items():
            city = clean_city(key, known)
            if city is None or (chosen is not None and city not in chosen):
                outside.append(key)
            elif city in cleaned:
                raise PydanticCustomError(
                    "area", "List each city once in area ({city} is there twice)", {"city": city}
                )
            else:
                cleaned[city] = area
        if outside:
            raise PydanticCustomError(
                "area",
                "area names a city that isn't in cities: {cities}",
                {"cities": ", ".join(sorted(key[:60] for key in outside))},
            )
        return cleaned


def _unique_companies(companies: list[CompanyIn]) -> list[CompanyIn]:
    """Each company once. Two names that clean to the same text are the same company."""
    seen: set[str] = set()
    for company in companies:
        key = clean_name(company.name) or company.name.casefold()
        if key in seen:
            raise PydanticCustomError(
                "companies",
                "List each company once ({name} is there twice)",
                {"name": company.name},
            )
        seen.add(key)
    return companies


# --- One model for each mode ----------------------------------------------------------------


class DiscoveryParams(_Discovery, _Caps):
    """Mode `discovery`: search the web for companies with a sign of an office change."""


class WatchlistParams(_Caps):
    """Mode `watchlist`: research the companies on the HubSpot watchlist."""

    watchlist: WatchlistOptions = Field(default_factory=WatchlistOptions)


class CompanyParams(_Caps):
    """Mode `company`: research the companies a person names. Also used by a re-check."""

    companies: list[CompanyIn] = Field(
        min_length=COMPANIES_MIN,
        max_length=COMPANIES_MAX,
        description="1 to 25 companies, each once",
    )
    recheck: bool = Field(
        False, description="Search again even when memory is fresh. Used by Re-check."
    )
    from_assistant: bool = Field(
        False,
        description=(
            "The Assistant started it, for one company (PLAN-V27 choice 19): it runs in the "
            "background, behind people's own requests, with at most 2 Claude requests at once."
        ),
    )
    from_hubspot: bool = Field(
        False,
        description=(
            "The one company is a HubSpot company a person picked by name, in the Research tab "
            "or the Assistant (PLAN-V29 T3-5). Its research is marked as from HubSpot, so Signal "
            "Hire is told its name only while HubSpot names may go there. The name still goes "
            "to Claude, because the person asked for it (PLAN-V29 choice 17). It only ever "
            "makes a run more careful."
        ),
    )

    @field_validator("companies")
    @classmethod
    def _companies(cls, value: list[CompanyIn]) -> list[CompanyIn]:
        return _unique_companies(value)

    @field_validator("from_assistant")
    @classmethod
    def _one_company(cls, value: bool, info: ValidationInfo) -> bool:
        return _one_from_assistant(value, info)

    @field_validator("from_hubspot")
    @classmethod
    def _one_hubspot_company(cls, value: bool, info: ValidationInfo) -> bool:
        if value and len(info.data.get("companies") or []) > 1:
            raise PydanticCustomError(
                "from_hubspot", "A HubSpot company is researched one at a time"
            )
        return value


def _one_from_assistant(value: bool, info: ValidationInfo) -> bool:
    """The Assistant researches one company at a time."""
    if value and len(info.data.get("companies") or []) > 1:
        raise PydanticCustomError(
            "from_assistant", "The Assistant researches one company at a time"
        )
    return value


class TestsetParams(_Caps):
    """Mode `testset`: the test set's public companies. Nothing to choose except the caps."""

    __test__ = False  # not a pytest class


class LeadFinderRunParams(_Discovery, _Caps):
    """Every part with its default. The Start page shows these as the starting values.

    A real run uses the model of its mode (above), which refuses the parts it doesn't use. So
    send only the parts of your mode: `cities`, `area`, `triggers`, `since_days`, `industries`,
    `sources`, `target_companies`, `top_up` and `goal_leads` for discovery, `watchlist` for
    watchlist, `companies`, `recheck` and `from_assistant` for company, and `caps` for every mode
    (testset has nothing else).
    """

    # The API always sends `industries` (PLAN-V29 T2-2). Out of `required` in the website's types
    # only, so the Start page's test options made before it still type-check.
    model_config = ConfigDict(json_schema_extra=optional_in_types("industries"))

    watchlist: WatchlistOptions = Field(
        default_factory=WatchlistOptions,
        description="Used by mode watchlist only. Which HubSpot companies to research.",
    )
    companies: list[CompanyIn] = Field(
        default_factory=list,
        max_length=COMPANIES_MAX,
        description="Used by mode company only: 1 to 25 companies",
    )
    recheck: bool = Field(
        False,
        description=(
            "Used by mode company only. Search again even when memory is fresh. Re-check sets it."
        ),
    )
    from_assistant: bool = Field(
        False,
        description=(
            "Used by mode company only. The Assistant started it, for one company (PLAN-V27 "
            "choice 19): it runs in the background, with at most 2 Claude requests at once."
        ),
    )

    @field_validator("companies")
    @classmethod
    def _companies(cls, value: list[CompanyIn]) -> list[CompanyIn]:
        return _unique_companies(value)

    @field_validator("from_assistant")
    @classmethod
    def _one_company(cls, value: bool, info: ValidationInfo) -> bool:
        return _one_from_assistant(value, info)
