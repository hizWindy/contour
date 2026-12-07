/**
 * Calendar on Home (PLAN-V35 T6-9, choice 47): a card with the next few events, today's or the
 * next working day's, and a Connect prompt for someone not connected yet.
 *
 * - **In the first visit:** only this frame: the title and "Open", drawn at once. The lines load
 *   late (`home-lines.tsx`), so Calendar's hooks and its time zone code stay out of the first
 *   visit, as the tab's own do (`module.tsx`).
 * - **The body's room is kept** while the lines come and whatever they hold: the day's name and
 *   three rows (`home-shape.ts`), still, and grey only after 200ms.
 * - **No colour of its own:** its tile is Stone, as on the menu.
 *
 * "Book a meeting" isn't on Home yet: it comes with the booking card (T6-4), as a quick action.
 */
import { ArrowRight, CalendarDays } from 'lucide-react'
import { lazy, Suspense, type ComponentType } from 'react'
import { Link } from 'react-router'
import { Card } from '@/components/ui/card'
import { useAfter } from '@/lib/use-after'
import { cn } from '@/lib/utils'
import type { CalendarLinesProps } from './home-lines'
import { BODY, DAY_LINE, HOME_ROWS, ROW } from './home-shape'
import { CALENDAR, CALENDAR_PATH, LOADING_CALENDAR, OPEN_CALENDAR } from './words'

const TITLE_ID = 'home-calendar'

/** The lines' room while they come: the day's name and three rows, grey after 200ms. */
function CalendarPending() {
  const shown = useAfter()
  return (
    <div role="status" className={BODY}>
      <span className="sr-only">{LOADING_CALENDAR}</span>
      <span aria-hidden="true" className={DAY_LINE}>
        <span
          className={cn('mb-0.5 block h-3.5 w-16 rounded-sm bg-muted', !shown && 'invisible')}
        />
      </span>
      {Array.from({ length: HOME_ROWS }, (_, index) => (
        <span key={index} aria-hidden="true" className={cn(ROW, 'items-center')}>
          <span className={cn('block h-4 w-16 rounded-sm bg-muted', !shown && 'invisible')} />
          <span className={cn('block h-4 w-1/2 rounded-sm bg-muted', !shown && 'invisible')} />
        </span>
      ))}
    </div>
  )
}

/** The lines' code couldn't be downloaded (an old file gone after a deploy): "Open" still works. */
function NoLines() {
  return <div className={BODY} />
}

const CalendarLines = lazy(async (): Promise<{ default: ComponentType<CalendarLinesProps> }> => {
  try {
    return await import('./home-lines')
  } catch {
    return { default: NoLines }
  }
})

export function CalendarHomeCard() {
  const pending = <CalendarPending />
  return (
    <Card role="region" aria-labelledby={TITLE_ID} className="h-full gap-4 pb-0">
      <div className="flex items-center gap-3 px-6">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground"
        >
          <CalendarDays className="size-5" />
        </span>
        <h2 id={TITLE_ID} className="flex-1 text-section font-semibold text-foreground">
          {CALENDAR}
        </h2>
        <Link
          to={CALENDAR_PATH}
          aria-label={OPEN_CALENDAR}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline"
        >
          Open
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
      <Suspense fallback={pending}>
        <CalendarLines pending={pending} />
      </Suspense>
    </Card>
  )
}
