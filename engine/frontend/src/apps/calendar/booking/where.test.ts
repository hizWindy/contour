/** Where the card says the meeting is (PLAN-V41 T2-8, `where.ts`), each rule with its cases. */
import { describe, expect, it } from 'vitest'
import type { BookingDraft, OnlineWith } from '@/api/hooks/bookings'
import { BOOKING_WORDS, draftOut, MEET_LINK, TEAMS_LINK, ZOOM_LINK } from './fixtures'
import { fieldsFrom, type BookingFields } from './start'
import {
  keepsRoom,
  linkIn,
  platformLine,
  whereNotes,
  whereShown,
  type WhereKnown,
  type WhereShown,
} from './where'

function typed(changes: Partial<BookingFields> = {}): BookingFields {
  return { ...fieldsFrom({ source: 'calendar' }), ...changes }
}

const NEW: WhereKnown = { draft: draftOut(), was: null, moving: false }

/** A meeting that moves, with where it is now. Its last answer says the same until it changes. */
function moving(now: Partial<BookingDraft>, draft: Partial<BookingDraft> = now): WhereKnown {
  return { draft: draftOut(draft), was: draftOut(now), moving: true }
}

const ON_TEAMS = {
  place_kind: 'online',
  place: null,
  online_with: 'teams',
  join_url: TEAMS_LINK,
} as const
const ON_ZOOM = { ...ON_TEAMS, online_with: 'zoom', join_url: ZOOM_LINK } as const
const AT_OFFICE = { place_kind: 'their_office', online_with: null, join_url: null } as const
/** At an office now, and online before: the server keeps its platform and its link. */
const WAS_ON_TEAMS = { ...ON_TEAMS, place_kind: 'our_office' } as const
/** Booked online before there were platforms. */
const ONLINE_ONLY = { ...ON_TEAMS, online_with: null, join_url: null } as const

const NOWHERE = { platform: null, words: null, pasted: null, link: '' } as const

describe('whereShown', () => {
  it.each<[string, Partial<BookingFields>, WhereKnown, WhereShown]>([
    [
      'before the first answer',
      {},
      { ...NEW, draft: undefined },
      { kind: 'their_office', ...NOWHERE },
    ],
    ['as the server picked', {}, NEW, { kind: 'their_office', ...NOWHERE }],
    [
      'online is on Microsoft Teams first, before its answer',
      { placeKind: 'online' },
      NEW,
      { kind: 'online', ...NOWHERE, platform: 'teams' },
    ],
    [
      'Zoom, with nothing pasted yet',
      { placeKind: 'online', onlineWith: 'zoom' },
      NEW,
      { kind: 'online', ...NOWHERE, platform: 'zoom', pasted: 'zoom', link: '' },
    ],
    [
      'Zoom’s link as it was typed, and Google Meet’s stays with Google Meet',
      { placeKind: 'online', onlineWith: 'zoom', links: { zoom: ' zoom', meet: MEET_LINK } },
      NEW,
      { kind: 'online', ...NOWHERE, platform: 'zoom', pasted: 'zoom', link: ' zoom' },
    ],
    [
      'an office, after a look at Zoom',
      { placeKind: 'our_office', onlineWith: 'zoom', links: { zoom: ZOOM_LINK } },
      NEW,
      { kind: 'our_office', ...NOWHERE },
    ],
    [
      'online on something else, as it was said, has none of the three',
      { placeKind: 'online', place: 'Webex' },
      { ...NEW, draft: draftOut({ place_kind: 'online', place: null, online_with: 'teams' }) },
      { kind: 'online', ...NOWHERE, words: 'Webex' },
    ],
    [
      'those words taken out of their box: Microsoft Teams, and the box stays',
      { placeKind: 'online', place: '' },
      NEW,
      { kind: 'online', ...NOWHERE, platform: 'teams', words: '' },
    ],
    // A move.
    [
      'a move of a meeting on Zoom shows its link',
      {},
      moving(ON_ZOOM),
      { kind: 'online', ...NOWHERE, platform: 'zoom', pasted: 'zoom', link: ZOOM_LINK },
    ],
    [
      'its link taken out of the box',
      { placeKind: 'online', onlineWith: 'zoom', links: { zoom: '' } },
      moving(ON_ZOOM),
      { kind: 'online', ...NOWHERE, platform: 'zoom', pasted: 'zoom', link: '' },
    ],
    [
      'back on Zoom after a look at Google Meet, before the next answer',
      { placeKind: 'online', onlineWith: 'zoom' },
      moving(ON_ZOOM, { ...ON_ZOOM, online_with: 'meet', join_url: null }),
      { kind: 'online', ...NOWHERE, platform: 'zoom', pasted: 'zoom', link: ZOOM_LINK },
    ],
    [
      'an office meeting that goes online is on Microsoft Teams',
      { placeKind: 'online' },
      moving(AT_OFFICE),
      { kind: 'online', ...NOWHERE, platform: 'teams' },
    ],
    [
      'one that was on Zoom before goes back there',
      { placeKind: 'online' },
      moving({ ...ON_ZOOM, place_kind: 'our_office' }),
      { kind: 'online', ...NOWHERE, platform: 'zoom', pasted: 'zoom', link: ZOOM_LINK },
    ],
    [
      'one from before platforms has none picked',
      {},
      moving(ONLINE_ONLY),
      { kind: 'online', ...NOWHERE },
    ],
    [
      'one that is online by phone says so',
      {},
      moving({ ...ONLINE_ONLY, place: 'by phone' }),
      { kind: 'online', ...NOWHERE, words: 'by phone' },
    ],
    [
      'the same once Online was picked again: its words are gone, so it is on Microsoft Teams',
      { placeKind: 'online' },
      moving({ ...ONLINE_ONLY, place: 'by phone' }),
      { kind: 'online', ...NOWHERE, platform: 'teams' },
    ],
    [
      'while the meeting itself isn’t here yet, the last answer says it',
      {},
      { draft: draftOut(ON_ZOOM), was: null, moving: true },
      { kind: 'online', ...NOWHERE, platform: 'zoom', pasted: 'zoom', link: ZOOM_LINK },
    ],
  ])('%s', (_name, fields, known, expected) => {
    expect(whereShown(typed(fields), known)).toEqual(expected)
  })
})

describe('platformLine', () => {
  it.each<[string, OnlineWith, WhereKnown, boolean | null, string]>([
    ['Microsoft Teams', 'teams', NEW, true, 'Makes its own link'],
    ['Microsoft Teams, and nobody knows the account yet', 'teams', NEW, null, 'Makes its own link'],
    ['an account that can’t', 'teams', NEW, false, 'Makes no link'],
    ['Zoom', 'zoom', NEW, true, 'Paste the link'],
    ['Google Meet', 'meet', NEW, false, 'Paste the link'],
    ['a move on Microsoft Teams', 'teams', moving(ON_TEAMS), true, 'Keeps its link'],
    [
      'the same, with an account that can’t any more',
      'teams',
      moving(ON_TEAMS),
      false,
      'Keeps its link',
    ],
    ['a move on Zoom', 'zoom', moving(ON_ZOOM), true, 'Keeps its link'],
    ['a move to Zoom', 'zoom', moving(ON_TEAMS), true, 'Paste the link'],
    ['a move to Microsoft Teams', 'teams', moving(ON_ZOOM), true, 'Makes its own link'],
  ])('%s', (_name, platform, known, teamsOk, expected) => {
    expect(platformLine(platform, known, teamsOk)).toBe(expected)
  })
})

describe('whereNotes', () => {
  const noTeams = { code: 'teams_not_allowed', words: BOOKING_WORDS.noTeams } as const
  const notItsOwn = { code: 'link_not_its_own', words: BOOKING_WORDS.zoomNotItsOwn } as const
  const leftOut = { code: 'contact_left_out', words: BOOKING_WORDS.contactLeftOut } as const
  const TEAMS: Partial<BookingFields> = { placeKind: 'online', onlineWith: 'teams' }
  const ZOOM: Partial<BookingFields> = { placeKind: 'online', onlineWith: 'zoom' }

  function notes(
    fields: Partial<BookingFields>,
    known: WhereKnown,
    more: { holds?: boolean; teamsOk?: boolean | null } = {},
  ): string[] {
    const shown = whereShown(typed(fields), known)
    return whereNotes(shown, known, { holds: true, teamsOk: true, ...more })
  }

  it('says at once that an account can’t make Teams meetings, before the server does', () => {
    expect(notes(TEAMS, NEW, { holds: false, teamsOk: false })).toEqual([BOOKING_WORDS.noTeams])
  })

  it('says it once when the server says it too', () => {
    const known = { ...NEW, draft: draftOut({ warnings: [noTeams] }) }
    expect(notes(TEAMS, known, { teamsOk: false })).toEqual([BOOKING_WORDS.noTeams])
  })

  it('says it only on Microsoft Teams, and never of a meeting that has its link', () => {
    expect(notes(ZOOM, NEW, { teamsOk: false })).toEqual([])
    expect(notes({}, NEW, { teamsOk: false })).toEqual([])
    expect(notes({}, moving(ON_TEAMS), { teamsOk: false })).toEqual([])
  })

  it('says nothing while nobody knows', () => {
    expect(notes(TEAMS, NEW, { teamsOk: null })).toEqual([])
  })

  it('leaves out what the server said about another place, and what belongs to another part', () => {
    const known = { ...NEW, draft: draftOut({ warnings: [notItsOwn, leftOut] }) }
    expect(notes(ZOOM, known)).toEqual([BOOKING_WORDS.zoomNotItsOwn])
    expect(notes(ZOOM, known, { holds: false })).toEqual([])
  })
})

describe('keepsRoom', () => {
  it.each<[string, Partial<BookingFields>, WhereKnown, boolean]>([
    ['an office', {}, NEW, false],
    ['Microsoft Teams', { placeKind: 'online' }, NEW, false],
    ['a link to paste', { placeKind: 'online', onlineWith: 'meet' }, NEW, true],
    ['a move that stays on Microsoft Teams', {}, moving(ON_TEAMS), false],
    [
      'a move from Microsoft Teams to an office',
      { placeKind: 'our_office' },
      moving(ON_TEAMS),
      true,
    ],
    ['a move between two offices', { placeKind: 'our_office' }, moving(AT_OFFICE), false],
    // It left its link behind before, and the card said so then.
    ['one that was online before, still at an office', {}, moving(WAS_ON_TEAMS), false],
  ])('%s', (_name, fields, known, expected) => {
    expect(keepsRoom(whereShown(typed(fields), known), known)).toBe(expected)
  })
})

describe('linkIn', () => {
  it.each<[string, string, string | null]>([
    ['the link alone', ZOOM_LINK, null],
    ['the link with spaces around it', ` ${ZOOM_LINK}\n`, null],
    ['words with no link', 'The Zoom one', null],
    ['a link that isn’t https', 'http://contour.zoom.us/j/1 is it', null],
    [
      'the whole invitation that Zoom copies',
      `Sam is inviting you to a scheduled Zoom meeting.\n\nJoin Zoom Meeting\n${ZOOM_LINK}?pwd=a1B2\n\nMeeting ID: 812 3456 7890\nPasscode: 123456`,
      `${ZOOM_LINK}?pwd=a1B2`,
    ],
    ['a link at the end of a sentence', `Join us at ${MEET_LINK}.`, MEET_LINK],
    ['a link in brackets', `Our room (${MEET_LINK})`, MEET_LINK],
    ['a link an email wraps', `<${MEET_LINK}>`, MEET_LINK],
  ])('%s', (_name, pasted, expected) => {
    expect(linkIn(pasted)).toBe(expected)
  })
})
