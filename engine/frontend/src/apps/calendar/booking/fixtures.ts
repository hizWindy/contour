/**
 * Made-up booking answers for the tests (PLAN-V35 T6-4 to T6-8), in the routes' own shapes. It is
 * Tuesday 8 December 2026, 10:15 am in Melbourne (`../fixtures.ts`), 11 hours ahead of UTC.
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample.
 */
import type {
  Booking,
  BookingBrief,
  BookingDraft,
  BookingDraftIn,
  Clash,
  ClashCheck,
  FollowUpCard,
  FreeTimes,
} from '@/api/hooks/bookings'
import { MELBOURNE, NORTHWIND } from '../fixtures'

/** The booking behind the week's "Northwind fit-out meeting": Tuesday 10:00 to 11:00 am. */
export const BOOKING_ID = NORTHWIND.booking_id ?? ''
/** One made by a test's own "Book it". */
export const NEW_BOOKING_ID = '0b0b0b0b-1111-2222-3333-444444444444'
/** One that ended yesterday, for "How did it go?". */
export const PAST_BOOKING_ID = '0c0c0c0c-1111-2222-3333-444444444444'
export const FORM_ID = '0d0d0d0d-1111-2222-3333-444444444444'

export const COMPANY = { id: '9001', name: 'Northwind' }
export const JO = {
  id: '7001',
  name: 'Jo Sample',
  job_title: 'Office Manager',
  email: 'jo.sample@northwind.example',
  has_email: true,
}
/** Somebody else at Northwind who can be invited. */
export const SAM = {
  id: '7003',
  name: 'Sam Sample',
  job_title: 'Facilities Lead',
  email: 'sam.sample@northwind.example',
  has_email: true,
}
export const PAT = {
  id: '7002',
  name: 'Pat Sample',
  job_title: null,
  email: null,
  has_email: false,
}

/** Wednesday 9 December, 10:00 to 11:00 am in Melbourne. */
export const WED_10 = '2026-12-08T23:00:00Z'
export const WED_11 = '2026-12-09T00:00:00Z'
/** Thursday 10 December, 2:00 to 3:00 pm. */
export const THU_2 = '2026-12-10T03:00:00Z'
export const THU_3 = '2026-12-10T04:00:00Z'
/** Friday 11 December, 9:30 to 10:30 am. */
export const FRI_930 = '2026-12-10T22:30:00Z'
export const FRI_1030 = '2026-12-10T23:30:00Z'

export const WED_LABEL = 'Wed 9 Dec, 10:00 am'
export const THU_LABEL = 'Thu 10 Dec, 2:00 pm'
/** For a time the card has read, under When: a free time on the card may say the same. */
export const UNDER_WHEN = { selector: '[data-slot="booking-when"] *' } as const

/** The server's own words (`apps/calendar/booking.py`). */
export const BOOKING_WORDS = {
  connectFirst: 'Connect your Outlook calendar first.',
  connectAgain:
    'Microsoft no longer accepts the saved sign-in. Connect your Outlook calendar again.',
  noEmail: 'Jo Sample has no email in HubSpot. Add one in HubSpot, or pick someone else.',
  whichOne: 'More than one person matches. Pick who to invite.',
  noTime: 'Pick a time.',
  inPast: 'That time has passed. Pick a later one.',
  timedOut: "Outlook didn't answer in time. Press Finish to check and send what is missing.",
  hubspotMissing: "HubSpot didn't take the meeting. Press Finish to send it again.",
} as const

export function freeTimesOut(overrides: Partial<FreeTimes> = {}): FreeTimes {
  return {
    state: 'connected',
    error: null,
    minutes: 60,
    time_zone: MELBOURNE,
    slots: [
      { day: '2026-12-09', starts_at: WED_10, ends_at: WED_11, label: 'Wed 9 Dec, 10:00 am' },
      { day: '2026-12-10', starts_at: THU_2, ends_at: THU_3, label: 'Thu 10 Dec, 2:00 pm' },
      { day: '2026-12-11', starts_at: FRI_930, ends_at: FRI_1030, label: 'Fri 11 Dec, 9:30 am' },
    ],
    ...overrides,
  }
}

export function noFreeTimes(state: 'off' | 'not_connected' | 'reconnect'): FreeTimes {
  return freeTimesOut({
    state,
    slots: [],
    error: state === 'not_connected' ? null : 'Connect your Outlook calendar again.',
  })
}

/** What my calendar says of a time: it is free, unless a test gives what else is on. */
export function clashOut(clashes: Clash[] = [], overrides: Partial<ClashCheck> = {}): ClashCheck {
  return {
    state: 'connected',
    clashes,
    outside_hours: false,
    in_past: false,
    error: null,
    ...overrides,
  }
}

/** Another meeting, Wednesday 9 December, 10:30 to 11:30 am. */
export const REVIEW_CLASH: Clash = {
  title: 'Design review',
  starts_at: '2026-12-08T23:30:00Z',
  ends_at: '2026-12-09T00:30:00Z',
  travel: false,
}

/** Microsoft refused the saved sign-in while it was asked (`apps/calendar/times.py`). */
export function reconnectFirst(): ClashCheck {
  return clashOut([], { state: 'reconnect', error: BOOKING_WORDS.connectAgain })
}

/** A draft that is ready to book: Northwind, Jo Sample, Wednesday at 10, at their office. */
export function draftOut(overrides: Partial<BookingDraft> = {}): BookingDraft {
  return {
    state: 'connected',
    ready: true,
    problems: [],
    company: COMPANY,
    contact: JO,
    contact_choices: [],
    deal: null,
    starts_at: WED_10,
    ends_at: WED_11,
    minutes: 60,
    time_zone: MELBOURNE,
    when_label: WED_LABEL,
    clashes: [],
    in_past: false,
    outside_hours: false,
    place_kind: 'their_office',
    place: 'Level 3, 1 Sample Street',
    title: 'Contour and Northwind',
    invite_text: 'Meeting with Contour at your office: Level 3, 1 Sample Street.',
    log_to_hubspot: true,
    ...overrides,
  }
}

/** "Thu 10 Dec, 2:30 pm", as the server writes a time. */
export function whenLabel(at: string): string {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: MELBOURNE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(new Date(at))
  const part = (type: string): string => parts.find((one) => one.type === type)?.value ?? ''
  const clock = `${part('hour')}:${part('minute')} ${part('dayPeriod').toLowerCase()}`
  return `${part('weekday')} ${part('day')} ${part('month')}, ${clock}`
}

/** As the server writes a moment: no parts of a second. */
function iso(at: number): string {
  return new Date(at).toISOString().replace('.000Z', 'Z')
}

/** A day and a time of the clock in Melbourne, 11 hours ahead of UTC in December. */
export function inMelbourne(day: string, time: string): string {
  return iso(Date.parse(`${day}T${time}:00+11:00`))
}

/**
 * The draft that says back what it was asked, as the server does: for a test that types in the
 * card. Jo is invited unless another guest was picked.
 */
export function draftFor(
  body: BookingDraftIn,
  overrides: Partial<BookingDraft> = {},
): BookingDraft {
  const starts =
    body.day && body.time ? inMelbourne(body.day, body.time) : (body.starts_at ?? WED_10)
  const minutes = body.minutes ?? 60
  const kind = body.place_kind ?? 'their_office'
  return draftOut({
    contact: [SAM, PAT].find((one) => one.id === body.contact_id) ?? JO,
    starts_at: starts,
    ends_at: iso(Date.parse(starts) + minutes * 60_000),
    minutes,
    when_label: whenLabel(starts),
    place_kind: kind,
    place: body.place ?? (kind === 'their_office' ? 'Level 3, 1 Sample Street' : null),
    title: body.title ?? 'Contour and Northwind',
    ...overrides,
  })
}

export function bookingOut(overrides: Partial<Booking> = {}): Booking {
  return {
    id: NEW_BOOKING_ID,
    status: 'booked',
    needs_finish: false,
    error: null,
    title: 'Contour and Northwind',
    starts_at: WED_10,
    ends_at: WED_11,
    time_zone: MELBOURNE,
    when_label: WED_LABEL,
    place_kind: 'their_office',
    place: 'Level 3, 1 Sample Street',
    company: COMPANY,
    contact: { id: JO.id, name: JO.name },
    deal_id: null,
    source: 'calendar',
    source_ref: null,
    hubspot_state: 'done',
    hubspot_meeting_id: '5001',
    meeting_form_id: null,
    outlook_link: 'https://outlook.office.com/calendar/item/sample',
    follow_up: 'none',
    created_at: '2026-12-07T23:10:00Z',
    cancelled_at: null,
    ...overrides,
  }
}

/** The week's own Northwind meeting: today, 10:00 to 11:00 am. */
export const NORTHWIND_BOOKING = bookingOut({
  id: BOOKING_ID,
  title: NORTHWIND.title,
  starts_at: NORTHWIND.starts_at,
  ends_at: NORTHWIND.ends_at,
  when_label: 'Tue 8 Dec, 10:00 am',
})

/** Yesterday's meeting, which Today asks about. */
export const PAST_BOOKING = bookingOut({
  id: PAST_BOOKING_ID,
  starts_at: '2026-12-07T03:00:00Z',
  ends_at: '2026-12-07T04:00:00Z',
  when_label: 'Mon 7 Dec, 2:00 pm',
  follow_up: 'asked',
})

export function briefOut(overrides: Partial<BookingBrief> = {}): BookingBrief {
  return {
    booking: bookingOut({ meeting_form_id: FORM_ID }),
    line: 'Jo Sample, Office Manager. Last call on 2 Dec. 1 open deal.',
    starts_in_minutes: 60,
    who: [{ name: 'Jo Sample', job_title: 'Office Manager' }],
    last_contact: {
      kind: 'call',
      at: '2026-12-02T01:00:00Z',
      by: 'Pat Sample',
      outcome: 'Connected',
      title: null,
      said: 'Their lease ends in June. They want to see two floor plans.',
    },
    deal: {
      id: '8001',
      name: 'Northwind fit-out',
      stage: 'Proposal',
      amount_aud: '250000',
      close_date: '2026-12-14',
      next_step: 'Send the floor plans',
    },
    news_since: '2026-12-02T01:00:00Z',
    news: [
      {
        words: 'Northwind hired 12 people in Melbourne.',
        on: '2026-12-04',
        found_at: '2026-12-05T02:00:00Z',
      },
    ],
    meeting_form_id: FORM_ID,
    ...overrides,
  }
}

export function followUpCard(overrides: Partial<FollowUpCard> = {}): FollowUpCard {
  return {
    booking_id: PAST_BOOKING_ID,
    went: 'held',
    notes: 'Went well. They want a proposal by Friday.',
    tasks: [
      { subject: 'Send the proposal', due: '2026-12-11', due_words: 'Friday', kind: 'email' },
      { subject: 'Call Jo Sample', due: '2026-12-15', due_words: 'next week', kind: 'call' },
    ],
    next_step: 'Proposal by Friday',
    sorted_by: 'ai',
    unsure: null,
    ...overrides,
  }
}
