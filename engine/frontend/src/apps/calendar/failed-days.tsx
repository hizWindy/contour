/**
 * The message in the days' place when they couldn't be loaded, in any look (PLAN-V41 T2-2 and
 * T2-11). It stays while "Try again" works, and its button keeps the focus. When it goes, the days'
 * heading has the focus.
 */
import { ErrorState } from '@/components/error-state'
import { useHandFocus } from './booking/hand-focus'

/** What "Try again" on this page needs, in the message and in the line over the days (`line.tsx`). */
export interface TryAgain {
  /** It is being asked for again: the button is dimmed, and a second press does nothing. */
  busy: boolean
  again: () => void
  /** Where the focus goes as the button leaves with it. */
  next: () => HTMLElement | null
}

export function FailedDays({
  error,
  context,
  retry: { busy, again, next },
}: {
  error: unknown
  context: string
  retry: TryAgain
}) {
  const ref = useHandFocus<HTMLDivElement>(next)
  return (
    <div ref={ref}>
      <ErrorState error={error} context={context} busy={busy} onRetry={again} />
    </div>
  )
}
