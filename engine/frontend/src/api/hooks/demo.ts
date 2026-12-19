/**
 * Is this the demo site? (PLAN-V39 choice 16.) One website build serves live and the demo, and it
 * learns which one it is only from the server:
 *
 * - signed in (or with sign-in off), from "who is signed in" (`SignIn.demo`, which sign-in's
 *   answers carry);
 * - before sign-in, on the sign-in and Welcome pages, from the public health answer.
 *
 * Not known yet, or not said: no. So live never shows a trace of the demo.
 *
 * While the demo resets its samples, "who is signed in" can't answer. Only the demo's server ever
 * says it is resetting (`connection.ts`), so that alone says this is the demo: the band and the
 * title stay through a reset, on the sign-in page and on the calm page too.
 */
import { queryOptions, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../client'
import { useConnection } from '../connection'
import { useMe } from './auth'

/**
 * The public health answer, for the pages before sign-in. Asked once and kept: it says how long
 * sign-in records are kept (`sign-in-records.ts`) and whether this is the demo site. A failure is
 * never tried again: what it would have said simply doesn't show.
 */
export function publicHealthQueryOptions() {
  return queryOptions({
    queryKey: ['health', 'sign-in-records'] as const,
    queryFn: async ({ signal }) => unwrap(await api.GET('/health', { signal })),
    retry: false,
    staleTime: Infinity,
  })
}

/** True on the demo site. It asks the health answer only while nobody is signed in. */
export function useIsDemo(): boolean {
  const me = useMe().data
  const signedOut = me?.state === 'signed_out'
  const health = useQuery({ ...publicHealthQueryOptions(), enabled: signedOut })
  const resetting = useConnection().state === 'resetting'
  if (resetting) return true
  if (me === undefined) return false
  return me.state === 'signed_out' ? health.data?.demo === true : me.demo === true
}
