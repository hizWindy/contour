"""The report page's side panel (PLAN-V32 choice 27): who to call, the company in HubSpot and its
Growth part. Worked out each time a finished report is read, free: from the report, our HubSpot
copy and saved Core Signal numbers. No AI, and nothing is saved.

- **Who to call:** the report's leaders (names a public page gave, `CompanyReport.people`), then
  the job titles to ask for (`contact_roles`) that no leader already holds ("CFO" is the Chief
  Financial Officer's), best first, at most 3.
- **The HubSpot mark** of each one, only for a person with the Companies tick (TBC, A6):
  - a leader: the same full name, the whole of it, in any case and with any spaces between its
    words, among that company's own HubSpot contacts (`matches_of`). "Dana Reid" is not "Priya
    Dana Reid", and a name of one word never counts. One is `in_hubspot`, with the
    contact's link and their last call's time and outcome (one query for all of them). Two or
    more are `two_or_more`, with no link. None is `not_in_hubspot`, and so is every leader of a
    report with no HubSpot company.
  - a job title with no name: `no_name`.
  - no mark at all while our copy has no contact and no call (HubSpot's contacts scope isn't
    there yet), so nobody reads "Not in HubSpot yet" when we just can't tell.
  - Only the research's own names go out: never a HubSpot contact's name, email or phone.
- **In HubSpot:** the owner, the last contact, the active deals (the Deals tab's count) and the
  link, for a company in our copy, only with the Companies tick.
- **Growth:** the company page's own Growth part (`growth.growth_part`), by the report's website
  (else our copy's) and its HubSpot id. A failed or waiting read's words come from the report's
  own lead card, only for a person with that project's tick, as on the company page.

The database code is in `store.py`.
"""

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.growth import growth_part
from apps.companies.research import store
from apps.companies.research.models import ResearchReport
from apps.companies.research.schemas import HubSpotMark, ReportHubSpot, WhoToCall
from apps.companies.store import people_ready
from core.api.access import can_feature
from core.auth.sessions import AuthContext
from core.company_leads import CompanyLeadInfo, CompanyLeads, CompanyReport
from core.coresignal.growth import GrowthPart
from core.hubspot.models import HubSpotCompany

WHO_TO_CALL_MAX: Final = 3
MARKS_FEATURE: Final = "companies.companies"  # the Companies tick (TBC, A6)
# Short words a job title's initials skip: "Chief Financial Officer" is CFO, and "Head of
# Property" is HP, not HOP
SMALL_WORDS: Final = frozenset({"of", "and", "the", "for"})
WORD: Final = re.compile(r"[^\W_]+")


@dataclass(frozen=True)
class Candidate:
    """Someone to call, before the HubSpot mark: a leader, or a job title with no name."""

    name: str | None
    title: str
    source_url: str | None


@dataclass(frozen=True)
class SidePanel:
    who_to_call: list[WhoToCall]
    hubspot: ReportHubSpot | None
    growth: GrowthPart


# --- Who to call (pure) -------------------------------------------------------------------------


def _initials(words: Sequence[str]) -> str | None:
    kept = [word for word in words if word not in SMALL_WORDS]
    return "".join(word[0] for word in kept) if len(kept) >= 2 else None


def _title_words(title: str) -> list[str]:
    return WORD.findall(title.casefold().replace("&", " and "))


def same_title(one: str, other: str) -> bool:
    """Whether two job titles are the same: the same words in any case ("&" is "and"), or one is
    the other's initials, like CFO and Chief Financial Officer."""
    first, second = _title_words(one), _title_words(other)
    if not first or not second:
        return False
    if first == second:
        return True
    return (len(first) == 1 and first[0] == _initials(second)) or (
        len(second) == 1 and second[0] == _initials(first)
    )


def candidates(report: CompanyReport) -> list[Candidate]:
    """The leaders, then the job titles no one before holds, best first, at most 3."""
    found = [Candidate(person.name, person.title, person.source_url) for person in report.people]
    for role in report.contact_roles:
        if not any(same_title(role, held.title) for held in found):
            found.append(Candidate(None, role, None))
    return found[:WHO_TO_CALL_MAX]


def name_key(name: str) -> str | None:
    """A full name as the match reads it: in any case, with any spaces between its words, and a
    curly apostrophe (U+2019 or U+2018) read as a straight one. None for a name of one word,
    which never counts, as in call notes."""
    words = name.replace("\u2019", "'").replace("\u2018", "'").casefold().split()
    return " ".join(words) if len(words) >= 2 else None


def matches_of(name: str, contacts: Sequence[store.Contact]) -> list[store.Contact]:
    """The company's contacts whose full name is `name`, the whole of it, each once. A name inside
    a longer one is another person: "Dana Reid" is not "Priya Dana Reid", "Jo Sample" is not "Jo
    Sample-Hale" (the review of 5 Dec 2026). A middle name or initial on one side only is no match
    either (TBC: "Dana M Reid" isn't "Dana Reid")."""
    wanted = name_key(name)
    if wanted is None:
        return []
    found: dict[str, store.Contact] = {}
    for contact in contacts:
        if name_key(contact.name) == wanted:
            found.setdefault(contact.hubspot_id, contact)
    return list(found.values())


def entry(
    candidate: Candidate,
    mark: HubSpotMark | None,
    found: Sequence[store.Contact] = (),
    call: store.LastCall | None = None,
) -> WhoToCall:
    """One person to call, with their mark: the link and the last call only for in_hubspot."""
    sure = found[0] if mark == "in_hubspot" and len(found) == 1 else None
    last = call if sure is not None else None
    return WhoToCall(
        name=candidate.name,
        title=candidate.title,
        source_url=candidate.source_url,
        hubspot_mark=mark,
        hubspot_matches=len(found) if mark is not None else 0,
        hubspot_url=sure.hubspot_url if sure is not None else None,
        last_call_at=last.called_at if last is not None else None,
        last_call_outcome=last.outcome if last is not None else None,
    )


type Matched = list[tuple[Candidate, list[store.Contact]]]


def matched(wanted: Sequence[Candidate], contacts: Sequence[store.Contact]) -> Matched:
    """Each one with the company's contacts of their name: none for a job title, and none at all
    when the company isn't in HubSpot (no contacts)."""
    return [
        (candidate, matches_of(candidate.name, contacts) if candidate.name is not None else [])
        for candidate in wanted
    ]


def marked(pairs: Matched, calls: Mapping[str, store.LastCall]) -> list[WhoToCall]:
    """Each one with their HubSpot mark, and the sure match's last call from `calls`."""
    made: list[WhoToCall] = []
    for candidate, found in pairs:
        if candidate.name is None:
            made.append(entry(candidate, "no_name"))
        elif not found:
            made.append(entry(candidate, "not_in_hubspot"))
        elif len(found) == 1:
            made.append(entry(candidate, "in_hubspot", found, calls.get(found[0].hubspot_id)))
        else:
            made.append(entry(candidate, "two_or_more", found))
    return made


# --- The panel --------------------------------------------------------------------------------


async def _who_to_call(
    session: AsyncSession,
    wanted: Sequence[Candidate],
    company: HubSpotCompany | None,
    *,
    marks: bool,
) -> list[WhoToCall]:
    if not marks:
        return [entry(candidate, None) for candidate in wanted]
    named = any(candidate.name is not None for candidate in wanted)
    contacts: list[store.Contact] = []
    if company is not None and named:
        contacts = await store.company_contacts(session, company.hubspot_id)
        if not contacts and not await people_ready(session):
            return [entry(candidate, None) for candidate in wanted]  # we can't tell
    pairs = matched(wanted, contacts)
    sure = {found[0].hubspot_id for _, found in pairs if len(found) == 1}
    return marked(pairs, await store.last_calls(session, sure))


async def _lead_info(
    session: AsyncSession, leads: Sequence[CompanyLeads], row: ResearchReport, report: CompanyReport
) -> CompanyLeadInfo | None:
    """The report's own lead card, as its project's section has it: only through the projects
    whose tick the person has."""
    for hook in leads:
        info = await hook.detail(session, row.hubspot_id, report.lead_id)
        if info is not None:
            return info
    return None


async def side_panel(
    session: AsyncSession,
    row: ResearchReport,
    report: CompanyReport,
    *,
    auth: AuthContext | None,
    leads: Sequence[CompanyLeads],
) -> SidePanel:
    """A finished report's side panel (see the module text)."""
    company = await store.hubspot_company(session, row.hubspot_id) if row.hubspot_id else None
    marks = can_feature(auth, MARKS_FEATURE)
    who = await _who_to_call(session, candidates(report), company, marks=marks)
    hubspot: ReportHubSpot | None = None
    if marks and company is not None:
        hubspot = ReportHubSpot(
            owner=company.owner,
            last_contacted=company.last_contacted,
            open_deals=await store.active_deal_count(session, company.hubspot_id),
            hubspot_url=company.hubspot_url,
        )
    website = row.domain
    if website is None and company is not None:  # the company page's own website
        website = company.domain or company.website
    growth = await growth_part(
        session,
        name=row.company_name,
        website=website,
        hubspot_id=row.hubspot_id,
        lead=await _lead_info(session, leads, row, report),
    )
    return SidePanel(who_to_call=who, hubspot=hubspot, growth=growth)
