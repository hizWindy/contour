/**
 * A run's Reset and Delete marks (PLAN-V34 choices 1, 5, 8 and 10), on the Runs page and on the
 * run's own page: "Reset 6 Dec by Jo Sample" with Restore for anyone who may Reset, and "Deleted"
 * with Restore for admins (they alone see deleted runs). Plain outline badges with an icon and a
 * word, as Scheduled is: colour is saved for results.
 *
 * In a table row, Restore stops the row's own click, which would open the run. It sends once at a
 * time (`useOnce`), and its mark goes once it is done, so the focus goes to `focusAfter`.
 */
import { RotateCcw, Trash2, Undo2 } from 'lucide-react'
import type { Run } from '@/api/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { FocusTargets } from './focus'
import { useRunActions } from './use-actions'
import { useOnce } from './use-once'
import { DELETED, resetLabel, RESTORE, restoreDeletedLabel, restoreResetLabel } from './words'

/** Stops the row's own click (which opens the run) when a button in it is pressed. */
function stop(event: { stopPropagation: () => void }): void {
  event.stopPropagation()
}

export function ResetMark({ at, by }: { at: string; by?: string | null }) {
  return (
    <Badge variant="outline">
      <RotateCcw aria-hidden="true" />
      {resetLabel(at, by)}
    </Badge>
  )
}

export function DeletedMark() {
  return (
    <Badge variant="outline">
      <Trash2 aria-hidden="true" />
      {DELETED}
    </Badge>
  )
}

/** Restore, named for what it brings back, so a list of them reads apart. */
function RestoreButton({
  label,
  busy,
  onRestore,
}: {
  label: string
  busy: boolean
  onRestore: () => void
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={label}
      disabled={busy}
      onClick={(event) => {
        stop(event)
        onRestore()
      }}
      onKeyDown={stop}
    >
      <Undo2 aria-hidden="true" />
      {RESTORE}
    </Button>
  )
}

/**
 * A run's marks with their Restore buttons: Reset (for `canChange`, who may Reset) and Deleted
 * (for `canRestoreDeleted`: an admin who may change the results). Nothing for a run with neither.
 */
export function RunMarks({
  run,
  name,
  canChange,
  canRestoreDeleted,
  focusAfter,
}: {
  run: Pick<Run, 'id' | 'reset_at' | 'reset_by_name' | 'deleted_at'>
  /** How the Restore buttons name the run, like "the run of 6 Dec, 9:14 am". */
  name: string
  canChange: boolean
  canRestoreDeleted: boolean
  /** Where the focus goes after a Restore, as its button goes: the row's run. */
  focusAfter?: FocusTargets
}) {
  const actions = useRunActions()
  const once = useOnce()
  if (!run.reset_at && !run.deleted_at) return null
  return (
    <span className="flex flex-wrap items-center gap-2">
      {run.deleted_at ? (
        <>
          <DeletedMark />
          {canRestoreDeleted ? (
            <RestoreButton
              label={restoreDeletedLabel(name)}
              busy={once.busy}
              onRestore={() => {
                once.run(() => actions.restore([run.id]), focusAfter)
              }}
            />
          ) : null}
        </>
      ) : null}
      {run.reset_at ? (
        <>
          <ResetMark at={run.reset_at} by={run.reset_by_name} />
          {canChange ? (
            <RestoreButton
              label={restoreResetLabel(name)}
              busy={once.busy}
              onRestore={() => {
                once.run(() => actions.restoreReset([run.id]), focusAfter)
              }}
            />
          ) : null}
        </>
      ) : null}
    </span>
  )
}
