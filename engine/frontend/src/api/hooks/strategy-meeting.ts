/**
 * The Strategy meeting (PLAN-V38 T1-5): where the meeting's week is for the person signed in
 * (`GET /strategy-meeting/now`). A file of its own, out of `./index`, which is in the first visit:
 * only the tab's pages, its menu count, its Home card and its status line load it, each late.
 *
 * - **Free:** counts from Contour HQ's own tables and its copy of HubSpot. No AI and no HubSpot
 *   request, so Home, the menu and Today may ask it as they open (choice 21).
 * - **Either tick** may ask (`strategy_meeting.join` or `.run`); without one the server answers
 *   403, so each part checks the ticks before it asks.
 * - Every key starts with `strategy-meeting`, so one call reads them all again. The parts each
 *   lane adds (the list, the updates, the actions and the minutes) put their keys under it too.
 */
import { queryOptions, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../client'
import type { Schemas } from '../types'

export type StrategyNow = Schemas['StrategyNowOut']
export type StrategyPhase = StrategyNow['phase']

export const strategyKeys = {
  all: ['strategy-meeting'] as const,
  now: () => ['strategy-meeting', 'now'] as const,
}

export function strategyNowQueryOptions() {
  return queryOptions({
    queryKey: strategyKeys.now(),
    queryFn: async ({ signal }): Promise<StrategyNow> =>
      unwrap(await api.GET('/strategy-meeting/now', { signal })),
  })
}

/** Where the meeting's week is for me. `enabled`: only for a person with either tick. */
export function useStrategyNow(enabled = true) {
  return useQuery({ ...strategyNowQueryOptions(), enabled })
}
