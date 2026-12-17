"""The Lead Finder's news search for one company, for another project (PLAN-V38 T6-4): the
Strategy meeting's weekly news that matters searches the web with it.

The Lead Finder knows how to search for one company's news: its rules hold the search words for a
company's leases, moves, hiring, funding and leaders, and the sites Claude's web tools never read
(the contact-data sellers and the property tools, whose terms decide what AI may use). A project
never imports another, so the Lead Finder hands both over in `AppSpec.news_search`, and the others
ask through this module.

- **Free and quick:** each answer comes from the rules already loaded. No Claude, no HubSpot, no
  database and no website.
- **`plan`** gives the searches to start with for one company (a name, its city and today), and
  the sites the web tools must never read.
- **`site_of`** gives the site a page is on, in words, like "afr.com", or None for a page the
  Lead Finder never uses (a blocked site): such a page is thrown out.
- **A hook that fails** is logged (the project's name and the error's type only, never a company's
  name), and the answer is None: the job skips its news and says so.
"""

import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from core.apps import AppSpec

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class NewsPlan:
    """How to search one company's news."""

    searches: tuple[str, ...]  # search words to start with, like "Northwind Melbourne office lease"
    blocked: tuple[str, ...]  # sites the web tools never read, like "zoominfo.com"


@dataclass(frozen=True)
class NewsSearch:
    """The hook (see the module text).

    - `plan(company, city, today)`: the searches and the blocked sites.
    - `site_of(url)`: the page's site in words, or None for one never used.
    """

    app: str
    plan: Callable[[str, str | None, date], NewsPlan]
    site_of: Callable[[str], str | None]


def hook_of(specs: Sequence["AppSpec"]) -> NewsSearch | None:
    """The loaded project with a news search, or None. Read with a default, so a project written
    before this hook, or a stand-in that isn't a whole `AppSpec`, says nothing."""
    for spec in specs:
        found = getattr(spec, "news_search", None)
        if isinstance(found, NewsSearch):
            return found
    return None


def plan_for(hook: NewsSearch, company: str, city: str | None, today: date) -> NewsPlan | None:
    """The hook's plan for one company. None: its plan failed (logged). Never raises."""
    try:
        return hook.plan(company, city, today)
    except Exception as error:
        log.warning("news_search_failed", extra={"app": hook.app, "error": type(error).__name__})
        return None


def site_of(hook: NewsSearch, url: str) -> str | None:
    """The page's site in words, or None for one never used, or when the hook fails (logged).
    Never raises."""
    try:
        return hook.site_of(url)
    except Exception as error:
        log.warning("news_search_failed", extra={"app": hook.app, "error": type(error).__name__})
        return None
