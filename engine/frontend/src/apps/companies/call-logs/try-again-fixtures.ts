/**
 * Made-up people to ring again, for the tests and `scripts/call-logs-page.js` (PLAN-V41 T3-1). The
 * day is Tuesday 5 January 2027, 10:30 am in Melbourne: a morning there, and half past seven in
 * Perth. Made-up names only. The app itself never loads this file.
 */
import type { TryAgain, TryAgainItem } from '@/api/hooks/try-again'

export const NOW = '2027-01-05T10:30:00+11:00'
export const TODAY = '2027-01-05'

/** Jo, tried twice in the afternoon: a good time to ring her now. */
export function person(changes: Partial<TryAgainItem> = {}): TryAgainItem {
  return {
    key: 'contact:501',
    contact_id: '501',
    person_name: 'Jo Sample',
    person_title: 'Office manager',
    company_key: '201',
    company_name: 'Sample Logistics',
    last_at: '2026-12-31T15:10:00+11:00',
    last_outcome: 'No answer',
    last_note: null,
    tries: 2,
    suggestion: 'call',
    part: 'morning',
    words: 'You tried twice in the afternoon. Try a morning.',
    good_now: true,
    city: 'Melbourne',
    time_zone: 'Australia/Melbourne',
    open_deal: false,
    my_account: false,
    ...changes,
  }
}

/** A call that named nobody, with a note: the company's switchboard. */
export const SWITCHBOARD: TryAgainItem = person({
  key: 'company:202',
  contact_id: null,
  person_name: null,
  person_title: null,
  company_key: '202',
  company_name: 'Sample Labs',
  last_at: '2027-01-04T14:05:00+11:00',
  last_outcome: 'Left voicemail',
  last_note: 'Reception was closed for the holidays. They are back in the first week of January.',
  tries: 1,
  words: 'You tried once in the afternoon. Try a morning.',
  city: 'Sydney',
  time_zone: 'Australia/Sydney',
})

/** In Perth, three hours behind: not a good time yet. */
export const IN_PERTH: TryAgainItem = person({
  key: 'contact:503',
  contact_id: '503',
  person_name: 'Sam',
  person_title: null,
  company_key: '203',
  company_name: 'Northwind',
  last_at: '2027-01-04T15:10:00+11:00',
  tries: 1,
  words: 'You tried once at midday. Try a morning.',
  good_now: false,
  city: 'Perth',
  time_zone: 'Australia/Perth',
  open_deal: true,
})

/** Six tries in a row: an email instead. HubSpot has no city for the company. */
export const TRY_AN_EMAIL: TryAgainItem = person({
  key: 'contact:504',
  contact_id: '504',
  person_name: 'Priya',
  person_title: 'Head of People',
  company_key: '204',
  company_name: 'Sample Health',
  last_at: '2026-12-23T09:40:00+11:00',
  last_outcome: 'Left live message',
  last_note: 'Left a message with her colleague about the lease on the ground floor.',
  tries: 6,
  suggestion: 'email',
  part: null,
  words: '6 tries, no answer. Try an email.',
  good_now: false,
  city: null,
})

export const PEOPLE: readonly TryAgainItem[] = [person(), SWITCHBOARD, IN_PERTH, TRY_AN_EMAIL]

/** The server's answer for these people: a page of them, as `limit` and `offset` ask. */
export function tryAgain(
  people: readonly TryAgainItem[] = PEOPLE,
  changes: Partial<TryAgain> = {},
): TryAgain {
  const { limit = 25, offset = 0 } = changes
  return {
    state: 'ready',
    sentence: null,
    weekend: false,
    copied_until: '2027-01-05T06:00:00+11:00',
    total: people.length,
    good_now: people.filter((item) => item.good_now).length,
    limit,
    offset,
    items: people.slice(offset, offset + limit),
    ...changes,
  }
}

/** No list for this account, with the server's own sentence. */
export const NOT_LINKED: TryAgain = tryAgain([], {
  state: 'not_linked',
  sentence:
    "Your account isn't linked to a HubSpot user yet, so there are no calls of yours to try again. An admin can link you in Admin, People.",
  copied_until: null,
})

/** `count` people, the first ten good to ring now: more than one page. */
export function manyPeople(count: number): TryAgainItem[] {
  return Array.from({ length: count }, (_, index) =>
    person({
      key: `contact:${String(1000 + index)}`,
      contact_id: String(1000 + index),
      person_name: `Person ${String(index + 1)}`,
      company_name: 'Sample Logistics',
      good_now: index < 10,
    }),
  )
}
