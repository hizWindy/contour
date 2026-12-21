"""The deal review (PLAN-V29 T5-3, choice 33), end to end on the test database with the fake
Claude (`tests/lead_finder/samples.py`), which records every request.

Done when (PLAN-V29 T5-3):
- no email or phone reaches Claude: not from the next step, which our copy keeps as HubSpot has
  it, nor from a field, a call note or a contact;
- names are hidden while the names switch (`hubspot_names_to_claude_ok`, L6) is off;
- a line with no fact id is dropped;
- a review is reused for 7 days;
- the day cap and `deal_review_enabled` stop it.

Also: the request is in the search log with the prompt's version, a research report is used only
for someone with the Research tick, the daily limit fails a review in plain words, and a review
left running by a restart doesn't block the next one. Made-up names only (Northwind, Jo Sample,
Pat Owner).

PLAN-V31 T1-1: a cut-off review is tried again at low effort and saved, a form miss keeps its
second try, the log has both tries with their effort, and a cut-off that fills the day cap ends
in the cap's words.

PLAN-V32 T2-2: Claude gets the stage's missing fields by our names, and the saved review keeps
where the deal stands, each step's kind and why, each missing field's line and the questions for
the next call, with every unsourced line dropped and counted.

PLAN-V32 T2-1: a review with no This week, or one dropped for no source, gets the top flag's
action, marked as from the deal's checks and saved; with no flag, the stage's first playbook
step; with neither, none.

PLAN-V40 T2-1: the review reads the deal as its page does, with its company's connected calls,
held meetings and lease ends, so it has the engagement checks too (a deal with no flag needs a
held meeting with two people). The verdict and its reasons took the place of where the deal
stands. The verdict's own tests are in test_deal_verdict_review.py.
"""

import re
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.deals.models import DealReview
from apps.companies.deals.review import (
    DAILY_LIMIT,
    FORM_MISS,
    STEP,
    STUCK,
    AnswerAction,
    AnswerEmail,
    AnswerFill,
    AnswerLine,
    AnswerMissing,
    AnswerStep,
    DealReviewAnswer,
    ReviewContext,
    ReviewRefused,
    ReviewRunner,
    day_cap_words,
    melbourne_midnight,
    prompt,
    review_out,
    start_review,
)
from apps.companies.research.models import ResearchReport
from core.claude.daily import DailyLimitReached
from core.company_leads import CompanyReport
from core.config import Settings
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotMeeting,
)
from core.searches.models import SearchLog
from tests.lead_finder.samples import Call, FakeClaude, sample_review

pytestmark = pytest.mark.integration
EMAIL = re.compile(r"[\w.+'-]+@[\w-]+(?:\.[\w-]+)+")
LONG_NUMBER = re.compile(r"\d[\d\s().-]{6,}\d")
NAMES = ("Northwind", "northwind.example", "Jo Sample", "Sample")
ON = Settings(deal_review_enabled=True)


def ago(**time: float) -> datetime:
    return datetime.now(UTC) - timedelta(**time)


async def northwind(session: AsyncSession) -> None:
    """A deal at Northwind with a contact on it and two calls. Every text holds an email or a
    phone number, as HubSpot can."""
    session.add(
        HubSpotCompany(
            hubspot_id="101",
            name="Northwind",
            domain="northwind.example",
            city="Melbourne",
            source="api",
        )
    )
    session.add(
        HubSpotContact(
            hubspot_id="201",
            hubspot_company_id="101",
            first_name="Jo",
            last_name="Sample",
            name="Jo Sample",
            job_title="CFO",
            email="jo.sample@northwind.example",
            phone="0412 345 678",
            last_activity=ago(days=100),
        )
    )
    await session.flush()
    session.add(
        HubSpotDeal(
            hubspot_deal_id="501",
            hubspot_company_id="101",
            name="Northwind - Fitout",
            stage="Qualified Deal",
            pipeline="Sales Pipeline",
            pipeline_id="default",
            stage_id="presentationscheduled",
            owner="Pat Owner",
            owner_id="11",
            last_contacted=(ago(days=20)).date(),
            next_step="Email jo.sample@northwind.example or call 0412 345 678 about the floors",
            stage_entered_at=ago(days=60),
            contacts_count=1,
            custom_fields={
                "decision_maker_tagged": "No",
                "deal_overview": "Two floors. Ask Jo Sample on (03) 9000 1234.",
                "risks_and_challenges": "A rival firm is pitching: jo@northwind.example knows.",
            },
            source="api",
        )
    )
    await session.flush()
    session.add_all(
        [
            HubSpotDealContact(hubspot_deal_id="501", hubspot_contact_id="201"),
            HubSpotCall(
                hubspot_id="301",
                hubspot_company_id="101",
                hubspot_contact_id="201",
                called_at=ago(days=5),
                outcome="Connected",
                owner="Pat Owner",
                note="Spoke to Jo Sample (jo.sample@northwind.example, 0412 345 678). They need "
                "two floors by March. We spoke to their COO as well.",
                hubspot_url="https://app.hubspot.com/calls/301",
            ),
            HubSpotCall(
                hubspot_id="302",
                hubspot_company_id="101",
                called_at=ago(days=40),
                outcome="Left voicemail",
                note="Left a message for Northwind on +61 3 9000 5678.",
            ),
        ]
    )
    await session.commit()


async def review(
    sessions: async_sessionmaker[AsyncSession],
    fake: FakeClaude,
    *,
    settings: Settings = ON,
    reports: bool = False,
    again: bool = False,
    anyway: bool = False,
) -> DealReview:
    """Starts a review of the Northwind deal and runs it to the end, as the Deals tab will.
    `anyway` is Review anyway (PLAN-V40 choice 29): a new one even when nothing changed."""
    async with sessions() as session:
        started = await start_review(
            session,
            "501",
            settings=settings,
            reports=reports,
            made_by=None,
            again=again or anyway,
            anyway=anyway,
        )
    if started.new:
        runner = ReviewRunner(sessions=sessions, claude=lambda: fake)
        await runner.run(started.review.id, ReviewContext.of(settings, reports=reports))
    async with sessions() as session:
        row = await session.get(DealReview, started.review.id)
        assert row is not None
        return row


def asked(fake: FakeClaude) -> list[str]:
    """Every request's text, its instructions too."""
    return [f"{call.system}\n{call.prompt}" for call in fake.requests if call.step == "deal_review"]


def facts_sent(fake: FakeClaude) -> list[str]:
    """Every request's facts, without the instructions (which explain the marks)."""
    return [call.prompt for call in fake.requests if call.step == "deal_review"]


# --- No email or phone, and names only with the switch ----------------------------------------


async def test_no_email_or_phone_reaches_claude_and_names_stay_hidden_while_off(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    fake = FakeClaude()
    row = await review(session_factory, fake)

    assert row.status == "ready", row.error
    (sent,) = asked(fake)
    assert EMAIL.search(sent) is None, EMAIL.search(sent)
    assert LONG_NUMBER.search(sent) is None, LONG_NUMBER.search(sent)
    for name in NAMES:
        assert name not in sent, name
    (facts,) = facts_sent(fake)
    assert "{company}" in facts and "{person1}" in facts and "Names are hidden" in facts
    assert "CFO" in sent and "Pat Owner" in sent  # a role, and Contour's own owner, stay
    assert row.facts["names_ok"] is False and row.report_used is False
    # PLAN-V32 choice 8: the rating in plain words, never its code. The stats keep the code.
    assert "The free checks rate the deal off track, with 6 flags." in facts
    # PLAN-V40: the review reads the engagement facts. Our copy here holds calls and no
    # meetings, so meetings aren't judged (T1-5): no flag about them, and the facts say so.
    assert "our HubSpot copy holds no meetings yet, so held meetings aren't known" in facts
    assert "Engagement check" not in facts and "No meeting in 90 days" not in facts
    assert re.search(r"\b(red|amber|green)\b", facts, re.IGNORECASE) is None
    assert row.facts["rating"] == "red"


async def test_with_the_names_switch_on_names_go_but_no_email_or_phone(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    fake = FakeClaude()
    names_on = Settings(deal_review_enabled=True, hubspot_names_to_claude_ok=True)
    row = await review(session_factory, fake, settings=names_on)

    (sent,) = asked(fake)
    (facts,) = facts_sent(fake)
    assert "Northwind" in facts and "Jo Sample" in facts and "{company}" not in facts
    assert EMAIL.search(sent) is None and LONG_NUMBER.search(sent) is None
    assert row.facts["names_ok"] is True


# --- A line with no fact id is dropped -----------------------------------------------------------


def line(text: str, *sources: str) -> AnswerLine:
    return AnswerLine(text=text, sources=list(sources))


def step(text: str, *sources: str, why: AnswerLine) -> AnswerStep:
    return AnswerStep(text=text, sources=list(sources), kind="task", why=why)


async def test_a_line_with_no_fact_id_is_dropped_and_names_are_written_back(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    fake = FakeClaude(
        review_answer=DealReviewAnswer(
            verdict=line(
                "{company} has a real need, and {person1} is the only one we talk to.", "C1"
            ),
            reasons=[
                line("{company} needs two floors by March, said on the last call.", "C1"),
                line("A line that rests on nothing."),
            ],
            this_week=AnswerAction(
                text="Call {person1} at {company} to agree the floors.", sources=["C1"], kind="call"
            ),
            next_steps=[
                step("A step that rests on nothing.", why=line("")),
                step("A step that cites a fact we don't have.", "F99", why=line("")),
                step(
                    "Tag the decision maker on the deal.",
                    "F1",
                    why=line("{person1} is on the calls, and no one is tagged.", "C1"),
                ),
            ],
            missing=[
                AnswerMissing(field="close_date", text="No call gives a date yet.", sources=["C1"]),
                AnswerMissing(field="deal_overview", text="It is filled.", sources=["F1"]),
            ],
            doesnt_match=[],
            ask_next=[line("When must {company} be in the new floors?", "C1")],
            ask_owner=[line("Who else at {company} have you met?", "C1")],
            fills=[
                AnswerFill(field="second_contact_talked_to", value="Yes, the COO", source="C1"),
                AnswerFill(field="decision_maker_tagged", value="Yes", source="C1"),  # filled
                AnswerFill(field="amount", value="A$2M", source="F2"),  # not a call
            ],
            email=AnswerEmail(
                subject=line("Your two floors", "C1"),
                lines=[
                    line("Hi {person1}, thanks for your time on the call.", "C1"),
                    line("You said you need two floors by March.", "C1"),
                    line("Could we visit the site next week?", "F1"),
                ],
            ),
        )
    )
    row = await review(session_factory, fake)

    out = review_out(row)
    assert out.status == "ready" and out.review is not None
    body = out.review
    assert body.where_it_stands == []
    assert body.verdict is not None and body.verdict.from_checks is False
    assert body.verdict.text == (
        "Northwind has a real need, and Jo Sample is the only one we talk to."
    )
    assert [item.text for item in body.reasons] == [
        "Northwind needs two floors by March, said on the last call."
    ]
    assert [item.text for item in body.ask_owner] == ["Who else at Northwind have you met?"]
    assert body.this_week is not None
    assert body.this_week.text == "Call Jo Sample at Northwind to agree the floors."
    assert body.this_week.kind == "call"
    assert [(item.text, item.kind, item.why, item.sources) for item in body.next_steps] == [
        (
            "Tag the decision maker on the deal.",
            "task",
            "Jo Sample is on the calls, and no one is tagged.",
            ["F1", "C1"],
        )
    ]
    # The deal misses its amount and close date: deal_overview is filled, so its line goes.
    (facts,) = facts_sent(fake)
    assert "- amount: amount\n- close_date: close date" in facts
    assert [(item.field, item.text) for item in body.missing] == [
        ("close_date", "No call gives a date yet.")
    ]
    assert [item.text for item in body.ask_next] == ["When must Northwind be in the new floors?"]
    assert [fill.field for fill in body.fills] == ["second_contact_talked_to"]
    assert body.fills[0].call_id == "301" and body.fills[0].source == "C1"
    assert body.email is not None and body.email.lines[0].text.startswith("Hi Jo Sample,")
    assert body.dropped == 6  # a line, two steps, a missing field's line and two fills
    assert {source.id for source in out.sources} == {"C1", "F1"}
    assert row.facts["dropped"] == 6
    # PLAN-V32 choice 6: each source's kind, and who was on a call, by name, for the reader
    found = {source.id: (source.kind, source.who) for source in out.sources}
    assert found == {"C1": ("call", "Pat Owner with Jo Sample"), "F1": ("deal", None)}


# --- A next step every time (PLAN-V32 T2-1) -------------------------------------------------------

NO_THIS_WEEK = AnswerAction(text="", sources=[], kind="task")
NO_SOURCE = AnswerAction(text="Call {person1} today.", sources=["F99"], kind="call")


def with_this_week(this_week: AnswerAction) -> FakeClaude:
    """The fake Claude, answering the sample review with this This week."""
    return FakeClaude(review_answer=sample_review().model_copy(update={"this_week": this_week}))


async def calm(session: AsyncSession, *, stage: str = "Qualified Deal") -> None:
    """The Northwind deal with no flag: contacted this week, new to its stage, its decision maker
    tagged, no competitor and two contacts. Since PLAN-V40 also a meeting held last week with
    two of the client's people, so the engagement checks have nothing to say."""
    await northwind(session)
    session.add(
        HubSpotMeeting(
            hubspot_id="401",
            hubspot_company_id="101",
            contact_ids=["201", "202"],
            title="Northwind - the brief",
            starts_at=ago(days=7),
        )
    )
    await session.execute(
        update(HubSpotDeal)
        .where(HubSpotDeal.hubspot_deal_id == "501")
        .values(
            stage=stage,
            last_contacted=ago(days=1).date(),
            stage_entered_at=ago(days=10),
            contacts_count=2,
            custom_fields={"decision_maker_tagged": "Yes", "deal_overview": "Two floors."},
        )
    )
    await session.execute(
        update(HubSpotContact)
        .where(HubSpotContact.hubspot_id == "201")
        .values(last_activity=ago(days=5))
    )
    await session.commit()


async def test_no_this_week_gets_the_top_flags_action_marked_from_the_checks(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)  # six flags that count; the top one is "No contact for 20 days"
    dropped: list[int] = []
    for this_week in (NO_THIS_WEEK, NO_SOURCE):
        fake = with_this_week(this_week)
        row = await review(session_factory, fake, anyway=True)

        out = review_out(row)
        assert out.status == "ready" and out.review is not None
        line = out.review.this_week
        assert line is not None
        assert (line.text, line.kind, line.from_checks) == (
            "Call the main contact this week",
            "call",  # its row button is Call now
            True,
        )
        (fact_id,) = line.sources
        source = next(source for source in out.sources if source.id == fact_id)
        assert (source.kind, source.label) == ("checks", "Deal checks")
        (facts,) = facts_sent(fake)
        assert re.search(
            rf"^{fact_id} \(Deal checks\): Check: No contact for \d+ days\.$", facts, re.MULTILINE
        )
        assert row.review is not None and row.review["this_week"]["from_checks"] is True
        dropped.append(out.review.dropped)
    assert dropped[1] == dropped[0] + 1  # Claude's This week with no source is counted


async def test_with_no_flag_this_week_is_the_stages_first_playbook_step(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await calm(session)
    fake = with_this_week(NO_THIS_WEEK)
    row = await review(session_factory, fake)

    assert row.facts["flags"] == 0 and row.facts["rating"] == "green"
    out = review_out(row)
    assert out.review is not None and out.review.this_week is not None
    line = out.review.this_week
    assert (line.text, line.kind, line.from_checks) == (
        "Book a strategy meeting with the decision maker",  # Qualified Deal's first
        "task",
        True,
    )
    (fact_id,) = line.sources
    source = next(source for source in out.sources if source.id == fact_id)
    assert (source.kind, source.label) == ("checks", "Deal playbook")
    (facts,) = facts_sent(fake)
    assert (
        f"{fact_id} (Deal playbook): A good next step at this stage: Book a strategy meeting with "
        "the decision maker"
    ) in facts


async def test_with_no_flag_and_a_stage_the_playbook_doesnt_list_this_week_stays_empty(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await calm(session, stage="A stage the playbook doesn't list")
    row = await review(session_factory, with_this_week(NO_SOURCE))

    out = review_out(row)
    assert row.facts["flags"] == 0
    assert out.status == "ready" and out.review is not None and out.review.this_week is None


# --- Reused for 7 days ----------------------------------------------------------------------------


async def test_a_review_is_reused_for_7_days_and_review_again_makes_a_new_one(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    fake = FakeClaude()
    first = await review(session_factory, fake)
    assert len(asked(fake)) == 1

    async with session_factory() as other:
        reused = await start_review(other, "501", settings=ON, reports=False, made_by=None)
    assert reused.reused and reused.review.id == first.id
    assert len(asked(fake)) == 1  # nothing asked of Claude, nothing spent

    # Still within 7 days: reused. After 7 days: a new one.
    async with session_factory() as other:
        await other.execute(
            update(DealReview).where(DealReview.id == first.id).values(created_at=ago(days=6))
        )
        await other.commit()
        assert (await start_review(other, "501", settings=ON, reports=False, made_by=None)).reused
        await other.execute(
            update(DealReview).where(DealReview.id == first.id).values(created_at=ago(days=8))
        )
        await other.commit()
    second = await review(session_factory, fake)
    assert second.id != first.id and len(asked(fake)) == 2

    # "Review again" on a deal where nothing changed (PLAN-V40 choice 29): the ready one, free.
    same = await review(session_factory, fake, again=True)
    assert same.id == second.id and len(asked(fake)) == 2
    third = await review(session_factory, fake, anyway=True)  # "Review anyway"
    assert third.id not in (first.id, second.id) and len(asked(fake)) == 3


# --- The day cap and the switch stop it -----------------------------------------------------------


async def spend_today(session: AsyncSession, usd: str, *, at: datetime | None = None) -> None:
    session.add(
        SearchLog(
            app="companies",
            step=STEP,
            model="claude-sonnet-5-5",
            cost_usd=Decimal(usd),
            answer_ok=True,
            created_at=at or datetime.now(UTC),
        )
    )
    await session.commit()


async def test_deal_review_enabled_off_stops_a_new_review_but_a_ready_one_still_shows(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    fake = FakeClaude()
    off = Settings(deal_review_enabled=False)
    assert Settings().deal_review_enabled is False  # off by default
    with pytest.raises(ReviewRefused) as refused:
        await start_review(session, "501", settings=off, reports=False, made_by=None)
    assert refused.value.code == "deal_review_off"
    assert refused.value.title == "Deal reviews are off"
    assert await session.scalar(select(func.count()).select_from(DealReview)) == 0
    assert fake.requests == []

    made = await review(session_factory, fake)  # made while it was on
    async with session_factory() as other:
        again = await start_review(other, "501", settings=off, reports=False, made_by=None)
    assert again.reused and again.review.id == made.id  # free, so it still shows


async def test_the_day_cap_stops_a_review_before_claude_is_asked(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    fake = FakeClaude()
    assert Settings().deal_review_cap_usd == Decimal("5")  # low by default (TBC, A2)
    # Yesterday's spending in Melbourne doesn't count.
    await spend_today(
        session, "5.00", at=melbourne_midnight(datetime.now(UTC)) - timedelta(hours=1)
    )
    await spend_today(session, "4.99")
    started = await start_review(session, "501", settings=ON, reports=False, made_by=None)
    assert started.new  # 4.99 of 5.00: one more may start
    review_id = started.review.id

    await spend_today(session, "0.01")  # the cap is reached before it runs
    runner = ReviewRunner(sessions=session_factory, claude=lambda: fake)
    await runner.run(review_id, ReviewContext.of(ON, reports=False))
    session.expire_all()
    failed = await session.get(DealReview, review_id)
    assert failed is not None and failed.status == "failed"
    assert failed.error == day_cap_words(Decimal("5"))
    assert fake.requests == []

    with pytest.raises(ReviewRefused) as refused:
        await start_review(session, "501", settings=ON, reports=False, made_by=None)
    assert refused.value.code == "deal_review_day_cap"
    assert "US$5.00" in refused.value.detail and fake.requests == []


async def test_the_daily_limit_for_all_of_claude_fails_it_in_plain_words(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    limit = DailyLimitReached(
        cap=Decimal("50"), spent=Decimal("50"), held=Decimal("0"), needed=Decimal("0.80")
    )
    row = await review(session_factory, FakeClaude(error=limit))
    assert (row.status, row.error) == ("failed", DAILY_LIMIT)


# --- The second try (PLAN-V31 T1-1, choice 7) -----------------------------------------------


# claude_effort pinned: the server's own settings may say another, and a row with no effort of its
# own follows it.
MEDIUM = Settings(deal_review_enabled=True, claude_effort="medium")


def review_calls(fake: FakeClaude) -> list[Call]:
    return [call for call in fake.requests if call.step == STEP]


async def logged_tries(session: AsyncSession) -> list[tuple[str | None, str | None, bool]]:
    """Each review request in the search log, oldest first: (effort, stop reason, answer ok)."""
    rows = await session.scalars(
        select(SearchLog).where(SearchLog.step == STEP).order_by(SearchLog.created_at)
    )
    return [(row.effort, row.stop_reason, row.answer_ok) for row in rows]


async def test_a_cut_off_review_is_tried_again_at_low_effort_and_saved(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    fake = FakeClaude(review_cut_offs=1)
    row = await review(session_factory, fake, settings=MEDIUM)
    assert row.status == "ready" and row.review is not None and row.error is None
    first, second = review_calls(fake)
    # Its row in Admin's AI tasks: with nothing set, claude_effort and the effort's own limit
    assert (first.effort, first.max_tokens, first.thinking) == ("medium", None, None)
    assert (second.effort, second.max_tokens) == ("low", 32_000)  # medium's limit, low effort
    assert (second.prompt, second.model) == (first.prompt, first.model)  # the same question
    assert await logged_tries(session) == [
        ("medium", "max_tokens", False),
        ("low", "end_turn", True),
    ]
    assert row.cost_usd == Decimal("0.04")  # both tries are paid for


async def test_a_review_that_misses_the_form_keeps_its_second_try(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    fake = FakeClaude(review_off_form=1)
    row = await review(session_factory, fake, settings=MEDIUM)
    assert row.status == "ready"
    first, second = review_calls(fake)
    assert second.prompt == first.prompt + FORM_MISS
    assert (second.effort, second.max_tokens) == ("medium", None)  # the same as the first
    assert await logged_tries(session) == [
        ("medium", "end_turn", False),
        ("medium", "end_turn", True),
    ]


async def test_a_review_sends_its_rows_model_effort_think_first_and_output_limit(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    """PLAN-V31 T1-5: the deal review's row in Admin's AI tasks reaches its request, and a
    cut-off's second try still goes at low effort with the same output limit (T1-1)."""
    await northwind(session)
    row_settings = Settings(
        deal_review_enabled=True,
        model_deal_review="claude-sonnet-5-5",
        effort_deal_review="high",
        think_first_deal_review=False,
        max_tokens_deal_review=20_000,
    )
    fake = FakeClaude(review_cut_offs=1)
    made = await review(session_factory, fake, settings=row_settings)
    assert made.status == "ready"
    first, second = review_calls(fake)
    assert (first.model, first.effort, first.thinking, first.max_tokens) == (
        "claude-sonnet-5-5",
        "high",
        "between_tools",
        20_000,
    )
    assert (second.model, second.effort, second.thinking, second.max_tokens) == (
        "claude-sonnet-5-5",
        "low",
        "between_tools",
        20_000,
    )


async def test_a_cut_off_that_fills_the_day_cap_ends_in_the_caps_words(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    await spend_today(session, "4.99")  # US$0.01 left of the US$5 cap, and a review costs 0.02
    fake = FakeClaude(review_cut_offs=1)
    row = await review(session_factory, fake)
    assert (row.status, row.error) == ("failed", day_cap_words(Decimal("5")))
    assert len(review_calls(fake)) == 1  # the second try never started


# --- The search log, the report, and a review left running ----------------------------------------


async def test_the_request_is_in_the_search_log_with_the_prompts_version(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    row = await review(session_factory, FakeClaude())
    logged = (await session.scalars(select(SearchLog).where(SearchLog.step == STEP))).all()
    assert [(log.job_id, log.prompt_version, log.subject) for log in logged] == [
        (row.id, prompt().version, None)  # no company name while names are off
    ]
    assert row.cost_usd == Decimal("0.02") and logged[0].cost_usd == Decimal("0.02")
    assert row.facts["prompt_version"] == prompt().version


async def a_fresh_report(session: AsyncSession) -> None:
    report = CompanyReport(
        lead_id=uuid.uuid4(),
        company="Northwind",
        hubspot_id="101",
        result="pass",
        result_label="Pass",
        tier="A",
        score=81,
        summary="Northwind is hiring 40 staff in Melbourne this year.",
        researched_at=ago(days=3),
    )
    session.add(
        ResearchReport(
            company_key="hubspot:101",
            company_name="Northwind",
            hubspot_id="101",
            name_key="northwind",
            status="done",
            style="standard",
            report=report.model_dump(mode="json"),
            finished_at=ago(days=3),
        )
    )
    await session.commit()


async def test_a_fresh_report_is_used_only_for_someone_with_the_research_tick(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    await a_fresh_report(session)
    fake = FakeClaude()
    without = await review(session_factory, fake, reports=False)
    assert without.report_used is False and "R1 (" not in asked(fake)[0]

    with_tick = await review(session_factory, fake, reports=True, again=True)
    assert with_tick.report_used is True
    sent = asked(fake)[1]
    assert "R1 (" in sent and "hiring 40 staff" in sent and "Northwind" not in sent

    # Someone without the Research tick never gets the review made with the report.
    async with session_factory() as other:
        theirs = await start_review(other, "501", settings=ON, reports=False, made_by=None)
        mine = await start_review(other, "501", settings=ON, reports=True, made_by=None)
    assert theirs.reused and theirs.review.id == without.id
    assert mine.reused and mine.review.id == with_tick.id


async def test_a_review_left_running_by_a_restart_never_blocks_the_next(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    left = DealReview(hubspot_deal_id="501", status="reviewing", created_at=ago(minutes=10))
    session.add(left)
    await session.commit()
    left_id = left.id
    row = await review(session_factory, FakeClaude())
    assert row.status == "ready" and row.id != left_id
    session.expire_all()
    stuck = await session.get(DealReview, left_id)
    assert stuck is not None and (stuck.status, stuck.error) == ("failed", STUCK)


async def test_a_deal_our_copy_doesnt_have_is_refused_in_plain_words(
    session: AsyncSession,
) -> None:
    with pytest.raises(ReviewRefused) as refused:
        await start_review(session, "999", settings=ON, reports=False, made_by=None)
    assert refused.value.code == "deal_not_found"
    assert refused.value.detail.endswith("then open the deal again.")
