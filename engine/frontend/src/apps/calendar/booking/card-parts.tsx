/**
 * Small parts that the booking card's sections share (`booking-card.tsx`, `where-part.tsx`,
 * `about-part.tsx`): a section with its title, what is missing, and a quiet line.
 */
import { Info, TriangleAlert } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import type { BookingDraftProblem } from '@/api/hooks/bookings'

/** 16px text on a touch screen, so an iPhone doesn't zoom in on focus. */
export const TOUCH_TEXT = 'touch:text-body max-sm:text-body'

/** What is missing or wrong, by its part, in the server's own sentences. */
export function Problems({ problems }: { problems: readonly BookingDraftProblem[] }) {
  if (problems.length === 0) return null
  return (
    <ul data-slot="booking-problems" className="flex flex-col gap-1">
      {problems.map((problem) => (
        <li key={problem.code} className="flex items-start gap-2 text-ui text-review-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{problem.words}</span>
        </li>
      ))}
    </ul>
  )
}

/** What to know before booking, in quiet words. It stops nothing (PLAN-V41 T2-8). */
export function Note({ children }: { children: ReactNode }) {
  return (
    <p data-slot="booking-note" className="flex items-start gap-2 text-ui text-muted-foreground">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  )
}

export function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="text-ui font-semibold text-foreground">
        {title}
      </h3>
      {children}
    </section>
  )
}
