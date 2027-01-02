/** Is the time free? What is asked, and what the answer means (PLAN-V41 T1-3, `clash.ts`). */
import { describe, expect, it } from 'vitest'
import type { BookingDraftIn, Clash, ClashCheck, ClashIn } from '@/api/hooks/bookings'
import { MELBOURNE } from '../fixtures'
import {
  calendarLook,
  clashAsk,
  clashNames,
  clashWords,
  connectProblem,
  sameAsk,
  type CalendarLook,
} from './clash'
import {
  BOOKING_ID,
  BOOKING_WORDS,
  clashOut,
  REVIEW_CLASH,
  draftOut,
  reconnectFirst,
  THU_2,
  WED_10,
  WED_11,
} from './fixtures'

const WED: BookingDraftIn = { company_id: '9001', day: '2026-12-09', time: '10:00' }
const ASK: ClashIn = { starts_at: WED_10, ends_at: WED_11, place_kind: 'their_office' }

function clash(changes: Partial<Clash> = {}): Clash {
  return { ...REVIEW_CLASH, ...changes }
}

describe('what is asked', () => {
  const answered = { asked: WED, draft: draftOut() }

  it.each<[string, BookingDraftIn, typeof answered | null, ClashIn | null]>([
    ['the draft’s own times, never the words', WED, answered, ASK],
    ['nothing before the first draft', WED, null, null],
    ['nothing for a time the draft hasn’t read', { ...WED, time: '14:00' }, answered, null],
    ['nothing for a day it hasn’t read', { ...WED, day: '2026-12-10' }, answered, null],
    ['nothing for a length it hasn’t read', { ...WED, minutes: 90 }, answered, null],
    [
      'a new place at once: the times are known',
      { ...WED, place_kind: 'online' },
      answered,
      { ...ASK, place_kind: 'online' },
    ],
    ['the same for another person', { ...WED, contact_id: '7003' }, answered, ASK],
    [
      'for a move, its own booking: it never clashes with itself',
      { booking_id: BOOKING_ID },
      { asked: { booking_id: BOOKING_ID }, draft: draftOut() },
      { ...ASK, booking_id: BOOKING_ID },
    ],
    [
      'nothing while there is no time',
      { company_id: '9001' },
      { asked: { company_id: '9001' }, draft: draftOut({ starts_at: null, ends_at: null }) },
      null,
    ],
    [
      'nothing for a time that has passed',
      WED,
      { asked: WED, draft: draftOut({ in_past: true, ready: false }) },
      null,
    ],
    [
      'nothing while my Outlook isn’t connected',
      WED,
      { asked: WED, draft: draftOut({ state: 'reconnect', ready: false }) },
      null,
    ],
  ])('%s', (_name, asked, last, expected) => {
    expect(clashAsk(asked, last)).toEqual(expected)
  })

  it('knows the same question', () => {
    expect(sameAsk(ASK, { ...ASK })).toBe(true)
    expect(sameAsk(ASK, { ...ASK, booking_id: null })).toBe(true)
    expect(sameAsk(ASK, { ...ASK, place_kind: 'online' })).toBe(false)
    expect(sameAsk(ASK, { ...ASK, starts_at: THU_2 })).toBe(false)
    expect(sameAsk(ASK, { ...ASK, booking_id: BOOKING_ID })).toBe(false)
    expect(sameAsk(ASK, null)).toBe(false)
    expect(sameAsk(null, null)).toBe(true)
  })
})

describe('what the card says of my calendar', () => {
  const last = { asked: WED, draft: draftOut() }
  const answered = (answer: ClashCheck | undefined, failed = false, ask: ClashIn | null = ASK) => ({
    ask,
    answer,
    failed,
  })

  it.each<
    [string, BookingDraftIn, typeof last | null, ReturnType<typeof answered>, CalendarLook['kind']]
  >([
    ['no time yet', { company_id: '9001', day: '2026-12-09' }, null, answered(undefined), 'none'],
    ['the draft is on its way', WED, null, answered(undefined, false, null), 'checking'],
    ['Outlook is being asked', WED, last, answered(undefined), 'checking'],
    ['free', WED, last, answered(clashOut()), 'free'],
    ['a clash', WED, last, answered(clashOut([REVIEW_CLASH])), 'clash'],
    ['Outlook didn’t answer', WED, last, answered(undefined, true), 'unknown'],
    [
      'Outlook must be connected again: said at the top',
      WED,
      last,
      answered(reconnectFirst()),
      'none',
    ],
    [
      'the answer is for the time before this one',
      { ...WED, time: '14:00' },
      last,
      answered(clashOut([REVIEW_CLASH])),
      'checking',
    ],
    [
      'the answer is for the place before this one',
      { ...WED, place_kind: 'online' },
      last,
      answered(clashOut()),
      'checking',
    ],
    [
      'a time that has passed: the draft says so',
      WED,
      { asked: WED, draft: draftOut({ in_past: true, ready: false }) },
      answered(undefined, false, null),
      'none',
    ],
    [
      'a move, before its first draft',
      { booking_id: BOOKING_ID },
      null,
      answered(undefined, false, null),
      'checking',
    ],
  ])('%s', (_name, body, checked, read, expected) => {
    expect(calendarLook(body, checked, read).kind).toBe(expected)
  })
})

describe('its words', () => {
  it.each<[string, Clash[], string | null, string]>([
    ['nothing', [], null, ''],
    ['one meeting', [REVIEW_CLASH], 'You have another meeting at 10:30 am.', 'Design review'],
    [
      'one that is clear, but not the way there',
      [clash({ travel: true })],
      'Your meeting at 10:30 am leaves no time to travel.',
      'Design review',
    ],
    [
      'two meetings',
      [REVIEW_CLASH, clash({ title: 'Team lunch', starts_at: '2026-12-09T01:00:00Z' })],
      'You have 2 other meetings then.',
      'Design review at 10:30 am, Team lunch at 12:00 pm',
    ],
    [
      'a whole day',
      [
        clash({
          title: 'Leave',
          starts_at: '2026-12-08T13:00:00Z',
          ends_at: '2026-12-09T13:00:00Z',
        }),
      ],
      'You have something on all day.',
      'Leave',
    ],
    [
      'a whole day of 23 hours, as summer time starts',
      [
        clash({
          title: 'Leave',
          starts_at: '2026-10-03T14:00:00Z',
          ends_at: '2026-10-04T13:00:00Z',
        }),
      ],
      'You have something on all day.',
      'Leave',
    ],
    [
      'one that starts at midnight and isn’t the whole day',
      [clash({ title: 'Night shift', starts_at: '2026-12-08T13:00:00Z' })],
      'You have another meeting at 12:00 am.',
      'Night shift',
    ],
    [
      'a time that can’t be read',
      [clash({ starts_at: 'later' })],
      'You have another meeting then.',
      'Design review',
    ],
  ])('%s', (_name, clashes, words, names) => {
    expect(clashWords(clashes, MELBOURNE)).toBe(words)
    expect(clashNames(clashes, MELBOURNE)).toBe(names)
  })

  it('are in my own Outlook’s time zone', () => {
    expect(clashWords([REVIEW_CLASH], 'Australia/Perth')).toBe(
      'You have another meeting at 7:30 am.',
    )
  })

  it('Outlook must be connected again: as a problem of the draft’s own', () => {
    expect(connectProblem(undefined)).toBeNull()
    expect(connectProblem(clashOut([REVIEW_CLASH]))).toBeNull()
    expect(connectProblem(reconnectFirst())).toEqual({
      code: 'outlook_reconnect',
      words: BOOKING_WORDS.connectAgain,
    })
    expect(connectProblem(clashOut([], { state: 'not_connected' }))).toEqual({
      code: 'outlook_not_connected',
      words: 'Connect your Outlook calendar again.',
    })
  })
})
