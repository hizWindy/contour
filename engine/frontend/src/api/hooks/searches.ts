import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../client'
import { queryKeys } from '../query'
import type { QueryOf } from '../types'

/** The search log: every Claude request with its model, tokens, sources and cost. */
export function useSearches(query: QueryOf<'get_searches'> = {}) {
  return useQuery({
    queryKey: queryKeys.searches.list(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/searches', { params: { query }, signal })),
    placeholderData: keepPreviousData,
  })
}

/**
 * One run's requests and cost, summed by step on the server: every request, not a page of them
 * (PLAN-V36 choice 14). Its cost split reads this.
 */
export function useSearchTotals(runId: string) {
  return useQuery({
    queryKey: queryKeys.searches.totals(runId),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/searches/totals', { params: { query: { run_id: runId } }, signal })),
  })
}
