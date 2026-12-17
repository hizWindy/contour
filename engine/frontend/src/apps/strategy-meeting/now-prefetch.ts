/**
 * Where the meeting's week is (`GET /strategy-meeting/now`), started early (PLAN-V7 C1): while
 * Home's code downloads, for its card, and while a page's code downloads, for its tile. The same
 * query options as the parts that read it, so they join the request already running.
 *
 * Only for a person with either tick: the server refuses anyone else. This file loads late, so
 * the hook stays out of the first visit.
 */
import type { QueryClient } from '@tanstack/react-query'
import type { SignIn } from '@/api/hooks/auth'
import { strategyNowQueryOptions } from '@/api/hooks/strategy-meeting'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import { STRATEGY_TICKS } from './names'

export function prefetchNow(client: QueryClient): void {
  if (!canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), ...STRATEGY_TICKS)) return
  void client.prefetchQuery(strategyNowQueryOptions())
}
