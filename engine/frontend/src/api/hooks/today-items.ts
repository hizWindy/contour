/**
 * What the projects add to Today for the person signed in (PLAN-V35 T1-4): Finance's claims to
 * approve, an Ops handover. `GET /today/items` is open to anyone signed in, a Viewer too.
 *
 * Today's own answer (`GET /companies/assistant/today`) already holds the same list as `items`, so
 * someone who can open Today never asks this. It is for Home's "Needs you today" for someone who
 * can't (no Call logs or Meetings tick). It is free: our own tables, no AI and no HubSpot.
 *
 * A small file of its own, in the first visit: Home asks it before it downloads any of the
 * Assistant's code, and downloads that only when there is an item to show.
 */
import { queryOptions, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../client'
import { queryKeys } from '../query'
import type { TodayItems } from '../types'

export function todayItemsQueryOptions() {
  return queryOptions({
    queryKey: queryKeys.today.items(),
    queryFn: async ({ signal }): Promise<TodayItems> =>
      unwrap(await api.GET('/today/items', { signal })),
  })
}

/** My items from every project, in the server's order: Next up's first, then Waiting on you's. */
export function useTodayItems(enabled = true) {
  return useQuery({ ...todayItemsQueryOptions(), enabled })
}
