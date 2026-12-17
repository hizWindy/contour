"""The Lead Finder's answer to `AppSpec.news_search` (core/news_search.py, PLAN-V38 T6-4): how to
search one company's news, for the Strategy meeting's weekly news that matters, which may not
import this project.

It reads the rules already loaded (`rules/queries.yaml` and `criteria.yaml`), as a company's
research does, and changes none of them:

- **The searches** are a company's own: its office (`company.property`), then the source groups of
  the five kinds of news that matter (leases and moves, hiring, funding and a new leader), each
  filled in as the research fills them (`research._angle_prompt`). Two of each, no repeats.
- **The blocked sites** are `criteria.source_domains.blocked`: Claude's web tools never read them.
- **A page's site** is its host, like "afr.com". A page on a blocked site gives None (`is_blocked`,
  the property tools' sites included), and so does text that isn't a web address: it is thrown out.

Free and quick: no Claude, no database and no website.
"""

from datetime import date
from typing import Final

from apps.lead_finder.rules import load_rules
from apps.lead_finder.sources import host_of, is_blocked
from core.news_search import NewsPlan, NewsSearch

# The source groups of the five kinds of news that matter, in this order (rules/queries.yaml).
NEWS_GROUPS: Final = ("leases_and_tenure", "hiring", "funding", "leadership")
EACH: Final = 2  # searches from each part: enough to start with, as the web search is capped
COUNTRY: Final = "Australia"  # a company with no city is searched in Australia, as discovery is


def plan(company: str, city: str | None, today: date) -> NewsPlan:
    """The searches to start with for one company's news, and the sites never read."""
    rules = load_rules()
    queries = rules.queries
    place = city or COUNTRY
    values = {
        "company": company,
        "city": place,
        "area": place,
        "year": today.year,
        "month_year": queries.month_year(today),
    }
    templates: list[str] = list(queries.company["property"][:EACH])
    for group_id in NEWS_GROUPS:
        group = queries.source_groups.get(group_id)
        if group is not None:
            templates += group.company[:EACH]
    searches = [" ".join(template.format(**values).split()) for template in templates]
    return NewsPlan(
        searches=tuple(dict.fromkeys(search for search in searches if search)),
        blocked=tuple(rules.criteria.source_domains.blocked),
    )


def site_of(url: str) -> str | None:
    """The page's site in words, like "afr.com". None for a page on a blocked site, or for text
    that isn't a web page's address."""
    text = url.strip()
    if not text.lower().startswith(("https://", "http://")):
        return None
    rules = load_rules()
    if is_blocked(text, rules.criteria):
        return None
    host = host_of(text)
    return host if "." in host and " " not in host else None


NEWS_SEARCH: Final = NewsSearch(app="lead_finder", plan=plan, site_of=site_of)
