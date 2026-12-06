"""What found each lead (PLAN-V34 T2-4, choice 19).

Each company a discovery run takes in keeps what found it (`FoundBy`), and its lead saves it in
`lead_finder.leads.found_by` (migration 0042):

- `source`: `web` for a discovery search, else what brought it in: a tool's feed
  (`property_daily`, `arealytics`), the newsletters (`newsletter`), Core Signal's trigger
  (`core_signal`) or the rivals of good leads (`rivals`);
- `sign`: the sign the search or the item was about, a trigger id like `fast_growth`;
- `industry`: the industry's id for an industry's search, else None;
- `place`: the search's place (a city, or "Australia" for the national run), else the company's
  city;
- `job_id`: the search log's job id of the search (`core.searches.job_id`), else None.

A company a person typed, the test set's and the watchlist's have none.

**When several found the same company, one wins** (`first_found_by`), so a good lead counts once
in the searches' report (`search_report.py`):

1. a tool's feed, the newsletters, Core Signal or the rivals first: they make no search, so a
   search gets the credit only for the companies it adds;
2. then the earliest sweep;
3. a sign's search before an industry's: an industry gets the credit only for what the signs'
   searches didn't find, which is what a search limit should weigh (PLAN-V34's risks);
4. then the source, the place, the sign and the slice, A to Z, so the answer never changes.

The run's feed says it in words (`found_by_words`), like "Energy transition, Perth".
"""

from collections.abc import Iterable, Mapping
from typing import Any, Final

from pydantic import BaseModel, ConfigDict, ValidationError

from apps.lead_finder.coresignal_trigger import TRIGGER_SLICE
from apps.lead_finder.rivals import RIVALS_SLICE
from apps.lead_finder.rules import LeadFinderRules
from apps.lead_finder.run_sources import FEED_SLICE
from apps.lead_finder.steps.discover import Found

WEB: Final = "web"
FEED_PREFIX: Final = FEED_SLICE.split("{", 1)[0]  # "feed:"
# What brought a company in, when no search did, for the run's feed and the report
SOURCE_WORDS: Final[dict[str, str]] = {
    "property_daily": "Property Daily",
    "arealytics": "Arealytics",
    "newsletter": "Newsletters",
    "core_signal": "Core Signal",
    "rivals": "A good lead's rival",
}
PROPER_WORDS: Final[dict[str, str]] = {"australia": "Australia", "ceo": "CEO"}


class FoundBy(BaseModel):
    """What found a company (the module text has each field)."""

    model_config = ConfigDict(frozen=True)

    source: str
    sign: str
    industry: str | None = None
    place: str | None = None
    job_id: str | None = None


def source_of(slice_id: str) -> str:
    """`web`, or the feed or tool a slice id names: "feed:property_daily" is `property_daily`."""
    if slice_id.startswith(FEED_PREFIX):
        return slice_id.removeprefix(FEED_PREFIX) or WEB
    if slice_id in (RIVALS_SLICE, TRIGGER_SLICE):
        return slice_id
    return WEB


def found_by_of(found: Found) -> FoundBy:
    web = source_of(found.slice_id) == WEB
    return FoundBy(
        source=source_of(found.slice_id),
        sign=found.trigger_id,
        industry=found.industry if web else None,
        place=(found.place if web else None) or found.city,
        job_id=found.job_id if web else None,
    )


def _first(found: Found) -> tuple[int, int, int, str, str, str, str]:
    """The order of the rule in the module text: the lowest wins."""
    source = source_of(found.slice_id)
    web = source == WEB
    return (
        1 if web else 0,
        found.sweep if web else 0,
        1 if web and found.industry else 0,
        source,
        (found.place if web else None) or found.city or "",
        found.trigger_id,
        found.slice_id,
    )


def first_found_by(group: Iterable[Found]) -> FoundBy | None:
    """What gets the credit for a company several found (the rule in the module text). None for
    an empty group."""
    best = min(group, key=_first, default=None)
    return found_by_of(best) if best is not None else None


def sign_words(sign_id: str) -> str:
    """A sign's id in a few words: "Fast growth" for `fast_growth`."""
    text = " ".join(PROPER_WORDS.get(word, word) for word in sign_id.split("_") if word)
    return text[:1].upper() + text[1:] if text else sign_id


def what_words(found_by: FoundBy, rules: LeadFinderRules) -> str:
    """The industry's label, the sign in words, or the feed or tool that brought it in."""
    if found_by.source != WEB:
        return SOURCE_WORDS.get(found_by.source) or sign_words(found_by.source)
    if found_by.industry:
        industry = rules.queries.industries.get(found_by.industry)
        return industry.label if industry is not None else sign_words(found_by.industry)
    return sign_words(found_by.sign)


def found_by_words(value: FoundBy | Mapping[str, Any] | None, rules: LeadFinderRules) -> str | None:
    """What found a company, for the run's feed: "Energy transition, Perth", "Fast growth,
    Australia" or "Property Daily, Melbourne". None when nothing found it (a typed company, the
    watchlist) or what it holds can't be read."""
    if value is None:
        return None
    try:
        found_by = value if isinstance(value, FoundBy) else FoundBy.model_validate(value)
    except ValidationError:
        return None
    what = what_words(found_by, rules)
    return f"{what}, {found_by.place}" if found_by.place else what
