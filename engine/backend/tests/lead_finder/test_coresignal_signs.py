"""New signs from Core Signal's numbers (PLAN-V30 T2-4, choice 16): pure code, the fake Core Signal
for the job ad search, no database. Each sign and the shrinking dampener, their points (the rules'
strengths), and the rules' own checks. The research that adds them is in
test_coresignal_company.py."""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from pydantic import ValidationError

from apps.lead_finder.context import CreditMeter
from apps.lead_finder.coresignal_signs import (
    SOURCE_URL,
    Headcounts,
    can_pay,
    funding_sign,
    grows,
    growth_sentence,
    headcount_change,
    headcounts,
    leader_sign,
    location_sign,
    office_roles_query,
    office_roles_sign,
    record_headcounts,
    with_boosters,
    year_before,
)
from apps.lead_finder.fields import BoosterFound
from apps.lead_finder.prompts import extract_prompt
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.scoring import HeadcountChange, judge
from core.coresignal.errors import (
    CoreSignalError,
    CoreSignalOutOfCredits,
    CoreSignalTimeout,
    CoreSignalUnavailable,
)
from core.coresignal.growth import GrowthMarks, GrowthSnapshot
from core.coresignal.ledger import month_of
from core.coresignal.moves import RECENT_DAYS, leader_role
from core.coresignal.record import GrowthRecord, MonthCount, Office, read_record
from core.hubspot.matching import HubSpotMatch
from tests.core.coresignal_fake import (
    FLAT,
    GROWING,
    NORTHWIND,
    OFFICE_MANAGER_AD,
    OFFICE_MANAGER_ANSWER,
    FakeCoreSignal,
    answer_for,
    company_answer,
    rules_with_coresignal,
)
from tests.lead_finder.samples import make_facts

RULES = rules_with_coresignal(load_rules())
TODAY = date(2026, 12, 2)
MARKS = GrowthMarks(headcount_change_pct=20, open_jobs=10)
NEW_SIGNS = ("office_roles_hiring", "new_leader", "new_location")


def northwind(**changes: Any) -> GrowthRecord:
    """Northwind's read: 250 to 310 worldwide, 230 to 280 in Australia, a new COO in September, a
    Series B in June, and offices in Sydney and Melbourne."""
    return read_record(answer_for(NORTHWIND, **changes))


def growing(counts: tuple[int, ...], in_australia: tuple[int, int] | None = None) -> GrowthRecord:
    answer = company_answer(1, "Sample Counts Pty Ltd", counts=counts)
    if in_australia is not None:
        now_au, before_au = in_australia
        answer["employees_count_by_country"] = [{"country": "Australia", "employee_count": now_au}]
        answer["employees_count_by_country_by_month"] = [
            {
                "date": f"{year}-11-01",
                "employees_count_by_country": [{"country": "Australia", "employee_count": count}],
            }
            for year, count in ((2026, now_au), (2025, before_au))
        ]
    return read_record(answer)


# --- The rules: three new signs, made by code, and a new dampener ------------------------------


def test_the_new_signs_and_their_strengths() -> None:
    criteria = load_rules().criteria
    assert {sign: criteria.triggers.strength_of(sign) for sign in NEW_SIGNS} == {
        "office_roles_hiring": "high",
        "new_leader": "medium",
        "new_location": "medium",
    }
    shrinking = criteria.dampener("shrinking")
    assert (shrinking.strength, shrinking.down_pct) == ("moderate", 10)
    assert shrinking.waived_by == ["office_consolidation", "merger_or_takeover"]


def test_the_new_signs_are_the_codes_own_so_no_search_and_no_claude_asks_for_them() -> None:
    rules = load_rules()
    criteria = rules.criteria
    assert set(NEW_SIGNS) <= criteria.made_by_code
    assert not set(NEW_SIGNS) & {item.id for item in criteria.searchable_triggers}
    assert not set(NEW_SIGNS) & {item.id for item in criteria.claude_triggers}
    assert not set(NEW_SIGNS) & set(rules.queries.discovery)
    text = extract_prompt(rules).text  # Claude's instructions don't name them
    assert not any(sign in text for sign in NEW_SIGNS)
    assert "shrinking" not in text  # nor the new dampener: it isn't searched


def test_points_follow_each_signs_strength() -> None:
    """The points table (PLAN-V30 T2-4): no new number, each new sign earns its strength's points
    as the strongest sign, or 8 as another sign, and shrinking takes 10 off as a moderate one."""
    score = load_rules().criteria.score
    strengths = {sign: load_rules().criteria.triggers.strength_of(sign) for sign in NEW_SIGNS}
    points = {
        sign: score.strongest_sign[strength] for sign, strength in strengths.items() if strength
    }
    assert points == {"office_roles_hiring": 18, "new_leader": 10, "new_location": 10}
    assert score.other_signs.points_each == 8
    assert score.dampeners.moderate == 10
    assert not set(NEW_SIGNS) & set(score.growth_signs)  # none of them is growth on its own


def rules_data() -> dict[str, Any]:
    return load_rules().model_dump()


@pytest.mark.parametrize(
    ("change", "words"),
    [
        (lambda d: d["criteria"]["core_signal_signs"]["new_leader"].update(sign="made_up"),
         "aren't triggers"),
        (lambda d: d["criteria"]["core_signal_signs"]["new_location"].update(sign="new_leader"),
         "one sign to two checks"),
        (lambda d: d["criteria"]["core_signal_signs"]["new_leader"].update(sign="long_tenure"),
         "another rule's sign"),
        (lambda d: d["criteria"]["core_signal_signs"]["funding"].update(sign="new_ceo"),
         "must be one of score.growth_signs"),
        (lambda d: d["criteria"]["core_signal_signs"]["funding"].update(booster="made_up"),
         "isn't a booster"),
        (lambda d: d["criteria"]["dampeners"][5].update(down_pct=None), "shrinking needs down_pct"),
        (lambda d: d["criteria"]["dampeners"][1].update(down_pct=10), "only shrinking has one"),
        (lambda d: d["criteria"]["dampeners"][1].update(waived_by=["restructure"]),
         "outsourcing can't be waived"),
        (lambda d: d["queries"]["core_signal"].update(office_roles=[]),
         "core_signal.office_roles needs"),
    ],
)  # fmt: skip
def test_the_rules_own_checks(change: Any, words: str) -> None:
    data = rules_data()
    change(data)
    with pytest.raises(ValidationError, match=words):
        LeadFinderRules.model_validate(data)


def test_office_roles_can_be_switched_off_with_no_words() -> None:
    data = rules_data()
    data["criteria"]["core_signal_signs"]["office_roles"]["ads_read"] = 0
    data["queries"]["core_signal"]["office_roles"] = []
    assert LeadFinderRules.model_validate(data).queries.core_signal.office_roles == []


# --- Growth in Australia ------------------------------------------------------------------------


def test_growth_counts_australia_first() -> None:
    counts = record_headcounts(northwind())
    assert counts == Headcounts(280, 230, " in Australia")
    assert grows(counts, None, MARKS)  # 21.7% in Australia
    assert growth_sentence(counts, None, MARKS) == (
        "Core Signal: its headcount in Australia grew 21.7% in 12 months (230 to 280)."
    )


def test_growth_overseas_without_growth_here_is_no_growth() -> None:
    counts = record_headcounts(growing(GROWING, in_australia=(100, 100)))
    assert counts == Headcounts(100, 100, " in Australia")
    assert not grows(counts, None, MARKS)  # 30% worldwide, flat in Australia


def test_growth_here_counts_while_the_whole_company_is_flat() -> None:
    counts = record_headcounts(growing(FLAT, in_australia=(125, 100)))
    assert grows(counts, None, MARKS)
    assert "in Australia grew 25%" in growth_sentence(counts, None, MARKS)


def test_without_australias_counts_the_whole_company_counts() -> None:
    counts = record_headcounts(growing(GROWING))
    assert counts == Headcounts(130, 100, "")
    assert growth_sentence(counts, 12, MARKS) == (
        "Core Signal: its headcount grew 30% in 12 months (100 to 130), and it has 12 job ads open."
    )


def test_the_region_counts_when_only_it_is_known() -> None:
    counts = headcounts(300, 250, 140, 100, "australia_new_zealand")
    assert counts.where == " in Australia and New Zealand"
    assert headcounts(300, 250, 140, None, "australia") == Headcounts(300, 250, "")


def test_the_count_a_year_before_needs_that_month() -> None:
    line = (
        MonthCount(month=date(2025, 11, 1), count=90),
        MonthCount(month=date(2026, 11, 1), count=120),
    )
    assert year_before(line) == 90
    assert year_before(line[1:]) is None
    assert year_before(()) is None


# --- Shrinking, a dampener ----------------------------------------------------------------------


def shrunk(now: int, year_ago: int, where: str = " in Australia") -> HeadcountChange:
    return HeadcountChange(
        now=now, year_ago=year_ago, where=where, source="Core Signal", read_on="2026-12-02",
        url=SOURCE_URL,
    )  # fmt: skip


def dampener_of(headcount: HeadcountChange | None, **facts: Any) -> Any:
    verdict = judge(
        make_facts(**facts), HubSpotMatch(status="new"), RULES, TODAY, headcount=headcount
    )
    return next(item for item in verdict.dampeners if item.id == "shrinking"), verdict


def test_shrinking_by_10_per_cent_is_a_moderate_dampener() -> None:
    found, verdict = dampener_of(shrunk(225, 250))
    assert (found.state, found.strength, found.waived) == ("found", "moderate", None)
    assert (
        found.evidence
        == "Core Signal: its headcount in Australia fell 10% in 12 months (250 to 225)."
    )
    assert (found.date, found.url) == ("2026-12-02", SOURCE_URL)
    assert verdict.score_before_dampeners - verdict.score == 10


def test_just_under_10_per_cent_is_not_shrinking() -> None:
    found, verdict = dampener_of(shrunk(226, 250))  # 9.6%
    assert found.state == "not_found"
    assert verdict.score == verdict.score_before_dampeners


def test_no_numbers_is_not_checked_and_says_nothing() -> None:
    found, verdict = dampener_of(None)
    assert found.state == "not_checked"
    assert verdict.confidence == "high"  # not checked here lowers no confidence


def test_shrinking_with_a_merger_takes_nothing_off() -> None:
    facts = make_facts()
    merger = facts.triggers[1].model_copy(update={"id": "merger_or_takeover"})
    found, verdict = dampener_of(shrunk(200, 250), triggers=[merger])
    assert found.state == "found"
    assert found.waived == (
        "Takes nothing off: it is part of a consolidation that creates a move (Merger or "
        "acquisition)."
    )
    assert verdict.score == verdict.score_before_dampeners


def test_the_numbers_for_shrinking_are_australia_first() -> None:
    change = headcount_change(
        Headcounts(220, 250, " in Australia"), datetime(2026, 12, 2, tzinfo=UTC)
    )
    assert change == shrunk(220, 250)
    assert headcount_change(Headcounts(None, 250, ""), None) is None


# --- A capital raise ----------------------------------------------------------------------------


def test_a_recent_series_b_is_the_capital_raise_sign_and_can_pay() -> None:
    sign = funding_sign(northwind(), RULES, TODAY)
    assert sign is not None
    assert (sign.id, sign.date, sign.source_url, sign.label) == (
        "capital_raise",
        "2026-06-30",
        SOURCE_URL,
        "confirmed",
    )
    assert (
        sign.what_happened == "Core Signal: raised money in June 2026 (Series B, AUD 12,500,000)."
    )
    booster = can_pay(northwind(), RULES, TODAY)
    assert booster == BoosterFound(
        id="can_pay",
        evidence="Raised money in June 2026 (Series B, AUD 12,500,000), by Core Signal.",
        source_url=SOURCE_URL,
    )


@pytest.mark.parametrize(
    ("round_", "why"),
    [
        ({"name": "Seed", "announced_date": "2026-06-30"}, "not a kind the rules list"),
        ({"name": "Series C", "announced_date": "2024-11-30"}, "older than 18 months"),
        ({"name": "Series C", "announced_date": "2027-01-15"}, "not announced yet"),
        ({"name": "Private Equity"}, "no day"),
    ],
)
def test_other_rounds_are_no_sign(round_: dict[str, Any], why: str) -> None:
    record = northwind(funding_rounds=[round_])
    assert funding_sign(record, RULES, TODAY) is None, why
    assert can_pay(record, RULES, TODAY) is None, why


def test_the_newest_round_that_counts_is_the_one() -> None:
    record = northwind(
        funding_rounds=[
            {"name": "Debt Financing", "announced_date": "2026-03-01", "amount_raised": 5_000_000},
            {"name": "Private Equity", "announced_date": "2026-09-01"},
            {"name": "Seed", "announced_date": "2026-11-01"},
        ]
    )
    sign = funding_sign(record, RULES, TODAY)
    assert sign is not None and sign.what_happened == (
        "Core Signal: raised money in September 2026 (Private Equity)."
    )


# --- A new leader -------------------------------------------------------------------------------


def arrival(title: str, day: str, name: str = "Jo Sample") -> dict[str, Any]:
    return {"member_full_name": name, "member_position_title": title, "arrival_date": day}


def test_a_new_coo_is_the_new_leader_sign_and_the_person_is_never_named() -> None:
    sign = leader_sign(northwind(), RULES, TODAY)
    assert sign is not None
    assert (sign.id, sign.date, sign.label) == ("new_leader", "2026-09-14", "confirmed")
    assert sign.what_happened == (
        "Core Signal: a new Chief Operating Officer joined in September 2026."
    )
    assert "Jo Sample" not in sign.model_dump_json()


@pytest.mark.parametrize(
    "title",
    ["Chief Executive Officer", "CFO", "Head of People & Culture", "Head of Property",
     "Managing Director", "Director of Workplace", "Chief People Officer"],
)  # fmt: skip
def test_each_senior_title_counts(title: str) -> None:
    record = northwind(key_executive_arrivals=[arrival(title, "2026-10-01")])
    assert leader_sign(record, RULES, TODAY) is not None


@pytest.mark.parametrize(
    ("moves", "why"),
    [
        ([arrival("Sales Manager", "2026-10-01")], "not a senior title"),
        ([arrival("Deputy CFO", "2026-10-01")], "a deputy"),
        ([arrival("Executive Assistant to the CEO", "2026-10-01")], "an assistant"),
        ([arrival("Chief Technology Officer", "2026-10-01")], "not one the office belongs to"),
        ([arrival("Chief Executive Officer", "2026-05-01")], "over 180 days ago"),
        ([arrival("Chief Executive Officer", "2027-01-01")], "not joined yet"),
        ([{"member_position_title": "Chief Financial Officer"}], "no day"),
    ],
)
def test_other_moves_are_no_sign(moves: list[dict[str, Any]], why: str) -> None:
    assert leader_sign(northwind(key_executive_arrivals=moves), RULES, TODAY) is None, why


def test_a_new_leader_means_what_the_tracking_means() -> None:
    """The title matcher is the tracking's own, and so is the window (PLAN-V30: "a new senior
    leader" means the same everywhere)."""
    assert RULES.criteria.core_signal_signs.new_leader.within_days == RECENT_DAYS
    joined = northwind(key_executive_arrivals=[arrival("Head of Facilities", "2026-07-01")])
    sign = leader_sign(joined, RULES, TODAY)
    assert sign is not None and leader_role("Head of Facilities") == "head of facilities"


def test_two_new_leaders_are_one_sign_with_the_newest_first() -> None:
    record = northwind(
        key_executive_arrivals=[
            arrival("Chief Financial Officer", "2026-07-01"),
            arrival("Chief Executive Officer", "2026-08-01", name="Sam Example"),
        ]
    )
    sign = leader_sign(record, RULES, TODAY)
    assert sign is not None and sign.what_happened == (
        "Core Signal: a new Chief Executive Officer joined in August 2026 (1 more since)."
    )


# --- A new office or city -------------------------------------------------------------------------


def snapshot_with(cities: tuple[str, ...], read_at: datetime) -> GrowthSnapshot:
    offices = tuple(Office(city=city, state=None, country="Australia", hq=False) for city in cities)
    return GrowthSnapshot(
        domain=NORTHWIND,
        month=month_of(read_at).first,
        coresignal_id=5001234,
        hubspot_company_id=None,
        purpose="research",
        read_at=read_at,
        record=northwind().model_copy(update={"offices": offices}),
    )


OCTOBER = datetime(2026, 10, 10, tzinfo=UTC)
NOVEMBER = datetime(2026, 11, 20, tzinfo=UTC)


def test_a_new_city_since_the_last_read_is_the_new_location_sign() -> None:
    older = snapshot_with(("Melbourne", "Sydney"), OCTOBER)
    newer = snapshot_with(("Melbourne", "Sydney", "Brisbane"), NOVEMBER)
    sign = location_sign(newer, older, RULES)
    assert sign is not None
    assert (sign.id, sign.date, sign.label) == ("new_location", "2026-11-20", "confirmed")
    assert sign.what_happened == (
        "Core Signal: a new office in Brisbane since its read in October 2026."
    )


def test_a_new_office_is_dated_the_melbourne_day_of_the_read_that_saw_it() -> None:
    """20 Nov, 1 am in Melbourne is still 19 Nov in UTC: the sign says 20 Nov, the day the card
    shows for that read (PLAN-V30's review)."""
    late = datetime(2026, 11, 19, 14, 0, tzinfo=UTC)
    older = snapshot_with(("Melbourne", "Sydney"), OCTOBER)
    sign = location_sign(snapshot_with(("Melbourne", "Sydney", "Brisbane"), late), older, RULES)
    assert sign is not None and sign.date == "2026-11-20"


def test_two_new_cities() -> None:
    older = snapshot_with(("Melbourne",), OCTOBER)
    newer = snapshot_with(("Melbourne", "Perth", "Adelaide"), NOVEMBER)
    sign = location_sign(newer, older, RULES)
    assert sign is not None and "new offices in Perth and Adelaide" in sign.what_happened


@pytest.mark.parametrize(
    ("older", "newer", "why"),
    [
        (("Melbourne", "Sydney"), ("Sydney", "Melbourne"), "the same cities"),
        ((), ("Melbourne",), "no office in the older read: nothing to compare"),
        (("Melbourne",), (), "no office in the newer read"),
        (("Melbourne",), ("melbourne ",), "the same city, written another way"),
    ],
)
def test_no_new_city_is_no_sign(older: tuple[str, ...], newer: tuple[str, ...], why: str) -> None:
    sign = location_sign(snapshot_with(newer, NOVEMBER), snapshot_with(older, OCTOBER), RULES)
    assert sign is None, why


def test_an_office_overseas_is_no_new_location() -> None:
    older = snapshot_with(("Melbourne",), OCTOBER)
    newer = older.model_copy(
        update={
            "month": month_of(NOVEMBER).first,
            "read_at": NOVEMBER,
            "record": older.record.model_copy(
                update={
                    "offices": (
                        *older.record.offices,
                        Office(city="Auckland", state=None, country="New Zealand", hq=False),
                    )
                }
            ),
        }
    )
    assert location_sign(newer, older, RULES) is None


def test_the_older_head_offices_city_is_no_new_location() -> None:
    """Northwind's head office is in Melbourne: an office there is not new, even when the older
    read's office list didn't name it."""
    older = snapshot_with(("Sydney",), OCTOBER)
    newer = snapshot_with(("Sydney", "Melbourne"), NOVEMBER)
    assert location_sign(newer, older, RULES) is None


def test_two_reads_in_the_same_month_say_nothing_new() -> None:
    older = snapshot_with(("Melbourne",), NOVEMBER - timedelta(days=5))
    newer = snapshot_with(("Melbourne", "Perth"), NOVEMBER)
    assert location_sign(newer, older, RULES) is None


# --- Hiring for the office ----------------------------------------------------------------------


async def test_an_office_manager_ad_is_the_office_roles_sign() -> None:
    fake = FakeCoreSignal()
    credits = CreditMeter(280)
    sign, problems = await office_roles_sign(fake, NORTHWIND, RULES, credits, TODAY)
    assert problems == []
    assert sign is not None
    assert (sign.id, sign.date, sign.source_url, sign.label) == (
        "office_roles_hiring",
        "2026-11-20",
        SOURCE_URL,
        "confirmed",
    )
    assert sign.what_happened == (
        "Core Signal: hiring for the office: Office Manager in Melbourne, posted 20 Nov 2026."
    )
    assert [(call.kind, call.purpose) for call in fake.asked] == [
        ("job_search", "research"),
        ("job_read", "research"),
    ]
    assert (credits.used, fake.credits_used) == (1, 1)
    assert "Jo Sample" not in sign.model_dump_json() and "5550" not in sign.model_dump_json()


def test_the_job_search_sends_the_website_and_the_rules_words_only() -> None:
    query = office_roles_query(NORTHWIND, RULES, date(2026, 9, 3))
    filters = query["query"]["bool"]["filter"]
    assert filters[0] == {"match_phrase": {"company_domain": NORTHWIND}}
    assert filters[1] == {"match_phrase": {"country": "Australia"}}
    assert filters[2] == {"range": {"date_posted": {"gte": "2026-09-03"}}}
    titles = [clause["match_phrase"]["title"] for clause in filters[3]["bool"]["should"]]
    assert titles == RULES.queries.core_signal.office_roles
    assert {"workplace", "facilities", "office manager", "property"} <= set(titles)


async def test_at_most_five_ads_are_read() -> None:
    ads = {
        9200 + n: {**OFFICE_MANAGER_ANSWER, "id": 9200 + n, "title": "Facilities Coordinator"}
        for n in range(8)
    }
    fake = FakeCoreSignal(job_ads=ads, job_ids=list(ads))
    credits = CreditMeter(280)
    sign, _ = await office_roles_sign(fake, NORTHWIND, RULES, credits, TODAY)
    assert sign is not None and sign.what_happened.endswith("(and 4 more).")
    assert fake.kinds().count("job_read") == 5
    assert credits.used == 5


@pytest.mark.parametrize(
    ("ad", "why"),
    [
        ({"title": "Senior Software Engineer"}, "not an office role"),
        ({"country": "New Zealand"}, "not in Australia"),
        ({"date_posted": "2026-06-01"}, "older than 90 days"),
    ],
)
async def test_an_ad_that_isnt_an_office_role_here_and_now_is_no_sign(
    ad: dict[str, Any], why: str
) -> None:
    fake = FakeCoreSignal(job_ads={OFFICE_MANAGER_AD: {**OFFICE_MANAGER_ANSWER, **ad}})
    sign, problems = await office_roles_sign(fake, NORTHWIND, RULES, CreditMeter(280), TODAY)
    assert (sign, problems) == (None, []), why
    assert fake.credits_used == 1  # the ad was read, then the code checked it


async def test_no_ad_found_costs_nothing() -> None:
    fake = FakeCoreSignal(job_ids=[])
    credits = CreditMeter(280)
    assert await office_roles_sign(fake, NORTHWIND, RULES, credits, TODAY) == (None, [])
    assert (credits.used, fake.kinds()) == (0, ["job_search"])


async def test_the_runs_credits_stop_the_reads() -> None:
    fake = FakeCoreSignal()
    sign, problems = await office_roles_sign(fake, NORTHWIND, RULES, CreditMeter(0), TODAY)
    assert sign is None
    assert problems == ["Core Signal job ads: this run has used its Core Signal credits."]
    assert fake.kinds() == ["job_search"]


async def test_a_failed_search_is_a_line_in_the_problems() -> None:
    fake = FakeCoreSignal(failure=CoreSignalError("Core Signal is busy", "Try again."))
    sign, problems = await office_roles_sign(fake, NORTHWIND, RULES, CreditMeter(280), TODAY)
    assert (sign, problems) == (None, ["Core Signal job ads: Core Signal is busy."])


@pytest.mark.parametrize(
    ("failure", "kept"),
    [
        (
            CoreSignalError(
                "Core Signal had a problem", "Error 502.", status=502, maybe_charged=True
            ),
            1,
        ),
        (
            CoreSignalUnavailable(
                "Core Signal can't be reached", "Lost after it was sent.", maybe_charged=True
            ),
            1,
        ),
        (CoreSignalTimeout("Core Signal took too long", "It didn't answer in time."), 1),
        (CoreSignalError("Core Signal didn't accept the request", "Error 400.", status=400), 0),
        (CoreSignalOutOfCredits("Core Signal has no credits left", "Used up.", status=402), 0),
    ],
)
async def test_a_failed_ad_read_that_may_have_been_charged_keeps_its_credit(
    failure: CoreSignalError, kept: int
) -> None:
    """PLAN-V30's review: a 5xx, a timeout or a connection lost after the request was sent may
    have been charged, so the ad's credit stays in the run's meter, as the research's company
    read keeps its 14. A refusal wasn't charged: its credit goes back. Either way the ads stop."""
    fake = FakeCoreSignal(failure=failure, failing={"job_read"})  # the free search answers
    credits = CreditMeter(280)
    sign, problems = await office_roles_sign(fake, NORTHWIND, RULES, credits, TODAY)
    assert (sign, problems) == (None, [f"Core Signal job ads: {failure.title}."])
    assert fake.kinds() == ["job_search", "job_read"]  # never asked again
    assert credits.used == kept


async def test_office_roles_off_asks_nothing() -> None:
    data = RULES.model_dump()
    data["criteria"]["core_signal_signs"]["office_roles"]["ads_read"] = 0
    off = LeadFinderRules.model_validate(data)
    fake = FakeCoreSignal()
    assert await office_roles_sign(fake, NORTHWIND, off, CreditMeter(280), TODAY) == (None, [])
    assert fake.asked == []


# --- On the facts -------------------------------------------------------------------------------


def test_a_booster_is_added_once() -> None:
    booster = BoosterFound(id="can_pay", evidence="Raised money.", source_url=SOURCE_URL)
    facts = with_boosters(make_facts(), [booster])
    assert [item.id for item in facts.boosters] == ["buys_strategy", "can_pay"]
    assert with_boosters(facts, [booster]) is facts
