/**
 * What the Dashboards pages ask for first, started while the page's code downloads (PLAN-V7 C1, as
 * the other projects' pages do). Each asks with the same query options, built from the same
 * address, as the page does (`prefetch.test.tsx` proves it). This file loads late (`module.tsx`),
 * so the Dashboards hooks stay out of the first visit.
 *
 * - **`/dashboards`:** the list of modules, for whose numbers the address asks. The page then moves
 *   on to the module that opens first.
 * - **`/dashboards/{module}`:** the list (for the switcher and the star) and the module, side by
 *   side: one request for each. A module this website hasn't built is never asked for.
 *
 * Only for someone with a Dashboards tick: the server would answer 403 to anyone else. Only reads.
 */
import type { QueryClient } from '@tanstack/react-query'
import type { SignIn } from '@/api/hooks/auth'
import { dashboardQueryOptions, dashboardsQueryOptions } from '@/api/hooks/dashboards'
import { queryKeys } from '@/api/query'
import { canUse, DASHBOARD_FEATURES } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { isBuilt, readScope } from './params'

function allowed(client: QueryClient): boolean {
  return canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), ...DASHBOARD_FEATURES)
}

export function prefetchDashboards({ client, search }: PrefetchArgs): void {
  if (!allowed(client)) return
  void client.prefetchQuery(dashboardsQueryOptions(readScope(search)))
}

export function prefetchDashboard({ client, params, search }: PrefetchArgs): void {
  if (!allowed(client) || !params.module) return
  const scope = readScope(search)
  void client.prefetchQuery(dashboardsQueryOptions(scope))
  if (isBuilt(params.module)) {
    void client.prefetchQuery(dashboardQueryOptions(params.module, scope))
  }
}
