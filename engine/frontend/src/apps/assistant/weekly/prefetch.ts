/**
 * What the weekly report's page asks for first (PLAN-V35 T5-2): my newest weeks. The route loads
 * this file when a navigation starts or a link is pointed at (module.tsx), so the weekly report's
 * hooks stay out of the first visit. The page asks with the same query options, so its request
 * joins this one. The read is of saved rows: no Claude and no HubSpot.
 */
import type { SignIn } from '@/api/hooks/auth'
import { weeklyReportsQueryOptions } from '@/api/hooks/weekly-reports'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'

export function prefetchWeeklyReport({ client }: PrefetchArgs): void {
  if (!canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), 'companies.call_logs')) return
  void client.prefetchQuery(weeklyReportsQueryOptions())
}
