"""PLAN-V29 T3-1, choice 17: the Lead Finder turns a saved lead card into core's report shape
(`CompanyResearch.report`, `apps/lead_finder/company_leads.py`). Pure: `card_report` reads the
card as saved JSON, with no database and no Claude.

- the facts come with their source and link, in the report's order, and only when found;
- the signs keep their order and points, with their words from the rules, and a sign whose link
  is on a property tool's site says that tool, so call prep can leave it out later;
- every note is a finding, Why now keeps its lines, and an exclusion says why it was left out;
- a HubSpot id goes in only for a sure match;
- an old card with parts missing still makes a report;
- no email address or phone number from the card's free text reaches the report, and its links,
  dates and sizes stay as they are (PLAN-V29 T3-5).

Made-up names only (Northwind; the samples' own Acme links).
"""

from typing import Any

from apps.lead_finder.company_leads import RESEARCH, card_report
from apps.lead_finder.rules import load_rules
from core.company_leads import CompanyReport
from tests.lead_finder.factories import make_lead
from tests.lead_finder.samples import ASX, NEWS, SITE

PROPERTY_DAILY = "https://www.propertydaily.com.au/report/northwind-lease"


def northwind(**changes: Any) -> Any:
    return make_lead("Northwind", domain="northwind.com.au", industry="Software", **changes)


def facts_by_key(report: CompanyReport) -> dict[str, Any]:
    return {fact.key: fact for fact in report.facts}


def test_the_facts_come_with_their_source_and_link_in_order() -> None:
    report = card_report(northwind(), load_rules())

    facts = facts_by_key(report)
    assert list(facts) == [
        "website",
        "industry",
        "owner",
        "staff_in_city",
        "office_m2",
        "expected_move",
    ]  # the facts the sample didn't find are left out
    assert (facts["website"].value, facts["website"].source_url) == ("acme.com.au", SITE)
    assert (facts["owner"].value, facts["owner"].source_url) == ("ASX-listed, Australian", ASX)
    assert facts["staff_in_city"].value == "250"
    assert facts["office_m2"].value == "2,500" and facts["office_m2"].label == "Office size (m²)"
    assert facts["expected_move"].certainty == "estimated"
    assert all(fact.source == "web" for fact in report.facts)
    assert (report.company, report.domain, report.city) == (
        "Northwind",
        "northwind.com.au",
        "Melbourne",
    )
    assert (report.result, report.result_label, report.score) == ("pass", "Pass", 70)


def test_a_fact_another_source_gave_says_so() -> None:
    lead = northwind()
    lead.card = {
        **lead.card,
        "fact_sources": [{"fact": "staff_in_city", "used": "signalhire", "others": []}],
        "office": {
            "lease_end": "2028-03",
            "lease_end_basis": "confirmed",
            "source": "property_daily",
        },
    }
    facts = facts_by_key(card_report(lead, load_rules()))
    assert facts["staff_in_city"].source == "signalhire"
    lease = facts["lease_end"]
    assert (lease.label, lease.value, lease.source, lease.certainty) == (
        "Lease ends",
        "2028-03",
        "property_daily",
        "confirmed",
    )


def test_the_signs_keep_their_words_from_the_rules_and_a_property_tool_says_so() -> None:
    rules = load_rules()
    words = {sign.id: sign.label for sign in rules.criteria.triggers.every}
    lead = northwind()
    sign = lead.card["triggers"][0]
    second = {
        **sign,
        "trigger": {**sign["trigger"], "id": "fast_growth", "source_url": PROPERTY_DAILY},
        "points": 12,
        "strength": "high",
        "from_search": True,
    }
    lead.card = {**lead.card, "triggers": [sign, second]}

    signs = card_report(lead, rules).signs
    assert [item.kind for item in signs] == ["lease_ending", "fast_growth"]
    first, other = signs
    assert first.label == words["lease_ending"]
    assert (first.source, first.source_url, first.checked) == ("web", NEWS, True)
    assert first.what_happened == "Acme's Collins Street lease ends in March 2028."
    assert first.date == "2028-03"
    assert (other.label, other.points, other.strength) == (words["fast_growth"], 12, "high")
    assert (other.source, other.checked) == ("property_daily", False)


def test_every_note_is_a_finding_and_why_now_keeps_its_lines() -> None:
    lead = northwind()
    lead.card = {
        **lead.card,
        "notes": [
            {
                "claim": "Northwind hired 40 staff in Melbourne this year.",
                "url": NEWS,
                "published": "2026-10-01",
                "angle": "people",
                "from_memory": False,
            },
            {"claim": "No link, so no finding.", "url": None, "angle": "money"},
        ],
        "why_now": {
            "reason": "Northwind is growing fast and its lease ends in March 2028.",
            "likely_next": "It looks for a bigger office in 2027.",
            "ask": ["Where will the new staff sit?"],
            "links": [NEWS],
            "when": {"text": "Lease ends March 2028 (confirmed)."},
            "size": {"text": "About 2,500 m²."},
            "confidence": "medium",
            "missing": ["The office's floor count"],
        },
    }
    report = card_report(lead, load_rules())
    (finding,) = report.findings
    assert (finding.text, finding.url, finding.angle) == (
        "Northwind hired 40 staff in Melbourne this year.",
        NEWS,
        "people",
    )
    why = report.why_now
    assert why is not None
    assert why.reason.startswith("Northwind is growing fast")
    assert (why.when, why.size, why.confidence) == (
        "Lease ends March 2028 (confirmed).",
        "About 2,500 m².",
        "medium",
    )
    assert why.ask == ["Where will the new staff sit?"] and why.links == [NEWS]


def test_an_exclusion_says_why_unless_a_person_overrode_it() -> None:
    lead = northwind(result="drop")
    excluded = {"reason_id": "law_firm", "label": "Law firm", "evidence": "It is a law firm."}
    lead.card = {**lead.card, "excluded": excluded}
    assert card_report(lead, load_rules()).left_out == "Law firm. It is a law firm."
    lead.card = {**lead.card, "excluded": {**excluded, "overridden_by": "Jo Sample"}}
    assert card_report(lead, load_rules()).left_out is None


def test_a_hubspot_id_goes_in_only_for_a_sure_match() -> None:
    sure = northwind(hubspot_status="in_hubspot", hubspot_id="301")
    assert card_report(sure, load_rules()).hubspot_id == "301"
    maybe = northwind(hubspot_status="possible_match", hubspot_id="301")
    assert card_report(maybe, load_rules()).hubspot_id is None


def test_an_old_card_with_parts_missing_still_makes_a_report() -> None:
    lead = northwind(tier=None)
    lead.card = {"summary": "  An older card.  ", "triggers": [{"points": 3}], "facts": None}
    report = card_report(lead, load_rules())
    assert (report.summary, report.facts, report.signs, report.findings) == (
        "An older card.",
        [],
        [],
        [],
    )
    assert report.why_now is None and report.tier is None
    assert CompanyReport.model_validate(report.model_dump(mode="json")) == report  # as saved


EMAIL = "jo.sample@northwind.example"
PHONE = "+61 3 9555 0142"
DIGITS = "9555 0142"  # in each phone number the card has


def dirty_northwind() -> Any:
    """Northwind's card with an email address or a phone number in each text it has."""
    lead = northwind(result="drop")
    card = lead.card
    sign = card["triggers"][0]
    facts = card["facts"]
    lead.card = {
        **card,
        "summary": f"Northwind is hiring. Ring Jo Sample on {PHONE} or write to {EMAIL}.",
        "facts": {**facts, "owner": {**facts["owner"], "value": f"Private. Ask {EMAIL}"}},
        "triggers": [
            {
                **sign,
                "trigger": {**sign["trigger"], "what_happened": f"Its lease ends, said {EMAIL}."},
            }
        ],
        "notes": [{"claim": "Reception is on (03) 9555 0142.", "url": NEWS, "angle": "people"}],
        "why_now": {
            "reason": f"Call {PHONE} before 2028-03-31.",
            "likely_next": f"It writes from {EMAIL}.",
            "ask": [f"Is {PHONE} the Melbourne office?"],
            "links": [NEWS],
            "when": {"text": f"Ask on {PHONE}."},
            "size": {"text": "About 1,200 m²."},
            "confidence": "low",
            "missing": [f"An answer from {EMAIL}"],
        },
        "excluded": {"reason_id": "law_firm", "label": "Law firm", "evidence": f"See {EMAIL}."},
        "office": {"lease_end": "2028-03", "lease_end_basis": "confirmed", "source": "web"},
    }
    return lead


def test_no_email_address_or_phone_number_reaches_the_report() -> None:
    """The card's free text is never checked for them, so the report blanks them in every text it
    copies. A person's name a page gave can stay (Jo Sample), and so do links, dates and sizes."""
    report = card_report(dirty_northwind(), load_rules())

    saved = report.model_dump_json()
    assert "@" not in saved and DIGITS not in saved
    assert report.summary == (
        "Northwind is hiring. Ring Jo Sample on [number left out] or write to [email left out]."
    )
    facts = facts_by_key(report)
    assert facts["owner"].value == "Private. Ask [email left out]"
    assert (facts["lease_end"].value, facts["owner"].source_url) == ("2028-03", ASX)
    (sign,) = report.signs
    assert (sign.what_happened, sign.date, sign.source_url) == (
        "Its lease ends, said [email left out].",
        "2028-03",
        NEWS,
    )
    (finding,) = report.findings
    assert (finding.text, finding.url) == ("Reception is on [number left out].", NEWS)
    why = report.why_now
    assert why is not None
    assert (why.reason, why.likely_next) == (
        "Call [number left out] before 2028-03-31.",
        "It writes from [email left out].",
    )
    assert (why.ask, why.when, why.size, why.missing, why.links) == (
        ["Is [number left out] the Melbourne office?"],
        "Ask on [number left out].",
        "About 1,200 m².",
        ["An answer from [email left out]"],
        [NEWS],
    )
    assert report.left_out == "Law firm. See [email left out]."


def test_the_hook_gives_the_report() -> None:
    assert RESEARCH.report.__name__ == "lead_report"
    assert RESEARCH.mode == "company"
