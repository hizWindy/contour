/**
 * The Deals list's address (PLAN-V29 T5-5; PLAN-V31 T5-3): whose deals, the order, the rating, one
 * check's flag, the words and the page, read and written back; the owner the list shows; the
 * queries the API takes; a deal's own address; and the words for the counts, a deal's place and
 * the dates in words (PLAN-V31 T5-2). Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import { CHECKED_ON, NO_ME, OWNERS, dealPage } from './fixtures'
import {
  FLAG_IDS,
  NO_STATE,
  dealHref,
  isFiltered,
  listQuery,
  openedFromLink,
  ownerOf,
  pageQuery,
  readDeals,
  writeDeals,
} from './params'
import {
  closeWords,
  countsSentence,
  createdWords,
  groupWords,
  lastContactWords,
  placeWords,
  RATING_WORDS,
  shortName,
  spanWords,
  stageWords,
  updatingIn,
  withCount,
} from './words'

describe('the list in the address', () => {
  it('reads each part, and leaves out what it cannot read', () => {
    expect(
      readDeals(
        new URLSearchParams(
          'owner=88&sort=rating&rating=amber&flag=close_date_passed&q=north&page=3',
        ),
      ),
    ).toEqual({
      owner: '88',
      sort: 'rating',
      rating: 'amber',
      flag: 'close_date_passed',
      q: 'north',
      page: 2,
    })
    expect(
      readDeals(
        new URLSearchParams('owner=bad%20owner!&sort=oldest&rating=purple&flag=bogus&page=-1&q='),
      ),
    ).toEqual(NO_STATE)
    // Newest first is the default, written out or not.
    expect(readDeals(new URLSearchParams('sort=newest')).sort).toBe('newest')
    // PLAN-V40 choice 19: the lowest Admin or Engagement score first, kept in the address.
    expect(readDeals(new URLSearchParams('sort=admin')).sort).toBe('admin')
    expect(readDeals(new URLSearchParams('sort=engagement')).sort).toBe('engagement')
    expect(writeDeals({ ...NO_STATE, sort: 'engagement' }).toString()).toBe('sort=engagement')
    expect(listQuery({ ...NO_STATE, sort: 'admin' }, 'me')).toEqual({
      owner: 'me',
      sort: 'admin',
      limit: 50,
      offset: 0,
    })
    expect(dealHref('501', { ...NO_STATE, sort: 'engagement' }, 'everyone')).toBe(
      '/deals/501?owner=everyone&sort=engagement',
    )
    // The route takes 100 characters of words.
    expect(readDeals(new URLSearchParams(`q=${'n'.repeat(300)}`)).q).toHaveLength(100)
  })

  it("takes every one of the checks' flags, and only those", () => {
    expect(FLAG_IDS).toEqual([
      'close_date_passed',
      'no_next_step',
      'no_contact',
      'stuck_in_stage',
      'senior_not_contacted',
      'no_decision_maker',
      'incumbent_or_competitor',
      'few_contacts',
      // PLAN-V40 T1-3: the three engagement checks.
      'no_meeting',
      'one_person',
      'close_after_lease',
    ])
    for (const flag of FLAG_IDS) {
      expect(readDeals(new URLSearchParams({ flag })).flag).toBe(flag)
    }
  })

  it('writes only what differs from the defaults, the page from 1', () => {
    expect(writeDeals(NO_STATE).toString()).toBe('')
    expect(
      writeDeals({
        owner: 'everyone',
        sort: 'rating',
        rating: 'red',
        flag: 'no_contact',
        q: 'north',
        page: 1,
      }).toString(),
    ).toBe('owner=everyone&sort=rating&rating=red&flag=no_contact&q=north&page=2')
    // Newest first, the default, stays out of the address.
    expect(writeDeals({ ...NO_STATE, sort: 'newest', q: '   ' }).toString()).toBe('')
  })

  it('knows a list narrowed by a rating, a flag or words', () => {
    expect(isFiltered(NO_STATE)).toBe(false)
    expect(isFiltered({ ...NO_STATE, sort: 'rating', owner: 'everyone' })).toBe(false)
    expect(isFiltered({ ...NO_STATE, rating: 'red' })).toBe(true)
    expect(isFiltered({ ...NO_STATE, flag: 'close_date_passed' })).toBe(true)
    expect(isFiltered({ ...NO_STATE, q: 'north' })).toBe(true)
  })

  it('shows Me, or everyone without a Me; while the picker loads, Me', () => {
    expect(ownerOf(NO_STATE, OWNERS)).toBe('me')
    expect(ownerOf(NO_STATE, NO_ME)).toBe('everyone')
    expect(ownerOf(NO_STATE, undefined)).toBe('me')
    expect(ownerOf({ ...NO_STATE, owner: '88' }, NO_ME)).toBe('88')
  })

  it('asks the API for one page of the list, and a deal in the same list', () => {
    const state = { ...NO_STATE, rating: 'green' as const, q: ' foods ', page: 2 }
    expect(listQuery(state, 'everyone')).toEqual({
      owner: 'everyone',
      limit: 50,
      offset: 100,
      rating: 'green',
      q: 'foods',
    })
    expect(pageQuery(state, 'everyone')).toEqual({ owner: 'everyone', rating: 'green', q: 'foods' })
    // Newest first is the API's default: it is never sent.
    expect(listQuery(NO_STATE, 'me')).toEqual({ owner: 'me', limit: 50, offset: 0 })
    const grouped = { ...NO_STATE, sort: 'rating' as const, flag: 'close_date_passed' as const }
    expect(listQuery(grouped, 'me')).toEqual({
      owner: 'me',
      sort: 'rating',
      flag: 'close_date_passed',
      limit: 50,
      offset: 0,
    })
    expect(pageQuery(grouped, 'me')).toEqual({
      owner: 'me',
      sort: 'rating',
      flag: 'close_date_passed',
    })
  })

  it("gives a deal's own address, carrying its list but not the page", () => {
    expect(dealHref('501', { ...NO_STATE, rating: 'red', q: 'north', page: 4 }, 'me')).toBe(
      '/deals/501?owner=me&rating=red&q=north',
    )
    expect(
      dealHref('501', { ...NO_STATE, sort: 'rating', flag: 'close_date_passed' }, 'everyone'),
    ).toBe('/deals/501?owner=everyone&sort=rating&flag=close_date_passed')
    expect(dealHref('50 1', NO_STATE, 'everyone')).toBe('/deals/50%201?owner=everyone')
  })

  it('knows a deal opened from a link, even after Next deal', () => {
    expect(openedFromLink({ key: 'default', state: null })).toBe(true)
    expect(openedFromLink({ key: 'k1', state: { fromLink: true } })).toBe(true)
    expect(openedFromLink({ key: 'k1', state: { fromLink: false } })).toBe(false)
    expect(openedFromLink({ key: 'k1', state: 'something else' })).toBe(false)
  })
})

describe("the list's words", () => {
  it('says the counts in one sentence, for Me, a teammate and everyone', () => {
    const counts = { red: 3, amber: 5, green: 12 }
    expect(countsSentence(dealPage({ counts }))).toBe(
      'You have 20 active deals: 3 off track, 5 need a look and 12 on track.',
    )
    expect(countsSentence(dealPage({ owner: '88', owner_name: 'Sam Sample', counts }))).toBe(
      'Sam Sample has 20 active deals: 3 off track, 5 need a look and 12 on track.',
    )
    expect(
      countsSentence(
        dealPage({ owner: 'everyone', owner_name: null, counts: { red: 1, amber: 0, green: 0 } }),
      ),
    ).toBe('1 active deal: 1 off track, 0 need a look and 0 on track.')
    // One deal that needs a look: the verb follows the count.
    expect(countsSentence(dealPage({ counts: { red: 0, amber: 1, green: 2 } }))).toBe(
      'You have 3 active deals: 0 off track, 1 needs a look and 2 on track.',
    )
  })

  it("puts each rating's count on the switch, once it is known", () => {
    const groups = dealPage().groups
    expect(withCount('All', groups?.all)).toBe('All 3')
    expect(withCount(RATING_WORDS.red, groups?.red)).toBe('Off track 1')
    expect(withCount(RATING_WORDS.amber, groups?.amber)).toBe('Needs a look 1')
    expect(withCount(RATING_WORDS.green, undefined)).toBe('On track')
    expect(withCount('All', { count: 1200, value_aud: '0.00' })).toBe('All 1,200')
  })

  it("says a group's count and open value, short", () => {
    expect(groupWords({ count: 3, value_aud: '1250000.00' })).toBe('3 deals worth A$1.25M')
    expect(groupWords({ count: 1, value_aud: '450000.00' })).toBe('1 deal worth A$450K')
    expect(groupWords({ count: 2, value_aud: '9800.00' })).toBe('2 deals worth A$9,800')
    // No amount on any of them: the count alone.
    expect(groupWords({ count: 2, value_aud: '0.00' })).toBe('2 deals')
  })

  it("says a deal's place, and the hold's seconds", () => {
    expect(placeWords(3, 1200)).toBe('Deal 3 of 1,200')
    expect(placeWords(null, 20)).toBeNull()
    expect(updatingIn(5)).toBe('Updating HubSpot in 5 s.')
  })
})

describe("a row's parts in words anyone can read (PLAN-V32 T1-4, choice 10)", () => {
  it('says the stage with its days, in the checks\' spans: "Proposal for 52 days"', () => {
    expect(stageWords('Proposal', 52)).toBe('Proposal for 52 days')
    expect(stageWords('Proposal', 1)).toBe('Proposal for 1 day')
    // From 60 days, months, as the flag "In this stage for 3 months" says it.
    expect(stageWords('Proposal', 95)).toBe('Proposal for 3 months')
    expect(stageWords('Proposal', 0)).toBe('Proposal since today')
    // The stage alone without its days, and words for no stage.
    expect(stageWords('Proposal', null)).toBe('Proposal')
    expect(stageWords(null, 12)).toBe('Stage not known')
    expect(stageWords('  ', 12)).toBe('Stage not known')
  })

  it('shortens an owner\'s name to their first name and last initial: "Priya N."', () => {
    expect(shortName('Priya Nair')).toBe('Priya N.')
    expect(shortName('  Dana   Reid ')).toBe('Dana R.')
    expect(shortName('Jo Sample')).toBe('Jo S.')
    // The last name's first letter, past a middle one, and one name stays as it is.
    expect(shortName('Tom J. Hale')).toBe('Tom H.')
    expect(shortName('Priya')).toBe('Priya')
    expect(shortName("Dana o'Reid")).toBe('Dana O.')
  })
})

describe('dates in words, from the day of the checks (PLAN-V31 choice 34)', () => {
  const today = CHECKED_ON // 30 Nov 2026

  it("says a close date that passed as overdue, in the checks' own spans", () => {
    expect(closeWords('2026-11-11', today)).toEqual({ words: 'Overdue 19 days', overdue: true })
    expect(closeWords('2026-11-29', today)).toEqual({ words: 'Overdue 1 day', overdue: true })
    // From 60 days, months, as "The close date passed 3 months ago" says it.
    expect(closeWords('2026-08-28', today)).toEqual({ words: 'Overdue 3 months', overdue: true })
  })

  it('says a close date still to come in plain words', () => {
    expect(closeWords('2026-12-08', today)).toEqual({ words: 'Closes in 8 days', overdue: false })
    expect(closeWords('2026-11-30', today)).toEqual({ words: 'Closes today', overdue: false })
    expect(closeWords('2026-12-01', today)).toEqual({ words: 'Closes tomorrow', overdue: false })
    expect(closeWords('2027-03-01', today)).toEqual({
      words: 'Closes in 3 months',
      overdue: false,
    })
    // Across a year's end, from the calendar, not a 30-day month.
    expect(closeWords('2027-01-04', '2026-12-28')).toEqual({
      words: 'Closes in 7 days',
      overdue: false,
    })
  })

  it('says no close date in words', () => {
    expect(closeWords(null, today)).toEqual({ words: 'No close date', overdue: false })
  })

  it('says when a deal was created and last contacted', () => {
    expect(createdWords('2026-11-27', today)).toBe('Created 3 days ago')
    expect(createdWords('2026-11-30', today)).toBe('Created today')
    expect(createdWords('2026-10-31', today)).toBe('Created 4 weeks ago')
    expect(createdWords(null, today)).toBe('No created date')
    expect(createdWords(undefined, today)).toBe('No created date')
    expect(lastContactWords('2026-08-28', today)).toBe('Last contact 3 months ago')
    expect(lastContactWords(null, today)).toBe('No contact on record')
  })

  it('spans days as the checks do: days, then months from 60 days', () => {
    expect(spanWords(1)).toBe('1 day')
    expect(spanWords(59)).toBe('59 days')
    expect(spanWords(60)).toBe('2 months')
    expect(spanWords(400)).toBe('13 months')
  })
})
