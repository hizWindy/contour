"""Reset, its Undo and Restore (PLAN-V34 T1-2): an old test run's companies can be researched again.

- **Reset** (choice 1): the run's untouched leads (status new, not test leads already) become test
  leads, stamped with the reset's moment. Results hides test leads and the rules ignore them, so
  the next runs can research those companies again, with fresh notes (choice 2, `research.py`).
  Leads someone watched, rejected or sent stay as they are. The run keeps its cost, as test spend
  (choice 3), and shows "Reset 6 Dec by Jo Sample" with a Restore button.
- **The preview** (choice 4): the numbers for the box, before anything changes. Free.
- **Undo** (choice 5): right after a Reset, every lead it marked comes back.
- **Restore** (choice 6): later, from the run's page. Exactly the leads the reset marked come
  back, except a lead whose company has a newer lead: it stays a test lead, and the answer says
  how many did.
- **Many at once** (choice 7): up to 50 runs in one go, in one transaction.

Each call checks the runs first (`pick_runs`, which a run's Delete in `recycle.py` uses too): an
unknown run (or another project's) is 404 `run_not_found`, and a run that is still going is 409
`run_going`. Nothing changes then. A run reset before is left alone by a Reset, and a run that
isn't reset is left alone by an Undo or a Restore. The routes are in `api_runs.py`; the leads'
side is in `lead_store.py`, the runs' in `core/runs/marks.py`. Nothing here costs money: no
Claude request is made.
"""

import logging
import uuid
from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder import lead_store
from apps.lead_finder.research import APP
from apps.lead_finder.schemas import ResetBack, ResetDone, ResetNumbers, ResetPreview
from core.api.errors import Problem
from core.runs import marks
from core.runs.models import Run

log = logging.getLogger(__name__)


def run_not_found() -> Problem:
    return Problem(
        404,
        "Run not found",
        "One of these runs isn't there any more. Refresh the runs and try again.",
        code="run_not_found",
    )


RESET_WORDS = "reset or restored"  # what a run can be once it ends, in `run_going`'s words


def run_going(done: str = RESET_WORDS) -> Problem:
    return Problem(
        409,
        "This run is still going",
        f"A run can be {done} once it ends. Wait for it to end, or stop it first.",
        code="run_going",
    )


async def pick_runs(
    session: AsyncSession,
    run_ids: Sequence[uuid.UUID],
    *,
    for_update: bool,
    done: str = RESET_WORDS,
) -> list[Run]:
    """The Lead Finder's runs among these ids, in id order, or a Problem: 404 when one isn't
    there, 409 when one is still going (`done` says what it could be once it ends)."""
    runs = await marks.pick(session, run_ids, app=APP, for_update=for_update)
    if len(runs) != len(set(run_ids)):
        raise run_not_found()
    if any(run.status in marks.GOING for run in runs):
        raise run_going(done)
    return runs


def _numbers(runs: int, already: int, counts: lead_store.ResetCounts) -> ResetNumbers:
    kept = counts.in_hubspot + counts.rejected + counts.watched
    return ResetNumbers(
        runs=runs,
        runs_already_reset=already,
        leads_reset=counts.reset,
        leads_kept=kept,
        kept_in_hubspot=counts.in_hubspot,
        kept_rejected=counts.rejected,
        kept_watched=counts.watched,
        already_test=counts.already_test,
    )


async def preview(
    session: AsyncSession, run_ids: Sequence[uuid.UUID], cap_usd: Decimal
) -> ResetPreview:
    """What a Reset of these runs would do: the box's numbers, with the research cap `cap_usd`
    (the settings' company cap). Changes nothing."""
    runs = await pick_runs(session, run_ids, for_update=False)
    todo = [run.id for run in runs if run.reset_at is None]
    counts = await lead_store.reset_counts(session, todo)
    numbers = _numbers(len(todo), len(runs) - len(todo), counts)
    return ResetPreview(**numbers.model_dump(), research_cap_usd=cap_usd)


async def reset(
    session: AsyncSession, run_ids: Sequence[uuid.UUID], *, by: uuid.UUID | None, now: datetime
) -> ResetDone:
    """Resets these runs at `now`, by this person (None: sign-in is off). The runs are locked in
    id order first, so two people resetting the same runs wait for each other."""
    runs = await pick_runs(session, run_ids, for_update=True)
    todo = [run.id for run in runs if run.reset_at is None]
    counts = await lead_store.reset_counts(session, todo)
    changed = 0
    if todo:
        changed = await lead_store.mark_reset(session, todo, now)
        await marks.stamp_reset(session, todo, now, by)
    await session.commit()
    log.info("runs_reset", extra={"runs": len(todo), "leads": changed})
    # The count was taken in the same transaction, a moment before: a lead a person changed in
    # between is counted where the change put it.
    counts = lead_store.ResetCounts(
        changed, counts.in_hubspot, counts.rejected, counts.watched, counts.already_test
    )
    numbers = _numbers(len(todo), len(runs) - len(todo), counts)
    return ResetDone(**numbers.model_dump(), reset_at=now if todo else None, run_ids=todo)


async def _bring_back(
    session: AsyncSession, runs: list[Run], *, keep_newer: bool, what: str
) -> ResetBack:
    resets = [(run.id, run.reset_at) for run in runs if run.reset_at is not None]
    restored, stayed = await lead_store.unmark_reset(session, resets, keep_newer=keep_newer)
    await marks.clear_reset(session, [run_id for run_id, _ in resets])
    await session.commit()
    log.info(what, extra={"runs": len(resets), "leads": restored, "stayed_test": stayed})
    return ResetBack(runs=len(resets), restored=restored, stayed_test=stayed)


async def undo(
    session: AsyncSession, run_ids: Sequence[uuid.UUID], reset_at: datetime
) -> ResetBack:
    """Undoes the Reset made at `reset_at`: every lead it marked on these runs comes back. A run
    reset at another moment, or not reset, is left alone."""
    runs = await pick_runs(session, run_ids, for_update=True)
    return await _bring_back(
        session,
        [run for run in runs if run.reset_at == reset_at],
        keep_newer=False,
        what="reset_undone",
    )


async def restore(session: AsyncSession, run_ids: Sequence[uuid.UUID]) -> ResetBack:
    """Restores these runs: the leads their reset marked come back, except where the company has
    a newer lead. A run that isn't reset is left alone."""
    runs = await pick_runs(session, run_ids, for_update=True)
    return await _bring_back(session, runs, keep_newer=True, what="reset_restored")
