/**
 * What Key projects asks for first, while its code downloads: where the meeting's week is, for its
 * Now tile, and the list itself (PLAN-V7 C1). The same query options as the page's, so the page
 * joins the requests already running. The module loads this file late (`latePrefetch` in
 * `module.tsx`), so a page's reads stay out of the first visit.
 *
 * Only for a person with either tick: the server refuses anyone else.
 */
import type { SignIn } from '@/api/hooks/auth'
import { projectsQueryOptions } from '@/api/hooks/strategy-projects'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { STRATEGY_TICKS } from '../names'
import { prefetchNow } from '../now-prefetch'

export function prefetch({ client }: PrefetchArgs): void {
  prefetchNow(client)
  if (!canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), ...STRATEGY_TICKS)) return
  void client.prefetchQuery(projectsQueryOptions())
}
