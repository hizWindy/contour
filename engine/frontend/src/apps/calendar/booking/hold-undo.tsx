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
import { useEffect, useRef, type ComponentProps, type Ref } from 'react'
import { Button } from '@/components/ui/button'
import { UNDO } from './words'

/** Undo takes no press this soon after the hold starts. */
export const UNDO_GUARD_MS = 400

export function HoldUndo({
  onUndo,
  ref,
  variant = 'outline',
  size,
}: {
  onUndo: () => void
  ref?: Ref<HTMLButtonElement>
  /** In a message it looks as the other messages' Undo does. */
  variant?: ComponentProps<typeof Button>['variant']
  size?: ComponentProps<typeof Button>['size']
}) {
  // A timer, not the clock: it holds whatever the computer's clock does meanwhile.
  const ready = useRef(false)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      ready.current = true
    }, UNDO_GUARD_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [])
  return (
    <Button
      ref={ref}
      type="button"
      variant={variant}
      size={size}
      data-slot="hold-undo"
      onKeyDown={(event) => {
        if (event.repeat) event.preventDefault()
      }}
      onClick={() => {
        if (!ready.current) return
        onUndo()
      }}
    >
      {UNDO}
    </Button>
  )
}
