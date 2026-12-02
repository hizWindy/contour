import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../client'
import { queryKeys } from '../query'

/** The backend counts as calls end, so a minute is fresh enough for a look. */
const FRESH_MS = 60_000

/**
 * Core Signal's credits this month against the month's budget, with its level, and this month
 * and the two before by purpose (`GET /coresignal/usage`, PLAN-V30 T1-2). Read from the call
 * log: free, and it asks Core Signal nothing. For the Platform admin only, so it is asked for
 * only when `enabled`. Not in `./index`: only Admin's Health tab reads it, and it loads with it.
 */
export function useCoreSignalUsage(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.coresignal.usage(),
    queryFn: async ({ signal }) => unwrap(await api.GET('/coresignal/usage', { signal })),
    enabled,
    staleTime: FRESH_MS,
  })
}
