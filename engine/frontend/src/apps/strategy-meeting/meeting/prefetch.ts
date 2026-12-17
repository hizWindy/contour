/**
 * What the meeting screen asks for first, while its code downloads: where the meeting's week is
 * (for its day in the title) and the open meeting, which also says Talk's voice tool. The router
 * loads this file late (`latePrefetch` in `module.tsx`).
 *
 * The meeting only for the Run tick: the server answers no one else.
 */
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { canUse } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { RUN_TICK } from '../names'
import { prefetchNow } from '../now-prefetch'
import { currentMeetingQueryOptions } from './api'

export function prefetch({ client }: PrefetchArgs): void {
  prefetchNow(client)
  const me = client.getQueryData<SignIn>(queryKeys.auth.me())
  if (!canUse(me, RUN_TICK)) return
  void client.prefetchQuery(currentMeetingQueryOptions())
}
