/**
 * The 5-second hold inside a dialog (PLAN-V29 choice 34), on the clock every send shares
 * (`lib/hold.ts`, also the Assistant's and Results' bulk add): Undo, or Esc, stops it and nothing
 * is sent. Closing the dialog, or the page, in those 5 seconds sends nothing either. A dialog that
 * says so gives `onLeft`, which then runs once ("How did it go?", PLAN-V41 T3-9).
 */
import { useEffect, useRef, useState } from 'react'
import { HOLD_MS, runHold, type HoldTimer } from '@/lib/hold'

export interface DialogHold {
  /** True while the 5 seconds run. */
  holding: boolean
  /** Starts the hold: `send` runs once at its end, unless it was stopped. */
  start: (send: () => void) => void
  /** Undo: stops it, and nothing is sent. */
  undo: () => void
  /** Stops it without a word (the dialog is closing). */
  stop: () => void
}

export function useDialogHold(ms: number = HOLD_MS, onLeft?: () => void): DialogHold {
  const [holding, setHolding] = useState(false)
  const timer = useRef<HoldTimer | null>(null)
  const left = useRef(onLeft)
  useEffect(() => {
    left.current = onLeft
  })
  // Closing the dialog, or the page, in the 5 seconds sends nothing.
  useEffect(
    () => () => {
      if (timer.current === null) return
      timer.current.stop()
      timer.current = null
      left.current?.()
    },
    [],
  )
  return {
    holding,
    start: (send) => {
      setHolding(true)
      timer.current = runHold({
        ms,
        send: () => {
          timer.current = null
          setHolding(false)
          send()
        },
        onUndo: () => {
          timer.current = null
          setHolding(false)
        },
      })
    },
    undo: () => {
      timer.current?.undo()
    },
    stop: () => {
      timer.current?.stop()
      timer.current = null
      setHolding(false)
    },
  }
}
