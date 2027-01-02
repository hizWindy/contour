/**
 * The Calendar look for a month, on a laptop (PLAN-V41 T2-2, choice 16): the month's whole weeks,
 * Monday first, in the same box as the week's grid. So nothing on the page moves when a month loads
 * or changes, or when the time changes from Week. The box scrolls inside itself when the weeks are
 * taller than it is, and the names of the days stay at its top.
 *
 * - **Each day shows three events,** in the order of the day, then "+2 more", which opens that day
 *   in Day. A client meeting is never behind "+2 more" while another event shows
 *   (`layout.ts`, `monthLines`).
 * - **The days around the month** are there, a shade darker, with their events.
 * - **Today** has its date in the accent's tint, and the word for a screen reader.
 * - **By keyboard:** Tab, or J and K, goes through the events and each "+2 more", a day at a time.
 * - **A day's empty room** does nothing yet: a click there will open the booking form on that day
 *   (T2-10).
 */
import { useAfterActive } from '@/lib/use-after'
import { cn } from '@/lib/utils'
import { EventButton, NameLine } from './event-box'
import { dayLists, monthLines, type DayList, type WeekLayout } from './layout'
import { dateNumber, longDay, shortDay, shortTimeWords, shortWeekday } from './time'
import { gridLabel, LOADING, onDay, plusMore } from './view-words'
import { TODAY } from './words'

/** One line of words in a day. */
const LINE = 'h-5 touch:h-11'

/** Which days show still grey lines while a month loads, by their place from the first Monday. */
const PENDING_CELLS: ReadonlySet<number> = new Set([1, 3, 8, 9, 11, 15, 17, 22, 24, 25])

function MonthCell({
  day,
  zone,
  inMonth,
  isToday,
  grey,
  onOpenDay,
}: {
  day: DayList
  zone: string
  inMonth: boolean
  isToday: boolean
  /** Still loading, with a grey line to show. */
  grey: boolean
  onOpenDay: (day: string) => void
}) {
  const { lines, more } = monthLines(day)
  const headId = `calendar-month-${day.day}`
  const first = day.day.endsWith('-01')
  return (
    <li
      data-day={day.day}
      data-outside={inMonth ? undefined : ''}
      className={cn(
        'flex min-h-28 min-w-0 flex-col gap-px border-t border-l px-1 pt-1 pb-1.5 nth-[-n+7]:border-t-0 nth-[7n+1]:border-l-0',
        inMonth ? undefined : 'bg-background',
      )}
    >
      <h3 id={headId} className="flex h-6 items-center px-1 text-caption font-normal">
        <span
          aria-hidden="true"
          data-today={isToday ? '' : undefined}
          className={cn(
            'flex h-5.5 min-w-5.5 items-center justify-center rounded-md tabular-nums',
            inMonth ? 'text-foreground' : 'text-muted-foreground',
            isToday && 'bg-accent-soft font-semibold text-accent-ink',
            first && 'px-1',
          )}
        >
          {/* The 1st says its month, so the edge of the month is in words too. */}
          {first ? shortDay(day.day).split(' ').slice(1).join(' ') : dateNumber(day.day)}
        </span>
        <span className="sr-only">
          {longDay(day.day)}
          {isToday ? `, ${TODAY.toLowerCase()}` : ''}
        </span>
      </h3>
      {grey ? (
        <span
          aria-hidden="true"
          data-slot="pending-block"
          className="h-5 w-4/5 animate-in rounded-md bg-muted duration-150 fade-in-0"
        />
      ) : null}
      {lines.length > 0 ? (
        <ul aria-labelledby={headId} className="flex min-w-0 flex-col gap-px">
          {lines.map(({ event, start }) => (
            <li key={event.id} className="flex min-w-0">
              <EventButton event={event} zone={zone} className={cn(LINE, 'justify-center px-1')}>
                <NameLine
                  event={event}
                  before={start === null ? undefined : shortTimeWords(start)}
                />
              </EventButton>
            </li>
          ))}
        </ul>
      ) : null}
      {more > 0 ? (
        <button
          type="button"
          data-calendar-event=""
          data-slot="month-more"
          className={cn(
            LINE,
            'mt-px flex w-full items-center rounded-md px-1 text-left text-caption text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
          onClick={() => {
            onOpenDay(day.day)
          }}
        >
          {plusMore(more)} <span className="sr-only">{onDay(longDay(day.day))}</span>
        </button>
      ) : null}
    </li>
  )
}

export interface MonthGridProps {
  /** The month's whole weeks, with their events. */
  layout: WeekLayout
  /** The month's own days. */
  days: readonly string[]
  zone: string
  today: string
  pending: boolean
  /** The month in words, for a screen reader: "December 2026". */
  label: string
  onOpenDay: (day: string) => void
  /** The box's height, the same as the week's. */
  className: string
}

export function MonthGrid({
  layout,
  days,
  zone,
  today,
  pending,
  label,
  onOpenDay,
  className,
}: MonthGridProps) {
  const blocks = useAfterActive(pending)
  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={gridLabel('month', label)}
      aria-busy={pending || undefined}
      data-slot="month-grid"
      className={cn('relative overflow-y-auto rounded-lg border bg-card', className)}
    >
      {pending ? (
        <span role="status" className="sr-only">
          {LOADING.month}
        </span>
      ) : null}
      {/* Each day's own heading says its weekday, so these are for the eye. */}
      <div aria-hidden="true" className="sticky top-0 z-20 grid grid-cols-7 border-b bg-card">
        {layout.days.slice(0, 7).map((day) => (
          <span key={day} className="px-2 py-1.5 text-caption text-muted-foreground">
            {shortWeekday(day)}
          </span>
        ))}
      </div>
      <ol className="grid grid-cols-7">
        {dayLists(layout).map((day, index) => (
          <MonthCell
            key={day.day}
            day={day}
            zone={zone}
            inMonth={days.includes(day.day)}
            isToday={day.day === today}
            grey={blocks && PENDING_CELLS.has(index)}
            onOpenDay={onOpenDay}
          />
        ))}
      </ol>
    </div>
  )
}
