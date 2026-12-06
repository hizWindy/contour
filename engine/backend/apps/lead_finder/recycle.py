"""Delete, its Undo and Restore (PLAN-V34 T1-3): a recycle bin for leads and runs.

- **Delete** (choice 8): one lead, up to 100 ticked, or up to 50 runs. A deleted lead or run is
  hidden from every list (Results with its map and export, Home, Runs, a run's page, Companies,
  Look-alikes and Reporting), but it stays in the database and the rules still read it: a
  deleted rejected lead keeps its company out, and a deleted lead's company isn't researched
  again within 30 days. To start a company over, Reset is the tool (`reset.py`).
- **A run's Delete** hides the run and its leads, except the leads sent to HubSpot: they stay in
  the lists. Its cost stays in every total. The box's numbers come from a free preview (choice
  9: one lead has no box, many leads or a run do).
- **Undo** (the toast): right after a Delete, exactly what it moved comes back: the leads, or the
  runs with their leads, matched by the Delete's moment. A second click changes nothing. Only the
  person who deleted them, or an Admin, within `UNDO_WINDOW` of the Delete (`check_undo` in
  `reset.py`, PLAN-V34 T1-6), so an Undo is never a late Restore. A lead's Undo leaves a lead its
  run's Delete moved: the run's Undo brings it back, with its run.
- **Restore** (choice 10, admins): brings a lead or a run back from the recycle bin. A run's
  Restore brings back the leads its Delete moved; a lead deleted on its own stays in the bin
  until it is restored itself.
- A lead sent to HubSpot can be deleted here. It stays in HubSpot: the answer counts it
  (`in_hubspot`), so the words can say so.

Each call checks first: an unknown lead is 404 `lead_not_found`, an unknown run (or another
project's) 404 `run_not_found`, and a run still going 409 `run_going`, since it may still save
leads. Nothing changes then. The routes are in `api_leads.py` and `api_runs.py`; the leads' side
is in `lead_store.py`, the runs' in `core/runs/marks.py`. Nothing here costs money.
"""

import logging
import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder import lead_store
from apps.lead_finder.reset import check_undo, pick_runs
from apps.lead_finder.schemas import (
    LeadsDeleted,
    LeadsRestored,
    RunDeletePreview,
    RunsDeleted,
    RunsRestored,
)
from core.api.errors import Problem
from core.auth.sessions import AuthContext
from core.runs import marks
from core.runs.models import Run

log = logging.getLogger(__name__)

DELETE_WORDS = "deleted or restored"  # what a run can be once it ends, in `run_going`'s words
DELETE_LATER = "An Admin can restore it."  # what still works after a Delete's Undo


def lead_not_found() -> Problem:
    return Problem(
        404,
        "Lead not found",
        "One of these leads isn't there any more. Refresh the list and try again.",
        code="lead_not_found",
    )


async def _leads(
    session: AsyncSession, lead_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, tuple[str, datetime | None]]:
    """These leads' states, locked, or a Problem 404 when one isn't there."""
    states = await lead_store.lead_states(session, lead_ids)
    if len(states) != len(set(lead_ids)):
        raise lead_not_found()
    return states


async def delete_leads(
    session: AsyncSession, lead_ids: Sequence[uuid.UUID], *, by: uuid.UUID | None, now: datetime
) -> LeadsDeleted:
    """Moves these leads to the recycle bin at `now`, by this person (None: sign-in is off). A
    lead deleted before is left alone."""
    states = await _leads(session, lead_ids)
    todo = [lead_id for lead_id, (_, deleted) in states.items() if deleted is None]
    sent = sum(states[lead_id][0] == lead_store.SENT for lead_id in todo)
    moved = await lead_store.mark_deleted(session, todo, now, by) if todo else 0
    await session.commit()
    log.info("leads_deleted", extra={"leads": moved, "in_hubspot": sent})
    return LeadsDeleted(
        deleted=moved,
        in_hubspot=sent,
        already_deleted=len(states) - len(todo),
        deleted_at=now if todo else None,
        lead_ids=todo,
    )


async def undo_leads(
    session: AsyncSession,
    lead_ids: Sequence[uuid.UUID],
    deleted_at: datetime,
    *,
    who: AuthContext | None,
    now: datetime,
) -> LeadsRestored:
    """Undoes the Delete made at `deleted_at`: its leads come back. A lead deleted at another
    moment, or not deleted, is left alone, and so is a lead its run's Delete moved. Only the
    person who deleted them, or an Admin, within `UNDO_WINDOW` (`check_undo`)."""
    await _leads(session, lead_ids)
    makers = await lead_store.undo_makers(session, lead_ids, deleted_at)
    check_undo(who, makers.values(), deleted_at, now, did="deleted", later=DELETE_LATER)
    back = await lead_store.unmark_deleted(session, list(makers), at=deleted_at) if makers else 0
    await session.commit()
    log.info("leads_delete_undone", extra={"leads": back})
    return LeadsRestored(restored=back)


async def restore_leads(session: AsyncSession, lead_ids: Sequence[uuid.UUID]) -> LeadsRestored:
    """An admin's Restore: these leads come back from the recycle bin, whenever they went."""
    await _leads(session, lead_ids)
    back = await lead_store.unmark_deleted(session, lead_ids, at=None)
    await session.commit()
    log.info("leads_restored", extra={"leads": back})
    return LeadsRestored(restored=back)


async def _runs(session: AsyncSession, run_ids: Sequence[uuid.UUID], *, lock: bool) -> list[Run]:
    return await pick_runs(session, run_ids, for_update=lock, done=DELETE_WORDS)


async def preview_runs(session: AsyncSession, run_ids: Sequence[uuid.UUID]) -> RunDeletePreview:
    """What a Delete of these runs would do: the box's numbers. Changes nothing."""
    runs = await _runs(session, run_ids, lock=False)
    todo = [run.id for run in runs if run.deleted_at is None]
    counts = await lead_store.run_lead_counts(session, todo)
    return RunDeletePreview(
        runs=len(todo),
        runs_already_deleted=len(runs) - len(todo),
        leads=counts.leads,
        leads_test=counts.test,
        leads_in_hubspot=counts.in_hubspot,
    )


async def delete_runs(
    session: AsyncSession, run_ids: Sequence[uuid.UUID], *, by: uuid.UUID | None, now: datetime
) -> RunsDeleted:
    """Moves these runs to the recycle bin at `now`, with their leads but the sent ones. The runs
    are locked in id order first, so two people deleting the same runs wait for each other. A
    run deleted before is left alone, with its leads."""
    runs = await _runs(session, run_ids, lock=True)
    todo = [run.id for run in runs if run.deleted_at is None]
    counts = await lead_store.run_lead_counts(session, todo)
    moved = 0
    if todo:
        moved = await lead_store.mark_run_deleted(session, todo, now, by)
        await marks.stamp_deleted(session, todo, now, by)
    await session.commit()
    log.info("runs_deleted", extra={"runs": len(todo), "leads": moved})
    return RunsDeleted(
        runs=len(todo),
        runs_already_deleted=len(runs) - len(todo),
        # Counted in the same transaction a moment before: a lead a person changed in between
        # is counted where the change put it, as a Reset does.
        leads=moved,
        leads_test=counts.test,
        leads_in_hubspot=counts.in_hubspot,
        deleted_at=now if todo else None,
        run_ids=todo,
    )


async def _bring_back(session: AsyncSession, runs: list[Run], *, what: str) -> RunsRestored:
    deletes = [(run.id, run.deleted_at) for run in runs if run.deleted_at is not None]
    back = await lead_store.unmark_run_deleted(session, deletes)
    await marks.clear_deleted(session, [run_id for run_id, _ in deletes])
    await session.commit()
    log.info(what, extra={"runs": len(deletes), "leads": back})
    return RunsRestored(runs=len(deletes), leads=back)


async def undo_runs(
    session: AsyncSession,
    run_ids: Sequence[uuid.UUID],
    deleted_at: datetime,
    *,
    who: AuthContext | None,
    now: datetime,
) -> RunsRestored:
    """Undoes the Delete made at `deleted_at`: its runs and the leads it moved come back. A run
    deleted at another moment, or not deleted, is left alone. Only the person who deleted the
    runs, or an Admin, within `UNDO_WINDOW` (`check_undo`)."""
    runs = await _runs(session, run_ids, lock=True)
    chosen = [run for run in runs if run.deleted_at == deleted_at]
    makers = [run.deleted_by for run in chosen]
    check_undo(who, makers, deleted_at, now, did="deleted", later=DELETE_LATER)
    return await _bring_back(session, chosen, what="runs_delete_undone")


async def restore_runs(session: AsyncSession, run_ids: Sequence[uuid.UUID]) -> RunsRestored:
    """An admin's Restore: these runs come back from the recycle bin, with the leads their Delete
    moved. A run that isn't deleted is left alone."""
    runs = await _runs(session, run_ids, lock=True)
    return await _bring_back(session, runs, what="runs_restored")
