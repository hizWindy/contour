/**
 * The button a booking came from, while the booking is on its way (PLAN-V41 T1-2, choice 2): a call
 * note's "Book it", a free time in call prep, and Move on a booked meeting. It is off and says
 * "Booking…" until the booking ends, or "Not confirmed yet" while nobody knows. A second card for
 * the same meeting would have a second key, and the server would refuse it (T1-6).
 *
 * Off as a busy button is (DESIGN.md "A busy button keeps the focus"): dimmed and `aria-disabled`,
 * never `disabled`. The card closes onto it, so it has the focus. It keeps its width, so nothing
 * beside it moves.
 */
import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function SourceButton({
  off,
  className,
  onClick,
  children,
  ...props
}: ComponentProps<typeof Button> & {
  /** What it says while it is off (`offWords`). Null: it is on. */
  off: string | null
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      {...props}
      aria-disabled={off === null ? undefined : true}
      className={cn('aria-disabled:opacity-50', className)}
      onClick={(event) => {
        if (off === null) onClick?.(event)
      }}
    >
      {off === null ? (
        children
      ) : (
        <span className="grid justify-items-center">
          <span aria-hidden="true" className="invisible col-start-1 row-start-1">
            {children}
          </span>
          <span className="col-start-1 row-start-1">{off}</span>
        </span>
      )}
    </Button>
  )
}
