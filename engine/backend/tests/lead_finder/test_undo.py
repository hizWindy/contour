"""Undo, right after the change, by the person who made it (PLAN-V34 T1-6).

An Undo is the toast's, never a late Restore. Only the person who made the change, or an Admin,
may undo it, and only within 10 minutes (`UNDO_WINDOW`). Anyone else gets 403 `admin_only`, and a
late Undo 409 `undo_too_late`. Nothing changes then.

- The rule (fast): who may, and until when, with sign-in on and off.
- The service (integration, sign-in off): a late Undo changes nothing, for a lead's Delete, a run's
  Delete and a Reset, and one right on time works. A lead's Undo leaves a lead its run's Delete
  moved, so the run stays the one thing to bring back.
- Over HTTP (integration, sign-in on): the review's case. An admin deletes a lead and a run. A
  Staff user gets 403 from both Undos, as from both Restores. After 10 minutes the admin's own
  Undo is too late, and Restore still works. A Staff user undoes their own Delete in time; another
  Staff user can't undo someone else's Reset, and its maker can't once the time is up.

Made-up names only: Northwind Advisory, Sample Logistics Pty Ltd, Jo Sample. No Claude.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any, cast

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder import recycle
from apps.lead_finder import reset as resets
from apps.lead_finder.recycle import DELETE_LATER
from apps.lead_finder.reset import RESET_LATER, UNDO_WINDOW, check_undo
from apps.lead_finder.schemas import LeadsRestored, ResetBack, RunsRestored
from apps.lead_finder.tables import Lead
from core.api.errors import Problem
from core.auth import admin
from core.auth.sessions import AuthContext
from core.memory.embedder import get_embedder
from core.runs.models import Run
from tests.core.auth_world import FAST, GOOD, World, build_world, make_platform_admin, sign_in
from tests.lead_finder.factories import FakeEmbedder, add_all, make_lead, make_run

db = pytest.mark.integration
LF = "/api/v1/lead-finder"
NOW = datetime(2026, 12, 6, 9, 0, tzinfo=UTC)
ON_TIME, LATE = NOW + UNDO_WINDOW, NOW + UNDO_WINDOW + timedelta(seconds=1)
MAKER, SOMEONE = uuid.uuid4(), uuid.uuid4()
NOT_YOURS = "Only the person who deleted this, or an Admin, can undo it."
TOO_LATE = "Too late to undo. An Admin can restore it."
RESET_TOO_LATE = "Too late to undo. Restore the run from its page instead."
ELEVEN = timedelta(minutes=11)


# --- The rule (fast) ----------------------------------------------------------------------------


def signed_in(role: str, user_id: uuid.UUID = MAKER) -> AuthContext:
    return cast(AuthContext, SimpleNamespace(user=SimpleNamespace(id=user_id, role=role)))


def allowed(who: AuthContext | None, makers: Sequence[uuid.UUID | None], now: datetime) -> None:
    check_undo(who, makers, NOW, now, did="deleted", later=DELETE_LATER)


def refused(
    who: AuthContext | None, makers: Sequence[uuid.UUID | None], now: datetime
) -> tuple[int, str | None, str, str | None]:
    with pytest.raises(Problem) as caught:
        allowed(who, makers, now)
    problem = caught.value
    return problem.status, problem.code, problem.title, problem.detail


def test_only_the_maker_or_an_admin_may_undo_and_only_within_10_minutes() -> None:
    assert timedelta(minutes=10) == UNDO_WINDOW  # TBC with Al-khair
    # In time: the maker; an Admin or the Platform admin for anyone's change; anyone with sign-in
    # off; and anyone when nothing would come back
    allowed(signed_in("staff"), [MAKER, MAKER], ON_TIME)
    for role in ("admin", "platform_admin"):
        allowed(signed_in(role, SOMEONE), [MAKER, None], ON_TIME)
    allowed(None, [MAKER, None], ON_TIME)
    allowed(signed_in("staff", SOMEONE), [], ON_TIME)

    # Someone else's change, or one made while sign-in was off: Admins only, even in time
    for makers in ([SOMEONE], [MAKER, SOMEONE], [None]):
        assert refused(signed_in("staff"), makers, NOW) == (
            403,
            "admin_only",
            "Admins only",
            NOT_YOURS,
        )

    # Too late, for anyone: the maker, an Admin, or with sign-in off
    for who in (signed_in("staff"), signed_in("admin", SOMEONE), None):
        assert refused(who, [MAKER], LATE) == (409, "undo_too_late", "Too late to undo", TOO_LATE)

    # A Reset's words
    with pytest.raises(Problem) as caught:
        check_undo(signed_in("staff", SOMEONE), [MAKER], NOW, NOW, did="reset", later=RESET_LATER)
    assert caught.value.detail == "Only the person who reset this, or an Admin, can undo it."
    with pytest.raises(Problem) as caught:
        check_undo(None, [], NOW, LATE, did="reset", later=RESET_LATER)
    assert caught.value.detail == RESET_TOO_LATE


# --- The service (integration, sign-in off) -----------------------------------------------------


async def lead_marks(session: AsyncSession) -> dict[uuid.UUID, tuple[datetime | None, bool]]:
    """Each lead: when it was deleted, and whether it is a test lead."""
    rows = await session.execute(select(Lead.id, Lead.deleted_at, Lead.is_test))
    return {lead_id: (deleted, is_test) for lead_id, deleted, is_test in rows.all()}


async def run_marks(session: AsyncSession, run_id: uuid.UUID) -> tuple[datetime | None, ...]:
    row = (
        await session.execute(select(Run.deleted_at, Run.reset_at).where(Run.id == run_id))
    ).one()
    return row.deleted_at, row.reset_at


async def too_late(session: AsyncSession, call: Any) -> str | None:
    with pytest.raises(Problem) as caught:
        await call
    await session.rollback()
    assert (caught.value.status, caught.value.code) == (409, "undo_too_late")
    return caught.value.detail


@db
async def test_a_late_undo_changes_nothing_and_one_right_on_time_works(
    session: AsyncSession,
) -> None:
    deleted_run, reset_run, kept_run = make_run(), make_run(), make_run()
    northwind = make_lead("Northwind Advisory", run_id=kept_run.id)
    logistics = make_lead("Sample Logistics Pty Ltd", run_id=deleted_run.id)
    freight = make_lead("Sample Freight", run_id=reset_run.id)
    ids = {
        "deleted_run": deleted_run.id,
        "reset_run": reset_run.id,
        "northwind": northwind.id,
    }
    await add_all(session, deleted_run, reset_run, kept_run, northwind, logistics, freight)
    await recycle.delete_leads(session, [ids["northwind"]], by=None, now=NOW)
    await recycle.delete_runs(session, [ids["deleted_run"]], by=None, now=NOW)
    await resets.reset(session, [ids["reset_run"]], by=None, now=NOW)
    before = await lead_marks(session)

    late_lead = recycle.undo_leads(session, [ids["northwind"]], NOW, who=None, now=LATE)
    assert await too_late(session, late_lead) == TOO_LATE
    late_run = recycle.undo_runs(session, [ids["deleted_run"]], NOW, who=None, now=LATE)
    assert await too_late(session, late_run) == TOO_LATE
    late_reset = resets.undo(session, [ids["reset_run"]], NOW, who=None, now=LATE)
    assert await too_late(session, late_reset) == RESET_TOO_LATE
    assert await lead_marks(session) == before
    assert await run_marks(session, ids["deleted_run"]) == (NOW, None)
    assert await run_marks(session, ids["reset_run"]) == (None, NOW)

    # Right on time, each Undo still works
    back = await recycle.undo_leads(session, [ids["northwind"]], NOW, who=None, now=ON_TIME)
    assert back == LeadsRestored(restored=1)
    runs_back = await recycle.undo_runs(session, [ids["deleted_run"]], NOW, who=None, now=ON_TIME)
    assert runs_back == RunsRestored(runs=1, leads=1)
    reset_back = await resets.undo(session, [ids["reset_run"]], NOW, who=None, now=ON_TIME)
    assert reset_back == ResetBack(runs=1, restored=1, stayed_test=0)
    assert set((await lead_marks(session)).values()) == {(None, False)}


@db
async def test_a_leads_undo_leaves_the_leads_its_runs_delete_moved(session: AsyncSession) -> None:
    run = make_run()
    northwind = make_lead("Northwind Advisory", run_id=run.id)
    logistics = make_lead("Sample Logistics Pty Ltd", run_id=run.id)
    run_id, lead_ids = run.id, [northwind.id, logistics.id]
    await add_all(session, run, northwind, logistics)
    await recycle.delete_runs(session, [run_id], by=None, now=NOW)

    # The review's case: undoing one lead with the run's moment brought it back on its own
    back = await recycle.undo_leads(session, lead_ids[:1], NOW, who=None, now=NOW)
    assert back == LeadsRestored(restored=0)
    assert {at for at, _ in (await lead_marks(session)).values()} == {NOW}
    assert await run_marks(session, run_id) == (NOW, None)
    # The run's Undo brings back the run and both
    back_runs = await recycle.undo_runs(session, [run_id], NOW, who=None, now=NOW)
    assert back_runs == RunsRestored(runs=1, leads=2)


# --- Over HTTP (integration, sign-in on) --------------------------------------------------------


@pytest.fixture
def world(session_factory: async_sessionmaker[AsyncSession]) -> World:
    made = build_world(session_factory)  # sign-in on
    made.app.dependency_overrides[get_embedder] = FakeEmbedder
    return made


async def make_person(world: World, login: str, role: str) -> None:
    async with world.factory() as db_session:
        await admin.create_person(
            db_session,
            email=f"{login}@example.test",
            username=login,
            name=login.title(),
            role=role,
            features=["lead_finder.results"],
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )


def problem_of(answer: Any) -> tuple[int, str, str]:
    assert answer.headers["content-type"].startswith("application/problem+json"), answer.text
    problem = answer.json()
    return answer.status_code, problem["code"], problem["detail"]


@db
async def test_an_undo_is_the_makers_or_an_admins_and_only_within_10_minutes(
    world: World,
) -> None:
    await make_platform_admin(
        world, email="jo.sample@example.test", username="josample", name="Jo Sample"
    )
    await make_person(world, "lead", "admin")
    await make_person(world, "rep", "staff")
    await make_person(world, "other", "staff")
    by_admin, by_rep, to_reset = make_run(), make_run(), make_run()
    moved = make_lead("Northwind Advisory", run_id=by_admin.id)
    alone = make_lead("Sample Logistics Pty Ltd", run_id=by_rep.id)
    mine = make_lead("Sample Freight", run_id=by_rep.id)
    marked = make_lead("Sample Health", run_id=to_reset.id)
    async with world.factory() as db_session:
        await add_all(db_session, by_admin, by_rep, to_reset, moved, alone, mine, marked)
    admins_run, reset_run = {"run_ids": [str(by_admin.id)]}, {"run_ids": [str(to_reset.id)]}
    admins_lead, my_lead = {"lead_ids": [str(alone.id)]}, {"lead_ids": [str(mine.id)]}

    async with world.browser() as boss, world.browser() as rep, world.browser() as other:
        for browser, login in ((boss, "lead"), (rep, "rep"), (other, "other")):
            assert (await sign_in(browser, login=login)).status_code == 200

        # An admin deletes a lead and a run; the rep deletes a lead and resets a run
        lead_gone = (await boss.post(f"{LF}/leads/delete", json=admins_lead)).json()
        run_gone = (await boss.post(f"{LF}/runs/delete", json=admins_run)).json()
        mine_gone = (await rep.post(f"{LF}/leads/delete", json=my_lead)).json()
        reset = (await rep.post(f"{LF}/runs/reset", json=reset_run)).json()
        undo_lead = {**admins_lead, "deleted_at": lead_gone["deleted_at"]}
        undo_run = {**admins_run, "deleted_at": run_gone["deleted_at"]}
        undo_reset = {**reset_run, "reset_at": reset["reset_at"]}

        # A Staff user can't undo an admin's Delete, as they can't restore it
        for path, body in (
            (f"{LF}/leads/delete/undo", undo_lead),
            (f"{LF}/runs/delete/undo", undo_run),
        ):
            assert problem_of(await rep.post(path, json=body)) == (403, "admin_only", NOT_YOURS)
        for path, body in (
            (f"{LF}/leads/delete/restore", admins_lead),
            (f"{LF}/runs/delete/restore", admins_run),
        ):
            assert problem_of(await rep.post(path, json=body)) == (
                403,
                "admin_only",
                "Only an Admin can do this.",
            )
        # Nor bring back one lead of the deleted run with the run's moment
        one_of_run = {"lead_ids": [str(moved.id)], "deleted_at": run_gone["deleted_at"]}
        sneaked = await rep.post(f"{LF}/leads/delete/undo", json=one_of_run)
        assert (sneaked.status_code, sneaked.json()) == (200, {"restored": 0})
        # Another Staff user can't undo the rep's Reset
        assert problem_of(await other.post(f"{LF}/runs/reset/undo", json=undo_reset)) == (
            403,
            "admin_only",
            "Only the person who reset this, or an Admin, can undo it.",
        )
        # The rep undoes their own Delete in time
        mine_back = await rep.post(
            f"{LF}/leads/delete/undo", json={**my_lead, "deleted_at": mine_gone["deleted_at"]}
        )
        assert (mine_back.status_code, mine_back.json()) == (200, {"restored": 1})

        # 11 minutes later every Undo is too late, the admin's too, and Restore still works
        world.clock.advance(minutes=11)
        for path, body in (
            (f"{LF}/leads/delete/undo", undo_lead),
            (f"{LF}/runs/delete/undo", undo_run),
        ):
            assert problem_of(await boss.post(path, json=body)) == (409, "undo_too_late", TOO_LATE)
        assert problem_of(await rep.post(f"{LF}/runs/reset/undo", json=undo_reset)) == (
            409,
            "undo_too_late",
            RESET_TOO_LATE,
        )
        async with world.factory() as db_session:  # nothing changed
            assert await run_marks(db_session, by_admin.id) == (world.clock.now - ELEVEN, None)
            assert await run_marks(db_session, to_reset.id) == (None, world.clock.now - ELEVEN)
            states = await lead_marks(db_session)
            assert states[alone.id] == states[moved.id] == (world.clock.now - ELEVEN, False)
            assert states[marked.id] == (None, True)
        restored = await boss.post(f"{LF}/leads/delete/restore", json=admins_lead)
        assert (restored.status_code, restored.json()) == (200, {"restored": 1})
        runs_back = await boss.post(f"{LF}/runs/delete/restore", json=admins_run)
        assert (runs_back.status_code, runs_back.json()) == (200, {"runs": 1, "leads": 1})
        reset_back = await rep.post(f"{LF}/runs/reset/restore", json=reset_run)
        assert (reset_back.status_code, reset_back.json()) == (
            200,
            {"runs": 1, "restored": 1, "stayed_test": 0},
        )

    async with world.factory() as db_session:
        assert set((await lead_marks(db_session)).values()) == {(None, False)}
