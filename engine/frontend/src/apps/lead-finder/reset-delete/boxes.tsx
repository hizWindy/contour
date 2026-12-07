/**
 * The boxes that ask first (PLAN-V34 choices 4, 7, 9 and 11). A Reset always asks, because later
 * runs may research its companies again at a cost. A Delete asks for a run, or for many leads. One
 * lead is deleted at once, with Undo in its toast (DESIGN.md "Act at once, undo after").
 *
 * The Reset box and the runs' Delete box read their numbers from a preview each time they open, and
 * their button waits for it. The leads' Delete box counts from the ticked rows, which carry their
 * status. Each box ends with choice 11's three lines: what Reject, Reset and Delete are each for.
 *
 * Each box is opened in code, so it gives the focus back itself (`useBoxFocus`): to the button that
 * opened it after Cancel or Esc, and after its change to `focusAfter`, the place the change is seen
 * (the T1-6 check found the focus on the page's body after each).
 */
import { RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { useDeletePreview, useResetPreview } from '@/api/hooks/reset-delete'
import { ErrorState } from '@/components/error-state'
import { PendingText } from '@/components/skeletons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useBoxFocus, type FocusTargets } from './focus'
import { useLeadActions, useRunActions } from './use-actions'
import {
  CANCEL,
  deleteLeadsTitle,
  deleteLeadsWords,
  deleteRunsNumbers,
  deleteRunsTitle,
  deleteRunsWords,
  inHubSpotWords,
  ONE_JOB_EACH,
  RECYCLE_BIN,
  resetNumbers,
  resetRunsWords,
  resetTitle,
  RESTORE_RESET_NOTE,
  restoreResetTitle,
  restoreRunsWords,
} from './words'

/** Choice 11: what each of the three is for, where people choose. */
export function OneJobEach() {
  return (
    <ul
      aria-label="What each one is for"
      className="flex flex-col gap-1 border-t pt-4 text-caption text-muted-foreground"
    >
      {ONE_JOB_EACH.map((line) => {
        const cut = line.indexOf(': ')
        return (
          <li key={line}>
            <span className="font-semibold text-foreground">{line.slice(0, cut + 1)}</span>
            {line.slice(cut + 1)}
          </li>
        )
      })}
    </ul>
  )
}

interface RunBoxProps {
  /** The runs, one or many. The box asks for its numbers only while it is open. */
  runIds: readonly string[]
  open: boolean
  onOpenChange: (open: boolean) => void
  /** After the change is made: clear the ticks. */
  onDone?: () => void
  /** Where the focus goes after the change and after its Undo, best first. Else the opener. */
  focusAfter?: FocusTargets
}

/** Lines of numbers, or their skeleton while the preview is on its way. */
function Numbers({ lines }: { lines: string[] | null }) {
  return (
    <AlertDialogDescription asChild>
      <div className="flex flex-col gap-2">
        {lines === null ? (
          <PendingText label="Counting the leads." className="w-72 max-w-full" />
        ) : (
          lines.map((line) => <p key={line}>{line}</p>)
        )}
      </div>
    </AlertDialogDescription>
  )
}

/** "Reset this run?", with choice 4's numbers, "Reset run" and "Cancel". */
export function ResetBox({ runIds, open, onOpenChange, onDone, focusAfter }: RunBoxProps) {
  const preview = useResetPreview(runIds, open)
  const actions = useRunActions()
  const focus = useBoxFocus(open, focusAfter)
  const data = preview.data
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={focus.onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{resetTitle(runIds.length)}</AlertDialogTitle>
          <Numbers lines={data ? resetNumbers(data) : preview.error ? [] : null} />
        </AlertDialogHeader>
        {preview.error ? (
          <ErrorState
            error={preview.error}
            context="The numbers for this Reset couldn't be loaded."
            onRetry={() => void preview.refetch()}
          />
        ) : null}
        <OneJobEach />
        <AlertDialogFooter>
          <AlertDialogCancel>{CANCEL}</AlertDialogCancel>
          <AlertDialogAction
            disabled={!data || data.runs === 0}
            onClick={() => {
              focus.changed(actions.reset(runIds, onDone, focusAfter))
            }}
          >
            <RotateCcw aria-hidden="true" />
            {resetRunsWords(runIds.length)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * "Restore 3 runs from their Reset?", for the Reset tab's ticked runs (7 Dec 2026): what it does,
 * then "Restore 3 runs" and "Cancel". Restore has no Undo, so many runs ask first; one run's own
 * Restore in its row doesn't.
 */
export function RestoreResetBox({ runIds, open, onOpenChange, onDone, focusAfter }: RunBoxProps) {
  const actions = useRunActions()
  const focus = useBoxFocus(open, focusAfter)
  const count = runIds.length
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={focus.onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{restoreResetTitle(count)}</AlertDialogTitle>
          <AlertDialogDescription>{RESTORE_RESET_NOTE}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{CANCEL}</AlertDialogCancel>
          <AlertDialogAction
            disabled={count === 0 || actions.pending}
            onClick={() => {
              focus.changed(actions.restoreReset(runIds).then(onDone))
            }}
          >
            <Undo2 aria-hidden="true" />
            {restoreRunsWords(count)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** "Delete this run and its 14 leads?", with the recycle bin's words, "Delete run" and "Cancel". */
export function DeleteRunsBox({ runIds, open, onOpenChange, onDone, focusAfter }: RunBoxProps) {
  const preview = useDeletePreview(runIds, open)
  const actions = useRunActions()
  const focus = useBoxFocus(open, focusAfter)
  const data = preview.data
  const count = runIds.length
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={focus.onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{deleteRunsTitle(count, data?.leads)}</AlertDialogTitle>
          <Numbers lines={data ? deleteRunsNumbers(data, count) : preview.error ? [] : null} />
        </AlertDialogHeader>
        {preview.error ? (
          <ErrorState
            error={preview.error}
            context="The numbers for this Delete couldn't be loaded."
            onRetry={() => void preview.refetch()}
          />
        ) : null}
        <OneJobEach />
        <AlertDialogFooter>
          <AlertDialogCancel>{CANCEL}</AlertDialogCancel>
          <AlertDialogAction
            disabled={!data || data.runs === 0}
            onClick={() => {
              focus.changed(actions.remove(runIds, onDone, focusAfter))
            }}
          >
            <Trash2 aria-hidden="true" />
            {deleteRunsWords(count)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** "Delete 5 leads?", for many ticked leads: the recycle bin's words, and the ones in HubSpot. */
export function DeleteLeadsBox({
  leadIds,
  inHubSpot,
  open,
  onOpenChange,
  onDone,
  focusAfter,
}: {
  leadIds: readonly string[]
  /** How many of the ticked leads were sent to HubSpot: they stay there. */
  inHubSpot: number
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone?: () => void
  /** Where the focus goes after the Delete, best first. Else the opener. */
  focusAfter?: FocusTargets
}) {
  const actions = useLeadActions()
  const focus = useBoxFocus(open, focusAfter)
  const count = leadIds.length
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={focus.onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{deleteLeadsTitle(count)}</AlertDialogTitle>
          <Numbers
            lines={inHubSpot > 0 ? [RECYCLE_BIN, inHubSpotWords(inHubSpot)] : [RECYCLE_BIN]}
          />
        </AlertDialogHeader>
        <OneJobEach />
        <AlertDialogFooter>
          <AlertDialogCancel>{CANCEL}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              actions.remove(leadIds, onDone)
              focus.changed()
            }}
          >
            <Trash2 aria-hidden="true" />
            {deleteLeadsWords(count)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
