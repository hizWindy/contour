/**
 * Reset and Delete on a run's own page (PLAN-V34 T1-5, choices 4, 5, 9 and 10):
 *
 * - `RunChangeButtons`: "Reset run" and "Delete run" in the header, once the run has ended, for
 *   anyone who may Watch and Reject. Each asks first in its box, then the toast has Undo. They are
 *   outline buttons: the Navy one stays Resume's. A deleted run has neither: it is in the
 *   recycle bin, and Restore comes first.
 * - `RunChangeNotices`: under the header, what was done and by whom: "Reset 6 Dec by Jo Sample"
 *   with Restore, or "Deleted 6 Dec by Jo Sample" with Restore for admins.
 *
 * The focus follows the change (the T1-6 check found it on the page's body): after a Reset or a
 * Delete it goes to the notice that says so, and after Restore or Undo back to the button that
 * comes back. They find each other by their ids, as the page has one run.
 */
import { RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import type { Run } from '@/api/types'
import { useCanWrite, useIsAdmin } from '@/auth/can'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DeleteRunsBox, ResetBox } from './boxes'
import type { FocusTargets } from './focus'
import { useRunActions } from './use-actions'
import { useOnce } from './use-once'
import {
  ASK_AN_ADMIN,
  DELETE_RUN,
  deletedLabel,
  DELETED_NOTE,
  RESET_NOTE,
  RESET_RUN,
  resetLabel,
  RESTORE,
  restoreDeletedLabel,
  restoreResetLabel,
} from './words'

type RunMarks = Pick<Run, 'id' | 'reset_at' | 'reset_by_name' | 'deleted_at' | 'deleted_by_name'>

/** The page's buttons and notices, for the focus to find. */
const RESET_RUN_ID = 'run-reset'
const DELETE_RUN_ID = 'run-delete'
const RESET_NOTICE_ID = 'run-reset-notice'
const DELETED_NOTICE_ID = 'run-deleted-notice'

function byId(id: string): HTMLElement | null {
  return document.getElementById(id)
}

/** After a Reset its notice, and after its Undo "Reset run" again. */
const AFTER_RESET: FocusTargets = () => [byId(RESET_NOTICE_ID), byId(RESET_RUN_ID)]
/** After a Delete its notice, and after its Undo "Delete run" again. */
const AFTER_DELETE: FocusTargets = () => [byId(DELETED_NOTICE_ID), byId(DELETE_RUN_ID)]

/** "Reset run" and "Delete run", with their boxes. Nothing while the run goes, or for a Viewer. */
export function RunChangeButtons({ run, ended }: { run: RunMarks; ended: boolean }) {
  const canChange = useCanWrite('lead_finder.results')
  const [box, setBox] = useState<'reset' | 'delete' | null>(null)
  if (!canChange || !ended) return null
  const runIds = [run.id]
  return (
    <>
      {run.reset_at || run.deleted_at ? null : (
        <Button
          id={RESET_RUN_ID}
          type="button"
          variant="outline"
          onClick={() => {
            setBox('reset')
          }}
        >
          <RotateCcw aria-hidden="true" />
          {RESET_RUN}
        </Button>
      )}
      {run.deleted_at ? null : (
        <Button
          id={DELETE_RUN_ID}
          type="button"
          variant="outline"
          onClick={() => {
            setBox('delete')
          }}
        >
          <Trash2 aria-hidden="true" />
          {DELETE_RUN}
        </Button>
      )}
      <ResetBox
        runIds={runIds}
        open={box === 'reset'}
        onOpenChange={(open) => {
          setBox(open ? 'reset' : null)
        }}
        focusAfter={AFTER_RESET}
      />
      <DeleteRunsBox
        runIds={runIds}
        open={box === 'delete'}
        onOpenChange={(open) => {
          setBox(open ? 'delete' : null)
        }}
        focusAfter={AFTER_DELETE}
      />
    </>
  )
}

function Notice({
  id,
  label,
  head,
  note,
  children,
}: {
  id: string
  label: string
  head: string
  note: string
  children?: ReactNode
}) {
  return (
    // The focus lands here after the change it tells of.
    <Card id={id} tabIndex={-1} aria-label={label} role="region">
      <CardContent className="flex flex-col gap-3 pt-6 text-ui sm:flex-row sm:items-center">
        <p className="min-w-0 flex-1">
          <span className="font-semibold">{head}.</span> {note}
        </p>
        {children}
      </CardContent>
    </Card>
  )
}

/**
 * What was done to the run, by whom, and Restore. Nothing for a run that is neither. Restore sends
 * once at a time (`useOnce`); then the focus goes to the button that comes back, else the other
 * notice, or back to Restore if the server said no.
 */
export function RunChangeNotices({ run }: { run: RunMarks }) {
  const canChange = useCanWrite('lead_finder.results')
  const isAdmin = useIsAdmin()
  const actions = useRunActions()
  const once = useOnce()
  const restoreDeleted = useRef<HTMLButtonElement>(null)
  const restoreReset = useRef<HTMLButtonElement>(null)
  if (!run.reset_at && !run.deleted_at) return null
  return (
    <>
      {run.deleted_at ? (
        <Notice
          id={DELETED_NOTICE_ID}
          label="This run is deleted"
          head={deletedLabel(run.deleted_at, run.deleted_by_name)}
          note={DELETED_NOTE}
        >
          {canChange && isAdmin ? (
            <Button
              ref={restoreDeleted}
              type="button"
              variant="outline"
              aria-label={restoreDeletedLabel('this run')}
              disabled={once.busy}
              onClick={() => {
                once.run(
                  () => actions.restore([run.id]),
                  () => [byId(DELETE_RUN_ID), restoreDeleted.current, byId(RESET_NOTICE_ID)],
                )
              }}
            >
              <Undo2 aria-hidden="true" />
              {RESTORE}
            </Button>
          ) : (
            <p className="text-muted-foreground">{ASK_AN_ADMIN}</p>
          )}
        </Notice>
      ) : null}
      {run.reset_at ? (
        <Notice
          id={RESET_NOTICE_ID}
          label="This run is reset"
          head={resetLabel(run.reset_at, run.reset_by_name)}
          note={RESET_NOTE}
        >
          {canChange ? (
            <Button
              ref={restoreReset}
              type="button"
              variant="outline"
              aria-label={restoreResetLabel('this run')}
              disabled={once.busy}
              onClick={() => {
                once.run(
                  () => actions.restoreReset([run.id]),
                  () => [byId(RESET_RUN_ID), restoreReset.current, byId(DELETED_NOTICE_ID)],
                )
              }}
            >
              <Undo2 aria-hidden="true" />
              {RESTORE}
            </Button>
          ) : null}
        </Notice>
      ) : null}
    </>
  )
}
