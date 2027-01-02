/**
 * What my best calls share (PLAN-V41 T3-8): the tips at the top of Call logs' History. Free to
 * read: our own tables only. AI writes them every 4 weeks, on a Monday, so they are kept for a day
 * and read again with a fresh page.
 *
 * In a file of its own: only History asks for it.
 */
import { queryOptions, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../client'
import { queryKeys } from '../query'
import type { Schemas } from '../types'

export type MyCallTips = Schemas['MyCallTips']
export type CallTip = Schemas['CallTip']
export type TipCall = Schemas['TipCall']

/** A day: new ones come every 4 weeks. */
const FRESH_MS = 24 * 60 * 60 * 1000

/** Outside the call notes' key: a call that is saved or sent changes no tip. */
export const callTipsKey = () => [...queryKeys.companies.all, 'call-tips'] as const

export function callTipsQueryOptions() {
  return queryOptions({
    queryKey: callTipsKey(),
    queryFn: async ({ signal }): Promise<MyCallTips> =>
      unwrap(await api.GET('/companies/call-tips', { signal })),
    staleTime: FRESH_MS,
  })
}

export function useCallTips() {
  return useQuery(callTipsQueryOptions())
}
