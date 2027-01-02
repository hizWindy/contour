/**
 * What is inside a booking's message (PLAN-V41 T1-2, `message.tsx`): its words with the bar that
 * empties, and its button with the seconds beside it. Two buttons (T1-6) go under the words.
 */
import { ExternalLink, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { CountdownBar } from '@/components/countdown'
import { Button } from '@/components/ui/button'
import { useCountdownSeconds } from '@/hooks/useCountdownSeconds'
import { cn } from '@/lib/utils'
import { useHandFocus } from './hand-focus'
import { HoldUndo } from './hold-undo'
import type { Phase } from './way'

/** The seconds left, as a number. The words that say them once are in the message's own text. */
function Seconds({ ms }: { ms: number }) {
  const left = useCountdownSeconds(ms)
  return (
    <span aria-hidden="true" data-slot="booking-seconds" className="tabular-nums">
      {left}
    </span>
  )
}

/** The buttons' place in the message, which takes the focus when a button goes with it. */
function Acts({
  className = 'ml-auto shrink-0 items-center gap-3 pl-2',
  children,
}: {
  className?: string
  children: ReactNode
}) {
  const ref = useHandFocus<HTMLSpanElement>((gone) =>
    gone.closest<HTMLElement>('[data-sonner-toast]'),
  )
  return (
    <span ref={ref} className={cn('flex', className)}>
      {children}
    </span>
  )
}

/** Undo, with the seconds left while they run (`holdMs`). */
export function UndoAct({ holdMs, onUndo }: { holdMs: number | null; onUndo: () => void }) {
  return (
    <Acts>
      {holdMs === null ? null : <Seconds ms={holdMs} />}
      <HoldUndo variant="default" size="sm" onUndo={onUndo} />
    </Acts>
  )
}

/**
 * Any other button on its own: Finish, Open, Open Calendar and Open in Outlook. The last one leaves
 * Contour (`href`), so it is a link that opens in a new tab.
 */
export function OneAct({
  label,
  href,
  onPress,
}: {
  label: string
  href?: string
  onPress: () => void
}) {
  return (
    <Acts>
      {href === undefined ? (
        <Button type="button" size="sm" onClick={onPress}>
          {label}
        </Button>
      ) : (
        <Button asChild size="sm">
          <a href={href} target="_blank" rel="noreferrer" onClick={onPress}>
            <ExternalLink aria-hidden="true" />
            {label}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </Button>
      )}
    </Acts>
  )
}

/**
 * Two buttons, the main one first: Try again and Check Calendar. They have a row of their own under
 * the words, since beside them there is no room for the words on a phone.
 */
export function TwoActs({ acts }: { acts: readonly { label: string; onPress: () => void }[] }) {
  return (
    <Acts className="mt-1 flex-wrap gap-2">
      {acts.map(({ label, onPress }, index) => (
        <Button
          key={label}
          type="button"
          size="sm"
          variant={index === 0 ? 'default' : 'outline'}
          onClick={onPress}
        >
          {label}
        </Button>
      ))}
    </Acts>
  )
}

/** One line under the title. `isClash`: what else is on then, with the sign it has on the card. */
export interface MessageLine {
  words: string
  isClash: boolean
}

/** The lines under the title. `holdMs`: the bar empties over it, once. `heard`: said, not shown. */
export function MessageWords({
  phase,
  lines,
  holdMs,
  heard,
}: {
  phase: Phase
  lines: readonly MessageLine[]
  holdMs: number | null
  heard: string | null
}) {
  return (
    <span data-slot="booking-message" data-phase={phase} className="flex flex-col gap-1">
      {heard === null ? null : <span className="sr-only">{heard}</span>}
      {lines.map(({ words, isClash }) =>
        isClash ? (
          <span key={words} className="flex items-start gap-1.5 text-review-ink">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{words}</span>
          </span>
        ) : (
          <span key={words} className="break-words">
            {words}
          </span>
        ),
      )}
      {holdMs === null ? null : <CountdownBar ms={holdMs} className="mt-1" />}
    </span>
  )
}
