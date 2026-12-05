/**
 * What Home's "Needs you today" asks for, started while Home's code downloads (PLAN-V31 T3-2, as
 * the other projects' Home cards do: `AppModule.prefetchSummary`). It asks with Today's own query
 * options, so Today, the Assistant's card and Home share one read. A file of its own, loaded late,
 * so Today's hooks stay out of the first visit. Home starts it only for someone who sees the
 * Assistant, whose ticks Today's answer needs.
 *
 * Next up's list ends with the first company worth a call (PLAN-V33 T4-2), so for someone with the
 * Research tick it also asks for Today's picks, with Today's own query options.
 */
import type { QueryClient } from '@tanstack/react-query'
import { accountPicksQueryOptions } from '@/api/hooks/accounts'
import { todayQueryOptions } from '@/api/hooks/assistant'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { TODAY_PICKS } from '@/apps/research/params'
import { canUse } from '@/auth/can'

export function prefetchToday(client: QueryClient): void {
  void client.prefetchQuery(todayQueryOptions())
  if (canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), 'companies.research')) {
    void client.prefetchQuery(accountPicksQueryOptions(TODAY_PICKS))
  }
}
