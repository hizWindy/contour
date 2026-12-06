"""Reset and Delete on a run (PLAN-V34 Part 1): the run table's side.

- **Reset** (choice 1): `reset_at` and `reset_by` say when and who, for the run's label ("Reset
  6 Dec by Jo Sample") and its Restore button. The project turns the run's own rows (the Lead
  Finder's leads) into test rows; this file only marks the run.
- **Delete** (choice 8): `deleted_at` and `deleted_by`. A deleted run is hidden from Runs, but its
  cost stays in every total. The project hides the run's own rows.
- **Test spend** (choice 3): the cost of a test set run, or of a reset run. Every total keeps it;
  the cost per good lead counts neither kind (`core/runs/reads.py`'s summary).

The caller holds the transaction: each function changes rows in the session, and the caller
commits. `pick(..., for_update=True)` takes the runs' rows in id order, so two people who reset or
delete the same runs at once wait for each other instead of deadlocking.
"""

import uuid
from collections.abc import Collection
from datetime import datetime
from typing import Final

from sqlalchemy import ColumnElement, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.runs.models import Run

# A test set run's mode: its cost is test spend from the start (PLAN-V34 choice 3)
TEST_MODES: Final = ("testset",)
# Still going: such a run can't be reset or deleted, since it may still save rows
GOING: Final = ("queued", "running")


def is_test_spend(mode: str, reset_at: datetime | None) -> bool:
    """A test set run, or a reset run: its cost is test spend (choice 3)."""
    return mode in TEST_MODES or reset_at is not None


def counts_as_test_spend() -> ColumnElement[bool]:
    """The same rule in SQL, for the summary's sums. (Not named test_...: a test that imports it
    would make pytest run it.)"""
    return or_(Run.mode.in_(TEST_MODES), Run.reset_at.is_not(None))


async def pick(
    session: AsyncSession, run_ids: Collection[uuid.UUID], *, app: str, for_update: bool = False
) -> list[Run]:
    """The project's runs among these ids, in id order. An id that isn't a run of this project is
    left out: the caller compares the counts. `for_update`: locked until the transaction ends."""
    query = (
        select(Run)
        .where(Run.id.in_(list(run_ids)), Run.app == app)
        .order_by(Run.id)
        .execution_options(populate_existing=True)
    )
    rows = await session.scalars(query.with_for_update() if for_update else query)
    return list(rows.all())


async def stamp_reset(
    session: AsyncSession, run_ids: Collection[uuid.UUID], at: datetime, by: uuid.UUID | None
) -> None:
    """Marks the runs as reset now, by this person (None: sign-in is off)."""
    await session.execute(
        update(Run).where(Run.id.in_(list(run_ids))).values(reset_at=at, reset_by=by)
    )


async def clear_reset(session: AsyncSession, run_ids: Collection[uuid.UUID]) -> None:
    """Takes the Reset mark off the runs (an Undo or a Restore)."""
    await session.execute(
        update(Run).where(Run.id.in_(list(run_ids))).values(reset_at=None, reset_by=None)
    )


async def stamp_deleted(
    session: AsyncSession, run_ids: Collection[uuid.UUID], at: datetime, by: uuid.UUID | None
) -> None:
    """Moves the runs to the recycle bin now, by this person (None: sign-in is off)."""
    await session.execute(
        update(Run).where(Run.id.in_(list(run_ids))).values(deleted_at=at, deleted_by=by)
    )


async def clear_deleted(session: AsyncSession, run_ids: Collection[uuid.UUID]) -> None:
    """Brings the runs back from the recycle bin (an Undo or a Restore)."""
    await session.execute(
        update(Run).where(Run.id.in_(list(run_ids))).values(deleted_at=None, deleted_by=None)
    )
