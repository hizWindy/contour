"""The rule for a company's ABN record (PLAN-V34 T6-2, choice 41, and the Risks line "A wrong ABN").

1. An ABN from the company's own site comes first: one a page of its own website shows after the
   word ABN, in what the research already read, that passes the checksum. Its record is read by
   the ABN, with no name check: the card's Check says when the official name differs. Two
   different ABNs on its own site say nothing for sure, so the name search is tried instead.
2. Otherwise a search by name, taken only when a name on the register is the same as one of the
   lead's (`numbers.name_key`: case, punctuation and words like "Pty Ltd" don't count) and its
   state is the lead's. Two ABNs that fit and are both active say nothing for sure. One active
   ABN wins over cancelled ones of the same name, like an old company's.
3. Anything else is "Not known".

Every answer is saved for a month (`FRESH_DAYS`), "no record" and "no sure match" too, so a run
asks the ABR once. No database connection is held while ABN Lookup answers. The whole lookup has a
short time limit (`STEP_SECONDS`), and it never raises, but for a cancel: a failure is "Not
known", with one plain line for the card's problems. It changes no score and no result.
"""

import asyncio
import contextlib
import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Final, Literal

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from core.abn.client import AbnLookup, AbnLookupError, AbnLookupRefused, AbnRecord, AbnStatus
from core.abn.numbers import name_key, own_site_abns
from core.abn.store import SavedRecord, save_record, save_search, saved_record, saved_search

log = logging.getLogger(__name__)

FRESH_DAYS: Final = 30  # a saved answer is used for a month, like Signal Hire's details
STEP_SECONDS: Final = 12.0  # the whole lookup, every request together
MAX_CANDIDATES: Final = 3  # more ABNs with the same name and state say nothing for sure
PROBLEM: Final = "ABN Lookup"  # starts each line this step adds to the card's problems
NOT_KNOWN: Final = "The company's ABN record is not known."
TOO_SLOW: Final = f"{PROBLEM} took too long. {NOT_KNOWN}"
FAILED: Final = f"{PROBLEM} couldn't be read this time. {NOT_KNOWN}"

HowFound = Literal["own_site", "name_search"]


class AbnFacts(BaseModel):
    """The company's record on ABN Lookup, for the lead card's Facts (PLAN-V34 T6-2): "Trading
    since 2009 · 17 years · ABN Lookup"."""

    number: str = Field(description="The ABN: 11 digits, no spaces, like 51824753556")
    official_name: str = Field(
        description="The official (entity) name, as ABN Lookup writes it, often in capitals, "
        "like NORTHWIND ADVISORY PTY LTD"
    )
    status: AbnStatus = Field(
        description="active or cancelled. A cancelled ABN is not trading, and the card says so."
    )
    status_since: date | None = Field(
        description="When the status began. For an active ABN, the day it became active (the "
        "year in 'Trading since 2009'); for a cancelled one, the day it was cancelled. Empty "
        "when ABN Lookup gave no day."
    )
    years_trading: int | None = Field(
        description="Whole years from `status_since` to the day of the research, like 17. Only "
        "for an active ABN: empty for a cancelled one, or with no day."
    )
    entity_type: str | None = Field(
        description="The kind of entity, as ABN Lookup words it, like Australian Private Company"
    )
    state: str | None = Field(
        description="The state of its main business location, like VIC. Empty when not known."
    )
    how_found: HowFound = Field(
        description="own_site: a page of the company's own website shows the ABN (`source_url`). "
        "name_search: ABN Lookup's search by name found one ABN with the same name as the lead "
        "('Pty Ltd', case and punctuation aside) in the lead's state."
    )
    source_url: str | None = Field(
        description="The company's own page that shows the ABN. Empty for a name search."
    )
    name_differs: bool = Field(
        description="True when the official name isn't the lead's name ('Pty Ltd', case and "
        "punctuation aside), so the card's Check says ABN Lookup's name"
    )
    read_at: datetime = Field(
        description="When ABN Lookup was asked. A saved answer keeps its own."
    )


@dataclass(frozen=True)
class AbnAsk:
    """What the research gives the lookup."""

    names: tuple[str, ...]  # the lead's names: the one the card shows first
    state: str | None  # the lead's state, like VIC; None: no name search
    website: str | None  # the company's own website, like northwind.com.au
    pages: tuple[tuple[str, str], ...] = ()  # each page the research read: its link and its note
    may_search: bool = True  # whether a name may go to ABN Lookup


@dataclass(frozen=True)
class AbnOutcome:
    facts: AbnFacts | None = None  # None: "Not known"
    problem: str | None = None  # one line for the card's problems, when ABN Lookup failed


def whole_years(start: date, today: date) -> int | None:
    """Whole years from `start` to `today`, like 17 from 2 Nov 2009 to 6 Dec 2026. None when
    `start` is after `today`."""
    if start > today:
        return None
    return today.year - start.year - ((today.month, today.day) < (start.month, start.day))


async def look_up_abn(
    client: AbnLookup, session: AsyncSession, ask: AbnAsk, *, now: datetime, today: date
) -> AbnOutcome:
    """The company's ABN record by the rule above, or "Not known". Never raises, but for a
    cancel."""
    try:
        async with asyncio.timeout(STEP_SECONDS):
            facts = await _look_up(client, session, ask, now=now, today=today)
    except TimeoutError:
        await _end(session)
        return AbnOutcome(problem=TOO_SLOW)
    except AbnLookupRefused as error:
        await _end(session)
        return AbnOutcome(problem=f"{error.title}. {NOT_KNOWN} {error.detail}")
    except AbnLookupError as error:
        await _end(session)
        return AbnOutcome(problem=f"{error.title}. {error.detail} {NOT_KNOWN}")
    except Exception as error:  # a bug here must never lose the lead
        log.warning("abn_lookup_failed", extra={"reason": type(error).__name__})
        await _end(session)
        return AbnOutcome(problem=FAILED)
    return AbnOutcome(facts)


async def _end(session: AsyncSession) -> None:
    """Ends the transaction a failure may have left open. A session that can't is left to the
    caller's own save, which reports it."""
    with contextlib.suppress(Exception):
        await session.rollback()


async def _look_up(
    client: AbnLookup, session: AsyncSession, ask: AbnAsk, *, now: datetime, today: date
) -> AbnFacts | None:
    since = now - timedelta(days=FRESH_DAYS)
    own = own_site_abns(ask.pages, ask.website)
    if len(own) == 1:
        ((abn, url),) = own.items()
        found = await _record(client, session, abn, since, now)
        if found.record is not None:
            return _facts(found.record, found.read_at, ask, "own_site", url, today)
    if not ask.may_search or ask.state is None:
        return None
    tried: set[str] = set()
    for name in ask.names:
        key = name_key(name)
        if not key or key in tried:
            continue
        tried.add(key)
        match = await _by_name(client, session, name, key, ask.state, since, now)
        if match is not None and match.record is not None:
            return _facts(match.record, match.read_at, ask, "name_search", None, today)
    return None


async def _record(
    client: AbnLookup, session: AsyncSession, abn: str, since: datetime, now: datetime
) -> SavedRecord:
    """The record of `abn`: the saved one when it is under a month old, else ABN Lookup's,
    saved for next time."""
    saved = await saved_record(session, abn, since)
    await session.rollback()  # no connection waits on ABN Lookup
    if saved is not None:
        return saved
    record = await client.abn_record(abn)
    await save_record(session, abn, record, now)
    await session.commit()
    return SavedRecord(record, now)


def _fits(record: AbnRecord | None, state: str) -> bool:
    return record is not None and (record.state is None or record.state == state)


async def _by_name(
    client: AbnLookup,
    session: AsyncSession,
    name: str,
    key: str,
    state: str,
    since: datetime,
    now: datetime,
) -> SavedRecord | None:
    """The one ABN whose name on the register is the same as `name` (its `key`) in `state`, or
    None. The answer, a match or none, is saved for a month."""
    saved = await saved_search(session, key, state, since)
    await session.rollback()  # no connection waits on ABN Lookup
    if saved is not None:
        if saved.abn is None:
            return None
        found = await _record(client, session, saved.abn, since, now)
        return found if _fits(found.record, state) else None
    hits = await client.search_names(name)
    candidates = list(
        dict.fromkeys(
            hit.abn
            for hit in hits
            if hit.current and hit.state == state and name_key(hit.name) == key
        )
    )
    chosen: SavedRecord | None = None
    if 0 < len(candidates) <= MAX_CANDIDATES:
        reads = [await _record(client, session, abn, since, now) for abn in candidates]
        fits = [read for read in reads if _fits(read.record, state)]
        active = [read for read in fits if read.record and read.record.status == "active"]
        pick = active or fits
        if len(pick) == 1:
            chosen = pick[0]
    abn = chosen.record.abn if chosen is not None and chosen.record is not None else None
    await save_search(session, key, state, abn, now)
    await session.commit()
    return chosen


def _facts(
    record: AbnRecord,
    read_at: datetime,
    ask: AbnAsk,
    how: HowFound,
    url: str | None,
    today: date,
) -> AbnFacts:
    active = record.status == "active"
    since = record.status_since
    return AbnFacts(
        number=record.abn,
        official_name=record.name,
        status=record.status,
        status_since=since,
        years_trading=whole_years(since, today) if active and since is not None else None,
        entity_type=record.entity_type,
        state=record.state,
        how_found=how,
        source_url=url,
        name_differs=bool(ask.names) and name_key(record.name) != name_key(ask.names[0]),
        read_at=read_at,
    )
