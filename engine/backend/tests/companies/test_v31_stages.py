"""Each AI task says which step it is on (PLAN-V31 T2-2, choice 17). Made-up names only
(Northwind, Sample Logistics Pty Ltd, Jo Sample). The call prep tests reuse test_prep.py's company
and contact (`people_and_calls`).

`stage` counts the steps done, saved as each one starts, as call prep's always did:

- the deal review: reading the deal, checking HubSpot, writing the review (3);
- call prep: reading HubSpot, checking the web, writing the script (3);
- the pre-read: reading HubSpot, writing the summaries, ready for you to check (3);
- call notes: reading the note, sorting it (2).

Done when (T2-2): tests pass for each task's stages in order, and for a failed stage, which stays
where it failed, with the error words. Also here: the numbers for "what it's doing now" ("Reading
12 news items"), and the usual time from the search log while a task runs. Migration 0040 has its
own test, in test_v31_stages_table.py.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.deals import review
from apps.companies.deals.models import DealReview
from apps.companies.deals.review import (
    INCOMPLETE,
    STEP,
    ReviewContext,
    ReviewRunner,
    day_cap_words,
    review_out,
    start_review,
)
from apps.companies.deals.service import review_now
from apps.companies.meeting_form import MeetingFormRunner
from apps.companies.meeting_store import FORM_STEPS, form_stage
from apps.companies.note_store import notes_out
from apps.companies.notes import SORT_FAILED, NoteSorter
from apps.companies.prep import PrepRunner
from apps.companies.tables import Prep
from core.ai_work import StageCount
from core.api.deps import settings_dependency
from core.claude.client import Claude, ClaudeError, Reply, Thinking, WebTools
from core.config import Settings
from core.hubspot.models import HubSpotCompany
from core.memory.models import EMBEDDING_DIM, MemoryItem
from tests.companies.helpers import add, signed_in_as
from tests.companies.test_call_notes_api import NOT_REAL_KEY, log_call, notes_settings
from tests.companies.test_call_notes_api import a_company as a_call_company
from tests.companies.test_deal_review import ON, northwind
from tests.companies.test_meeting_form import FormClaude, Meetings, a_client, form_of, started
from tests.companies.test_notes import NOTE, a_note, sorter_for, the_note
from tests.companies.test_notes import FakeClaude as NoteClaude
from tests.companies.test_notes import a_company as a_notes_company
from tests.companies.test_prep import (
    NEWS_URL,
    PREPS,
    people_and_calls,
    prep_settings,
)
from tests.companies.test_prep import FakeClaude as PrepClaude
from tests.core.auth_world import World
from tests.core.test_v31_ai_tasks import logged
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import FakeClaude


class Watched:
    """A fake Claude that looks at the task each time it is asked, then lets the fake answer. What
    each look found is in `seen`, in order."""

    def __init__(self, inner: Claude, look: Callable[[], Awaitable[Any]]) -> None:
        self.inner = inner
        self.look = look
        self.seen: list[Any] = []

    async def ask[T: BaseModel](
        self,
        *,
        system: str,
        prompt: str,
        form: type[T],
        web: WebTools | None = None,
        model: str | None = None,
        effort: str | None = None,
        max_continues: int | None = None,
        max_tokens: int | None = None,
        thinking: Thinking | None = None,
    ) -> Reply[T]:
        self.seen.append(await self.look())
        return await self.inner.ask(
            system=system,
            prompt=prompt,
            form=form,
            web=web,
            model=model,
            effort=effort,
            max_continues=max_continues,
            max_tokens=max_tokens,
            thinking=thinking,
        )


async def add_logged(
    sessions: async_sessionmaker[AsyncSession], step: str, times: tuple[int, ...]
) -> None:
    """Timed requests of a step in the request log, from yesterday: its usual time."""
    async with sessions() as db:
        db.add_all([logged(step, ms) for ms in times])
        await db.commit()


# --- The deal review -----------------------------------------------------------------------------


async def the_review_stage(sessions: async_sessionmaker[AsyncSession]) -> int:
    """The one review's stage, as saved: what another request would read now."""
    async with sessions() as db:
        return (await db.scalars(select(DealReview.stage))).one()


async def run_review(
    sessions: async_sessionmaker[AsyncSession],
    claude: Claude,
    *,
    before: Callable[[uuid.UUID], Awaitable[None]] | None = None,
) -> DealReview:
    """Starts a review of the Northwind deal and runs it to the end, as the Deals tab does.
    `before` changes the saved review before it runs."""
    async with sessions() as db:
        begun = await start_review(db, "501", settings=ON, reports=False, made_by=None)
    assert begun.new and begun.review.stage == 0  # saved as it starts: reading the deal
    if before is not None:
        await before(begun.review.id)
    runner = ReviewRunner(sessions=sessions, claude=lambda: claude)
    await runner.run(begun.review.id, ReviewContext.of(ON, reports=False))
    async with sessions() as db:
        row = await db.get(DealReview, begun.review.id)
    assert row is not None
    return row


@pytest.mark.integration
async def test_a_deal_review_saves_each_step_as_it_starts(
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await northwind(session)
    seen: list[int] = []
    read_calls = review._calls

    async def calls_once_the_deal_is_read(db: AsyncSession, company_id: str) -> Any:
        seen.append(await the_review_stage(session_factory))
        return await read_calls(db, company_id)

    monkeypatch.setattr(review, "_calls", calls_once_the_deal_is_read)
    claude = Watched(FakeClaude(), lambda: the_review_stage(session_factory))
    row = await run_review(session_factory, claude)

    assert (row.status, row.stage, row.error) == ("ready", 3, None)
    # 0 at the start (run_review), 1 as HubSpot's calls are read, 2 while Claude writes it.
    assert seen + claude.seen == [1, 2]


@pytest.mark.integration
async def test_while_claude_writes_the_review_it_reads_the_calls_in_its_usual_time(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    session.add_all([logged(STEP, ms) for ms in (18_000, 20_000, 22_000, 25_000, 30_000)])
    await session.commit()
    answers: list[review.DealReviewOut] = []

    async def the_answer_now() -> None:
        async with session_factory() as db:
            row = (await db.scalars(select(DealReview))).one()
            answers.append(await review_now(db, row))

    row = await run_review(session_factory, Watched(FakeClaude(), the_answer_now))

    (writing,) = answers
    assert (writing.status, writing.stage) == ("reviewing", 2)
    assert writing.stage_count == StageCount(what="calls", count=2)  # "Reading 2 calls"
    assert writing.usual_seconds == 22  # the median of the last 30 days, in seconds
    done = review_out(row)
    assert (done.status, done.stage, done.stage_count, done.usual_seconds) == (
        "ready",
        3,
        None,
        None,
    )


@pytest.mark.integration
async def test_a_review_claude_cant_answer_stops_at_writing_with_its_words(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    row = await run_review(session_factory, FakeClaude(off_form=True))  # both tries miss
    assert (row.status, row.stage, row.error) == ("failed", 2, INCOMPLETE)
    out = review_out(row)
    assert (out.stage, out.error, out.stage_count, out.usual_seconds) == (2, INCOMPLETE, None, None)


@pytest.mark.integration
async def test_a_review_stopped_by_the_day_cap_stops_at_checking_hubspot(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)

    async def the_cap_is_spent(_: uuid.UUID) -> None:
        async with session_factory() as db:
            spent = logged(STEP, 9_000, days_ago=0)
            spent.cost_usd = ON.deal_review_cap_usd
            db.add(spent)
            await db.commit()

    claude = FakeClaude()
    row = await run_review(session_factory, claude, before=the_cap_is_spent)
    assert (row.status, row.stage) == ("failed", 1)
    assert row.error == day_cap_words(ON.deal_review_cap_usd)
    assert claude.requests == []  # nothing was asked


@pytest.mark.integration
async def test_a_review_whose_deal_is_gone_stops_at_reading_the_deal(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)

    async def the_deal_goes(review_id: uuid.UUID) -> None:
        async with session_factory() as db:
            await db.execute(
                update(DealReview)
                .where(DealReview.id == review_id)
                .values(hubspot_deal_id="999")  # HubSpot removed it from our copy
            )
            await db.commit()

    row = await run_review(session_factory, FakeClaude(), before=the_deal_goes)
    assert (row.status, row.stage) == ("failed", 0)
    assert row.error == review.DEAL_GONE


# --- Call prep -----------------------------------------------------------------------------------


@pytest.fixture
def prep_choices(world: World) -> Iterator[dict[str, Any]]:
    """The settings the prep routes see. A test changes them with `prep_choices.update(...)`."""
    chosen: dict[str, Any] = {}
    world.app.dependency_overrides[settings_dependency] = lambda: prep_settings(**chosen)
    yield chosen


def saved_news(company: str, count: int) -> list[MemoryItem]:
    """Pages an earlier search saved about the company: the news call prep reads."""
    return [
        MemoryItem(
            app="lead_finder",
            kind="source_note",
            subject=company,
            content=f"{company} news item {number}.",
            url=f"https://example.com/news/{number}",
            embedding=[0.0] * EMBEDDING_DIM,
            created_at=datetime.now(UTC) - timedelta(days=number + 1),
        )
        for number in range(count)
    ]


@dataclass
class PrepRun:
    started: dict[str, Any]  # the start's answer
    seen: list[dict[str, Any]]  # the prep's answer at each request to Claude
    done: dict[str, Any]  # its answer at the end


async def prep_of(world: World, fake: PrepClaude, **body: Any) -> PrepRun:
    """Mia asks for a prep of company 101's contact c1 (`people_and_calls`), and it runs to the
    end. At each request to Claude, the prep's own answer is read, as the page reads it every 2
    seconds."""
    async with signed_in_as(world, "mia", ["companies"]) as client:

        async def the_answer_now() -> dict[str, Any]:
            async with world.factory() as db:
                prep_id = (await db.scalars(select(Prep.id))).one()
            found: dict[str, Any] = (await client.get(f"{PREPS}/{prep_id}")).json()
            return found

        claude = Watched(fake, the_answer_now)
        runner = PrepRunner(sessions=world.factory, claude=lambda: claude, embedder=FakeEmbedder)
        world.app.state.prep_runner = runner
        response = await client.post(PREPS, json={"company_key": "101", "contact_id": "c1"})
        assert response.status_code in (200, 202), response.text
        await runner.wait()
        done = (await client.get(f"{PREPS}/{response.json()['id']}")).json()
    return PrepRun(response.json(), claude.seen, done)


@pytest.mark.integration
async def test_call_prep_saves_each_step_as_it_starts_with_its_news_and_usual_time(
    world: World, prep_choices: dict[str, Any]
) -> None:
    await people_and_calls(world)
    async with world.factory() as db:
        company = await db.get(HubSpotCompany, "101")
    assert company is not None
    await add(world, *saved_news(company.name, 2))
    await add(world, *(logged("prep:web", ms) for ms in (15_000, 18_000, 20_000, 24_000, 40_000)))
    fake = PrepClaude()
    fake.cut_offs = 1  # the web check comes back cut off: the second try writes the script

    run = await prep_of(world, fake)

    assert (run.started["status"], run.started["stage"]) == ("searching", 0)  # reading HubSpot
    checking, writing = run.seen
    assert (checking["status"], checking["stage"]) == ("searching", 1)  # checking the web
    assert (writing["status"], writing["stage"]) == ("searching", 2)  # writing the script
    for running in (checking, writing):
        assert running["stage_count"] == {"what": "news_items", "count": 2}
        assert running["usual_seconds"] == 20
    done = run.done
    assert (done["status"], done["stage"], done["stage_count"], done["usual_seconds"]) == (
        "ready",
        3,
        None,
        None,
    )


@pytest.mark.integration
async def test_call_prep_without_the_web_goes_straight_to_the_script(
    world: World, prep_choices: dict[str, Any]
) -> None:
    await people_and_calls(world)
    prep_choices.update(hubspot_names_to_claude_ok=False)  # no names: no web check
    run = await prep_of(world, PrepClaude())
    assert [(seen["stage"], seen["stage_count"]) for seen in run.seen] == [(2, None)]  # no news
    assert (run.done["status"], run.done["stage"]) == ("ready", 3)


@pytest.mark.integration
async def test_a_prep_stopped_by_its_cap_stops_at_the_web_check_with_its_words(
    world: World, prep_choices: dict[str, Any]
) -> None:
    await people_and_calls(world)
    prep_choices.update(prep_cap_usd=Decimal("0.10"))
    # The answer doesn't fit the form, and it already cost more than the cap: no second try.
    run = await prep_of(world, PrepClaude((None, "0.12", [NEWS_URL])))
    assert [seen["stage"] for seen in run.seen] == [1]
    done = run.done
    assert (done["status"], done["stage"], done["usual_seconds"]) == ("failed", 1, None)
    assert "US$0.10 cap" in done["error"]


# --- The pre-read --------------------------------------------------------------------------------


@dataclass
class Drafts:
    runner: MeetingFormRunner
    claude: FormClaude


@pytest.fixture
def drafts(world: World) -> Drafts:
    """Meetings on, made-up meetings, and a pre-read runner with a fake Claude."""
    world.app.dependency_overrides[settings_dependency] = lambda: notes_settings(
        meeting_forms_enabled=True
    )
    meetings = Meetings()
    world.app.state.meeting_source = meetings.source()
    claude = FormClaude()

    async def settings_now(_: AsyncSession) -> Settings:
        return Settings(_env_file=None, meeting_form_cap_usd=Decimal("0.10"))

    runner = MeetingFormRunner(
        sessions=world.factory,
        claude=lambda: claude,
        meetings=meetings.source(),
        settings=settings_now,
        clock=lambda: world.clock.now,
    )
    world.app.state.meeting_form_runner = runner
    return Drafts(runner, claude)


@pytest.mark.integration
async def test_a_pre_read_saves_each_step_as_it_starts_with_its_usual_time(
    world: World, drafts: Drafts
) -> None:
    await a_client(world)
    await add_logged(world.factory, "meetings:form", (9_000, 11_000, 12_000, 13_000, 14_000))
    drafts.claude.gate = asyncio.Event()
    async with signed_in_as(world, "mia", ["companies"]) as client:
        form = await started(client, meeting_id="9101")
        await asyncio.wait_for(drafts.claude.waiting.wait(), timeout=10)
        writing = await form_of(client, form)
        drafts.claude.gate.set()
        await drafts.runner.wait()
        ready = await form_of(client, form)
    assert (form["status"], form["stage"]) == ("drafting", 0)  # reading HubSpot
    assert (writing["status"], writing["stage"]) == ("drafting", 1)  # writing the summaries
    assert writing["facts"] and writing["usual_seconds"] == 12
    assert (ready["status"], ready["stage"], ready["usual_seconds"]) == ("draft", 3, None)


@pytest.mark.integration
async def test_a_failed_pre_read_stops_at_the_summaries_with_its_words(
    world: World, drafts: Drafts
) -> None:
    await a_client(world)
    drafts.claude.answers = [ClaudeError("Claude failed", "A made-up error.")]
    async with signed_in_as(world, "mia", ["companies"]) as client:
        form = await started(client, meeting_id="9101")
        await drafts.runner.wait()
        failed = await form_of(client, form)
    assert (failed["status"], failed["stage"], failed["usual_seconds"]) == ("failed", 1, None)
    assert failed["error"].startswith("The summaries weren't written: the AI service")


def test_a_pre_reads_stage_lines_up_with_what_the_website_read_before() -> None:
    assert form_stage("drafting", has_facts=False) == 0  # reading HubSpot
    assert form_stage("drafting", has_facts=True) == 1  # writing the summaries
    assert form_stage("failed", has_facts=False) == 0  # stopped at reading HubSpot
    assert form_stage("failed", has_facts=True) == 1  # stopped at writing the summaries
    assert form_stage("draft", has_facts=True) == FORM_STEPS == 3  # ready for you to check
    assert form_stage("sent", has_facts=True) == 3


# --- Call notes ----------------------------------------------------------------------------------


@pytest.mark.integration
async def test_a_call_note_saves_each_step_as_it_starts(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await a_notes_company(session_factory)
    await add_logged(session_factory, "notes:sort", (3_000, 4_000, 4_400, 5_000, 6_000))
    claude = NoteClaude()
    claude.gate = asyncio.Event()
    sorter = sorter_for(session_factory, claude)
    note_id = await a_note(session_factory, NOTE, stage=0)  # as a new note starts its sort
    sorter.start(note_id)
    await asyncio.wait_for(claude.waiting.wait(), timeout=10)
    sorting = await the_note(session_factory, note_id)
    async with session_factory() as db:
        (answer,) = await notes_out(db, [sorting])
    claude.gate.set()
    await sorter.wait()
    done = await the_note(session_factory, note_id)

    assert (sorting.status, sorting.stage) == ("sorting", 1)  # read: Claude sorts it
    assert (answer.stage, answer.usual_seconds) == (1, 4)
    assert (done.status, done.sorted_by, done.stage) == ("to_confirm", "ai", 2)
    async with session_factory() as db:
        (sorted_answer,) = await notes_out(db, [done])
    assert (sorted_answer.stage, sorted_answer.usual_seconds) == (2, None)


@pytest.mark.integration
async def test_a_failed_sort_stops_at_sorting_with_its_words(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await a_notes_company(session_factory)
    note_id = await a_note(session_factory, NOTE, stage=0)
    failing = NoteClaude(ClaudeError("Claude is busy", "A made-up error."))
    await sorter_for(session_factory, failing).run(note_id)
    note = await the_note(session_factory, note_id)
    assert (note.status, note.sorted_by, note.stage) == ("to_confirm", "person", 1)
    async with session_factory() as db:
        (answer,) = await notes_out(db, [note])
    assert (answer.stage, answer.unsure) == (1, SORT_FAILED)


@pytest.mark.integration
async def test_a_note_claude_never_sorts_has_no_stage(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await a_notes_company(session_factory)
    note_id = await a_note(session_factory, NOTE, stage=0)
    claude = NoteClaude()
    # The AI was switched off between the save and the sort: the rep sorts it, free.
    await sorter_for(session_factory, claude, call_notes_ai_enabled=False).run(note_id)
    note = await the_note(session_factory, note_id)
    assert (note.status, note.sorted_by, note.stage) == ("to_confirm", "person", None)
    assert claude.asked == []


@pytest.mark.integration
async def test_logging_a_call_starts_its_stage_only_when_claude_sorts_it(world: World) -> None:
    await a_call_company(world)
    chosen: dict[str, Any] = {}
    world.app.dependency_overrides[settings_dependency] = lambda: notes_settings(**chosen)
    claude = NoteClaude()
    claude.gate = asyncio.Event()

    async def ai_on(_: Any) -> Settings:
        return notes_settings(call_notes_ai_enabled=True, anthropic_api_key=NOT_REAL_KEY)

    sorter = NoteSorter(
        sessions=world.factory, claude=lambda: claude, settings=ai_on, clock=lambda: world.clock.now
    )
    world.app.state.note_sorter = sorter
    async with signed_in_as(world, "mia", ["companies"]) as client:
        by_hand = await log_call(client)  # the AI is off
        chosen.update(call_notes_ai_enabled=True, anthropic_api_key=NOT_REAL_KEY)
        saved = await log_call(client, contact_id="c202", outcome=None)
        claude.gate.set()
        await sorter.wait()
    assert (by_hand["status"], by_hand["stage"]) == ("to_confirm", None)
    assert (saved["status"], saved["stage"]) == ("sorting", 0)  # reading the note
