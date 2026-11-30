/**
 * What the Research pages ask for first, started while the page's code downloads (PLAN-V7 C1), as
 * the other projects' pages do. Each function is the `handle.prefetch` of a route in module.tsx, or
 * the module's `prefetchSummary` for its Home card, and asks with the same query options, built
 * from the same address, as its page does (`prefetch.test.tsx` proves it).
 *
 * - **Research:** the view in the address: its page of reports, or My accounts' page of picks
 *   (T4-2). The box asks for nothing ahead: what we have on a company is asked for as the name is
 *   typed.
 * - **A report:** the report, by the id in the address.
 * - **Home:** the Research page's own first page of reports, so opening Research from Home finds
 *   its list there.
 *
 * Only for a person with the Research tick: the server would answer 403 to anyone else.
 */
import type { QueryClient } from '@tanstack/react-query'
import { accountPicksQueryOptions } from '@/api/hooks/accounts'
import type { SignIn } from '@/api/hooks/auth'
import { reportQueryOptions, reportsQueryOptions } from '@/api/hooks/research'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import {
  HOME_REPORTS,
  picksQuery,
  readAccounts,
  readReports,
  readView,
  reportsQuery,
} from './params'

function allowed(client: QueryClient): boolean {
  return canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), 'companies.research')
}

export function prefetchResearchHome(client: QueryClient): void {
  if (!allowed(client)) return
  void client.prefetchQuery(reportsQueryOptions(HOME_REPORTS))
}

export function prefetchResearch({ client, search }: PrefetchArgs): void {
  if (!allowed(client)) return
  if (readView(search) === 'accounts') {
    void client.prefetchQuery(accountPicksQueryOptions(picksQuery(readAccounts(search))))
    return
  }
  void client.prefetchQuery(reportsQueryOptions(reportsQuery(readReports(search))))
}

export function prefetchReport({ client, params }: PrefetchArgs): void {
  if (!allowed(client)) return
  if (params.reportId) void client.prefetchQuery(reportQueryOptions(params.reportId))
}
