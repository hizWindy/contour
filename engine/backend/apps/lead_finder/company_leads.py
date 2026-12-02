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
show.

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
  PLAN-V29 T3-5): the card's free text is never checked for them. The leaders' and Signal Hire's
  lists of people stay on the card, but a text can still name a person, as a page did (a sign
  like "CEO Jo Sample said ..."). Links and dates are kept as they are.
"""

import uuid
from datetime import date, datetime
from typing import Any, Final

from sqlalchemy import Text, cast, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.coresignal_company import growth_problem_in, growth_state_in
from apps.lead_finder.hubspot_send import KNOWN
from apps.lead_finder.property import hidden_link, hidden_sources
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.sources import tool_of
from apps.lead_finder.tables import Lead, company_key
from core.company_leads import (
    AnySelect,
    CompanyLeadInfo,
    CompanyLeads,
    CompanyReport,
    CompanyResearch,
    RecentCard,
    ReportFact,
    ReportFinding,
    ReportSign,
    ReportSource,
    ReportWhyNow,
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
        .where(Lead.is_test.is_(False))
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
        .where(Lead.hubspot_id.is_not(None), Lead.is_test.is_(False))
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
    """The newest research of the company (or the lead asked for), or None."""
    statement = select(Lead).where(Lead.is_test.is_(False))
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
FINDINGS_MAX: Final = 60  # a card's notes: four angles of up to 12 each, and the gap search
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
    """Where a value came from: the source the card says it used, else a property tool's own
    site, else the web research."""
    if used is not None and used in SOURCE_WORDS:
        return SOURCE_WORDS[used]
    tool = tool_of(url, rules.criteria) if url else None
    return SOURCE_WORDS.get(tool or "", "web")


def _facts(card: dict[str, Any], rules: LeadFinderRules) -> list[ReportFact]:
    facts = _dict(card.get("facts"))
    used = {entry.get("fact"): entry.get("used") for entry in _dicts(card.get("fact_sources"))}
    found: list[ReportFact] = []
    for key, label in REPORT_FACTS:
        fact = _dict(facts.get(key))
        value = _words(fact.get("value"))
        if value is None:
            continue
        url = _line(fact.get("source_url"))
        found.append(
            ReportFact.model_validate(
                {
                    "key": key,
                    "label": label,
                    "value": value,
                    "source": _source_of(url, used.get(key), rules),
                    "source_url": url,
                    "source_date": _line(fact.get("source_date")),
                    "certainty": _pick(fact.get("label"), CERTAINTIES),
                }
            )
        )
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
