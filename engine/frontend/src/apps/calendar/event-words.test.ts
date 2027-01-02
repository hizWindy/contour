/**
 * An event in words (PLAN-V35 T6-9), in the person's own time zone. Melbourne is 11 hours ahead of
 * UTC in December 2026. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from '@/api/hooks/calendar'
import {
  eventName,
  eventSummary,
  listWhen,
  markWords,
  nextWhen,
  pieceWords,
  whenWords,
} from './event-words'
import { LOGISTICS_WEDNESDAY, NORTHWIND_TODAY } from './fixtures-meetings'
import { marksOf, marksShown } from './marks'
import { periodOf } from './view'

const MELBOURNE = 'Australia/Melbourne'

function event(changes: Partial<CalendarEvent>): CalendarEvent {
  return {
    id: 'event-1',
    title: 'Sample Logistics: fit-out walk-through',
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

describe('when an event is', () => {
  it("is its day and times in the person's own time zone", () => {
    expect(whenWords(event({}), MELBOURNE)).toBe('Tuesday 8 December, 10:00 to 11:00 am')
    expect(whenWords(event({}), 'Australia/Perth')).toBe('Tuesday 8 December, 7:00 to 8:00 am')
  })

  it('names both days when it runs past midnight, and one when it ends at midnight', () => {
    const late = event({ starts_at: '2026-12-09T11:00:00Z', ends_at: '2026-12-09T14:30:00Z' })
    expect(whenWords(late, MELBOURNE)).toBe('Wed 9 Dec, 10:00 pm to Thu 10 Dec, 1:30 am')
    const toMidnight = event({ starts_at: '2026-12-09T11:00:00Z', ends_at: '2026-12-09T13:00:00Z' })
    expect(whenWords(toMidnight, MELBOURNE)).toBe('Wednesday 9 December, 10:00 pm to 12:00 am')
  })

  it('is one time for an event with no length', () => {
    const point = event({ ends_at: '2026-12-07T23:00:00Z' })
    expect(whenWords(point, MELBOURNE)).toBe('Tuesday 8 December, 10:00 am')
  })

  it('is its days for an all-day event, read as UTC days', () => {
    const dayOff = event({
      all_day: true,
      starts_at: '2026-12-18T00:00:00Z',
      ends_at: '2026-12-19T00:00:00Z',
    })
    expect(whenWords(dayOff, MELBOURNE)).toBe('All day, Friday 18 December')
    const leave = event({
      all_day: true,
      starts_at: '2026-12-18T00:00:00Z',
      ends_at: '2026-12-21T00:00:00Z',
    })
    expect(whenWords(leave, MELBOURNE)).toBe('All day, Fri 18 Dec to Sun 20 Dec')
  })

  it('is nothing when a time cannot be read', () => {
    expect(whenWords(event({ starts_at: 'nope' }), MELBOURNE)).toBeNull()
  })
})

describe('an event in one line', () => {
  it('says its title, when, where and each mark', () => {
    const booked = event({
      place: 'Level 3, 1 Sample Street, Richmond',
      booked_here: true,
      company_name: 'Sample Logistics Pty Ltd',
    })
    expect(eventSummary(booked, MELBOURNE)).toBe(
      'Sample Logistics: fit-out walk-through, Tuesday 8 December, 10:00 to 11:00 am, Level 3, 1 Sample Street, Richmond, Booked here for Sample Logistics Pty Ltd',
    )
    expect(markWords(event({ booked_here: true }))).toEqual(['Booked here'])
    expect(markWords(event({ tentative: true }))).toEqual(['Tentative'])
    expect(markWords(event({ busy: false }))).toEqual(['Free'])
    expect(markWords(event({}))).toEqual([])
    expect(eventSummary(event({ title: 'Lunch', tentative: true }), MELBOURNE)).toBe(
      'Lunch, Tuesday 8 December, 10:00 to 11:00 am, Tentative',
    )
  })
})

describe("one day's piece of an event", () => {
  const piece = (start: number, end: number, startsBefore = false, endsAfter = false) => ({
    start,
    end,
    startsBefore,
    endsAfter,
  })

  it('is its times on its own day', () => {
    expect(pieceWords(piece(600, 660))).toBe('10:00 to 11:00 am')
    expect(pieceWords(piece(600, 600))).toBe('10:00 am')
  })

  it('says From, Until or All day for an event over several days', () => {
    expect(pieceWords(piece(1320, 1440, false, true))).toBe('From 10:00 pm')
    expect(pieceWords(piece(0, 90, true, false))).toBe('Until 1:30 am')
    expect(pieceWords(piece(0, 1440, true, true))).toBe('All day')
  })
})

describe('a client meeting (PLAN-V41 T2-2)', () => {
  const client = { ...event({ company_name: 'Sample Logistics' }), client: LOGISTICS_WEDNESDAY }

  it('is called by its company in its box, and by its title to a screen reader', () => {
    expect(eventName(client)).toBe('Sample Logistics')
    expect(eventSummary(client, MELBOURNE)).toBe(
      'Sample Logistics: fit-out walk-through, Tuesday 8 December, 10:00 to 11:00 am, Client meeting with Sample Logistics, To prepare',
    )
    // Nobody knows its company: its title says more than nothing.
    expect(eventName({ ...client, company_name: null })).toBe(client.title)
    expect(eventName(event({ company_name: 'Northwind' }))).toBe(client.title)
  })

  it('says its step after who it is for, when it was booked here', () => {
    const booked = {
      ...event({ booked_here: true, company_name: 'Northwind' }),
      client: NORTHWIND_TODAY,
    }
    expect(markWords(booked)).toEqual(['Booked here for Northwind', 'Ready'])
    expect(marksOf(booked)).toEqual(['ready', 'booked'])
  })

  it('has its step explained under the grid, and only the marks that are on it', () => {
    const tentative = { ...client, id: 'two', tentative: true }
    expect(marksShown([client, event({ booked_here: true, id: 'three' })])).toEqual([
      'to_prepare',
      'booked',
    ])
    expect(marksShown([tentative])).toEqual(['to_prepare', 'tentative'])
    expect(marksShown([event({})])).toEqual([])
  })
})

describe('when a meeting starts, in a list', () => {
  const TODAY = '2026-12-08'
  it.each([
    ['day', '2026-12-08', '10:00 am'],
    ['week', '2026-12-08', 'Tue 10:00 am'],
    ['month', '2026-12-08', 'Tue 8 Dec, 10:00 am'],
    // Board's follow-ups are of the last 7 days, whatever days are on the screen.
    ['day', '2026-12-09', 'Tue 8 Dec, 10:00 am'],
    ['week', '2026-12-15', 'Tue 8 Dec, 10:00 am'],
  ] as const)('in a %s from %s: %s', (span, day, words) => {
    expect(listWhen('2026-12-07T23:00:00Z', periodOf(span, day, TODAY), MELBOURNE)).toBe(words)
  })

  it('is on the person’s own clock, and says when it can’t be read', () => {
    const week = periodOf('week', TODAY, TODAY)
    expect(listWhen('2026-12-07T23:00:00Z', week, 'Australia/Perth')).toBe('Tue 7:00 am')
    expect(listWhen('soon', week, MELBOURNE)).toBe('Not known')
  })
})

describe('when my next meeting starts, from now', () => {
  const TODAY = '2026-12-08'
  it.each([
    ['2026-12-08T03:00:00Z', 'today 2:00 pm'],
    ['2026-12-08T22:30:00Z', 'tomorrow 9:30 am'],
    ['2026-12-10T22:30:00Z', 'Fri 9:30 am'],
    ['2026-12-13T22:30:00Z', 'Mon 9:30 am'],
    // Another Tuesday: its date says which one.
    ['2026-12-14T22:30:00Z', 'Tue 15 Dec, 9:30 am'],
    ['2027-01-19T03:00:00Z', 'Tue 19 Jan, 2:00 pm'],
  ])('%s: %s', (startsAt, words) => {
    expect(nextWhen(startsAt, TODAY, MELBOURNE)).toBe(words)
  })

  it('is on the person’s own clock: late on Tuesday in Perth is Wednesday in Melbourne', () => {
    expect(nextWhen('2026-12-08T14:00:00Z', TODAY, 'Australia/Perth')).toBe('today 10:00 pm')
    expect(nextWhen('2026-12-08T14:00:00Z', TODAY, MELBOURNE)).toBe('tomorrow 1:00 am')
  })
})
