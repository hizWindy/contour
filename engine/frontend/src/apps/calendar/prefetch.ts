/**
 * What Calendar asks for first, started while its code downloads (as the other projects' pages do,
 * PLAN-V7 C1). Each asks with the same query options as what draws it, so that one joins the
 * request already running. This file loads late (`module.tsx`), so Calendar's hooks stay out of
 * the first visit.
 *
 * Only for someone with the tick, and only reads: nothing here connects or books.
 */
import type { QueryClient } from '@tanstack/react-query'
import type { SignIn } from '@/api/hooks/auth'
import { weekQueryOptions } from '@/api/hooks/calendar'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { weekFrom } from './params'

function allowed(client: QueryClient): boolean {
  return canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), 'calendar.book')
}

/** The tab: the week its address asks for, else this week. */
export function prefetchCalendar({ client, search }: PrefetchArgs): void {
  if (!allowed(client)) return
  void client.prefetchQuery(weekQueryOptions(weekFrom(search)))
}

/** Home's card and the phone Home's line: this week, the same read as the tab's. */
export function prefetchCalendarHome(client: QueryClient): void {
  if (!allowed(client)) return
  void client.prefetchQuery(weekQueryOptions(null))
}
