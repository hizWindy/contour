/**
 * The week's summary in Calendar (PLAN-V41 T2-7, choices 18 and 19): my client meetings of one
 * week, each with what it's about and one suggestion. A morning job writes it, so reading it asks
 * AI nothing: our own tables only. "Write it again" starts one, and the page reads it until it is
 * ready.
 *
 * Its key is in `meetings.ts` (`weekSummariesKey`), because it shows client meetings: whatever
 * makes their days ask again makes the summary ask again too.
 */
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { FRESH_MS } from '../query'
import type { Schemas } from '../types'
import { DRAFTING_POLL_MS, STEPS_POLL_MS, weekSummariesKey } from './meetings'

export type MyWeekSummary = Schemas['MyWeekSummary']
/** One client meeting of the week, with what is written about it. */
export type SummaryMeeting = Schemas['SummaryMeeting']
/** Where one of its lines comes from. */
export type SummarySource = Schemas['SummarySource']

/** How often it is read while one is being written. */
const WRITING_POLL_MS = 2_000
/** The longest wait between two reads that fail. */
const SLOWEST_MS = 30_000

/** One week's summary, by the day the page asks with (its Monday). */
export function weekSummaryKey(week: string) {
  return [...weekSummariesKey(), week] as const
}

/**
 * Every 2 seconds while it is being written (slower as reads fail), every 3 while a pre-read in it
 * is being drafted, else once a minute: a meeting that ends gets another button.
 */
export function summaryPollMs(summary: MyWeekSummary | undefined, failures = 0): number {
  if (summary?.state === 'writing') {
    return Math.min(WRITING_POLL_MS * 2 ** Math.max(0, failures), SLOWEST_MS)
  }
  const drafting = summary?.meetings.some((one) => one.meeting.pre_read?.status === 'drafting')
  return drafting ? DRAFTING_POLL_MS : STEPS_POLL_MS
}

export function weekSummaryQueryOptions(week: string) {
  return queryOptions({
    queryKey: weekSummaryKey(week),
    queryFn: async ({ signal }): Promise<MyWeekSummary> =>
      unwrap(
        await api.GET('/companies/week-summary', {
          params: { query: { week_start: week } },
          signal,
        }),
      ),
  })
}

/** Reads it before the press, so the panel opens with it. */
export function warmWeekSummary(client: QueryClient, week: string): void {
  void client.prefetchQuery(weekSummaryQueryOptions(week))
}

export function useWeekSummary(week: string | null) {
  return useQuery({
    ...weekSummaryQueryOptions(week ?? ''),
    enabled: week !== null,
    refetchInterval: (query) => summaryPollMs(query.state.data, query.state.fetchFailureCount),
    // Opened again, from "Week's summary ready": what was kept still says it is being written.
    staleTime: ({ state }) => (state.data?.state === 'writing' ? 0 : FRESH_MS),
  })
}

/**
 * "Write it again": starts one and answers at once with the state `writing` (one already being
 * written is the answer too), or the `ApiProblem` (409 `week_summary_limit`, `ai_off` and the
 * rest). After a refusal the summary is read again: it says why itself.
 */
export function useWriteSummary(week: string) {
  const client = useQueryClient()
  const queryKey = weekSummaryKey(week)
  return useMutation<MyWeekSummary, ApiProblem, undefined>({
    mutationKey: [...queryKey, 'write'],
    mutationFn: async () => {
      await client.cancelQueries({ queryKey })
      return unwrap(
        await api.POST('/companies/week-summary', { params: { query: { week_start: week } } }),
      )
    },
    onSuccess: (summary) => {
      client.setQueryData(queryKey, summary)
    },
    onError: () => {
      void client.invalidateQueries({ queryKey })
    },
  })
}
