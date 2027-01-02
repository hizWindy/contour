/** The bookings on their way, on the week (PLAN-V41 T1-2, choice 2, `on-the-week.ts`). */
import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from '@/api/hooks/calendar'
import { event, EVENTS, MELBOURNE, NORTHWIND } from '../fixtures'
import type { WeekEvent } from '../marks'
import { weekDays } from '../time'
import {
  BOOKING_ID,
  bookingOut,
  draftOut,
  NEW_BOOKING_ID,
  NORTHWIND_BOOKING,
  THU_2,
  THU_3,
  WED_10,
  WED_11,
} from './fixtures'
import { withOnItsWay } from './on-the-week'
import { meetingOf } from './same-meeting'
import { fieldsFrom, type BookingStart } from './start'
import type { OnItsWay } from './way'

const DAYS = weekDays('2026-12-07')
/** The Thursday after the week shown, 2:00 to 3:00 pm. */
const NEXT_WEEK_2 = '2026-12-17T03:00:00Z'
const NEXT_WEEK_3 = '2026-12-17T04:00:00Z'
const ITS_ID = 'on-its-way:key-1'

function way(changes: Partial<OnItsWay> = {}): OnItsWay {
  const start: BookingStart = { source: 'calendar' }
  return {
    key: 'key-1',
    start,
    fields: fieldsFrom(start),
    moving: false,
    meeting: meetingOf(start, fieldsFrom(start)),
    phase: 'holding',
    name: 'Northwind',
    when: 'Wed 9 Dec, 10:00 am',
    check: draftOut(),
    clash: null,
    booking: null,
    bookingId: null,
    kept: false,
    repeated: false,
    why: null,
    ...changes,
  }
}

function move(changes: Partial<OnItsWay> = {}): OnItsWay {
  return way({
    start: { source: 'calendar', bookingId: BOOKING_ID },
    moving: true,
    bookingId: BOOKING_ID,
    check: draftOut({ starts_at: THU_2, ends_at: THU_3 }),
    ...changes,
  })
}

function week(ways: OnItsWay[], events: readonly CalendarEvent[] = EVENTS): readonly WeekEvent[] {
  return withOnItsWay(events, ways, DAYS, MELBOURNE)
}

describe('a booking on its way', () => {
  it('is on the week at its checked time, marked, beside the rest', () => {
    const shown = week([way()])
    expect(shown).toHaveLength(EVENTS.length + 1)
    expect(shown.at(-1)).toMatchObject({
      id: ITS_ID,
      title: 'Contour and Northwind',
      starts_at: WED_10,
      ends_at: WED_11,
      place: 'Level 3, 1 Sample Street',
      onItsWay: 'booking',
      booked_here: false,
      booking_id: null,
    })
  })

  it.each([
    ['its platform', { place_kind: 'online', place: null, online_with: 'zoom' }, 'Zoom'],
    ['that it is online, with no platform', { place_kind: 'online', place: null }, 'Online'],
    ['their office, with no address', { place_kind: 'their_office', place: null }, 'Their office'],
    ['the place as typed', { place_kind: 'other', place: 'The cafe' }, 'The cafe'],
  ] as const)('says where it is: %s', (_name, where, words) => {
    expect(week([way({ check: draftOut(where) })]).at(-1)).toMatchObject({ place: words })
    const booked = way({ phase: 'booked', booking: bookingOut(where), bookingId: NEW_BOOKING_ID })
    expect(week([booked]).at(-1)).toMatchObject({ place: words })
  })

  it.each<[string, Partial<OnItsWay>]>([
    ['before its check has a time', { check: null }],
    ['when nobody knows whether it is booked', { phase: 'unsure' }],
    ['when something has to be fixed', { phase: 'fix' }],
    ['when its tab was closed', { phase: 'unsent', check: null }],
  ])('isn’t there %s', (_name, changes) => {
    expect(week([way(changes)])).toEqual(EVENTS)
  })

  it('stays while the check is late, and while it is sent', () => {
    expect(week([way({ phase: 'sending' })]).at(-1)).toMatchObject({ onItsWay: 'booking' })
  })

  it('is drawn once when Outlook has it before its answer is here', () => {
    const inOutlook = event({
      id: 'outlook-1',
      title: 'Contour and Northwind',
      starts_at: WED_10,
      ends_at: WED_11,
    })
    const shown = week([way({ phase: 'sending' })], [...EVENTS, inOutlook])
    expect(shown).toHaveLength(EVENTS.length + 1)
    expect(shown.at(-1)).toMatchObject({ id: 'outlook-1', onItsWay: 'booking' })
  })

  it('several are drawn at once', () => {
    const shown = week([
      way(),
      way({ key: 'key-2', check: draftOut({ starts_at: THU_2, ends_at: THU_3 }) }),
    ])
    expect(shown.slice(-2).map((one) => one.id)).toEqual([ITS_ID, 'on-its-way:key-2'])
  })
})

describe('a booked one', () => {
  const booked = way({ phase: 'booked', booking: bookingOut(), bookingId: NEW_BOOKING_ID })

  it('stays as booked here until the week has it, in the same place', () => {
    expect(week([booked]).at(-1)).toEqual({
      id: ITS_ID,
      title: 'Contour and Northwind',
      starts_at: WED_10,
      ends_at: WED_11,
      all_day: false,
      busy: true,
      tentative: false,
      place: 'Level 3, 1 Sample Street',
      booked_here: true,
      booking_id: NEW_BOOKING_ID,
      company_name: 'Northwind',
    })
  })

  it('is the week’s own once the week has it', () => {
    const own = event({
      id: 'outlook-1',
      booked_here: true,
      booking_id: NEW_BOOKING_ID,
      starts_at: WED_10,
      ends_at: WED_11,
    })
    expect(week([booked], [...EVENTS, own])).toEqual([...EVENTS, own])
  })

  it('is there when only HubSpot’s half is missing: it is in Outlook', () => {
    const half = { ...booked, phase: 'finish' as const }
    expect(week([half]).at(-1)).toMatchObject({ booking_id: NEW_BOOKING_ID, booked_here: true })
  })
})

describe('a move', () => {
  it('marks the meeting where it is until its new time is checked', () => {
    const shown = week([move({ check: null })])
    expect(shown).toHaveLength(EVENTS.length)
    expect(shown.find((one) => one.id === NORTHWIND.id)).toEqual({
      ...NORTHWIND,
      onItsWay: 'moving',
    })
  })

  it('then shows it at its new time, and no longer at the old one', () => {
    const shown = week([move()])
    expect(shown).toHaveLength(EVENTS.length)
    // Its own id, so the focus and its card stay with it.
    expect(shown.find((one) => one.booking_id === BOOKING_ID)).toMatchObject({
      id: NORTHWIND.id,
      title: NORTHWIND.title,
      starts_at: THU_2,
      ends_at: THU_3,
      onItsWay: 'moving',
      booked_here: true,
    })
  })

  it('to another week stays where it is, marked, until it has moved', () => {
    const check = draftOut({ starts_at: NEXT_WEEK_2, ends_at: NEXT_WEEK_3 })
    expect(week([move({ check })]).find((one) => one.booking_id === BOOKING_ID)).toEqual({
      ...NORTHWIND,
      onItsWay: 'moving',
    })
  })

  it('shows on the week it goes to, where it wasn’t before', () => {
    const shown = week([move()], [])
    expect(shown).toHaveLength(1)
    expect(shown[0]).toMatchObject({ starts_at: THU_2, onItsWay: 'moving' })
  })

  it('once moved is at its new time before the week says so', () => {
    const booking = {
      ...NORTHWIND_BOOKING,
      status: 'moved' as const,
      starts_at: THU_2,
      ends_at: THU_3,
    }
    const shown = week([move({ phase: 'booked', booking })])
    expect(shown).toHaveLength(EVENTS.length)
    const own = shown.find((one) => one.booking_id === BOOKING_ID)
    expect(own).toMatchObject({ id: NORTHWIND.id, starts_at: THU_2, booked_here: true })
    expect(own?.onItsWay).toBeUndefined()
  })

  it('that Outlook didn’t confirm is where the week has it: at its old time', () => {
    expect(week([move({ phase: 'unsure' })])).toEqual(EVENTS)
  })
})
