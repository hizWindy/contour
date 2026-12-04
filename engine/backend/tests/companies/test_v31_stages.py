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

import uuid
from collections.abc import Awaitable, Callable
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
from core.ai_work import StageCount
from core.claude.client import Claude, Reply, Thinking, WebTools
from tests.companies.test_deal_review import ON, northwind
from tests.core.test_v31_ai_tasks import logged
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
