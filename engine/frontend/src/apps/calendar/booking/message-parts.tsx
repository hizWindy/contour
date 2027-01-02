/**
 * What is inside a booking's message (PLAN-V41 T1-2, `message.tsx`): its words with the bar that
 * empties, and its one button with the seconds beside it.
 */
import type { ReactNode } from 'react'
import { CountdownBar } from '@/components/countdown'
import { Button } from '@/components/ui/button'
import { useCountdownSeconds } from '@/hooks/useCountdownSeconds'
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

/** The button's place in the message, which takes the focus when the button goes with it. */
function Acts({ children }: { children: ReactNode }) {
  const ref = useHandFocus<HTMLSpanElement>((gone) =>
    gone.closest<HTMLElement>('[data-sonner-toast]'),
  )
  return (
    <span ref={ref} className="ml-auto flex shrink-0 items-center gap-3 pl-2">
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

/** Any other button: Try again, Finish, Open and Open Calendar. */
export function OneAct({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Acts>
      <Button type="button" size="sm" onClick={onPress}>
        {label}
      </Button>
    </Acts>
  )
}

/** The lines under the title. `holdMs`: the bar empties over it, once. `heard`: said, not shown. */
export function MessageWords({
  phase,
  lines,
  holdMs,
  heard,
}: {
  phase: Phase
  lines: readonly string[]
  holdMs: number | null
  heard: string | null
}) {
  return (
    <span data-slot="booking-message" data-phase={phase} className="flex flex-col gap-1">
      {heard === null ? null : <span className="sr-only">{heard}</span>}
      {lines.map((line) => (
        <span key={line} className="break-words">
          {line}
        </span>
      ))}
      {holdMs === null ? null : <CountdownBar ms={holdMs} className="mt-1" />}
    </span>
  )
}
