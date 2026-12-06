"""More for the lead card to show (PLAN-V34 T6-1, choice 40).

Five facts, asked in the second answer form, each with a link, a date and a label, and "Not known"
when no note says: who runs their tender (one firm, with its role), when to call (space listed for
sublease), what to pitch (the building and floors, and a green rating or goal) and can they pay (an
insolvency notice in the last 3 years). They show on the card only: no score and no result
changes. The fast tests need nothing; the last ones use the test database, with the fake Claude
and the fake embedder.
"""

import json
import re
from datetime import date
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.fields import (
    EM_DASH,
    EN_DASH,
    INSOLVENCY_YEARS,
    MORE_TO_SHOW,
    TENDER_FIRM,
    TEXT_FACTS,
    CompanyCoreForm,
    CompanyExtrasForm,
    CompanyFacts,
    Fact,
    join_facts,
)
from apps.lead_finder.lead_store import get_detail
from apps.lead_finder.prompts import extract_prompt, research_prompt
from apps.lead_finder.research import (
    ANGLE_FOCUS,
    ANGLES,
    EXTRAS_MISSED,
    TENURE_ANGLES,
    LeadCard,
    ResearchRequest,
    empty_facts,
    research_company,
)
from apps.lead_finder.rules import load_rules
from apps.lead_finder.schemas import LeadDetail
from apps.lead_finder.scoring import judge
from apps.lead_finder.sources import check_sources
from core.abn.numbers import own_site_abns
from core.claude.client import ClaudeError
from core.claude.forms import form_schema, form_size
from core.config import get_settings
from core.hubspot.matching import HubSpotMatch
from tests.core.abn_fake import NORTHWIND_ABN
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import (
    ASX,
    NEWS,
    SITE,
    FakeClaude,
    fact,
    found_dampener,
    make_facts,
    move,
    with_dampeners,
)

RULES = load_rules()
TODAY = date(2026, 12, 6)
SEEN = [NEWS, ASX, SITE]
ASIC = "https://publishednotices.asic.gov.au/browsesearch-notices/?company=sample"
NEW = HubSpotMatch(status="new")
# The biggest answer form Claude accepted live (PLAN-V20 M1, 17 Nov). No live check can run before
# PLAN-V34's deploy, so both forms stay within it.
CHECKED_LIVE = 7_697


def filled(**changes: Any) -> dict[str, Fact[Any]]:
    """Every new fact known, as Claude would answer from the sample's notes (made-up firms)."""
    return {
        "tender_firm": fact("Sample Advisory (tenant advisor)", NEWS),
        "sublease": fact("Level 12, about 1,200 m²", NEWS, "estimated"),
        "building": fact("Levels 9 and 10, 1 Sample Street", NEWS),
        "green": fact("Company goal: net zero by 2030", ASX),
        "insolvency_notice": fact(False, ASIC),
        **changes,
    }


def as_answered(facts: CompanyFacts) -> CompanyFacts:
    """The facts as the research keeps them: checked again as a whole, as `join_facts` does."""
    return CompanyFacts.model_validate(facts.model_dump(mode="json"))


def notice(value: bool, url: str = NEWS, day: str | None = "2026-10-01") -> Fact[Any]:
    return Fact(value=value, source_url=url, source_date=day, label="confirmed")


# --- The answer form ----------------------------------------------------------------------------


def test_the_new_facts_are_asked_in_the_second_form_and_the_first_is_untouched() -> None:
    """The first form holds most of what judges a lead, and stays as it was live (7,632
    characters). The facts for the card are in the second, which had room: one fact each for the
    tender firm and the green, as choice 40 words them, keeps it within the size checked live."""
    assert form_size(CompanyCoreForm).characters == 7_632
    assert form_size(CompanyExtrasForm).characters <= CHECKED_LIVE
    assert set(MORE_TO_SHOW) <= set(CompanyExtrasForm.model_fields)
    assert not set(MORE_TO_SHOW) & set(CompanyCoreForm.model_fields)
    first = json.dumps(form_schema(CompanyCoreForm))
    assert not any(name in first for name in MORE_TO_SHOW)
    second = form_schema(CompanyExtrasForm)
    assert set(MORE_TO_SHOW) <= set(second["required"])  # Claude answers every one


def test_the_facts_fill_from_the_two_answers_and_are_unknown_without_the_second() -> None:
    facts = make_facts(**filled())
    dump = facts.model_dump(mode="json")
    first = CompanyCoreForm.model_validate({n: dump[n] for n in CompanyCoreForm.model_fields})
    second = CompanyExtrasForm.model_validate({n: dump[n] for n in CompanyExtrasForm.model_fields})
    joined = join_facts(first, second)
    assert {name: getattr(joined, name) for name in MORE_TO_SHOW} == filled()
    without = join_facts(first)  # the second form failed
    assert all(getattr(without, name).value is None for name in MORE_TO_SHOW)


def test_not_known_is_an_answer_claude_may_give_for_each() -> None:
    """Claude writes null and empty text when no note says. Python keeps None: "Not known"."""
    unknown = {"value": None, "source_url": "", "source_date": "", "label": ""}
    dump = make_facts().model_dump(mode="json") | dict.fromkeys(MORE_TO_SHOW, unknown)
    second = CompanyExtrasForm.model_validate({n: dump[n] for n in CompanyExtrasForm.model_fields})
    for name in MORE_TO_SHOW:
        answer = getattr(second, name)
        assert (answer.value, answer.source_url, answer.source_date, answer.label) == (
            None,
            None,
            None,
            None,
        )


def test_an_empty_research_and_the_sample_know_none_of_them() -> None:
    for facts in (empty_facts("Northwind Advisory"), make_facts()):
        assert all(getattr(facts, name).value is None for name in MORE_TO_SHOW)


def test_each_text_fact_is_one_plain_line_with_no_email_or_phone() -> None:
    told = filled(
        sublease=fact(f"Level 12 {EM_DASH} about 1,200 m²\nCall the agent on 0412 345 678", NEWS),
        building=fact(f"Levels 9{EN_DASH}10, 1 Sample Street. Leasing: leasing@example.com", NEWS),
        green=fact("word " * 80, ASX),
        tender_firm=fact("  Sample   Advisory  (tenant advisor) ", NEWS),
    )
    kept = as_answered(make_facts(**told))
    assert kept.sublease.value == "Level 12, about 1,200 m² Call the agent on [number left out]"
    assert kept.building.value == "Levels 9-10, 1 Sample Street. Leasing: [email left out]"
    assert kept.tender_firm.value == "Sample Advisory (tenant advisor)"
    green = kept.green.value or ""
    assert len(green) <= 200 and green.endswith("...")
    assert kept.green.source_url == ASX  # cut, not dropped: the answer was paid for


def test_the_tender_firm_is_cut_to_a_names_length() -> None:
    long_name = "Sample " * 40
    kept = as_answered(make_facts(**filled(tender_firm=fact(long_name, NEWS))))
    assert len(kept.tender_firm.value or "") <= 120
    assert TENDER_FIRM in TEXT_FACTS and set(TEXT_FACTS) < set(MORE_TO_SHOW)


def test_a_text_fact_with_nothing_left_is_unknown_with_no_link() -> None:
    kept = as_answered(make_facts(**filled(green=fact(f" {EM_DASH} ", NEWS))))
    green = kept.green
    assert (green.value, green.source_url, green.source_date, green.label) == (
        None,
        None,
        None,
        None,
    )


# --- The source check ---------------------------------------------------------------------------


def test_each_keeps_its_link_and_date_only_from_a_page_the_research_read() -> None:
    kept = check_sources(make_facts(**filled()), [*SEEN, ASIC], RULES.criteria, today=TODAY)
    assert {name: getattr(kept.facts, name) for name in MORE_TO_SHOW} == filled()
    assert kept.dropped == []

    unread = "https://news.example.com/sample-advisory-appointed"
    checked = check_sources(
        make_facts(**filled(tender_firm=fact("Sample Advisory (tenant advisor)", unread))),
        [*SEEN, ASIC],
        RULES.criteria,
    )
    assert checked.facts.tender_firm.value is None
    assert checked.facts.tender_firm.source_url is None
    assert any(line.startswith("tender_firm: link not among") for line in checked.dropped)


def test_a_link_on_a_blocked_site_is_dropped_even_when_it_was_read() -> None:
    seller = "https://www.zoominfo.com/c/sample-logistics/123"
    checked = check_sources(
        make_facts(**filled(building=fact("Level 3, 2 Sample Road", seller))),
        [*SEEN, ASIC, seller],
        RULES.criteria,
    )
    assert checked.facts.building.value is None
    assert any(line.startswith("building: blocked site") for line in checked.dropped)


def test_no_insolvency_notice_stands_only_on_asics_own_page() -> None:
    """Only ASIC's published notices can show there is none. A news page, even one the research
    read, can't, so the fact is "Not known", never "no notice"."""
    on_asic = check_sources(
        make_facts(insolvency_notice=notice(False, ASIC)), [*SEEN, ASIC], RULES.criteria
    )
    assert on_asic.facts.insolvency_notice.value is False
    assert on_asic.dropped == []

    on_news = check_sources(make_facts(insolvency_notice=notice(False)), SEEN, RULES.criteria)
    assert on_news.facts.insolvency_notice.value is None
    assert on_news.facts.insolvency_notice.source_url is None
    assert on_news.dropped == [
        'insolvency_notice: "no notice" needs ASIC\'s own page as its link. Marked unknown.'
    ]


def test_a_notice_found_may_come_from_news_or_from_asic() -> None:
    for url in (NEWS, ASIC):
        kept = check_sources(
            make_facts(insolvency_notice=notice(True, url)), [*SEEN, ASIC], RULES.criteria
        )
        assert kept.facts.insolvency_notice.value is True


@pytest.mark.parametrize(
    ("day", "stands"),
    [
        ("2026-10-01", True),
        ("2023-12-06", True),  # exactly 3 years before 6 Dec 2026
        ("2023-12-05", False),
        ("2023-12", True),  # may be after 6 Dec 2023
        ("2023-11", False),  # every day of it is older
        ("2023", True),  # may be December 2023
        ("2022", False),
        (None, True),  # no date: it isn't known to be old
        ("not a date", True),
    ],
)
def test_a_notice_from_before_the_last_3_years_is_unknown(day: str | None, stands: bool) -> None:
    facts = make_facts(insolvency_notice=notice(True, NEWS, day))
    checked = check_sources(facts, SEEN, RULES.criteria, today=TODAY)
    assert (checked.facts.insolvency_notice.value is True) is stands
    too_old = "insolvency_notice: the notice is older than 3 years. Marked unknown."
    assert (too_old in checked.dropped) is not stands
    assert INSOLVENCY_YEARS == 3
    # Without the research's day, no notice is dropped for its age
    assert check_sources(facts, SEEN, RULES.criteria).facts.insolvency_notice.value is True


def test_on_29_february_three_years_back_is_28_february() -> None:
    leap = date(2028, 2, 29)
    facts = make_facts(insolvency_notice=notice(True, NEWS, "2025-02-28"))
    assert check_sources(facts, SEEN, RULES.criteria, today=leap).facts.insolvency_notice.value
    older = make_facts(insolvency_notice=notice(True, NEWS, "2025-02-27"))
    checked = check_sources(older, SEEN, RULES.criteria, today=leap)
    assert checked.facts.insolvency_notice.value is None


# --- No score and no result changes -------------------------------------------------------------

# The made-up leads of the free rejudge (T6-1's Log): each result the rules give, and a dampener
CASES: dict[str, dict[str, Any]] = {
    "a pass": {},
    "lease only, a watch": {"triggers": make_facts().triggers[:1]},
    "unhealthy, a strong dampener": {"healthy": fact(False, ASX)},
    "a recent fitout": {
        "dampeners": with_dampeners(found_dampener("recent_fitout", date="2024-05"))
    },
    "past the lead stage": {"expected_move": move("committed", "2027", evidence="signed a lease")},
    "too small": {"staff_in_city": fact(20), "office_m2": fact(200)},
    "a director review": {"industry_group": "Education"},
    "tender only": {"tender_only": fact(True)},
}


@pytest.mark.parametrize("changes", CASES.values(), ids=CASES.keys())
@pytest.mark.parametrize(
    "new",
    [
        filled(),
        filled(insolvency_notice=notice(True)),  # even a notice found changes nothing
        filled(insolvency_notice=fact(None)),
    ],
    ids=["no notice", "a notice", "not known"],
)
def test_the_new_facts_change_no_score_and_no_result(
    changes: dict[str, Any], new: dict[str, Fact[Any]]
) -> None:
    """The rules never read them: the whole verdict is the same, with them known or not."""
    without = judge(as_answered(make_facts(**changes)), NEW, RULES, TODAY)
    with_them = judge(as_answered(make_facts(**changes, **new)), NEW, RULES, TODAY)
    assert with_them == without


# --- The prompts --------------------------------------------------------------------------------


def test_the_extract_prompt_says_what_each_new_fact_means() -> None:
    text = extract_prompt(RULES).text
    for name in MORE_TO_SHOW:
        assert text.count(f"\n- {name}: ") == 1, name
    assert f"from the last {INSOLVENCY_YEARS} years" in text
    assert len(MORE_TO_SHOW) == 5
    assert (
        "The last five facts, from tender_firm to insolvency_notice, name firms and places" in text
    )
    assert "never a person's name, an email or a phone number" in text
    assert '"Sample Advisory (tenant advisor)"' in text  # the firm and its role
    assert '"Company goal: net zero by 2030"' in text  # the green fact says which it is


def test_the_research_prompt_asks_for_them_and_keeps_its_safety_lines() -> None:
    text = research_prompt().text
    assert "Never record emails or phone numbers." in text  # PLAN-V34 choice 39: it stays
    assert "Nobody else's name." in text
    assert "never a person at the firm" in text
    assert "publishednotices.asic.gov.au" in text
    assert f"from the last {INSOLVENCY_YEARS} years" in text
    for words in ("tenant advisor", "project manager", "NABERS", "Green Star", "sublease"):
        assert words in text


def test_the_research_spends_at_most_one_search_on_them() -> None:
    """Each angle has only a few searches (`searches_per_request`), for the signs. So ASIC's
    notices are checked once, on the money angle, which every research runs and which already looks
    for any administration, and the other facts are noted only from pages read anyway."""
    text = research_prompt().text
    assert "On the money angle, use one search at most to check ASIC's published notices" in text
    assert "money" in ANGLES and "money" in TENURE_ANGLES
    assert "administration" in ANGLE_FOCUS["money"]
    assert "On the other angles, note such a notice only when a page you read shows one." in text
    assert "When a page you read shows them, note the building and floors" in text
    assert "Don't spend a search on these alone." in text
    assert "when a page names the firm" in text


def test_the_research_notes_the_abn_its_own_website_shows() -> None:
    """PLAN-V34 T6-2 (choice 41): ABN Lookup takes an ABN from the company's own site first
    (`core.abn.numbers.own_site_abns`), so the research notes one a page there shows, the way that
    rule reads it: the word ABN, then the 11 digits. The prompt holds no example number, so Claude
    can't copy one. Such a note on the company's own page is found, and on a news page it isn't.
    tests/lead_finder/test_abn_research.py follows one through a research to the card."""
    text = research_prompt().text
    line = (
        "When a page you read on the company's own website shows its ABN, note it with that "
        'page\'s link: the word "ABN", then its 11 digits as the page writes them.'
    )
    assert text.count(line) == 1
    assert re.search(r"\d{2}[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{3}", text) is None
    assert "Never record emails or phone numbers." in text  # an ABN is a company's, not contact
    own_page = "https://www.northwindpartners.com.au/terms"
    spaced = f"{NORTHWIND_ABN[:2]} {NORTHWIND_ABN[2:5]} {NORTHWIND_ABN[5:8]} {NORTHWIND_ABN[8:]}"
    for written in (spaced, NORTHWIND_ABN):
        claim = f"Northwind Partners' terms page shows ABN {written}."
        assert own_site_abns([(own_page, claim)], "northwindpartners.com.au") == {
            NORTHWIND_ABN: own_page
        }
        assert own_site_abns([(NEWS, claim)], "northwindpartners.com.au") == {}


# --- The API answer -----------------------------------------------------------------------------


def test_the_lead_answer_carries_them_and_the_websites_types_may_lack_them() -> None:
    """`LeadDetail` (GET /lead-finder/leads/{id}) has them in `facts`. Each is optional in the
    website's types, so its test cards written before them still type-check."""
    schema = LeadDetail.model_json_schema(mode="serialization")
    facts = schema["$defs"]["CompanyFacts"]
    assert set(MORE_TO_SHOW) <= set(facts["properties"])
    assert not set(MORE_TO_SHOW) & set(facts["required"])
    assert "open_roles" not in facts["required"]  # as before


# --- On the test database -----------------------------------------------------------------------


async def research(session: AsyncSession, claude: FakeClaude, company: str) -> LeadCard:
    return await research_company(
        session,
        FakeEmbedder(),
        claude,
        RULES,
        get_settings(),
        ResearchRequest(company=company, city="Melbourne", use_memory=False),
        today=TODAY,
    )


@pytest.mark.integration
async def test_the_facts_reach_the_card_and_the_api_from_the_fake_claudes_answer(
    session: AsyncSession,
) -> None:
    """The fake Claude answers with the facts. Each reaches the saved card and the lead's API
    answer with its link, date and label. The same company without them gets the same result and
    score, and its card says "Not known" (null) for each."""
    told = filled(insolvency_notice=notice(True))  # the fake's notes hold no ASIC page
    known = await research(session, FakeClaude(facts=make_facts(**told)), "Acme Software")
    await session.commit()
    plain = await research(session, FakeClaude(facts=make_facts()), "Acme Software Two")
    await session.commit()

    assert {name: getattr(known.facts, name) for name in MORE_TO_SHOW} == told
    assert (known.result, known.score, known.tier) == (plain.result, plain.score, plain.tier)
    assert known.score_parts == plain.score_parts and known.dampeners == plain.dampeners

    detail = await get_detail(session, known.id)
    assert detail is not None
    answer = detail.model_dump(mode="json")["facts"]
    assert answer["tender_firm"] == {
        "value": "Sample Advisory (tenant advisor)",
        "source_url": NEWS,
        "source_date": "2026-10-01",
        "label": "confirmed",
    }
    assert answer["sublease"]["label"] == "estimated"
    assert answer["sublease"]["value"] == "Level 12, about 1,200 m²"
    assert answer["green"]["value"] == "Company goal: net zero by 2030"
    assert answer["insolvency_notice"]["value"] is True

    nothing = await get_detail(session, plain.id)
    assert nothing is not None
    for name in MORE_TO_SHOW:
        assert nothing.model_dump(mode="json")["facts"][name]["value"] is None


@pytest.mark.integration
async def test_the_second_form_failing_leaves_them_not_known(session: AsyncSession) -> None:
    busy = ClaudeError("Claude is busy right now", "Try again in a minute.")
    claude = FakeClaude(facts=make_facts(**filled()), extras_error=busy)
    card = await research(session, claude, "Acme Software")
    assert all(getattr(card.facts, name).value is None for name in MORE_TO_SHOW)
    assert EXTRAS_MISSED in card.problems
    assert "and 11 more facts couldn't be filled" in EXTRAS_MISSED
