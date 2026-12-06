"""The source check. Pure code: no AI and no database, so it's easy to test.

Every fact needs a link to a page the engine actually read. A fact whose link is missing,
not a plain web address, unseen or on a blocked site becomes unknown, and its link is removed
too. Each kept link gets a source kind, which feeds the score. The website is kept as a bare
domain, and only if a page on that site was read. Otherwise it becomes unknown. A decision maker
(a leader's name and job title) needs a read page too, and never one behind a login. A sign
Claude's instructions don't list, like one only the code adds from Core Signal's numbers, is
removed whatever its link (PLAN-V30's review). "No insolvency notice" needs ASIC's own page, and a
notice from before the last 3 years is unknown (PLAN-V34 T6-1).
"""

import calendar
import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from typing import Any
from urllib.parse import SplitResult, urlsplit

from apps.lead_finder.fields import (
    INSOLVENCY_YEARS,
    MORE_TO_SHOW,
    CompanyFacts,
    DampenerFinding,
    ExpectedMove,
    Fact,
)
from apps.lead_finder.rules import Criteria
from apps.lead_finder.sanitize import clean_domain, one_line, safe_http_url

FACT_FIELDS = (
    "website",
    "city",
    "industry",
    "owner",
    "staff_in_city",
    "staff_projected",
    "office_m2",
    "local_team_runs_project",
    "healthy",
    "expected_move",
    "growth_plan",
    "size_needed_m2",
    "growth_by",
    "office_matters",
    "office_since",
    "last_fitout",
    "tender_only",
    "open_roles",  # PLAN-V29 T2-2
    *MORE_TO_SHOW,  # PLAN-V34 T6-1
)
BLOCKED = "blocked"
# Why a sign Claude reported is dropped when only the code may add it (PLAN-V30's review)
CODE_SIGN = "a sign only the code adds"
ID_MAX_CHARS = 40  # a trigger or booster id, when it is echoed in a message
# People's pages on these sites need a login, so they are never a decision maker's source.
LOGIN_SITES = ("linkedin.com",)
# "No insolvency notice" stands only on ASIC's own site, like its published notices
# (publishednotices.asic.gov.au): no other page can say a notice doesn't exist (PLAN-V34 T6-1).
ASIC_SITES = ("asic.gov.au",)


def _split(url: str) -> SplitResult | None:
    """`urlsplit`, but None instead of an error for text that can't be read as a web address.

    Claude writes some of these links, and a web page can make it write a broken one, like
    'http://[x'. That must never stop a research that has already been paid for. A broken link
    is dropped later, by `safe_http_url`, as not a plain web link.
    """
    text = url.strip()
    try:
        return urlsplit(text if "://" in text else "https://" + text)
    except ValueError:
        return None


def _clean_host(hostname: str | None) -> str:
    """Lowercase host (urlsplit lowers it) with no closing dot and no `www.`.

    A closing dot names the same site ('propertydaily.com.au.' is 'propertydaily.com.au'), so
    it must not be a way round the blocked list.
    """
    return (hostname or "").rstrip(".").removeprefix("www.")


def host_of(url: str) -> str:
    """The host of a web address, lowercase, with no `www.` and no closing dot.

    Never raises: text that isn't a readable web address has no host, so it gives ''.
    """
    parts = _split(url.lower())
    return _clean_host(parts.hostname if parts else None)


def url_key(url: str) -> str:
    """The same page, however it's written: no scheme, no www, no #part, no end slash.

    Never raises. Text that isn't a readable web address (like 'http://[x') gets the key '/'
    plus its own lowercase text, so it matches only an identical string. The key starts with
    '/' because a real key starts with a host: `check_sources` reads the part before the first
    '/' as a host, and a bare '[x.acme.com.au' would pass there as a page on acme.com.au.
    """
    parts = _split(url)
    if parts is None:
        return "/" + url.strip().lower()
    path = parts.path.rstrip("/")
    query = f"?{parts.query}" if parts.query else ""
    return f"{_clean_host(parts.hostname)}{path}{query}"


def on_site(host: str, domains: Iterable[str]) -> bool:
    """True if the host is one of the domains, or a subdomain of one."""
    return any(host == d or host.endswith("." + d) for d in domains)


TOOL_KINDS = ("property_daily", "arealytics")


def is_blocked(url: str, criteria: Criteria) -> bool:
    """True for a link on a site Claude's web tool never reads (`source_domains.blocked`): the
    contact-data sellers, the two property tools and Core Signal (PLAN-V30's review). Claude's own
    links there are dropped."""
    return on_site(host_of(url), criteria.source_domains.blocked)


def tool_of(url: str, criteria: Criteria) -> str | None:
    """property_daily or arealytics for a link on that tool's own site, else None."""
    host = host_of(url)
    return next(
        (kind for kind in TOOL_KINDS if on_site(host, getattr(criteria.source_domains, kind))),
        None,
    )


def source_kind(url: str, criteria: Criteria, company_domain: str | None = None) -> str:
    """property_daily, arealytics, asx_or_official_news, other_news, job_ads, or blocked.

    A link on one of the two property tools' sites is that tool's kind, although both sites are on
    the blocked list: only our connector makes such a link (a sign or a fact from a record,
    PLAN-V16 T1-8), so it ranks first. Claude's links are checked with `is_blocked` first, so a
    link of Claude's on those sites is still dropped. A site only our code links to (`code_only`:
    Core Signal's page, the link of its numbers' signs) is blocked too, for the same reason, but
    the code's own link keeps the kind it had before (PLAN-V30's review), other news, so its signs
    rank as they did."""
    host = host_of(url)
    domains = criteria.source_domains
    tool = tool_of(url, criteria)
    if tool is not None:
        return tool
    if on_site(host, domains.blocked) and not on_site(host, domains.code_only):
        return BLOCKED
    if company_domain and on_site(host, [company_domain]):
        return "asx_or_official_news"  # the company's own website or announcements
    for kind in ("asx_or_official_news", "job_ads"):
        if on_site(host, getattr(domains, kind)):
            return kind
    return "other_news"


def _places_named(text: str, places: Iterable[str]) -> list[str]:
    """The places of the rules that `text` names as whole words, in any case: "Sydney" in "North
    Sydney" or "Gold Coast". Never a guess from a suburb."""
    lowered = text.casefold()
    return [place for place in places if re.search(rf"\b{re.escape(place.casefold())}\b", lowered)]


def _another_city(move: ExpectedMove, city: Fact[str], criteria: Criteria) -> str | None:
    """The other city a move stage is about, or None when it may be the lead's own (PLAN-V29, the
    Part 1 check). The stage is about the office in the lead's city, like Property Daily's records
    (`property._here`): a note that names only other cities, like a lease signed in Sydney for a
    Melbourne lead, says nothing about it. A note that names no city, or the lead's city too,
    stands, and so does any stage while the lead's city isn't known or isn't one of the rules'
    places. Whether another city's office counts is Levi's (L1, TBC)."""
    if move.stage == "unknown" or not move.evidence or not city.value:
        return None
    places = criteria.cities.every
    here = _places_named(city.value, places)
    named = _places_named(move.evidence, places)
    if not here or not named or set(named) & set(here):
        return None
    return " and ".join(named)


@dataclass(frozen=True)
class CheckedFacts:
    facts: CompanyFacts
    dropped: list[str]  # what was removed, and why, in plain words


def _unknown(fact: Fact[Any]) -> Fact[Any]:
    """A fact that is dropped: no value, no label and no link, so nothing odd is stored."""
    return fact.model_copy(
        update={"value": None, "label": None, "source_url": None, "source_date": None}
    )


def _latest_day(text: str | None) -> date | None:
    """The latest day a page's date can mean: '2023' is 31 Dec 2023, '2023-05' is 31 May 2023 and
    '2023-05-14' is that day. None when it can't be read. So a date that may still be inside a
    window is never called too old."""
    match = re.match(r"^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?", (text or "").strip())
    if match is None:
        return None
    year, month, day = match.groups()
    try:
        if month is None:
            return date(int(year), 12, 31)
        if day is None:
            return date(int(year), int(month), calendar.monthrange(int(year), int(month))[1])
        return date(int(year), int(month), int(day))
    except ValueError:  # a month or day that doesn't exist
        return None


def _years_before(today: date, years: int) -> date:
    """The same day `years` years before, or 28 Feb for a 29 Feb."""
    try:
        return today.replace(year=today.year - years)
    except ValueError:
        return today.replace(year=today.year - years, day=28)


def _checked_notice(notice: Fact[Any], today: date | None) -> str | None:
    """Why an insolvency notice (PLAN-V34 T6-1, choice 40) can't stand, or None. "No notice" is
    something only ASIC's own pages can show, so a false needs one as its link. A notice from
    before the last `INSOLVENCY_YEARS` years isn't one in them, so it is unknown too: whether
    there is a newer one isn't known (only with `today`, the research's day)."""
    if notice.value is False and not on_site(host_of(notice.source_url or ""), ASIC_SITES):
        return '"no notice" needs ASIC\'s own page as its link'
    day = _latest_day(notice.source_date) if notice.value is True else None
    if today is not None and day is not None and day < _years_before(today, INSOLVENCY_YEARS):
        return f"the notice is older than {INSOLVENCY_YEARS} years"
    return None


def check_sources(
    facts: CompanyFacts,
    seen_urls: Iterable[str],
    criteria: Criteria,
    today: date | None = None,
) -> CheckedFacts:
    """The facts with every claim that has no good source made unknown or removed, and what was
    dropped, and why. `today`, the research's day, also drops an insolvency notice from before the
    last 3 years; without it, no notice is dropped for its age."""
    seen = {url_key(url) for url in seen_urls}
    seen_hosts = {key.split("/", 1)[0].split("?", 1)[0] for key in seen}
    dropped: list[str] = []

    # The website is stored as a bare domain, like acme.com.au. It stands only if we read a
    # page on that site (or on a subdomain of it, like careers.acme.com.au). Otherwise a made-up
    # or planted domain could steer the HubSpot match and make links count as the company's own.
    website_fact = facts.website
    if website_fact.value is not None:
        domain = clean_domain(website_fact.value)
        if domain is None:
            dropped.append("website: not a valid domain name. Marked unknown.")
            website_fact = _unknown(website_fact)
        elif not any(on_site(host, [domain]) for host in seen_hosts):
            dropped.append("website: no page on this site was read. Marked unknown.")
            website_fact = _unknown(website_fact)
        elif domain != website_fact.value:
            website_fact = website_fact.model_copy(update={"value": domain})
        facts = facts.model_copy(update={"website": website_fact})

    def problem(url: str | None) -> str | None:
        if not url:
            return "no source link"
        if not safe_http_url(url):
            return "not a plain web link (http or https only)"
        if is_blocked(url, criteria):
            return f"blocked site ({host_of(url)})"
        if url_key(url) not in seen:
            return f"link not among the pages read ({url})"
        return None

    update: dict[str, Any] = {}
    for name in FACT_FIELDS:
        if name == "expected_move":
            continue  # it claims a stage too, so it is checked below
        fact: Fact[Any] = getattr(facts, name)
        if fact.value is None:
            # Nothing is claimed, so no link is kept either (it could be any text at all).
            if fact.source_url is not None or fact.source_date is not None:
                update[name] = fact.model_copy(update={"source_url": None, "source_date": None})
            continue
        issue = problem(fact.source_url)
        if issue and name == "website":
            # The site was read (checked above), so the domain stands. Its own link failed the
            # check, so that link is not kept as a source.
            update[name] = fact.model_copy(update={"source_url": None, "source_date": None})
        elif issue:
            dropped.append(f"{name}: {issue}. Marked unknown.")
            update[name] = _unknown(fact)

    notice: Fact[Any] = update.get("insolvency_notice", facts.insolvency_notice)
    if (issue := _checked_notice(notice, today)) is not None:
        dropped.append(f"insolvency_notice: {issue}. Marked unknown.")
        update["insolvency_notice"] = _unknown(notice)

    # The expected move claims its stage too (PLAN-V29 T1-1): a stage, like a date, stands only
    # with a page we read. Without one it is unknown, so no page can make a lead "past the lead
    # stage" on its own say.
    move = facts.expected_move
    if move.value is None and move.stage == "unknown":
        if move.source_url is not None or move.source_date is not None or move.evidence:
            update["expected_move"] = ExpectedMove.unknown()
    elif (issue := problem(move.source_url)) is not None:
        dropped.append(f"expected_move: {issue}. Marked unknown.")
        update["expected_move"] = ExpectedMove.unknown()
    elif (elsewhere := _another_city(move, update.get("city", facts.city), criteria)) is not None:
        dropped.append(f"expected_move: about its office in {elsewhere}. Marked unknown.")
        update["expected_move"] = ExpectedMove.unknown()

    # A sign Claude may report is one its instructions list (`claude_triggers`). One only the code
    # adds, like Core Signal's own, is dropped whatever its link, so a web page can't fake it
    # (PLAN-V30's review).
    trigger_ids = {t.id for t in criteria.triggers.every}
    claude_ids = {t.id for t in criteria.claude_triggers}
    triggers = []
    for trigger in facts.triggers:
        if trigger.id not in trigger_ids:
            issue = "unknown trigger id"
        elif trigger.id not in claude_ids:
            issue = CODE_SIGN
        else:
            issue = problem(trigger.source_url)
        if issue:
            dropped.append(f"trigger {one_line(trigger.id, ID_MAX_CHARS)}: {issue}. Removed.")
        else:
            triggers.append(trigger)

    booster_ids = {b.id for b in criteria.boosters}
    boosters = []
    for booster in facts.boosters:
        issue = (
            "unknown booster id" if booster.id not in booster_ids else problem(booster.source_url)
        )
        if issue:
            dropped.append(f"booster {one_line(booster.id, ID_MAX_CHARS)}: {issue}. Removed.")
        else:
            boosters.append(booster)

    # A dampener check comes back found or not_found (Levi's section 5). "Found" stands only with
    # a page we read, like any fact; without one the check goes back to "not checked", never to
    # "not found", because nobody showed that. "Not found" claims nothing, so it keeps no text and
    # no link. Each check once, and a procurement flag must be one the rules name.
    kinds = criteria.dampener("procurement").kinds
    findings: list[DampenerFinding] = []
    for finding in facts.dampeners:
        if any(kept.id == finding.id for kept in findings):
            continue
        if finding.state == "not_found":
            nothing = dict.fromkeys(("evidence", "date", "source_url", "kind", "can_reverse"))
            findings.append(finding.model_copy(update=nothing))
            continue
        issue = problem(finding.source_url)
        if issue:
            dropped.append(f"dampener {finding.id}: {issue}. Marked not checked.")
            continue
        kind = finding.kind if finding.id == "procurement" and finding.kind in kinds else None
        findings.append(finding.model_copy(update={"kind": kind}))

    # A decision maker needs a page we read, like any fact. Never a LinkedIn page: profiles sit
    # behind a login, so a name "from LinkedIn" was not read there. The message names no one.
    people = []
    for person in facts.decision_makers:
        issue = problem(person.source_url)
        if issue is None and on_site(host_of(person.source_url), LOGIN_SITES):
            issue = f"a page behind a login ({host_of(person.source_url)})"
        if issue:
            dropped.append(f"a decision maker: {issue}. Removed.")
        else:
            people.append(person)

    update |= {
        "triggers": triggers,
        "boosters": boosters,
        "decision_makers": people,
        "dampeners": findings,
    }
    return CheckedFacts(facts=facts.model_copy(update=update), dropped=dropped)


def missing_facts(facts: CompanyFacts) -> list[str]:
    """What the gap check looks for: city, office size (or staff) and a trigger."""
    missing = []
    if facts.city.value is None:
        missing.append("city")
    if facts.office_m2.value is None and facts.staff_in_city.value is None:
        missing.append("office size or staff in the city")
    if not facts.triggers:
        missing.append("a sign of an office change")
    return missing
