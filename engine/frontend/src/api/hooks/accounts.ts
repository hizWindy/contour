/**
 * My accounts (PLAN-V29 T4-2, choices 26 and 27): the signed-in person's HubSpot companies most
 * worth a call this month, from the monthly scan (`GET /companies/accounts/picks`). Free: our
 * database only. It needs the Research tick, and a Viewer may read it.
 *
 * Research's My accounts view asks a page at a time, and Today's "Worth a call this month" asks
 * for the top 5 (`limit=5`). Without `month` it is the newest month whose scan covered me. With no
 * list, `empty_reason` says why in plain words: no sign-in, no HubSpot user, the scan is off or
 * hasn't run, it is running, or no company showed a change.
 *
 * The keys sit here, as Research's do: only those two places use them.
 */
import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../client'
import type { QueryOf } from '../types'

/** What the list asks for: every value sent, so each list has one cache entry. */
export type AccountPicksQuery = NonNullable<QueryOf<'my_picks'>>

export const accountKeys = {
  all: ['accounts'] as const,
  picks: (query: AccountPicksQuery) => ['accounts', 'picks', query] as const,
}

export function accountPicksQueryOptions(query: AccountPicksQuery) {
  return queryOptions({
    queryKey: accountKeys.picks(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/companies/accounts/picks', { params: { query }, signal })),
  })
}

/**
 * A page of my picks. `enabled` false asks for nothing (no Research tick). With `keep`, the rows
 * on screen stay while the next page loads, marked as a placeholder.
 */
export function useAccountPicks(
  query: AccountPicksQuery,
  { enabled = true, keep = false }: { enabled?: boolean; keep?: boolean } = {},
) {
  return useQuery({
    ...accountPicksQueryOptions(query),
    enabled,
    ...(keep ? { placeholderData: keepPreviousData } : {}),
  })
}
