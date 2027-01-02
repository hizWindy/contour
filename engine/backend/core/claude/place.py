"""Where a web search says it is (PLAN-V34 T2-1, choice 14).

Anthropic's web search tool takes `user_location`, so its results lean to that place: Australian
pages first, and a city's own news. Every web search says it is in Australia (`country` AU). A
request about one of the eight capital cities also says the city, its state and its time zone.
Anything else sends the country only: the national run's "Australia", a regional city like Geelong,
a suburb someone typed, or no place at all.

The values come from this table only, never from text a person or a web page wrote. Anthropic
refuses a request (a 400) whose country or time zone it doesn't know, and since PLAN-V20 a refusal
stops the whole run. The web fetch tool takes no location (`core/claude/client.py`). Free: the
location changes no price.
"""

from dataclasses import dataclass
from typing import Final

COUNTRY: Final = "AU"  # two capital letters (ISO 3166-1), as the tool wants


@dataclass(frozen=True)
class City:
    """A capital city as the web search tool gets it."""

    name: str
    region: str  # its state or territory, in full
    timezone: str  # its IANA time zone


CITIES: Final[tuple[City, ...]] = (
    City("Melbourne", "Victoria", "Australia/Melbourne"),
    City("Sydney", "New South Wales", "Australia/Sydney"),
    City("Brisbane", "Queensland", "Australia/Brisbane"),
    City("Perth", "Western Australia", "Australia/Perth"),
    City("Adelaide", "South Australia", "Australia/Adelaide"),
    City("Canberra", "Australian Capital Territory", "Australia/Sydney"),
    City("Hobart", "Tasmania", "Australia/Hobart"),
    City("Darwin", "Northern Territory", "Australia/Darwin"),
)
_BY_NAME: Final[dict[str, City]] = {city.name.casefold(): city for city in CITIES}
# A company's state, as our HubSpot copy has it, and its capital (PLAN-V41 T3-1): what the time is
# there, when its city isn't one of the eight.
CAPITALS: Final[dict[str, str]] = {
    "VIC": "Melbourne",
    "NSW": "Sydney",
    "QLD": "Brisbane",
    "WA": "Perth",
    "SA": "Adelaide",
    "ACT": "Canberra",
    "TAS": "Hobart",
    "NT": "Darwin",
}


def city_for(place: str | None) -> City | None:
    """The capital city `place` names, in any case and spacing, or None for any other place."""
    if not place:
        return None
    return _BY_NAME.get(" ".join(place.split()).casefold())


def capital_near(city: str | None, state: str | None) -> City | None:
    """The capital whose clock a place goes by: its own city if it's one, else its state's. "Jo's
    office in Geelong, VIC" goes by Melbourne's. None: we know neither."""
    return city_for(city) or city_for(CAPITALS.get((state or "").strip().upper()))


def user_location(place: str | None) -> dict[str, str]:
    """The web search tool's `user_location` for a request about `place`: Australia, with a
    capital city's name, state and time zone when `place` is one. Like
    `{"type": "approximate", "city": "Perth", "region": "Western Australia", "country": "AU",
    "timezone": "Australia/Perth"}`, or `{"type": "approximate", "country": "AU"}`."""
    city = city_for(place)
    if city is None:
        return {"type": "approximate", "country": COUNTRY}
    return {
        "type": "approximate",
        "city": city.name,
        "region": city.region,
        "country": COUNTRY,
        "timezone": city.timezone,
    }
