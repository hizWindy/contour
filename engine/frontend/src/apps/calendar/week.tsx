/**
 * The Calendar look's grid for a day or a week (PLAN-V35 T6-9, choice 47; the day since PLAN-V41
 * T2-2): a person's own Outlook events and their client meetings, hour by hour, in their Outlook's
 * time zone. A laptop draws it, from 1024px; anything narrower gets a list (`day-list.tsx`).
 *
 * - **A column a day and a row an hour,** all 24, in a box of one fixed height that scrolls inside
 *   itself and opens an hour before the working day. So nothing on the page moves when a week loads
 *   or changes. A day is the same grid with one wide column.
 * - **The day names and the all-day events** stay at the top of the box. Hours outside the working
 *   day, and the weekend, are a shade darker. Events that overlap sit side by side (`layout.ts`).
 * - **Today** has its date in the accent's tint, the word "today", and a line across its column at
 *   the time it is.
 * - **By keyboard:** Tab goes through the events in order, a day at a time, and J and K move to the
 *   next and the one before (`page-keys.ts`). Enter or Space opens an event's card. The box itself
 *   takes the focus too, so the arrow keys scroll it.
 * - **While it loads,** the same grid shows with a few still grey blocks after 200 ms, and a screen
 *   reader hears one line.
 * - **A meeting on its way** to Outlook is among them, marked "Booking…" or "Moving…" (PLAN-V41
 *   T1-2, `booking/on-the-week.ts`).
 * - **A click on an empty time** opens the booking form on it, and each day's heading has "Book" for
 *   the keyboard (`empty-times.tsx`, PLAN-V41 T2-10).
 */
import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { useAfterActive } from '@/lib/use-after'
import { cn } from '@/lib/utils'
import type { BookAt } from './book-time'
import { BookDay, EmptyTimes } from './empty-times'
import { AllDayBox, EventBox } from './event-box'
import { pieceWords } from './event-words'
import type { PlacedPiece, WeekLayout } from './layout'
import { dateNumber, DAY_MINUTES, hourWords, longDay, shortWeekday, weekdayOf } from './time'
import { gridLabel, LOADING } from './view-words'
import { ALL_DAY, TODAY } from './words'

/** An hour's height on the grid: half an hour holds one line of words, an hour two. */
const HOUR_PX = 48
/** The room above the first hour the grid opens on, so that hour's label isn't cut. */
const OPEN_ROOM_PX = 12

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

/** The hours' own column, then the seven days, or the one. */
const COLUMNS = {
  week: 'grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]',
  day: 'grid grid-cols-[3.5rem_minmax(0,1fr)]',
} as const

type Block = readonly [day: number, start: number, end: number]

/** Where the still grey blocks sit while it loads: a day (0 is the first), a start and an end. */
const PENDING_BLOCKS: Readonly<Record<'day' | 'week', readonly Block[]>> = {
  week: [
    [0, 540, 600],
    [1, 600, 690],
    [2, 840, 900],
    [3, 570, 630],
    [4, 660, 720],
  ],
  day: [
    [0, 540, 600],
    [0, 660, 720],
    [0, 840, 900],
  ],
}

export interface WeekGridProps {
  /** A day, or a week's seven days, Monday first, with their events. */
  layout: WeekLayout
  span: 'day' | 'week'
  /** The person's Outlook time zone. */
  zone: string
  /** The working day, in minutes since midnight. Null while it isn't known. */
  dayStart: number | null
  dayEnd: number | null
  /** Today in that zone, and the minutes since its midnight. */
  today: string
  nowMinutes: number
  /** The days are still on their way. */
  pending: boolean
  /** The days in words, for a screen reader: "7 to 13 December 2026". */
  label: string
  /** Opens the booking form on a day, or a time of it. Null: this person can't book now. */
  onBook: BookAt | null
  /** The box's height, the same as the month's. */
  className: string
}

function px(minutes: number): number {
  return (minutes / 60) * HOUR_PX
}

/** Where a piece sits in its day's column: its top and height, and its share of the width. */
function placeOf(piece: PlacedPiece): CSSProperties {
  const share = 100 / piece.columns
  return {
    top: px(piece.drawnStart),
    height: px(piece.drawnEnd - piece.drawnStart),
    left: `${String(share * piece.column)}%`,
    width: `${String(share)}%`,
  }
}

/** A weekday inside the working hours is working time. The rest is a shade darker. */
function isWorkingDay(day: string): boolean {
  return weekdayOf(day) <= 5
}

function DayHead({
  day,
  today,
  id,
  onBook,
}: {
  day: string
  today: boolean
  id: string
  onBook: BookAt | null
}) {
  return (
    <div className="group/day relative flex min-w-0 flex-col gap-0.5 border-l px-2 py-2">
      <h3 id={id} className="flex min-w-0 flex-col gap-0.5 font-normal">
        <span aria-hidden="true" className="truncate text-caption text-muted-foreground">
          {shortWeekday(day)}
          {today ? `, ${TODAY.toLowerCase()}` : ''}
        </span>
        <span
          aria-hidden="true"
          data-today={today ? '' : undefined}
          className={cn(
            'flex size-7 items-center justify-center rounded-md text-ui font-semibold text-foreground tabular-nums',
            today && 'bg-accent-soft text-accent-ink',
          )}
        >
          {dateNumber(day)}
        </span>
        <span className="sr-only">
          {longDay(day)}
          {today ? `, ${TODAY.toLowerCase()}` : ''}
        </span>
      </h3>
      {onBook ? (
        <BookDay
          day={day}
          onBook={onBook}
          // Beside the date, and out of its way: no day's heading is wider or taller for it.
          className="absolute bottom-2.5 left-10 opacity-0 transition-opacity group-hover/day:opacity-100 focus-visible:opacity-100 touch:bottom-0 touch:h-11 touch:min-w-11 touch:opacity-100"
        />
      ) : null}
    </div>
  )
}

export function WeekGrid({
  layout,
  span,
  zone,
  dayStart,
  dayEnd,
  today,
  nowMinutes,
  pending,
  label,
  onBook,
  className,
}: WeekGridProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const blocks = useAfterActive(pending)
  // Open an hour before the working day starts (8:30 am until the server says otherwise), with
  // room above that hour's line for its label.
  const openAt = Math.max(0, Math.floor(((dayStart ?? 510) - 60) / 60) * HOUR_PX - OPEN_ROOM_PX)
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = openAt
  }, [openAt])
  const lanes = Math.max(1, layout.lanes)
  const columns = COLUMNS[span]

  return (
    <div
      ref={scroller}
      role="group"
      tabIndex={0}
      aria-label={gridLabel(span, label)}
      aria-busy={pending || undefined}
      data-slot="week-grid"
      className={cn('relative overflow-y-auto rounded-lg border bg-card', className)}
    >
      {pending ? (
        <span role="status" className="sr-only">
          {LOADING[span]}
        </span>
      ) : null}
      <div className="sticky top-0 z-20 border-b bg-card">
        <div className={columns}>
          <span />
          {layout.days.map((day) => (
            <DayHead
              key={day}
              day={day}
              today={day === today}
              id={`calendar-day-${day}`}
              onBook={day >= today ? onBook : null}
            />
          ))}
        </div>
        <div className={cn(columns, 'border-t')}>
          <span
            id="calendar-all-day"
            className="self-center pr-2 text-right text-caption text-muted-foreground"
          >
            {ALL_DAY}
          </span>
          <div className={cn('relative', span === 'week' && 'col-span-7')}>
            {/* The days' edges run on through the all-day row. */}
            <div
              aria-hidden="true"
              className={cn('absolute inset-0 grid', span === 'week' && 'grid-cols-7')}
            >
              {layout.days.map((day) => (
                <span key={day} className="border-l" />
              ))}
            </div>
            <ul
              aria-labelledby="calendar-all-day"
              className={cn(
                'relative grid gap-y-0.5 py-1',
                span === 'week' ? 'grid-cols-7' : 'grid-cols-1',
              )}
              style={{ gridTemplateRows: `repeat(${String(lanes)}, 1.5rem)` }}
            >
              {layout.allDay.map((bar) => (
                <AllDayBox
                  key={bar.event.id}
                  event={bar.event}
                  zone={zone}
                  style={{
                    gridColumn: `${String(bar.first + 1)} / span ${String(bar.span)}`,
                    gridRow: bar.lane + 1,
                  }}
                />
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className={cn(columns, 'relative')} style={{ height: px(DAY_MINUTES) }}>
        <div aria-hidden="true" className="relative">
          {HOURS.slice(1).map((hour) => (
            <span
              key={hour}
              className="absolute right-2 -translate-y-1/2 text-caption text-muted-foreground tabular-nums"
              style={{ top: px(hour * 60) }}
            >
              {hourWords(hour)}
            </span>
          ))}
        </div>
        {layout.days.map((day, index) => {
          const working = isWorkingDay(day) && dayStart !== null && dayEnd !== null
          return (
            <div key={day} data-day={day} className="relative border-l">
              {/* Outside the working day: the whole weekend, and a weekday's early and late. */}
              <div aria-hidden="true" className="absolute inset-0">
                {working ? (
                  <>
                    <span
                      data-slot="outside-hours"
                      className="absolute inset-x-0 top-0 bg-background"
                      style={{ height: px(dayStart) }}
                    />
                    <span
                      data-slot="outside-hours"
                      className="absolute inset-x-0 bottom-0 bg-background"
                      style={{ top: px(dayEnd) }}
                    />
                  </>
                ) : dayStart !== null ? (
                  <span data-slot="outside-hours" className="absolute inset-0 bg-background" />
                ) : null}
                {HOURS.slice(1).map((hour) => (
                  <span
                    key={hour}
                    className="absolute inset-x-0 border-t"
                    style={{ top: px(hour * 60) }}
                  />
                ))}
                {blocks
                  ? PENDING_BLOCKS[span]
                      .filter(([at]) => at === index)
                      .map(([, start, end]) => (
                        <span
                          key={start}
                          data-slot="pending-block"
                          className="absolute inset-x-0 animate-in pr-0.5 pb-px duration-150 fade-in-0"
                          style={{ top: px(start), height: px(end - start) }}
                        >
                          <span className="block size-full rounded-md bg-muted" />
                        </span>
                      ))
                  : null}
              </div>
              {onBook ? (
                <EmptyTimes
                  day={day}
                  hourPx={HOUR_PX}
                  now={{ today, nowMinutes }}
                  onBook={onBook}
                />
              ) : null}
              {/* The line for now runs under the events, so it never strikes through their words. */}
              {day === today ? (
                <span
                  aria-hidden="true"
                  data-slot="now-line"
                  className="pointer-events-none absolute inset-x-0 h-px bg-foreground"
                  style={{ top: px(nowMinutes) }}
                />
              ) : null}
              {/* The list itself takes no press: what is between the events is empty time. */}
              <ol
                aria-labelledby={`calendar-day-${day}`}
                className="pointer-events-none absolute inset-0 *:pointer-events-auto"
              >
                {(layout.timed[day] ?? []).map((piece) => (
                  <EventBox
                    key={piece.event.id}
                    event={piece.event}
                    zone={zone}
                    times={pieceWords(piece)}
                    heightPx={px(piece.drawnEnd - piece.drawnStart)}
                    style={placeOf(piece)}
                  />
                ))}
              </ol>
              {day === today ? (
                <span
                  aria-hidden="true"
                  data-slot="now-dot"
                  className="pointer-events-none absolute -left-1 z-10 size-2 -translate-y-1/2 rounded-sm bg-foreground"
                  style={{ top: px(nowMinutes) }}
                />
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}
