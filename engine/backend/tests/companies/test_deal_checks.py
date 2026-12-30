"""The deal checks and the rating (PLAN-V29 T5-2, choice 31): pure code, no database.

Done when (PLAN-V29 T5-2): each check and the rating, on made-up deals, with the edges: 14 days
without contact, 45 days in one stage, and no contacts copied yet ("Needs HubSpot contacts",
never a guess). Also: the rules file is checked at start-up, the facts hold no name and not the
next step's text, and `apps.companies.deals` still gives the Companies page's stage rule after
the move into the package. Made-up names only (Northwind, Sample Logistics Pty Ltd, Jo Sample).
"""

from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import ValidationError

from apps.companies.deals.checks import (
    CHECK_IDS,
    RULES_FILE,
    CheckResult,
    DealContact,
    DealFacts,
    EngagementFacts,
    Reached,
    check_deal,
    deal_facts,
    last_contact_day,
    load_rules,
    read_rules,
    senior_role,
    span,
)
from core.hubspot.mapping import load_field_map
from core.hubspot.models import HubSpotCompany, HubSpotContact, HubSpotDeal

TODAY = date(2026, 11, 30)
QUIET = 14  # the setting today_quiet_days, as Today has it
RULES = load_rules()

# A deal with nothing wrong: every check is clear.
GOOD = DealFacts(
    pipeline="Sales Pipeline",
    stage="Qualified Deal",
    owner_id="11",
    amount=Decimal("250000.00"),
    close_date=TODAY + timedelta(days=60),
    stage_entered=TODAY - timedelta(days=10),
    last_contact=TODAY - timedelta(days=3),
    has_next_step=True,
    contacts_count=3,
    contacts=(
        DealContact(title="Chief Financial Officer", last_contact=TODAY - timedelta(days=5)),
    ),
    custom={"decision_maker_tagged": "Yes", "strong_incumbent": "No"},
    # PLAN-V40: a meeting this month, and two people reached, so the engagement checks are clear.
    engagement=EngagementFacts(
        last_call=TODAY - timedelta(days=3),
        meetings=(TODAY - timedelta(days=10),),
        people=(
            Reached(last=TODAY - timedelta(days=3), senior="the CFO"),
            Reached(last=TODAY - timedelta(days=10)),
        ),
    ),
)


def days_ago(days: int) -> date:
    return TODAY - timedelta(days=days)


def run(facts: DealFacts, quiet_days: int = QUIET) -> dict[str, CheckResult]:
    return {r.id: r for r in check_deal(facts, today=TODAY, quiet_days=quiet_days).results}


def one(check: str, quiet_days: int = QUIET, **changes: Any) -> CheckResult:
    return run(GOOD.model_copy(update=changes), quiet_days)[check]


def flagged(result: CheckResult, words: str) -> bool:
    return result.state == "flag" and result.words == words


# --- The good deal, and the rules file ----------------------------------------------------------


def test_a_deal_with_nothing_wrong_is_green_with_every_check_clear() -> None:
    checks = check_deal(GOOD, today=TODAY, quiet_days=QUIET)
    assert (checks.rating, checks.flags, checks.top) == ("green", 0, None)
    assert [r.id for r in checks.results] == list(CHECK_IDS)  # the rules' order
    assert all(r.state == "clear" and r.words is None for r in checks.results)


def test_the_shipped_rules_load_and_the_companies_start_up_check_reads_them() -> None:
    from apps.companies.app import check_rules

    check_rules()
    assert (RULES.rule("stuck_in_stage").days, RULES.rule("senior_not_contacted").days) == (45, 90)
    assert RULES.rule("few_contacts").most == 1
    assert (RULES.rating.red_from, RULES.rating.amber_from) == (2, 1)
    assert RULES.waiting.needs_contacts == "Needs HubSpot contacts"


# --- Each check ----------------------------------------------------------------------------------


def test_the_close_date_has_passed() -> None:
    assert flagged(
        one("close_date_passed", close_date=days_ago(1)), "The close date passed 1 day ago"
    )
    passed = one("close_date_passed", close_date=days_ago(40))
    assert passed.words == "The close date passed 40 days ago"
    assert passed.action == "Agree a new close date with the client, then change it in HubSpot"
    assert one("close_date_passed", close_date=TODAY).state == "clear"  # today hasn't passed
    assert one("close_date_passed", close_date=None).state == "clear"  # missing, not passed


def test_no_next_step_needs_both_the_step_and_the_next_activity_empty() -> None:
    assert flagged(one("no_next_step", has_next_step=False, next_activity=None), "No next step")
    assert one("no_next_step", has_next_step=False, next_activity=TODAY).state == "clear"
    assert one("no_next_step", has_next_step=True, next_activity=None).state == "clear"


def test_no_contact_flags_from_14_days_and_a_deal_never_contacted() -> None:
    """The edge: 13 days is fine, 14 is quiet, as Today counts it (`deals_to_nudge`)."""
    assert one("no_contact", last_contact=days_ago(13)).state == "clear"
    assert flagged(one("no_contact", last_contact=days_ago(14)), "No contact for 14 days")
    assert flagged(one("no_contact", last_contact=days_ago(75)), "No contact for 2 months")
    never = one("no_contact", last_contact=None)
    assert flagged(never, "No contact on record")
    assert never.action == "Call the main contact this week"
    # The number is the setting's, not the file's.
    assert one("no_contact", quiet_days=30, last_contact=days_ago(14)).state == "clear"
    assert one("no_contact", quiet_days=30, last_contact=days_ago(30)).state == "flag"


def test_in_one_stage_for_45_days_or_more() -> None:
    """The edge: 44 days is fine, 45 is too long. Before the next full sync it isn't known."""
    assert one("stuck_in_stage", stage_entered=days_ago(44)).state == "clear"
    assert flagged(one("stuck_in_stage", stage_entered=days_ago(45)), "In this stage for 45 days")
    assert one("stuck_in_stage", stage_entered=days_ago(130)).words == "In this stage for 4 months"
    unknown = one("stuck_in_stage", stage_entered=None)
    assert (unknown.state, unknown.action) == ("not_known", None)
    assert unknown.words == "Not known yet. The next full HubSpot sync fills it in."


def cfo(days: int | None) -> tuple[DealContact, ...]:
    seen = None if days is None else days_ago(days)
    return (DealContact(title="CFO", last_contact=seen),)


def test_a_senior_contact_not_contacted_for_90_days() -> None:
    assert one("senior_not_contacted", contacts=cfo(89)).state == "clear"
    quiet = one("senior_not_contacted", contacts=cfo(90))
    assert flagged(quiet, "Not contacted for 3 months: the CFO")
    assert quiet.action == "Call the CFO: not contacted for 3 months"
    never = one("senior_not_contacted", contacts=cfo(None))
    assert flagged(never, "No contact on record: the CFO")
    assert never.action == "Call the CFO: no contact on record"
    assert one("senior_not_contacted", contacts=()).state == "clear"  # no senior on the deal


def test_the_senior_check_names_the_quietest_and_never_a_junior_title() -> None:
    contacts = (
        DealContact(title="Executive Assistant to the CEO", last_contact=None),  # never senior
        DealContact(title="Office Manager", last_contact=None),  # not senior
        DealContact(title="Managing Director", last_contact=days_ago(100)),
        DealContact(title="Head of Property", last_contact=days_ago(200)),
    )
    result = one("senior_not_contacted", contacts=contacts)
    assert result.words == "Not contacted for 6 months: the head of property"
    tie = (
        DealContact(title="Finance Director", last_contact=days_ago(120)),
        DealContact(title="CEO and Founder", last_contact=days_ago(120)),
    )
    assert one("senior_not_contacted", contacts=tie).words == "Not contacted for 4 months: the CEO"


@pytest.mark.parametrize(
    ("title", "role"),
    [
        ("CEO", "the CEO"),
        ("Managing Director, APAC", "the CEO"),
        ("Chief Financial Officer", "the CFO"),
        ("Finance Director", "the CFO"),
        ("Head of Workplace", "the head of property"),
        ("Chief People Officer", "the head of people"),
        ("Head of Sales", "a senior leader"),
        ("Director, Strategy", "a senior leader"),
        ("Executive Assistant to the CFO", None),
        ("Sales Coordinator", None),
        ("Office Manager", None),
        ("Chiefly Sales", None),  # "chief" inside another word doesn't count
        (None, None),
    ],
)
def test_who_counts_as_senior(title: str | None, role: str | None) -> None:
    found = senior_role(title, RULES)
    assert (found[0] if found else None) == role


@pytest.mark.parametrize(
    ("answer", "state"),
    [("Yes", "clear"), ("Jo Sample", "clear"), ("No", "flag"), ("Not sure", "flag"), ("", "flag")],
)
def test_no_decision_maker_tagged(answer: str, state: str) -> None:
    result = one("no_decision_maker", custom={"decision_maker_tagged": answer})
    assert result.state == state
    if state == "flag":
        assert result.words == "No decision maker tagged"


def test_no_decision_maker_field_at_all_is_not_tagged() -> None:
    assert one("no_decision_maker", custom={}).state == "flag"


@pytest.mark.parametrize(
    ("incumbent", "risks", "words"),
    [
        ("Yes", None, "A strong incumbent is named"),
        (
            "No",
            "Another firm is competing hard for the fitout.",
            "A competitor is named in the risks",
        ),
        (
            None,
            "No competition so far, but the rival firm called them.",
            "A competitor is named in the risks",
        ),
        ("No", "No strong competitor so far.", None),
        ("Not sure", "Budget not approved yet.", None),
        (None, None, None),
    ],
)
def test_a_strong_incumbent_or_a_competitor_named(
    incumbent: str | None, risks: str | None, words: str | None
) -> None:
    custom = {"decision_maker_tagged": "Yes"}
    if incumbent is not None:
        custom["strong_incumbent"] = incumbent
    if risks is not None:
        custom["risks_and_challenges"] = risks
    result = one("incumbent_or_competitor", custom=custom)
    assert (result.state, result.words) == (("flag", words) if words else ("clear", None))


def test_one_contact_or_none() -> None:
    assert flagged(one("few_contacts", contacts_count=0), "No contacts on the deal")
    assert flagged(one("few_contacts", contacts_count=1), "Only one contact on the deal")
    assert one("few_contacts", contacts_count=2).state == "clear"
    # HubSpot's count not read yet: the contacts our copy has on the deal count instead.
    assert one("few_contacts", contacts_count=None, contacts=cfo(1) * 2).state == "clear"
    assert one("few_contacts", contacts_count=None, contacts=cfo(1)).state == "flag"


# --- No contacts copied yet ----------------------------------------------------------------------


def test_with_no_contacts_copied_the_checks_that_need_them_wait_and_never_guess() -> None:
    """The edge: our copy has no contacts yet (the key lacks the contacts scope)."""
    waiting = GOOD.model_copy(update={"contacts": None, "contacts_count": None})
    checks = check_deal(waiting, today=TODAY, quiet_days=QUIET)
    results = {r.id: r for r in checks.results}
    for check in ("senior_not_contacted", "few_contacts"):
        assert (results[check].state, results[check].words) == (
            "needs_contacts",
            "Needs HubSpot contacts",
        )
        assert results[check].action is None
    assert (checks.rating, checks.flags) == ("green", 0)  # waiting never counts
    # HubSpot's own count needs no copied contacts, so that check still answers.
    counted = check_deal(
        GOOD.model_copy(update={"contacts": None, "contacts_count": 1}),
        today=TODAY,
        quiet_days=QUIET,
    )
    assert {r.id: r.state for r in counted.results}["few_contacts"] == "flag"


# --- The rating -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("changes", "rating", "top"),
    [
        ({}, "green", None),
        ({"contacts_count": 1}, "amber", "few_contacts"),
        ({"contacts_count": 1, "last_contact": days_ago(20)}, "red", "no_contact"),
        (
            {"close_date": days_ago(3), "last_contact": None, "stage_entered": None},
            "red",
            "close_date_passed",
        ),
        ({"stage_entered": None, "contacts": None}, "green", None),  # waiting isn't a flag
    ],
)
def test_the_rating_counts_the_flags_and_the_top_flag_is_the_first(
    changes: dict[str, Any], rating: str, top: str | None
) -> None:
    checks = check_deal(GOOD.model_copy(update=changes), today=TODAY, quiet_days=QUIET)
    assert checks.rating == rating
    assert (checks.top.id if checks.top else None) == top
    assert checks.flags == sum(r.state == "flag" for r in checks.results)


def test_every_check_at_once_is_red_with_eight_flags() -> None:
    worst = DealFacts(
        close_date=days_ago(1),
        stage_entered=days_ago(45),
        last_contact=days_ago(14),
        contacts_count=0,
        contacts=cfo(None),
        custom={"strong_incumbent": "Yes"},
    )
    checks = check_deal(worst, today=TODAY, quiet_days=QUIET)
    # The eight checks that count. The three engagement checks (PLAN-V40) have their own tests
    # in test_deal_engagement.py: here our copy has no calls or meetings, so two can't say.
    assert (checks.rating, checks.flags) == ("red", 8)
    assert [r.id for r in checks.results if r.state == "flag"] == list(CHECK_IDS[:8])
    assert checks.top is not None and checks.top.id == "close_date_passed"


def test_how_long_reads() -> None:
    assert [span(d) for d in (1, 14, 59, 60, 90, 365)] == [
        "1 day",
        "14 days",
        "59 days",
        "2 months",
        "3 months",
        "12 months",
    ]


# --- The facts: no name, and never the next step's text -------------------------------------------


def made_up_deal() -> tuple[HubSpotDeal, HubSpotCompany, list[HubSpotContact]]:
    deal = HubSpotDeal(
        hubspot_deal_id="501",
        hubspot_company_id="101",
        name="Northwind - Fitout",
        stage="Qualified Deal",
        pipeline="Sales Pipeline",
        owner="Jo Sample",
        owner_id="11",
        amount_aud=Decimal("250000.00"),
        close_date=date(2027, 3, 31),
        last_contacted=date(2026, 11, 2),
        next_step="Email jo@northwind.example or call 0412 345 678",
        stage_entered_at=datetime(2026, 9, 30, 14, 30, tzinfo=UTC),  # 1 Oct in Melbourne
        next_activity_at=None,
        contacts_count=2,
        custom_fields={"decision_maker_tagged": "Yes", "deal_overview": "Two floors."},
    )
    company = HubSpotCompany(
        hubspot_id="101",
        name="Sample Logistics Pty Ltd",
        source="api",
        last_contacted=date(2026, 11, 10),
        last_activity=datetime(2026, 11, 20, 14, 0, tzinfo=UTC),  # 21 Nov in Melbourne
    )
    contacts = [
        HubSpotContact(
            hubspot_id="201",
            name="Jo Sample",
            job_title="CFO",
            email="jo@northwind.example",
            phone="0412 345 678",
            last_activity=datetime(2026, 8, 1, 3, 0, tzinfo=UTC),
        )
    ]
    return deal, company, contacts


def test_the_facts_come_from_our_copy_as_today_counts_the_last_contact() -> None:
    deal, company, contacts = made_up_deal()
    facts = deal_facts(deal, company=company, contacts=contacts)
    assert facts.last_contact == date(2026, 11, 21)  # the company's last activity, in Melbourne
    assert facts.stage_entered == date(2026, 10, 1)
    assert (facts.has_next_step, facts.contacts_count) == (True, 2)
    assert facts.contacts == (DealContact(title="CFO", last_contact=date(2026, 8, 1)),)
    assert last_contact_day(None, date(2026, 1, 2), date(2026, 1, 1)) == date(2026, 1, 2)
    assert last_contact_day(None, None) is None
    nothing = deal_facts(deal, company=None, contacts=None)
    assert nothing.last_contact == date(2026, 11, 2) and nothing.contacts is None


def test_no_name_and_never_the_next_steps_text_reaches_the_facts_or_the_words() -> None:
    deal, company, contacts = made_up_deal()
    deal.close_date = date(2026, 1, 1)  # so most checks have something to say
    facts = deal_facts(deal, company=company, contacts=contacts)
    checks = check_deal(facts, today=TODAY, quiet_days=QUIET)
    said = repr(facts.model_dump()) + repr(checks.model_dump())
    for words in ("Northwind", "Sample Logistics", "Jo Sample", "@", "0412", "Email jo"):
        assert words not in said, words
    # Last contacted 1 Aug, 121 days before: the role, never the name.
    assert any(r.words == "Not contacted for 4 months: the CFO" for r in checks.results)


# --- The rules file is checked --------------------------------------------------------------------


def shipped() -> dict[str, Any]:
    data: dict[str, Any] = yaml.safe_load(RULES_FILE.read_text(encoding="utf-8"))
    return data


def write(tmp_path: Path, data: dict[str, Any]) -> Path:
    path = tmp_path / "rules.yaml"
    path.write_text(yaml.safe_dump(data), encoding="utf-8")
    return path


def without_check(data: dict[str, Any]) -> None:
    data["checks"] = [c for c in data["checks"] if c["id"] != "no_contact"]


def check_twice(data: dict[str, Any]) -> None:
    data["checks"].append(data["checks"][0])


def wrong_blank(data: dict[str, Any]) -> None:
    data["checks"][0]["words"] = "The close date passed for {role}"


def no_days(data: dict[str, Any]) -> None:
    next(c for c in data["checks"] if c["id"] == "stuck_in_stage").pop("days")


def yes_and_no(data: dict[str, Any]) -> None:
    data["answers"]["no_words"].append("Yes")


def amber_after_red(data: dict[str, Any]) -> None:
    data["rating"] = {"red_from": 2, "amber_from": 3}


def a_bare_yes(data: dict[str, Any]) -> None:
    data["answers"]["yes_words"] = [True]  # what YAML reads from an unquoted yes


@pytest.mark.parametrize(
    "spoil",
    [without_check, check_twice, wrong_blank, no_days, yes_and_no, amber_after_red, a_bare_yes],
)
def test_a_wrong_rules_file_is_refused(
    spoil: Callable[[dict[str, Any]], None], tmp_path: Path
) -> None:
    data = shipped()
    spoil(data)
    with pytest.raises(ValidationError):
        read_rules(write(tmp_path, data), load_field_map())


def test_a_field_that_isnt_one_of_contours_own_is_refused(tmp_path: Path) -> None:
    data = shipped()
    data["fields"]["decision_maker"] = "who_decides"
    with pytest.raises(ValueError, match="who_decides"):
        read_rules(write(tmp_path, data), load_field_map())


# --- The move into the package keeps the stage rule -----------------------------------------------


def test_the_companies_stage_rule_moved_and_still_imports_both_ways() -> None:
    import apps.companies.deals as package
    from apps.companies.deals import stages

    assert package.stage_kind is stages.stage_kind and package.CLOSED_STAGES is stages.CLOSED_STAGES
    assert [
        stages.stage_kind(s) for s in ("Dissolved", " closed LOST ", "Qualified Deal", None)
    ] == [
        "dissolved",
        "lost",
        "open",
        "open",
    ]
    assert stages.stage_kind("Handed Over to Client Relations") == "won"  # as before (L7)
