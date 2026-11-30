/**
 * What the Deals pages ask for first, started while the page's code downloads (as the other
 * projects' pages do, PLAN-V7 C1). Each asks with the same query options, built from the same
 * address, as its page does. This file loads late (`module.tsx`), so the Deals hooks stay out of
 * the first visit, as Meetings' and Call logs' do.
 *
 * Only reads: a deal's page never starts its paid review here (PLAN-V29 choice 33).
 */
import type { QueryClient } from '@tanstack/react-query'
import type { SignIn } from '@/api/hooks/auth'
import { dealOwnersQueryOptions, dealQueryOptions, dealsQueryOptions } from '@/api/hooks/deals'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { listQuery, pageQuery, readDeals } from './params'
import { ME_ID } from './words'

function allowed(client: QueryClient): boolean {
  return canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), 'companies.deals')
}

/**
 * The owner picker and the list. Whose deals: the address's, else Me, as the page asks while the
 * picker loads.
 */
export function prefetchDeals({ client, search }: PrefetchArgs): void {
  if (!allowed(client)) return
  const state = readDeals(search)
  void client.prefetchQuery(dealOwnersQueryOptions())
  void client.prefetchQuery(dealsQueryOptions(listQuery(state, state.owner ?? ME_ID)))
}

/** One deal's page, in the list its address carries. */
export function prefetchDeal({ client, params, search }: PrefetchArgs): void {
  if (!allowed(client) || !params.dealId) return
  const state = readDeals(search)
  void client.prefetchQuery(dealQueryOptions(params.dealId, pageQuery(state, state.owner ?? ME_ID)))
}
