/**
 * The Calendar look as a list by day (PLAN-V41 T2-2, choice 16): what a phone shows for a day, a
 * week or a month, and any screen narrower than a grid needs. Every word is on the screen, so
 * nothing needs a press.
 *
 * - **A client meeting** has a bar down its left side, its company first, and its step in words. My
 *   own booking has its Brief, Move and Cancel in its row; any other has "Open".
 * - **A day with nothing** says so in a day or a week. A month leaves those days out, so it stays
 *   short.
 * - **Today** is marked with the word. "Today" and T bring its heading to the top of the screen.
 * - **Each day from today on has "Book"** at the end of its heading (T2-10): a list has no empty
 *   times to press.
 * - **By keyboard:** J and K move through the rows, and Enter opens the one they are on.
 */
import { useEffect, useRef, type KeyboardEvent } from 'react'
import { EmptyState } from '@/components/empty-state'
import { useAfterActive } from '@/lib/use-after'
import { cn } from '@/lib/utils'
import type { BookAt } from './book-time'
import { BookDay } from './empty-times'
import { EventButtons, MarkLine } from './event-box'
import { eventName, eventSummary, pieceWords } from './event-words'
import { dayLists, eventCount, type DayList as Day, type WeekLayout } from './layout'
import { isClient, type WeekEvent } from './marks'
import { longDay, weekdayWord } from './time'
import type { Span } from './view'
import { LOADING } from './view-words'
import { ALL_DAY, TODAY } from './words'

/** How many days show their shape while a week or a month loads. */
const PENDING_DAYS = 5

/** A day's heading in the list. */
function listHeadId(day: string): string {
  return `calendar-list-${day}`
}

/** Enter on a row that J or K reached presses its first button: the brief, or "Open". */
function openRow(event: KeyboardEvent<HTMLLIElement>): void {
  if (event.key !== 'Enter' || event.target !== event.currentTarget) return
  const first = event.currentTarget.querySelector<HTMLElement>('a, button')
  if (!first) return
  event.preventDefault()
  first.click()
}

/** One row: when, then what, where and its marks. */
function ListRow({ when, event, zone }: { when: string; event: WeekEvent; zone: string }) {
  const client = isClient(event)
  const name = eventName(event)
  return (
    <li
      tabIndex={-1}
      data-calendar-event=""
      data-event-id={event.id}
      data-booked={event.booked_here ? '' : undefined}
      data-step={event.client?.step}
      data-on-its-way={event.onItsWay}
      aria-label={eventSummary(event, zone)}
      onKeyDown={openRow}
      className={cn(
        'flex scroll-my-4 flex-col gap-1 border-l-3 border-l-transparent px-4 py-3 sm:flex-row sm:gap-3',
        (client || event.onItsWay) && 'border-l-accent-strong',
        event.onItsWay && '[border-left-style:dashed]',
      )}
    >
      <span className="shrink-0 text-ui text-muted-foreground tabular-nums sm:w-40">{when}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span
          className={cn(
            'text-ui break-words',
            (client || event.onItsWay) && 'font-semibold',
            event.busy ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {name}
        </span>
        {name !== event.title ? (
          <span className="text-ui break-words text-foreground">{event.title}</span>
        ) : null}
        {event.place ? (
          <span className="text-caption break-words text-muted-foreground">{event.place}</span>
        ) : null}
        <MarkLine event={event} />
        {/* The list has no small card, so a meeting's buttons sit in its row. */}
        <EventButtons event={event} className="pt-1" />
      </span>
    </li>
  )
}

function DayRows({
  day,
  zone,
  isToday,
  onBook,
}: {
  day: Day
  zone: string
  isToday: boolean
  /** Null: nothing can be booked on this day. */
  onBook: BookAt | null
}) {
  const headId = listHeadId(day.day)
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3
          id={headId}
          tabIndex={-1}
          className="flex min-w-0 scroll-mt-20 flex-wrap items-baseline gap-x-2 rounded-sm text-ui font-semibold"
        >
          <span className="text-foreground">{longDay(day.day)}</span>
          {isToday ? (
            <span
              data-today=""
              className="rounded-md bg-accent-soft px-1.5 text-caption text-accent-ink"
            >
              {TODAY}
            </span>
          ) : null}
        </h3>
        {/* Its room comes out of the gaps round it, so the list is no longer for it. */}
        {onBook ? (
          <BookDay day={day.day} onBook={onBook} size="sm" className="-my-1.5 -mr-3 touch:-my-3" />
        ) : null}
      </div>
      {day.allDay.length + day.timed.length === 0 ? (
        <p className="text-ui text-muted-foreground">Nothing on {weekdayWord(day.day)}.</p>
      ) : (
        <ul aria-labelledby={headId} className="divide-y rounded-lg border bg-card">
          {day.allDay.map((bar) => (
            <ListRow key={bar.event.id} when={ALL_DAY} event={bar.event} zone={zone} />
          ))}
          {day.timed.map((piece) => (
            <ListRow
              key={piece.event.id}
              when={pieceWords(piece)}
              event={piece.event}
              zone={zone}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

export interface DayListProps {
  /** The period's own days, with their events. */
  layout: WeekLayout
  span: Span
  zone: string
  today: string
  /** What an empty list says. */
  empty: string
  /** The days in words, for a screen reader. */
  label: string
  pending: boolean
  /** How often "Today" was pressed: each press brings today's heading to the top. */
  toToday: number
  /** Opens the booking form on a day. Null: this person can't book now. */
  onBook: BookAt | null
}

export function DayList({
  layout,
  span,
  zone,
  today,
  empty,
  label,
  pending,
  toToday,
  onBook,
}: DayListProps) {
  const blocks = useAfterActive(pending)
  const brought = useRef(toToday)
  useEffect(() => {
    // Once the days with today in them are here.
    if (toToday === brought.current || pending || !layout.days.includes(today)) return
    brought.current = toToday
    const head = document.getElementById(listHeadId(today))
    head?.scrollIntoView({ block: 'start' })
    head?.focus({ preventScroll: true })
  })
  if (pending) {
    return (
      <div role="status" data-slot="week-list" className="flex flex-col gap-6">
        <span className="sr-only">{LOADING[span]}</span>
        {layout.days.slice(0, PENDING_DAYS).map((day) => (
          <div key={day} aria-hidden="true" className="flex flex-col gap-2">
            <span className="text-ui font-semibold text-foreground">{longDay(day)}</span>
            <span className="flex h-16 items-center rounded-lg border bg-card px-4">
              <span className={cn('h-4 w-2/3 rounded-md bg-muted', !blocks && 'invisible')} />
            </span>
          </div>
        ))}
      </div>
    )
  }
  if (eventCount(layout) === 0) {
    return <EmptyState title={empty} headingLevel={3} />
  }
  const days = dayLists(layout).filter(
    (day) => span !== 'month' || day.day === today || day.allDay.length + day.timed.length > 0,
  )
  return (
    <ol aria-label={label} data-slot="week-list" className="flex flex-col gap-6">
      {days.map((day) => (
        <DayRows
          key={day.day}
          day={day}
          zone={zone}
          isToday={day.day === today}
          onBook={day.day >= today ? onBook : null}
        />
      ))}
    </ol>
  )
}
