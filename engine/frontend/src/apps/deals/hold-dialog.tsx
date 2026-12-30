/**
 * One dialog for a send to HubSpot from a deal's page (PLAN-V29 choices 34 and 35): Update
 * HubSpot (a review's fills) and Make it a task (its email as a task). Each goes the same way,
 * as Results' bulk add does:
 *
 * 1. **The preview:** what HubSpot would get. Nothing is written.
 * 2. **The 5-second hold** with Undo, which takes the focus: "Updating HubSpot in 5 s." Undo, or
 *    Esc, sends nothing and comes back to the preview. Closing the dialog sends nothing either.
 *    Undo takes the send button's place, so the second press of a double Enter or a double click
 *    lands on it: it takes no press for its first 400 ms, nor a key held down, so a double press
 *    sends once (PLAN-V40 T3-2, as the calendar's `HoldUndo` does). Esc still undoes at once.
 * 3. **The send,** then what happened, said once in the dialog's one live region.
 *
 * While it sends, the dialog stays open: Esc does nothing until it is done.
 *
 * It has no trigger of its own, so as it closes the page puts the focus back on the button that
 * opened it (`focusBack`, WCAG 2.4.3): Esc, Cancel and Close left it on the page's body (the
 * PLAN-V29 M1 browser check).
 */
import { Send } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { UNDO_GUARD_MS } from '@/apps/calendar/booking/hold-undo'
import { Countdown } from '@/components/countdown'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { DialogHold } from './use-hold'
import { UNDO } from './words'

export type SendPhase = 'preview' | 'hold' | 'sending' | 'done'

export interface HoldDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** A short name for the ids inside, like "fills". */
  slot: string
  title: string
  description: string
  phase: SendPhase
  hold: DialogHold
  ms: number
  /** The hold's line, counting down. */
  holdWords: (seconds: number) => string
  /** The send button's words, like "Update HubSpot". */
  confirm: string
  canSend: boolean
  /** Why the send button is off, when it is: its id in `children`. */
  offReason?: string
  /** Runs once the hold is over. */
  onSend: () => void
  /** What happened, once done: said once. */
  summary: string
  /**
   * As the dialog closes: puts the focus back on what opened it, and says true. Left out, or
   * false: the dialog's own way, which, with no trigger, leaves it on the page's body.
   */
  focusBack?: () => boolean
  children: ReactNode
}

export function HoldDialog({
  open,
  onOpenChange,
  slot,
  title,
  description,
  phase,
  hold,
  ms,
  holdWords,
  confirm,
  canSend,
  offReason,
  onSend,
  summary,
  focusBack,
  children,
}: HoldDialogProps) {
  const sendRef = useRef<HTMLButtonElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const lastPhase = useRef<SendPhase>(phase)
  // Undo takes presses once the hold has run 400 ms: a double press's second press changes nothing.
  const undoReady = useRef(false)
  useEffect(() => {
    if (phase !== 'hold') return
    undoReady.current = false
    const timer = window.setTimeout(() => {
      undoReady.current = true
    }, UNDO_GUARD_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [phase])

  // The focus follows the step: Undo while the hold runs, the send button after Undo, Close at
  // the end.
  useEffect(() => {
    const before = lastPhase.current
    lastPhase.current = phase
    if (phase === before) return
    if (phase === 'hold') undoRef.current?.focus()
    else if (phase === 'done') closeRef.current?.focus()
    else if (phase === 'preview' && before === 'hold') sendRef.current?.focus()
  }, [phase])

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        // Nothing closes the dialog while it sends. Closing it in the hold sends nothing.
        if (!next && phase === 'sending') return
        if (!next) hold.stop()
        onOpenChange(next)
      }}
    >
      <AlertDialogContent
        className="sm:max-w-xl"
        onEscapeKeyDown={(event) => {
          if (phase === 'hold') {
            event.preventDefault()
            hold.undo()
          } else if (phase === 'sending') {
            event.preventDefault()
          }
        }}
        onCloseAutoFocus={(event) => {
          if (focusBack?.()) event.preventDefault()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex max-h-[55vh] min-h-0 flex-col gap-4 overflow-auto">{children}</div>
        {/* The one live region: what happened, said once. */}
        <p
          role="status"
          aria-live="polite"
          data-slot={`${slot}-summary`}
          className={summary ? 'text-ui font-semibold' : 'sr-only'}
        >
          {summary}
        </p>
        <AlertDialogFooter>
          {phase === 'hold' ? (
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center">
              <div id={`${slot}-hold`} className="min-w-0 flex-1 text-ui">
                <Countdown ms={ms} words={holdWords} slot={`${slot}-hold`} />
              </div>
              <Button
                ref={undoRef}
                type="button"
                variant="outline"
                aria-describedby={`${slot}-hold`}
                onKeyDown={(event) => {
                  // A key held down since the press that started the hold never undoes it.
                  if (event.repeat) event.preventDefault()
                }}
                onClick={() => {
                  if (!undoReady.current) return
                  hold.undo()
                }}
              >
                {UNDO}
              </Button>
            </div>
          ) : phase === 'done' ? (
            <AlertDialogCancel ref={closeRef}>Close</AlertDialogCancel>
          ) : (
            <>
              <AlertDialogCancel disabled={phase === 'sending'}>Cancel</AlertDialogCancel>
              <Button
                ref={sendRef}
                type="button"
                disabled={!canSend || phase === 'sending'}
                aria-describedby={canSend ? undefined : offReason}
                onClick={() => {
                  hold.start(onSend)
                }}
              >
                <Send aria-hidden="true" />
                {phase === 'sending' ? 'Sending.' : confirm}
              </Button>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
