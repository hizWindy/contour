/**
 * Made-up Calendar answers for the tests (PLAN-V35 Part 6), in the routes' own shapes. The week is
 * 7 to 13 December 2026 (a Monday to a Sunday) in Melbourne, which is 11 hours ahead of UTC then.
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample.
 *
 * The client meetings of the same week (PLAN-V41 T2-2) are in `fixtures-meetings.ts`.
 */
import type { CalendarEvent, CalendarWeek, OutlookConnection } from '@/api/hooks/calendar'

export const MELBOURNE = 'Australia/Melbourne'
export const PERTH = 'Australia/Perth'

/** Tuesday 8 December 2026, 10:15 am in Melbourne. */
export const NOW = '2026-12-07T23:15:00Z'
export const THIS_MONDAY = '2026-12-07'
export const NEXT_MONDAY = '2026-12-14'
export const LAST_MONDAY = '2026-11-30'

/** The server's own words (`apps/calendar/connect.py`). */
export const SERVER_WORDS = {
  off: "Calendar isn't set up yet. An admin needs to add Contour's Microsoft app.",
  connectFirst: 'Connect your Outlook calendar first.',
  reconnect: 'Microsoft no longer accepts the saved sign-in. Connect your Outlook calendar again.',
  signInFirst:
    "Sign-in is off on this computer, so Contour can't tell whose calendar it is. Connect from the live site.",
} as const

export const MICROSOFT_ADDRESS =
  'https://login.microsoftonline.com/sample-tenant/oauth2/v2.0/authorize?client_id=sample&state=abc'

export function event(
  overrides: Partial<CalendarEvent> & Pick<CalendarEvent, 'id'>,
): CalendarEvent {
  return {
    title: 'Team stand-up',
    starts_at: '2026-12-06T22:00:00Z',
    ends_at: '2026-12-06T22:30:00Z',
    all_day: false,
    busy: true,
    tentative: false,
    place: null,
    booked_here: false,
    booking_id: null,
    company_name: null,
    ...overrides,
  }
}

/** Monday 9:00 to 9:30 am. */
export const STAND_UP = event({ id: 'e-stand-up' })
/** Tuesday 10:00 to 11:00 am, booked here for Northwind. */
export const NORTHWIND = event({
  id: 'e-northwind',
  title: 'Northwind fit-out meeting',
  starts_at: '2026-12-07T23:00:00Z',
  ends_at: '2026-12-08T00:00:00Z',
  place: 'Level 3, 1 Sample Street',
  booked_here: true,
  booking_id: '0a0a0a0a-1111-2222-3333-444444444444',
  company_name: 'Northwind',
})
/** Tuesday 10:30 to 11:30 am: it overlaps the Northwind meeting. */
export const DESIGN_REVIEW = event({
  id: 'e-design',
  title: 'Design review',
  starts_at: '2026-12-07T23:30:00Z',
  ends_at: '2026-12-08T00:30:00Z',
})
/** Tuesday 3:00 to 3:30 pm. */
export const CALL_BACK = event({
  id: 'e-call-back',
  title: 'Call back Sample Logistics Pty Ltd',
  starts_at: '2026-12-08T04:00:00Z',
  ends_at: '2026-12-08T04:30:00Z',
})
/** Wednesday 12:30 to 1:30 pm, not confirmed. */
export const LUNCH = event({
  id: 'e-lunch',
  title: 'Lunch with Pat Sample',
  starts_at: '2026-12-09T01:30:00Z',
  ends_at: '2026-12-09T02:30:00Z',
  tentative: true,
})
/** Thursday 2:00 to 3:00 pm, shown as free in Outlook. */
export const FOCUS = event({
  id: 'e-focus',
  title: 'Focus time',
  starts_at: '2026-12-10T03:00:00Z',
  ends_at: '2026-12-10T04:00:00Z',
  busy: false,
})
/** All day on Friday 11 December: its two midnights are UTC days, as Outlook sends them. */
export const SITE_DAY = event({
  id: 'e-site-day',
  title: 'Site visit day',
  starts_at: '2026-12-11T00:00:00Z',
  ends_at: '2026-12-12T00:00:00Z',
  all_day: true,
})

export const EVENTS: CalendarEvent[] = [
  STAND_UP,
  NORTHWIND,
  DESIGN_REVIEW,
  CALL_BACK,
  LUNCH,
  FOCUS,
  SITE_DAY,
]

/** The UTC moment a day starts in Melbourne that December (11 hours ahead). */
export function melbourneMidnight(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 11 * 3_600_000).toISOString()
}

/** A connected week, from its Monday, in Melbourne: or as many days as asked. */
export function weekOut(
  events: CalendarEvent[] = EVENTS,
  overrides: Partial<CalendarWeek> = {},
  monday: string = THIS_MONDAY,
  days = 7,
): CalendarWeek {
  const start = Date.parse(melbourneMidnight(monday))
  return {
    state: 'connected',
    error: null,
    time_zone: MELBOURNE,
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(start + days * 86_400_000).toISOString(),
    day_start: '08:30',
    day_end: '17:30',
    events,
    ...overrides,
  }
}

/** A week's answer for someone with no week to show. */
export function noWeek(state: 'off' | 'not_connected' | 'reconnect'): CalendarWeek {
  const error =
    state === 'off'
      ? SERVER_WORDS.off
      : state === 'reconnect'
        ? SERVER_WORDS.reconnect
        : SERVER_WORDS.connectFirst
  return weekOut([], { state, error })
}

export function connectionOut(overrides: Partial<OutlookConnection> = {}): OutlookConnection {
  return {
    state: 'connected',
    email: 'jo.sample@example.test',
    connected_at: '2026-12-01T02:00:00Z',
    time_zone: MELBOURNE,
    error: null,
    ...overrides,
  }
}

export const NOT_CONNECTED = connectionOut({
  state: 'not_connected',
  email: null,
  connected_at: null,
})
export const RECONNECT = connectionOut({ state: 'reconnect', error: SERVER_WORDS.reconnect })
export const OFF = connectionOut({
  state: 'off',
  email: null,
  connected_at: null,
  error: SERVER_WORDS.off,
})
