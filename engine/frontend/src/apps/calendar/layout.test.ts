/**
 * Where each event goes in the week view (PLAN-V35 T6-9): by day in the person's own time zone,
 * side by side when they overlap, and all-day events as bars over their days. The week is Monday
 * 7 to Sunday 13 Dec 2026; Melbourne is 11 hours ahead of UTC and Perth 8. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from '@/api/hooks/calendar'
import {
  dayLists,
  eventCount,
  eventsOn,
  layoutWeek,
  MONTH_LINES,
  monthLines,
  piecesOf,
  placeAllDay,
  placeDay,
} from './layout'
import type { WeekEvent } from './marks'
import { LOGISTICS_WEDNESDAY } from './fixtures-meetings'
import { weekDays } from './time'

const MELBOURNE = 'Australia/Melbourne'
const PERTH = 'Australia/Perth'
const DAYS = weekDays('2026-12-07')

let made = 0
function event(changes: Partial<CalendarEvent>): CalendarEvent {
  made += 1
  return {
    id: `event-${String(made)}`,
    title: 'Team catch-up',
    starts_at: '2026-12-07T23:00:00Z',
    ends_at: '2026-12-08T00:00:00Z',
    all_day: false,
    place: null,
    busy: true,
    tentative: false,
    booked_here: false,
    booking_id: null,
    company_name: null,
    ...changes,
  }
}

/** A Melbourne time that week as UTC: day 8, 10:00 is 23:00 UTC the day before. */
function melbourne(day: number, hour: number, minute = 0): string {
  return new Date(Date.UTC(2026, 11, day, hour - 11, minute)).toISOString()
}

const spans = (pieces: readonly { day: string; start: number; end: number }[]) =>
  pieces.map(({ day, start, end }) => [day, start, end])

describe('a timed event', () => {
  it("sits on the person's own day, at their own time", () => {
    const one = event({ starts_at: '2026-12-07T23:00:00Z', ends_at: '2026-12-08T00:00:00Z' })
    expect(spans(piecesOf(one, DAYS, MELBOURNE))).toEqual([['2026-12-08', 600, 660]])
    expect(spans(piecesOf(one, DAYS, PERTH))).toEqual([['2026-12-08', 420, 480]])
  })

  it('is cut at midnight, a piece on each day it touches', () => {
    const late = event({ starts_at: melbourne(9, 22), ends_at: melbourne(10, 1, 30) })
    const pieces = piecesOf(late, DAYS, MELBOURNE)
    expect(spans(pieces)).toEqual([
      ['2026-12-09', 1320, 1440],
      ['2026-12-10', 0, 90],
    ])
    expect(pieces.map((piece) => [piece.startsBefore, piece.endsAfter])).toEqual([
      [false, true],
      [true, false],
    ])
  })

  it('covers each whole day in the middle of a long one', () => {
    const long = event({ starts_at: melbourne(8, 9), ends_at: melbourne(10, 17) })
    expect(spans(piecesOf(long, DAYS, MELBOURNE))).toEqual([
      ['2026-12-08', 540, 1440],
      ['2026-12-09', 0, 1440],
      ['2026-12-10', 0, 1020],
    ])
  })

  it('that ends at midnight stays on its last day', () => {
    const evening = event({ starts_at: melbourne(8, 22), ends_at: melbourne(9, 0) })
    expect(spans(piecesOf(evening, DAYS, MELBOURNE))).toEqual([['2026-12-08', 1320, 1440]])
  })

  it('shows only its days inside the week', () => {
    const over = event({ starts_at: melbourne(6, 20), ends_at: melbourne(7, 2) })
    expect(spans(piecesOf(over, DAYS, MELBOURNE))).toEqual([['2026-12-07', 0, 120]])
    const after = event({ starts_at: melbourne(13, 23), ends_at: melbourne(14, 2) })
    expect(spans(piecesOf(after, DAYS, MELBOURNE))).toEqual([['2026-12-13', 1380, 1440]])
    const outside = event({ starts_at: melbourne(15, 9), ends_at: melbourne(15, 10) })
    expect(piecesOf(outside, DAYS, MELBOURNE)).toEqual([])
  })

  it('with no sense is left out: an end before its start, or a time that cannot be read', () => {
    const backwards = event({ starts_at: melbourne(8, 10), ends_at: melbourne(8, 9) })
    expect(piecesOf(backwards, DAYS, MELBOURNE)).toEqual([])
    expect(piecesOf(event({ starts_at: 'nope' }), DAYS, MELBOURNE)).toEqual([])
  })

  it('with no length is still drawn, half an hour tall', () => {
    const point = event({ starts_at: melbourne(8, 10), ends_at: melbourne(8, 10) })
    const [placed] = placeDay(piecesOf(point, DAYS, MELBOURNE))
    expect([placed?.start, placed?.end, placed?.drawnStart, placed?.drawnEnd]).toEqual([
      600, 600, 600, 630,
    ])
  })

  it('late at night is drawn inside the day', () => {
    const late = event({ starts_at: melbourne(8, 23, 50), ends_at: melbourne(8, 23, 55) })
    const [placed] = placeDay(piecesOf(late, DAYS, MELBOURNE))
    expect([placed?.drawnStart, placed?.drawnEnd]).toEqual([1410, 1440])
  })
})

describe('events that overlap', () => {
  const place = (...times: [number, number, number, number][]) =>
    placeDay(
      times.flatMap(([fromHour, fromMinute, toHour, toMinute], index) =>
        piecesOf(
          event({
            title: `Event ${String(index + 1)}`,
            starts_at: melbourne(8, fromHour, fromMinute),
            ends_at: melbourne(8, toHour, toMinute),
          }),
          DAYS,
          MELBOURNE,
        ),
      ),
    ).map((piece) => [piece.event.title, piece.column, piece.columns])

  it('sit side by side', () => {
    expect(place([10, 0, 11, 0], [10, 30, 11, 30])).toEqual([
      ['Event 1', 0, 2],
      ['Event 2', 1, 2],
    ])
  })

  it('keep the whole width when they only touch', () => {
    expect(place([10, 0, 11, 0], [11, 0, 12, 0])).toEqual([
      ['Event 1', 0, 1],
      ['Event 2', 0, 1],
    ])
  })

  it('share the columns of their chain, and reuse a column that is free again', () => {
    // 1 and 2 overlap, 2 and 3 overlap, 1 and 3 don't: two columns, with 3 back in the first.
    expect(place([9, 0, 10, 0], [9, 30, 11, 0], [10, 0, 11, 0])).toEqual([
      ['Event 1', 0, 2],
      ['Event 2', 1, 2],
      ['Event 3', 0, 2],
    ])
  })

  it('take three columns when three run at once, and a later one starts again at full width', () => {
    expect(place([9, 0, 12, 0], [9, 0, 11, 0], [10, 0, 11, 30], [13, 0, 14, 0])).toEqual([
      ['Event 1', 0, 3],
      ['Event 2', 1, 3],
      ['Event 3', 2, 3],
      ['Event 4', 0, 1],
    ])
  })

  it('count a short event at its drawn height, so its name is never covered', () => {
    // A 10-minute event at 10:00 is drawn to 10:30, so one that starts at 10:15 sits beside it.
    expect(place([10, 0, 10, 10], [10, 15, 11, 0])).toEqual([
      ['Event 1', 0, 2],
      ['Event 2', 1, 2],
    ])
  })

  it('put the longer first of two that start together', () => {
    expect(place([10, 0, 10, 30], [10, 0, 12, 0])).toEqual([
      ['Event 2', 0, 2],
      ['Event 1', 1, 2],
    ])
  })
})

describe('an all-day event', () => {
  const allDay = (title: string, from: string, to: string) =>
    event({
      title,
      all_day: true,
      starts_at: `${from}T00:00:00Z`,
      ends_at: `${to}T00:00:00Z`,
    })
  const bars = (events: CalendarEvent[]) =>
    placeAllDay(events, DAYS).map((bar) => [bar.event.title, bar.first, bar.span, bar.lane])

  it('is on the day of its UTC midnight, whatever the time zone', () => {
    // Friday 11 Dec, all day: UTC midnight to UTC midnight. In Melbourne that moment is 11 am.
    expect(bars([allDay('Day off', '2026-12-11', '2026-12-12')])).toEqual([['Day off', 4, 1, 0]])
  })

  it('covers each of its days, and is cut at the edges of the week', () => {
    const [before, after] = placeAllDay(
      [
        allDay('Conference', '2026-12-05', '2026-12-09'),
        allDay('Leave', '2026-12-12', '2026-12-20'),
      ],
      DAYS,
    )
    expect([before?.first, before?.span, before?.startsBefore, before?.endsAfter]).toEqual([
      0,
      2,
      true,
      false,
    ])
    expect([after?.first, after?.span, after?.startsBefore, after?.endsAfter]).toEqual([
      5,
      2,
      false,
      true,
    ])
  })

  it("of the day before the week is left out, though the server's window holds it", () => {
    // Sunday 6 Dec all day ends at Monday's UTC midnight, which is inside Melbourne's Monday.
    expect(bars([allDay('Last Sunday', '2026-12-06', '2026-12-07')])).toEqual([])
    expect(bars([allDay('Next Monday', '2026-12-14', '2026-12-15')])).toEqual([])
  })

  it('with no length is one day', () => {
    expect(bars([allDay('Birthday', '2026-12-09', '2026-12-09')])).toEqual([['Birthday', 2, 1, 0]])
  })

  it('takes the first lane with room', () => {
    expect(
      bars([
        allDay('Leave', '2026-12-07', '2026-12-10'),
        allDay('Expo', '2026-12-09', '2026-12-11'),
        allDay('Day off', '2026-12-11', '2026-12-12'),
      ]),
    ).toEqual([
      ['Leave', 0, 3, 0],
      ['Expo', 2, 2, 1],
      ['Day off', 4, 1, 0],
    ])
  })
})

describe('the whole week', () => {
  const events = [
    event({ title: 'Stand-up', starts_at: melbourne(7, 9), ends_at: melbourne(7, 9, 30) }),
    event({ title: 'Overnight', starts_at: melbourne(7, 23), ends_at: melbourne(8, 1) }),
    event({
      title: 'Day off',
      all_day: true,
      starts_at: '2026-12-11T00:00:00Z',
      ends_at: '2026-12-12T00:00:00Z',
    }),
  ]
  const layout = layoutWeek(events, DAYS, MELBOURNE)

  it('has every day, each with its timed events in order', () => {
    expect(Object.keys(layout.timed)).toEqual(DAYS)
    expect(layout.timed['2026-12-07']?.map((piece) => piece.event.title)).toEqual([
      'Stand-up',
      'Overnight',
    ])
    expect(layout.timed['2026-12-08']?.map((piece) => piece.event.title)).toEqual(['Overnight'])
    expect(layout.lanes).toBe(1)
  })

  it('counts an event on two days once', () => {
    expect(eventCount(layout)).toBe(3)
    expect(eventCount(layoutWeek([], DAYS, MELBOURNE))).toBe(0)
    expect(layoutWeek([], DAYS, MELBOURNE).lanes).toBe(0)
  })

  it('lists a day with its all-day events first', () => {
    const friday = dayLists(layout)[4]
    expect(friday?.day).toBe('2026-12-11')
    expect(friday?.allDay.map((bar) => bar.event.title)).toEqual(['Day off'])
    expect(friday?.timed).toEqual([])
  })
})

describe("a day's lines in a month (PLAN-V41 choice 16)", () => {
  const DAY = '2026-12-09'
  const lines = (...events: WeekEvent[]) => {
    const [day] = dayLists(layoutWeek(events, [DAY], MELBOURNE))
    if (!day) throw new Error('No day')
    const { lines: shown, more } = monthLines(day)
    return {
      shown: shown.map((line) => line.event.id),
      starts: shown.map((line) => line.start),
      more,
    }
  }
  const at = (id: string, hour: number, changes: Partial<WeekEvent> = {}): WeekEvent => ({
    ...event({ starts_at: melbourne(9, hour), ends_at: melbourne(9, hour + 1) }),
    id,
    ...changes,
  })

  it('shows up to three, in the order of the day, and no "more"', () => {
    expect(lines()).toEqual({ shown: [], starts: [], more: 0 })
    expect(lines(at('late', 15), at('early', 9), at('noon', 12))).toEqual({
      shown: ['early', 'noon', 'late'],
      starts: [540, 720, 900],
      more: 0,
    })
  })

  it('counts the rest: "+2 more"', () => {
    const five = [9, 10, 11, 12, 13].map((hour) => at(String(hour), hour))
    expect(MONTH_LINES).toBe(3)
    expect(lines(...five)).toEqual({ shown: ['9', '10', '11'], starts: [540, 600, 660], more: 2 })
  })

  it('an all-day event comes first, with no time', () => {
    const allDay = at('trade day', 0, {
      all_day: true,
      starts_at: '2026-12-09T00:00:00Z',
      ends_at: '2026-12-10T00:00:00Z',
    })
    expect(lines(at('9', 9), allDay)).toEqual({
      shown: ['trade day', '9'],
      starts: [null, 540],
      more: 0,
    })
  })

  it('a client meeting is never behind "more" while another event has its line', () => {
    const client = at('client', 16, { client: LOGISTICS_WEDNESDAY })
    const booked = at('booked', 15, { booked_here: true })
    const { shown, more } = lines(
      ...[9, 10, 11].map((hour) => at(String(hour), hour)),
      client,
      booked,
    )
    expect(shown).toEqual(['9', 'booked', 'client'])
    expect(more).toBe(2)
  })
})

describe('every event on the days', () => {
  it('is there once, however many days it is on', () => {
    const trip = event({
      all_day: true,
      starts_at: '2026-12-08T00:00:00Z',
      ends_at: '2026-12-11T00:00:00Z',
    })
    const late = event({ starts_at: melbourne(9, 22), ends_at: melbourne(10, 1) })
    const layout = layoutWeek([trip, late], DAYS, MELBOURNE)
    expect(eventsOn(layout).map(({ id }) => id)).toEqual([trip.id, late.id])
    expect(eventCount(layout)).toBe(2)
  })
})
