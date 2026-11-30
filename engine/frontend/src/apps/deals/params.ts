/**
 * The Deals list keeps its state in the address: whose deals, the rating, the words searched and
 * the page. So a link or Back shows the same list, and a deal's page knows the list it was opened
 * from, for its place ("Deal 3 of 20") and for J, K and Next deal.
 *
 * Whose deals: `owner` is `me`, `everyone` or a HubSpot owner id. Left out, it is Me, or Everyone
 * for a person whose account has no HubSpot owner (the picker's `me` is null). A value that can't
 * be read is ignored, so a bad link still opens the page. Defaults are left out of the address.
 */
import type { Location } from 'react-router'
import type { DealListQuery, DealPageQuery } from '@/api/hooks/deals'
import type { DealOwners, DealRating } from '@/api/types'
import { EVERYONE_ID, ME_ID } from './words'

export const PAGE_SIZE = 50

export const RATINGS: readonly DealRating[] = ['red', 'amber', 'green']

/** Matches the backend's limit on the words searched (`q`, 100 characters). */
export const MAX_TEXT = 100

/** An owner id from HubSpot: digits, or `me`, or `everyone`. */
const OWNER = /^(me|everyone|[0-9A-Za-z_-]{1,40})$/

export interface DealsState {
  /** `me`, `everyone` or an owner id. Null: the default, worked out from the picker. */
  owner: string | null
  rating: DealRating | null
  /** Words in the deal's or the company's name. */
  q: string
  /** From 0. The address shows it from 1. */
  page: number
}

export const NO_STATE: DealsState = { owner: null, rating: null, q: '', page: 0 }

function rating(value: string | null): DealRating | null {
  return RATINGS.find((item) => item === value) ?? null
}

function page(value: string | null): number {
  const number = value !== null && /^\d{1,6}$/.test(value) ? Number(value) : 0
  return number > 0 ? number - 1 : 0
}

export function readDeals(params: URLSearchParams): DealsState {
  const owner = params.get('owner')
  return {
    owner: owner !== null && OWNER.test(owner) ? owner : null,
    rating: rating(params.get('rating')),
    q: (params.get('q') ?? '').slice(0, MAX_TEXT),
    page: page(params.get('page')),
  }
}

export function writeDeals(state: DealsState): URLSearchParams {
  const params = new URLSearchParams()
  if (state.owner) params.set('owner', state.owner)
  if (state.rating) params.set('rating', state.rating)
  if (state.q.trim() !== '') params.set('q', state.q)
  if (state.page > 0) params.set('page', String(state.page + 1))
  return params
}

/**
 * Whose deals the list shows: the one picked, else Me, or Everyone when the picker says there is
 * no Me. While the picker loads, Me, the list's own default.
 */
export function ownerOf(state: DealsState, owners: DealOwners | undefined): string {
  if (state.owner) return state.owner
  return owners && owners.me === null ? EVERYONE_ID : ME_ID
}

/** One page of the list, as the API takes it. */
export function listQuery(state: DealsState, owner: string): DealListQuery {
  const query: DealListQuery = { owner, limit: PAGE_SIZE, offset: state.page * PAGE_SIZE }
  if (state.rating) query.rating = state.rating
  if (state.q.trim() !== '') query.q = state.q.trim()
  return query
}

/** The list a deal's page sits in: the same owner, rating and words, no page. */
export function pageQuery(state: DealsState, owner: string): DealPageQuery {
  const query: DealPageQuery = { owner }
  if (state.rating) query.rating = state.rating
  if (state.q.trim() !== '') query.q = state.q.trim()
  return query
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
 * from one by Next deal, which takes the page's place in the history.
 */
export function openedFromLink(location: Pick<Location, 'key' | 'state'>): boolean {
  if (location.key === 'default') return true
  const state: unknown = location.state
  return (
    typeof state === 'object' && state !== null && 'fromLink' in state && state.fromLink === true
  )
}
