/**
 * What Status updates asks for first, while its code downloads (PLAN-V7 C1): my updates with
 * their drafts, the tiles and where each save goes (`GET /strategy-meeting/updates`), and the
 * team's progress for its tab's count (`/updates/team`). The same query options as the page, so
 * it joins the requests already running. Only for a person with either tick: the server refuses
 * anyone else. The module loads this file late (`latePrefetch` in `module.tsx`).
 */
import type { SignIn } from '@/api/hooks/auth'
import { myUpdatesQueryOptions, teamUpdatesQueryOptions } from '@/api/hooks/strategy-updates'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { STRATEGY_TICKS } from '../names'

export function prefetch({ client }: PrefetchArgs): void {
  if (!canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), ...STRATEGY_TICKS)) return
  void client.prefetchQuery(myUpdatesQueryOptions())
  void client.prefetchQuery(teamUpdatesQueryOptions())
}
