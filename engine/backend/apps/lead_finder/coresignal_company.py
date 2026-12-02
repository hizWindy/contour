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

The newest snapshot comes first when it is fresh (PLAN-V30 choice 13): a read for any purpose, like
the trigger's or the monthly tracking's, serves the research for free, with its whole record. The
saved copy (`lead_finder.coresignal_details`) is used only when no fresh snapshot is kept.

The card gets the numbers with Core Signal as their source (`GrowthFacts`): the headcount now and
12 months ago with the change, and, from the read's whole record (PLAN-V30 choice 10), the
headcount in Australia, the 36-month line, the job ads' trend, the day it was read and the numbers
in a line. `with_growth_sign` adds the `fast_growth` sign when the headcount grew 20% or more in 12
months, or the company has 10 or more job ads open (`size.growth_numbers`, TBC with Levi). The
scoring judges that sign like any other. Everything after the read is pure code, so the same
numbers always give the same card. A read that gave no numbers leaves a line in the card's problems,
and the card says it apart (`LeadCard.growth_problem`, from `growth_problem_of`), so a company with
numbers, one without and one whose read failed are told apart.

`regrow` is `rejudge`'s part (PLAN-V30 choice 13): the card's numbers and Core Signal's sign as the
newest snapshot has them, so the sign can go as well as come. `growth_marks` gives the rules' marks
to other projects (`AppSpec.growth_marks`), like My accounts' free pass.

Nothing here ever raises, except a cancel: whatever goes wrong is a line in the card's problems.
"""

import asyncio
import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from pydantic import Field, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.context import CreditMeter, Origin, Signal
from apps.lead_finder.fields import CompanyFacts, TriggerFound
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.sanitize import clean_domain, one_line
from apps.lead_finder.sources import host_of, url_key
from apps.lead_finder.tables import CoreSignalDetails
from core.config import Settings
from core.coresignal.client import CREDITS_PER_COMPANY, CoreSignal
from core.coresignal.details import CoreSignalCompany
from core.coresignal.errors import CoreSignalError, CoreSignalTimeout
from core.coresignal.growth import (
    GrowthMarks,
    GrowthSnapshot,
    GrowthSummary,
    change_pct,
    growth_summary,
    meets_marks,
    newest_by_domain,
    save_snapshot,
)
from core.coresignal.growth import growth_words as sign_words
from core.coresignal.growth import same_company as same_company
from core.coresignal.record import GrowthRecord

log = logging.getLogger(__name__)

SOURCE = "core_signal"  # its id in size.growth_sources
SOURCE_NAME = "Core Signal"
# The link for its numbers on the card: Core Signal has no public page for each company
SOURCE_URL = "https://coresignal.com/"
PROBLEM = "Core Signal growth numbers"  # starts each line this step adds to the card's problems
STEP_SECONDS = 60.0  # the whole read, so a slow Core Signal can't hold a research for long
MAX_TEXT_CHARS = 120  # a name or a country: one line, cut after reading
MAX_SIGN_CHARS = 240


class GrowthFacts(GrowthSummary):
    """A company's growth numbers on the lead card (PLAN-V29 T2-3), with their source: the Growth
    part every screen shows (`GrowthSummary`, PLAN-V30 choice 10) and the card's own fields. A
    card made before PLAN-V30 has only the headcount now and 12 months ago, the change and the job
    ads: its other numbers are empty until `rejudge` reads the newest snapshot."""

    url: str = Field(description="A page about the source. It has no page for each company.")
    company: str | None = Field(description="The company's name as the source has it")
    website: str = Field(description="The website the source was asked by")
    added_sign: str | None = Field(
        description="The sign these numbers added, fast_growth, when the count grew 20% or more "
        "in 12 months or there are 10 or more job ads open (TBC with Levi). Empty when they "
        "added none."
    )


@dataclass
class GrowthLookup:
    """What the lookup found out about one company."""

    details: CoreSignalCompany | None = None
    from_saved: bool = False  # the numbers came from a saved copy, so they cost nothing
    credits_used: int = 0
    problems: list[str] = field(default_factory=list)
    # The read's whole record (PLAN-V30 choice 10): a new read's, or the fresh snapshot's. None
    # with an older saved copy, which keeps the headcounts and job ads only.
    record: GrowthRecord | None = None


def uses_core_signal() -> bool:
    """Whether the rules in use list Core Signal (`size.growth_sources`, or `trigger_sources` for
    the trigger, PLAN-V30 T2-2): the Lead Finder's hook for Admin's Health row
    (`AppSpec.uses_coresignal`, PLAN-V30 T1-2). Quick and free: the rules are read once."""
    criteria = load_rules().criteria
    return SOURCE in criteria.size.growth_sources or SOURCE in criteria.trigger_sources


def marks_of(rules: LeadFinderRules) -> GrowthMarks:
    """The rules' growth marks (`size.growth_numbers`, TBC with Levi) in core's shape."""
    numbers = rules.criteria.size.growth_numbers
    return GrowthMarks(
        headcount_change_pct=numbers.headcount_change_pct, open_jobs=numbers.open_jobs
    )


def growth_marks() -> GrowthMarks:
    """The Lead Finder's hook for other projects (`AppSpec.growth_marks`, PLAN-V30 T1-3): when
    saved numbers count as growth, like My accounts' free pass. Quick and free."""
    return marks_of(load_rules())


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

    What is saved comes first and costs nothing: the newest snapshot read since `since`, with its
    whole record (any purpose's read, PLAN-V30 choice 13), else the saved copy. Without either,
    Core Signal is asked (14 credits, taken from `credits` first) and the answer is saved for next
    time, with the month's growth snapshot. With no `client` only what is saved is used. The
    session's transaction is ended before Core Signal is asked, so no database connection is held
    while it answers. `run_id` is the run that asked, for Core Signal's call log."""
    domain = domain_of(website)
    if domain is None:
        return GrowthLookup()  # nothing to ask by: Core Signal finds a company by its website
    try:
        since = now - timedelta(days=settings.coresignal_details_fresh_days)
        snapshot = await newest_by_domain(session, domain)
        saved = await saved_details(session, domain, since)
        await session.rollback()
        if snapshot is not None and snapshot.read_at >= since:
            details = build_details(snapshot.record, domain, snapshot.read_at)
            return GrowthLookup(details, from_saved=True, record=snapshot.record)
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
    return GrowthLookup(details, credits_used=CREDITS_PER_COMPANY, record=record)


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


def change_in_12_months(now: int | None, before: int | None) -> float | None:
    """The change in per cent, to one decimal place: 250 to 310 gives 24.0. None when a count
    isn't known, or the count 12 months before was 0. The same sum as the growth summary's."""
    return change_pct(now, before)


def growth_for_card(
    details: CoreSignalCompany,
    company: str,
    rules: LeadFinderRules,
    record: GrowthRecord | None = None,
) -> tuple[GrowthFacts | None, str | None]:
    """The card's numbers from a saved or new copy, and a line for the problems when the copy is
    another company's: then its numbers aren't used. With the read's whole `record` (a new read
    or a snapshot), the card also gets the headcount in Australia, the monthly lines and the job
    ads' trend (PLAN-V30 choice 10); an older saved copy gives the headcounts and job ads only."""
    if not same_company(company, details.name):
        return None, (
            f"{PROBLEM}: Core Signal's record for {details.website} is {details.name}, another "
            "company, so its numbers aren't used."
        )
    # A record and the copy made from it (`build_details`) hold the same headcounts and job ads.
    numbers = record or GrowthRecord(
        name=details.name,
        country=details.country,
        headcount_now=details.headcount_now,
        headcount_year_ago=details.headcount_12m_ago,
        open_jobs=details.open_jobs,
    )
    summary = growth_summary(numbers, details.fetched_at)
    met = meets_marks(
        details.headcount_now, details.headcount_12m_ago, details.open_jobs, marks_of(rules)
    )
    return (
        GrowthFacts(
            **summary.model_dump(),
            url=SOURCE_URL,
            company=details.name,
            website=details.website,
            added_sign=rules.criteria.size.growth_numbers.sign if met else None,
        ),
        None,
    )


def record_grows(record: GrowthRecord, rules: LeadFinderRules) -> bool:
    """Whether a Core Signal read meets the rules' growth marks (`size.growth_numbers`, TBC with
    Levi): the test the card's sign and the trigger (PLAN-V30 T2-2) both use."""
    return meets_marks(
        record.headcount_now, record.headcount_year_ago, record.open_jobs, marks_of(rules)
    )


def record_words(record: GrowthRecord, rules: LeadFinderRules) -> str:
    """The sign's sentence for a read, with only the numbers that met their mark, like "Core
    Signal: its headcount grew 24% in 12 months (250 to 310)." """
    said = sign_words(
        record.headcount_now, record.headcount_year_ago, record.open_jobs, marks_of(rules)
    )
    return one_line(said, MAX_SIGN_CHARS)


def growth_words(growth: GrowthFacts, rules: LeadFinderRules) -> str:
    """The sign's sentence, with only the numbers that met their mark, like "Core Signal: its
    headcount grew 24% in 12 months (250 to 310), and it has 14 job ads open." """
    said = sign_words(
        growth.headcount_now, growth.headcount_12m_ago, growth.open_jobs, marks_of(rules)
    )
    return one_line(said, MAX_SIGN_CHARS)


def read_day(read_at: datetime) -> str:
    """The day of a read, as a sign's date: its UTC day, so a sign from the same read always has
    the same date, whichever path made it."""
    return read_at.astimezone(UTC).date().isoformat()


def growth_sign(growth: GrowthFacts | None, rules: LeadFinderRules) -> TriggerFound | None:
    """The sign the numbers add, or None. Dated the day Core Signal was read, so it ages like any
    sign, and confirmed: the numbers are Core Signal's own."""
    if growth is None or growth.added_sign is None:
        return None
    return TriggerFound(
        id=growth.added_sign,
        what_happened=growth_words(growth, rules),
        date=read_day(growth.read_at),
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
    return facts if sign is None else with_signs(facts, [sign])


def with_signs(facts: CompanyFacts, signs: Sequence[TriggerFound]) -> CompanyFacts:
    """The facts with these code-made signs beside the others. A sign with the same id, link and
    date as one the facts have isn't added again."""
    seen = {(item.id, url_key(item.source_url), item.date) for item in facts.triggers}
    added: list[TriggerFound] = []
    for sign in signs:
        key = (sign.id, url_key(sign.source_url), sign.date)
        if key not in seen:
            seen.add(key)
            added.append(sign)
    return facts.model_copy(update={"triggers": [*facts.triggers, *added]}) if added else facts


# --- Found by Core Signal (PLAN-V30 T2-2) --------------------------------------------------------


def is_core_signal_link(url: str | None) -> bool:
    """A link to Core Signal's own page, which only this code makes: the link of every sign and
    company Core Signal's numbers give (it has no public page for each company)."""
    return bool(url) and url_key(url or "") == url_key(SOURCE_URL)


def with_trigger_signs(
    facts: CompanyFacts, signals: Sequence[Signal], rules: LeadFinderRules
) -> CompanyFacts:
    """The facts with the sign each company Core Signal found came with (the trigger, PLAN-V30
    T2-2): confirmed, since its numbers are Core Signal's own read, and never "from the search".
    It sits beside a sign Claude found, like the growth numbers' own (`with_growth_sign`), which
    is the same sign when the research reads the same snapshot, so it isn't added twice."""
    known = {item.id for item in rules.criteria.triggers.every}
    signs = [
        TriggerFound(
            id=signal.trigger_id,
            what_happened=one_line(signal.what_happened, MAX_SIGN_CHARS),
            date=signal.date or signal.published,
            source_url=SOURCE_URL,
            label="confirmed",
        )
        for signal in signals
        if is_core_signal_link(signal.url) and signal.trigger_id in known
    ]
    return with_signs(facts, signs)


# --- A read that gave no numbers (PLAN-V30 T1-1) ------------------------------------------------


def growth_problem_of(problems: Sequence[str]) -> str | None:
    """Why the card has no growth numbers, from its problems: the first line this step added,
    without its start, like "Core Signal took too long. It didn't answer in time." None when no
    line says one (Core Signal is off, wasn't asked, or doesn't know the company)."""
    start = f"{PROBLEM}: "
    for line in problems:
        if isinstance(line, str) and line.startswith(start):
            words = line.removeprefix(start).strip()
            if words:
                return words[:1].upper() + words[1:]
    return None


def growth_problem_in(card: Mapping[str, Any]) -> str | None:
    """`growth_problem_of` for a saved card's JSON: None when the card has numbers."""
    if card.get("growth") is not None:
        return None
    problems = card.get("problems")
    return growth_problem_of(problems) if isinstance(problems, list) else None


# --- The newest snapshot, for rejudge (PLAN-V30 choice 13) --------------------------------------


@dataclass(frozen=True)
class Regrown:
    """A card's facts and growth numbers as the newest snapshot has them."""

    facts: CompanyFacts
    growth: GrowthFacts | None
    sign_was: bool  # the card had Core Signal's sign before
    sign_now: bool  # and has it now


def is_our_sign(sign: TriggerFound) -> bool:
    """A sign these numbers added: its link is Core Signal's own page, which no web page Claude
    reads has."""
    return url_key(sign.source_url) == url_key(SOURCE_URL)


def regrow(
    facts: CompanyFacts,
    growth: GrowthFacts | None,
    snapshot: GrowthSnapshot,
    company: str,
    rules: LeadFinderRules,
) -> Regrown | None:
    """The facts and the card's growth numbers with the newest snapshot, or None when it is no
    newer than the card's own read. Core Signal's sign from the older numbers is taken out first,
    then the newest numbers' sign is added when they meet the marks, so a sign can go as well as
    come. A snapshot of another company leaves the card with no numbers and no sign, as a research
    would. Pure code: the caller reads the snapshot, for free."""
    if growth is not None and snapshot.read_at < growth.read_at:
        return None
    sign_was = any(is_our_sign(sign) for sign in facts.triggers)
    kept = facts.model_copy(
        update={"triggers": [sign for sign in facts.triggers if not is_our_sign(sign)]}
    )
    details = build_details(snapshot.record, snapshot.domain, snapshot.read_at)
    new_growth, _ = growth_for_card(details, company, rules, record=snapshot.record)
    new_facts = with_growth_sign(kept, new_growth, rules)
    sign_now = any(is_our_sign(sign) for sign in new_facts.triggers)
    return Regrown(new_facts, new_growth, sign_was, sign_now)
