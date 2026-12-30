/**
 * What Actions asks for first, while its code downloads: the tab the address names (To do now
 * unless it says otherwise), in its view (Mine unless it says Everyone), with its search when it
 * has one, with the same query options as the page, so the page joins it. Only for a person with either tick: the server
 * refuses anyone else. The module loads this file late (`latePrefetch` in `module.tsx`), so the
 * page's reads stay out of the first visit.
 */
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { STRATEGY_TICKS } from '../names'
import { readSearch, readTab, readView } from './params'
import { actionsQueryOptions } from './queries'

export function prefetch({ client, search }: PrefetchArgs): void {
  if (!canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), ...STRATEGY_TICKS)) return
  void client.prefetchQuery(
    actionsQueryOptions(readView(search), readTab(search), readSearch(search)),
  )
}
