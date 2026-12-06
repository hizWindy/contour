"""The Lead Finder's companies on the Companies page (PLAN-V10 B2, B3): `core/company_leads.py`.

- **Not in HubSpot yet:** good leads (a Pass or a Director review) that aren't rejected, and that
  HubSpot doesn't have. The newest research of each company. These rows are marked "Not in HubSpot
  yet". Once a lead is approved and sent to HubSpot it is a HubSpot company, and everyone sees it
  (PLAN-V9 C3; writing waits on PLAN-V5 F1 to F3). Which leads show is **TBC** with Levi.
- **The Lead Finder column:** the newest research of each HubSpot company, whatever its result.
- **The panel's section:** the lead's result, score, summary and best sign, with a link to its card.
  Call prep sends that sign to Claude, so a sign from a property tool whose `..._to_claude_ok`
  switch is off is passed over for the next one (PLAN-V16 T1-8). It also says when the card's
  Core Signal read gave no numbers (`growth_problem`, PLAN-V30 T1-1), for the Growth part, and
  its state (`growth_state`): a HubSpot company that waits for Levi's OK is none, not failed.

The Companies page asks for these only for people with the Lead Finder tick. Test-set leads never
show, and neither do deleted leads (PLAN-V34 T1-3): the newest research of a company is its newest
lead that isn't deleted. The Assistant's recent card and the report by a lead's id still read a
deleted lead, as the rules do: its research was paid for, and a link to it keeps working.

- **The Assistant's research** (PLAN-V27 Part 4, `RESEARCH`): the newest card of a company since a
  day (by its HubSpot id, its key or the lead asked for), and the params of a `company` run of one
  company marked `from_assistant`, so it runs in the background in the People lane. A company a
  person picked from our HubSpot copy is also marked `from_hubspot` (PLAN-V29 T3-5): the run
  treats it as from HubSpot, so Signal Hire hears its name only while HubSpot names may go there.
- **The report** (PLAN-V29 choice 17, `lead_report`): a saved card as core's `CompanyReport`, for
  the Research tab. Free, and pure past the one read (`card_report`). The card is read as saved
  JSON, so a card from before a field existed still makes a report: a part it lacks is left out.
  The facts come with their source and link, the signs with their words from the rules, and every
  note as a finding. A HubSpot id goes in only for a sure match (`KNOWN`, as a HubSpot send uses).
  Every text has its email addresses and phone numbers blanked (`without_contact_details`,
  PLAN-V29 T3-5): the card's free text is never checked for them. A text can still name a person,
  as a page did (a sign like "CEO Jo Sample said ..."). Links and dates are kept as they are.
- **The report's PLAN-V32 parts** (choice 22), all from the card, with no AI:
  - `people`: the leaders a public page named (`facts.decision_makers`), up to 3, with the name,
    the job title and the page. Signal Hire's list of people (`signalhire_people`) is never read
    here. A person whose name or job title holds an email address or a phone number is left out
    whole, and so is a name with a digit in it: a name never needs one.
  - `contact_roles` (up to 5 job titles, the same rule), `who_they_are` (up to 3 points), the
    boosters (`facts.boosters`, with the rules' words) and every dampener (`dampeners`).
  - Three more facts after the others: `open_roles`, `tender_only` and `office_address` (the
    office's address from a property tool). Call prep leaves them out (`apps/companies/facts.py`).
  - `size`: the score's own numbers (`office_m2`, `office_m2_estimated`, `fitout_aud`) with how
    they were worked out and the size line's words (`why.size_line`, the lead card's own), so the
    lead card and the report agree.
  - Core Signal's signs, boosters and dampeners say `core_signal` as their source: their link is
    Core Signal's own page, which only our code makes (`is_core_signal_link`).
  - `room`: the room the office gives each person today, its own size over its staff in that city
    (a LinkedIn count doubled, as the size rule counts it), for the page's "Office and lease".
  - `brief`: true on every report made here, so the page can tell one saved before PLAN-V32
    (false) and ask to research it again (choice 30).
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Final

from pydantic import ValidationError
from sqlalchemy import Text, cast, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.coresignal_company import (
    growth_problem_in,
    growth_state_in,
    is_core_signal_link,
)
from apps.lead_finder.fields import (
    MAX_CONTACT_ROLES,
    MAX_DECISION_MAKERS,
    MAX_NAME_CHARS,
    CompanyFacts,
)
from apps.lead_finder.hubspot_send import KNOWN
from apps.lead_finder.property import hidden_link, hidden_sources
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.scoring import TriggerScore
from apps.lead_finder.sources import tool_of
from apps.lead_finder.tables import Lead, company_key
from apps.lead_finder.why import size_line
from core.company_leads import (
    AnySelect,
    CompanyLeadInfo,
    CompanyLeads,
    CompanyReport,
    CompanyResearch,
    RecentCard,
    ReportBooster,
    ReportDampener,
    ReportFact,
    ReportFinding,
    ReportPerson,
    ReportRoom,
    ReportSign,
    ReportSize,
    ReportSource,
    ReportWhyNow,
    SizeBasis,
)
from core.hubspot.meetings import without_contact_details
from core.prefs.service import effective_settings

GOOD = ("pass", "director_review")
RESULT_WORDS = {
    "pass": "Pass",
    "director_review": "Director review",
    "watch": "Watch",
    "drop": "Drop",
}


def lead_only() -> AnySelect:
    # Each company's newest research decides: a newer Drop hides an older Pass.
    newest = (
        select(
            Lead.id,
            Lead.company,
            Lead.domain,
            Lead.city,
            Lead.industry,
            Lead.staff_in_city,
            Lead.created_at,
            Lead.result,
            Lead.score,
            Lead.status,
            Lead.hubspot_id,
        )
        .where(Lead.is_test.is_(False), Lead.deleted_at.is_(None))
        .ext(distinct_on(Lead.company_key))
        .order_by(Lead.company_key, Lead.created_at.desc(), Lead.id)
        .subquery("newest")
    )
    return select(
        func.concat("lead:", cast(newest.c.id, Text)).label("key"),
        newest.c.company.label("name"),
        newest.c.domain.label("domain"),
        newest.c.city.label("city"),
        newest.c.industry.label("industry"),
        newest.c.staff_in_city.label("staff"),
        newest.c.created_at.label("found_at"),
        newest.c.result.label("result"),
        newest.c.score.label("score"),
        newest.c.id.label("lead_id"),
    ).where(
        newest.c.result.in_(GOOD),
        newest.c.status != "rejected",
        newest.c.hubspot_id.is_(None),
    )


def by_hubspot() -> AnySelect:
    return (
        select(
            Lead.hubspot_id.label("hubspot_id"),
            Lead.id.label("lead_id"),
            Lead.result.label("result"),
            Lead.score.label("score"),
            Lead.created_at.label("found_at"),
        )
        .where(Lead.hubspot_id.is_not(None), Lead.is_test.is_(False), Lead.deleted_at.is_(None))
        .ext(distinct_on(Lead.hubspot_id))
        .order_by(Lead.hubspot_id, Lead.created_at.desc(), Lead.id)
    )


def _sign(
    card: dict[str, Any],
    hidden: frozenset[str] = frozenset(),
    rules: LeadFinderRules | None = None,
) -> tuple[str | None, date | None]:
    """The best sign (the first on the card) and its date. A sign whose link is on the site of a
    property tool in `hidden` is passed over: call prep sends this sign to Claude."""
    triggers = card.get("triggers") or []
    found: dict[str, Any] | None = None
    for item in triggers:
        if not isinstance(item, dict):
            break
        trigger = item.get("trigger") or {}
        link = trigger.get("source_url")
        if rules is not None and hidden_link(
            link if isinstance(link, str) else None, hidden, rules
        ):
            continue
        found = trigger
        break
    if found is None:
        return None, None
    trigger = found
    text = trigger.get("what_happened")
    when = trigger.get("date")
    parsed: date | None = None
    if isinstance(when, str) and len(when) >= 7:
        try:
            parsed = date.fromisoformat(when if len(when) == 10 else f"{when[:7]}-01")
        except ValueError:
            parsed = None
    return (str(text) if text else None), parsed


async def detail(
    session: AsyncSession, hubspot_id: str | None, lead_id: uuid.UUID | None
) -> CompanyLeadInfo | None:
    """The newest research of the company (or the lead asked for), or None. A deleted lead is
    passed over, so call prep never reads it."""
    statement = select(Lead).where(Lead.is_test.is_(False), Lead.deleted_at.is_(None))
    if lead_id is not None:
        statement = statement.where(Lead.id == lead_id)
    elif hubspot_id is not None:
        statement = statement.where(Lead.hubspot_id == hubspot_id)
    else:
        return None
    lead = await session.scalar(statement.order_by(Lead.created_at.desc(), Lead.id).limit(1))
    if lead is None:
        return None
    card = lead.card or {}
    sign, sign_date = _sign(card, hidden_sources(await effective_settings(session)), load_rules())
    return CompanyLeadInfo(
        lead_id=lead.id,
        result=lead.result,
        result_label=RESULT_WORDS.get(lead.result, lead.result),
        score=lead.score,
        score_checked=lead.score_checked,
        summary=str(card.get("summary") or ""),
        best_sign=sign,
        sign_date=sign_date,
        status=lead.status,
        found_at=lead.created_at,
        link=f"/leads/{lead.id}",
        name=lead.company,
        domain=lead.domain,
        city=lead.city,
        industry=lead.industry,
        staff=lead.staff_in_city,
        growth_problem=growth_problem_in(card),
        growth_state=growth_state_in(card),
    )


async def recent_card(
    session: AsyncSession,
    hubspot_id: str | None,
    name: str,
    lead_id: uuid.UUID | None,
    since: datetime,
) -> RecentCard | None:
    """The newest card of the company made since `since`, whatever its result: the lead asked
    for, the HubSpot company's, or the name's (its company key). Test-set leads never count."""
    same = [Lead.company_key == company_key(name)]
    if hubspot_id is not None:
        same.append(Lead.hubspot_id == hubspot_id)
    if lead_id is not None:
        same.append(Lead.id == lead_id)
    lead = await session.scalar(
        select(Lead)
        .where(Lead.is_test.is_(False), Lead.created_at >= since, or_(*same))
        .order_by(Lead.created_at.desc(), Lead.id)
        .limit(1)
    )
    if lead is None:
        return None
    return RecentCard(
        lead_id=lead.id,
        company=lead.company,
        found_at=lead.created_at,
        result=lead.result,
        tier=lead.tier,
        link=f"/leads/{lead.id}",
    )


def research_params(name: str, city: str | None, *, from_hubspot: bool = False) -> dict[str, Any]:
    """A `company` run of one company, from the Assistant (PLAN-V27 choice 19) or the Research
    tab. `from_hubspot`: a company a person picked from our HubSpot copy (PLAN-V29 T3-5), so the
    run treats it as from HubSpot (Signal Hire only with its own names switch)."""
    company: dict[str, Any] = {"name": name}
    if city:
        company["city"] = city
    params: dict[str, Any] = {"companies": [company], "from_assistant": True}
    if from_hubspot:
        params["from_hubspot"] = True
    return params


# --- The report (PLAN-V29 choice 17) -----------------------------------------------------------

# The facts a report shows, in this order, with their words. A fact the research didn't find is
# left out. The other facts on the card are the rules' own checks (healthy, office matters ...).
REPORT_FACTS: Final = (
    ("website", "Website"),
    ("industry", "Industry"),
    ("owner", "Owner"),
    ("staff_in_city", "Staff in the city"),
    ("staff_projected", "Staff expected in about 2 years"),
    ("office_m2", "Office size (m²)"),
    ("size_needed_m2", "Office it says it will need (m²)"),
    ("growth_by", "When it needs that office"),
    ("expected_move", "When an office change might happen"),
    ("office_since", "In its office since"),
    ("last_fitout", "Last move or fitout"),
)
# PLAN-V32 choice 22: the facts the report page's fit-out rows read, after the lease end, so the
# facts above keep their order. Then the office's address (`OFFICE_ADDRESS`). Call prep leaves
# all three out (`apps/companies/facts.py`).
MORE_FACTS: Final = (
    ("open_roles", "Open roles"),
    ("tender_only", "Buys fit-outs only through tender portals"),
)
OFFICE_ADDRESS: Final = ("office_address", "Office address")
FINDINGS_MAX: Final = 60  # a card's notes: four angles of up to 12 each, and the gap search
WHO_THEY_ARE_MAX: Final = 3  # the "Who they are" points (PLAN-V32 choice 23)
# How the card names a fact's source (`fact_sources[].used`, the office's `source`)
SOURCE_WORDS: Final[dict[str, ReportSource]] = {
    "claude": "web",
    "web_research": "web",
    "hubspot": "hubspot",
    "signalhire": "signalhire",
    "property_daily": "property_daily",
    "arealytics": "arealytics",
}
CERTAINTIES: Final = ("confirmed", "estimated", "guessed")
STRENGTHS: Final = ("very_high", "high", "medium", "low")
CONFIDENCES: Final = ("high", "medium", "low")
TIERS: Final = ("A", "B", "C", "discard")
DAMPENER_STATES: Final = ("found", "not_found", "not_checked")
DAMPENER_STRENGTHS: Final = ("strong", "moderate")
# The size line's basis as the report says it (`why.SizeLine.basis`): its none can't happen once
# the size is known, and anything else is an estimate
SIZE_BASES: Final[dict[str, SizeBasis]] = {
    "research": "research",
    "staff": "staff",
    "growth": "growth",
    "other": "other",
}


def _line(value: Any) -> str | None:
    """One line of text with its spaces tidied, or None for anything else or nothing. For links,
    dates and codes: a text a person reads goes through `_text`."""
    if not isinstance(value, str):
        return None
    return " ".join(value.split()) or None


def _text(value: Any) -> str | None:
    """A text a person reads, as one line, with its email addresses and phone numbers blanked
    (PLAN-V29 T3-5)."""
    line = _line(value)
    return without_contact_details(line) if line is not None else None


def _texts(value: Any) -> list[str]:
    return (
        [line for line in (_text(item) for item in value) if line]
        if isinstance(value, list)
        else []
    )


def _pick(value: Any, allowed: tuple[str, ...]) -> str | None:
    """`value` when it is one of `allowed`, else None (a card from before the word existed)."""
    return value if isinstance(value, str) and value in allowed else None


def _dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _dicts(value: Any) -> list[dict[str, Any]]:
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def _lines(value: Any) -> list[str]:
    return (
        [line for line in (_line(item) for item in value) if line]
        if isinstance(value, list)
        else []
    )


def _words(value: Any) -> str | None:
    """A fact's value in words: 1,200 for a number, Yes or No, or the text."""
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, int):
        return f"{value:,}"
    return _text(value)


def _source_of(url: str | None, used: str | None, rules: LeadFinderRules) -> ReportSource:
    """Where a value came from: the source the card says it used, else Core Signal for a link to
    its own page (only our code makes one, PLAN-V32 choice 22), else a property tool's own site,
    else the web research."""
    if used is not None and used in SOURCE_WORDS:
        return SOURCE_WORDS[used]
    if is_core_signal_link(url):
        return "core_signal"
    tool = tool_of(url, rules.criteria) if url else None
    return SOURCE_WORDS.get(tool or "", "web")


def _fact(
    key: str, label: str, fact: dict[str, Any], used: str | None, rules: LeadFinderRules
) -> ReportFact | None:
    """One fact of the card's facts, with its source and link. None when it wasn't found."""
    value = _words(fact.get("value"))
    if value is None:
        return None
    url = _line(fact.get("source_url"))
    return ReportFact.model_validate(
        {
            "key": key,
            "label": label,
            "value": value,
            "source": _source_of(url, used, rules),
            "source_url": url,
            "source_date": _line(fact.get("source_date")),
            "certainty": _pick(fact.get("label"), CERTAINTIES),
        }
    )


def _facts(card: dict[str, Any], rules: LeadFinderRules) -> list[ReportFact]:
    facts = _dict(card.get("facts"))
    used = {entry.get("fact"): entry.get("used") for entry in _dicts(card.get("fact_sources"))}
    found = [
        made
        for key, label in REPORT_FACTS
        if (made := _fact(key, label, _dict(facts.get(key)), used.get(key), rules)) is not None
    ]
    office = _dict(card.get("office"))
    lease_end = _text(office.get("lease_end"))
    if lease_end is not None:  # from a property tool or the research (PLAN-V16 T1-10)
        basis = office.get("lease_end_basis")
        found.append(
            ReportFact.model_validate(
                {
                    "key": "lease_end",
                    "label": "Lease ends",
                    "value": lease_end,
                    "source": SOURCE_WORDS.get(str(office.get("source")), "web"),
                    "certainty": "estimated" if basis == "estimated" else "confirmed",
                }
            )
        )
    # PLAN-V32 choice 22: the fit-out rows' facts, after the others
    found += [
        made
        for key, label in MORE_FACTS
        if (made := _fact(key, label, _dict(facts.get(key)), used.get(key), rules)) is not None
    ]
    address = _text(office.get("address"))  # only a property tool's record gives one
    if address is not None:
        key, label = OFFICE_ADDRESS
        found.append(
            ReportFact.model_validate(
                {
                    "key": key,
                    "label": label,
                    "value": address,
                    "source": SOURCE_WORDS.get(str(office.get("source")), "web"),
                    "certainty": "confirmed",  # the tool's own record
                }
            )
        )
    return found


def _signs(card: dict[str, Any], rules: LeadFinderRules) -> list[ReportSign]:
    words = {sign.id: sign.label for sign in rules.criteria.triggers.every}
    signs: list[ReportSign] = []
    for item in _dicts(card.get("triggers")):
        trigger = _dict(item.get("trigger"))
        kind = _line(trigger.get("id"))
        happened = _text(trigger.get("what_happened"))
        if kind is None or happened is None:
            continue
        url = _line(trigger.get("source_url"))
        points = item.get("points")
        signs.append(
            ReportSign.model_validate(
                {
                    "kind": kind,
                    "label": words.get(kind, kind.replace("_", " ").capitalize()),
                    "what_happened": happened,
                    "date": _line(trigger.get("date")),
                    "strength": _pick(item.get("strength"), STRENGTHS),
                    "points": points if isinstance(points, int) else 0,
                    "source": _source_of(url, None, rules),
                    "source_url": url,
                    "checked": not item.get("from_search", False),
                }
            )
        )
    return signs


def _why_now(card: dict[str, Any]) -> ReportWhyNow | None:
    why = card.get("why_now")
    if not isinstance(why, dict):
        return None
    return ReportWhyNow.model_validate(
        {
            "reason": _text(why.get("reason")) or "",
            "likely_next": _text(why.get("likely_next")),
            "ask": _texts(why.get("ask")),
            "when": _text(_dict(why.get("when")).get("text")),
            "size": _text(_dict(why.get("size")).get("text")),
            "confidence": _pick(why.get("confidence"), CONFIDENCES),
            "missing": _texts(why.get("missing")),
            "links": _lines(why.get("links")),
        }
    )


def _findings(card: dict[str, Any]) -> list[ReportFinding]:
    found: list[ReportFinding] = []
    for note in _dicts(card.get("notes"))[:FINDINGS_MAX]:
        text, url = _text(note.get("claim")), _line(note.get("url"))
        if text is None or url is None:
            continue
        found.append(
            ReportFinding(
                text=text,
                url=url,
                published=_line(note.get("published")),
                angle=_line(note.get("angle")) or "research",
                from_memory=bool(note.get("from_memory")),
            )
        )
    return found


def _left_out(card: dict[str, Any]) -> str | None:
    """Why the research left the company out (an exclusion), unless a person overrode it."""
    excluded = card.get("excluded")
    if not isinstance(excluded, dict) or excluded.get("overridden_by"):
        return None
    label = _text(excluded.get("label"))
    evidence = _text(excluded.get("evidence"))
    if label is None:
        return evidence
    return f"{label.rstrip('.')}. {evidence}" if evidence else label


# --- The report's PLAN-V32 parts (choice 22) ---------------------------------------------------


def _holds_contact_details(text: str) -> bool:
    """An email address or a phone number in a name or a job title: blanking would change it."""
    return "@" in text or without_contact_details(text) != text


def _short(value: Any) -> str | None:
    """A name or a job title as one short line, or None when it holds contact details: a name or
    a title never needs one, so it is left out, not blanked."""
    line = _line(value)
    if line is None or _holds_contact_details(line):
        return None
    return line[:MAX_NAME_CHARS].rstrip() or None


def _people(card: dict[str, Any]) -> list[ReportPerson]:
    """The leaders a public page named, best first, each once, at most 3. Only the research's own
    list (`facts.decision_makers`): Signal Hire's list (`signalhire_people`) is never read."""
    people: list[ReportPerson] = []
    names: set[str] = set()
    for item in _dicts(_dict(card.get("facts")).get("decision_makers")):
        name, title = _short(item.get("name")), _short(item.get("role"))
        if name is None or title is None or any(char.isdigit() for char in name):
            continue
        if name.casefold() in names:
            continue
        names.add(name.casefold())
        people.append(
            ReportPerson(name=name, title=title, source_url=_line(item.get("source_url")))
        )
    return people[:MAX_DECISION_MAKERS]


def _contact_roles(card: dict[str, Any]) -> list[str]:
    """The job titles to ask for, best first, each once, at most 5. The card's own list, else its
    facts' (the same list)."""
    found = card.get("contact_roles")
    if not isinstance(found, list):
        found = _dict(card.get("facts")).get("contact_roles")
    roles: list[str] = []
    for item in found if isinstance(found, list) else []:
        role = _short(item)
        if role is not None and role.casefold() not in {kept.casefold() for kept in roles}:
            roles.append(role)
    return roles[:MAX_CONTACT_ROLES]


def _who_they_are(card: dict[str, Any]) -> list[str]:
    """Up to 3 points on who the company is (PLAN-V32 choice 23), from the card, else its facts."""
    points = card.get("who_they_are")
    if not isinstance(points, list):
        points = _dict(card.get("facts")).get("who_they_are")
    return _texts(points)[:WHO_THEY_ARE_MAX]


def _boosters(card: dict[str, Any], rules: LeadFinderRules) -> list[ReportBooster]:
    words = {booster.id: booster.label for booster in rules.criteria.boosters}
    found: list[ReportBooster] = []
    for item in _dicts(_dict(card.get("facts")).get("boosters")):
        booster_id, evidence = _line(item.get("id")), _text(item.get("evidence"))
        if booster_id is None or evidence is None:
            continue
        url = _line(item.get("source_url"))
        found.append(
            ReportBooster(
                id=booster_id,
                label=words.get(booster_id) or booster_id.replace("_", " ").capitalize(),
                evidence=evidence,
                source=_source_of(url, None, rules),
                source_url=url,
            )
        )
    return found


def _dampeners(card: dict[str, Any], rules: LeadFinderRules) -> list[ReportDampener]:
    words: dict[str, str] = {rule.id: rule.label for rule in rules.criteria.dampeners}
    found: list[ReportDampener] = []
    for item in _dicts(card.get("dampeners")):
        dampener_id = _line(item.get("id"))
        state = _pick(item.get("state"), DAMPENER_STATES)
        if dampener_id is None or state is None:
            continue
        url = _line(item.get("url"))
        label = words.get(dampener_id) or _text(item.get("label"))
        found.append(
            ReportDampener.model_validate(
                {
                    "id": dampener_id,
                    "label": label or dampener_id.replace("_", " ").capitalize(),
                    "state": state,
                    "strength": _pick(item.get("strength"), DAMPENER_STRENGTHS),
                    "evidence": _text(item.get("evidence")),
                    "date": _line(item.get("date")),
                    "source": _source_of(url, None, rules),
                    "source_url": url,
                    "can_reverse": _text(item.get("can_reverse")),
                    "waived": _text(item.get("waived")),
                }
            )
        )
    return found


@dataclass(frozen=True)
class _Judged:
    """The score's own size numbers, read back from a saved card, as `why.size_line` takes them
    (its `Judged`). The size line doesn't read the signs."""

    office_m2: int | None
    office_m2_estimated: bool
    fitout_aud: Decimal | None
    triggers: tuple[TriggerScore, ...] = ()


def _decimal(value: Any) -> Decimal | None:
    """An amount saved as JSON (a string, or a number on an older card), or None."""
    if isinstance(value, bool) or not isinstance(value, str | int | float):
        return None
    try:
        found = Decimal(str(value))
    except InvalidOperation:
        return None
    return found if found.is_finite() and found >= 0 else None


def _card_facts(card: dict[str, Any]) -> CompanyFacts | None:
    """The card's facts as the research saved them, or None when they don't read (an old card)."""
    facts = card.get("facts")
    if not isinstance(facts, dict):
        return None
    try:
        return CompanyFacts.model_validate(facts)
    except ValidationError:
        return None


def _size(card: dict[str, Any], rules: LeadFinderRules) -> ReportSize | None:
    """The likely project: the score's own size and fit-out value, and how they were worked out,
    by the lead card's own size line (`why.size_line`). None when the card has no size."""
    m2 = card.get("office_m2")
    if isinstance(m2, bool) or not isinstance(m2, int) or m2 <= 0:
        return None
    rate = rules.criteria.fitout.rate_per_m2_aud
    judged = _Judged(m2, card.get("office_m2_estimated") is True, _decimal(card.get("fitout_aud")))
    fitout = judged.fitout_aud if judged.fitout_aud is not None else m2 * rate
    facts = _card_facts(card)
    if facts is None:  # an old card: the numbers, and the line its Why now kept
        saved = _dict(_dict(card.get("why_now")).get("size"))
        return ReportSize(
            m2=m2,
            estimated=judged.office_m2_estimated,
            fitout_aud=fitout,
            basis="other",
            rate_per_m2_aud=rate,
            text=_text(saved.get("text")),
            source_url=_line(saved.get("source_url")),
        )
    line = size_line(judged, facts, rules)
    basis = SIZE_BASES.get(line.basis, "other")  # never none: the size is known
    staff: int | None = None
    if basis == "staff":  # the staff the size rule counted: a LinkedIn count is doubled
        count = facts.staff_in_city.value
        if isinstance(count, int) and not isinstance(count, bool):
            multiplier = rules.criteria.size.linkedin_staff_multiplier
            staff = round(count * multiplier) if facts.staff_from_linkedin else count
    return ReportSize(
        m2=m2,
        estimated=line.estimated,
        fitout_aud=fitout,
        basis=basis,
        staff=staff,
        m2_per_staff=rules.criteria.size.m2_per_staff if basis == "staff" else None,
        rate_per_m2_aud=rate,
        needed_by=_line(facts.growth_by.value) if basis == "growth" else None,
        text=_text(line.text),
        source_url=_line(line.source_url),
    )


def _room(card: dict[str, Any], rules: LeadFinderRules) -> ReportRoom | None:
    """The room the office gives each person today: its own size over its staff in that city, a
    LinkedIn count doubled as the size rule counts it (`scoring._size`). None when either isn't
    known, on an old card, or when the numbers can't both be right (under 1 m² a person)."""
    facts = _card_facts(card)
    if facts is None:
        return None
    m2, staff = facts.office_m2.value, facts.staff_in_city.value
    if m2 is None or staff is None or m2 <= 0 or staff <= 0:
        return None
    linkedin = facts.staff_from_linkedin
    if linkedin:
        staff = round(staff * rules.criteria.size.linkedin_staff_multiplier)
    each = round(m2 / staff)
    if each < 1:
        return None
    return ReportRoom(
        office_m2=m2,
        staff=staff,
        m2_per_person=each,
        estimated=linkedin
        or facts.office_m2.label != "confirmed"
        or facts.staff_in_city.label != "confirmed",
    )


def card_report(lead: Lead, rules: LeadFinderRules) -> CompanyReport:
    """A saved lead card as a report (see the module text). Pure: no database, no Claude."""
    card = lead.card or {}
    return CompanyReport.model_validate(
        {
            "lead_id": lead.id,
            "company": _text(lead.company) or lead.company,
            "domain": lead.domain,
            "city": _text(lead.city),
            "industry": _text(lead.industry),
            "hubspot_id": lead.hubspot_id if lead.hubspot_status in KNOWN else None,
            "result": lead.result,
            "result_label": RESULT_WORDS.get(lead.result, lead.result),
            "tier": _pick(lead.tier, TIERS),
            "score": lead.score,
            "summary": _text(card.get("summary")) or "",
            "left_out": _left_out(card),
            "facts": _facts(card, rules),
            "signs": _signs(card, rules),
            "why_now": _why_now(card),
            "findings": _findings(card),
            "researched_at": lead.created_at,
            "who_they_are": _who_they_are(card),
            "people": _people(card),
            "contact_roles": _contact_roles(card),
            "size": _size(card, rules),
            "boosters": _boosters(card, rules),
            "dampeners": _dampeners(card, rules),
            "room": _room(card, rules),
            "brief": True,  # made by this code: it has who to call and how they'd buy
        }
    )


async def lead_report(session: AsyncSession, lead_id: uuid.UUID) -> CompanyReport | None:
    """The lead's card as a report, or None for a lead that isn't there. Test-set leads never
    count."""
    lead = await session.scalar(select(Lead).where(Lead.id == lead_id, Lead.is_test.is_(False)))
    if lead is None:
        return None
    return card_report(lead, load_rules())


RESEARCH = CompanyResearch(
    mode="company", params=research_params, recent=recent_card, report=lead_report
)

COMPANY_LEADS = CompanyLeads(
    app="lead_finder",
    title="Lead Finder",
    lead_only=lead_only,
    by_hubspot=by_hubspot,
    detail=detail,
    research=RESEARCH,
)
