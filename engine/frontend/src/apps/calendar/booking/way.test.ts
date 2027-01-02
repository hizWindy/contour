/** The rules for a booking on its way (PLAN-V41 T1-2, `way.ts`), each with its cases. */
import { describe, expect, it } from 'vitest'
import type { ApiProblem } from '@/api/client'
import type { Booking, BookingDraft, BookingSend } from '@/api/hooks/bookings'
import {
  BOOKING_ID,
  bookingOut,
  COMPANY,
  draftOut,
  JO,
  MEET_LINK,
  NEW_BOOKING_ID,
  NORTHWIND_BOOKING,
  TEAMS_LINK,
  THU_2,
  THU_3,
  WED_10,
  WED_11,
  ZOOM_LINK,
} from './fixtures'
import { fieldsFrom, type BookingFields, type BookingStart } from './start'
import {
  endingOf,
  isBeingSent,
  isDone,
  isUnderway,
  isWaiting,
  keptAfter,
  nameOf,
  offWords,
  reasonOf,
  refusalOf,
  saysNo,
  sendOf,
  waitsForOpen,
  whyNotReady,
  whyUnsure,
  type Phase,
} from './way'

const KEY = 'key-of-this-card'
const FROM_CALENDAR: BookingStart = { source: 'calendar' }
const A_MOVE: BookingStart = { source: 'calendar', bookingId: BOOKING_ID }

function typed(changes: Partial<BookingFields> = {}): BookingFields {
  return { ...fieldsFrom(FROM_CALENDAR), ...changes }
}

function problem(changes: Partial<ApiProblem>): ApiProblem {
  return {
    title: 'Something went wrong',
    detail: null,
    status: 500,
    code: null,
    booking_id: null,
    ...changes,
  } as ApiProblem
}

const REFUSED: Partial<ApiProblem> = { status: 503, code: 'outlook_unavailable' }
const RECONNECT: Partial<ApiProblem> = { status: 409, code: 'outlook_reconnect' }

describe('where a booking is', () => {
  it.each<[Phase, boolean, boolean, boolean]>([
    // phase, its button stays off, Undo still works, its card waits to be opened
    ['holding', true, true, false],
    ['checking', true, true, false],
    ['sending', true, false, false],
    ['unsure', true, false, false],
    ['finish', false, false, false],
    ['fix', false, false, true],
    ['unsent', false, false, true],
    ['booked', false, false, false],
    ['already', false, false, false],
  ])('%s', (phase, underway, waiting, waits) => {
    expect(isUnderway({ phase })).toBe(underway)
    expect(isWaiting({ phase })).toBe(waiting)
    expect(waitsForOpen({ phase })).toBe(waits)
  })

  it.each<[Phase, boolean, string | null]>([
    ['holding', false, 'Booking…'],
    ['checking', false, 'Booking…'],
    ['sending', false, 'Booking…'],
    ['holding', true, 'Moving…'],
    ['sending', true, 'Moving…'],
    ['unsure', false, 'Not confirmed yet'],
    ['unsure', true, 'Not confirmed yet'],
    ['fix', false, null],
    ['booked', false, null],
  ])('the button of one that is %s (a move: %s) says %s', (phase, moving, words) => {
    expect(offWords({ phase, moving })).toBe(words)
  })

  it('the button of no booking is on', () => {
    expect(offWords(null)).toBeNull()
  })
})

describe('who it is with', () => {
  it.each<[string, Partial<BookingFields>, BookingDraft | null, string | null]>([
    [
      'the company just picked, before its check',
      { companyName: 'Sample Labs' },
      draftOut(),
      'Sample Labs',
    ],
    ['the company the check found', {}, draftOut(), COMPANY.name],
    ['the guest, with no company', {}, draftOut({ company: null }), JO.name],
    ['the name as said, with no check', { who: 'Priya' }, null, 'Priya'],
    ['nobody known', {}, null, null],
  ])('%s', (_name, fields, check, expected) => {
    expect(nameOf(typed(fields), check)).toBe(expected)
  })
})

describe('what is sent', () => {
  it('a booking: the check’s own times, place and people, under the card’s key', () => {
    const start: BookingStart = { source: 'call_note', sourceRef: 'note-1' }
    const fields = typed({ day: 'Tuesday', time: 'ten', who: 'Jo', logToHubspot: false })
    expect(sendOf({ key: KEY, start, fields }, draftOut({ title: 'Floor plans' }))).toEqual({
      kind: 'book',
      body: {
        send_key: KEY,
        source: 'call_note',
        source_ref: 'note-1',
        title: 'Floor plans',
        starts_at: WED_10,
        ends_at: WED_11,
        place_kind: 'their_office',
        place: 'Level 3, 1 Sample Street',
        company_id: COMPANY.id,
        contact_id: JO.id,
        deal_id: null,
        log_to_hubspot: false,
      },
    })
  })

  // T2-8: the check's own platform and link, and "What it's about" only when there is some.
  it.each<[string, Partial<BookingDraft>, Record<string, unknown>]>([
    [
      'Microsoft Teams, which makes its own link',
      { place_kind: 'online', place: null, online_with: 'teams', join_url: null },
      { place_kind: 'online', place: null, online_with: 'teams' },
    ],
    [
      'Zoom with the pasted link, tidied',
      { place_kind: 'online', place: null, online_with: 'zoom', join_url: ZOOM_LINK },
      { place_kind: 'online', place: null, online_with: 'zoom', join_url: ZOOM_LINK },
    ],
    [
      'another link, as its place',
      { place_kind: 'other', place: 'https://video.example.test/room' },
      { place_kind: 'other', place: 'https://video.example.test/room' },
    ],
    [
      'what it’s about, for our team',
      { about: 'Show the test fits.', about_in_invite: false },
      { about: 'Show the test fits.', about_in_invite: false },
    ],
    [
      'what it’s about, in the invite too',
      { about: 'Show the test fits.', about_in_invite: true },
      { about: 'Show the test fits.', about_in_invite: true },
    ],
  ])('a booking sends %s', (_name, check, expected) => {
    const sent = sendOf({ key: KEY, start: FROM_CALENDAR, fields: typed() }, draftOut(check))
    expect(sent?.body).toMatchObject(expected)
    const extra = ['online_with', 'join_url', 'about', 'about_in_invite']
    expect(Object.keys(sent?.body ?? {}).filter((part) => extra.includes(part))).toEqual(
      extra.filter((part) => part in expected),
    )
  })

  it.each<[string, Partial<BookingFields>, Record<string, unknown>]>([
    ['a move to a new time keeps its place', { day: '2026-12-10', time: '14:00' }, {}],
    [
      'a move to a new place sends it',
      { placeKind: 'online' },
      { place_kind: 'online', place: null },
    ],
    [
      'a move with a new address sends it',
      { place: '2 Sample Street' },
      { place_kind: 'their_office', place: '2 Sample Street' },
    ],
  ])('%s', (_name, changes, place) => {
    const check = draftOut({
      starts_at: THU_2,
      ends_at: THU_3,
      place_kind: changes.placeKind ?? 'their_office',
      place: changes.placeKind ? null : (changes.place ?? 'Level 3, 1 Sample Street'),
    })
    expect(sendOf({ key: KEY, start: A_MOVE, fields: typed(changes) }, check)).toEqual({
      kind: 'move',
      id: BOOKING_ID,
      body: { change_key: KEY, starts_at: THU_2, ends_at: THU_3, ...place },
    })
  })

  it.each<[string, Partial<BookingFields>, Partial<BookingDraft>, Record<string, unknown>]>([
    [
      'from an office to Microsoft Teams',
      { placeKind: 'online', onlineWith: 'teams' },
      { place_kind: 'online', place: null, online_with: 'teams', join_url: null },
      { place_kind: 'online', place: null, online_with: 'teams' },
    ],
    [
      'from an office to Google Meet',
      { placeKind: 'online', onlineWith: 'meet', links: { meet: MEET_LINK } },
      { place_kind: 'online', place: null, online_with: 'meet', join_url: MEET_LINK },
      { place_kind: 'online', place: null, online_with: 'meet', join_url: MEET_LINK },
    ],
    [
      // The server still names the platform it was on. An office has none, so it isn't sent.
      'from Microsoft Teams to an office',
      { placeKind: 'our_office' },
      { place_kind: 'our_office', place: null, online_with: 'teams', join_url: TEAMS_LINK },
      { place_kind: 'our_office', place: null },
    ],
    [
      'only the time of a meeting on Zoom',
      { day: '2026-12-10', time: '14:00' },
      { place_kind: 'online', place: null, online_with: 'zoom', join_url: ZOOM_LINK },
      {},
    ],
  ])('a move %s', (_name, changes, check, where) => {
    const now = draftOut({
      starts_at: THU_2,
      ends_at: THU_3,
      about: 'Show the test fits.',
      ...check,
    })
    expect(sendOf({ key: KEY, start: A_MOVE, fields: typed(changes) }, now)?.body).toEqual({
      change_key: KEY,
      starts_at: THU_2,
      ends_at: THU_3,
      ...where,
    })
  })

  it('nothing, when the check has no time', () => {
    const check = draftOut({ starts_at: null, ends_at: null })
    expect(sendOf({ key: KEY, start: FROM_CALENDAR, fields: typed() }, check)).toBeNull()
  })
})

describe('why a check can’t be sent', () => {
  it.each<[string, BookingDraft, string | null]>([
    ['it can', draftOut(), null],
    [
      'the server’s sentence',
      draftOut({
        ready: false,
        problems: [{ code: 'in_past', words: 'That time has passed. Pick a later one.' }],
      }),
      'That time has passed. Pick a later one.',
    ],
    [
      'each of them, when there are two',
      draftOut({
        ready: false,
        problems: [
          { code: 'guest_no_email', words: 'Jo Sample has no email in HubSpot.' },
          { code: 'time_missing', words: 'Pick a time.' },
        ],
      }),
      'Jo Sample has no email in HubSpot. Pick a time.',
    ],
    ['no reason at all', draftOut({ ready: false }), ''],
  ])('%s', (_name, check, expected) => {
    expect(whyNotReady(check)).toBe(expected)
  })
})

describe('how the server’s answer ends it', () => {
  const book: BookingSend = {
    kind: 'book',
    body: {
      send_key: KEY,
      source: 'calendar',
      title: 'Contour and Northwind',
      starts_at: WED_10,
      ends_at: WED_11,
      place_kind: 'their_office',
    },
  }
  const move: BookingSend = {
    kind: 'move',
    id: BOOKING_ID,
    body: { change_key: KEY, starts_at: THU_2, ends_at: THU_3 },
  }
  const moveToTeams: BookingSend = {
    kind: 'move',
    id: BOOKING_ID,
    body: { ...move.body, place_kind: 'online', place: null },
  }
  const moveToZoom: BookingSend = {
    kind: 'move',
    id: BOOKING_ID,
    body: {
      ...move.body,
      place_kind: 'online',
      place: null,
      online_with: 'zoom',
      join_url: ZOOM_LINK,
    },
  }
  const WEBEX_LINK = 'https://webex.sample.example/meet/jo'
  const moveToWebex: BookingSend = {
    kind: 'move',
    id: BOOKING_ID,
    body: { ...move.body, place_kind: 'other', place: WEBEX_LINK },
  }
  const ON_WEBEX = {
    place_kind: 'online' as const,
    place: null,
    online_with: null,
    join_url: WEBEX_LINK,
  }
  const moved = { ...NORTHWIND_BOOKING, status: 'moved' as const, starts_at: THU_2, ends_at: THU_3 }
  const online = { ...moved, place_kind: 'online' as const, place: null }

  it.each<[string, BookingSend, Booking, string]>([
    ['booked', book, bookingOut(), 'booked'],
    [
      'booked under this key before, and moved since',
      book,
      bookingOut({ status: 'moved' }),
      'booked',
    ],
    [
      'in Outlook, HubSpot’s half missing',
      book,
      bookingOut({ needs_finish: true, hubspot_state: 'failed' }),
      'finish',
    ],
    [
      'Outlook never confirmed it',
      book,
      bookingOut({ status: 'sending', needs_finish: true }),
      'unsure',
    ],
    ['Outlook refused it', book, bookingOut({ status: 'failed', needs_finish: true }), 'unsure'],
    ['cancelled since', book, bookingOut({ status: 'cancelled' }), 'cancelled'],
    ['moved', move, moved, 'booked'],
    // The same moment, written another way.
    [
      'moved, its time written another way',
      move,
      { ...moved, starts_at: '2026-12-10T03:00:00+00:00', ends_at: '2026-12-10T04:00:00+00:00' },
      'booked',
    ],
    // Outlook didn't confirm the move: the booking comes back with its old time.
    [
      'a move with the old time still on it',
      move,
      { ...NORTHWIND_BOOKING, needs_finish: true },
      'unsure',
    ],
    ['moved, HubSpot’s half missing', move, { ...moved, needs_finish: true }, 'finish'],
    ['moved to the time and not to the place', moveToTeams, moved, 'unsure'],
    [
      'moved to the time and the place',
      moveToTeams,
      { ...moved, place_kind: 'online', place: null },
      'booked',
    ],
    // The same place and time, on another platform or with another link, isn't the move.
    [
      'moved online at the same time, and still on the old platform',
      moveToZoom,
      { ...online, online_with: 'teams', join_url: TEAMS_LINK },
      'unsure',
    ],
    [
      'moved to the platform, and with the old link',
      moveToZoom,
      { ...online, online_with: 'zoom', join_url: 'https://zoom.example.test/j/1' },
      'unsure',
    ],
    [
      'moved to the platform with the link',
      moveToZoom,
      { ...online, online_with: 'zoom', join_url: ZOOM_LINK },
      'booked',
    ],
    // A link typed as "Other" comes back as an online meeting with that link (T2-11).
    ['moved to a call on another service', moveToWebex, { ...online, ...ON_WEBEX }, 'booked'],
    [
      'moved to another service, and with the old link',
      moveToWebex,
      { ...online, ...ON_WEBEX, join_url: ZOOM_LINK },
      'unsure',
    ],
    [
      'moved to another service, and not at that time',
      moveToWebex,
      { ...NORTHWIND_BOOKING, ...ON_WEBEX },
      'unsure',
    ],
    [
      'moved to an address, and still online with no link',
      { ...move, body: { ...move.body, place_kind: 'other', place: null } },
      { ...online, ...ON_WEBEX, join_url: null },
      'unsure',
    ],
    // A Teams link is Outlook's to make, so a move to Teams that has none has still landed.
    [
      'moved to Microsoft Teams, and no link came',
      {
        ...moveToTeams,
        body: { ...move.body, place_kind: 'online', place: null, online_with: 'teams' },
      },
      { ...online, online_with: 'teams', join_url: null, link_missing: true },
      'booked',
    ],
  ])('%s', (_name, send, booking, expected) => {
    expect(endingOf(send, booking)).toBe(expected)
  })
})

describe('one on my own list, after a lost answer (T1-6)', () => {
  const BOOK: BookingSend = {
    kind: 'book',
    body: {
      send_key: KEY,
      source: 'calendar',
      title: 'Contour and Northwind',
      starts_at: WED_10,
      ends_at: WED_11,
      place_kind: 'their_office',
      company_id: COMPANY.id,
      contact_id: JO.id,
      deal_id: null,
    },
  }
  const MOVE: BookingSend = {
    kind: 'move',
    id: BOOKING_ID,
    body: { change_key: KEY, starts_at: WED_10, ends_at: WED_11 },
  }
  it.each<[string, BookingSend, Partial<Booking>, boolean]>([
    ['the very meeting, booked', BOOK, {}, true],
    [
      'the same moment, written in another zone',
      BOOK,
      { starts_at: '2026-12-09T10:00:00+11:00' },
      true,
    ],
    ['another title', BOOK, { title: 'Lunch' }, false],
    ['another start', BOOK, { starts_at: WED_11 }, false],
    ['another end', BOOK, { ends_at: WED_10 }, false],
    ['another company', BOOK, { company: null }, false],
    ['another guest', BOOK, { contact: null }, false],
    ['Outlook hasn’t answered yet', BOOK, { status: 'sending', needs_finish: true }, false],
    ['Outlook refused it', BOOK, { status: 'failed', needs_finish: true }, false],
    ['cancelled since', BOOK, { status: 'cancelled' }, false],
    [
      'in Outlook, and HubSpot still writes it',
      BOOK,
      { needs_finish: true, hubspot_state: 'waiting' },
      false,
    ],
    [
      'in Outlook, and HubSpot refused it: Finish',
      BOOK,
      { needs_finish: true, hubspot_state: 'failed' },
      true,
    ],
    ['a move that landed', MOVE, { id: BOOKING_ID }, true],
    ['a move that didn’t', MOVE, { id: BOOKING_ID, starts_at: THU_2 }, false],
    ['another booking at the move’s time', MOVE, { id: NEW_BOOKING_ID }, false],
  ])('%s', (_name, send, changes, expected) => {
    expect(isDone(send, bookingOut(changes))).toBe(expected)
  })

  it.each<[string, Partial<Booking>, boolean]>([
    ['Outlook hasn’t answered', { needs_finish: true, status: 'sending' }, true],
    ['HubSpot hasn’t', { needs_finish: true, hubspot_state: 'waiting' }, true],
    ['Outlook refused it', { needs_finish: true, status: 'failed' }, false],
    ['HubSpot refused it', { needs_finish: true, hubspot_state: 'failed' }, false],
    ['it is whole', {}, false],
  ])('may still end by itself when %s: %s', (_name, changes, expected) => {
    expect(isBeingSent(bookingOut(changes))).toBe(expected)
  })
})

describe('how a refusal ends it', () => {
  it.each<[string, Partial<ApiProblem>, string]>([
    ['a time that has passed', { status: 409, code: 'in_past' }, 'fix'],
    ['a guest with no email', { status: 409, code: 'guest_no_email' }, 'fix'],
    ['something the server can’t read', { status: 422 }, 'fix'],
    ['not allowed', { status: 403 }, 'fix'],
    ['signed out', { status: 401 }, 'signed_out'],
    ['booked from another card', { status: 409, code: 'already_booked' }, 'already'],
    [
      'Outlook refused, and the server kept it',
      { status: 503, booking_id: NEW_BOOKING_ID },
      'unsure',
    ],
    // Whatever its number says, a booking the server kept is never sent afresh.
    ['a 409 that names a kept booking', { status: 409, booking_id: NEW_BOOKING_ID }, 'unsure'],
    // It changed nothing in Outlook and keeps nothing, so nobody has to wonder (T1-6).
    ['Outlook said no, nothing kept', REFUSED, 'fix'],
    ['a server that is being updated', { status: 503, code: 'updating' }, 'unsure'],
    ['the server broke', { status: 500 }, 'unsure'],
    ['a proxy gave up waiting', { status: 408 }, 'unsure'],
    ['a gateway gave up waiting', { status: 504 }, 'unsure'],
    ['no answer at all', { status: 0, code: 'unreachable' }, 'unsure'],
  ])('%s', (_name, changes, expected) => {
    expect(refusalOf(problem(changes))).toBe(expected)
  })

  it.each<[string, Partial<ApiProblem>, boolean, boolean]>([
    // what came back, whether the server said before that it keeps the booking, and now
    ['Outlook refused, and it is kept', { ...REFUSED, booking_id: BOOKING_ID }, false, true],
    ['Outlook refused, and nothing is kept', REFUSED, false, false],
    ['a move refused the second time: it goes', REFUSED, true, false],
    ['the sign-in is gone, and it is kept', { ...RECONNECT, booking_id: BOOKING_ID }, false, true],
    ['no answer, and nothing known', { status: 0, code: 'unreachable' }, false, false],
    ['no answer after the server kept it', { status: 0, code: 'offline' }, true, true],
    ['a server that broke after it kept it', { status: 500 }, true, true],
    ['a deploy after it kept it', { status: 503, code: 'updating' }, true, true],
    ['a proxy that gave up after it kept it', { status: 408 }, true, true],
    ['another no after it kept it', { status: 409, code: 'guest_no_email' }, true, true],
    ['another no, and nothing known', { status: 409, code: 'guest_no_email' }, false, false],
  ])('kept after: %s', (_name, changes, before, expected) => {
    expect(keptAfter(problem(changes), before)).toBe(expected)
  })

  it.each<[string, Partial<ApiProblem>, string | null]>([
    [
      'a detail that says why',
      { ...RECONNECT, title: 'Outlook needs reconnecting', detail: 'Connect Outlook again.' },
      'Connect Outlook again.',
    ],
    [
      'a detail that only says what to do',
      { ...REFUSED, title: "Outlook can't be reached", detail: 'Try again in a minute.' },
      "Outlook can't be reached. Try again in a minute.",
    ],
    ['no detail', { ...REFUSED, title: "Outlook didn't accept it" }, "Outlook didn't accept it."],
    ['no answer', { status: 0, code: 'timeout', detail: 'The server took too long.' }, null],
    ['a server that broke', { status: 500, detail: 'Try again.' }, null],
  ])('why it is not confirmed: %s', (_name, changes, expected) => {
    expect(whyUnsure(problem(changes))).toBe(expected)
  })

  it.each<[number, string | null, boolean]>([
    [404, null, true],
    [409, 'guest_no_email', true],
    [408, null, false],
    // Outlook's no is a 503: a check that got it is asked again while there is time.
    [503, 'outlook_unavailable', false],
    [500, null, false],
    [0, 'offline', false],
  ])('the same again changes nothing after a %i %s: %s', (status, code, expected) => {
    expect(saysNo(problem({ status, code }))).toBe(expected)
  })

  it.each<[string, string | null, string | null, string]>([
    [
      'That time has passed',
      'Pick a later time.',
      'in_past',
      'That time has passed. Pick a later time.',
    ],
    ['That time has passed.', null, 'in_past', 'That time has passed.'],
    ['', 'Pick a later time.', null, 'Pick a later time.'],
    // Outlook's own: the detail says it all.
    [
      "Outlook didn't accept it",
      "Outlook didn't accept the request.",
      'outlook_unavailable',
      "Outlook didn't accept the request.",
    ],
    [
      "Outlook can't be reached",
      'Try again in a minute.',
      'outlook_unavailable',
      "Outlook can't be reached. Try again in a minute.",
    ],
    [
      'Outlook needs reconnecting',
      'Connect your Outlook calendar again.',
      'outlook_reconnect',
      'Connect your Outlook calendar again.',
    ],
  ])('says "%s" and "%s" (%s) as one reason', (title, detail, code, expected) => {
    expect(reasonOf(problem({ title, detail, code }))).toBe(expected)
  })
})
