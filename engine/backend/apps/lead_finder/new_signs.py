"""A HubSpot company a Find new leads run leaves out keeps its sign (PLAN-V36 T2-4, choice 9).

A run leaves out every company already in HubSpot (choice 5): from our copy before research, or
by the live check just before it (choice 6). When discovery found fresh news about one, the news
isn't lost. Each fresh sign is saved as a memory note about the company, under its HubSpot name
and with its news link: the notes the company's Companies panel already shows. The note's meta
has `NEW_SIGN_FOR`, the HubSpot id, so the Companies list marks the company "New sign" and can
keep only those (`core/company_leads.py`).

- **Fresh:** the page's date, else the event's (as the note's date), is within `NEW_SIGN_DAYS`
  of the run's day, and not after it. An undated sign isn't fresh (TBC), and nor is news that the
  company has already picked its next office (PLAN-V29 T1-1).
- **Never saved:** a link already noted under that name, a link that isn't plain http(s), a
  property tool's feed (its facts never become notes, PLAN-V16 T1-8), or Core Signal's numbers.
- **Free, and never in the way:** no Claude, no HubSpot call, one memory write. A failure is
  logged with its kind only, and the run goes on.
"""

import logging
import uuid
from collections.abc import Callable, Sequence
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from datetime import date
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.context import Signal
from apps.lead_finder.coresignal_company import is_core_signal_link
from apps.lead_finder.research import known_note_urls
from apps.lead_finder.rules import LeadFinderRules
from apps.lead_finder.sanitize import one_line, safe_http_url
from apps.lead_finder.scoring import parse_date
from apps.lead_finder.sources import tool_of
from core.company_leads import NEW_SIGN_DAYS, NEW_SIGN_FOR
from core.memory.embedder import Embedder
from core.memory.service import Note, remember_many

log = logging.getLogger(__name__)

APP: Final = "lead_finder"
SIGN_MAX_CHARS: Final = 400  # as discovery's own notes (`steps.company.SIGNAL_MAX_CHARS`)


@dataclass(frozen=True)
class LeftOut:
    """A HubSpot company the run left out, with what discovery found about it."""

    hubspot_id: str
    name: str  # the HubSpot copy's name: the Companies panel reads notes under it
    signals: tuple[Signal, ...]


def sign_day(signal: Signal) -> date | None:
    """The day a sign counts from: the page's date, else the event's (the note's date)."""
    return parse_date(signal.published or signal.date)


def fresh_signs(signals: Sequence[Signal], today: date, rules: LeadFinderRules) -> list[Signal]:
    """The signs worth keeping (module text), in the order found."""
    fresh = []
    for signal in signals:
        day = sign_day(signal)
        if signal.office_news_only or day is None or day > today:
            continue
        if (today - day).days > NEW_SIGN_DAYS:
            continue
        if not safe_http_url(signal.url) or is_core_signal_link(signal.url):
            continue
        if tool_of(signal.url, rules.criteria) is not None:
            continue
        fresh.append(signal)
    return fresh


async def keep_signs(
    sessions: Callable[[], AbstractAsyncContextManager[AsyncSession]],
    embedder: Embedder,
    left_out: Sequence[LeftOut],
    *,
    rules: LeadFinderRules,
    today: date,
    run_id: uuid.UUID,
) -> int:
    """Saves the fresh signs of the companies left out. Returns how many were saved; 0 when it
    failed (logged, never raised)."""
    wanted = [(company, fresh_signs(company.signals, today, rules)) for company in left_out]
    wanted = [(company, signs) for company, signs in wanted if signs]
    if not wanted:
        return 0
    try:
        saved = 0
        async with sessions() as session:
            for company, signs in wanted:
                known = await known_note_urls(session, company.name)
                notes = []
                for signal in signs:
                    if signal.url in known:
                        continue
                    known.add(signal.url)
                    notes.append(
                        Note(
                            content=one_line(signal.what_happened, SIGN_MAX_CHARS),
                            subject=company.name,
                            url=signal.url,
                            source_date=sign_day(signal),
                            meta={
                                "origin": "discovery",
                                "angle": "discovery",
                                "trigger_id": signal.trigger_id,
                                "run_id": str(run_id),
                                NEW_SIGN_FOR: company.hubspot_id,
                            },
                        )
                    )
                await remember_many(session, embedder, notes, app=APP, kind="source_note")
                saved += len(notes)
            await session.commit()
    except Exception as error:  # a sign kept is a bonus: the run never stops for it
        log.warning("new_signs_not_saved", extra={"kind": type(error).__name__})
        return 0
    if saved:
        log.info("new_signs_saved", extra={"signs": saved, "companies": len(wanted)})
    return saved
