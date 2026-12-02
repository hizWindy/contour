"""Core Signal's growth numbers for one company: its headcount now and 12 months ago, and its open
jobs (PLAN-V29 T2-3, choice 14). Built, but off.

It is asked only while `core_signal` is listed in `size.growth_sources` (criteria.yaml) and the
Core Signal key is set. With either missing, nothing is asked and nothing is said. The research
asks in step 5, once it knows the website: Core Signal finds a company by its website, so a company
with no known website isn't asked. Only the website goes to Core Signal, never a name. A company
that came from HubSpot is never sent: no switch lets HubSpot's companies go to Core Signal yet
(TBC), as HUBSPOT_NAMES_TO_SIGNALHIRE_OK does for Signal Hire.

The same company is paid for once a month: the answer is saved (`CoreSignalDetails`, by website)
and used again until it is older than `coresignal_details_fresh_days`. A run spends at most
`coresignal_max_credits_per_run` credits (`CreditMeter`), 14 a company, and every call together
at most the month's budget (`coresignal_monthly_credits`, the client's check, PLAN-V30 T1-2). A
slow answer is never asked again, and its credits stay counted, since it may have been charged.
Any other failure wasn't charged, so its credits go back. A re-fill uses saved copies only.

Each paid read also keeps the whole record as the company's growth snapshot for the month
(`core.company_growth`, purpose `research`, PLAN-V30), so the company page, call prep, My accounts
and `rejudge` can read it later for free. The call is written in Core Signal's call log with the
same purpose and the run's id.

The card gets the numbers with Core Signal as their source (`GrowthFacts`), and `with_growth_sign`
adds the `fast_growth` sign when the headcount grew 20% or more in 12 months, or the company has 10
or more job ads open (`size.growth_numbers`, TBC with Levi). The scoring judges that sign like any
other. Everything after the read is pure code, so the same numbers always give the same card.

Nothing here ever raises, except a cancel: whatever goes wrong is a line in the card's problems.
"""

import asyncio
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Literal

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.context import CreditMeter, Origin
from apps.lead_finder.fields import CompanyFacts, TriggerFound
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.sanitize import clean_domain, one_line
from apps.lead_finder.sources import host_of, url_key
from apps.lead_finder.tables import CoreSignalDetails
from core.config import Settings
from core.coresignal.client import CREDITS_PER_COMPANY, CoreSignal
from core.coresignal.details import CoreSignalCompany
from core.coresignal.errors import CoreSignalError, CoreSignalTimeout
from core.coresignal.growth import change_pct, save_snapshot
from core.coresignal.record import GrowthRecord
from core.hubspot.matching import core_tokens, names_are_close

log = logging.getLogger(__name__)

SOURCE = "core_signal"  # its id in size.growth_sources
SOURCE_NAME = "Core Signal"
# The link for its numbers on the card: Core Signal has no public page for each company
SOURCE_URL = "https://coresignal.com/"
PROBLEM = "Core Signal growth numbers"  # starts each line this step adds to the card's problems
STEP_SECONDS = 60.0  # the whole read, so a slow Core Signal can't hold a research for long
MAX_TEXT_CHARS = 120  # a name or a country: one line, cut after reading
MAX_SIGN_CHARS = 240


class GrowthFacts(BaseModel):
    """A company's growth numbers on the lead card (PLAN-V29 T2-3), with their source."""

    source: Literal["core_signal"] = Field(description="Where the numbers come from: Core Signal")
    url: str = Field(description="A page about the source. It has no page for each company.")
    company: str | None = Field(description="The company's name as the source has it")
    website: str = Field(description="The website the source was asked by")
    headcount_now: int | None = Field(
        description="The people a professional network lists at the company now: a count of "
        "profiles, not its real staff"
    )
    headcount_12m_ago: int | None = Field(description="The same count 12 months before")
    headcount_change_12m: float | None = Field(
        description="How much that count changed in 12 months, in per cent, like 24.0 for about "
        "a quarter more. Empty when either count isn't known."
    )
    open_jobs: int | None = Field(description="The job ads the company has open now")
    read_at: datetime = Field(
        description="When the source was asked. A saved copy keeps it, so it can be a month old."
    )
    added_sign: str | None = Field(
        description="The sign these numbers added, fast_growth, when the count grew 20% or more "
        "in 12 months or there are 10 or more job ads open (TBC with Levi). Empty when they "
        "added none."
    )


@dataclass
class GrowthLookup:
    """What the lookup found out about one company."""

    details: CoreSignalCompany | None = None
    from_saved: bool = False  # the numbers came from the saved copy, so they cost nothing
    credits_used: int = 0
    problems: list[str] = field(default_factory=list)


def uses_core_signal() -> bool:
    """Whether the rules in use list Core Signal (`size.growth_sources`): the Lead Finder's hook
    for Admin's Health row (`AppSpec.uses_coresignal`, PLAN-V30 T1-2). Quick and free: the rules
    are read once."""
    return SOURCE in load_rules().criteria.size.growth_sources


def wants_growth(rules: LeadFinderRules, *, origin: Origin) -> bool:
    """Whether the research may ask Core Signal about this company: `core_signal` is listed in
    `size.growth_sources`, and the company didn't come from HubSpot. The key is not checked here:
    the caller makes a client only when this is true, and does nothing without a key."""
    return SOURCE in rules.criteria.size.growth_sources and origin != "hubspot"


def domain_of(website: str | None) -> str | None:
    """The bare domain Core Signal is asked by: 'https://www.Northwind.com.au/about' gives
    'northwind.com.au'. None for no website, or text that isn't one."""
    if not website:
        return None
    return clean_domain(website) or clean_domain(host_of(website))


def build_details(record: GrowthRecord, asked: str, now: datetime) -> CoreSignalCompany:
    """The numbers as we keep them. The text is Core Signal's, so it is cut and cleaned."""
    return CoreSignalCompany(
        website=asked,
        name=one_line(record.name, MAX_TEXT_CHARS) or None,
        country=one_line(record.country, MAX_TEXT_CHARS) or None,
        headcount_now=record.headcount_now,
        headcount_12m_ago=record.headcount_year_ago,
        open_jobs=record.open_jobs,
        fetched_at=now,
    )


async def saved_details(
    session: AsyncSession, domain: str, since: datetime
) -> CoreSignalCompany | None:
    """The saved numbers for this website, if a copy younger than `since` is kept. A copy that no
    longer fits the shape is ignored."""
    row = await session.scalar(
        select(CoreSignalDetails).where(
            CoreSignalDetails.domain == domain, CoreSignalDetails.fetched_at >= since
        )
    )
    if row is None:
        return None
    try:
        return CoreSignalCompany.model_validate(row.details)
    except ValidationError:
        return None


async def save_details(session: AsyncSession, details: CoreSignalCompany) -> None:
    """Keeps the numbers, in place of an older copy for the same website."""
    await session.merge(
        CoreSignalDetails(
            domain=details.website,
            details=details.model_dump(mode="json"),
            fetched_at=details.fetched_at,
        )
    )


async def look_up_growth(
    client: CoreSignal | None,
    session: AsyncSession,
    *,
    website: str | None,
    settings: Settings,
    credits: CreditMeter,
    now: datetime,
    run_id: uuid.UUID | None = None,
) -> GrowthLookup:
    """Core Signal's numbers for the company with this website.

    The saved copy comes first and costs nothing. Without one, Core Signal is asked (14 credits,
    taken from `credits` first) and the answer is saved for next time, with the month's growth
    snapshot. With no `client` only the saved copy is used. The session's transaction is ended
    before Core Signal is asked, so no database connection is held while it answers. `run_id` is
    the run that asked, for Core Signal's call log."""
    domain = domain_of(website)
    if domain is None:
        return GrowthLookup()  # nothing to ask by: Core Signal finds a company by its website
    try:
        since = now - timedelta(days=settings.coresignal_details_fresh_days)
        saved = await saved_details(session, domain, since)
        await session.rollback()
        if saved is not None:
            return GrowthLookup(saved, from_saved=True)
        if client is None:
            return GrowthLookup()
        async with asyncio.timeout(STEP_SECONDS):
            return await _read(client, session, domain, credits, now, run_id)
    except TimeoutError:
        return GrowthLookup(problems=[f"{PROBLEM}: Core Signal took too long."])
    except Exception as error:  # a bug here must not lose a lead the research has paid for
        log.warning("coresignal_growth_failed", extra={"reason": type(error).__name__})
        await session.rollback()
        return GrowthLookup(problems=[f"{PROBLEM}: they couldn't be read."])


async def _read(
    client: CoreSignal,
    session: AsyncSession,
    domain: str,
    credits: CreditMeter,
    now: datetime,
    run_id: uuid.UUID | None,
) -> GrowthLookup:
    if not credits.take(CREDITS_PER_COMPANY):
        spent = (
            "this run reads saved copies only"
            if credits.limit < CREDITS_PER_COMPANY
            else f"this run has used its {credits.limit:,} Core Signal credits"
        )
        return GrowthLookup(problems=[f"{PROBLEM}: {spent}, so they were not read."])
    try:
        record = await client.company_by_website(domain, purpose="research", run_id=run_id)
    except CoreSignalTimeout as error:
        # It may have been charged: it isn't asked again, and its credits stay counted.
        return GrowthLookup(
            credits_used=CREDITS_PER_COMPANY, problems=[f"{PROBLEM}: {error.title}. {error.detail}"]
        )
    except CoreSignalError as error:
        credits.give_back(CREDITS_PER_COMPANY)  # only an answer that found the company is charged
        return GrowthLookup(problems=[f"{PROBLEM}: {error.title}. {error.detail}"])
    if record is None:
        credits.give_back(CREDITS_PER_COMPANY)  # Core Signal doesn't know it: not charged
        return GrowthLookup()
    details = build_details(record, domain, now)
    await save_details(session, details)
    await keep_snapshot(session, domain, record, now)
    await session.commit()
    return GrowthLookup(details, credits_used=CREDITS_PER_COMPANY)


async def keep_snapshot(
    session: AsyncSession, domain: str, record: GrowthRecord, now: datetime
) -> None:
    """The month's growth snapshot of a paid read (PLAN-V30), in a savepoint: if keeping it
    fails, the read's saved copy and the card still have the numbers that were paid for."""
    try:
        async with session.begin_nested():
            await save_snapshot(
                session, domain=domain, record=record, purpose="research", read_at=now
            )
    except Exception as error:
        log.warning("coresignal_snapshot_failed", extra={"reason": type(error).__name__})


# --- On the card (pure code) ------------------------------------------------------------------


def same_company(asked: str, found: str | None) -> bool:
    """Whether Core Signal's record, found by the company's website, is the company asked about.
    The website already matched, so the names only have to agree: close by the matcher's own test,
    or one name's key words start the other's, like "Northwind" and "Northwind Logistics Pty Ltd".
    "Southwind Holdings" isn't Northwind. A record with no name is taken on its website."""
    if not found:
        return True
    if names_are_close(asked, found):
        return True
    words, other = core_tokens(asked), core_tokens(found)
    if not words or not other:
        return False
    short, long = sorted((words, other), key=len)
    return long[: len(short)] == short


def change_in_12_months(now: int | None, before: int | None) -> float | None:
    """The change in per cent, to one decimal place: 250 to 310 gives 24.0. None when a count
    isn't known, or the count 12 months before was 0. The same sum as the growth summary's."""
    return change_pct(now, before)


def _grew(now: int | None, before: int | None, rules: LeadFinderRules) -> bool:
    """The headcount grew by `size.growth_numbers.headcount_change_pct` or more. Counted in whole
    numbers, so 19.99% is never rounded up to 20%."""
    if now is None or before is None or before <= 0:
        return False
    return (now - before) * 100 >= rules.criteria.size.growth_numbers.headcount_change_pct * before


def _hiring(open_jobs: int | None, rules: LeadFinderRules) -> bool:
    return open_jobs is not None and open_jobs >= rules.criteria.size.growth_numbers.open_jobs


def growth_for_card(
    details: CoreSignalCompany, company: str, rules: LeadFinderRules
) -> tuple[GrowthFacts | None, str | None]:
    """The card's numbers from a saved or new copy, and a line for the problems when the copy is
    another company's: then its numbers aren't used."""
    if not same_company(company, details.name):
        return None, (
            f"{PROBLEM}: Core Signal's record for {details.website} is {details.name}, another "
            "company, so its numbers aren't used."
        )
    now, before, jobs = details.headcount_now, details.headcount_12m_ago, details.open_jobs
    sign = rules.criteria.size.growth_numbers.sign
    return (
        GrowthFacts(
            source=SOURCE,
            url=SOURCE_URL,
            company=details.name,
            website=details.website,
            headcount_now=now,
            headcount_12m_ago=before,
            headcount_change_12m=change_in_12_months(now, before),
            open_jobs=jobs,
            read_at=details.fetched_at,
            added_sign=sign if _grew(now, before, rules) or _hiring(jobs, rules) else None,
        ),
        None,
    )


def _per_cent(value: float) -> str:
    """24.0 gives '24', 19.5 gives '19.5'."""
    return f"{value:.1f}".removesuffix(".0")


def growth_words(growth: GrowthFacts, rules: LeadFinderRules) -> str:
    """The sign's sentence, with only the numbers that met their mark, like "Core Signal: its
    headcount grew 24% in 12 months (250 to 310), and it has 14 job ads open." """
    parts: list[str] = []
    now, before, change = (
        growth.headcount_now,
        growth.headcount_12m_ago,
        growth.headcount_change_12m,
    )
    if now is not None and before is not None and change is not None and _grew(now, before, rules):
        parts.append(
            f"its headcount grew {_per_cent(change)}% in 12 months ({before:,} to {now:,})"
        )
    if growth.open_jobs is not None and _hiring(growth.open_jobs, rules):
        jobs = growth.open_jobs
        parts.append(f"it has {jobs:,} job {'ad' if jobs == 1 else 'ads'} open")
    said = ", and ".join(parts) or "its growth numbers met the rules' marks"
    return one_line(f"{SOURCE_NAME}: {said}.", MAX_SIGN_CHARS)


def growth_sign(growth: GrowthFacts | None, rules: LeadFinderRules) -> TriggerFound | None:
    """The sign the numbers add, or None. Dated the day Core Signal was read, so it ages like any
    sign, and confirmed: the numbers are Core Signal's own."""
    if growth is None or growth.added_sign is None:
        return None
    return TriggerFound(
        id=growth.added_sign,
        what_happened=growth_words(growth, rules),
        date=growth.read_at.date().isoformat(),
        source_url=growth.url,
        label="confirmed",
    )


def with_growth_sign(
    facts: CompanyFacts, growth: GrowthFacts | None, rules: LeadFinderRules
) -> CompanyFacts:
    """The facts with the sign the growth numbers add, when they add one. A sign Claude found is
    kept: this one sits beside it, and the scoring never counts the same sign twice. The same sign
    with the same link and date isn't added again."""
    sign = growth_sign(growth, rules)
    if sign is None:
        return facts
    key = (sign.id, url_key(sign.source_url), sign.date)
    if any((item.id, url_key(item.source_url), item.date) == key for item in facts.triggers):
        return facts
    return facts.model_copy(update={"triggers": [*facts.triggers, sign]})
