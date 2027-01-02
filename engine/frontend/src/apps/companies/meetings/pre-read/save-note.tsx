/**
 * The line under a field that saves when it is left: what went wrong with Try again, too long,
 * saving, or saved. A new word fades in (150ms). It keeps its height, so nothing under it moves.
 *
 * In a file of its own: the pre-read, the weekly report and the thank-you email share it, and a page
 * that needs only this line doesn't fetch the rest of the pre-read (PLAN-V41 T3-4).
 */
import { Button } from '@/components/ui/button'
import type { SaveState } from './use-blank'
import { SAVED, SAVING, TRY_AGAIN } from './words'

export function SaveNote({
  id,
  state,
  problem,
  tooLong,
  onRetry,
}: {
  id: string
  state: SaveState
  problem: string | null
  /** "Too long: 1,050 of 1,000 characters.", or null. */
  tooLong: string | null
  onRetry: () => void
}) {
  if (state === 'failed' && problem) {
    // The field's description is the words only, never the button beside them.
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p id={id} role="alert" className="text-caption text-destructive-ink">
          {problem}
        </p>
        <Button type="button" variant="outline" size="sm" className="touch:h-11" onClick={onRetry}>
          {TRY_AGAIN}
        </Button>
      </div>
    )
  }
  if (tooLong) {
    return (
      <p id={id} className="text-caption text-destructive-ink tabular-nums">
        {tooLong}
      </p>
    )
  }
  const words = state === 'saving' ? SAVING : state === 'saved' ? SAVED : null
  return (
    <p id={id} role="status" className="min-h-5 text-caption text-muted-foreground">
      {words ? (
        <span key={words} className="animate-in duration-150 fade-in-0">
          {words}
        </span>
      ) : null}
    </p>
  )
}
