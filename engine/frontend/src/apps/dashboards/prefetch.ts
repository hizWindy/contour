/**
 * What the Reporting pages ask for first, started while the page's code downloads (PLAN-V7 C1, as
 * the other projects' pages do). Each asks with the same query options, built from the same
 * address, as the page does (`prefetch.test.tsx` proves it). This file loads late (`module.tsx`),
 * so the Dashboards hooks stay out of the first visit.
 *
 * - **`/reporting`:** the list of modules, for whose numbers the address asks. The page then moves
 *   on to the module that opens first.
 * - **`/reporting/{module}`:** the list (for the switcher and the star) and the module, side by
 *   side: one request for each. A module this website hasn't built is never asked for.
 *   With them, the questions Ask your numbers can answer (PLAN-V35 T5-5): a free read that says
 *   whether its button shows, so the title's row doesn't move after the page draws.
 * - **The old `/dashboards` addresses** ask for what their new address asks: they send people on
 *   at once, and the page there joins the requests already running.
 * - **Home's Reporting card** (PLAN-V31 T3-2): the list, whole team, while Home's code downloads.
 *
 * Only for someone with a dashboard's tick: the server would answer 403 to anyone else. Only reads.
 */
import type { QueryClient } from '@tanstack/react-query'
import type { SignIn } from '@/api/hooks/auth'
import { dashboardQueryOptions, dashboardsQueryOptions } from '@/api/hooks/dashboards'
import { numbersListQueryOptions } from '@/api/hooks/report-helpers'
import { queryKeys } from '@/api/query'
import { canUse, DASHBOARD_FEATURES } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { isBuilt, readScope, scopeFor } from './params'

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
  // Ask your numbers' list (PLAN-V35 T5-5): whether its button shows, known as the page draws.
  void client.prefetchQuery(numbersListQueryOptions())
  if (isBuilt(params.module)) {
    void client.prefetchQuery(dashboardQueryOptions(params.module, scopeFor(params.module, scope)))
  }
}

export function prefetchReportingHome(client: QueryClient): void {
  if (!allowed(client)) return
  void client.prefetchQuery(dashboardsQueryOptions('team'))
}
