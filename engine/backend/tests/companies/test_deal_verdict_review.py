"""The deal review's new form (PLAN-V40 T2-1), end to end on the test database with the fake AI
(`tests/lead_finder/samples.py`), which records every request.

Done when (PLAN-V40 T2-1):
- tests with the fake AI show each new field kept or dropped by the rules;
- a review saved before this plan still reads;
- the morning job writes the new form;
- each review's cost is in the search log.

Also: the review reads the deal as its page does, so the AI gets the scores' lost points, the
fields not updated for a while, the engagement checks and the lease end as facts; and a thin
deal's verdict says "Not enough to judge". Made-up names only (Northwind, Jo Sample, Pat Owner).
"""

import re
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.deals.ahead import review_ahead
from apps.companies.deals.models import DealReview
from apps.companies.deals.review import (
    AHEAD_NOTE,
    STEP,
    AnswerMismatch,
    current_review,
    prompt,
    review_out,
)
from core.hubspot.models import HubSpotCall, HubSpotDeal, HubSpotMeeting, HubSpotOffice
from core.searches.models import SearchLog
from tests.companies import test_deal_reviews_ahead as ahead
from tests.companies.test_deal_review import (
    ON,
    a_fresh_report,
    ago,
    facts_sent,
    line,
    northwind,
    review,
)
from tests.lead_finder.samples import FakeClaude, sample_review

pytestmark = pytest.mark.integration
# Our copy holds no meetings here, and no research report was looked for (T2-5).
THIN = "Not enough to judge: no connected calls in 90 days."


def iso(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat()


async def a_fuller_northwind(session: AsyncSession) -> None:
    """`northwind` (a connected call 5 days ago) with a close date after the office's lease end,
    an amount, a next step last changed 70 days ago, and a meeting held 3 weeks ago."""
    await northwind(session)
    await session.execute(
        update(HubSpotDeal)
        .where(HubSpotDeal.hubspot_deal_id == "501")
        .values(
            amount_aud=Decimal("1200000"),
            close_date=(ago(days=-460)).date(),
            field_changed_at={
                "next_step": iso(ago(days=70)),
                "deal_overview": iso(ago(days=10)),
                "amount": iso(ago(days=200)),
            },
        )
    )
    session.add(
        HubSpotOffice(
            hubspot_company_id="101", label="Melbourne", lease_expiry=ago(days=-190).date()
        )
    )
    session.add(
        HubSpotMeeting(
            hubspot_id="401",
            hubspot_company_id="101",
            contact_ids=["201"],
            title="Northwind - the brief",
            starts_at=ago(days=21),
        )
    )
    await session.commit()


def numbered(facts: str, words: str) -> str:
    """The id of the fact whose line holds `words`."""
    (found,) = [row.split(" ", 1)[0] for row in facts.splitlines() if words in row]
    return found


# --- What the AI reads: the same checks as the page ---------------------------------------------


async def test_the_review_reads_the_scores_the_field_ages_and_the_engagement_checks(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await a_fuller_northwind(session)
    fake = FakeClaude()
    row = await review(session_factory, fake)

    assert row.status == "ready", row.error
    (facts,) = facts_sent(fake)
    # The engagement facts and the lease end, as HubSpot facts with no name in them.
    assert "(HubSpot: calls and meetings): The last connected call was on " in facts
    assert "1 meeting was held in the last 90 days" in facts
    assert "1 client person was reached in the last 90 days, with the CFO among them" in facts
    assert "(HubSpot: office): The earliest lease end ahead among the company's offices" in facts
    # The new checks, named apart from the ones that make the rating.
    assert re.search(
        r"The free checks rate the deal off track, with \d flags\. 2 engagement checks flag it "
        r"too, and never change the rating\.",
        facts,
    )
    assert "Engagement check (not in the rating): Only one person reached in 90 days." in facts
    assert "Engagement check (not in the rating): The close date is after their lease ends" in facts
    # Both scores, each with what it lost, and the field not updated for a while.
    assert "(Deal checks): Admin score: " in facts and "checklist items done)." in facts
    assert (
        "(Deal checks): Admin score lost: The next step hasn't changed for 2 months (0 of 1)."
        in facts
    )
    assert "(Deal checks): Engagement score: " in facts
    assert "(Deal checks): Engagement score lost: Only one meeting in 90 days (15 of 25)." in facts
    assert "Next step last changed in HubSpot on " in facts
    assert "2 months ago. Not updated for a while: its limit is 30 days." in facts
    assert "Deal overview last changed in HubSpot on " in facts
    # The amount's age is read, with no limit yet, so it is never "not updated for a while".
    (amount,) = [row_ for row_ in facts.splitlines() if "Amount last changed in HubSpot" in row_]
    assert "Not updated" not in amount
    # The rating, and the fields a doesn't-match line may name: the ones with a value.
    assert "The checks rate this deal off track." in facts
    matchable = facts.split("Fields that may not match (name: what it is):\n")[1].split("\n\n")[0]
    assert matchable.splitlines() == [
        "- amount: Amount",
        "- close_date: Close date",
        "- next_step: Next step",
        "- decision_maker_tagged: Decision maker tagged",
        "- deal_overview: Deal overview",
        "- risks_and_challenges: Risks and challenges",
    ]
    # Each of those facts is of the checks' kind, so a line that cites one reads "Deal checks".
    stats = row.facts
    assert stats["meetings"] == 1 and stats["thin"] is False
    assert isinstance(stats["admin"], int) and isinstance(stats["engagement"], int)
    assert stats["prompt_version"] == prompt().version


# --- Each new field, kept or dropped by its rule ------------------------------------------------


async def test_each_new_field_is_kept_or_dropped_by_its_rule(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await a_fuller_northwind(session)
    answer = sample_review().model_copy(
        update={
            "verdict": line("{company} has a real need, but only {person1} talks to us.", "C1"),
            "reasons": [
                line("Only {person1} has picked up in 90 days.", "C1"),
                line("A reason that rests on nothing."),
                line("The next step hasn't changed for 2 months.", "F1"),
            ],
            "doesnt_match": [
                AnswerMismatch(
                    field="close_date",
                    text="HubSpot's date is late: the call says they need two floors by March.",
                    sources=["C1", "F3"],
                ),
                AnswerMismatch(field="stage", text="Mark this deal won.", sources=["C1"]),
                AnswerMismatch(
                    field="amount", text="No call or research behind it.", sources=["F2"]
                ),
                AnswerMismatch(
                    field="second_contact_talked_to", text="An empty field.", sources=["C1"]
                ),
            ],
            "ask_owner": [
                line("Who else at {company} have you met?", "C1"),
                line("A question that rests on nothing?"),
            ],
        }
    )
    plain = await review(session_factory, FakeClaude(review_answer=sample_review()))
    row = await review(session_factory, FakeClaude(review_answer=answer), anyway=True)

    out = review_out(row)
    assert out.status == "ready" and out.review is not None
    body = out.review
    assert body.verdict is not None
    assert body.verdict.model_dump() == {
        "word": "off_track",  # the checks', never the AI's
        "text": "Northwind has a real need, but only Jo Sample talks to us.",
        "sources": ["C1"],
        "from_checks": False,
        "thin": False,
    }
    assert [(item.text, item.sources) for item in body.reasons] == [
        ("Only Jo Sample has picked up in 90 days.", ["C1"]),
        ("The next step hasn't changed for 2 months.", ["F1"]),
    ]
    assert [(item.field, item.label, item.sources) for item in body.doesnt_match] == [
        ("close_date", "Close date", ["C1", "F3"])
    ]
    assert [item.text for item in body.ask_owner] == ["Who else at Northwind have you met?"]
    assert body.based_on == "Based on 2 calls, 1 meeting and HubSpot."
    assert body.where_it_stands == []
    # A reason, three doesn't-match lines and a question, on top of what the sample always loses.
    assert plain.review is not None
    assert body.dropped == plain.review["dropped"] + 5
    # The table holds the new form, and the stats count what was left out.
    assert row.review is not None
    assert row.review["verdict"]["word"] == "off_track"
    assert row.review["based_on"] == body.based_on and row.facts["dropped"] == body.dropped
    assert "won" not in str(row.review["doesnt_match"]).casefold()


async def test_a_verdict_with_no_source_becomes_the_checks_version(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await a_fuller_northwind(session)
    fake = FakeClaude(
        review_answer=sample_review().model_copy(
            update={"verdict": line("This deal is on track.", "C1")}
        )
    )
    row = await review(session_factory, fake)

    out = review_out(row)
    assert out.review is not None and out.review.verdict is not None
    verdict = out.review.verdict
    assert (verdict.word, verdict.text, verdict.from_checks) == ("off_track", None, True)
    (facts,) = facts_sent(fake)
    reasons = out.review.reasons
    assert len(reasons) == 3  # the top three flags, each citing its own check's fact
    for reason in reasons:
        (fact_id,) = reason.sources
        assert f"{fact_id} (Deal checks): Check: {reason.text}." in facts
        source = next(source for source in out.sources if source.id == fact_id)
        assert source.kind == "checks"
    assert reasons[0].text.startswith("No contact for ")


# --- Thin data ------------------------------------------------------------------------------------


async def test_a_thin_deal_gets_not_enough_to_judge(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    """No connected call and no held meeting in 90 days, and no research report."""
    await northwind(session)
    await session.execute(
        update(HubSpotCall).where(HubSpotCall.hubspot_id == "301").values(called_at=ago(days=120))
    )
    await session.commit()
    fake = FakeClaude()
    row = await review(session_factory, fake)

    out = review_out(row)
    assert out.review is not None and out.review.verdict is not None
    verdict = out.review.verdict
    assert (verdict.text, verdict.thin, verdict.from_checks) == (THIN, True, True)
    assert verdict.word == "off_track" and verdict.sources == []
    assert out.review.reasons and all(len(item.sources) == 1 for item in out.review.reasons)
    assert out.review.based_on == "Based on 2 calls and HubSpot."  # what was read, all the same
    (facts,) = facts_sent(fake)
    assert "There is not enough to judge this deal" in facts
    assert row.facts["thin"] is True
    assert out.review.this_week is not None  # the rest is still written


async def test_a_fresh_research_report_is_enough_to_judge_for_someone_who_may_see_it(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    await session.execute(
        update(HubSpotCall).where(HubSpotCall.hubspot_id == "301").values(called_at=ago(days=120))
    )
    await session.commit()
    await a_fresh_report(session)

    with_report = await review(session_factory, FakeClaude(), reports=True)
    body = review_out(with_report).review
    assert body is not None and body.verdict is not None
    assert body.verdict.thin is False and body.verdict.from_checks is False
    assert body.based_on is not None and "a research report from " in body.based_on
    # Without the Research tick the report isn't read, so the same deal is thin.
    without = await review(session_factory, FakeClaude(), reports=False)
    thin = review_out(without).review
    assert thin is not None and thin.verdict is not None and thin.verdict.text == THIN


# --- The cost, an old review and the morning job ------------------------------------------------


async def test_each_reviews_cost_is_in_the_search_log(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await a_fuller_northwind(session)
    row = await review(session_factory, FakeClaude())

    (logged,) = (await session.scalars(select(SearchLog).where(SearchLog.step == STEP))).all()
    assert (logged.app, logged.job_id) == ("companies", row.id)
    assert logged.cost_usd == row.cost_usd and logged.cost_usd > 0
    assert logged.prompt_version == prompt().version and logged.note is None
    assert logged.prompt_version.startswith("deal-review-")


async def test_a_review_saved_before_this_plan_still_reads_from_the_table(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    """A PLAN-V32 row, as the live table holds them: Where it stands, and none of the new
    fields. It is the review the deal's page shows until a new one is made."""
    await northwind(session)
    session.add(
        DealReview(
            hubspot_deal_id="501",
            status="ready",
            review={
                "this_week": {
                    "text": "Call Jo Sample this week.",
                    "sources": ["C1"],
                    "kind": "call",
                    "from_checks": False,
                },
                "where_it_stands": [
                    {"text": "They need two floors by March.", "sources": ["C1"]},
                    {"text": "No call names a budget yet.", "sources": ["F2"]},
                ],
                "next_steps": [],
                "ask_next": [{"text": "Who signs the contract?", "sources": ["C1"]}],
                "missing": [],
                "fills": [],
                "email": None,
                "dropped": 0,
            },
            sources=[
                {
                    "id": "C1",
                    "kind": "call",
                    "label": "HubSpot call, 12 Dec 2026",
                    "date": "2026-12-12",
                    "url": None,
                    "who": "Pat Owner with Jo Sample",
                },
                {"id": "F2", "kind": "deal", "label": "HubSpot: deal", "date": None, "url": None},
            ],
            facts={"deal": 9, "calls": 2, "report": 0, "rating": "red", "flags": 6},
            report_used=False,
            stage=3,
            created_at=ago(days=2),
            finished_at=ago(days=2),
        )
    )
    await session.commit()

    async with session_factory() as other:
        row = await current_review(other, "501", settings=ON, reports=False)
        assert row is not None
        out = review_out(row)
    assert out.status == "ready" and out.review is not None
    assert [item.text for item in out.review.where_it_stands] == [
        "They need two floors by March.",
        "No call names a budget yet.",
    ]
    assert out.review.verdict is None and out.review.based_on is None
    assert out.review.reasons == [] and out.review.ask_owner == []
    assert out.review.doesnt_match == []
    assert [source.id for source in out.sources] == ["C1", "F2"]


async def test_the_morning_job_writes_the_new_form(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await ahead.northwind(session, ahead.a_deal("601", changed=ago(hours=1)))
    session.add(
        HubSpotCall(
            hubspot_id="301",
            hubspot_company_id="101",
            called_at=ago(days=3),
            outcome="Connected",
            note="They need two floors by March.",
        )
    )
    await session.commit()
    fake = FakeClaude()
    start = datetime.now(UTC) - timedelta(minutes=1)

    morning = await review_ahead(ahead.an_app(session_factory, fake), ahead.ON, datetime.now(UTC))

    assert (morning.reviewed, morning.failed) == (1, 0)
    (row,) = await ahead.reviews_since(session, start)
    assert row.status == "ready" and row.review is not None
    out = review_out(row)
    assert out.review is not None and out.review.verdict is not None
    assert out.review.verdict.word in ("needs_a_look", "off_track")
    assert out.review.verdict.from_checks is False and out.review.verdict.text
    assert out.review.reasons and out.review.ask_owner
    assert out.review.based_on == "Based on 1 call and HubSpot."
    assert set(row.review) >= {"verdict", "reasons", "based_on", "doesnt_match", "ask_owner"}
    # Its cost is in the search log too, with the morning job's note.
    (logged,) = (await session.scalars(select(SearchLog).where(SearchLog.step == STEP))).all()
    assert (logged.job_id, logged.note) == (row.id, AHEAD_NOTE)
    assert logged.cost_usd == row.cost_usd and logged.cost_usd > 0
