"""What the Research tests share (PLAN-V29 T3-1 and T3-2), on the test database.

- `real_engine`: the run engine as the backend builds it (`lifecycle.build`), so its watchers are
  the projects' own, with a fake Claude, a memory model that needs no download, and checkpoints
  kept in memory. It researches for real, for free.
- `FakeRuns`: the run engine's start and estimate. A start is kept, and saves a queued run of its
  own (with its Idempotency-Key, as the real one does), gives back a run a test made, or raises
  the run engine's own refusal a test gives (`refuse`).
- `person` (an account and its sign-in context), `a_report` (a row, not saved), `ended_run` (a run
  that is over, with its events and its lead) and `no_env` (settings with no .env file).

Made-up names only (Northwind, Sample Logistics Pty Ltd, Jo Sample).
"""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest

from apps.companies.research.keys import Company, city_key, name_key
from apps.companies.research.models import ResearchReport
from apps.lead_finder.params import CompanyParams
from core.api.errors import Problem
from core.auth import admin
from core.auth.models import UserSession
from core.auth.sessions import AuthContext
from core.config import Settings
from core.runs import lifecycle
from core.runs.manager import RunManager
from core.runs.models import Run, RunEvent
from core.runs.schemas import RunCreate, RunEstimate, RunOut
from core.runs.validation import parse_params
from tests.companies.helpers import add
from tests.core.auth_world import FAST, GOOD, World
from tests.core.conftest import MemorySource
from tests.core.runs_fakes import run_row
from tests.lead_finder.factories import FakeEmbedder, make_lead
from tests.lead_finder.samples import FakeClaude

RUN_DAY = "2026-10-26"  # the samples' dates sit inside the last 30 days of it
NOW = datetime(2026, 11, 20, 1, tzinfo=UTC)
STAFF_RESEARCH = ["companies.companies", "companies.research"]  # no Lead Finder tick


def no_env(**values: Any) -> Settings:
    """The design's defaults, with no .env file (so a developer's own values never leak in)."""
    return Settings(_env_file=None, **values)


@asynccontextmanager
async def real_engine(world: World, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[RunManager]:
    """The run engine as the backend builds it, on `world.app` (see the module text)."""
    monkeypatch.setattr(lifecycle, "get_embedder", FakeEmbedder)
    claude = FakeClaude()

    async def settings() -> Settings:
        return no_env()

    manager = lifecycle.build(
        world.app,
        session_factory=world.factory,
        claude_provider=lambda: claude,
        settings_provider=settings,
        checkpointer_source=MemorySource(),
    )
    world.app.state.run_manager = manager
    try:
        yield manager
    finally:
        await manager.shutdown()


class FakeRuns:
    """The run engine's start and estimate (see the module text)."""

    def __init__(
        self,
        world: World | None = None,
        run: RunOut | None = None,
        *,
        check: bool = False,
        cost: Decimal | None = None,
        refuse: Problem | None = None,
    ) -> None:
        self.world = world
        self.run = run
        self.check = check  # check the params as the real one does (422 with the fields)
        self.cost = cost  # what one research costs, for the question; None: no estimate
        self.refuse = refuse  # the run engine's refusal of every start, like the run limit's 409
        self.started: list[tuple[str, str, dict[str, Any], str | None]] = []

    async def start(
        self,
        app: str,
        mode: str,
        params: dict[str, Any],
        idempotency_key: str | None = None,
    ) -> RunOut:
        if self.check:
            parse_params(CompanyParams, params)
        if self.refuse is not None:
            raise self.refuse
        self.started.append((app, mode, params, idempotency_key))
        if self.run is not None:
            return self.run
        assert self.world is not None, "this test starts nothing"
        row = Run(app=app, mode=mode, params=params, idempotency_key=idempotency_key)
        await add(self.world, row)
        return RunOut.model_validate(await run_row(self.world.factory, row.id))

    async def estimate(self, body: RunCreate, *, scheduled: bool = False) -> RunEstimate:
        if self.cost is None:
            return RunEstimate(valid=False)
        return RunEstimate(valid=True, cost_usd_low=self.cost)


async def person(world: World, login: str, role: str, features: list[str]) -> AuthContext:
    """An account that signs in with `login` and the shared password, and its context."""
    async with world.factory() as db:
        made = await admin.create_person(
            db,
            email=f"{login}@example.test",
            username=login,
            name=login.title(),
            role=role,
            features=features,
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )
    return AuthContext(user=made, session=UserSession(user_id=made.id))


def a_report(
    company: Company,
    *,
    status: str = "done",
    finished: datetime | None = NOW,
    score: int = 70,
    made_by: uuid.UUID | None = None,
    run_id: uuid.UUID | None = None,
    report: dict[str, Any] | None = None,
) -> ResearchReport:
    """A report row of the company, not saved."""
    return ResearchReport(
        company_key=company.key,
        company_name=company.name,
        city=company.city,
        domain=company.domain,
        hubspot_id=company.hubspot_id,
        name_key=name_key(company.name),
        city_key=city_key(company.city),
        status=status,
        style="standard",
        score=score,
        report=(report or {"score": score}) if status == "done" else None,
        error="It stopped. Try again." if status == "failed" else None,
        finished_at=None if status == "running" else finished,
        created_at=(finished or NOW) - timedelta(minutes=5),
        made_by=made_by,
        run_id=run_id,
    )


def done_event(lead_id: uuid.UUID, name: str = "Northwind") -> tuple[str, dict[str, Any]]:
    """A run's `company_done` for this lead."""
    data = {"name": name, "lead_id": str(lead_id), "result": "pass", "score": 70}
    return "company_done", {**data, "cost_usd": "0.41", "hubspot_status": "new"}


async def ended_run(
    world: World,
    *,
    status: str,
    events: list[tuple[str, dict[str, Any]]],
    lead_id: uuid.UUID | None = None,
    lead: dict[str, Any] | None = None,
) -> RunOut:
    """A run of one company that is over (or interrupted), with its events, and the lead it made
    when `lead_id` is given: Northwind on northwind.com.au, with any `lead` changes (`company`,
    `domain`, `card` ...)."""
    run = Run(
        app="lead_finder",
        mode="company",
        status=status,
        cost_usd=Decimal("0.412000"),
        finished_at=NOW,
    )
    await add(world, run)
    rows: list[Any] = [
        RunEvent(run_id=run.id, seq=number, type=kind, data=data)
        for number, (kind, data) in enumerate(events, start=1)
    ]
    if lead_id is not None:
        values: dict[str, Any] = {"domain": "northwind.com.au", **(lead or {})}
        name = values.pop("company", "Northwind")
        rows.append(make_lead(name, id=lead_id, run_id=run.id, **values))
    await add(world, *rows)
    return RunOut.model_validate(await run_row(world.factory, run.id))
