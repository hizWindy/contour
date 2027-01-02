/**
 * Calendar (PLAN-V35 Part 6): a person's own Outlook calendar, its week, and Connect and
 * Disconnect. A file of its own, out of `./index`, which is in the first visit: only Calendar's
 * page and its late parts load it. Its keys and types live here too, so no shared file grows.
 *
 * - **Free reads.** `GET /calendar/connection` reads our own table. `GET /calendar/week` asks
 *   Outlook for the week, so it is kept for a minute. The server keeps what it read for 30 seconds
 *   more, so only Sync (`syncWeek`, `fresh=true`) is sure to ask Outlook again (PLAN-V41 T1-3).
 *   `days` asks for a day or a month instead (1 to 42, PLAN-V41 T2-1).
 * - **Not connected is an answer, not an error:** a 200 with `state` (off, not connected,
 *   reconnect) and plain words. Only Outlook not answering is an error (503
 *   `outlook_unavailable`). The server has already asked Outlook again by then, so that one is
 *   never repeated here: the page says so at once, with Try again.
 * - **Connect** answers Microsoft's address, and the browser goes there (a full page load).
 *   Its call is a plain function, so it can start from a menu row that closes as it is pressed.
 * - **Disconnect** deletes the saved sign-in for good, mine or, for an Admin, anyone's.
 */
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, isApiProblem, unwrap, type ApiProblem } from '../client'
import { shouldRetry } from '../query'
import type { Schemas } from '../types'

export type OutlookConnection = Schemas['ConnectionOut']
export type OutlookState = OutlookConnection['state']
export type CalendarWeek = Schemas['WeekOut']
export type CalendarEvent = Schemas['WeekEvent']

/** How many days the week view shows, and what the server gives when nothing is asked. */
export const WEEK_DAYS = 7

/** Every Calendar query starts with `calendar`, so one call refreshes them all. */
export const calendarKeys = {
  all: ['calendar'] as const,
  connection: () => ['calendar', 'connection'] as const,
  /** An Admin's read of one person's connection (People). */
  person: (userId: string) => ['calendar', 'connection', 'person', userId] as const,
  weeks: () => ['calendar', 'week'] as const,
  /**
   * `start`: the first day (YYYY-MM-DD), or null for this week. Another number of days than a
   * week's is another list; a week keeps the key it had.
   */
  week: (start: string | null, days: number = WEEK_DAYS) =>
    days === WEEK_DAYS
      ? (['calendar', 'week', start ?? 'this'] as const)
      : (['calendar', 'week', start ?? 'this', days] as const),
}

/** Outlook's own week changes outside Contour, and a read asks Microsoft: a minute is fresh. */
const WEEK_FRESH_MS = 60_000
/** Whether Outlook is connected changes only on a Connect or a Disconnect, which say so. */
const CONNECTION_FRESH_MS = 5 * 60_000

/** True when Outlook didn't answer the server (503 `outlook_unavailable`). */
export function isOutlookDown(error: unknown): boolean {
  return isApiProblem(error) && error.code === 'outlook_unavailable'
}

/** The server asked Outlook again before it gave up, so the website doesn't ask a third time. */
function retryUnlessOutlookDown(failureCount: number, error: unknown): boolean {
  return !isOutlookDown(error) && shouldRetry(failureCount, error)
}

/** Whether my own Outlook calendar is connected. Never a token. */
export function connectionQueryOptions() {
  return queryOptions({
    queryKey: calendarKeys.connection(),
    queryFn: async ({ signal }): Promise<OutlookConnection> =>
      unwrap(await api.GET('/calendar/connection', { signal })),
    staleTime: CONNECTION_FRESH_MS,
  })
}

export function useOutlookConnection(enabled = true) {
  return useQuery({ ...connectionQueryOptions(), enabled })
}

/** One read of Outlook: its first day, and how many days. */
function readKey(start: string | null, days: number): string {
  return `${start ?? 'this'} ${String(days)}`
}

/** The reads that Sync is making now: Outlook's own answer, not what the server kept. */
const syncing = new Set<string>()

/**
 * My own Outlook events: a week from `start`, or this week (Monday first) without one. With `days`
 * (1 to 42), that many days from `start`: 1 for a day, and up to 42 for a month on the screen.
 */
export function weekQueryOptions(start: string | null = null, days: number = WEEK_DAYS) {
  return queryOptions({
    queryKey: calendarKeys.week(start, days),
    queryFn: async ({ signal }): Promise<CalendarWeek> =>
      unwrap(
        await api.GET('/calendar/week', {
          params: {
            query: {
              ...(start === null ? {} : { start }),
              ...(syncing.has(readKey(start, days)) ? { fresh: true } : {}),
              ...(days === WEEK_DAYS ? {} : { days }),
            },
          },
          signal,
        }),
      ),
    staleTime: WEEK_FRESH_MS,
    retry: retryUnlessOutlookDown,
  })
}

export function useCalendarWeek(
  start: string | null = null,
  enabled = true,
  days: number = WEEK_DAYS,
) {
  return useQuery({ ...weekQueryOptions(start, days), enabled })
}

/**
 * Sync: asks Outlook for these days again, whatever is kept of them. Throws what went wrong. The
 * days on the screen stay until the answer. It is one read of the same query, so what the page asks
 * for after it (a minute later, or after a booking) is a plain read again. Days that aren't on any
 * screen yet are read for the page that is about to show them (`booking/check-calendar.ts`).
 */
export async function syncWeek(
  client: QueryClient,
  start: string | null,
  days: number = WEEK_DAYS,
): Promise<void> {
  const key = readKey(start, days)
  const queryKey = calendarKeys.week(start, days)
  syncing.add(key)
  try {
    if (client.getQueryData(queryKey) === undefined) {
      await client.fetchQuery(weekQueryOptions(start, days))
    } else {
      await client.refetchQueries({ queryKey, exact: true }, { throwOnError: true })
    }
  } finally {
    syncing.delete(key)
  }
}

/** After a connect or a disconnect: every Calendar read is asked again. */
export function calendarChanged(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: calendarKeys.all })
}

/**
 * Starts connecting my Outlook calendar: the answer is Microsoft's sign-in address for me, good
 * for 10 minutes in this browser. A plain call, not a hook: the profile menu's row is gone the
 * moment it is pressed, and the sign-in must still start.
 */
export async function startConnecting(): Promise<string> {
  return unwrap(await api.POST('/calendar/connect/start')).address
}

/** Disconnect my Outlook calendar. The answer is my connection as it is now. */
export function useDisconnectOutlook() {
  const queryClient = useQueryClient()
  return useMutation<OutlookConnection, ApiProblem>({
    mutationFn: async () => unwrap(await api.DELETE('/calendar/connection')),
    onSuccess: (connection) => {
      queryClient.setQueryData(calendarKeys.connection(), connection)
    },
    onSettled: () => {
      void calendarChanged(queryClient)
    },
  })
}

/** One person's Outlook calendar, for an Admin (People's Edit person). Never a token. */
export function personConnectionQueryOptions(userId: string) {
  return queryOptions({
    queryKey: calendarKeys.person(userId),
    queryFn: async ({ signal }): Promise<OutlookConnection> =>
      unwrap(
        await api.GET('/calendar/connections/{user_id}', {
          params: { path: { user_id: userId } },
          signal,
        }),
      ),
  })
}

export function usePersonConnection(userId: string) {
  return useQuery(personConnectionQueryOptions(userId))
}

/**
 * An Admin's Disconnect for one person. The answer is their connection as it is now. If the
 * person is the Admin, their own reads change too.
 */
export function useDisconnectPerson(userId: string) {
  const queryClient = useQueryClient()
  return useMutation<OutlookConnection, ApiProblem>({
    mutationFn: async () =>
      unwrap(
        await api.DELETE('/calendar/connections/{user_id}', {
          params: { path: { user_id: userId } },
        }),
      ),
    onSuccess: (connection) => {
      queryClient.setQueryData(calendarKeys.person(userId), connection)
    },
    onSettled: () => {
      void calendarChanged(queryClient)
    },
  })
}
