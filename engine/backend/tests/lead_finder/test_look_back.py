"""How far back an automatic run looks (PLAN-V29 T2-1, choice 11, TBC). On the test database, with
the stand-in run of `jobs_world` that waits at a gate: no Claude and no money.

What it proves (the plan's "Done when"):
- a city's first automatic run looks back 180 days, and the next one 30;
- a city with a finished automatic run in the last 60 days gets 30;
- a run a person starts keeps the choice they made.
And: what counts as a finished automatic run (a Find new leads run a schedule started that ended
done, for that place, in the last 60 days), a run of several places, and the caps, which don't
change. The rules' numbers and the words are in test_jobs.py, test_round.py and test_rules.py.
"""

import uuid
from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi import FastAPI

from apps.lead_finder.jobs import APP, MODE, automatic_params, look_back_days, start_discovery
from apps.lead_finder.rules import load_rules
from core.runs.manager import RunManager
from core.runs.models import Run
from core.schedules.jobs import JobContext
from core.schedules.models import Schedule
from tests.core.runs_fakes import wait_until_idle
from tests.lead_finder.conftest import MakeLeadFinderManager
from tests.lead_finder.jobs_world import (
    NOW,
    Factory,
    Gate,
    add_past_prices,
    the_schedule,
    waiting_kinds,
)
from tests.lead_finder.samples import FakeClaude

pytestmark = pytest.mark.integration

RULES = load_rules()
LOOK_BACK = RULES.criteria.automatic_look_back


@pytest.fixture
def gate() -> Gate:
    return Gate()


@pytest.fixture
def manager(make_lf_manager: MakeLeadFinderManager, gate: Gate) -> RunManager:
    return make_lf_manager(FakeClaude(), kinds=waiting_kinds(gate))


def context_for(manager: RunManager, schedule: Schedule) -> JobContext:
    app = FastAPI()
    app.state.run_manager = manager
    return JobContext(app, schedule.id, dict(schedule.settings), NOW)


async def a_run(
    factory: Factory,
    schedule_id: uuid.UUID | None,
    *,
    cities: tuple[str, ...] = ("Melbourne",),
    status: str = "done",
    mode: str = MODE,
    days_ago: int = 14,
) -> None:
    """A run that ended `days_ago` days before NOW, as the run engine saves one."""
    async with factory() as db:
        db.add(
            Run(
                app=APP,
                mode=mode,
                status=status,
                params={"cities": list(cities)},
                schedule_id=schedule_id,
                finished_at=NOW - timedelta(days=days_ago),
            )
        )
        await db.commit()


async def looks_back(factory: Factory, *places: str) -> int:
    async with factory() as db:
        return await look_back_days(db, list(places), NOW, RULES)


def test_the_rules_say_180_days_first_then_30_and_60_days_make_a_place_new_again() -> None:
    assert (LOOK_BACK.first_days, LOOK_BACK.then_days, LOOK_BACK.new_after_days) == (180, 30, 60)


# --- The plan's "Done when" ----------------------------------------------------------------------


async def test_a_citys_first_automatic_run_looks_back_180_days_and_the_next_one_30(
    session_factory: Factory, manager: RunManager, gate: Gate
) -> None:
    await add_past_prices(session_factory)
    schedule = await the_schedule(session_factory)  # Melbourne's, as the scheduler makes it
    context = context_for(manager, schedule)

    first = await manager.get_run(uuid.UUID((await start_discovery(context)).ref))
    assert first.params["since_days"] == 180  # no finished automatic run in Melbourne yet
    gate.release.set()
    await wait_until_idle(manager)
    assert (await manager.get_run(first.id)).status == "done"

    second = await manager.get_run(uuid.UUID((await start_discovery(context)).ref))
    await wait_until_idle(manager)
    assert second.params["since_days"] == 30  # Levi's "four weeks"
    assert second.params["cities"] == first.params["cities"] == ["Melbourne"]


@pytest.mark.parametrize(("days_ago", "days"), [(1, 30), (59, 30), (60, 30), (61, 180)])
async def test_a_city_with_a_finished_automatic_run_in_the_last_60_days_gets_30(
    session_factory: Factory, days_ago: int, days: int
) -> None:
    schedule = await the_schedule(session_factory)
    await a_run(session_factory, schedule.id, days_ago=days_ago)
    assert await looks_back(session_factory, "Melbourne") == days


async def test_a_run_a_person_starts_keeps_the_choice_they_made(
    session_factory: Factory, manager: RunManager, gate: Gate
) -> None:
    await add_past_prices(session_factory)
    gate.release.set()
    new_city = await manager.start(APP, MODE, {"cities": ["Perth"], "since_days": 7})
    await wait_until_idle(manager)
    schedule = await the_schedule(session_factory)
    await a_run(session_factory, schedule.id, cities=("Perth",), days_ago=3)
    seen_city = await manager.start(APP, MODE, {"cities": ["Perth"], "since_days": 180})
    await wait_until_idle(manager)
    by_default = await manager.start(APP, MODE, {"cities": ["Perth"]})
    await wait_until_idle(manager)

    assert (new_city.schedule_id, new_city.params["since_days"]) == (None, 7)
    assert seen_city.params["since_days"] == 180  # not 30: the automatic rule isn't theirs
    assert by_default.params["since_days"] == 90  # the Start page's first choice (PLAN-V21)


# --- What counts as a finished automatic run -----------------------------------------------------


@pytest.mark.parametrize(
    "run",
    [
        {"status": "failed"},
        {"status": "cancelled"},  # a person stopped it
        {"status": "interrupted"},  # cut off by a restart
        {"status": "running"},
        {"person": True},  # a run a person started
        {"cities": ("Perth",)},  # another place
        {"mode": "watchlist"},  # not a Find new leads run
    ],
    ids=["failed", "stopped", "cut off", "still going", "a person's", "another place", "watchlist"],
)
async def test_only_a_done_run_a_schedule_started_for_that_place_counts(
    session_factory: Factory, run: dict[str, Any]
) -> None:
    schedule = await the_schedule(session_factory)
    owner = None if run.get("person") else schedule.id
    await a_run(
        session_factory,
        owner,
        cities=run.get("cities", ("Melbourne",)),
        status=run.get("status", "done"),
        mode=run.get("mode", MODE),
    )
    assert await looks_back(session_factory, "Melbourne") == 180


async def test_a_run_of_several_places_looks_back_180_days_while_one_of_them_is_new(
    session_factory: Factory,
) -> None:
    schedule = await the_schedule(session_factory)
    await a_run(session_factory, schedule.id, cities=("Perth",))
    assert await looks_back(session_factory, "Perth", "Adelaide") == 180  # Adelaide is new
    await a_run(session_factory, schedule.id, cities=("Adelaide", "Sydney"))
    assert await looks_back(session_factory, "Perth", "Adelaide") == 30
    assert await looks_back(session_factory, "Australia") == 180  # the national search is its own


async def test_a_look_back_saved_with_a_schedule_no_longer_counts(
    session_factory: Factory, manager: RunManager
) -> None:
    """Before PLAN-V29 a schedule saved its look-back (`since_days: 30`). It is left out."""
    schedule = await the_schedule(session_factory, {"cities": ["Perth"], "since_days": 7})
    context = context_for(manager, schedule)
    assert (await automatic_params(manager, context))["since_days"] == 180
    await a_run(session_factory, schedule.id, cities=("Perth",))
    assert (await automatic_params(manager, context))["since_days"] == 30


# --- The caps -----------------------------------------------------------------------------------


async def test_a_six_month_run_keeps_the_automatic_runs_caps(
    session_factory: Factory, manager: RunManager
) -> None:
    """The caps don't follow the look-back: an automatic run's limits in Settings (US$150 and 100
    companies), lowered by the round's budget when less is left (`within_round_budget`)."""
    await add_past_prices(session_factory)
    schedule = await the_schedule(session_factory)
    first = await manager.get_run(
        uuid.UUID((await start_discovery(context_for(manager, schedule))).ref)
    )
    assert first.params["since_days"] == 180
    assert (first.caps.run_cap_usd, first.caps.max_companies) == (Decimal("150.00"), 100)
