/**
 * The Calendar look (PLAN-V41 T2-2, choices 12, 13 and 16): my own Outlook events and my client
 * meetings, for a day, a week or a month.
 *
 * - **On a laptop** (from 1024px) a grid: hour by hour for a day or a week (`week.tsx`), and the
 *   month's weeks for a month (`month.tsx`). All three sit in a box of the same height, so nothing
 *   on the page moves when the time changes.
 * - **On anything narrower** a list by day, for each of the three (`day-list.tsx`).
 * - **J and K** go through the events in any of them, and one that is drawn again keeps its focus.
 * - **An empty time** opens the booking form in any of them, for someone who can book
 *   (`empty-times.tsx`, T2-10).
 */
import { useMediaQuery } from '@/lib/use-media-query'
import type { BookAt } from './book-time'
import { DayList } from './day-list'
import { layoutWeek } from './layout'
import { UnderTheGrid } from './legend'
import type { WeekEvent } from './marks'
import { MonthGrid } from './month'
import { useEventKeys } from './page-keys'
import { askedDays, GRID, periodWords, type Period } from './view'
import { emptyWords } from './view-words'
import { WeekGrid } from './week'

/**
 * The box of every grid: the same in Day, Week and Month, and while one loads. It gives way to the
 * rows over it, inside the height the page gives this look (`index.tsx`, `ONE_SCREEN`).
 */
const GRID_BOX = 'h-[38rem] min-h-80'

export interface CalendarLookProps {
  period: Period
  /** What is on the days, with what is on its way. Empty while it loads. */
  events: readonly WeekEvent[]
  /** The person's Outlook time zone. */
  zone: string
  /** The working day, in minutes since midnight. Null while it isn't known. */
  dayStart: number | null
  dayEnd: number | null
  today: string
  nowMinutes: number
  pending: boolean
  /** Outlook's events are among them: an empty look then says so of Outlook. */
  outlook: boolean
  /** Some client meetings may be missing: an empty look then doesn't say that there are none. */
  missing: boolean
  /** How often "Today" was pressed: a list brings today to the top each time. */
  toToday: number
  onOpenDay: (day: string) => void
  /** Opens the booking form on a day, or a time of it. Null: this person can't book now. */
  onBook: BookAt | null
}

export function CalendarLook({
  period,
  events,
  zone,
  dayStart,
  dayEnd,
  today,
  nowMinutes,
  pending,
  outlook,
  missing,
  toToday,
  onOpenDay,
  onBook,
}: CalendarLookProps) {
  const grid = useMediaQuery(GRID)
  const { box, onFocus, onBlur } = useEventKeys()
  const { span } = period
  const label = periodWords(period)
  const empty = emptyWords(span, { outlook, missing })
  // A month's grid is drawn in whole weeks; everything else has only its own days.
  const layout = layoutWeek(
    events,
    grid && span === 'month' ? askedDays(period) : period.days,
    zone,
  )
  const shared = { layout, zone, today, pending, label, onBook }
  return (
    <div
      ref={box}
      data-slot="week-view"
      data-span={span}
      className="flex min-h-0 flex-col gap-3"
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {!grid ? (
        <DayList {...shared} span={span} empty={empty} toToday={toToday} />
      ) : span === 'month' ? (
        <MonthGrid {...shared} days={period.days} onOpenDay={onOpenDay} className={GRID_BOX} />
      ) : (
        <WeekGrid
          {...shared}
          // Each day and each week opens at the working day again.
          key={span}
          span={span}
          dayStart={dayStart}
          dayEnd={dayEnd}
          nowMinutes={nowMinutes}
          className={GRID_BOX}
        />
      )}
      {grid ? <UnderTheGrid layout={layout} pending={pending} empty={empty} /> : null}
    </div>
  )
}
