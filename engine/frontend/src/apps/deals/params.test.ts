/**
 * The Deals list's address (PLAN-V29 T5-5): whose deals, the rating, the words and the page, read
 * and written back; the owner the list shows; the queries the API takes; a deal's own address;
 * and the words for the counts and a deal's place. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import { NO_ME, OWNERS, dealPage } from './fixtures'
import {
  NO_STATE,
  dealHref,
  listQuery,
  openedFromLink,
  ownerOf,
  pageQuery,
  readDeals,
  writeDeals,
} from './params'
import { countsSentence, placeWords, updatingIn } from './words'

describe('the list in the address', () => {
  it('reads each part, and leaves out what it cannot read', () => {
    expect(readDeals(new URLSearchParams('owner=88&rating=amber&q=north&page=3'))).toEqual({
      owner: '88',
      rating: 'amber',
      q: 'north',
      page: 2,
    })
    expect(readDeals(new URLSearchParams('owner=bad%20owner!&rating=purple&page=-1&q='))).toEqual(
      NO_STATE,
    )
    // The route takes 100 characters of words.
    expect(readDeals(new URLSearchParams(`q=${'n'.repeat(300)}`)).q).toHaveLength(100)
  })

  it('writes only what differs from the defaults, the page from 1', () => {
    expect(writeDeals(NO_STATE).toString()).toBe('')
    expect(writeDeals({ owner: 'everyone', rating: 'red', q: 'north', page: 1 }).toString()).toBe(
      'owner=everyone&rating=red&q=north&page=2',
    )
    expect(writeDeals({ ...NO_STATE, q: '   ' }).toString()).toBe('')
  })

  it('shows Me, or everyone without a Me; while the picker loads, Me', () => {
    expect(ownerOf(NO_STATE, OWNERS)).toBe('me')
    expect(ownerOf(NO_STATE, NO_ME)).toBe('everyone')
    expect(ownerOf(NO_STATE, undefined)).toBe('me')
    expect(ownerOf({ ...NO_STATE, owner: '88' }, NO_ME)).toBe('88')
  })

  it('asks the API for one page of the list, and a deal in the same list', () => {
    const state = { owner: null, rating: 'green' as const, q: ' foods ', page: 2 }
    expect(listQuery(state, 'everyone')).toEqual({
      owner: 'everyone',
      limit: 50,
      offset: 100,
      rating: 'green',
      q: 'foods',
    })
    expect(pageQuery(state, 'everyone')).toEqual({ owner: 'everyone', rating: 'green', q: 'foods' })
    expect(listQuery(NO_STATE, 'me')).toEqual({ owner: 'me', limit: 50, offset: 0 })
  })

  it("gives a deal's own address, carrying its list but not the page", () => {
    expect(dealHref('501', { owner: null, rating: 'red', q: 'north', page: 4 }, 'me')).toBe(
      '/deals/501?owner=me&rating=red&q=north',
    )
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
      'You have 20 active deals: 3 red, 5 amber and 12 green.',
    )
    expect(countsSentence(dealPage({ owner: '88', owner_name: 'Sam Sample', counts }))).toBe(
      'Sam Sample has 20 active deals: 3 red, 5 amber and 12 green.',
    )
    expect(
      countsSentence(
        dealPage({ owner: 'everyone', owner_name: null, counts: { red: 1, amber: 0, green: 0 } }),
      ),
    ).toBe('1 active deal: 1 red, 0 amber and 0 green.')
  })

  it("says a deal's place, and the hold's seconds", () => {
    expect(placeWords(3, 1200)).toBe('Deal 3 of 1,200')
    expect(placeWords(null, 20)).toBeNull()
    expect(updatingIn(5)).toBe('Updating HubSpot in 5 s.')
  })
})
