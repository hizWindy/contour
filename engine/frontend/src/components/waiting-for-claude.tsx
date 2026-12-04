/**
 * "Waiting for Claude: 1 ahead of you." (PLAN-V26 T1-2): a prep or a Research again that waits for
 * a place in its lane. The backend names a number only after a second's wait, so work that starts
 * at once never shows the words.
 *
 * The count can fall while it waits. The line follows it, but a screen reader hears only the first
 * one: the live part keeps that text until the wait is over. The live part is always in the page,
 * because one added together with its words often isn't read. It has no role, so it isn't taken
 * for the screen's own status line.
 *
 * Inside the "AI is working" piece (PLAN-V31 T2-1), the piece says the wait in its own one line,
 * so it turns the live part off (`announce`) and the line is read like any other text.
 */
import { useState } from 'react'
import { waitWords } from '@/components/ai-working/words'
import { cn } from '@/lib/utils'

export function WaitingForClaude({
  ahead,
  announce = true,
  className,
}: {
  ahead: number | null | undefined
  /** Says the wait in a live part of its own. False when the part around it says it. */
  announce?: boolean
  className?: string
}) {
  const now = ahead ?? null
  const [heard, setHeard] = useState(now)
  if ((now === null) !== (heard === null)) setHeard(now) // a wait began or ended
  return (
    <>
      {now !== null ? (
        <p
          aria-hidden={announce ? 'true' : undefined}
          className={cn('text-caption text-foreground', className)}
        >
          {waitWords(now)}
        </p>
      ) : null}
      {announce ? (
        <p aria-live="polite" aria-atomic="true" className="sr-only">
          {heard !== null && now !== null ? waitWords(heard) : ''}
        </p>
      ) : null}
    </>
  )
}
