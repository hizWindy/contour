/**
 * What the Jobs page asks for first, started while its code downloads (as the other tabs' pages
 * do, PLAN-V7 C1): the stages, the project managers, the list as the address has it, the "This
 * week" box, and the open job. Each with the same query options the page uses. Free reads only.
 * This file loads late (`module.tsx`), so the Ops hooks stay out of the first visit.
 */
import type { SignIn } from '@/api/hooks/auth'
import {
  jobManagersQueryOptions,
  jobQueryOptions,
  jobsQueryOptions,
  jobStagesQueryOptions,
  thisWeekQueryOptions,
} from '@/api/hooks/ops'
import { queryKeys } from '@/api/query'
import { canUse, isAdmin } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { listQuery, readJobs } from './jobs/params'

export function prefetchJobs({ client, search }: PrefetchArgs): void {
  const me = client.getQueryData<SignIn>(queryKeys.auth.me())
  if (!canUse(me, 'ops.jobs')) return
  const state = readJobs(search)
  void client.prefetchQuery(jobStagesQueryOptions())
  void client.prefetchQuery(jobManagersQueryOptions())
  void client.prefetchQuery(jobsQueryOptions(listQuery(state, isAdmin(me))))
  void client.prefetchQuery(thisWeekQueryOptions())
  if (state.job) void client.prefetchQuery(jobQueryOptions(state.job))
}
