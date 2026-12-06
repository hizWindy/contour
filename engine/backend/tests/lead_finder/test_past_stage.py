"""Past the lead stage (PLAN-V29 T1-1). Pure code, with saved sample answers: free, and the same
every time.

What it proves (the plan's "Done when"):
- a signed lease or a space commitment drops the lead, with its reason and source, and a fitout
  under way drops it too;
- in the market is a medium supporting sign, and a past move keeps today's rules;
- discovery leaves out a company whose only news is a signed lease, and it takes no place in the
  target;
- a Property Daily space commitment, design tender, design and documentation or fit-out tender
  marks the company past the lead stage, and a future office is no longer a `lease_ending` sign;
- the reworded searches no longer ask for signed leases or moves.
A run's feed and counts are in test_past_stage_runs.py (they need the database).
"""

from datetime import UTC, date, datetime
from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.context import Signal
from apps.lead_finder.fields import (
    CompanyCoreForm,
    CompanyFacts,
    ExpectedMove,
    TriggerFound,
    join_facts,
)
from apps.lead_finder.prompts import discover_prompt, extract_prompt, research_prompt
from apps.lead_finder.property import record_signs
from apps.lead_finder.research import ResearchRequest, add_search_signs, research_company
from apps.lead_finder.rules import PAST_STAGE_ID, LeadFinderRules, load_rules
from apps.lead_finder.scoring import (
    PAST_STAGE_CHECK,
    Override,
    Verdict,
    is_past_stage,
    judge,
)
from apps.lead_finder.sources import check_sources
from apps.lead_finder.steps import graph
from apps.lead_finder.steps.choose import PAST_STAGE_REASON, decide, past_the_lead_stage
from apps.lead_finder.steps.discover import check_candidates
from apps.lead_finder.steps.merge import Merged, merge
from apps.lead_finder.steps.plan import Slice
from apps.lead_finder.tables import company_key
from apps.lead_finder.why import claude_view, when
from core.config import Settings, get_settings
from core.hubspot.matching import HubSpotMatch
from core.memory.embedder import get_embedder
from core.runs.schemas import RunProblemData
from core.runs.types import RunTotals
from core.sources.types import CompanyProperty, PropertyRecord, SourceChecks
from tests.lead_finder.samples import ASX, NEWS, SITE, FakeClaude, candidate, fact, make_facts, move

RULES = load_rules()
TODAY = date(2026, 10, 26)
NEW = HubSpotMatch(status="new")
WHEN = datetime(2026, 11, 29, 9, 30, tzinfo=UTC)
SIGNED = "signed a lease at 1 Sample Street, moving in early 2027"
PD = "https://www.spatialgroup.com.au/cgi-bin/report.cgi?id=101"
READ_AT = datetime(2026, 10, 20, tzinfo=UTC)
# A page of its own: the sample's signs cite NEWS and ASX, and a page that a sign cites isn't
# counted twice
AGENT = "https://news.example.com/acme-appoints-an-agent"


def judged(facts: CompanyFacts, rules: LeadFinderRules = RULES, **more: Any) -> Verdict:
    return judge(facts, NEW, rules, TODAY, **more)


def rules_with(past_stage: str) -> LeadFinderRules:
    criteria = RULES.criteria
    setting = criteria.move_stage.model_copy(update={"past_stage": past_stage})
    return RULES.model_copy(
        update={"criteria": criteria.model_copy(update={"move_stage": setting})}
    )


def check_of(verdict: Verdict, rule: str) -> Any:
    (found,) = [check for check in verdict.checks if check.rule == rule]
    return found


# --- A signed lease, a space commitment, a fitout under way --------------------------------------


def test_a_signed_lease_drops_the_lead_with_its_reason_and_source() -> None:
    good = judged(make_facts())
    assert good.result == "pass"  # the sample lead, a Tier A, before it signs
    verdict = judged(make_facts(expected_move=move("committed", "2027", evidence=SIGNED)))
    assert (verdict.result, verdict.stage, verdict.score, verdict.parts) == (
        "drop",
        "Not a target",
        0,
        [],
    )
    excluded = verdict.excluded
    assert excluded is not None
    assert (excluded.reason_id, excluded.label, excluded.url) == (
        PAST_STAGE_ID,
        "Past the lead stage",
        NEWS,
    )
    assert excluded.evidence == (
        "Signed a lease at 1 Sample Street, moving in early 2027 (October 2026)."
    )
    failed = check_of(verdict, "Excluded")
    assert failed.outcome == "fail"
    assert failed.detail == (
        "Past the lead stage: signed a lease at 1 Sample Street, moving in early 2027 "
        "(October 2026)"
    )
    assert is_past_stage(verdict.checks, verdict.excluded)


def test_a_space_commitment_with_no_words_says_what_its_stage_means() -> None:
    verdict = judged(make_facts(expected_move=move("committed")))
    assert verdict.result == "drop" and verdict.excluded is not None
    assert verdict.excluded.evidence == "Committed to its next office (October 2026)."


def test_a_fitout_under_way_drops_the_lead_too() -> None:
    started = move("under_way", evidence="appointed a designer for its new floors", url=ASX)
    verdict = judged(make_facts(expected_move=started))
    assert verdict.result == "drop" and verdict.excluded is not None
    assert verdict.excluded.reason_id == PAST_STAGE_ID and verdict.excluded.url == ASX
    assert "appointed a designer for its new floors" in check_of(verdict, "Excluded").detail
    plain = judged(make_facts(expected_move=move("under_way")))
    assert plain.excluded is not None
    assert plain.excluded.evidence.startswith("The design or fitout of its next office has started")


@pytest.mark.parametrize("stage", ["none", "thinking", "unknown"])
def test_a_company_still_choosing_is_judged_as_before(stage: Any) -> None:
    base = judged(make_facts())
    assert judged(make_facts(expected_move=move(stage, evidence="said so"))) == base


def test_a_stage_with_no_page_we_read_is_unknown_and_drops_nothing() -> None:
    """No page can make a lead "past the lead stage" on its own say: the stage needs a link among
    the pages read, like any fact."""
    planted = make_facts(
        expected_move=move("committed", evidence=SIGNED, url="https://made-up.example/page")
    )
    checked = check_sources(planted, [NEWS, ASX, SITE], RULES.criteria)
    assert checked.facts.expected_move == ExpectedMove.unknown()
    assert any(line.startswith("expected_move: link not among") for line in checked.dropped)
    assert judged(checked.facts).result == "pass"
    no_link = check_sources(
        make_facts(expected_move=move("committed", url=None)), [NEWS], RULES.criteria
    )
    assert no_link.facts.expected_move.stage == "unknown"
    assert "expected_move: no source link. Marked unknown." in no_link.dropped
    signed = make_facts(expected_move=move("committed", evidence=SIGNED))
    kept = check_sources(signed, [NEWS, ASX, SITE], RULES.criteria)
    assert kept.facts.expected_move.stage == "committed" and kept.dropped == []


def test_old_news_of_a_signed_lease_doesnt_count_but_a_move_to_come_does() -> None:
    """News older than `triggers.recent_months` (18) is about the office it is in now, unless the
    move is still to come (TBC with Levi)."""
    old = move("committed", evidence=SIGNED, published="2024-12-01")  # 23 months ago
    assert judged(make_facts(expected_move=old)).result == "pass"
    edge = move("committed", evidence=SIGNED, published="2025-05-01")  # under 18 months
    assert judged(make_facts(expected_move=edge)).result == "drop"
    to_come = move("committed", "2027-06", evidence=SIGNED, published="2024-12-01")
    assert judged(make_facts(expected_move=to_come)).result == "drop"


def test_a_lease_for_the_office_it_has_moved_into_since_doesnt_count() -> None:
    """It signed, then moved in: the just-moved rules decide, as they did before. With no date for
    the move, the news's own date is the one the move-in is after."""
    facts = make_facts(
        expected_move=move("committed", "2026-03", evidence=SIGNED), office_since=fact("2026-03")
    )
    verdict = judged(facts)
    assert verdict.excluded is None and not is_past_stage(verdict.checks, verdict.excluded)
    assert (verdict.result, check_of(verdict, "Just moved").outcome) == ("watch", "flag")
    news_then_move = make_facts(
        expected_move=move("committed", evidence=SIGNED, published="2026-02-01"),
        office_since=fact("2026-03"),
    )
    assert judged(news_then_move).excluded is None
    old_office = make_facts(
        expected_move=move("committed", evidence=SIGNED), office_since=fact("2015")
    )
    assert judged(old_office).result == "drop"  # its next office: it is still in its 2015 one


def test_a_person_can_override_it_and_the_lead_is_judged_without_it() -> None:
    facts = make_facts(expected_move=move("committed", evidence=SIGNED))
    overrides = {PAST_STAGE_ID: Override(by="Jo Sample", at=WHEN)}
    verdict = judged(facts, overrides=overrides)
    assert verdict.result == "pass" and verdict.parts
    assert verdict.excluded is not None
    assert (verdict.excluded.overridden_by, verdict.excluded.overridden_at) == ("Jo Sample", WHEN)
    flag = check_of(verdict, "Excluded")
    assert flag.outcome == "flag" and "Jo Sample overrode" in flag.detail
    assert not is_past_stage(verdict.checks, verdict.excluded)


def test_another_exclusion_comes_first_and_an_override_of_it_still_leaves_this_one() -> None:
    facts = make_facts(
        industry_group="Law firms",
        industry=fact("Law practice"),
        expected_move=move("committed", evidence=SIGNED),
    )
    left_out = judged(facts)
    assert left_out.excluded is not None and left_out.excluded.reason_id == "law_firm"
    brought_back = judged(facts, overrides={"law_firm": Override(by="Jo Sample", at=WHEN)})
    assert brought_back.result == "drop"
    assert brought_back.excluded is not None and brought_back.excluded.reason_id == "law_firm"
    assert check_of(brought_back, PAST_STAGE_CHECK).outcome == "fail"
    assert is_past_stage(brought_back.checks, brought_back.excluded)


def test_the_rule_setting_can_make_it_a_watch_instead() -> None:
    """`move_stage.past_stage: watch` (TBC with Levi, L1)."""
    verdict = judged(
        make_facts(expected_move=move("committed", evidence=SIGNED)), rules_with("watch")
    )
    assert (verdict.result, verdict.excluded) == ("watch", None)
    held = check_of(verdict, PAST_STAGE_CHECK)
    assert held.outcome == "flag" and held.detail.endswith(", so a Watch")
    assert verdict.parts and is_past_stage(verdict.checks, verdict.excluded)


def test_a_card_saved_before_stages_reads_as_unknown() -> None:
    saved = make_facts().model_dump(mode="json")
    saved["expected_move"] = {
        "value": "2027",
        "source_url": NEWS,
        "source_date": "2026-10-01",
        "label": "estimated",
    }
    read = CompanyFacts.model_validate(saved)
    assert (read.expected_move.stage, read.expected_move.evidence) == ("unknown", None)
    assert read.expected_move.value == "2027"
    assert judged(read) == judged(make_facts())


def test_without_the_second_answer_the_stage_is_unknown() -> None:
    """The expected move is asked in the second form since PLAN-V29 T1-1."""
    dump = make_facts(expected_move=move("committed")).model_dump(mode="json")
    first = CompanyCoreForm.model_validate({n: dump[n] for n in CompanyCoreForm.model_fields})
    assert join_facts(first).expected_move == ExpectedMove.unknown()


# --- In the market, and a past move --------------------------------------------------------------


def test_in_the_market_is_a_medium_supporting_sign_never_a_main_one() -> None:
    looking = move("in_market", evidence="appointed an agent to find 3,000 m² in Perth", url=AGENT)
    alone = judged(make_facts(triggers=[], expected_move=looking))
    (sign,) = alone.triggers
    assert (sign.trigger.id, sign.strength, sign.group) == ("in_market", "medium", "other")
    assert sign.trigger.what_happened == "Appointed an agent to find 3,000 m² in Perth."
    assert (sign.trigger.source_url, sign.trigger.date) == (AGENT, "2026-10-01")
    strongest = alone.parts[1].checks[0]
    assert (strongest.id, strongest.earned) == ("strongest_sign", 10)  # medium
    assert "in_market" not in {item.id for item in RULES.criteria.triggers.main}
    assert "in_market" not in {item.id for item in RULES.criteria.searchable_triggers}
    assert "in_market" not in {item.id for item in RULES.criteria.claude_triggers}

    beside = judged(make_facts(expected_move=looking))  # with the sample's contract and lease
    assert [score.trigger.id for score in beside.triggers] == [
        "big_new_contract",
        "lease_ending",
        "in_market",
    ]
    others = beside.parts[1].checks[1]
    assert (others.id, others.earned) == ("other_signs", 16)  # the lease and in the market
    assert beside.score == judged(make_facts()).score + 8


def test_in_the_market_from_a_page_a_sign_already_cites_isnt_counted_twice() -> None:
    same_page = move("in_market", evidence="looking for a bigger office", url=NEWS)
    assert judged(make_facts(expected_move=same_page)) == judged(make_facts())


def test_claude_cant_report_the_in_market_sign_itself() -> None:
    claimed = TriggerFound(
        id="in_market",
        what_happened="Looking.",
        date="2026-10-01",
        source_url=ASX,
        label="confirmed",
    )
    verdict = judged(make_facts(triggers=[*make_facts().triggers, claimed]))
    assert [score.trigger.id for score in verdict.triggers] == ["big_new_contract", "lease_ending"]


def test_a_past_move_keeps_todays_rules() -> None:
    """Moved: a Watch for 12 months (PLAN-V11 B3), then the fitout dampener, as before."""
    for since in ("2026-06", "2024-05", "2022-05"):
        before = make_facts(office_since=fact(since))
        moved = before.model_copy(
            update={"expected_move": move("moved", since, evidence="opened its new office")}
        )
        assert judged(moved) == judged(before)
    recent = judged(
        make_facts(expected_move=move("moved", "2026-06"), office_since=fact("2026-06"))
    )
    assert (recent.result, check_of(recent, "Just moved").outcome) == ("watch", "flag")
    later = judged(make_facts(expected_move=move("moved", "2024-05"), office_since=fact("2024-05")))
    damper = next(item for item in later.dampeners if item.id == "recent_fitout")
    assert (later.excluded, damper.state, damper.strength) == (None, "found", "strong")


def test_why_now_reads_the_change_to_come_only_while_the_company_is_choosing() -> None:
    thinking = make_facts(triggers=[], expected_move=move("thinking", "2028", label="estimated"))
    assert when(thinking, RULES, TODAY).basis == "move"
    for stage in ("committed", "under_way", "moved"):
        facts = make_facts(
            triggers=[], expected_move=move(stage, "2026-03"), office_since=fact("2026-03")
        )
        assert when(facts, RULES, TODAY).basis == "estimate"


# --- Before research: discovery and choose -------------------------------------------------------


SLICE = Slice(
    id="melbourne:lease_ending",
    trigger_id="lease_ending",
    city="Melbourne",
    area="all",
    label="Melbourne: lease ending",
)


def found_one(**values: Any) -> Any:
    item = candidate("Northwind", **values)
    checked = check_candidates([item], [item.url], RULES, SLICE, 30, TODAY, ["Melbourne"])
    (kept,) = checked.candidates
    return kept


def test_discovery_keeps_claudes_word_that_the_only_news_is_a_signed_lease() -> None:
    kept = found_one(
        office_news_only=True, what_happened="Northwind signed a lease at 1 Sample Street."
    )
    assert kept.office_news_only is True and kept.signal.office_news_only is True
    assert found_one().office_news_only is False


def company(name: str, *signals: Signal) -> Merged:
    return Merged(
        name=name,
        key=company_key(name),
        website=None,
        city="Melbourne",
        names=[name],
        signals=list(signals),
    )


def signal(
    trigger: str = "fast_growth", *, office_news_only: bool = False, url: str = NEWS
) -> Signal:
    return Signal(
        trigger_id=trigger,
        what_happened="It happened.",
        url=url,
        date="2026-10-10",
        office_news_only=office_news_only,
    )


def choose(companies: list[Merged], limit: int) -> Any:
    return decide(
        companies, {}, [], RULES, object(), TODAY, limit, Settings(_env_file=None), new_only=True
    )


def test_a_company_whose_only_news_is_a_signed_lease_is_left_out_and_takes_no_place() -> None:
    signed = company("Northwind", signal("lease_ending", office_news_only=True))
    others = [company(f"Sample Logistics {n}", signal()) for n in range(3)]
    decision = choose([signed, *others], limit=3)
    assert sorted(item.name for item in decision.chosen) == [item.name for item in others]
    assert decision.left_out_past_stage == ["Northwind"]
    assert decision.over_limit_count == 0  # it took no place in the target
    assert ("Northwind", PAST_STAGE_REASON) not in decision.skipped
    assert PAST_STAGE_REASON == "past the lead stage (only news of a signed lease or a move)"


def test_one_other_piece_of_news_is_enough_to_research_it() -> None:
    both = company(
        "Northwind",
        signal("lease_ending", office_news_only=True),
        signal("fast_growth", url=ASX),
    )
    assert not past_the_lead_stage(both)
    assert [item.name for item in choose([both], limit=5).chosen] == ["Northwind"]
    assert not past_the_lead_stage(company("Quiet Co"))  # no signals: not this rule's to say


def test_merging_keeps_the_word_of_each_signal() -> None:
    signed = found_one(office_news_only=True, what_happened="Northwind signed a lease.")
    grows = found_one(trigger_id="fast_growth", what_happened="Northwind doubles its staff.")
    (one,) = merge([signed])
    assert past_the_lead_stage(one)
    (two,) = merge([signed, grows])
    assert sorted(item.office_news_only for item in two.signals) == [False, True]
    assert not past_the_lead_stage(two)


def test_a_signed_lease_from_discovery_never_comes_back_as_a_lease_sign() -> None:
    plain = make_facts(triggers=[])
    signed = signal("lease_ending", office_news_only=True, url=ASX)
    facts, keys = add_search_signs(plain, [signed], RULES)
    assert (facts.triggers, keys) == ([], set())
    grows = signal("fast_growth", url=ASX)
    facts, _ = add_search_signs(plain, [signed, grows], RULES)
    assert [sign.id for sign in facts.triggers] == ["fast_growth"]


class FeedOnly:
    """What `_say_past_stage` reads of a run: its counts, and the feed it writes to."""

    def __init__(self, after: int) -> None:
        self.totals = RunTotals()
        self.totals.counts.past_stage_after = after
        self.said: list[Any] = []

    async def emit_event(self, data: Any) -> None:
        self.said.append(data)


@pytest.mark.parametrize(
    ("setting", "words"),
    [
        ("drop", "Left out after research: 2, past the lead stage."),
        ("watch", "Held at Watch after research: 2, past the lead stage."),
    ],
)
async def test_the_run_says_how_many_the_research_still_found_past_the_lead_stage(
    setting: str, words: str
) -> None:
    run = FeedOnly(after=2)
    await graph._say_past_stage(cast(Any, run), rules_with(setting))
    assert run.said == [RunProblemData(message=words)]
    quiet = FeedOnly(after=0)
    await graph._say_past_stage(cast(Any, quiet), RULES)
    assert quiet.said == []


# --- Property Daily ------------------------------------------------------------------------------


def record(kind: Any, **values: Any) -> PropertyRecord:
    base: dict[str, Any] = {
        "source": "property_daily",
        "kind": kind,
        "company": "Acme Software",
        "city": "Melbourne",
        "summary": "Acme Software has committed to new office space in Melbourne.",
        "url": PD,
        "read_at": READ_AT,
    }
    return PropertyRecord(**{**base, **values})


def tools(*records: PropertyRecord, property_daily: Any = "found") -> CompanyProperty:
    return CompanyProperty(
        records=list(records), checked=SourceChecks(property_daily=property_daily, arealytics="off")
    )


def with_tools(found: CompanyProperty, facts: CompanyFacts | None = None) -> CompanyFacts:
    return record_signs(facts or make_facts(), found, [], "Melbourne", RULES, TODAY)


def test_a_space_commitment_from_property_daily_is_past_the_lead_stage() -> None:
    """The parser gives a report filed as a space commitment a future office (a `move`)."""
    committed = record("move", published_on=date(2026, 10, 1))
    facts = with_tools(tools(committed))
    stage = facts.expected_move
    assert (stage.stage, stage.source_url, stage.source_date, stage.label) == (
        "committed",
        PD,
        "2026-10-01",
        "confirmed",
    )
    verdict = judged(facts)
    assert verdict.result == "drop" and verdict.excluded is not None
    assert verdict.excluded.url == PD
    assert verdict.excluded.evidence == (
        "Acme Software has committed to new office space in Melbourne, says Property Daily "
        "(October 2026)."
    )
    # The research's own signs: the future office adds no lease sign
    assert [score.trigger.id for score in verdict.triggers] == ["big_new_contract", "lease_ending"]


@pytest.mark.parametrize(
    "summary",
    [
        "Acme Software's office project in Melbourne is at the design tender stage.",
        "Acme Software's office project in Melbourne is at the design and documentation stage.",
        "Acme Software's office project in Melbourne is at the fit-out tender stage.",
        "Acme Software's office fitout in Melbourne is already with Sample Design Studio.",
    ],
)
def test_a_design_or_fitout_stage_from_property_daily_is_past_the_lead_stage(summary: str) -> None:
    """A design tender, design and documentation or a fit-out tender (the parser's `fitout`), or a
    fitout given to a firm, in the last 18 months: the fitout is under way."""
    facts = with_tools(tools(record("fitout", summary=summary, published_on=date(2026, 9, 1))))
    assert facts.expected_move.stage == "under_way"
    verdict = judged(facts)
    assert verdict.result == "drop" and verdict.excluded is not None
    assert verdict.excluded.reason_id == PAST_STAGE_ID and verdict.excluded.url == PD


def test_an_old_property_daily_record_is_no_stage() -> None:
    """A fitout given to a firm two years ago is the last fitout, as before (the dampener), and a
    future office in a report from 2023 is no longer news."""
    plain = make_facts()
    old_fitout = record("fitout", summary="Done.", published_on=date(2024, 10, 1))
    assert with_tools(tools(old_fitout)).expected_move == plain.expected_move
    old_move = record("move", published_on=date(2023, 3, 1))
    assert with_tools(tools(old_move)) == plain
    moved = record(
        "move", happened_on=date(2025, 3, 1), address="8 Spring Street, Melbourne VIC 3000"
    )
    assert with_tools(tools(moved)) == plain  # a move that has happened is the office now


def test_the_researchs_own_stage_stands_and_a_tool_that_is_off_says_nothing() -> None:
    committed = record("move", published_on=date(2026, 10, 1))
    own = make_facts(expected_move=move("moved", "2026-08"), office_since=fact("2026-08"))
    before = record("move", published_on=date(2026, 7, 1))  # news from before it moved in
    assert with_tools(tools(before), own).expected_move == own.expected_move
    newer = with_tools(tools(committed), own)  # a commitment after it moved in: its next office
    assert newer.expected_move.stage == "committed"
    no_move_in = make_facts(expected_move=move("moved", "2026-08"))
    assert with_tools(tools(committed), no_move_in).expected_move == no_move_in.expected_move
    signed = make_facts(expected_move=move("committed", evidence=SIGNED))
    assert with_tools(tools(record("fitout", published_on=date(2026, 9, 1))), signed) == signed
    off = tools(committed, property_daily="off")
    assert with_tools(off) == make_facts()


def test_a_fitout_is_further_along_than_a_future_office() -> None:
    both = tools(
        record("move", published_on=date(2026, 10, 1)),
        record("fitout", summary="Under way.", published_on=date(2026, 6, 1)),
    )
    assert with_tools(both).expected_move.stage == "under_way"


def test_claude_never_reads_a_stage_from_a_tool_it_may_not_read() -> None:
    facts = with_tools(tools(record("move", published_on=date(2026, 10, 1))))
    hidden = claude_view(facts, [], RULES, hidden={"hubspot", "property_daily"})
    assert hidden.expected_move == ExpectedMove.unknown()
    shown = claude_view(facts, [], RULES, hidden={"hubspot"})
    assert shown.expected_move == facts.expected_move


# --- The searches and the prompts ----------------------------------------------------------------


SIGNED_WORDS = (
    "signed",
    "relocating",
    "relocates",
    "relocation",
    "moved",
    "moves into",
    "leasing announcement",
    "consolidates into",
    "new tenant",
)


def every_discovery_search(rules: LeadFinderRules) -> list[str]:
    queries = rules.queries
    searches = [t for group in queries.discovery.values() for t in group]
    searches += [t for group in queries.source_groups.values() for t in group.discovery]
    searches += [t for group in queries.sweeps.sources.values() for t in group]
    searches += [*queries.sweeps.sectors, *queries.sweeps.areas, *queries.sweeps.terms.values()]
    return searches


def test_no_discovery_search_asks_for_signed_leases_or_moves() -> None:
    searches = every_discovery_search(RULES)
    assert len(searches) > 50
    asking = [s for s in searches if any(word in s.casefold() for word in SIGNED_WORDS)]
    assert asking == []
    lease = RULES.queries.discovery["lease_ending"]
    # PLAN-V34 T2-2: thinking about space, in the words news writes ("weighing a move")
    assert "{city} office tenant lease expires {year} weighing a move" in lease


def test_the_prompts_explain_each_stage_with_made_up_examples() -> None:
    text = extract_prompt(RULES).text
    for stage in ("none", "thinking", "in_market", "committed", "under_way", "moved", "unknown"):
        assert f"  - {stage}: " in text
    assert text.count("Northwind") >= 5  # the plan's made-up company
    assert "never a trigger" in text
    assert "office_news_only" in discover_prompt().text
    assert "a lease signed or a space committed" in research_prompt().text


# --- Only the lead's city (the Part 1 check, TBC with Levi, L1) ----------------------------------

READ = [NEWS, ASX, SITE]


def checked_and_judged(evidence: str, stage: Any = "committed", city: str = "Melbourne") -> Any:
    """The source check, then the rules, on the sample lead whose move is `evidence`."""
    facts = make_facts(city=fact(city), expected_move=move(stage, "2027", evidence=evidence))
    checked = check_sources(facts, READ, RULES.criteria)
    return checked, judged(checked.facts)


def test_a_lease_signed_in_another_city_doesnt_make_the_lead_past_the_lead_stage() -> None:
    """Northwind is a Melbourne lead, and a note says it signed a lease in Sydney."""
    checked, verdict = checked_and_judged("signed a lease at 1 Sample Street, Sydney")
    assert checked.facts.expected_move == ExpectedMove.unknown()
    assert checked.dropped == ["expected_move: about its office in Sydney. Marked unknown."]
    assert (verdict.result, verdict.excluded) == ("pass", None)
    assert not is_past_stage(verdict.checks, verdict.excluded)
    _, north = checked_and_judged("committed to new floors in North Sydney and on the Gold Coast")
    assert north.result == "pass"


@pytest.mark.parametrize(
    "evidence",
    [
        "signed a lease at 1 Sample Street, Melbourne",  # its own city
        "signed a lease at 1 Sample Street",  # no city: the prompt asked about that city
        "moving its Melbourne team into a new Sydney office",  # names its city too
    ],
)
def test_a_move_that_may_be_in_the_leads_city_still_counts(evidence: str) -> None:
    checked, verdict = checked_and_judged(evidence)
    assert checked.facts.expected_move.stage == "committed" and checked.dropped == []
    assert verdict.result == "drop" and verdict.excluded is not None


def test_looking_for_space_in_another_city_gives_no_sign() -> None:
    checked, verdict = checked_and_judged(
        "appointed an agent to find 3,000 m² in Perth", "in_market"
    )
    assert checked.facts.expected_move.stage == "unknown"
    assert "in_market" not in [score.trigger.id for score in verdict.triggers]


def test_a_lead_whose_city_isnt_one_of_ours_keeps_its_move() -> None:
    """Nothing to compare: a stage stands, like a Property Daily record with no city."""
    checked, _ = checked_and_judged("signed a lease at 1 Sample Street, Sydney", city="Albury")
    assert checked.facts.expected_move.stage == "committed"
    unknown_city = make_facts(
        city=fact(None), expected_move=move("committed", evidence="signed a lease in Sydney")
    )
    assert check_sources(unknown_city, READ, RULES.criteria).facts.expected_move.stage == (
        "committed"
    )


def test_both_prompts_ask_about_the_next_office_in_the_leads_city() -> None:
    extract = extract_prompt(RULES).text
    assert "how far the company has got with its next office in that city" in extract
    assert "a lease signed in Sydney says nothing about its Melbourne office" in extract
    research = research_prompt().text
    assert "its next office in the request's city" in research
    assert "When a note is about its office in another city, name that city." in research


@pytest.mark.integration
async def test_a_research_whose_answer_puts_the_lease_in_another_city_keeps_the_lead(
    session: AsyncSession,
) -> None:
    """The fake Claude's saved answer says committed, about Sydney, for a Melbourne lead."""
    sydney = move("committed", "2027", evidence="signed a lease at 1 Sample Street, Sydney")
    claude = FakeClaude(facts=make_facts(expected_move=sydney))
    request = ResearchRequest(company="Acme Software", city="Melbourne")
    card = await research_company(
        session, get_embedder(), claude, RULES, get_settings(), request, TODAY
    )
    assert (card.result, card.excluded) == ("pass", None)
    assert card.facts.expected_move == ExpectedMove.unknown()
    assert "expected_move: about its office in Sydney. Marked unknown." in card.dropped
