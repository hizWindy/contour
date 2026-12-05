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

The report's PLAN-V32 parts (choice 22), at the end:

- the leaders a public page named, the job titles, "Who they are", the open roles, the tender
  flag, the office's address, the boosters and every dampener, each with its source;
- the likely project's size with the score's own numbers and how they were worked out (the
  office's own size, the staff, or the size the company says it needs);
- Core Signal's signs, boosters and dampeners say so;
- no email address or phone number reaches these parts, a name or job title holding one is left
  out whole, and Signal Hire's people never come in;
- the room the office gives each person today, with a LinkedIn count doubled;
- a report made now is marked `brief`, and one saved before PLAN-V32 still loads, unmarked.

Made-up names only (Northwind; Dana Reid, Priya Nair, Jo Sample and Tom Hale; the samples' own
Acme links).
"""

from decimal import Decimal
from typing import Any

from apps.lead_finder.company_leads import RESEARCH, card_report
from apps.lead_finder.rules import load_rules
from core.company_leads import CompanyReport
from tests.lead_finder.factories import make_lead
from tests.lead_finder.samples import ASX, NEWS, SITE, fact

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
    assert (report.who_they_are, report.people, report.contact_roles, report.size) == (
        [],
        [],
        [],
        None,
    )
    assert report.boosters == [] and report.dampeners == []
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


# --- The report's PLAN-V32 parts (choice 22) ---------------------------------------------------

CORE_SIGNAL = "https://coresignal.com/"  # Core Signal's own page: only our code links to it
ADDRESS = "Level 5, 1 Sample Street, Melbourne VIC 3000"
WHO = [
    "Northwind makes freight software for retailers.",
    "Offices in Melbourne and Sydney, with its head office in Melbourne.",
    "Founded in 2009 and still owned by its founders.",
    "A fourth point is left out.",
]


def leader(name: str, role: str, url: str = NEWS) -> dict[str, Any]:
    """A leader as the research's form saves one (`facts.decision_makers`)."""
    return {"name": name, "role": role, "source_url": url, "source_date": None}


def briefed_northwind() -> Any:
    """Northwind's card with every part the report page reads: leaders a page named, job titles,
    "Who they are", open roles, the tender flag, the office's address, a booster from Core Signal
    and dampeners. Signal Hire's list names Tom Hale, who must never reach the report."""
    lead = northwind()
    card = lead.card
    facts = card["facts"]
    roles = [
        "Head of Property",
        "Chief Operating Officer",
        "head of property",  # the same title again: once
        "Workplace Manager",
        "Office Manager",
        "Facilities Manager",
        "Head of Workplace",  # a sixth: past the 5
    ]
    lead.card = {
        **card,
        "facts": {
            **facts,
            "decision_makers": [
                leader("Dana Reid", "Chief Executive Officer"),
                leader("Priya Nair", "Chief Financial Officer", ASX),
                leader("DANA REID", "Managing Director", SITE),  # the same person again: once
                leader("Jo Sample", "Head of People and Culture", SITE),
            ],
            "contact_roles": roles,
            "open_roles": fact(45, SITE).model_dump(mode="json"),
            "tender_only": fact(True).model_dump(mode="json"),
            "boosters": [
                *facts["boosters"],
                {
                    "id": "can_pay",
                    "evidence": "Northwind raised money in September 2026.",
                    "source_url": CORE_SIGNAL,
                },
            ],
        },
        "contact_roles": roles,
        "who_they_are": WHO,
        "signalhire_people": [
            {"name": "Tom Hale", "title": "Head of Property", "signalhire_id": "sh-301"}
        ],
        "office": {
            "address": ADDRESS,
            "lease_end": "2028-03",
            "lease_end_basis": "confirmed",
            "source": "property_daily",  # may go to Claude: call prep still leaves the address out
        },
        "dampeners": [
            {
                "id": "procurement",
                "label": "Procurement red flags",
                "state": "found",
                "strength": "moderate",
                "evidence": "Northwind buys its fit-outs through a tender portal.",
                "date": "2026-08",
                "url": NEWS,
                "can_reverse": "A new head of property could change it.",
                "waived": None,
            },
            {
                "id": "shrinking",
                "label": "Headcount down 10% or more in 12 months",
                "state": "found",
                "strength": "moderate",
                "evidence": "Core Signal: its headcount fell 12.5% in 12 months (400 to 350).",
                "date": "2026-11-30",
                "url": CORE_SIGNAL,
                "waived": "A merger explains it.",
            },
            {"id": "outsourcing", "label": "Old words", "state": "not_found"},
            {"id": "financial_stress", "label": "Financial stress", "state": "not_checked"},
            {"id": "competitor_tie", "label": "A known tie to a competitor"},  # no state: out
        ],
    }
    return lead


def test_the_report_names_the_leaders_and_job_titles_and_says_who_they_are() -> None:
    report = card_report(briefed_northwind(), load_rules())

    assert [(person.name, person.title, person.source_url) for person in report.people] == [
        ("Dana Reid", "Chief Executive Officer", NEWS),
        ("Priya Nair", "Chief Financial Officer", ASX),
        ("Jo Sample", "Head of People and Culture", SITE),
    ]
    assert report.contact_roles == [
        "Head of Property",
        "Chief Operating Officer",
        "Workplace Manager",
        "Office Manager",
        "Facilities Manager",
    ]
    assert report.who_they_are == WHO[:3]


def test_at_most_three_leaders_and_who_they_are_from_the_facts_on_an_older_card() -> None:
    lead = briefed_northwind()
    card = lead.card
    facts = card["facts"]
    older = {
        key: value for key, value in card.items() if key not in ("who_they_are", "contact_roles")
    }
    lead.card = {
        **older,
        "facts": {
            **facts,
            "decision_makers": [*facts["decision_makers"], leader("Tom Hale", "Director")],
            "who_they_are": ["  Northwind makes  freight software. ", "", 7],
        },
    }
    report = card_report(lead, load_rules())
    assert [person.name for person in report.people] == ["Dana Reid", "Priya Nair", "Jo Sample"]
    assert report.who_they_are == ["Northwind makes freight software."]
    assert report.contact_roles[0] == "Head of Property"  # the facts' own list


def test_the_open_roles_the_tender_flag_and_the_office_address_come_after_the_other_facts() -> None:
    facts = card_report(briefed_northwind(), load_rules()).facts
    assert [fact.key for fact in facts][-4:] == [
        "lease_end",
        "open_roles",
        "tender_only",
        "office_address",
    ]
    found = {fact.key: fact for fact in facts}
    assert (found["open_roles"].label, found["open_roles"].value) == ("Open roles", "45")
    assert (found["open_roles"].source, found["open_roles"].source_url) == ("web", SITE)
    tender = found["tender_only"]
    assert (tender.label, tender.value, tender.certainty) == (
        "Buys fit-outs only through tender portals",
        "Yes",
        "confirmed",
    )
    address = found["office_address"]
    assert (address.label, address.value, address.source, address.certainty) == (
        "Office address",
        ADDRESS,
        "property_daily",  # so call prep and the page can tell a property tool's value
        "confirmed",
    )


def test_the_boosters_and_every_dampener_come_with_the_rules_words_and_their_source() -> None:
    rules = load_rules()
    report = card_report(briefed_northwind(), rules)

    booster_words = {item.id: item.label for item in rules.criteria.boosters}
    assert [(item.id, item.source, item.source_url) for item in report.boosters] == [
        ("buys_strategy", "web", NEWS),
        ("can_pay", "core_signal", CORE_SIGNAL),
    ]
    assert [item.label for item in report.boosters] == [
        booster_words["buys_strategy"],
        booster_words["can_pay"],
    ]
    assert report.boosters[1].evidence == "Northwind raised money in September 2026."

    assert [(item.id, item.state) for item in report.dampeners] == [
        ("procurement", "found"),
        ("shrinking", "found"),
        ("outsourcing", "not_found"),
        ("financial_stress", "not_checked"),
    ]  # a dampener with no state is left out
    procurement, shrinking, outsourcing, stress = report.dampeners
    assert (procurement.label, procurement.strength, procurement.source) == (
        "Procurement red flags",
        "moderate",
        "web",
    )
    assert (procurement.evidence, procurement.date, procurement.source_url) == (
        "Northwind buys its fit-outs through a tender portal.",
        "2026-08",
        NEWS,
    )
    assert procurement.can_reverse == "A new head of property could change it."
    assert (shrinking.source, shrinking.waived) == ("core_signal", "A merger explains it.")
    assert outsourcing.label == "A global or national real estate outsourcing deal"  # the rules'
    assert (outsourcing.strength, outsourcing.evidence, stress.source_url) == (None, None, None)


def test_a_core_signal_sign_says_core_signal() -> None:
    lead = northwind()
    sign = lead.card["triggers"][0]
    growth = {
        **sign,
        "trigger": {
            **sign["trigger"],
            "id": "fast_growth",
            "what_happened": "Northwind's headcount grew 30% in 12 months.",
            "source_url": CORE_SIGNAL,
        },
    }
    lead.card = {**lead.card, "triggers": [sign, growth]}
    signs = card_report(lead, load_rules()).signs
    assert [(item.kind, item.source) for item in signs] == [
        ("lease_ending", "web"),
        ("fast_growth", "core_signal"),
    ]


def sized(m2: int, **facts: Any) -> Any:
    """Northwind's card with the score's size `m2`, estimated, and these facts changed. The
    office's own size isn't known unless a test gives it."""
    lead = northwind()
    card = lead.card
    changed = {
        key: value if isinstance(value, bool) else value.model_dump(mode="json")
        for key, value in facts.items()
    }  # a Fact, or a flag like staff_from_linkedin
    lead.card = {
        **card,
        "office_m2": m2,
        "office_m2_estimated": True,
        "facts": {**card["facts"], "office_m2": fact(None).model_dump(mode="json"), **changed},
    }
    return lead


def test_the_size_from_the_staff_gives_the_numbers_the_page_writes() -> None:
    """340 staff x 10 m² x A$1,500 per m²: about 3,400 m², about A$5.1M."""
    size = card_report(sized(3400, staff_in_city=fact(340, SITE)), load_rules()).size
    assert size is not None
    assert (size.m2, size.estimated, size.basis, size.staff, size.m2_per_staff) == (
        3400,
        True,
        "staff",
        340,
        10,
    )
    assert (size.fitout_aud, size.rate_per_m2_aud) == (Decimal(5_100_000), Decimal(1500))
    assert (size.needed_by, size.source_url) == (None, SITE)
    assert size.text == (
        "About 3,400 m², about $5.1M fitout (estimated: 340 staff x 10 m² x $1,500 per m²)."
    )
    saved = size.model_dump(mode="json")
    assert (saved["fitout_aud"], saved["rate_per_m2_aud"]) == ("5100000", "1500")  # Decimal


def test_a_linkedin_count_is_doubled_as_the_size_rule_counts_it() -> None:
    lead = sized(3400, staff_in_city=fact(170, SITE), staff_from_linkedin=True)
    size = card_report(lead, load_rules()).size
    assert size is not None
    assert (size.basis, size.staff, size.fitout_aud) == ("staff", 340, Decimal(5_100_000))
    assert "170 on LinkedIn x 2 = 340 staff" in (size.text or "")


def test_the_size_from_growth_says_when_it_is_needed() -> None:
    lead = sized(4000, size_needed_m2=fact(4000, ASX), growth_by=fact("2027-06", ASX))
    size = card_report(lead, load_rules()).size
    assert size is not None
    assert (size.basis, size.needed_by, size.staff, size.m2_per_staff) == (
        "growth",
        "2027-06",
        None,
        None,
    )
    assert (size.fitout_aud, size.source_url) == (Decimal(6_000_000), ASX)


def test_the_offices_own_size_and_a_saved_fitout_value() -> None:
    rules = load_rules()
    size = card_report(northwind(), rules).size  # the sample: 2,500 m², confirmed
    assert size is not None
    assert (size.m2, size.estimated, size.basis, size.staff) == (2500, False, "research", None)
    assert (size.fitout_aud, size.source_url) == (Decimal(3_750_000), NEWS)
    assert size.text is not None and size.text.startswith("2,500 m² (confirmed")

    lead = northwind()
    lead.card = {**lead.card, "fitout_aud": "4200000"}  # the score's own value wins
    saved = card_report(lead, rules).size
    assert saved is not None and saved.fitout_aud == Decimal(4_200_000)


def test_no_size_on_the_card_gives_none_and_an_old_card_keeps_its_line() -> None:
    rules = load_rules()
    assert card_report(northwind(office_m2=None), rules).size is None

    lead = northwind()
    lead.card = {
        "summary": "An older card.",
        "office_m2": 1200,
        "facts": {"name": "Northwind"},  # doesn't read as today's facts
        "why_now": {"size": {"text": "About 1,200 m²."}},
    }
    size = card_report(lead, rules).size
    assert size is not None
    assert (size.m2, size.basis, size.text, size.fitout_aud) == (
        1200,
        "other",
        "About 1,200 m².",
        Decimal(1_800_000),
    )


def test_no_email_or_phone_number_reaches_the_new_parts() -> None:
    """A leader or a job title holding an email address or a phone number is left out whole (a
    name never needs one), and so is a name that is a number. Other texts are blanked."""
    lead = briefed_northwind()
    card = lead.card
    roles = ["Head of Property", f"Write to {EMAIL}", f"Ring {PHONE}"]
    lead.card = {
        **card,
        "facts": {
            **card["facts"],
            "decision_makers": [
                leader(EMAIL, "Chief Executive Officer"),
                leader("Dana Reid", f"Call her on {PHONE}"),
                leader("0412 345 678", "Chief Operating Officer"),
                leader("12345", "Director"),
                leader("Priya Nair", "Chief Financial Officer", ASX),
            ],
            "contact_roles": roles,
            "boosters": [
                {"id": "can_pay", "evidence": f"Its results line is {PHONE}.", "source_url": ASX}
            ],
        },
        "contact_roles": roles,
        "who_they_are": [f"Its reception is on {PHONE}.", f"Write to {EMAIL} for its report."],
        "office": {"address": f"{ADDRESS}. Reception {PHONE}", "source": "arealytics"},
        "dampeners": [
            {
                "id": "procurement",
                "state": "found",
                "strength": "moderate",
                "evidence": f"Tenders go to {EMAIL}.",
                "url": NEWS,
                "can_reverse": f"Ask {PHONE}.",
                "waived": f"See {EMAIL}.",
            }
        ],
    }
    report = card_report(lead, load_rules())

    saved = report.model_dump_json()
    assert "@" not in saved and DIGITS not in saved and "0412" not in saved
    assert [(person.name, person.title) for person in report.people] == [
        ("Priya Nair", "Chief Financial Officer")
    ]
    assert report.contact_roles == ["Head of Property"]
    assert report.who_they_are == [
        "Its reception is on [number left out].",
        "Write to [email left out] for its report.",
    ]
    assert report.boosters[0].evidence == "Its results line is [number left out]."
    (dampener,) = report.dampeners
    assert (dampener.evidence, dampener.can_reverse, dampener.waived) == (
        "Tenders go to [email left out].",
        "Ask [number left out].",
        "See [email left out].",
    )
    address = {fact.key: fact for fact in report.facts}["office_address"]
    assert address.value == f"{ADDRESS}. Reception [number left out]"


def test_signal_hires_people_never_reach_the_report() -> None:
    """Signal Hire's list stays on the card: the report's people are only those a public page
    named. A Signal Hire staff count is still a fact's source."""
    lead = northwind()
    lead.card = {
        **lead.card,
        "signalhire_people": [
            {"name": "Tom Hale", "title": "Head of Property", "signalhire_id": "sh-301"},
            {"name": "Priya Nair", "title": "Chief Financial Officer", "signalhire_id": "sh-302"},
        ],
        "fact_sources": [{"fact": "staff_in_city", "used": "signalhire", "others": []}],
    }
    report = card_report(lead, load_rules())
    assert report.people == [] and report.contact_roles == []
    saved = report.model_dump_json()
    assert "Tom Hale" not in saved and "Priya Nair" not in saved and "sh-30" not in saved
    assert facts_by_key(report)["staff_in_city"].source == "signalhire"

    briefed = card_report(briefed_northwind(), load_rules())  # Tom Hale is in its Signal Hire list
    assert "Tom Hale" not in briefed.model_dump_json()


def test_a_report_saved_before_plan_v32_still_loads() -> None:
    """A report saved as JSON before the new parts: each reads as empty, and the rest as before.
    Its Core Signal values said "web" then, which still reads."""
    report = card_report(briefed_northwind(), load_rules())
    saved = report.model_dump(mode="json")
    parts = ("who_they_are", "people", "contact_roles", "size", "boosters", "dampeners")
    for part in (*parts, "room", "brief"):
        del saved[part]
    old = CompanyReport.model_validate(saved)
    assert (old.who_they_are, old.people, old.contact_roles, old.size) == ([], [], [], None)
    assert old.boosters == [] and old.dampeners == []
    assert (old.room, old.brief, report.brief) == (None, False, True)
    assert (old.facts, old.signs, old.summary) == (report.facts, report.signs, report.summary)
    assert CompanyReport.model_validate(report.model_dump(mode="json")) == report  # as saved now


def test_the_room_for_each_person_is_the_offices_own_size_over_its_staff() -> None:
    """The sample: a 2,500 m² office for 250 staff, both confirmed, is 10 m² a person."""
    rules = load_rules()
    room = card_report(northwind(), rules).room
    assert room is not None
    assert (room.office_m2, room.staff, room.m2_per_person, room.estimated) == (
        2500,
        250,
        10,
        False,
    )

    # A LinkedIn count is doubled, as the size rule counts it, and makes it an estimate.
    lead = northwind()
    lead.card = {
        **lead.card,
        "facts": {
            **lead.card["facts"],
            "staff_in_city": fact(105, SITE).model_dump(mode="json"),
            "staff_from_linkedin": True,
        },
    }
    room = card_report(lead, rules).room
    assert room is not None
    assert (room.staff, room.m2_per_person, room.estimated) == (210, 12, True)


def test_no_room_without_the_offices_own_size_or_its_staff() -> None:
    rules = load_rules()
    # The size worked out from the staff isn't the office's own: no room per person.
    assert card_report(sized(3400, staff_in_city=fact(340, SITE)), rules).room is None
    lead = northwind()
    lead.card = {
        **lead.card,
        "facts": {**lead.card["facts"], "staff_in_city": fact(None).model_dump(mode="json")},
    }
    assert card_report(lead, rules).room is None
    lead.card = {"summary": "An older card.", "facts": {"name": "Northwind"}}
    assert card_report(lead, rules).room is None
