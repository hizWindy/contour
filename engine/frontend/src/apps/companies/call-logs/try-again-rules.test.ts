/**
 * Try again's rules and words (PLAN-V41 T3-1), without a screen: the two groups, where the mark
 * goes when a row leaves, what each button needs, the two tasks, and a row taken off and put back.
 * Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import type { TryAgainPages } from '@/api/hooks/try-again'
import { withoutPerson, withPersonBack } from './stop-trying'
import {
  IN_PERTH,
  NOW,
  person,
  SWITCHBOARD,
  TODAY,
  TRY_AN_EMAIL,
  tryAgain,
} from './try-again-fixtures'
import {
  canHaveTask,
  emailDraft,
  groupsOf,
  laterDraft,
  logTargetOf,
  neighbourOf,
  peopleOf,
  stopOf,
} from './try-again-rules'
import { copiedUntilWords, lastCallWords, nameOf, whoAndWhere } from './try-again-words'

const JO = person()

describe('the list', () => {
  it('shows each person once, in the order the server gave, over pages read at different times', () => {
    const pages = [{ items: [JO, IN_PERTH] }, { items: [IN_PERTH, TRY_AN_EMAIL] }]
    expect(peopleOf(pages).map((item) => item.key)).toEqual([
      'contact:501',
      'contact:503',
      'contact:504',
    ])
  })

  it('splits into a good time now and another time, and leaves out a group with nobody', () => {
    const groups = groupsOf([JO, SWITCHBOARD, IN_PERTH, TRY_AN_EMAIL])
    expect(groups.map((group) => [group.id, group.items.map((item) => item.key)])).toEqual([
      ['now', ['contact:501', 'company:202']],
      ['another', ['contact:503', 'contact:504']],
    ])
    expect(groupsOf([IN_PERTH]).map((group) => group.id)).toEqual(['another'])
    expect(groupsOf([])).toEqual([])
  })

  it.each([
    ['the next one', ['a', 'b', 'c'], ['a', 'c'], 'b', 'c'],
    ['the one before, after the last', ['a', 'b', 'c'], ['a', 'b'], 'c', 'b'],
    ['the next one still there', ['a', 'b', 'c', 'd'], ['a', 'd'], 'b', 'd'],
    ['nowhere, with nobody left', ['a'], [], 'a', null],
    ['nowhere, for someone who was never on it', ['a'], ['a'], 'z', null],
  ])('when a row leaves, the mark moves to %s', (_, before, now, left, next) => {
    expect(neighbourOf(before, now, left)).toBe(next)
  })
})

describe('what a row’s buttons need', () => {
  it('Log a call opens on the company with the person picked', () => {
    expect(logTargetOf(JO)).toEqual({
      companyKey: '201',
      companyName: 'Sample Logistics',
      person: { id: '501', name: 'Jo Sample', title: 'Office manager' },
    })
    // The call named nobody: the panel asks who it was with.
    expect(logTargetOf(SWITCHBOARD)).toEqual({
      companyKey: '202',
      companyName: 'Sample Labs',
      person: null,
    })
    // HubSpot doesn't say where they work: the panel opens at its company list.
    expect(logTargetOf(person({ company_key: null, company_name: null }))).toBeNull()
  })

  it('Stop trying names the contact, or the company when the call named nobody', () => {
    expect(stopOf(JO)).toEqual({ contact_id: '501' })
    expect(stopOf(SWITCHBOARD)).toEqual({ company_key: '202' })
  })

  it('a company that isn’t in HubSpot yet can’t have a task', () => {
    expect(canHaveTask(JO)).toBe(true)
    expect(canHaveTask({ company_key: null })).toBe(true)
    expect(canHaveTask({ company_key: 'lead:12' })).toBe(false)
  })

  it('Later is a call task for the person, due the next working day, with the row’s own line', () => {
    const draft = laterDraft(JO, 'me', new Date(NOW))
    expect(draft).toMatchObject({
      action: 'task',
      by: 'me',
      subject: 'Follow up with Jo Sample',
      kind: 'call',
      due: '2027-01-06',
      when: 'Wed 6 Jan 2027',
      whenStart: 'Wed 6 Jan 2027',
      body: 'You tried twice in the afternoon. Try a morning.',
      company: { found: { key: '201', name: 'Sample Logistics' }, choices: [] },
      forWhom: null,
      edited: true,
      spoken: false,
    })
    expect(draft.key).not.toBe('')
    // A call that named nobody: the company. And with no company, the card asks for it.
    expect(laterDraft(SWITCHBOARD, null, new Date(NOW)).subject).toBe('Follow up with Sample Labs')
    const nowhere = laterDraft(
      person({ company_key: null, company_name: null }),
      null,
      new Date(NOW),
    )
    expect(nowhere.company.found).toBeNull()
  })

  it('Add email task is an email one, and after a Friday it is due on Monday', () => {
    expect(emailDraft(TRY_AN_EMAIL, null, new Date('2027-01-08T10:00:00+11:00'))).toMatchObject({
      subject: 'Email Priya',
      kind: 'email',
      due: '2027-01-11',
      body: '6 tries, no answer. Try an email.',
    })
  })
})

describe('the words', () => {
  it('names the person and where they are, or the one we know', () => {
    expect(whoAndWhere(JO)).toBe('Jo Sample, Sample Logistics')
    expect(whoAndWhere(SWITCHBOARD)).toBe('Sample Labs')
    expect(whoAndWhere(person({ company_name: null }))).toBe('Jo Sample')
    expect(nameOf(JO)).toBe('Jo Sample')
    expect(nameOf(SWITCHBOARD)).toBe('Sample Labs')
  })

  it.each([
    ['in the last six days, the weekday', { last_at: '2026-12-31T15:10:00+11:00' }, 'Thu 3:10 pm'],
    ['yesterday too', { last_at: '2027-01-04T09:05:00+11:00' }, 'Mon 9:05 am'],
    [
      'a week ago, with its date',
      { last_at: '2026-12-29T15:10:00+11:00' },
      'Tue 29 Dec 2026, 3:10 pm',
    ],
  ])('says when my last call was: %s', (_, changes, when) => {
    expect(lastCallWords(person(changes), TODAY)).toBe(`No answer, ${when}`)
  })

  it('leaves the year out in the same year', () => {
    const june = person({ last_at: '2027-06-01T15:10:00+10:00', last_outcome: 'Busy' })
    expect(lastCallWords(june, '2027-06-09')).toBe('Busy, Tue 1 Jun, 3:10 pm')
  })

  it('says what the time was there when their clock isn’t mine, and nothing when it is', () => {
    expect(lastCallWords(IN_PERTH, TODAY)).toBe('No answer, Mon 3:10 pm (12:10 pm Perth time)')
    expect(lastCallWords(SWITCHBOARD, TODAY)).toBe('Left voicemail, Mon 2:05 pm')
    // No city: the row says it goes by Melbourne time.
    expect(lastCallWords(TRY_AN_EMAIL, TODAY)).toBe('Left live message, Wed 23 Dec 2026, 9:40 am')
  })

  it.each([
    ['2027-01-05T06:00:00+11:00', "HubSpot's calls are in up to 6:00 am today."],
    ['2027-01-04T18:30:00+11:00', "HubSpot's calls are in up to 6:30 pm yesterday."],
    ['2027-01-02T06:00:00+11:00', "HubSpot's calls are in up to 6:00 am on Sat 2 Jan."],
    [null, "HubSpot's calls aren't in yet."],
  ])('says how new HubSpot’s own calls are (%s)', (at, words) => {
    expect(copiedUntilWords(at, TODAY)).toBe(words)
  })
})

describe('someone taken off the list, and put back', () => {
  const list: TryAgainPages = {
    pages: [
      tryAgain([JO, SWITCHBOARD], { total: 4, good_now: 2, limit: 2 }),
      tryAgain([IN_PERTH, TRY_AN_EMAIL], { total: 4, good_now: 2, limit: 2 }),
    ],
    pageParams: [0, 2],
  }
  const keysOf = (pages: TryAgainPages): string[][] =>
    pages.pages.map((page) => page.items.map((item) => item.key))

  it('leaves one fewer on every page’s count, and one fewer good now when they were', () => {
    const off = withoutPerson(list, JO)
    expect(keysOf(off)).toEqual([['company:202'], ['contact:503', 'contact:504']])
    expect(off.pages.map((page) => [page.total, page.good_now])).toEqual([
      [3, 1],
      [3, 1],
    ])
    expect(withoutPerson(list, IN_PERTH).pages[0]).toMatchObject({ total: 3, good_now: 2 })
    // Not on it: the same list, so nothing draws again.
    expect(withoutPerson(off, JO)).toBe(off)
  })

  it('puts them back where they were, once', () => {
    const back = withPersonBack(withoutPerson(list, IN_PERTH), IN_PERTH, { page: 1, index: 0 })
    expect(back).toEqual(list)
    expect(withPersonBack(back, IN_PERTH, { page: 1, index: 0 })).toBe(back)
    // Their page has gone since: on the last one.
    const first: TryAgainPages = { pages: list.pages.slice(0, 1), pageParams: [0] }
    expect(keysOf(withPersonBack(first, TRY_AN_EMAIL, { page: 1, index: 1 }))).toEqual([
      ['contact:501', 'contact:504', 'company:202'],
    ])
  })
})
