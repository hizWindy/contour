"""Core Signal's growth numbers for one company: its headcount now and 12 months ago, and its open
jobs (PLAN-V29 T2-3, choice 14). Built, but off.

It is asked only while `core_signal` is listed in `size.growth_sources` (criteria.yaml) and the
Core Signal key is set. With either missing, nothing is asked and nothing is said. The research
asks in step 5, once it knows the website: Core Signal finds a company by its website, so a company
with no known website isn't asked. Only the website goes to Core Signal, never a name.

**A HubSpot company's website never goes** while `coresignal_hubspot_ok` is off (PLAN-V29's L5,
open with Levi): the one rule every caller asks, core/coresignal/privacy.py. The research asks it
after its HubSpot match (`kept_from_core_signal`): a company is a HubSpot company when it came
from HubSpot, the match gave it a HubSpot id, or its website's domain is a HubSpot company's in
our copy. A maybe (`possible_match`) names no company, so it has no HubSpot id, but it is held
back too: the rule fails closed (PLAN-V30's review, TBC with Al-khair). Then nothing is paid
for and no job ad is searched: its saved numbers are shown, free, and with none the card says
why (`HUBSPOT_WAITING`, or `HUBSPOT_MAYBE_WAITING` for a maybe), calmly: its Growth part is
none, not failed (`growth_state_of`), since nothing failed.

The same company is paid for once a month: the answer is saved (`CoreSignalDetails`, by website)
and used again until it is older than `coresignal_details_fresh_days`. A run spends at most
`coresignal_max_credits_per_run` credits (`CreditMeter`), 14 a company, and every call together
at most the month's budget (`coresignal_monthly_credits`, the client's check, PLAN-V30 T1-2). A
slow answer is never asked again, and its credits stay counted, since it may have been charged;
so do a 5xx and a connection lost after the request was sent (PLAN-V30's review, TBC with T1-4).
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
and the card says it apart (`LeadCard.growth_problem`, from `growth_problem_of`, and
`LeadCard.growth_state`, from `growth_state_of`), so a company with numbers, one without and one
whose read failed are told apart.

`regrow` is `rejudge`'s part (PLAN-V30 choice 13): the card's numbers and Core Signal's sign as the
newest snapshot has them, so the sign can go as well as come, when that snapshot was read in the
last `REGROW_DAYS` (92, as My accounts; TBC with Levi, L5). `growth_marks` gives the rules' marks
to other projects (`AppSpec.growth_marks`), like My accounts' free pass.

Nothing here ever raises, except a cancel: whatever goes wrong is a line in the card's problems.
"""

import asyncio
import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any, Final

from pydantic import ConfigDict, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.context import CreditMeter, Origin, Signal
from apps.lead_finder.coresignal_signs import (
    JOBS_PROBLEM,
    Headcounts,
    can_pay,
    funding_sign,
    grows,
    growth_sentence,
    headcount_change,
    headcounts,
    leader_sign,
    location_sign,
    office_roles_sign,
    record_headcounts,
    with_boosters,
    year_before,
)
from apps.lead_finder.coresignal_signs import (
    SOURCE_NAME as SOURCE_NAME,
)
from apps.lead_finder.coresignal_signs import (
    SOURCE_URL as SOURCE_URL,
)
from apps.lead_finder.coresignal_signs import (
    read_day as read_day,
)
from apps.lead_finder.fields import BoosterFound, CompanyFacts, TriggerFound
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.sanitize import clean_domain, one_line
from apps.lead_finder.scoring import HeadcountChange
from apps.lead_finder.sources import host_of, url_key
from apps.lead_finder.tables import CoreSignalDetails
from core.api.models import no_default_in_types, optional_in_types
from core.config import Settings
from core.coresignal.client import CREDITS_PER_COMPANY, CoreSignal
from core.coresignal.details import CoreSignalCompany
from core.coresignal.errors import CoreSignalError
from core.coresignal.growth import (
    GrowthMarks,
    GrowthSnapshot,
    GrowthState,
    GrowthSummary,
    change_pct,
    growth_summary,
    newest_by_domain,
    read_on_of,
    save_snapshot,
    snapshots_of,
)
from core.coresignal.growth import same_company as same_company
from core.coresignal.privacy import held_back
from core.coresignal.record import GrowthRecord

log = logging.getLogger(__name__)

SOURCE = "core_signal"  # its id in size.growth_sources
PROBLEM = "Core Signal growth numbers"  # starts each line this step adds to the card's problems
STEP_SECONDS = 60.0  # the whole read, so a slow Core Signal can't hold a research for long
MAX_TEXT_CHARS = 120  # a name or a country: one line, cut after reading
MAX_SIGN_CHARS = 240
# `regrow` (rejudge) uses a snapshot read in the last this many days only, counted in Melbourne
# days: an older one changes no sign and no number on a card. The same as My accounts' growth
# reason (`GROWTH_DAYS`). TBC with Levi (L5).
REGROW_DAYS: Final = 92
# The card's words while the privacy rule keeps a HubSpot company from Core Signal (PLAN-V29's L5):
# with no saved numbers, and beside saved numbers, for the job ads that weren't searched. Without
# its start, the first is the Growth part's calm reason (`growth_problem_of`), with state none.
HUBSPOT_WAITING: Final = (
    f"{PROBLEM}: the company is in HubSpot, so its numbers were not read. HubSpot companies go to "
    "Core Signal only after Levi's OK."
)
JOBS_HUBSPOT_WAITING: Final = (
    f"{JOBS_PROBLEM}: the company is in HubSpot, so they weren't searched. HubSpot companies go to "
    "Core Signal only after Levi's OK."
)
# The same calm words for a maybe (an unsure HubSpot match), which is held back too while the
# switch is off (PLAN-V30's review, TBC with Al-khair): it may be a HubSpot company, not surely.
HUBSPOT_MAYBE_WAITING: Final = (
    f"{PROBLEM}: the company may be in HubSpot, so its numbers were not read. HubSpot companies "
    "go to Core Signal only after Levi's OK."
)
JOBS_HUBSPOT_MAYBE_WAITING: Final = (
    f"{JOBS_PROBLEM}: the company may be in HubSpot, so they weren't searched. HubSpot companies "
    "go to Core Signal only after Levi's OK."
)
# The lines that say the privacy rule kept a read back: nothing failed, so the Growth part is calm
WAITING_LINES: Final = frozenset({HUBSPOT_WAITING, HUBSPOT_MAYBE_WAITING})


class GrowthFacts(GrowthSummary):
    """A company's growth numbers on the lead card (PLAN-V29 T2-3), with their source: the Growth
    part every screen shows (`GrowthSummary`, PLAN-V30 choice 10) and the card's own fields. A
    card made before PLAN-V30 has only the headcount now and 12 months ago, the change and the job
    ads: its other numbers are empty until `rejudge` reads the newest snapshot."""

    # PLAN-V30 T2-4's field is left out of `required` in the website's types, so a screen's test
    # data written before it still type-checks. The API always sends it.
    model_config = ConfigDict(json_schema_extra=optional_in_types("headcount_au_12m_ago"))

    url: str = Field(description="A page about the source. It has no page for each company.")
    company: str | None = Field(description="The company's name as the source has it")
    website: str = Field(description="The website the source was asked by")
    added_sign: str | None = Field(
        description="The sign these numbers added, fast_growth, when the count grew 20% or more "
        "in 12 months or there are 10 or more job ads open (TBC with Levi). The count is the "
        "one in Australia when Core Signal has it (PLAN-V30 T2-4). Empty when they added none."
    )
    headcount_au_12m_ago: int | None = Field(
        None,
        description="The headcount in Australia 12 months before, when Core Signal has it (PLAN-"
        "V30 T2-4). With `headcount_au`, the fast growth sign and the shrinking dampener count "
        "Australia first",
        json_schema_extra=no_default_in_types,
    )


def facts_headcounts(growth: GrowthFacts) -> Headcounts:
    """The card's headcounts for the growth rules: Australia's when both are known (PLAN-V30
    T2-4), else the whole company's."""
    return headcounts(
        growth.headcount_now,
        growth.headcount_12m_ago,
        growth.headcount_au,
        growth.headcount_au_12m_ago,
        growth.au_scope,
    )


def growth_headcount(growth: GrowthFacts | None) -> HeadcountChange | None:
    """What the shrinking dampener reads from a card's growth numbers (PLAN-V30 T2-4,
    `scoring.judge`'s `headcount`), or None without them."""
    if growth is None:
        return None
    return headcount_change(facts_headcounts(growth), growth.read_at)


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


def wants_growth(rules: LeadFinderRules) -> bool:
    """Whether the Lead Finder uses Core Signal's growth numbers at all: `core_signal` is listed
    in `size.growth_sources`. Whether one company's website may go to Core Signal is the privacy
    rule's (`kept_from_core_signal`); its saved numbers are free to show either way. The key is
    not checked here: the caller makes a client only when this is true, and does nothing without
    a key."""
    return SOURCE in rules.criteria.size.growth_sources


async def kept_from_core_signal(
    session: AsyncSession,
    settings: Settings,
    *,
    origin: Origin,
    hubspot_id: str | None,
    website: str | None,
    maybe: bool = False,
) -> bool:
    """Whether the one rule (core/coresignal/privacy.py) keeps this company from Core Signal: it
    came from HubSpot, has a HubSpot id (`hubspot_id`: the research's own match, which can be
    sure where the run's choice saw only a maybe), its website's domain is a HubSpot company's
    in our copy, or the match is a maybe (`maybe`, PLAN-V30's review, TBC with Al-khair), while
    HubSpot companies may not go (PLAN-V29's L5, open with Levi). Free: one query. When it can't
    be checked, the company is kept back: the rule fails closed, and the lead is still saved."""
    try:
        return await held_back(
            session,
            settings,
            from_hubspot=origin == "hubspot",
            hubspot_id=hubspot_id,
            domain=domain_of(website),
            maybe=maybe,
        )
    except Exception as error:  # never sends a HubSpot company on a bug, and never loses the lead
        log.warning("coresignal_privacy_unchecked", extra={"reason": type(error).__name__})
        await session.rollback()
        return True


def domain_of(website: str | None) -> str | None:
    """The bare domain Core Signal is asked by: 'https://www.Northwind.com.au/about' gives
    'northwind.com.au'. None for no website, or text that isn't one."""
    if not website:
        return None
    return clean_domain(website) or clean_domain(host_of(website))


def build_details(record: GrowthRecord, asked: str, now: datetime) -> CoreSignalCompany:
    """The numbers as we keep them, with the company's own details when the read has them
    (PLAN-V34 T5-1: a new read's; a snapshot has none). The text is Core Signal's, so it is cut
    and cleaned (record.py cleans the details)."""
    return CoreSignalCompany(
        website=asked,
        name=one_line(record.name, MAX_TEXT_CHARS) or None,
        country=one_line(record.country, MAX_TEXT_CHARS) or None,
        headcount_now=record.headcount_now,
        headcount_12m_ago=record.headcount_year_ago,
        open_jobs=record.open_jobs,
        fetched_at=now,
        company=record.details,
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
            if saved is not None and saved.company is not None:
                # A snapshot keeps company numbers only: the details come from the saved copy
                details = details.model_copy(update={"company": saved.company})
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
    except CoreSignalError as error:
        problems = [f"{PROBLEM}: {error.title}. {error.detail}"]
        if error.maybe_charged:
            # A timeout, a 5xx or a connection lost after it was sent may have been charged: it
            # isn't asked again, and its credits stay counted (PLAN-V30's review, TBC with T1-4).
            return GrowthLookup(credits_used=CREDITS_PER_COMPANY, problems=problems)
        credits.give_back(CREDITS_PER_COMPANY)  # refused before any charge: nothing was charged
        return GrowthLookup(problems=problems)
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
    ads' trend (PLAN-V30 choice 10); an older saved copy gives the headcounts and job ads only.
    The growth marks count the headcount in Australia first (PLAN-V30 T2-4)."""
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
    met = grows(record_headcounts(numbers), details.open_jobs, marks_of(rules))
    return (
        GrowthFacts(
            **summary.model_dump(),
            url=SOURCE_URL,
            company=details.name,
            website=details.website,
            added_sign=rules.criteria.size.growth_numbers.sign if met else None,
            headcount_au_12m_ago=year_before(numbers.headcount_au_by_month),
        ),
        None,
    )


def record_grows(record: GrowthRecord, rules: LeadFinderRules) -> bool:
    """Whether a Core Signal read meets the rules' growth marks (`size.growth_numbers`, TBC with
    Levi), Australia first (PLAN-V30 T2-4): the test the card's sign and the trigger (PLAN-V30
    T2-2) both use."""
    return grows(record_headcounts(record), record.open_jobs, marks_of(rules))


def record_words(record: GrowthRecord, rules: LeadFinderRules) -> str:
    """The sign's sentence for a read, with only the numbers that met their mark, like "Core
    Signal: its headcount in Australia grew 24% in 12 months (230 to 285)." """
    return growth_sentence(record_headcounts(record), record.open_jobs, marks_of(rules))


def growth_words(growth: GrowthFacts, rules: LeadFinderRules) -> str:
    """The sign's sentence, with only the numbers that met their mark, like "Core Signal: its
    headcount grew 24% in 12 months (250 to 310), and it has 14 job ads open." """
    return growth_sentence(facts_headcounts(growth), growth.open_jobs, marks_of(rules))


def growth_sign(growth: GrowthFacts | None, rules: LeadFinderRules) -> TriggerFound | None:
    """The sign the numbers add, or None. Dated the Melbourne day Core Signal was read, the day
    the card shows (`read_on`), so it ages like any sign; and confirmed: the numbers are Core
    Signal's own."""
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
    company Core Signal's numbers give (it has no public page for each company). Core Signal's
    site is on the blocked list (`source_domains.code_only`, PLAN-V30's review), so no link of
    Claude's there passes discovery's, the rivals' or the research's checks."""
    return bool(url) and url_key(url or "") == url_key(SOURCE_URL)


def with_trigger_signs(
    facts: CompanyFacts, signals: Sequence[Signal], rules: LeadFinderRules
) -> CompanyFacts:
    """The facts with the sign each company Core Signal found came with (the trigger, PLAN-V30
    T2-2): confirmed, since its numbers are Core Signal's own read, and never "from the search".
    It sits beside a sign Claude found, like the growth numbers' own (`with_growth_sign`), which
    is the same sign when the research reads the same snapshot, so it isn't added twice.

    Only the trigger's own sign counts: the growth numbers' sign (`size.growth_numbers.sign`)
    with Core Signal's page as its link, which only the trigger's code makes (`found_of`). Any
    other sign with that link is left out, whatever made it (PLAN-V30's review)."""
    own = rules.criteria.size.growth_numbers.sign
    signs = [
        TriggerFound(
            id=signal.trigger_id,
            what_happened=one_line(signal.what_happened, MAX_SIGN_CHARS),
            date=signal.date or signal.published,
            source_url=SOURCE_URL,
            label="confirmed",
        )
        for signal in signals
        if is_core_signal_link(signal.url) and signal.trigger_id == own
    ]
    return with_signs(facts, signs)


# --- More signs from Core Signal, in the research (PLAN-V30 T2-4) --------------------------------


@dataclass
class MoreSigns:
    """The signs and boosters Core Signal's numbers add to a card beyond fast growth, and the lines
    for its problems."""

    signs: list[TriggerFound] = field(default_factory=list)
    boosters: list[BoosterFound] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)


def kept_office_roles(facts: CompanyFacts, rules: LeadFinderRules) -> list[TriggerFound]:
    """The office roles sign on a card's facts (PLAN-V30 T2-4): it came from a paid job ad search,
    so a re-fill, which pays for nothing, keeps it."""
    sign_id = rules.criteria.core_signal_signs.office_roles.sign
    return [sign for sign in facts.triggers if is_our_sign(sign) and sign.id == sign_id]


async def location_of(
    session: AsyncSession, domain: str, rules: LeadFinderRules
) -> TriggerFound | None:
    """The new location sign from the company's two newest snapshots (`location_sign`), free. The
    session's transaction is ended after, so no connection is held."""
    try:
        newest = await snapshots_of(session, domain, limit=2)
    finally:
        await session.rollback()
    if len(newest) < 2:
        return None
    return location_sign(newest[0], newest[1], rules)


async def more_signs(
    client: CoreSignal | None,
    session: AsyncSession,
    *,
    website: str | None,
    record: GrowthRecord | None,
    rules: LeadFinderRules,
    credits: CreditMeter,
    today: date,
    run_id: uuid.UUID | None = None,
) -> MoreSigns:
    """The research's other Core Signal signs, once its growth numbers are on the card: a capital
    raise, "can pay" and a new leader from the read's `record` (free), a new office or city from the
    two newest snapshots (free), and the office roles from a job ad search (free, then up to 5 ads
    at 1 credit each, from `credits`; only with a `client`, so never on a re-fill). Never raises,
    except a cancel: a failure is a line in the problems."""
    found = MoreSigns()
    if record is not None:
        found.signs += record_signs(record, rules, today)
        found.boosters += record_boosters(record, rules, today)
    domain = domain_of(website)
    if domain is None:
        return found
    try:
        location = await location_of(session, domain, rules)
        if location is not None:
            found.signs.append(location)
        if client is not None:
            async with asyncio.timeout(STEP_SECONDS):
                sign, problems = await office_roles_sign(
                    client, domain, rules, credits, today, run_id=run_id
                )
            found.problems += problems
            if sign is not None:
                found.signs.append(sign)
    except TimeoutError:
        found.problems.append(f"{JOBS_PROBLEM}: Core Signal took too long.")
    except Exception as error:  # a bug here must not lose a lead the research has paid for
        log.warning("coresignal_more_signs_failed", extra={"reason": type(error).__name__})
        found.problems.append(f"{JOBS_PROBLEM}: they couldn't be read.")
    return found


# --- A read that gave no numbers (PLAN-V30 T1-1) ------------------------------------------------


def _growth_line(problems: Sequence[str]) -> str | None:
    """The first line this step added to the card's problems that says something, or None."""
    start = f"{PROBLEM}: "
    for line in problems:
        if isinstance(line, str) and line.startswith(start) and line.removeprefix(start).strip():
            return line
    return None


def growth_problem_of(problems: Sequence[str]) -> str | None:
    """Why the card has no growth numbers, from its problems: the first line this step added,
    without its start, like "Core Signal took too long. It didn't answer in time." None when no
    line says one (Core Signal is off, wasn't asked, or doesn't know the company)."""
    line = _growth_line(problems)
    if line is None:
        return None
    words = line.removeprefix(f"{PROBLEM}: ").strip()
    return words[:1].upper() + words[1:]


def growth_state_of(has_numbers: bool, problems: Sequence[str]) -> GrowthState:
    """The card's Growth part, as the company page's says it (`GrowthPart.state`): numbers, when
    the card has them; failed, when the newest try gave none and a line says why (a timeout, a
    run's credits used up, another company's record); none otherwise. A HubSpot company the
    privacy rule kept from Core Signal is none too, and so is a maybe it kept back: each waits
    for Levi's OK, and nothing failed, so its reason (`growth_problem_of`) is said calmly."""
    if has_numbers:
        return "numbers"
    line = _growth_line(problems)
    return "none" if line is None or line in WAITING_LINES else "failed"


def growth_problem_in(card: Mapping[str, Any]) -> str | None:
    """`growth_problem_of` for a saved card's JSON: None when the card has numbers."""
    if card.get("growth") is not None:
        return None
    problems = card.get("problems")
    return growth_problem_of(problems) if isinstance(problems, list) else None


def growth_state_in(card: Mapping[str, Any]) -> GrowthState:
    """`growth_state_of` for a saved card's JSON."""
    problems = card.get("problems")
    return growth_state_of(
        card.get("growth") is not None, problems if isinstance(problems, list) else []
    )


# --- The newest snapshot, for rejudge (PLAN-V30 choice 13) --------------------------------------


@dataclass(frozen=True)
class Regrown:
    """A card's facts and growth numbers as the newest snapshot has them."""

    facts: CompanyFacts
    growth: GrowthFacts | None
    sign_was: bool  # the card had Core Signal's sign before
    sign_now: bool  # and has it now
    # The card's line when the snapshot gave no numbers: its record is another company's. None
    # with numbers. `regrown_problems` puts it on the card, so `growth_problem` says it.
    problem: str | None = None


def regrown_problems(problems: Sequence[str], regrown: Regrown) -> list[str]:
    """The card's problems with the newest snapshot's outcome: the lines about the card's older
    Core Signal read (a timeout, a run's credits, another company's record, a HubSpot company that
    waits for Levi's OK) are taken out, since the snapshot replaced that read, and the snapshot's
    own line is added.
    So `growth_problem` says why the newest numbers aren't used, and a card that now has numbers
    keeps no old reason for having none. The job ad lines stay: `regrow` keeps the office roles."""
    start = f"{PROBLEM}: "
    kept = [line for line in problems if not line.startswith(start)]
    return kept if regrown.problem is None else [*kept, regrown.problem]


def is_our_sign(sign: TriggerFound) -> bool:
    """A sign Core Signal's numbers added: its link is Core Signal's own page, which no web page
    Claude reads has, and no link of Claude's passes the checks (the site is blocked)."""
    return is_core_signal_link(sign.source_url)


def record_signs(record: GrowthRecord, rules: LeadFinderRules, today: date) -> list[TriggerFound]:
    """The signs one read shows besides fast growth (PLAN-V30 T2-4): a recent capital raise and a
    new senior leader. Pure code, free."""
    signs = (funding_sign(record, rules, today), leader_sign(record, rules, today))
    return [sign for sign in signs if sign is not None]


def record_boosters(
    record: GrowthRecord, rules: LeadFinderRules, today: date
) -> list[BoosterFound]:
    """The boosters one read shows (PLAN-V30 T2-4): "can pay" after a recent capital raise."""
    booster = can_pay(record, rules, today)
    return [] if booster is None else [booster]


def _from_one_read(rules: LeadFinderRules) -> set[str]:
    """The signs one snapshot shows, so `regrow` makes them again: fast growth, a capital raise
    and a new leader. A new office needs two snapshots and the office roles a job ad search, so
    theirs stay as the research found them."""
    signs = rules.criteria.core_signal_signs
    return {rules.criteria.size.growth_numbers.sign, signs.funding.sign, signs.new_leader.sign}


def regrow(
    facts: CompanyFacts,
    growth: GrowthFacts | None,
    snapshot: GrowthSnapshot,
    company: str,
    rules: LeadFinderRules,
    *,
    today: date,
) -> Regrown | None:
    """The facts and the card's growth numbers with the newest snapshot, or None when it is no
    newer than the card's own read. Core Signal's signs from the older numbers are taken out
    first, then the newest numbers' signs are added when they meet their rules, so a sign can go
    as well as come: fast growth, a capital raise and a new leader (PLAN-V30 T2-4), and its "can
    pay". A snapshot of another company leaves the card with none and says so in `problem`, as a
    research's card does. Pure code: the caller reads the snapshot, for free.

    None too when the snapshot was read more than `REGROW_DAYS` (92) Melbourne days before
    `today`: old numbers are no news, so they add, change or take away no sign, and a year-old
    read can't add fast growth to a card with no numbers. The card then keeps the numbers, words
    and signs it already shows, from its own read, however old; none is copied from the old
    snapshot."""
    if (today - read_on_of(snapshot.read_at)).days > REGROW_DAYS:
        return None
    if growth is not None and snapshot.read_at < growth.read_at:
        return None
    growth_sign_id = rules.criteria.size.growth_numbers.sign
    remade = _from_one_read(rules)
    sign_was = any(is_our_sign(sign) and sign.id == growth_sign_id for sign in facts.triggers)
    kept = facts.model_copy(
        update={
            "triggers": [
                sign for sign in facts.triggers if not (is_our_sign(sign) and sign.id in remade)
            ],
            "boosters": [
                booster for booster in facts.boosters if not is_core_signal_link(booster.source_url)
            ],
        }
    )
    details = build_details(snapshot.record, snapshot.domain, snapshot.read_at)
    new_growth, other_company = growth_for_card(details, company, rules, record=snapshot.record)
    new_facts = with_growth_sign(kept, new_growth, rules)
    if new_growth is not None:
        new_facts = with_signs(new_facts, record_signs(snapshot.record, rules, today))
        new_facts = with_boosters(new_facts, record_boosters(snapshot.record, rules, today))
    sign_now = any(is_our_sign(sign) and sign.id == growth_sign_id for sign in new_facts.triggers)
    return Regrown(new_facts, new_growth, sign_was, sign_now, problem=other_company)
