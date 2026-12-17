/**
 * What the meeting screen asks for first, while its code downloads: where the meeting's week is
 * (for its day in the title), the open meeting, and the voice tool's setting for Talk. The router
 * loads this file late (`latePrefetch` in `module.tsx`).
 *
 * Each only for a person the server answers: the meeting for the Run tick, and the voice tool for
 * someone who may write (not a Viewer) with a Companies tick to read it.
 */
import type { SignIn } from '@/api/hooks/auth'
import { callNoteOptionsQueryOptions } from '@/api/hooks/call-note-counts'
import { queryKeys } from '@/api/query'
import { canUse, canWrite } from '@/auth/can'
import type { PrefetchArgs } from '@/shell/crumbs'
import { RUN_TICK } from '../names'
import { prefetchNow } from '../now-prefetch'
import { currentMeetingQueryOptions, VOICE_TICKS } from './api'

export function prefetch({ client }: PrefetchArgs): void {
  prefetchNow(client)
  const me = client.getQueryData<SignIn>(queryKeys.auth.me())
  if (!canUse(me, RUN_TICK)) return
  void client.prefetchQuery(currentMeetingQueryOptions())
  if (canWrite(me, ...VOICE_TICKS)) void client.prefetchQuery(callNoteOptionsQueryOptions())
}
