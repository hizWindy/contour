/**
 * My AI work (PLAN-V31 T2-4, choices 19 and 20): `GET /ai/work`, the AI tasks the person started,
 * running now or ended in the last 10 minutes. The top bar's sign ("AI working: 2") and the "done"
 * notice read it (`shell/ai-work.tsx`).
 *
 * When it asks the server:
 * - once when the sign first draws, and again when the window gets focus (a tab coming back into
 *   view counts too);
 * - every 5 seconds while something runs (`running` above 0), or while `keepAsking` says so, and
 *   never while nothing does;
 * - again after any write the server took: one place for every page, so no page has to say it
 *   started a task. Every write goes through the API client (`onWriteDone` in `../client`), a
 *   change in the query client's and a plain request's alike, like the Assistant's research.
 *
 * The answer holds only the person's own work, so nothing here filters it. The key sits here and
 * not in `query.ts`: only the sign uses it.
 */
import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api, onWriteDone, unwrap } from '../client'
import type { Schemas } from '../types'

export type AiWorkOut = Schemas['AiWorkOut']
export type AiWorkItem = Schemas['AiWorkItem']

/** How often it asks while something runs. */
export const AI_WORK_POLL_MS = 5_000

export function aiWorkKey() {
  return ['ai', 'work'] as const
}

export function aiWorkQueryOptions() {
  return queryOptions({
    queryKey: aiWorkKey(),
    queryFn: async ({ signal }): Promise<AiWorkOut> =>
      unwrap(await api.GET('/ai/work', { signal })),
  })
}

/** Asks again now, as after a write that worked. */
export function refreshAiWork(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: aiWorkKey() })
}

/** Every 5 seconds while something runs or `keepAsking` says so, else not at all. */
export function aiWorkPollMs(
  answer: AiWorkOut | undefined,
  keepAsking?: (answer: AiWorkOut) => boolean,
): number | false {
  if (answer === undefined) return false
  return answer.running > 0 || keepAsking?.(answer) === true ? AI_WORK_POLL_MS : false
}

export interface AiWorkOptions {
  /** False asks nothing: no one is signed in. */
  enabled: boolean
  /**
   * Keep asking every 5 seconds although nothing runs: a task seen running that the list no
   * longer holds may still come back as ended (`shell/ai-work-memory.ts`).
   */
  keepAsking?: (answer: AiWorkOut) => boolean
}

/**
 * Whether the top bar follows this task, so its page may say "You can leave this page. We'll tell
 * you when it's done." (choices 14 and 20): it is in the person's own list, running. A schedule's
 * run, a teammate's task and the morning job's never are. It asks the server nothing: it reads the
 * sign's last answer, which a start brings up to date (`onWriteDone`), so the line shows a moment
 * after the work starts, and never while the sign doesn't ask (signed out).
 */
export function useAiWorkFollows(kind: AiWorkItem['kind'], id: string | null | undefined): boolean {
  const { data } = useQuery({ ...aiWorkQueryOptions(), enabled: false })
  if (!id || data === undefined) return false
  return data.items.some(
    (item) => item.kind === kind && item.id === id && item.status === 'running',
  )
}

export function useAiWork({ enabled, keepAsking }: AiWorkOptions) {
  const client = useQueryClient()
  const work = useQuery({
    ...aiWorkQueryOptions(),
    enabled,
    // The app asks nothing again on focus by itself (`createQueryClient`); this read does.
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) => aiWorkPollMs(query.state.data, keepAsking),
  })

  // The window getting focus back. TanStack Query only follows the tab coming into view, so a
  // switch back from another program, with the tab in view all along, is heard here.
  useEffect(() => {
    if (!enabled) return undefined
    const again = (): void => {
      void client.refetchQueries(
        { queryKey: aiWorkKey(), type: 'active' },
        { cancelRefetch: false },
      )
    }
    window.addEventListener('focus', again)
    return () => {
      window.removeEventListener('focus', again)
    }
  }, [client, enabled])

  // After any write that worked, like a review, a prep, a research or a run started: the one place
  // for all.
  useEffect(() => {
    if (!enabled) return undefined
    return onWriteDone(() => {
      refreshAiWork(client)
    })
  }, [client, enabled])

  return work
}
