/**
 * What Finance's pages ask for first, started while the page's code downloads (PLAN-V7 C1). Each
 * asks with the same query options, from the same address, as its page does. The module loads
 * this file late, so Finance's hooks stay out of the first visit.
 *
 * Only for someone signed in (a claim needs an account), and the approver's list only with the
 * tick: the server would refuse anyone else.
 */
import type { QueryClient } from '@tanstack/react-query'
import type { SignIn } from '@/api/hooks/auth'
import {
  approverClaimsQueryOptions,
  claimFormQueryOptions,
  myClaimsQueryOptions,
} from '@/api/hooks/finance'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { approveQuery, myClaimsQuery, readApprove, readMyClaims } from './address'
import { FIRST_PAGE, WAITING_QUERY } from './home-query'

function signIn(client: QueryClient): SignIn | undefined {
  return client.getQueryData<SignIn>(queryKeys.auth.me())
}

export function prefetchMyClaims({ client, search }: PrefetchArgs): void {
  if (signIn(client)?.state !== 'signed_in') return
  void client.prefetchQuery(myClaimsQueryOptions(myClaimsQuery(readMyClaims(search))))
  void client.prefetchQuery(claimFormQueryOptions())
}

export function prefetchApprove({ client, search }: PrefetchArgs): void {
  const me = signIn(client)
  if (me?.state !== 'signed_in' || !canUse(me, 'finance.approve')) return
  void client.prefetchQuery(approverClaimsQueryOptions(approveQuery(readApprove(search))))
}

/** Home's card: my newest claims, and for an approver the count that waits. */
export function prefetchFinanceHome(client: QueryClient): void {
  const me = signIn(client)
  if (me?.state !== 'signed_in') return
  void client.prefetchQuery(myClaimsQueryOptions(FIRST_PAGE))
  if (canUse(me, 'finance.approve')) {
    void client.prefetchQuery(approverClaimsQueryOptions(WAITING_QUERY))
  }
}
