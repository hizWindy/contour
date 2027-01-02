/**
 * Where each event goes on a grid (PLAN-V35 T6-9): which days it is on, where it starts and ends on
 * each, which events sit side by side, and which lane an all-day event takes. Plain functions with
 * no screen, so each rule has its test. They take any days in a row: a day, a week, or the whole
 * weeks of a month (PLAN-V41 T2-2), with the lines each day of a month has room for.
 *
 * - **A timed event is cut by day,** in the person's own time zone: one that runs past midnight
 *   has a piece on each day it touches. One that ends at midnight stays on its last day.
 * - **Events that overlap sit side by side:** each takes the first free column, and events that
 *   touch each other in a chain share the chain's number of columns, so none hides another.
 * - **A short event still has room for its name:** it is drawn at least 30 minutes tall, and that
 *   drawn height is what counts for sitting side by side.
 * - **An all-day event is a bar over its days.** Its days are its two UTC midnights' days, as the
 *   server reads them. A bar that began before the week, or runs on after it, is cut at the week's
 *   edge and says so. The server's window is cut in the person's time zone, so it can hand over an
 *   all-day event of the day before the week: that one is left out here.
 * - **An event with no sense** (an end before its start, a time that can't be read) is left out.
 */
import { isClient, type WeekEvent } from './marks'
import { addDays, DAY_MINUTES, daysBetween, utcDay, wallTime, type WallTime } from './time'

/** The least a timed event is drawn: half an hour, the room for one line of words. */
export const MIN_DRAWN_MINUTES = 30

/** One event on one day. */
export interface DayPiece {
  event: WeekEvent
  /** The day this piece is on. */
  day: string
  /** Where it starts and ends that day, in minutes since midnight. */
  start: number
  end: number
  /** It began on an earlier day, or runs on into a later one. */
  startsBefore: boolean
  endsAfter: boolean
}

/** A piece with its place among the events it overlaps. */
export interface PlacedPiece extends DayPiece {
  /** Where it is drawn, at least `MIN_DRAWN_MINUTES` long. */
  drawnStart: number
  drawnEnd: number
  /** Its column, from 0, of `columns` side by side. */
  column: number
  columns: number
}

/** An all-day event over the week's days. */
export interface AllDayBar {
  event: WeekEvent
  /** Its first day in the week, from 0, and how many of the week's days it covers. */
  first: number
  span: number
  /** Its row among the all-day events, from 0. */
  lane: number
  startsBefore: boolean
  endsAfter: boolean
}

export interface WeekLayout {
  days: readonly string[]
  /** Each day's timed events, the earliest first. */
  timed: Readonly<Record<string, readonly PlacedPiece[]>>
  allDay: readonly AllDayBar[]
  /** How many rows the all-day events take: 0 with none. */
  lanes: number
}

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** A timed event's pieces, one for each of `days` it touches. */
export function piecesOf(event: WeekEvent, days: readonly string[], zone: string): DayPiece[] {
  const from = wallTime(event.starts_at, zone)
  let to: WallTime | null = wallTime(event.ends_at, zone)
  if (from === null || to === null) return []
  if (new Date(event.ends_at).getTime() < new Date(event.starts_at).getTime()) return []
  // Ending at midnight is the end of the day before, not a moment of the next day.
  if (to.minutes === 0 && to.day > from.day) {
    to = { day: addDays(to.day, -1), minutes: DAY_MINUTES }
  }
  const first = from.day
  const last = to.day < first ? first : to.day
  const pieces: DayPiece[] = []
  for (const day of days) {
    if (day < first || day > last) continue
    const start = day === first ? from.minutes : 0
    // On the night the clocks go back, the clock can read earlier at the end than at the start.
    const end = Math.max(start, day === last ? to.minutes : DAY_MINUTES)
    pieces.push({ event, day, start, end, startsBefore: day > first, endsAfter: day < last })
  }
  return pieces
}

/** One day's pieces, each with its column: the earliest first, the longer first of two together. */
export function placeDay(pieces: readonly DayPiece[]): PlacedPiece[] {
  const drawn = pieces
    .map((piece) => {
      const drawnStart = Math.min(piece.start, DAY_MINUTES - MIN_DRAWN_MINUTES)
      const drawnEnd = Math.min(DAY_MINUTES, Math.max(piece.end, drawnStart + MIN_DRAWN_MINUTES))
      return { ...piece, drawnStart, drawnEnd, column: 0, columns: 1 }
    })
    .sort(
      (a, b) =>
        a.drawnStart - b.drawnStart ||
        b.drawnEnd - a.drawnEnd ||
        byText(a.event.title, b.event.title) ||
        byText(a.event.id, b.event.id),
    )
  let chain: PlacedPiece[] = []
  let chainEnd = 0
  let columnEnds: number[] = []
  const close = (): void => {
    for (const piece of chain) piece.columns = columnEnds.length
    chain = []
    columnEnds = []
  }
  for (const piece of drawn) {
    if (chain.length > 0 && piece.drawnStart >= chainEnd) close()
    const free = columnEnds.findIndex((end) => end <= piece.drawnStart)
    piece.column = free === -1 ? columnEnds.length : free
    columnEnds[piece.column] = piece.drawnEnd
    chain.push(piece)
    chainEnd = Math.max(chainEnd, piece.drawnEnd)
  }
  close()
  return drawn
}

/** The days an all-day event covers, its last day included, or null when they can't be read. */
function allDaySpan(event: WeekEvent): { first: string; last: string } | null {
  const first = utcDay(event.starts_at)
  const end = utcDay(event.ends_at)
  if (first === null || end === null) return null
  // Its end is the midnight after its last day. One with no length is still one day.
  const last = end > first ? addDays(end, -1) : first
  return { first, last }
}

/** The all-day events on the week's days, each in the first lane with room. */
export function placeAllDay(events: readonly WeekEvent[], days: readonly string[]): AllDayBar[] {
  const weekFirst = days[0]
  const weekLast = days.at(-1)
  if (weekFirst === undefined || weekLast === undefined) return []
  const bars: AllDayBar[] = []
  for (const event of events) {
    if (!event.all_day) continue
    const span = allDaySpan(event)
    if (span === null || span.last < weekFirst || span.first > weekLast) continue
    const startsBefore = span.first < weekFirst
    const endsAfter = span.last > weekLast
    const first = startsBefore ? 0 : daysBetween(weekFirst, span.first)
    const last = endsAfter ? days.length - 1 : daysBetween(weekFirst, span.last)
    bars.push({ event, first, span: last - first + 1, lane: 0, startsBefore, endsAfter })
  }
  bars.sort(
    (a, b) =>
      a.first - b.first ||
      b.span - a.span ||
      byText(a.event.title, b.event.title) ||
      byText(a.event.id, b.event.id),
  )
  const laneEnds: number[] = []
  for (const bar of bars) {
    const free = laneEnds.findIndex((end) => end <= bar.first)
    bar.lane = free === -1 ? laneEnds.length : free
    laneEnds[bar.lane] = bar.first + bar.span
  }
  return bars
}

/** The whole week: every day's timed events in their columns, and the all-day bars. */
export function layoutWeek(
  events: readonly WeekEvent[],
  days: readonly string[],
  zone: string,
): WeekLayout {
  const byDay = new Map<string, DayPiece[]>(days.map((day) => [day, []]))
  for (const event of events) {
    if (event.all_day) continue
    for (const piece of piecesOf(event, days, zone)) {
      byDay.get(piece.day)?.push(piece)
    }
  }
  const timed: Record<string, PlacedPiece[]> = {}
  for (const day of days) {
    timed[day] = placeDay(byDay.get(day) ?? [])
  }
  const allDay = placeAllDay(events, days)
  const lanes = allDay.reduce((most, bar) => Math.max(most, bar.lane + 1), 0)
  return { days, timed, allDay, lanes }
}

/** One day's events as a list: its all-day events first, then the timed ones in order. */
export interface DayList {
  day: string
  allDay: readonly AllDayBar[]
  timed: readonly PlacedPiece[]
}

export function dayLists(layout: WeekLayout): DayList[] {
  return layout.days.map((day, index) => ({
    day,
    allDay: layout.allDay.filter((bar) => bar.first <= index && index < bar.first + bar.span),
    timed: layout.timed[day] ?? [],
  }))
}

/** Every event on these days, once each. */
export function eventsOn(layout: WeekLayout): WeekEvent[] {
  const events = new Map<string, WeekEvent>()
  for (const bar of layout.allDay) events.set(bar.event.id, bar.event)
  for (const pieces of Object.values(layout.timed)) {
    for (const piece of pieces) events.set(piece.event.id, piece.event)
  }
  return [...events.values()]
}

/** How many events these days show: an event on several days counts once. */
export function eventCount(layout: WeekLayout): number {
  return eventsOn(layout).length
}

/** How many events a day of a month has room for (choice 16). The rest are "+2 more". */
export const MONTH_LINES = 3

/** One event as a line in a month's day. `start` is null for one that runs all that day. */
export interface MonthLine {
  event: WeekEvent
  start: number | null
}

/**
 * A day's lines in a month: three, in the order of the day, and how many more there are. A client
 * meeting is never among "+2 more" while another event has its line.
 */
export function monthLines({ allDay, timed }: DayList): { lines: MonthLine[]; more: number } {
  const all: MonthLine[] = [
    ...allDay.map((bar) => ({ event: bar.event, start: null })),
    ...timed.map((piece) => ({
      event: piece.event,
      start: piece.startsBefore ? null : piece.start,
    })),
  ]
  if (all.length <= MONTH_LINES) return { lines: all, more: 0 }
  const clients = all.filter((line) => isClient(line.event))
  const others = all.filter((line) => !isClient(line.event))
  const picked = new Set([...clients, ...others].slice(0, MONTH_LINES))
  return { lines: all.filter((line) => picked.has(line)), more: all.length - MONTH_LINES }
}
