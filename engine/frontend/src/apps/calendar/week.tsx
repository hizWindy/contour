/**
 * The week view (PLAN-V35 T6-9, choice 47): a person's own Outlook events and the client meetings
 * booked here, Monday to Sunday, in their Outlook's time zone.
 *
 * - **A grid on a laptop** (from 1024px): a column a day and a row an hour, all 24, in a box of
 *   one fixed height that scrolls inside itself and opens an hour before the working day. So
 *   nothing on the page moves when a week loads or changes. The day names and the all-day events
 *   stay at the top of the box. Hours outside the working day, and the weekend, are a shade
 *   darker. Events that overlap sit side by side (`layout.ts`).
 * - **A list a day under 1024px,** a phone above all: each day with its events as rows, and every
 *   word on screen, so nothing needs a press.
 * - **Today** has its date in the accent's tint, the word "today", and a line across its column
 *   at the time it is.
 * - **By keyboard:** Tab goes through the events in order, a day at a time, and J and K move to
 *   the next and the one before, as on every list. Enter or Space opens an event's card. The
 *   box itself takes the focus too, so the arrow keys scroll it.
 * - **While a week loads,** the same grid shows with a few still grey blocks after 200 ms, and a
 *   screen reader hears one line.
 * - **A meeting on its way** to Outlook is among them, marked "Booking…" or "Moving…" (PLAN-V41
 *   T1-2, `booking/on-the-week.ts`). One that moves to another day keeps the focus it had.
 */
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { EmptyState } from '@/components/empty-state'
import { Kbd } from '@/components/ui/kbd'
import { isTyping } from '@/lib/is-typing'
import { useAfterActive } from '@/lib/use-after'
import { useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { eventButton } from './booking/event-actions'
import { AllDayBox, BookedActions, EventBox, MarkLine } from './event-box'
import { pieceWords } from './event-words'
import { dayLists, eventCount, layoutWeek, type PlacedPiece, type WeekLayout } from './layout'
import { MARKS, marksOf, type MarkId, type WeekEvent } from './marks'
import {
  dateNumber,
  DAY_MINUTES,
  hourWords,
  longDay,
  shortWeekday,
  weekdayOf,
  weekdayWord,
} from './time'
import { ALL_DAY, EMPTY_WEEK, gridName, LOADING_WEEK, TODAY } from './words'

/** A laptop: the grid has room for seven columns. Under it, the day list. */
const GRID = '(min-width: 1024px)'

/** An hour's height on the grid: half an hour holds one line of words, an hour two. */
const HOUR_PX = 48
/** The room above the first hour the grid opens on, so that hour's label isn't cut. */
const OPEN_ROOM_PX = 12

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

/** The hours' own column, then the seven days. */
const COLUMNS = 'grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]'

/** Where the still grey blocks sit while a week loads: a day (0 is Monday), a start and an end. */
const PENDING_BLOCKS: readonly (readonly [day: number, start: number, end: number])[] = [
  [0, 540, 600],
  [1, 600, 690],
  [2, 840, 900],
  [3, 570, 630],
  [4, 660, 720],
]

export interface WeekViewProps {
  /** The week's seven days, Monday first. */
  days: readonly string[]
  /** The week's events, with those on their way. Empty while it loads. */
  events: readonly WeekEvent[]
  /** The person's Outlook time zone. */
  zone: string
  /** The working day, in minutes since midnight. Null while it isn't known. */
  dayStart: number | null
  dayEnd: number | null
  /** Today in that zone, and the time it is, when today is in this week. */
  today: string | null
  nowMinutes: number | null
  /** The week is still on its way. */
  pending: boolean
  /** The week in words, for a screen reader: "7 to 13 December 2026". */
  label: string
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

function DayHead({ day, today, id }: { day: string; today: boolean; id: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 border-l px-2 py-2">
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
    </div>
  )
}

/** The grid: a laptop's week, hour by hour. */
function WeekGrid({
  layout,
  zone,
  dayStart,
  dayEnd,
  today,
  nowMinutes,
  pending,
  label,
}: Omit<WeekViewProps, 'days' | 'events'> & { layout: WeekLayout }) {
  const scroller = useRef<HTMLDivElement>(null)
  const blocks = useAfterActive(pending)
  // Open an hour before the working day starts (8:30 am until the server says otherwise), with
  // room above that hour's line for its label.
  const openAt = Math.max(0, Math.floor(((dayStart ?? 510) - 60) / 60) * HOUR_PX - OPEN_ROOM_PX)
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = openAt
  }, [openAt])
  const lanes = Math.max(1, layout.lanes)

  return (
    <div
      ref={scroller}
      role="group"
      tabIndex={0}
      aria-label={gridName(label)}
      aria-busy={pending || undefined}
      data-slot="week-grid"
      className="relative h-[38rem] max-h-[calc(100dvh-19rem)] min-h-80 overflow-y-auto rounded-lg border bg-card"
    >
      {pending ? (
        <span role="status" className="sr-only">
          {LOADING_WEEK}
        </span>
      ) : null}
      <div className="sticky top-0 z-20 border-b bg-card">
        <div className={COLUMNS}>
          <span />
          {layout.days.map((day) => (
            <DayHead key={day} day={day} today={day === today} id={`calendar-day-${day}`} />
          ))}
        </div>
        <div className={cn(COLUMNS, 'border-t')}>
          <span
            id="calendar-all-day"
            className="self-center pr-2 text-right text-caption text-muted-foreground"
          >
            {ALL_DAY}
          </span>
          <div className="relative col-span-7">
            {/* The days' edges run on through the all-day row. */}
            <div aria-hidden="true" className="absolute inset-0 grid grid-cols-7">
              {layout.days.map((day) => (
                <span key={day} className="border-l" />
              ))}
            </div>
            <ul
              aria-labelledby="calendar-all-day"
              className="relative grid grid-cols-7 gap-y-0.5 py-1"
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

      <div className={cn(COLUMNS, 'relative')} style={{ height: px(DAY_MINUTES) }}>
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
                  ? PENDING_BLOCKS.filter(([at]) => at === index).map(([, start, end]) => (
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
              {/* The line for now runs under the events, so it never strikes through their words. */}
              {day === today && nowMinutes !== null ? (
                <span
                  aria-hidden="true"
                  data-slot="now-line"
                  className="pointer-events-none absolute inset-x-0 h-px bg-foreground"
                  style={{ top: px(nowMinutes) }}
                />
              ) : null}
              <ol aria-labelledby={`calendar-day-${day}`} className="absolute inset-0">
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
              {day === today && nowMinutes !== null ? (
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

/** One row of the day list: when, then what, where and its marks. */
function ListRow({ when, event }: { when: string; event: WeekEvent }) {
  return (
    <li
      data-booked={event.booked_here ? '' : undefined}
      data-on-its-way={event.onItsWay}
      className={cn(
        'flex flex-col gap-1 border-l-2 border-l-transparent px-4 py-3 sm:flex-row sm:gap-3',
        (event.booked_here || event.onItsWay) && 'border-l-accent-strong',
        event.onItsWay && '[border-left-style:dashed]',
      )}
    >
      <span className="shrink-0 text-ui text-muted-foreground tabular-nums sm:w-40">{when}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span
          className={cn(
            'text-ui font-semibold break-words',
            event.busy ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {event.title}
        </span>
        {event.place ? (
          <span className="text-caption break-words text-muted-foreground">{event.place}</span>
        ) : null}
        <MarkLine event={event} />
        {/* The list has no small card, so a booked meeting's buttons sit in its row. */}
        <BookedActions event={event} className="pt-1" />
      </span>
    </li>
  )
}

/** The list: a phone's week, a day at a time, with every word on screen. */
function WeekList({
  layout,
  today,
  pending,
  label,
}: {
  layout: WeekLayout
  today: string | null
  pending: boolean
  label: string
}) {
  const blocks = useAfterActive(pending)
  if (pending) {
    return (
      <div role="status" data-slot="week-list" className="flex flex-col gap-6">
        <span className="sr-only">{LOADING_WEEK}</span>
        {layout.days.slice(0, 5).map((day) => (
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
    return <EmptyState title={EMPTY_WEEK} headingLevel={3} />
  }
  return (
    <ol aria-label={label} data-slot="week-list" className="flex flex-col gap-6">
      {dayLists(layout).map(({ day, allDay, timed }) => {
        const isToday = day === today
        const headId = `calendar-list-${day}`
        return (
          <li key={day} className="flex flex-col gap-2">
            <h3 id={headId} className="flex flex-wrap items-baseline gap-x-2 text-ui font-semibold">
              <span className="text-foreground">{longDay(day)}</span>
              {isToday ? (
                <span
                  data-today=""
                  className="rounded-md bg-accent-soft px-1.5 text-caption text-accent-ink"
                >
                  {TODAY}
                </span>
              ) : null}
            </h3>
            {allDay.length + timed.length === 0 ? (
              <p className="text-ui text-muted-foreground">Nothing on {weekdayWord(day)}.</p>
            ) : (
              <ul aria-labelledby={headId} className="divide-y rounded-lg border bg-card">
                {allDay.map((bar) => (
                  <ListRow key={bar.event.id} when={ALL_DAY} event={bar.event} />
                ))}
                {timed.map((piece) => (
                  <ListRow key={piece.event.id} when={pieceWords(piece)} event={piece.event} />
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** The marks this week shows, each said once, or the line for a week with nothing in it. */
function UnderTheGrid({ layout, pending }: { layout: WeekLayout; pending: boolean }) {
  const seen = new Set<MarkId>()
  for (const bar of layout.allDay) for (const mark of marksOf(bar.event)) seen.add(mark)
  for (const pieces of Object.values(layout.timed)) {
    for (const piece of pieces) for (const mark of marksOf(piece.event)) seen.add(mark)
  }
  const marks = (['booking', 'moving', 'booked', 'tentative', 'free'] as const).filter((id) =>
    seen.has(id),
  )
  const empty = !pending && eventCount(layout) === 0
  return (
    <div className="@container">
      <div className="flex min-h-6 flex-wrap items-center gap-x-5 gap-y-1 text-caption text-muted-foreground">
        {empty ? <p className="font-serif text-ui text-foreground">{EMPTY_WEEK}</p> : null}
        {marks.map((id) => {
          const { icon: Icon, label, words } = MARKS[id]
          return (
            <span key={id} data-mark={id} className="inline-flex items-center gap-1.5">
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              <span>
                <span className="font-semibold text-foreground">{label}</span>
                {/* What each mark means, where the row has the room for it on one line. */}
                <span className="@max-5xl:sr-only">: {words}</span>
              </span>
            </span>
          )
        })}
        <span className="ml-auto inline-flex items-center gap-1.5 whitespace-nowrap touch:hidden">
          <Kbd>J</Kbd>
          <Kbd>K</Kbd>
          <span>Next and previous event</span>
        </span>
      </div>
    </div>
  )
}

export function WeekView({ days, events, zone, ...rest }: WeekViewProps) {
  const grid = useMediaQuery(GRID)
  const root = useRef<HTMLDivElement>(null)
  const layout = layoutWeek(events, days, zone)

  // J and K: the next event and the one before, as on the app's lists. Never while typing, and
  // never while a card, a dialog or a menu is open: that keeps its own keys.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.repeat) return
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      const key = event.key.toLowerCase()
      if ((key !== 'j' && key !== 'k') || isTyping(event)) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
      const found = root.current?.querySelectorAll<HTMLElement>('[data-calendar-event]')
      const boxes = found ? Array.from(found) : []
      if (boxes.length === 0) return
      const at = boxes.findIndex((box) => box === document.activeElement)
      const step = key === 'j' ? 1 : -1
      const to =
        at === -1
          ? step === 1
            ? 0
            : boxes.length - 1
          : Math.min(boxes.length - 1, Math.max(0, at + step))
      boxes[to]?.focus()
      event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  // An event that moves to another day is drawn again there. It keeps the focus it had.
  const focused = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (focused.current === null || document.activeElement !== document.body) return
    eventButton(focused.current)?.focus({ preventScroll: true })
  })

  return (
    <div
      ref={root}
      data-slot="week-view"
      className="flex flex-col gap-3"
      onFocus={(event) => {
        focused.current = event.target.dataset.eventId ?? null
      }}
      onBlur={() => {
        focused.current = null
      }}
    >
      {grid ? (
        <>
          <WeekGrid layout={layout} zone={zone} {...rest} />
          <UnderTheGrid layout={layout} pending={rest.pending} />
        </>
      ) : (
        <WeekList layout={layout} today={rest.today} pending={rest.pending} label={rest.label} />
      )}
    </div>
  )
}
