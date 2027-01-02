/** When "Book it" is off (PLAN-V41 choice 4, `can-book.ts`). */
import { describe, expect, it } from 'vitest'
import type { BookingDraft, BookingDraftIn, BookingDraftWarning } from '@/api/hooks/bookings'
import { asksToConnect, canBook, isAnswerTo, noteOf, partOf, type Checked } from './can-book'
import { BOOKING_ID, draftOut, MEET_LINK, WED_10, ZOOM_LINK } from './fixtures'

const WED: BookingDraftIn = { company_id: '9001', contact_id: '7001', starts_at: WED_10 }
const LATER: BookingDraftIn = {
  company_id: '9001',
  contact_id: '7001',
  day: '2026-12-10',
  time: '14:00',
}

/** Wednesday at 10 on Zoom, with the link or without it. */
function onZoom(link?: string): BookingDraftIn {
  return { ...WED, place_kind: 'online', online_with: 'zoom', ...(link ? { join_url: link } : {}) }
}

function problem(code: string) {
  return { code, words: `About ${code}.` }
}
function ready(asked: BookingDraftIn): Checked {
  return { asked, draft: draftOut() }
}
function notReady(asked: BookingDraftIn, ...codes: string[]): Checked {
  return { asked, draft: draftOut({ ready: false, problems: codes.map(problem) }) }
}

describe('canBook', () => {
  it.each<[string, BookingDraftIn, Checked | null, boolean]>([
    // Before the first answer.
    ['opened with a time, no answer yet', WED, null, true],
    ['opened with a day and a time', LATER, null, true],
    ['opened with nothing', {}, null, false],
    ['a day with no time', { day: '2026-12-10' }, null, false],
    ['a time with no day', { time: '14:00' }, null, false],
    ['a move, whose meeting is not here yet', { booking_id: BOOKING_ID }, null, false],
    // An answer for exactly this.
    ['checked and ready', WED, ready(WED), true],
    ['checked: the guest has no email', WED, notReady(WED, 'guest_no_email'), false],
    ['checked: no with no reason', WED, notReady(WED), false],
    [
      'words that held the time too',
      { day: 'Tuesday at 10' },
      ready({ day: 'Tuesday at 10' }),
      true,
    ],
    // Something changed since: never off only because the next check is on its way.
    ['a new time after a good answer', LATER, ready(WED), true],
    ['a new place after a good answer', { ...WED, place_kind: 'online' }, ready(WED), true],
    ['a new length after a good answer', { ...WED, minutes: 30 }, ready(WED), true],
    ['a new title after a good answer', { ...WED, title: 'Floor plans' }, ready(WED), true],
    ['a new person after a good answer', { ...WED, contact_id: '7002' }, ready(WED), true],
    // What the last answer said still counts while its part is the same.
    ['a new time, still no email', LATER, notReady(WED, 'guest_no_email'), false],
    [
      'another person, no email before',
      { ...WED, contact_id: '7002' },
      notReady(WED, 'guest_no_email'),
      true,
    ],
    [
      'nobody, no email before',
      { company_id: '9001', starts_at: WED_10 },
      notReady(WED, 'guest_no_email'),
      true,
    ],
    ['a new time, the old one had passed', LATER, notReady(WED, 'in_past'), true],
    [
      'a new place, the time had passed',
      { ...WED, place_kind: 'online' },
      notReady(WED, 'in_past'),
      false,
    ],
    ['the time cleared', { company_id: '9001', day: '2026-12-10' }, ready(WED), false],
    ['a company picked, no time yet', { company_id: '9001' }, notReady({}, 'day_missing'), false],
    ['Outlook has to be connected', LATER, notReady(WED, 'outlook_reconnect'), false],
    // Where it is held (T2-8): the card knows by itself that a link is missing.
    ['Microsoft Teams picked', { ...WED, place_kind: 'online', online_with: 'teams' }, null, true],
    ['Zoom picked, no link yet, no answer yet', onZoom(), null, false],
    ['Zoom picked, no link yet', onZoom(), ready(WED), false],
    ['a link pasted, before its check', onZoom(ZOOM_LINK), ready(WED), true],
    [
      'a link pasted after one was missing',
      onZoom(ZOOM_LINK),
      notReady(onZoom(), 'link_missing'),
      true,
    ],
    [
      'a bad link, and then a new time',
      { ...onZoom('zoom'), starts_at: undefined, day: '2026-12-10', time: '14:00' },
      notReady(onZoom('zoom'), 'link_unreadable'),
      false,
    ],
    [
      'a bad link, pasted again',
      onZoom(ZOOM_LINK),
      notReady(onZoom('zoom'), 'link_unreadable'),
      true,
    ],
    [
      'a bad link, and then Microsoft Teams',
      { ...WED, place_kind: 'online', online_with: 'teams' },
      notReady(onZoom('zoom'), 'link_unreadable'),
      true,
    ],
    ['what it’s about, just typed', { ...WED, about: 'The lease' }, ready(WED), true],
    ['something this website does not know', LATER, notReady(WED, 'something_new'), false],
    // A move.
    ['a move, checked', { booking_id: BOOKING_ID }, ready({ booking_id: BOOKING_ID }), true],
    [
      'a move to a new time',
      { booking_id: BOOKING_ID, day: '2026-12-10', time: '14:00' },
      ready({ booking_id: BOOKING_ID }),
      true,
    ],
    [
      'a move to a new place, at the time it has',
      { booking_id: BOOKING_ID, place_kind: 'online' },
      ready({ booking_id: BOOKING_ID }),
      true,
    ],
    [
      'a move with its time cleared',
      { booking_id: BOOKING_ID, day: '2026-12-10' },
      ready({ booking_id: BOOKING_ID }),
      false,
    ],
  ])('%s', (_name, asked, last, expected) => {
    expect(canBook(asked, last)).toBe(expected)
  })

  // A meeting that is on Zoom already has its link, so a move there needs none (choice 24).
  it.each<[string, BookingDraftIn, BookingDraft, boolean]>([
    [
      'a move on Zoom keeps its link',
      { ...onZoom(), booking_id: BOOKING_ID },
      draftOut({ place_kind: 'online', online_with: 'zoom', join_url: ZOOM_LINK }),
      true,
    ],
    [
      'a move from Google Meet to Zoom needs Zoom’s',
      { ...onZoom(), booking_id: BOOKING_ID },
      draftOut({ place_kind: 'online', online_with: 'meet', join_url: MEET_LINK }),
      false,
    ],
    [
      'a move on Zoom that never had a link needs one',
      { ...onZoom(), booking_id: BOOKING_ID },
      draftOut({ place_kind: 'online', online_with: 'zoom', join_url: null }),
      false,
    ],
  ])('%s', (_name, asked, was, expected) => {
    expect(canBook(asked, { asked: { booking_id: BOOKING_ID }, draft: was }, was)).toBe(expected)
  })
})

describe('isAnswerTo', () => {
  it('reads a part left out as one that is empty', () => {
    expect(isAnswerTo(ready({ ...WED, title: null }), WED)).toBe(true)
    expect(isAnswerTo(ready(WED), { ...WED, title: 'Floor plans' })).toBe(false)
    expect(isAnswerTo(ready({ ...WED, title: 'Floor plans' }), WED)).toBe(false)
  })
})

describe('partOf', () => {
  it.each([
    ['guest_no_email', 'who'],
    ['contact_unclear', 'who'],
    ['day_missing', 'when'],
    ['in_past', 'when'],
    ['link_missing', 'link'],
    ['link_unreadable', 'link'],
    ['outlook_reconnect', 'top'],
    ['booking_cancelled', 'top'],
    ['something_new', 'top'],
  ])('puts %s under %s', (code, part) => {
    expect(partOf(problem(code))).toBe(part)
  })

  it('offers the way to connect only when that is the problem', () => {
    expect(asksToConnect(problem('outlook_not_connected'))).toBe(true)
    expect(asksToConnect(problem('outlook_reconnect'))).toBe(true)
    expect(asksToConnect(problem('calendar_off'))).toBe(false)
  })
})

describe('noteOf', () => {
  it.each<[BookingDraftWarning['code'], string]>([
    ['teams_not_allowed', 'where'],
    ['link_not_its_own', 'where'],
    ['link_kept', 'where'],
    ['contact_left_out', 'about'],
  ])('puts %s under %s', (code, part) => {
    expect(noteOf({ code, words: 'A quiet line.' })).toBe(part)
  })
})
