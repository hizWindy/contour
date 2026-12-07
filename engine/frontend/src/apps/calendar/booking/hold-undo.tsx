/**
 * Undo, in the 5-second hold of a card (PLAN-V35 T6-4 and T6-8). It takes the focus and the place
 * of the button that started the hold, so the second press of a double Enter or a double tap lands
 * on it. That press must change nothing: a double press sends once.
 *
 * - It takes no press for its first 400 ms.
 * - A key held down since the press that started the hold never undoes it.
 * - Esc, and a spoken "cancel", undo at once: they aren't a second press of the same key.
 *
 * It is drawn only while the hold runs, so its own first moment is the hold's.
 */
import { useLayoutEffect, useRef, type Ref } from 'react'
import { Button } from '@/components/ui/button'
import { UNDO } from './words'

/** Undo takes no press this soon after the hold starts. */
export const UNDO_GUARD_MS = 400

export function HoldUndo({
  onUndo,
  ref,
}: {
  onUndo: () => void
  ref?: Ref<HTMLButtonElement>
}) {
  const shownAt = useRef(0)
  useLayoutEffect(() => {
    shownAt.current = Date.now()
  }, [])
  return (
    <Button
      ref={ref}
      type="button"
      variant="outline"
      data-slot="hold-undo"
      onKeyDown={(event) => {
        if (event.repeat) event.preventDefault()
      }}
      onClick={() => {
        if (Date.now() - shownAt.current < UNDO_GUARD_MS) return
        onUndo()
      }}
    >
      {UNDO}
    </Button>
  )
}
