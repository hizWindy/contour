/**
 * Reset, Delete and Restore, with their toasts (PLAN-V34 choices 5 and 9; DESIGN.md "Act at once,
 * undo after"). Each change shows its result at once in a toast. A Reset's and a Delete's toast has
 * Undo, which sends back exactly what the change did (its moment and its ids), so a second click
 * changes nothing. If the server says no, a toast says why, in the error words.
 *
 * Each change waits on its own answer (`mutateAsync`), as `use-mark.ts` does, so an Undo still
 * works after its rows have left the page. `onDone` runs once the change is made, to clear ticks.
 * A run's change and a Restore give back their answer's promise, which never fails (a refusal is
 * its toast), so a button can wait for it (`useOnce`). A run's Undo keeps the focus on `focus`'s
 * first target while it is drawn, as the toast goes (`keepFocus`).
 */
import { toast } from 'sonner'
import {
  useDeleteLeads,
  useDeleteRuns,
  useResetRuns,
  useRestoreLeads,
  useRestoreReset,
  useRestoreRuns,
  useUndoDeleteLeads,
  useUndoDeleteRuns,
  useUndoReset,
} from '@/api/hooks/reset-delete'
import { toastProblem } from '@/lib/problems'
import {
  leadsDeletedNote,
  leadsDeletedToast,
  leadsRestoredToast,
  resetToast,
  restoredResetToast,
  runsDeletedToast,
  runsRestoredToast,
  UNDO,
} from './words'
import { keepFocus, type FocusTargets } from './focus'

type Ids = readonly string[]

export interface RunActions {
  /** `focus`: where the focus goes after the toast's Undo, best first. */
  reset: (runIds: Ids, onDone?: () => void, focus?: FocusTargets) => Promise<void>
  restoreReset: (runIds: Ids) => Promise<void>
  remove: (runIds: Ids, onDone?: () => void, focus?: FocusTargets) => Promise<void>
  restore: (runIds: Ids) => Promise<void>
  /** True while one of them is on its way. */
  pending: boolean
}

/** The toast's Undo: a refusal in its own words (a late one, or someone else's), and the focus kept. */
function undoing(change: Promise<unknown>, focus?: FocusTargets): void {
  if (focus) keepFocus(focus, change)
  void change.catch(toastProblem)
}

export function useRunActions(): RunActions {
  const reset = useResetRuns()
  const undoReset = useUndoReset()
  const restoreReset = useRestoreReset()
  const remove = useDeleteRuns()
  const undoRemove = useUndoDeleteRuns()
  const restore = useRestoreRuns()
  return {
    reset: (runIds, onDone, focus) =>
      reset.mutateAsync(runIds).then((done) => {
        onDone?.()
        const at = done.reset_at
        toast(resetToast(done), {
          action: at
            ? {
                label: UNDO,
                onClick: () => {
                  undoing(undoReset.mutateAsync({ runIds: done.run_ids, resetAt: at }), focus)
                },
              }
            : undefined,
        })
      }, toastProblem),
    restoreReset: (runIds) =>
      restoreReset.mutateAsync(runIds).then((back) => {
        toast(restoredResetToast(back, runIds.length))
      }, toastProblem),
    remove: (runIds, onDone, focus) =>
      remove.mutateAsync(runIds).then((done) => {
        onDone?.()
        const at = done.deleted_at
        toast(runsDeletedToast(done), {
          action: at
            ? {
                label: UNDO,
                onClick: () => {
                  undoing(undoRemove.mutateAsync({ runIds: done.run_ids, deletedAt: at }), focus)
                },
              }
            : undefined,
        })
      }, toastProblem),
    restore: (runIds) =>
      restore.mutateAsync(runIds).then((back) => {
        toast(runsRestoredToast(back))
      }, toastProblem),
    pending: reset.isPending || restoreReset.isPending || remove.isPending || restore.isPending,
  }
}

export interface LeadActions {
  remove: (leadIds: Ids, onDone?: () => void) => void
  restore: (leadIds: Ids) => Promise<void>
  pending: boolean
}

/**
 * Results' tick bar and an admin's Restore use these, and so does the lead card's Delete (T4-3),
 * so one lead's toast reads the same on both: "Lead deleted.", and "It stays in HubSpot." for a
 * lead sent there. The card leaves after a Delete, and its toast's Undo still works.
 */
export function useLeadActions(): LeadActions {
  const remove = useDeleteLeads()
  const undoRemove = useUndoDeleteLeads()
  const restore = useRestoreLeads()
  return {
    remove: (leadIds, onDone) => {
      void remove.mutateAsync(leadIds).then((done) => {
        onDone?.()
        const at = done.deleted_at
        toast(leadsDeletedToast(done), {
          description: leadsDeletedNote(done),
          action: at
            ? {
                label: UNDO,
                onClick: () => {
                  void undoRemove
                    .mutateAsync({ leadIds: done.lead_ids, deletedAt: at })
                    .catch(toastProblem)
                },
              }
            : undefined,
        })
      }, toastProblem)
    },
    restore: (leadIds) =>
      restore.mutateAsync(leadIds).then((back) => {
        toast(leadsRestoredToast(back))
      }, toastProblem),
    pending: remove.isPending || restore.isPending,
  }
}
