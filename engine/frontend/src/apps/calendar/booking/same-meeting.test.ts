/** Which meeting a booking is, and when two are one (PLAN-V41 T1-6, `same-meeting.ts`). */
import { describe, expect, it } from 'vitest'
import { BOOKING_ID, JO, SAM, THU_2, WED_10 } from './fixtures'
import { asMeeting, isSameMeeting, meetingOf, type Meeting } from './same-meeting'
import { fieldsFrom, type BookingStart } from './start'

const WED = Date.parse(WED_10)
const THU = Date.parse(THU_2)
const FROM_PREP: BookingStart = { source: 'call_prep', contactId: JO.id, startsAt: WED_10 }

describe('meetingOf', () => {
  const draft = { contact: SAM, starts_at: THU_2 }

  it.each<[string, BookingStart, Parameters<typeof meetingOf>[2], Partial<Meeting>]>([
    [
      'a free time in call prep: the person and the time that was pressed',
      FROM_PREP,
      null,
      { booking: null, note: null, guest: JO.id, at: WED },
    ],
    [
      'what the server read wins over what was picked',
      FROM_PREP,
      draft,
      { guest: SAM.id, at: THU },
    ],
    [
      'a time that was only typed is nobody’s guess: the server reads it',
      { source: 'calendar', contactId: JO.id, day: '2026-12-09', time: '10:00' },
      null,
      { guest: JO.id, at: null },
    ],
    [
      'nobody is invited, so the guest isn’t known',
      FROM_PREP,
      { contact: null, starts_at: WED_10 },
      { guest: null, at: WED },
    ],
    [
      'a call note’s, by its note',
      { source: 'call_note', sourceRef: 'note-1' },
      null,
      { note: 'note-1' },
    ],
    [
      'an id from anywhere else isn’t a note’s',
      { source: 'assistant', sourceRef: 'note-1' },
      null,
      { note: null },
    ],
    [
      'a move, by its booking',
      { source: 'calendar', bookingId: BOOKING_ID },
      null,
      { booking: BOOKING_ID },
    ],
  ])('%s', (_name, start, read, expected) => {
    expect(meetingOf(start, fieldsFrom(start), read)).toMatchObject(expected)
  })
})

describe('isSameMeeting', () => {
  const meeting = (changes: Partial<Meeting> = {}): Meeting => ({
    booking: null,
    note: null,
    guest: JO.id,
    at: WED,
    ...changes,
  })

  it.each<[string, Partial<Meeting>, Partial<Meeting>, boolean]>([
    ['the same guest at the same start', {}, {}, true],
    ['the same guest at another time', {}, { at: THU }, false],
    ['another guest at the same start', {}, { guest: SAM.id }, false],
    [
      'my own time, with no guest: nobody gets two invites',
      { guest: null },
      { guest: null },
      false,
    ],
    ['a time that isn’t known yet', { at: null }, { at: null }, false],
    [
      'the same call note, at another time with somebody else',
      { note: 'note-1' },
      { note: 'note-1', guest: SAM.id, at: THU },
      true,
    ],
    [
      'two notes that agreed on one meeting: still one invite',
      { note: 'note-1' },
      { note: 'note-2' },
      true,
    ],
    ['two notes, each with its own', { note: 'note-1' }, { note: 'note-2', at: THU }, false],
    ['two moves of one booking', { booking: 'b-1' }, { booking: 'b-1', at: THU }, true],
    ['moves of two bookings', { booking: 'b-1' }, { booking: 'b-2' }, false],
    ['a move, and a new meeting then', { booking: 'b-1' }, {}, false],
  ])('%s: %#', (_name, a, b, expected) => {
    expect(isSameMeeting(meeting(a), meeting(b))).toBe(expected)
    expect(isSameMeeting(meeting(b), meeting(a))).toBe(expected)
  })
})

describe('asMeeting', () => {
  const whole: Meeting = { booking: null, note: 'note-1', guest: JO.id, at: WED }

  it('reads back what was kept', () => {
    expect(asMeeting(JSON.parse(JSON.stringify(whole)))).toEqual(whole)
  })

  it.each([undefined, null, 'note-1', {}, { ...whole, at: WED_10 }, { ...whole, guest: 7 }])(
    'reads %j as nothing',
    (value) => {
      expect(asMeeting(value)).toBeNull()
    },
  )
})
