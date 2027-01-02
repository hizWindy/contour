/**
 * What Calendar asks for first, started while its code downloads (as the other projects' pages do,
 * PLAN-V7 C1). Each asks with the same query options as what draws it, so that one joins the
 * request already running. This file loads late (`module.tsx`), so Calendar's hooks stay out of
 * the first visit.
 *
 * Only for someone with the tick, and only reads: nothing here connects or books. Client meetings
 * need the Meetings tick too (PLAN-V41 choice 11).
 */
import type { QueryClient } from '@tanstack/react-query'
import type { SignIn } from '@/api/hooks/auth'
import {
  connectionQueryOptions,
  weekQueryOptions,
  type OutlookConnection,
} from '@/api/hooks/calendar'
import { meetingRangeQueryOptions } from '@/api/hooks/meetings'
import { queryKeys } from '@/api/query'
import type { MeetingWho } from '@/api/types'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { viewFrom, whoFrom } from './params'
import { keptChoice } from './remember'
import { browserZone, nowIn, safeZone } from './time'
import { FIRST_CHOICE, periodOf, rangeQuery, startOf } from './view'
import { warmLook } from './warm-looks'

function can(client: QueryClient, feature: 'calendar.book' | 'companies.meetings'): boolean {
  return canUse(client.getQueryData<SignIn>(queryKeys.auth.me()), feature)
}

/** The tab: the days its address asks for, else now's, as the last choice kept here has them. */
export function prefetchCalendar({ client, search }: PrefetchArgs): void {
  if (!can(client, 'calendar.book')) return
  const known = client.getQueryData<OutlookConnection>(connectionQueryOptions().queryKey)
  const today = nowIn(new Date(), safeZone(known?.time_zone ?? browserZone())).day
  const view = viewFrom(search) ?? { ...(keptChoice() ?? FIRST_CHOICE), at: null }
  const period = periodOf(view.span, view.at ?? today, today)
  const start = startOf(period, today)
  void client.prefetchQuery(weekQueryOptions(start, period.asked))
  if (can(client, 'companies.meetings')) {
    warmLook(view.look)
    // Mine are always asked for, and my team's or everyone's when the address asks for them.
    for (const who of new Set<MeetingWho>(['mine', whoFrom(search)])) {
      void client.prefetchQuery(meetingRangeQueryOptions(rangeQuery(start, period.asked, who)))
    }
  }
}

/** Home's card and the phone Home's line: this week, the same read as the tab's. */
export function prefetchCalendarHome(client: QueryClient): void {
  if (!can(client, 'calendar.book')) return
  void client.prefetchQuery(weekQueryOptions(null))
}
