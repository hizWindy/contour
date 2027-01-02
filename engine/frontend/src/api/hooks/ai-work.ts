/**
 * What is running (PLAN-V36 T5-1 and T5-2, choices 17 to 22): `GET /running`. The top bar's sign
 * ("Running: 2") and the "done" notice read it (`shell/ai-work.tsx`). It holds three lists:
 * - `yours`: the work you started, running now or ended in the last 10 minutes (as `GET /ai/work`
 *   gave it before, PLAN-V31 T2-4), each with whether Stop shows on it;
 * - `shared`: the shared jobs (the schedules) you may see, by title, start and page only;
 * - `everyone`: for the Platform admin, everyone else's own work. Null for anyone else.
 *
 * When it asks the server (choice 21):
 * - once when the sign first draws, and again when the window gets focus (a tab coming back into
 *   view counts too);
 * - every 5 seconds while your own work runs (`running` above 0), or while `keepAsking` says so;
 * - every 30 seconds while only the rest runs (a shared job, or someone else's work);
 * - never while nothing runs;
 * - again after any write the server took: one place for every page, so no page has to say it
 *   started a task. Every write goes through the API client (`onWriteDone` in `../client`), a
 *   change in the query client's and a plain request's alike, like the Assistant's research;
 * - again as a send lands, and about 2 seconds later (`refreshAiWorkSoon`): a thank-you email
 *   starts only once its meeting's notes are in HubSpot, after every write has been answered.
 *
 * The server sends each list only to someone who may see it, so nothing here filters it. The key
 * sits here and not in `query.ts`: only the sign uses it. `GET /ai/work` still answers for one
 * release, for a page open from before the deploy; nothing here asks it any more.
 */
import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api, onWriteDone, unwrap } from '../client'
import type { Schemas } from '../types'

export type RunningOut = Schemas['RunningOut']
/** One task, as every list of work shows it. */
export type AiWorkItem = Schemas['AiWorkItem']
/** One of your own tasks, with whether Stop shows on it. */
export type YourWorkItem = Schemas['YourWorkItem']
/** One of someone else's tasks, with who started it: the Platform admin's "Everyone's work". */
export type TheirWorkItem = Schemas['TheirWorkItem']
/** One shared job: its title, its start and its page only. */
export type SharedJobItem = Schemas['SharedJobItem']

/** How often it asks while your own work runs. */
export const AI_WORK_POLL_MS = 5_000
/** How often it asks while only shared jobs (or, for the Platform admin, others' work) run. */
export const SHARED_POLL_MS = 30_000

export function runningKey() {
  return ['running'] as const
}

export function runningQueryOptions() {
  return queryOptions({
    queryKey: runningKey(),
    queryFn: async ({ signal }): Promise<RunningOut> =>
      unwrap(await api.GET('/running', { signal })),
  })
}

/** Asks again now, as after a write that worked. */
export function refreshAiWork(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: runningKey() })
}

/** By then, what a send starts as it lands has its row on the server. */
export const STARTED_BY_MS = 2_000
/** A batch that lands note by note asks at most this often. */
export const LANDING_GAP_MS = 1_000

/** The last ask for a landing, and the one to come: one pair for each query client. */
const landings = new WeakMap<QueryClient, { asked: number; again: number }>()

/**
 * For a send that has just landed, and may start work of its own (PLAN-V41 T3-9): asks now, and
 * once more about 2 seconds after the last landing. Leaving the page doesn't stop it. It says
 * nothing by itself: with that work switched off, the answer holds nothing new.
 */
export function refreshAiWorkSoon(client: QueryClient): void {
  const last = landings.get(client)
  window.clearTimeout(last?.again)
  const now = performance.now()
  const askedLately = last !== undefined && now - last.asked < LANDING_GAP_MS
  if (!askedLately) refreshAiWork(client)
  const again = window.setTimeout(() => {
    landings.set(client, { asked: performance.now(), again })
    refreshAiWork(client)
  }, STARTED_BY_MS)
  landings.set(client, { asked: askedLately ? last.asked : now, again })
}

/** Whether anything at all runs: yours, a shared job, or (for the Platform admin) anyone's. */
export function anythingRuns(answer: RunningOut): boolean {
  return answer.running > 0 || answer.shared_running > 0 || answer.everyone_running > 0
}

/**
 * Every 5 seconds while your own work runs or `keepAsking` says so, every 30 while only the rest
 * runs, else not at all.
 */
export function runningPollMs(
  answer: RunningOut | undefined,
  keepAsking?: (answer: RunningOut) => boolean,
): number | false {
  if (answer === undefined) return false
  if (answer.running > 0 || keepAsking?.(answer) === true) return AI_WORK_POLL_MS
  return anythingRuns(answer) ? SHARED_POLL_MS : false
}

export interface AiWorkOptions {
  /** False asks nothing: no one is signed in. */
  enabled: boolean
  /**
   * Keep asking every 5 seconds although none of your work runs: a task seen running that the
   * list no longer holds may still come back as ended (`shell/ai-work-memory.ts`).
   */
  keepAsking?: (answer: RunningOut) => boolean
}

/**
 * Whether the top bar follows this task, so its page may say "You can leave this page. We'll tell
 * you when it's done." (PLAN-V31 choices 14 and 20): it is in your own list, running. A
 * schedule's run, a teammate's task and the morning job's never are. It asks the server nothing:
 * it reads the sign's last answer, which a start brings up to date (`onWriteDone`), so the line
 * shows a moment after the work starts, and never while the sign doesn't ask (signed out).
 */
export function useAiWorkFollows(kind: AiWorkItem['kind'], id: string | null | undefined): boolean {
  const { data } = useQuery({ ...runningQueryOptions(), enabled: false })
  if (!id || data === undefined) return false
  return data.yours.some(
    (item) => item.kind === kind && item.id === id && item.status === 'running',
  )
}

export function useRunning({ enabled, keepAsking }: AiWorkOptions) {
  const client = useQueryClient()
  const work = useQuery({
    ...runningQueryOptions(),
    enabled,
    // The app asks nothing again on focus by itself (`createQueryClient`); this read does.
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) => runningPollMs(query.state.data, keepAsking),
  })

  // The window getting focus back. TanStack Query only follows the tab coming into view, so a
  // switch back from another program, with the tab in view all along, is heard here.
  useEffect(() => {
    if (!enabled) return undefined
    const again = (): void => {
      void client.refetchQueries(
        { queryKey: runningKey(), type: 'active' },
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
