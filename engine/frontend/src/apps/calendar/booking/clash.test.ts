/** Is the time free? What is asked, and what the answer means (PLAN-V41 T1-3, `clash.ts`). */
import { describe, expect, it } from 'vitest'
import type { BookingDraftIn, Clash, ClashCheck, ClashIn } from '@/api/hooks/bookings'
import { MELBOURNE } from '../fixtures'
import {
  allThen,
  calendarLook,
  clashAsk,
  clashNames,
  clashNote,
  clashWords,
  connectProblem,
  ownBookings,
  sameAsk,
  stillFree,
  type CalendarLook,
  type OnThen,
} from './clash'
import {
  BOOKING_ID,
  BOOKING_WORDS,
  bookingOut,
  clashOut,
  freeTimesOut,
  REVIEW_CLASH,
  draftOut,
  reconnectFirst,
  THU_2,
  THU_3,
  WED_10,
  WED_11,
} from './fixtures'
import { meetingOf } from './same-meeting'
import { fieldsFrom, type BookingStart } from './start'
import type { OnItsWay } from './way'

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

// --- My own bookings that Outlook doesn't have yet (T1-6) ----------------------------------------

/** Northwind, Wednesday at 10:00 for an hour: pressed, and its 5 seconds run. */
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

const TO_THURSDAY: Partial<OnItsWay> = {
  moving: true,
  bookingId: BOOKING_ID,
  check: draftOut({ starts_at: THU_2, ends_at: THU_3 }),
}
const NORTHWIND_AT_10: OnThen = {
  title: 'Northwind',
  starts_at: WED_10,
  ends_at: WED_11,
  travel: false,
  going: 'booking',
}
const at = (starts_at: string, ends_at: string) => ({ starts_at, ends_at })

describe('my own bookings that Outlook doesn’t have yet', () => {
  it.each<[string, Partial<OnItsWay>, Partial<OnThen> | null]>([
    ['its 5 seconds run', {}, NORTHWIND_AT_10],
    ['they are over, and it waits for its check', { phase: 'checking' }, NORTHWIND_AT_10],
    ['it was sent, and nobody has answered', { phase: 'sending' }, NORTHWIND_AT_10],
    ['it waits for Try again', { phase: 'unsure' }, NORTHWIND_AT_10],
    [
      'a free time was picked, and the server hasn’t read it: the card’s own hour',
      { check: null, meeting: { booking: null, note: null, guest: null, at: Date.parse(WED_10) } },
      { starts_at: '2026-12-08T23:00:00.000Z', ends_at: '2026-12-09T00:00:00.000Z' },
    ],
    [
      'the same for half an hour',
      {
        check: null,
        fields: { ...fieldsFrom({ source: 'calendar' }), minutes: 30 },
        meeting: { booking: null, note: null, guest: null, at: Date.parse(WED_10) },
      },
      { ends_at: '2026-12-08T23:30:00.000Z' },
    ],
    ['a time was typed, and the server hasn’t read it', { check: null }, null],
    ['a move counts at its new time', TO_THURSDAY, { starts_at: THU_2, going: 'moving' }],
    [
      'booked a moment ago: as Outlook will say it',
      { phase: 'booked', booking: bookingOut({ starts_at: WED_10, ends_at: WED_11 }) },
      { title: 'Contour and Northwind', starts_at: WED_10, ends_at: WED_11, travel: false },
    ],
    ['something to fix: nothing of it was sent', { phase: 'fix' }, null],
    ['a closed tab didn’t send it', { phase: 'unsent' }, null],
    ['its meeting was booked from another card', { phase: 'already' }, null],
  ])('%s', (_name, changes, expected) => {
    const own = ownBookings([way(changes)])
    expect(own).toHaveLength(expected === null ? 0 : 1)
    if (expected !== null) expect(own[0]).toMatchObject(expected)
  })

  it('never the card’s own booking, nor the meeting that it moves', () => {
    expect(ownBookings([way()], { key: 'key-1' })).toEqual([])
    expect(ownBookings([way()], { key: 'key-2' })).toEqual([NORTHWIND_AT_10])
    const moved = way(TO_THURSDAY)
    expect(ownBookings([moved], { key: 'key-2', bookingId: BOOKING_ID })).toEqual([])
    expect(ownBookings([moved], { key: 'key-2', bookingId: null })).toHaveLength(1)
  })

  it.each<[string, { starts_at: string; ends_at: string }, boolean]>([
    ['the same hour', at(WED_10, WED_11), false],
    ['its second half', at('2026-12-08T23:30:00Z', '2026-12-09T00:30:00Z'), false],
    ['all around it', at('2026-12-08T22:00:00Z', '2026-12-09T02:00:00Z'), false],
    ['it starts as the other ends', at(WED_11, '2026-12-09T01:00:00Z'), true],
    ['it ends as the other starts', at('2026-12-08T22:00:00Z', WED_10), true],
    ['another day', at(THU_2, THU_3), true],
  ])('a free time that one of them takes is left out: %s', (_name, slot, stays) => {
    expect(stillFree([slot], [NORTHWIND_AT_10])).toEqual(stays ? [slot] : [])
  })

  it('leaves the other free times as they are', () => {
    const { slots } = freeTimesOut()
    expect(stillFree(slots, [])).toEqual(slots)
    expect(stillFree(slots, [NORTHWIND_AT_10])).toEqual(slots.slice(1))
  })

  describe('at the time on the card', () => {
    const last = { asked: WED, draft: draftOut() }
    const read = (answer?: ClashCheck, failed = false) => ({ ask: ASK, answer, failed })
    const look = (answer?: ClashCheck, failed = false) =>
      calendarLook(WED, last, read(answer, failed), [NORTHWIND_AT_10])

    it('are said at once, before Outlook answers, and when it doesn’t', () => {
      const own = { kind: 'clash', clashes: [NORTHWIND_AT_10] }
      expect(look()).toEqual(own)
      expect(look(undefined, true)).toEqual(own)
      // Outlook calls the time free: it doesn't know yet.
      expect(look(clashOut())).toEqual(own)
    })

    it('are beside what Outlook says, in the order of the day', () => {
      expect(look(clashOut([REVIEW_CLASH]))).toEqual({
        kind: 'clash',
        clashes: [NORTHWIND_AT_10, REVIEW_CLASH],
      })
    })

    it('are said once, when Outlook has one by now', () => {
      const there = clash({ title: 'Contour and Northwind', starts_at: WED_10, ends_at: WED_11 })
      expect(look(clashOut([there]))).toEqual({ kind: 'clash', clashes: [there] })
      expect(allThen(ASK, [there], [NORTHWIND_AT_10])).toEqual([there])
    })

    it('say nothing at another time', () => {
      const other = { ...NORTHWIND_AT_10, starts_at: THU_2, ends_at: THU_3 }
      expect(calendarLook(WED, last, read(clashOut()), [other]).kind).toBe('free')
      expect(calendarLook(WED, last, read(), [other]).kind).toBe('checking')
    })

    it('wait for the draft’s own time, as Outlook does', () => {
      const body = { ...WED, time: '14:00' }
      expect(calendarLook(body, last, read(), [NORTHWIND_AT_10]).kind).toBe('checking')
    })
  })

  it.each<[string, OnThen[], string, string]>([
    [
      'booking',
      [NORTHWIND_AT_10],
      'You’re booking Northwind at 10:00 am.',
      'You can still book this.',
    ],
    [
      'moving',
      [{ ...NORTHWIND_AT_10, going: 'moving' }],
      'You’re moving Northwind to 10:00 am.',
      'You can still book this.',
    ],
    [
      'with nobody named',
      [{ ...NORTHWIND_AT_10, title: '' }],
      'You’re booking a meeting at 10:00 am.',
      'You can still book this.',
    ],
    [
      'beside one of Outlook’s',
      [NORTHWIND_AT_10, REVIEW_CLASH],
      'You have 2 other meetings then.',
      'Northwind at 10:00 am, Design review at 10:30 am. You can still book it.',
    ],
    [
      'one of Outlook’s alone, as before',
      [REVIEW_CLASH],
      'You have another meeting at 10:30 am.',
      'Design review. You can still book it.',
    ],
  ])('in words: %s', (_name, clashes, words, note) => {
    expect(clashWords(clashes, MELBOURNE)).toBe(words.replaceAll('’', "'"))
    expect(clashNote(clashes, MELBOURNE)).toBe(note)
  })
})
