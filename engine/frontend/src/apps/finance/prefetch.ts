/**
 * What Finance's pages ask for first, started while the page's code downloads (PLAN-V7 C1). Each
 * asks with the same query options, from the same address, as its page does. The module loads
 * this file late, so Finance's hooks stay out of the first visit.
 *
 * Only for someone signed in (a claim needs an account), and the approver's list and Card coding
 * only with their ticks: the server would refuse anyone else.
 */
import type { QueryClient } from '@tanstack/react-query'
import type { SignIn } from '@/api/hooks/auth'
import {
  approverClaimsQueryOptions,
  claimFormQueryOptions,
  myClaimsQueryOptions,
} from '@/api/hooks/finance'
import {
  cardFormQueryOptions,
  cardLinesQueryOptions,
  cardMonthsQueryOptions,
} from '@/api/hooks/finance-card'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { approveQuery, myClaimsQuery, readApprove, readMyClaims } from './address'
import { cardQuery, readCard } from './card/address'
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

/**
 * Card coding: what I may do, the months, and the lines when the address names its month. With no
 * month the page shows the newest one, which is known only once the months are in.
 */
export function prefetchCard({ client, search }: PrefetchArgs): void {
  const me = signIn(client)
  if (me?.state !== 'signed_in' || !canUse(me, 'finance.card_coding')) return
  void client.prefetchQuery(cardFormQueryOptions())
  void client.prefetchQuery(cardMonthsQueryOptions())
  const address = readCard(search)
  if (address.month !== null) {
    void client.prefetchQuery(cardLinesQueryOptions(cardQuery(address, address.month)))
  }
}

/** Home's card: my newest claims, for an approver the count that waits, and the card's months. */
export function prefetchFinanceHome(client: QueryClient): void {
  const me = signIn(client)
  if (me?.state !== 'signed_in') return
  void client.prefetchQuery(myClaimsQueryOptions(FIRST_PAGE))
  if (canUse(me, 'finance.approve')) {
    void client.prefetchQuery(approverClaimsQueryOptions(WAITING_QUERY))
  }
  if (canUse(me, 'finance.card_coding')) {
    void client.prefetchQuery(cardMonthsQueryOptions())
  }
}
