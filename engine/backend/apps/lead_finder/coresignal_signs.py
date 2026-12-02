"""Signs from Core Signal's numbers, added by code, never by Claude or a search (PLAN-V30 T2-4,
choice 16). Their strengths and numbers are TBC with Levi (L5). Pure code, except the job ad search
(`office_roles_sign`), which asks Core Signal.

- **Growth in Australia** (`record_headcounts`): the fast growth sign counts the headcount in
  Australia when Core Signal has it now and 12 months before, else the whole company's. Growth
  overseas doesn't need an office here. The shrinking dampener reads the same numbers
  (`headcount_change`, `scoring._shrinking`).
- **A capital raise** (`funding_sign`): a funding round of a kind the rules list
  (`core_signal_signs.funding.rounds`, like a Series B or private equity), announced in the last
  `triggers.recent_months`, is the capital raise sign, and the card's "can pay" booster
  (`can_pay`).
- **A new leader** (`leader_sign`): a key executive with a senior title (the monthly tracking's
  own matcher, `core.coresignal.moves.leader_role`: a CEO or managing director, COO, CFO, or a
  head of people, HR, property, workplace or facilities) who joined in the last
  `core_signal_signs.new_leader.within_days` (180, the tracking's own). Only the title and the day
  are kept, never the person.
- **A new office or city** (`location_sign`): an office the newest snapshot has and the snapshot
  before it didn't, by the tracking's own rule (`core.coresignal.moves`, its `new_office`).
- **Hiring for the office** (`office_roles_sign`): a free job ad search for the office's own roles
  (`office_roles` in queries.yaml: workplace, facilities, office manager, property), in Australia,
  posted in the last `within_days`, then up to `ads_read` ads read (1 credit each) to check each
  title and day.

Each sign's link is Core Signal's page (`SOURCE_URL`), it is confirmed (the numbers are Core
Signal's own), and it is dated when it happened: the round's day, the leader's arrival, the newest
ad, or the read that saw the new office. A read's day is its Melbourne day (`read_day`), the day
the card shows. The scoring then judges it like any sign: 18 months at most, and points by its
strength.

The text in a record is Core Signal's, so a title or a city is cut to one short line, with any
contact details taken out. Core Signal's job ad search fields are named once, below (TBC: T1-4).
"""

import re
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Final

from apps.lead_finder.context import CreditMeter
from apps.lead_finder.fields import BoosterFound, CompanyFacts, TriggerFound
from apps.lead_finder.rules import LeadFinderRules
from apps.lead_finder.sanitize import one_line
from apps.lead_finder.scoring import DAYS_PER_MONTH, HeadcountChange
from apps.lead_finder.sources import url_key
from core.coresignal.client import CoreSignal
from core.coresignal.errors import CoreSignalError
from core.coresignal.growth import (
    GrowthMarks,
    GrowthSnapshot,
    change_pct,
    grew,
    hiring,
    meets_marks,
    per_cent_words,
    read_on_of,
)
from core.coresignal.moves import is_senior_title, moves_between
from core.coresignal.record import AUSTRALIA, AustraliaScope, FundingRound, GrowthRecord, MonthCount
from core.hubspot.meetings import without_contact_details

SOURCE_NAME: Final = "Core Signal"
# The link of every sign Core Signal's numbers give: it has no public page for each company
SOURCE_URL: Final = "https://coresignal.com/"
JOBS_PROBLEM: Final = "Core Signal job ads"  # starts each line the job ad search adds to problems
MAX_SIGN_CHARS: Final = 240
TITLE_CHARS: Final = 80
CITY_CHARS: Final = 60
KIND_CHARS: Final = 40
COUNTRY: Final = "Australia"
AU_WORDS: Final[dict[AustraliaScope, str]] = {
    "australia": " in Australia",
    "australia_new_zealand": " in Australia and New Zealand",
}

# --- Core Signal's job ad search fields (TBC: T1-4 checks each name with the trial key) ----------
JOB_TITLE: Final = "title"
JOB_COUNTRY: Final = "country"
JOB_POSTED: Final = "date_posted"
JOB_COMPANY_DOMAIN: Final = "company_domain"


def read_day(read_at: datetime) -> str:
    """The day of a read, as a sign's date: its Melbourne day, the day the card shows ("Core
    Signal, 3 Dec", `read_on`), so the two never differ by one. A sign from the same read always
    has the same date, whichever path made it (the trigger's, the card's, the dampener's)."""
    return read_on_of(read_at).isoformat()


def month_words(day: date) -> str:
    """ "June 2026"."""
    return f"{day:%B %Y}"


def _clean(text: str | None, chars: int) -> str:
    """Core Signal's text as one short line, with any email address or phone number taken out."""
    return one_line(without_contact_details(text or ""), chars)


def matches(text: str | None, words: Sequence[str]) -> bool:
    """True when `text` has one of `words` as whole words, in any case: "Head of Property" has
    "property"; "Propertyless" doesn't."""
    found = (text or "").casefold()
    return any(re.search(rf"\b{re.escape(word.casefold())}\b", found) for word in words)


def phrase(name: str, value: str) -> dict[str, Any]:
    """One clause of a Core Signal search: this field has these words, in this order."""
    return {"match_phrase": {name: value}}


def any_of(clauses: Sequence[dict[str, Any]]) -> dict[str, Any]:
    """At least one of these clauses holds."""
    return {"bool": {"should": list(clauses), "minimum_should_match": 1}}


# --- Growth in Australia ------------------------------------------------------------------------


@dataclass(frozen=True)
class Headcounts:
    """The headcount the growth rules read, now and 12 months before: in Australia when Core
    Signal has both (`where` says so), else the whole company's."""

    now: int | None
    year_ago: int | None
    where: str  # "" (the whole company), " in Australia" or " in Australia and New Zealand"


def year_before(line: Sequence[MonthCount]) -> int | None:
    """The count 12 months before the newest month of a monthly line, or None."""
    if not line:
        return None
    by_month = {item.month: item.count for item in line}
    newest = max(by_month)
    return by_month.get(newest.replace(year=newest.year - 1))  # always the 1st: no 29 Feb


def headcounts(
    now: int | None,
    year_ago: int | None,
    au_now: int | None,
    au_year_ago: int | None,
    scope: AustraliaScope | None,
) -> Headcounts:
    """Australia's counts when both are known, else the whole company's."""
    if au_now is not None and au_year_ago is not None and au_year_ago > 0 and scope is not None:
        return Headcounts(au_now, au_year_ago, AU_WORDS[scope])
    return Headcounts(now, year_ago, "")


def record_headcounts(record: GrowthRecord) -> Headcounts:
    """A read's headcounts for the growth rules: Australia first."""
    return headcounts(
        record.headcount_now,
        record.headcount_year_ago,
        record.headcount_au,
        year_before(record.headcount_au_by_month),
        record.au_scope,
    )


def grows(counts: Headcounts, open_jobs: int | None, marks: GrowthMarks) -> bool:
    """The rules' growth marks (`size.growth_numbers`): the headcount, Australia first, or the job
    ads open."""
    return meets_marks(counts.now, counts.year_ago, open_jobs, marks)


def growth_sentence(counts: Headcounts, open_jobs: int | None, marks: GrowthMarks) -> str:
    """The fast growth sign's sentence, with only the numbers that met their mark, like "Core
    Signal: its headcount in Australia grew 24% in 12 months (230 to 285), and it has 14 job ads
    open." """
    parts: list[str] = []
    now, before = counts.now, counts.year_ago
    change = change_pct(now, before)
    if now is not None and before is not None and change is not None and grew(now, before, marks):
        parts.append(
            f"its headcount{counts.where} grew {per_cent_words(change)}% in 12 months "
            f"({before:,} to {now:,})"
        )
    if open_jobs is not None and hiring(open_jobs, marks):
        parts.append(f"it has {open_jobs:,} job {'ad' if open_jobs == 1 else 'ads'} open")
    said = ", and ".join(parts) or "its growth numbers met the rules' marks"
    return one_line(f"{SOURCE_NAME}: {said}.", MAX_SIGN_CHARS)


def headcount_change(counts: Headcounts, read_at: datetime | None) -> HeadcountChange | None:
    """The numbers the shrinking dampener reads (`scoring._shrinking`), or None when either count
    isn't known."""
    if counts.now is None or counts.year_ago is None or counts.year_ago <= 0:
        return None
    return HeadcountChange(
        now=counts.now,
        year_ago=counts.year_ago,
        where=counts.where,
        source=SOURCE_NAME,
        read_on=read_day(read_at) if read_at is not None else None,
        url=SOURCE_URL,
    )


# --- A capital raise ----------------------------------------------------------------------------


def _within(day: date | None, today: date, days: int) -> bool:
    return day is not None and day <= today and (today - day).days <= days


def raise_of(record: GrowthRecord, rules: LeadFinderRules, today: date) -> FundingRound | None:
    """The newest funding round of a kind the rules list, announced in the last
    `triggers.recent_months`. A round with no day can't be aged, so it doesn't count."""
    words = rules.criteria.core_signal_signs.funding.rounds
    days = round(rules.criteria.triggers.recent_months * DAYS_PER_MONTH)
    counted = [
        item
        for item in record.funding
        if matches(item.kind, words) and _within(item.announced_on, today, days)
    ]
    return max(counted, key=lambda item: item.announced_on or date.min, default=None)


def _round_words(item: FundingRound) -> str:
    """ "Series B, AUD 12,500,000"."""
    kind = _clean(item.kind, KIND_CHARS) or "a funding round"
    if item.amount is None:
        return kind
    currency = _clean(item.currency, 8)
    return f"{kind}, {currency + ' ' if currency else ''}{item.amount:,.0f}"


def funding_sign(record: GrowthRecord, rules: LeadFinderRules, today: date) -> TriggerFound | None:
    """The capital raise sign of a recent round, like "Core Signal: raised money in June 2026
    (Series B, AUD 12,500,000)." """
    found = raise_of(record, rules, today)
    if found is None or found.announced_on is None:
        return None
    words = (
        f"{SOURCE_NAME}: raised money in {month_words(found.announced_on)} ({_round_words(found)})."
    )
    return TriggerFound(
        id=rules.criteria.core_signal_signs.funding.sign,
        what_happened=one_line(words, MAX_SIGN_CHARS),
        date=found.announced_on.isoformat(),
        source_url=SOURCE_URL,
        label="confirmed",
    )


def can_pay(record: GrowthRecord, rules: LeadFinderRules, today: date) -> BoosterFound | None:
    """The card's "can pay" booster (`core_signal_signs.funding.booster`): the same recent round.
    It shows on the card and earns no points (the boosters' rule)."""
    found = raise_of(record, rules, today)
    if found is None or found.announced_on is None:
        return None
    words = (
        f"Raised money in {month_words(found.announced_on)} ({_round_words(found)}), "
        f"by {SOURCE_NAME}."
    )
    return BoosterFound(
        id=rules.criteria.core_signal_signs.funding.booster,
        evidence=one_line(words, MAX_SIGN_CHARS),
        source_url=SOURCE_URL,
    )


# --- A new leader -------------------------------------------------------------------------------


def leader_sign(record: GrowthRecord, rules: LeadFinderRules, today: date) -> TriggerFound | None:
    """The new leader sign: the newest key executive with a senior title who joined in the last
    `new_leader.within_days`, like "Core Signal: a new Chief Operating Officer joined in September
    2026." A senior title is the tracking's own (`core.coresignal.moves.leader_role`: a CEO or
    managing director, COO, CFO, or a head of people, HR, property, workplace or facilities, never
    a deputy or an assistant), so a new leader means the same everywhere. One read has no older
    read to compare with, so the day decides what is new: a move with no day doesn't count."""
    rule = rules.criteria.core_signal_signs.new_leader
    joined = [
        move
        for move in record.leaders_joined
        if is_senior_title(move.title) and _within(move.on, today, rule.within_days)
    ]
    if not joined:
        return None
    newest = max(joined, key=lambda move: move.on or date.min)
    assert newest.on is not None  # `_within` keeps dated moves only
    title = _clean(newest.title, TITLE_CHARS) or "senior leader"
    more = f" ({len(joined) - 1} more since)" if len(joined) > 1 else ""
    words_said = f"{SOURCE_NAME}: a new {title} joined in {month_words(newest.on)}{more}."
    return TriggerFound(
        id=rule.sign,
        what_happened=one_line(words_said, MAX_SIGN_CHARS),
        date=newest.on.isoformat(),
        source_url=SOURCE_URL,
        label="confirmed",
    )


# --- A new office or city -------------------------------------------------------------------------


def _and(names: Sequence[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def location_sign(
    newer: GrowthSnapshot, older: GrowthSnapshot, rules: LeadFinderRules
) -> TriggerFound | None:
    """The new location sign: an office in a city the older snapshot (an earlier month's) didn't
    list, like "Core Signal: a new office in Brisbane since its read in October 2026." What counts
    as a new office is the tracking's own (`core.coresignal.moves`, its `new_office` moves: in
    Australia or with no country given, and only when the older read listed offices), so a new
    office means the same everywhere. Dated the day `newer` was read."""
    if newer.month <= older.month:
        return None
    moves = moves_between(
        older.record,
        newer.record,
        older_read_on=read_on_of(older.read_at),  # Melbourne days, as the tracking passes them
        newer_read_on=read_on_of(newer.read_at),
    )
    places = [
        place
        for move in moves
        if move.kind == "new_office" and (place := _clean(move.place, CITY_CHARS))
    ]
    if not places:
        return None
    offices = "a new office" if len(places) == 1 else "new offices"
    words = (
        f"{SOURCE_NAME}: {offices} in {_and(places)} since its read in {month_words(older.month)}."
    )
    return TriggerFound(
        id=rules.criteria.core_signal_signs.new_location.sign,
        what_happened=one_line(words, MAX_SIGN_CHARS),
        date=read_day(newer.read_at),
        source_url=SOURCE_URL,
        label="confirmed",
    )


# --- Hiring for the office ----------------------------------------------------------------------


def office_roles_query(domain: str, rules: LeadFinderRules, since: date) -> dict[str, Any]:
    """The free job ad search: this company's ads in Australia, posted since `since`, with a title
    that has one of the office roles' words (`office_roles` in queries.yaml). Only the company's
    website and the rules' words are sent."""
    words = rules.queries.core_signal.office_roles
    return {
        "query": {
            "bool": {
                "filter": [
                    phrase(JOB_COMPANY_DOMAIN, domain),
                    phrase(JOB_COUNTRY, COUNTRY),
                    {"range": {JOB_POSTED: {"gte": since.isoformat()}}},
                    any_of([phrase(JOB_TITLE, word) for word in words]),
                ]
            }
        }
    }


async def office_roles_sign(
    client: CoreSignal,
    domain: str,
    rules: LeadFinderRules,
    credits: CreditMeter,
    today: date,
    *,
    run_id: uuid.UUID | None = None,
) -> tuple[TriggerFound | None, list[str]]:
    """The office roles sign, from Core Signal's job ads for the company: the search is free, and
    each ad read is 1 credit from the run's Core Signal credits, at most `office_roles.ads_read`.
    An ad counts when its title has one of the rules' words, it is in Australia, and it was posted
    in the last `within_days`. Returns the sign (or None) and the lines for the card's problems.
    Off while `ads_read` is 0 or the rules list no words. An ad read that failed but may have been
    charged (`CoreSignalError.maybe_charged`: a timeout, a 5xx or a connection lost after it was
    sent) keeps its credit counted, so the run's meter never goes past its limit (PLAN-V30's
    review, TBC until T1-4); any other failure gives it back."""
    rule = rules.criteria.core_signal_signs.office_roles
    words = rules.queries.core_signal.office_roles
    if rule.ads_read == 0 or not words:
        return None, []
    since = today - timedelta(days=rule.within_days)
    try:
        ids = await client.search_jobs(
            office_roles_query(domain, rules, since),
            purpose="research",
            run_id=run_id,
            limit=rule.ads_read,
        )
    except CoreSignalError as error:
        return None, [f"{JOBS_PROBLEM}: {error.title}."]
    problems: list[str] = []
    kept = []
    for job_id in ids[: rule.ads_read]:
        if not credits.take(1):
            problems.append(f"{JOBS_PROBLEM}: this run has used its Core Signal credits.")
            break
        try:
            ad = await client.job_by_id(job_id, purpose="research", run_id=run_id)
        except CoreSignalError as error:
            if not error.maybe_charged:
                credits.give_back(1)  # refused before any charge: nothing was charged
            problems.append(f"{JOBS_PROBLEM}: {error.title}.")
            break
        if ad is None:
            credits.give_back(1)  # Core Signal doesn't have it: not charged
            continue
        in_australia = ad.country is None or ad.country.casefold() in AUSTRALIA
        in_time = ad.posted_on is None or since <= ad.posted_on <= today
        if matches(ad.title, words) and in_australia and in_time:
            kept.append(ad)
    if not kept:
        return None, problems
    newest = max(kept, key=lambda ad: ad.posted_on or date.min)
    title = _clean(newest.title, TITLE_CHARS) or "an office role"
    city = _clean(newest.city, CITY_CHARS)
    where = f" in {city}" if city else ""
    posted = f", posted {newest.posted_on.day} {newest.posted_on:%b %Y}" if newest.posted_on else ""
    more = f" (and {len(kept) - 1} more)" if len(kept) > 1 else ""
    words_said = f"{SOURCE_NAME}: hiring for the office: {title}{where}{posted}{more}."
    sign = TriggerFound(
        id=rule.sign,
        what_happened=one_line(words_said, MAX_SIGN_CHARS),
        date=newest.posted_on.isoformat() if newest.posted_on else None,
        source_url=SOURCE_URL,
        label="confirmed",
    )
    return sign, problems


# --- On the facts -------------------------------------------------------------------------------


def with_boosters(facts: CompanyFacts, boosters: Sequence[BoosterFound]) -> CompanyFacts:
    """The facts with these code-made boosters beside Claude's. The same booster with the same
    link isn't added again."""
    seen = {(item.id, url_key(item.source_url)) for item in facts.boosters}
    added = [item for item in boosters if (item.id, url_key(item.source_url)) not in seen]
    return facts.model_copy(update={"boosters": [*facts.boosters, *added]}) if added else facts
