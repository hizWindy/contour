/**
 * A lead's own marks (PLAN-V34 choices 1, 8 and 13), where a list shows test leads or deleted ones:
 * "Reset" for a reset run's lead, "Test set" for the test set's, and "Deleted" with Restore for an
 * admin. Plain outline badges with an icon and a word, as Scheduled is: colour is saved for results.
 *
 * In a table row, Restore stops the row's own click, which would open the lead. It sends once at a
 * time (`useOnce`), and its mark goes once it is done, so the focus goes to `focusAfter`.
 */
import { FlaskConical, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { useCanWrite, useIsAdmin } from '@/auth/can'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { FocusTargets } from './focus'
import { useLeadActions } from './use-actions'
import { useOnce } from './use-once'
import {
  DELETED,
  RESET_LEAD,
  resetLabel,
  RESTORE,
  restoreDeletedLabel,
  TEST_SET_LEAD,
} from './words'

/**
 * A test lead's mark: a reset run's ("Reset"), or the test set's ("Test set"). Nothing for a real
 * lead. The lead card's header adds the Reset's day (`withDay`): "Reset 6 Dec".
 */
export function TestLeadMark({
  isTest,
  resetAt,
  withDay = false,
}: {
  isTest: boolean
  resetAt?: string | null
  withDay?: boolean
}) {
  if (!isTest) return null
  return resetAt ? (
    <Badge variant="outline">
      <RotateCcw aria-hidden="true" />
      {withDay ? resetLabel(resetAt) : RESET_LEAD}
    </Badge>
  ) : (
    <Badge variant="outline">
      <FlaskConical aria-hidden="true" />
      {TEST_SET_LEAD}
    </Badge>
  )
}

/** Stops the row's own click (which opens the lead) when Restore is pressed. */
function stop(event: { stopPropagation: () => void }): void {
  event.stopPropagation()
}

/**
 * "Deleted" alone: the lead card's header, a deleted run's leads on its page (the card and that
 * list have no Restore), and a deleted run's mark on the Runs page.
 */
export function DeletedMark() {
  return (
    <Badge variant="outline">
      <Trash2 aria-hidden="true" />
      {DELETED}
    </Badge>
  )
}

/** "Deleted", and for an admin who may change the results, Restore. */
export function DeletedLeadMark({
  leadId,
  name,
  focusAfter,
}: {
  leadId: string
  name: string
  /** Where the focus goes after Restore, as its button goes: the lead's name. */
  focusAfter?: FocusTargets
}) {
  const isAdmin = useIsAdmin()
  const canChange = useCanWrite('lead_finder.results')
  const canRestore = isAdmin && canChange
  const actions = useLeadActions()
  const once = useOnce()
  return (
    <span className="flex flex-wrap items-center gap-2">
      <DeletedMark />
      {canRestore ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={restoreDeletedLabel(name)}
          disabled={once.busy}
          onClick={(event) => {
            stop(event)
            once.run(() => actions.restore([leadId]), focusAfter)
          }}
          onKeyDown={stop}
        >
          <Undo2 aria-hidden="true" />
          {RESTORE}
        </Button>
      ) : null}
    </span>
  )
}
