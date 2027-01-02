/**
 * Meetings keeps its view in the address, so a link, Back or a reload shows the same list:
 * Upcoming or Past (`?when=past`; Upcoming has none), whose meetings (`?who=mine` or `?who=team`;
 * All, the default, has none), one person's meetings (`?owner=` and their HubSpot owner id, from
 * the list's `owners`; Anyone, the default, has none), the search (`?q=vitera+26+nov`) and Past's
 * page (`?page=2`). A change of view goes back to page 1. The page and its prefetch build the
 * request the same way, from here.
 *
 * An old link with `team=1` (PLAN-V17's switch) opens All, which holds the team's meetings and
 * more (PLAN-V18 T2-3). The next change of view drops it from the address.
 *
 * A pre-read has its own address under Meetings, `/assistant/meetings/{form_id}` (T3-10), where
 * Track 2's morning email links. The rows, New pre-read and the email open it. Meetings sat under
 * Companies until PLAN-V22 (T2-1); its old addresses send you on with their query
 * (`apps/assistant/old-addresses.ts`), so an old email's link still opens its pre-read.
 */
import type { Location } from 'react-router'
import type { MeetingQuery, MeetingWhen, MeetingWho } from '@/api/types'
import { MEETINGS_PATH, type NewPreReadState } from '@/apps/assistant/paths'
import type { CompanyMatch } from '../company-search'

/** Meetings' address, kept with the Assistant's others. */
export { MEETINGS_PATH }

/** Upcoming is the next 7 days or so: one page holds them (TBC). */
export const UPCOMING_LIMIT = 100
export const PAST_PAGE_SIZE = 25

const MAX_SEARCH = 200

export interface MeetingsView {
  when: MeetingWhen
  /** Whose meetings: everyone's (All), the rep's own, or their HubSpot team's. */
  who: MeetingWho
  /**
   * One person's meetings, the ones they own or are on: their HubSpot owner id, or null for
   * anyone's. It narrows `who`, and it works with sign-in off, when there is no "me" (Al-khair,
   * 17 Nov 2026: a filter on the meetings I have or own, for a laptop with no sign-in too).
   */
  owner: string | null
  /** The search, as typed. */
  q: string
  /** Past's page, from 0. The address shows it from 1. */
  page: number
}

export const FIRST_VIEW: MeetingsView = {
  when: 'upcoming',
  who: 'all',
  owner: null,
  q: '',
  page: 0,
}

/** `?who=` as the address has it: only My meetings and My team are written there. */
function readWho(value: string | null): MeetingWho {
  return value === 'mine' || value === 'team' ? value : 'all'
}

/** An owner id as HubSpot writes it: letters, digits, `_` and `-` (the server refuses the rest). */
const OWNER_ID = /^[A-Za-z0-9_-]{1,32}$/

/** `?owner=`: a well-formed id, or null. A stray value in a link means Anyone. */
function readOwner(value: string | null): string | null {
  return value !== null && OWNER_ID.test(value) ? value : null
}

export function readMeetings(search: URLSearchParams): MeetingsView {
  const when = search.get('when') === 'past' ? 'past' : 'upcoming'
  const page = Number.parseInt(search.get('page') ?? '1', 10)
  return {
    when,
    who: readWho(search.get('who')),
    owner: readOwner(search.get('owner')),
    q: (search.get('q') ?? '').slice(0, MAX_SEARCH),
    // Upcoming is one page.
    page: when === 'past' && Number.isFinite(page) && page > 1 ? page - 1 : 0,
  }
}

/**
 * The address's search with `changes` made. A change to Upcoming or Past, whose meetings, the
 * owner or the search goes back to page 1. Defaults are left out, so the first view has a plain address, and
 * an old `team=1` goes.
 */
export function writeMeetings(
  search: URLSearchParams,
  changes: Partial<MeetingsView>,
): URLSearchParams {
  const before = readMeetings(search)
  const next: MeetingsView = { ...before, ...changes }
  if (changes.page === undefined) {
    const moved =
      next.when !== before.when ||
      next.who !== before.who ||
      next.owner !== before.owner ||
      next.q.trim() !== before.q.trim()
    if (moved) next.page = 0
  }
  const params = new URLSearchParams(search)
  for (const key of ['when', 'who', 'owner', 'team', 'q', 'page']) params.delete(key)
  if (next.when === 'past') params.set('when', 'past')
  if (next.who !== 'all') params.set('who', next.who)
  if (next.owner !== null && OWNER_ID.test(next.owner)) params.set('owner', next.owner)
  if (next.q.trim() !== '') params.set('q', next.q)
  if (next.when === 'past' && next.page > 0) params.set('page', String(next.page + 1))
  return params
}

/** A link to Meetings with a view, like "/assistant/meetings?when=past". */
export function meetingsHref(view: Partial<MeetingsView> = {}): string {
  const query = writeMeetings(new URLSearchParams(), view).toString()
  return query ? `${MEETINGS_PATH}?${query}` : MEETINGS_PATH
}

/** The mark on the page's own changes to its address: a typed search, another choice. */
export const OWN_WRITE = { meetingsPage: true } as const

/**
 * A link's ask for a client's thank-you email (PLAN-V41 T3-4): the top bar's "Running" sign opens
 * one with Past and the client in the search, and the newest meeting's then opens by itself. Never
 * for a search typed here. `key` is the address's own, so the same link pressed again asks again.
 */
export function thankYouAsk(
  location: Pick<Location, 'key' | 'state'>,
  view: MeetingsView,
): string | null {
  const state: unknown = location.state
  const ownWrite = typeof state === 'object' && state !== null && 'meetingsPage' in state
  return !ownWrite && view.when === 'past' && view.q.trim() !== '' ? location.key : null
}

/** What the list asks the server for: every value sent, so each list has one cache entry. */
export function meetingsQuery(view: MeetingsView): MeetingQuery {
  const q = view.q.trim()
  const query: MeetingQuery =
    view.when === 'past'
      ? {
          when: 'past',
          who: view.who,
          limit: PAST_PAGE_SIZE,
          offset: view.page * PAST_PAGE_SIZE,
        }
      : { when: 'upcoming', who: view.who, limit: UPCOMING_LIMIT, offset: 0 }
  if (q !== '') query.q = q
  if (view.owner !== null) query.owner = view.owner
  return query
}

/** A pre-read's own page, under Meetings, like "/assistant/meetings/0f3c9a2e-...". */
export function preReadHref(formId: string): string {
  return `${MEETINGS_PATH}/${encodeURIComponent(formId)}`
}

/**
 * An ask to open New pre-read by itself (PLAN-V23 T4-2): the Assistant's card sends the rep here
 * with the company it found, as the router's state (`NewPreReadState`). `key` is the address's own,
 * so one ask opens the dialog once.
 */
export interface NewPreReadAsk {
  key: string
  company: CompanyMatch | null
}

/** The ask in an address's state, or null. Anything else in the state is no ask. */
export function newPreReadAsk(location: Pick<Location, 'key' | 'state'>): NewPreReadAsk | null {
  const state: unknown = location.state
  if (typeof state !== 'object' || state === null || !('newPreRead' in state)) return null
  const company: unknown = (state as NewPreReadState).newPreRead
  const found =
    typeof company === 'object' &&
    company !== null &&
    'key' in company &&
    'name' in company &&
    typeof company.key === 'string' &&
    typeof company.name === 'string' &&
    company.key !== ''
      ? { key: company.key, name: company.name }
      : null
  return { key: location.key, company: found }
}
