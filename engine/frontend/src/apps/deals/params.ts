/**
 * The Deals list keeps its state in the address: whose deals, the order, the rating, one check's
 * flag, the words searched and the page. So a link or Back shows the same list, and a deal's page
 * knows the list it was opened from, for its place ("Deal 3 of 20") and for J, K and Next deal.
 *
 * Whose deals: `owner` is `me`, `everyone` or a HubSpot owner id. Left out, it is Me, or Everyone
 * for a person whose account has no HubSpot owner (the picker's `me` is null). A value that can't
 * be read is ignored, so a bad link still opens the page. Defaults are left out of the address.
 *
 * The order (PLAN-V31 choice 32): `sort=rating` groups the list by rating; left out, it is newest
 * first, the default, and the API is asked without it. `flag` keeps only the deals with one
 * check's flag, like `flag=close_date_passed` (Reporting's Fix close dates); one the checks don't
 * have is ignored, so the API never answers it with a 422.
 *
 * PLAN-V40 choice 19 adds `sort=admin` and `sort=engagement`: the lowest score first, one the
 * server can't judge yet last, newest first inside each. A deal's page keeps the order, so J, K
 * and Next deal follow it.
 */
import type { DealListQuery, DealPageQuery } from '@/api/hooks/deals'
import type { DealOwners, DealRating } from '@/api/types'
import { EVERYONE_ID, FLAG_ONLY, ME_ID, type DealFlagId, type DealSort } from './words'

export const PAGE_SIZE = 50

export const RATINGS: readonly DealRating[] = ['red', 'amber', 'green']

export const SORTS: readonly DealSort[] = ['newest', 'rating', 'admin', 'engagement']

/** Every check's id, in the checks' order (`rules.yaml`). */
export const FLAG_IDS = Object.keys(FLAG_ONLY) as DealFlagId[]

/** Matches the backend's limit on the words searched (`q`, 100 characters). */
export const MAX_TEXT = 100

/** An owner id from HubSpot: digits, or `me`, or `everyone`. */
const OWNER = /^(me|everyone|[0-9A-Za-z_-]{1,40})$/

export interface DealsState {
  /** `me`, `everyone` or an owner id. Null: the default, worked out from the picker. */
  owner: string | null
  /** Newest first (the default), grouped by rating, or the lowest Admin or Engagement first. */
  sort: DealSort
  rating: DealRating | null
  /** Only the deals this check flags. */
  flag: DealFlagId | null
  /** Words in the deal's or the company's name. */
  q: string
  /** From 0. The address shows it from 1. */
  page: number
}

export const NO_STATE: DealsState = {
  owner: null,
  sort: 'newest',
  rating: null,
  flag: null,
  q: '',
  page: 0,
}

function rating(value: string | null): DealRating | null {
  return RATINGS.find((item) => item === value) ?? null
}

function sort(value: string | null): DealSort {
  return SORTS.find((item) => item === value) ?? 'newest'
}

function flag(value: string | null): DealFlagId | null {
  return FLAG_IDS.find((item) => item === value) ?? null
}

function page(value: string | null): number {
  const number = value !== null && /^\d{1,6}$/.test(value) ? Number(value) : 0
  return number > 0 ? number - 1 : 0
}

export function readDeals(params: URLSearchParams): DealsState {
  const owner = params.get('owner')
  return {
    owner: owner !== null && OWNER.test(owner) ? owner : null,
    sort: sort(params.get('sort')),
    rating: rating(params.get('rating')),
    flag: flag(params.get('flag')),
    q: (params.get('q') ?? '').slice(0, MAX_TEXT),
    page: page(params.get('page')),
  }
}

export function writeDeals(state: DealsState): URLSearchParams {
  const params = new URLSearchParams()
  if (state.owner) params.set('owner', state.owner)
  if (state.sort !== 'newest') params.set('sort', state.sort)
  if (state.rating) params.set('rating', state.rating)
  if (state.flag) params.set('flag', state.flag)
  if (state.q.trim() !== '') params.set('q', state.q)
  if (state.page > 0) params.set('page', String(state.page + 1))
  return params
}

/** True when the list shows less than the owner's every deal: a rating, a flag or words. */
export function isFiltered(state: DealsState): boolean {
  return state.rating !== null || state.flag !== null || state.q.trim() !== ''
}

/**
 * Whose deals the list shows: the one picked, else Me, or Everyone when the picker says there is
 * no Me. While the picker loads, Me, the list's own default.
 */
export function ownerOf(state: DealsState, owners: DealOwners | undefined): string {
  if (state.owner) return state.owner
  return owners && owners.me === null ? EVERYONE_ID : ME_ID
}

/** Adds the list's order, rating, flag and words to a query. Newest first, the default, is left out. */
function narrow<Query extends DealPageQuery>(query: Query, state: DealsState): Query {
  if (state.sort !== 'newest') query.sort = state.sort
  if (state.rating) query.rating = state.rating
  if (state.flag) query.flag = state.flag
  if (state.q.trim() !== '') query.q = state.q.trim()
  return query
}

/** One page of the list, as the API takes it. */
export function listQuery(state: DealsState, owner: string): DealListQuery {
  return narrow({ owner, limit: PAGE_SIZE, offset: state.page * PAGE_SIZE }, state)
}

/** The list a deal's page sits in: the same owner, order, rating, flag and words, no page. */
export function pageQuery(state: DealsState, owner: string): DealPageQuery {
  return narrow({ owner }, state)
}

/** A deal's own address, carrying the list it was opened from. */
export function dealHref(dealId: string, state: DealsState, owner: string): string {
  const params = writeDeals({ ...state, owner, page: 0 })
  const search = params.toString()
  return `/deals/${encodeURIComponent(dealId)}${search ? `?${search}` : ''}`
}

/** What Next deal carries to the deal it opens (the router's state). */
export interface NextDealState {
  /** The first deal was opened from a link, so no page of ours is behind it. */
  fromLink: boolean
}

/**
 * True when a deal's page has no page of ours behind it: it was opened from a link, or reached
 * from one by Next deal, which takes the page's place in the history. The Back button's own.
 */
export { openedFromLink } from '@/lib/opened-from-link'
