/** What the message says at each place (PLAN-V41 T1-2, "Words on screen", `message-words.ts`). */
import { describe, expect, it } from 'vitest'
import { BOOKING_ID, bookingOut, WED_LABEL } from './fixtures'
import { keepTimes, labelOf, messageOf, type Message } from './message-words'
import { meetingOf } from './same-meeting'
import { fieldsFrom, type BookingStart } from './start'
import type { OnItsWay } from './way'

function way(changes: Partial<OnItsWay> = {}): OnItsWay {
  const start: BookingStart = { source: 'calendar' }
  return {
    key: 'key-1',
    start,
    fields: fieldsFrom(start),
    moving: false,
    meeting: meetingOf(start, fieldsFrom(start)),
    phase: 'holding',
    name: 'Sample Logistics',
    when: 'Tue 5 Jan, 10:00 am',
    check: null,
    clash: null,
    booking: null,
    bookingId: null,
    kept: false,
    repeated: false,
    why: null,
    ...changes,
  }
}

const WHO = 'Sample Logistics, Tue 5 Jan, 10:00 am'
const CLASH = 'You have another meeting at 10:30 am.'
const REFUSED = "Outlook didn't answer just now. Try again in a minute."

describe('messageOf', () => {
  it.each<[string, Partial<OnItsWay>, Partial<Message>]>([
    [
      'after the press',
      {},
      {
        title: 'Booking Sample Logistics, Tue 5 Jan, 10:00 am',
        lines: [],
        act: 'undo',
        stays: true,
        letsGo: false,
      },
    ],
    [
      'after the press, before its check',
      { when: null },
      { title: 'Booking Sample Logistics', act: 'undo' },
    ],
    [
      'after the press, with nobody picked',
      { name: null, when: null },
      { title: 'Booking a meeting' },
    ],
    [
      'after the press of a move',
      { moving: true },
      { title: 'Moving Sample Logistics to Tue 5 Jan, 10:00 am', act: 'undo' },
    ],
    [
      'the 5 seconds are over, and the check is late',
      { phase: 'checking' },
      { lines: ['Checking the time…'], act: 'undo', stays: true },
    ],
    ['while it goes', { phase: 'sending' }, { lines: ['Sending…'], act: null, stays: true }],
    [
      'a clash that came after the press: next to Undo',
      { clash: CLASH },
      { title: 'Booking Sample Logistics, Tue 5 Jan, 10:00 am', lines: [CLASH], act: 'undo' },
    ],
    [
      'the same while it goes, since it may have come a moment before',
      { phase: 'sending', clash: CLASH },
      { lines: [CLASH, 'Sending…'] },
    ],
    [
      'and at the end',
      { phase: 'booked', booking: bookingOut(), clash: CLASH },
      { title: 'Booked. The invite is on its way.', lines: [WHO, CLASH] },
    ],
    [
      'booked, with a guest',
      { phase: 'booked', booking: bookingOut() },
      {
        tone: 'success',
        title: 'Booked. The invite is on its way.',
        lines: [WHO],
        act: 'calendar',
        stays: false,
      },
    ],
    [
      'booked, with nobody invited: never an invite that did not go',
      { phase: 'booked', booking: bookingOut({ contact: null }) },
      { title: 'Booked. Nobody was invited.' },
    ],
    [
      'booked by this key before',
      { phase: 'booked', booking: bookingOut(), repeated: true },
      {
        title: `This meeting with Northwind was already booked: ${WED_LABEL}. Nothing new was sent.`,
        lines: [],
      },
    ],
    [
      'booked by this key before, with a guest and no company',
      { phase: 'booked', booking: bookingOut({ company: null }), repeated: true },
      {
        title: `This meeting with Jo Sample was already booked: ${WED_LABEL}. Nothing new was sent.`,
      },
    ],
    [
      'booked by this key before, with nobody named',
      { phase: 'booked', booking: bookingOut({ company: null, contact: null }), repeated: true },
      { title: `This meeting was already booked: ${WED_LABEL}. Nothing new was sent.` },
    ],
    [
      'booked from another card: the server says which meeting stands, and there is no Try again',
      { phase: 'already', why: 'You have a meeting with Jo Sample at that time already: then.' },
      {
        tone: 'warning',
        title: 'Already booked.',
        lines: [
          'Sample Logistics',
          'You have a meeting with Jo Sample at that time already: then.',
        ],
        act: 'calendar',
        stays: false,
        lastsMs: 10_000,
        letsGo: true,
      },
    ],
    [
      'moved',
      { phase: 'booked', moving: true, booking: bookingOut() },
      { title: 'Moved. Outlook told the guest.' },
    ],
    [
      'moved, with no guest',
      { phase: 'booked', moving: true, booking: bookingOut({ contact: null }) },
      { title: 'Moved.' },
    ],
    [
      'something to fix',
      { phase: 'fix', why: 'That time has passed. Pick a later one.' },
      {
        tone: 'warning',
        title: 'Not booked yet.',
        lines: [WHO, 'That time has passed. Pick a later one.'],
        act: 'open',
        stays: true,
        letsGo: false,
      },
    ],
    [
      'a move with something to fix',
      { phase: 'fix', moving: true, why: 'Pick a later one.' },
      { title: 'Not moved yet.' },
    ],
    [
      'Outlook refused it, and the server kept it',
      { phase: 'unsure', kept: true, why: REFUSED },
      {
        tone: 'warning',
        title: 'Not confirmed yet.',
        lines: [WHO, REFUSED, 'It waits in Calendar.'],
        act: 'again',
        also: 'look',
        letsGo: true,
      },
    ],
    [
      'no answer, and nothing is known to be kept: it never says that it waits',
      { phase: 'unsure', kept: false, why: "Contour didn't hear back." },
      {
        title: 'Not confirmed yet.',
        lines: [WHO, "Contour didn't hear back."],
        act: 'again',
        also: 'look',
        letsGo: false,
      },
    ],
    [
      'in Outlook, and HubSpot’s half is missing',
      { phase: 'finish', why: "HubSpot didn't take the meeting." },
      {
        title: 'Booked in Outlook. HubSpot is still missing it.',
        lines: [WHO, "HubSpot didn't take the meeting."],
        act: 'finish',
      },
    ],
    [
      'its tab was closed in the 5 seconds',
      { phase: 'unsent', name: 'Northwind' },
      {
        tone: 'warning',
        title: "Your booking with Northwind wasn't sent.",
        lines: [],
        act: 'open',
        stays: true,
      },
    ],
    [
      'the same, with nobody picked',
      { phase: 'unsent', name: null },
      { title: "Your booking wasn't sent." },
    ],
    [
      'the same, for a move',
      { phase: 'unsent', moving: true, bookingId: BOOKING_ID, name: 'Northwind' },
      { title: "Your new time with Northwind wasn't sent." },
    ],
  ])('%s', (_name, changes, expected) => {
    expect(messageOf(way(changes), false)).toMatchObject(expected)
  })

  it('offers no way to Calendar on Calendar', () => {
    const booked = way({ phase: 'booked', booking: bookingOut() })
    expect(messageOf(booked, true).act).toBeNull()
    expect(messageOf(booked, false).act).toBe('calendar')
  })

  it('offers "Show it" on Calendar when its day isn’t on the screen, for 10 seconds', () => {
    const booked = way({ phase: 'booked', booking: bookingOut() })
    expect(messageOf(booked, true, false)).toMatchObject({
      title: 'Booked. The invite is on its way.',
      act: 'show',
      stays: false,
      lastsMs: 10_000,
    })
    // From another page it is the way to Calendar, whatever its day.
    expect(messageOf(booked, false, false).act).toBe('calendar')
    expect(messageOf(booked, true, true).lastsMs).toBeUndefined()
  })

  it('names each button as the plan does', () => {
    const acts = ['undo', 'again', 'look', 'finish', 'open', 'calendar', 'show'] as const
    expect(acts.map(labelOf)).toEqual([
      'Undo',
      'Try again',
      'Check Calendar',
      'Finish',
      'Open',
      'Open Calendar',
      'Show it',
    ])
  })
})

describe('keepTimes', () => {
  // A dot here is a space that never breaks.
  it.each([
    [
      'Booking Sample Logistics, Tue 5 Jan, 10:00 am',
      'Booking Sample Logistics, Tue·5·Jan, 10:00·am',
    ],
    ['You have another meeting at 10:30 am.', 'You have another meeting at 10:30·am.'],
    [
      'Moving Northwind to Wed 20 Jan 2027, 2:00 pm',
      'Moving Northwind to Wed·20·Jan 2027, 2:00·pm',
    ],
    ['That time has passed. Pick a later one.', 'That time has passed. Pick a later one.'],
    ['Booking Level 3 amenities', 'Booking Level 3 amenities'],
  ])('%s', (words, expected) => {
    expect(keepTimes(words)).toBe(expected.replaceAll('·', '\u00a0'))
  })
})
