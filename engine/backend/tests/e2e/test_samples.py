"""The samples' one home (PLAN-V39 T2-1): `tests/e2e/samples.py`.

`fill` owns the order, runs in the caller's event loop with the caller's sessions, and takes the
demo Admin as a parameter. The fake backend and the demo site both call it. What each sample
holds is checked in `test_serve.py`.
"""

import inspect
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.calendar.tables import Connection
from apps.finance.tables import Claim
from apps.lead_finder.tables import Lead
from apps.ops.tables import Job
from core.auth import admin
from core.auth.models import User
from core.memory.embedder import Embedder
from tests.core.auth_world import FAST, GOOD
from tests.e2e import samples, serve

type Factory = async_sessionmaker[AsyncSession]
NOW = datetime.now(UTC)
# What the fake backend prints for its samples, in order: the first words of each line.
LINES = (
    "Added Sample Headcount: Signal Hire details",
    "Added 3 research reports for the Research tab",
    "Added 3 made-up deals for the Deals tab",
    "Added Sample Scaling Pty Ltd, Sample Steady Pty Ltd, Sample Unread Pty Ltd for the Growth",
    "Added the Dashboards' made-up numbers: 4 owners, 8 leads, 9 calls, 6 meetings and 15",
    "Added Ops' made-up jobs: 7 jobs and 4 variations.",
    "Connected the demo Admin's Outlook calendar",
    "Added 10 made-up claims for Jo Sample, Pat Sample and the demo Admin",
    "Added a made-up card statement",
    "Added the AI helpers' made-up rows",
    "The demo Admin's week in Calendar has",
    "Added Reporting's made-up notes",
    "Added the Strategy meeting's made-up week",
)
ADMIN_ONLY = (
    "Connected the demo Admin's Outlook calendar",
    "The demo Admin's week in Calendar has",
)
# The demo site's own (PLAN-V39 T2-2): the fake backend leaves this one out (`serve.add_samples`).
MADE_UP_COMPANIES = "Added 40 made-up HubSpot companies"


# --- The order -----------------------------------------------------------------------------------


def test_every_sample_comes_after_the_samples_it_needs() -> None:
    samples.check_order()
    names = [step.name for step in samples.STEPS]
    assert len(names) == len(set(names)) == 15
    assert names[-1] == "companies"  # last: its profiles cover every company in the copy
    # The demo Admin's own are the only ones left out without one.
    assert [step.name for step in samples.STEPS if step.admin] == [
        "admin",
        "calendar",
        "week_summary",
    ]


def test_an_order_that_breaks_a_need_is_refused() -> None:
    first, second, *rest = samples.STEPS
    assert second.needs == (first.name,)
    with pytest.raises(ValueError, match="research_reports must come after signalhire"):
        samples.check_order((second, first, *rest))
    with pytest.raises(ValueError, match="two samples are named signalhire"):
        samples.check_order((first, first))
    with pytest.raises(ValueError, match="must come after nowhere"):
        samples.check_order((replace(first, needs=("nowhere",)),))


async def test_only_takes_real_names_and_their_needs_too() -> None:
    with pytest.raises(ValueError, match="no sample is named nowhere"):
        await samples.fill(None, today=date.today(), now=NOW, only=("nowhere",))
    with pytest.raises(ValueError, match="research_reports needs signalhire too"):
        await samples.fill(None, today=date.today(), now=NOW, only=("research_reports",))


def test_the_fake_backend_and_its_perf_seed_fill_through_the_one_function(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The fake backend's start names its `--auth` account as the demo Admin, and nobody
    without it."""
    asked: list[tuple[str | None, object]] = []

    async def add_samples(admin_email: str | None = None, *, only: object = None) -> list[str]:
        asked.append((admin_email, only))
        return []

    async def said(*_: object) -> str:
        return "said"

    async def no_server(app: object) -> None:
        return None

    monkeypatch.setattr(serve, "use_e2e_database", lambda **_: None)
    monkeypatch.setattr(serve, "prepare_database", lambda *_: None)
    monkeypatch.setattr(serve, "load_hubspot", said)
    monkeypatch.setattr(serve, "make_demo_admin", said)
    monkeypatch.setattr(serve, "add_samples", add_samples)
    monkeypatch.setattr(serve, "build_app", lambda claude: "app")
    monkeypatch.setattr(serve, "serve", no_server)

    assert serve.main([]) == 0
    assert serve.main(["--auth"]) == 0

    assert asked == [(None, None), (serve.DEMO_EMAIL, None)]


async def test_keep_settings_reaches_the_two_samples_that_save_a_setting(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """PLAN-V39 T4-3. The Dashboards' sample saves the BD team's name and the Strategy
    meeting's switches two AI helpers on. A fill saves them unless it is told to keep the
    settings as they are, which only the demo site's reset does: the fake backend never says
    so, so it starts with them as it always did."""
    asked: dict[str, bool] = {}

    async def dashboards(session: object, now: datetime, *, own_settings: bool = True) -> str:
        asked["dashboards"] = own_settings
        return ""

    async def strategy(
        session: object, now: datetime, admin_email: str | None = None, *, own_settings: bool = True
    ) -> str:
        asked["strategy"] = own_settings
        return ""

    class Sessions:
        async def __aenter__(self) -> None:
            return None

        async def __aexit__(self, *_: object) -> None:
            return None

    monkeypatch.setattr(samples, "add_sample_dashboards", dashboards)
    monkeypatch.setattr(samples, "add_sample_strategy", strategy)
    for keep in (False, True):
        told = samples.Fill(
            sessions=Sessions,
            today=date.today(),
            now=NOW,
            admin_email=None,
            embedder=None,
            keep_settings=keep,
        )
        await samples._dashboards(told)
        await samples._strategy(told)
        assert asked == {"dashboards": not keep, "strategy": not keep}

    # Nobody who doesn't ask gets it: the shared fill and the fake backend's own call.
    assert inspect.signature(samples.fill).parameters["keep_settings"].default is False
    assert "keep_settings" not in inspect.getsource(serve.add_samples)
    assert samples.SAMPLE_SETTINGS == (
        "bd_team_name",
        "ai_strategy_question_enabled",
        "ai_strategy_news_enabled",
    )


# --- The fill, on the test database --------------------------------------------------------------


async def count(factory: Factory, table: type) -> int:
    async with factory() as db:
        return int(await db.scalar(select(func.count()).select_from(table)) or 0)


@pytest.mark.integration
async def test_the_fill_runs_in_the_callers_loop_and_says_the_same_lines(
    session_factory: Factory, embedder: Embedder
) -> None:
    """No demo Admin, as the fake backend without --auth: every sample but that person's own."""
    heard: list[str] = []

    said = await samples.fill(
        session_factory,
        today=date.today(),
        now=NOW,
        embedder=embedder,
        without=("companies",),  # as the fake backend asks
        say=heard.append,
    )

    wanted = [line for line in LINES if line not in ADMIN_ONLY]
    same = [line.startswith(start) for line, start in zip(said, wanted, strict=True)]
    assert same == [*[True] * 6, False, *[True] * 4], said  # the claims: Jo's and Pat's only
    assert said[6] == "Added 8 made-up claims for Jo Sample and Pat Sample (all fake)."
    assert heard == said  # each line was said as it came
    # The caller's sessions still work: the fill closed nothing.
    assert await count(session_factory, Lead) > 0
    assert await count(session_factory, Connection) == 0
    assert await count(session_factory, User) == 2  # Jo and Pat, the sample people


@pytest.mark.integration
async def test_the_demo_admin_is_a_parameter_and_gets_their_own_samples(
    session_factory: Factory, embedder: Embedder, server_env: Callable[..., None]
) -> None:
    server_env(**serve.CALENDAR_ENV)  # the made-up key that locks the made-up tokens
    async with session_factory() as db:
        person = await admin.create_admin(
            db,
            email="alex.sample@example.com",
            username="alexsample",
            name="Alex Sample",
            password=GOOD,
            now=NOW,
            hasher=FAST,
            role="platform_admin",
        )

    said = await samples.fill(
        session_factory,
        today=date.today(),
        now=NOW,
        admin_email="alex.sample@example.com",
        embedder=embedder,
    )

    wanted = (*LINES, MADE_UP_COMPANIES)  # with no `without`: every sample, as the demo asks
    same = [line.startswith(start) for line, start in zip(said, wanted, strict=True)]
    assert same == [True] * len(wanted), said
    async with session_factory() as db:
        me = await db.get(User, person.id)
        assert me is not None and me.hubspot_owner_id == samples.DEMO_OWNER  # Pat in HubSpot
        mine = await db.scalar(
            select(func.count()).select_from(Claim).where(Claim.person_id == person.id)
        )
        assert mine == len(samples.DEMO_CLAIMS)
        managed = await db.scalar(
            select(func.count()).select_from(Job).where(Job.manager_id == person.id)
        )
        assert managed == len(samples.OPS_DEMO_JOBS)
        calendar = await db.scalar(select(Connection).where(Connection.user_id == person.id))
        assert calendar is not None
        # Nobody was made for the fake backend's own account.
        assert await db.scalar(select(User.id).where(User.email == serve.DEMO_EMAIL)) is None
