/**
 * What Minutes asks for first, while its code downloads: the latest meetings, then the latest
 * one's minutes, with the same query options as the page, so it joins them. Only for a person
 * with either tick: the server refuses anyone else. The module loads this file late
 * (`latePrefetch` in `module.tsx`), so the page's reads stay out of the first visit.
 */
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { STRATEGY_TICKS } from '../names'
import { meetingsQueryOptions, minutesQueryOptions } from './queries'

export function prefetch({ client }: PrefetchArgs): void {
  if (!canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), ...STRATEGY_TICKS)) return
  void client
    .fetchQuery(meetingsQueryOptions())
    .then((list) => {
      const latest = list.meetings[0]
      if (latest) void client.prefetchQuery(minutesQueryOptions(latest.id))
    })
    .catch(() => undefined)
}
