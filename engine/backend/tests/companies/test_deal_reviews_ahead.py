"""Deal reviews made ahead each morning (PLAN-V31 T1-4, choice 10), on the test database with the
fake Claude (`tests/lead_finder/samples.py`), which records every request.

Done when:
- only open deals with a stale review are reviewed, the most recently changed first;
- the job stops at its own cap, apart from the cap for the reviews people start;
- it writes up to 3 reviews at once, and 3 at once when Claude's Jobs lane allows (PLAN-V40
  T5-2): `test_the_morning_job_runs_3_at_once_when_the_jobs_lane_allows`;
- a deal opened after the job shows the saved review at once, and no new review starts;
- the job is off by default.

Also: search ahead takes each person's My accounts picks, after open deals and good leads.

Made-up names only (Northwind, Sample Logistics Pty Ltd, Jo Sample).
"""

import asyncio
import contextlib
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

import pytest
from fastapi import FastAPI
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.accounts.models import AccountPick
from apps.companies.deals.ahead import (
    DEAL_REVIEWS_AHEAD,
    STOP_CAP,
    review_ahead,
    stale_before,
    start_deal_reviews_ahead,
)
from apps.companies.deals.models import DealReview
from apps.companies.deals.review import (
    AHEAD_NOTE,
    STEP,
    ReviewRunner,
    spent_today,
    start_review,
)
from apps.companies.jobs import JOBS, pick_targets
from core import work
from core.api.deps import settings_dependency
from core.claude.client import Reply, Thinking, WebTools
from core.claude.limiter import ClaudeLanes
from core.config import Settings
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotOwner,
)
from core.prefs.models import Setting
from core.schedules.jobs import JobContext, JobSkipped
from core.schedules.models import Schedule
from core.schedules.service import ensure_defaults
from core.searches.models import SearchLog
from tests.companies.helpers import API, a_small_copy, add
from tests.companies.test_today import signed_in
from tests.core.auth_world import World, all_rows
from tests.lead_finder.samples import FakeClaude

pytestmark = pytest.mark.integration
ON = Settings(_env_file=None, deal_review_enabled=True)
DEALS = f"{API}/deals"
SUNDAY = datetime(2026, 11, 7, 19, 15, tzinfo=UTC)  # 6:15 am Sunday 8 Nov in Melbourne
MONDAY = datetime(2026, 11, 8, 19, 15, tzinfo=UTC)  # 6:15 am Monday 9 Nov in Melbourne


def ago(**since: float) -> datetime:
    return datetime.now(UTC) - timedelta(**since)


def a_deal(deal_id: str, *, changed: datetime, closed: bool = False) -> HubSpotDeal:
    """A deal at Northwind, last changed in HubSpot at `changed` (`hubspot_updated_at`)."""
    return HubSpotDeal(
        hubspot_deal_id=deal_id,
        hubspot_company_id="101",
        name=f"Northwind - Floor {deal_id}",
        pipeline="Sales Pipeline",
        pipeline_id="default",
        stage="Ordered - Contract Signed" if closed else "Qualified Deal",
        stage_id="closedwon" if closed else "presentationscheduled",
        owner="Jo Sample",
        owner_id="o1",
        hubspot_updated_at=changed,
        source="api",
    )


def saved(deal_id: str, made: datetime, *, report: bool = False) -> DealReview:
    """A ready review: made without a research report, as everyone may see, or with one."""
    return DealReview(
        hubspot_deal_id=deal_id,
        status="ready",
        review={},
        report_used=report,
        created_at=made,
        finished_at=made,
    )


async def northwind(session: AsyncSession, *deals: HubSpotDeal) -> None:
    """Northwind and its deals, owned by Jo Sample, in a pipeline with an open and a closed
    stage."""
    session.add(HubSpotCompany(hubspot_id="101", name="Northwind", source="api"))
    session.add(HubSpotOwner(owner_id="o1", name="Jo Sample"))
    session.add_all(
        HubSpotDealStage(
            pipeline_id="default",
            stage_id=stage_id,
            pipeline="Sales Pipeline",
            label=label,
            closed=closed,
        )
        for stage_id, label, closed in (
            ("presentationscheduled", "Qualified Deal", False),
            ("closedwon", "Ordered - Contract Signed", True),
        )
    )
    await session.flush()
    session.add_all(deals)
    await session.commit()


def an_app(sessions: async_sessionmaker[AsyncSession], fake: FakeClaude) -> FastAPI:
    """What the job uses of the app: the database and the Deals tab's review runner."""
    app = FastAPI()
    app.state.session_factory = sessions
    app.state.deal_review_runner = ReviewRunner(sessions=sessions, claude=lambda: fake)
    return app


async def reviews_since(session: AsyncSession, start: datetime) -> list[DealReview]:
    """The reviews made since `start`, in the order they were started."""
    session.expire_all()
    rows = await session.scalars(
        select(DealReview).where(DealReview.created_at >= start).order_by(DealReview.created_at)
    )
    return list(rows)


def asked(fake: FakeClaude) -> int:
    """How many deal review requests Claude got."""
    return len([call for call in fake.requests if call.step == STEP])


async def spend(session: AsyncSession, usd: str, *, at: datetime, note: str | None = None) -> None:
    """A deal review's request in the search log: a person's, or the morning job's (its note)."""
    session.add(
        SearchLog(
            app="companies",
            step=STEP,
            model="claude-sonnet-5-5",
            cost_usd=Decimal(usd),
            answer_ok=True,
            note=note,
            created_at=at,
        )
    )
    await session.commit()


@dataclass
class Watched(FakeClaude):
    """The fake Claude, counting the requests in flight (`most`). Each request waits until
    `wanted` are in flight, or a second has passed, then a moment more, so a review over the limit
    would be counted too. `meanwhile` runs once, at the first request: what a person does while
    the job works."""

    wanted: int = 1
    meanwhile: Callable[[], Awaitable[None]] | None = None
    in_flight: int = 0
    most: int = 0
    full: asyncio.Event = field(default_factory=asyncio.Event)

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
        if self.meanwhile is not None:
            meanwhile, self.meanwhile = self.meanwhile, None
            await meanwhile()
        self.in_flight += 1
        self.most = max(self.most, self.in_flight)
        if self.in_flight >= self.wanted:
            self.full.set()
        try:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self.full.wait(), timeout=1)
            await asyncio.sleep(0.05)
            return await super().ask(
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
        finally:
            self.in_flight -= 1


# --- Which deals, and in what order --------------------------------------------------------------


async def test_only_open_deals_with_a_stale_review_are_reviewed_newest_change_first(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    now = datetime.now(UTC)
    edge = stale_before(ON, now)  # 7 days before midnight tonight in Melbourne
    await northwind(
        session,
        a_deal("601", changed=ago(hours=1)),  # no review yet
        a_deal("602", changed=ago(days=1)),  # changed since its review
        a_deal("603", changed=ago(days=10)),  # its review runs out before midnight tonight
        a_deal("604", changed=ago(days=10)),  # its review still shows tonight: fresh
        a_deal("605", changed=ago(hours=2), closed=True),  # closed: never
        a_deal("606", changed=ago(days=3)),  # only a review made with a research report
        a_deal("607", changed=ago(days=3)),  # reviewed since its last change: fresh
    )
    session.add_all(
        [
            saved("602", ago(days=2)),
            saved("603", edge - timedelta(hours=1)),
            saved("604", edge + timedelta(hours=1)),
            saved("606", ago(days=1), report=True),
            saved("607", ago(days=1)),
        ]
    )
    await session.commit()
    fake = FakeClaude()
    start = ago(minutes=1)

    morning = await review_ahead(an_app(session_factory, fake), ON, now)

    assert (morning.reviewed, morning.failed, morning.skipped, morning.stopped) == (4, 0, 0, None)
    made = await reviews_since(session, start)
    assert [row.hubspot_deal_id for row in made] == ["601", "602", "606", "603"]
    assert all(row.status == "ready" and not row.report_used for row in made)
    assert all(row.made_by is None for row in made)  # nobody behind them
    assert asked(fake) == 4
    logged = (await session.scalars(select(SearchLog).where(SearchLog.step == STEP))).all()
    assert [entry.note for entry in logged] == [AHEAD_NOTE] * 4
    # Its own day cap counts them; the cap for the reviews people start never does.
    assert await spent_today(session, now, ahead=True) == Decimal("0.08")
    assert await spent_today(session, now) == Decimal(0)


async def test_a_deal_someone_reviews_while_the_job_runs_is_not_reviewed_twice(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(
        session, a_deal("601", changed=ago(hours=1)), a_deal("602", changed=ago(days=1))
    )

    async def someone_opens_602() -> None:
        async with session_factory() as other:
            other.add(saved("602", datetime.now(UTC)))
            await other.commit()

    fake = Watched(meanwhile=someone_opens_602)  # while 601's review is written
    settings = Settings(_env_file=None, deal_review_enabled=True, deal_reviews_ahead_at_once=1)

    morning = await review_ahead(an_app(session_factory, fake), settings)

    assert (morning.reviewed, morning.skipped) == (1, 1)
    assert asked(fake) == 1  # only 601's


# --- Its own cap -------------------------------------------------------------------------------


async def test_the_job_stops_at_its_own_cap_apart_from_the_peoples_cap(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session, *(a_deal(f"61{n}", changed=ago(hours=n + 1)) for n in range(5)))
    now = datetime.now(UTC)
    await spend(session, "4.99", at=now)  # the reviews people started: near their US$5 cap
    fake = FakeClaude(review_cost=Decimal("0.30"))
    app = an_app(session_factory, fake)
    settings = Settings(
        _env_file=None,
        deal_review_enabled=True,
        deal_reviews_ahead_cap_usd=Decimal("1"),
        deal_reviews_ahead_at_once=1,
    )
    start = ago(minutes=1)

    morning = await review_ahead(app, settings, now)

    # US$0.30, 0.60, then 0.90 spent: a fourth, at about US$0.30, would pass the US$1 cap.
    assert (morning.reviewed, morning.spent_usd, morning.stopped) == (3, Decimal("0.9"), STOP_CAP)
    made = await reviews_since(session, start)
    assert [row.hubspot_deal_id for row in made] == ["610", "611", "612"]
    assert await spent_today(session, now, ahead=True) == Decimal("0.9")
    assert await spent_today(session, now) == Decimal("4.99")  # the people's: untouched

    # Started again the same day, it stops before a review.
    again = await review_ahead(app, settings, now)
    assert (again.reviewed, again.stopped, asked(fake)) == (0, STOP_CAP, 3)

    # A person may still start one: the cap for the reviews people start has US$0.01 left.
    async with session_factory() as other:
        mine = await start_review(other, "613", settings=settings, reports=False, made_by=None)
    assert mine.new


async def test_on_time_it_skips_once_its_cap_is_spent(world: World) -> None:
    async with world.factory() as db:
        db.add(Setting(key="deal_review_enabled", value=True))
        await spend(db, "5.00", at=MONDAY, note=AHEAD_NOTE)
    context = JobContext(app=world.app, schedule_id=uuid.uuid4(), settings={}, now=MONDAY)
    with pytest.raises(JobSkipped, match="already spent their cap"):
        await start_deal_reviews_ahead(context)


# --- Up to 3 at once -----------------------------------------------------------------------------


@pytest.mark.parametrize("at_once", [3, 1])
async def test_it_writes_up_to_3_reviews_at_once(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession, at_once: int
) -> None:
    await northwind(session, *(a_deal(f"62{n}", changed=ago(hours=n + 1)) for n in range(5)))
    fake = Watched(wanted=at_once)
    settings = Settings(
        _env_file=None, deal_review_enabled=True, deal_reviews_ahead_at_once=at_once
    )

    morning = await review_ahead(an_app(session_factory, fake), settings)

    assert (morning.reviewed, fake.most) == (5, at_once)


@dataclass
class Laned(Watched):
    """`Watched`, where each request first takes a place in Claude's real lanes, as the client
    does (`AnthropicClaude.ask`), in the lane of the work that asks."""

    lanes: ClaudeLanes = field(default_factory=ClaudeLanes)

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
        async with self.lanes.acquire():
            return await super().ask(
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


@pytest.mark.parametrize(("jobs_lane", "most"), [(3, 3), (1, 1)])
async def test_the_morning_job_runs_3_at_once_when_the_jobs_lane_allows(
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
    jobs_lane: int,
    most: int,
) -> None:
    """PLAN-V40 T5-2 (choice 27): 3 at once with the Jobs lane at 3 (M3, on Al-khair's word), and
    1 at a time with today's 1. The People lane is apart, so a person never waits for them
    (`tests/core/test_claude_lanes.py`)."""
    await northwind(session, *(a_deal(f"63{n}", changed=ago(hours=n + 1)) for n in range(5)))
    fake = Laned(wanted=most, lanes=ClaudeLanes(jobs=jobs_lane))
    settings = Settings(_env_file=None, deal_review_enabled=True)  # 3 at once, the default

    with work.doing(work.Work(lane="jobs")):  # as the scheduler starts it
        morning = await review_ahead(an_app(session_factory, fake), settings)

    assert settings.deal_reviews_ahead_at_once == 3
    assert (morning.reviewed, fake.most) == (5, most)


# --- The deal page shows it at once --------------------------------------------------------------


async def test_a_deal_opened_after_the_job_shows_its_review_at_once(world: World) -> None:
    async with world.factory() as db:
        await northwind(db, a_deal("631", changed=ago(hours=1)))
    world.app.dependency_overrides[settings_dependency] = lambda: Settings(
        _env_file=None, auth_required=True, anthropic_api_key=None, deal_review_enabled=True
    )
    fake = FakeClaude()
    world.app.state.deal_review_runner = ReviewRunner(sessions=world.factory, claude=lambda: fake)

    assert (await review_ahead(world.app, ON)).reviewed == 1
    [made] = await all_rows(world, DealReview)

    # Jo has the Deals tick, not the Research tick.
    async with signed_in(world, "jo.sample", owner="o1", features=("companies.deals",)) as (
        client,
        _,
    ):
        page = await client.get(f"{DEALS}/631")
        opened = await client.post(f"{DEALS}/631/review", json={})
    assert page.status_code == 200, page.text
    shown = page.json()["review"]
    assert (shown["id"], shown["status"]) == (str(made.id), "ready")
    assert shown["review"]["this_week"] is not None
    assert opened.status_code == 200, opened.text
    assert (opened.json()["id"], opened.json()["reused"]) == (str(made.id), True)
    assert asked(fake) == 1  # no new review started
    assert len(await all_rows(world, DealReview)) == 1


# --- Off by default ------------------------------------------------------------------------------


async def test_the_job_is_off_by_default_and_runs_at_6_15_on_weekdays(world: World) -> None:
    assert DEAL_REVIEWS_AHEAD == "companies.deal_reviews_ahead"
    [spec] = [job for job in JOBS if job.key == DEAL_REVIEWS_AHEAD]
    assert spec.default is not None and spec.default.enabled is False
    cadence = spec.default.cadence
    assert (cadence.every, cadence.unit, cadence.at) == (1, "days", time(6, 15))
    fresh = Settings(_env_file=None)
    # US$5 a day and 3 at once to start (TBC, A3)
    assert (fresh.deal_reviews_ahead_cap_usd, fresh.deal_reviews_ahead_at_once) == (Decimal(5), 3)

    async with world.factory() as db:
        await ensure_defaults(db, JOBS, MONDAY)
        made = await db.scalar(select(Schedule).where(Schedule.job == DEAL_REVIEWS_AHEAD))
    assert made is not None
    assert (made.enabled, made.next_run_at, made.at_time) == (False, None, time(6, 15))

    sunday = JobContext(app=world.app, schedule_id=made.id, settings={}, now=SUNDAY)
    with pytest.raises(JobSkipped, match="weekend"):
        await start_deal_reviews_ahead(sunday)
    monday = JobContext(app=world.app, schedule_id=made.id, settings={}, now=MONDAY)
    with pytest.raises(JobSkipped, match="switched off"):
        await start_deal_reviews_ahead(monday)  # deal reviews are off by default too


# --- Search ahead takes My accounts' picks -------------------------------------------------------


def pick(owner_id: str, hubspot_id: str, rank: int, month: date = date(2026, 11, 1)) -> AccountPick:
    return AccountPick(
        month=month,
        owner_id=owner_id,
        hubspot_id=hubspot_id,
        company_name="Its name at the scan",
        rank=rank,
        score=90 - rank,
    )


def called(call_id: str, company_id: str, contact_id: str, days_ago: int) -> HubSpotCall:
    return HubSpotCall(
        hubspot_id=call_id,
        hubspot_company_id=company_id,
        hubspot_contact_id=contact_id,
        called_at=ago(days=days_ago),
    )


async def test_search_ahead_takes_my_accounts_picks_after_open_deals_and_good_leads(
    world: World,
) -> None:
    await a_small_copy(world)  # an open deal at ABC Logistics, and Delta Freight, a good lead
    await add(
        world,
        HubSpotCompany(hubspot_id="105", name="Sample Logistics Pty Ltd", source="api"),
        HubSpotContact(hubspot_id="c1", hubspot_company_id="101", name="Jo Sample"),
        HubSpotContact(hubspot_id="c2", hubspot_company_id="101", name="Lee Sample"),
        HubSpotContact(hubspot_id="c3", hubspot_company_id="103", name="Mia Sample"),
    )
    await add(
        world,
        called("k1", "101", "c1", days_ago=20),
        called("k2", "101", "c2", days_ago=2),
        called("k3", "103", "c3", days_ago=5),
        pick("o1", "103", 1),
        pick("o1", "101", 2),  # has an open deal: already first
        pick("o1", "999", 3),  # no longer in our copy: left out
        pick("o2", "104", 1),
        pick("o2", "103", 2),  # o1's first pick too: once
        pick("o1", "102", 1, month=date(2026, 10, 1)),  # o1's older list: not read
        pick("o3", "105", 1, month=date(2026, 10, 1)),  # o3's newest list
    )
    apps = getattr(world.app.state, "apps", [])
    hooks = [spec.company_leads for spec in apps if spec.company_leads]
    async with world.factory() as db:
        targets = await pick_targets(db, hooks)
        first_four = await pick_targets(db, hooks, limit=4)

    assert [(target.company_name, target.lead_only) for target in targets] == [
        ("ABC Logistics", False),  # the open deal
        ("Delta Freight", True),  # the good lead
        ("Zed Mining", False),  # then every person's first pick, in our copy's names
        ("Nimbus Software", False),
        ("Sample Logistics Pty Ltd", False),
    ]
    contacts = {target.company_name: target.contact_id for target in targets}
    assert contacts["ABC Logistics"] == "c2"  # the person on its last logged call
    assert (contacts["Zed Mining"], contacts["Nimbus Software"]) == ("c3", None)
    # Its cap stays: the picks only fill what is left.
    assert [target.company_name for target in first_four] == [
        "ABC Logistics",
        "Delta Freight",
        "Zed Mining",
        "Nimbus Software",
    ]
