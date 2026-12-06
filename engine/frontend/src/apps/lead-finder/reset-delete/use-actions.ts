/**
 * Reset, Delete and Restore, with their toasts (PLAN-V34 choices 5 and 9; DESIGN.md "Act at once,
 * undo after"). Each change shows its result at once in a toast. A Reset's and a Delete's toast has
 * Undo, which sends back exactly what the change did (its moment and its ids), so a second click
 * changes nothing. If the server says no, a toast says why, in the error words.
 *
 * Each change waits on its own answer (`mutateAsync`), as `use-mark.ts` does, so an Undo still
 * works after its rows have left the page. `onDone` runs once the change is made, to clear ticks.
 * A Restore gives back its answer's promise, which never fails (a refusal is its toast), so its
 * button can wait for it (`useOnce`).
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
  leadsDeletedToast,
  leadsRestoredToast,
  resetToast,
  restoredResetToast,
  runsDeletedToast,
  runsRestoredToast,
  UNDO,
} from './words'

type Ids = readonly string[]

export interface RunActions {
  reset: (runIds: Ids, onDone?: () => void) => void
  restoreReset: (runIds: Ids) => Promise<void>
  remove: (runIds: Ids, onDone?: () => void) => void
  restore: (runIds: Ids) => Promise<void>
  /** True while one of them is on its way. */
  pending: boolean
}

export function useRunActions(): RunActions {
  const reset = useResetRuns()
  const undoReset = useUndoReset()
  const restoreReset = useRestoreReset()
  const remove = useDeleteRuns()
  const undoRemove = useUndoDeleteRuns()
  const restore = useRestoreRuns()
  return {
    reset: (runIds, onDone) => {
      void reset.mutateAsync(runIds).then((done) => {
        onDone?.()
        const at = done.reset_at
        toast(resetToast(done), {
          action: at
            ? {
                label: UNDO,
                onClick: () => {
                  void undoReset
                    .mutateAsync({ runIds: done.run_ids, resetAt: at })
                    .catch(toastProblem)
                },
              }
            : undefined,
        })
      }, toastProblem)
    },
    restoreReset: (runIds) =>
      restoreReset.mutateAsync(runIds).then((back) => {
        toast(restoredResetToast(back, runIds.length))
      }, toastProblem),
    remove: (runIds, onDone) => {
      void remove.mutateAsync(runIds).then((done) => {
        onDone?.()
        const at = done.deleted_at
        toast(runsDeletedToast(done), {
          action: at
            ? {
                label: UNDO,
                onClick: () => {
                  void undoRemove
                    .mutateAsync({ runIds: done.run_ids, deletedAt: at })
                    .catch(toastProblem)
                },
              }
            : undefined,
        })
      }, toastProblem)
    },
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
