/**
 * What the Companies pages ask for first, started while the page's code downloads (as the Lead
 * Finder's pages do, PLAN-V7 C1). Each function is the `handle.prefetch` of a route in module.tsx,
 * and asks with the same query options, built from the same address, as its page does.
 */
import { companiesQueryOptions, companyFacetsQueryOptions, companyQueryOptions } from '@/api/hooks'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { QueryClient } from '@tanstack/react-query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { listQuery, readCompanies, withAccess } from './params'

/**
 * The Companies card on Home asks for the plain list's first page, the same request the Companies
 * page makes first, so the page opens from Home with its list already there.
 */
export const HOME_COMPANIES = listQuery(readCompanies(new URLSearchParams()))

function allowed(client: QueryClient): boolean {
  return canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), 'companies.companies')
}

/** What the Companies card on Home asks for first. */
export function prefetchCompaniesHome(client: QueryClient): void {
  if (!allowed(client)) return
  void client.prefetchQuery(companiesQueryOptions(HOME_COMPANIES))
}

/** The page of companies for the address, the filter values, and the open company. */
export function prefetchCompanies({ client, search }: PrefetchArgs): void {
  if (!allowed(client)) return
  // "Worth a call" only for the Research tick (PLAN-V29 T4-2), as the page asks.
  const me = client.getQueryData<SignIn>(queryKeys.auth.me())
  const state = withAccess(readCompanies(search), canUse(me, 'companies.research'))
  void client.prefetchQuery(companiesQueryOptions(listQuery(state)))
  void client.prefetchQuery(companyFacetsQueryOptions())
  if (state.company) {
    void client.prefetchQuery(companyQueryOptions(state.company))
  }
}

export function prefetchCompany({ client, params }: PrefetchArgs): void {
  if (!allowed(client)) return
  if (params.key) {
    void client.prefetchQuery(companyQueryOptions(params.key))
  }
}
