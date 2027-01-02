/**
 * The weekly report (PLAN-V35 T5-2, choice 33): a person's own weeks, one report while AI drafts
 * it, its edits, "Draft it now" and "Send my report", and everyone's weeks for Reporting's BD
 * pipeline. A file of its own, out of `./index`, which is in the first visit: only the weekly
 * report's page and Reporting's part load it.
 *
 * - **Free reads.** Every read is of saved rows: no Claude and no HubSpot. Only "Draft it now"
 *   asks Claude, once, on the server, inside the helper's switch and limits.
 * - **One copy of a report.** The list holds each report. One that changes (a draft that starts or
 *   ends, an edit, a send) is put back into every list in the cache (`putReport`), so the page
 *   never shows two versions of it.
 * - **While AI drafts,** the page reads that one report every 2 seconds (`useDraftingReport`), as
 *   the API's own words say. While AI writes the team's summary (PLAN-V41 T3-7), Reporting reads
 *   the team's weeks again every 5 seconds. Nothing polls otherwise.
 * - **A week in numbers** (`useWeekNumbers`, PLAN-V41 T3-2): code's numbers for the week on screen,
 *   also with no report yet, and how three of them stand against the week before.
 * - **AI may write in a report while its page is open** (PLAN-V41 T3-6: a few lines each weekday).
 *   So a save and a send say what the page showed. A line AI added since waits beside its box
 *   instead of being lost under the save, and a report is never sent with a line nobody has seen:
 *   the server refuses, and the page reads the report again.
 * - **So may another tab, or a phone** (PLAN-V41 T3-9). My weeks are read again when the window gets
 *   the focus back, and a send says when the words it showed were last changed. A read and a save
 *   can cross: an older copy of a report never takes a newer one's place (`newest`).
 * - **After Send,** Today's item goes: Today and Home ask again (`todayItemsChanged`), and
 *   Reporting's past weeks do too.
 */
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { useEffect } from 'react'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { Schemas } from '../types'
import { todayItemsChanged } from './assistant'

export type WeeklyReport = Schemas['WeeklyReportOut']
export type WeeklyReports = Schemas['WeeklyReportsOut']
export type WeeklyAnswer = Schemas['WeeklyAnswerOut']
export type WeeklyAnswerKey = WeeklyAnswer['key']
export type WeekNumbers = Schemas['WeekNumbersOut']
export type WeekNumbersNow = Schemas['WeekNumbersNowOut']
export type WeekChange = Schemas['WeekChangeOut']
export type TeamWeeks = Schemas['TeamWeeksOut']
export type TeamWeek = Schemas['TeamWeekOut']
export type TeamReport = Schemas['TeamReportOut']
export type TeamChange = Schemas['TeamChangeOut']
export type TeamSummary = Schemas['TeamSummaryOut']

/** How many weeks the page asks for at first, and each "Show earlier weeks" adds. */
export const WEEKS_PAGE = 10
/** The most the server gives at once: a year of weeks. */
export const WEEKS_MOST = 52
/** How often the page reads a report while AI drafts it. */
export const DRAFT_POLL_MS = 2_000
/** How often Reporting reads the team's weeks while AI writes one of their summaries. */
export const SUMMARY_POLL_MS = 5_000

/** Every read of weekly reports, mine and the team's. */
export function weeklyReportsKey() {
  return [...queryKeys.companies.all, 'weekly-reports'] as const
}

function mineKey() {
  return [...weeklyReportsKey(), 'mine'] as const
}

function teamKey() {
  return [...weeklyReportsKey(), 'team'] as const
}

/**
 * The newer of two copies of a report. `edited_at` only goes forward, so the copy with the earlier
 * one was read before the other. The one that came last, when they are as old.
 */
function newest(had: WeeklyReport | undefined, came: WeeklyReport): WeeklyReport {
  const at = (report: WeeklyReport): number => Date.parse(report.edited_at ?? '') || 0
  return had !== undefined && at(had) > at(came) ? had : came
}

/** My own weekly reports, this week first: the newest `limit` weeks. */
export function weeklyReportsQueryOptions(limit: number = WEEKS_PAGE) {
  return queryOptions({
    queryKey: [...mineKey(), limit] as const,
    queryFn: async ({ client, signal }): Promise<WeeklyReports> => {
      const list = unwrap(
        await api.GET('/companies/weekly-reports', { params: { query: { limit } }, signal }),
      )
      // A save may have been answered while this read was on its way.
      const held = client
        .getQueriesData<WeeklyReports>({ queryKey: mineKey() })
        .flatMap(([, mine]) => mine?.reports ?? [])
      return {
        ...list,
        reports: list.reports.map((report) =>
          held.filter((one) => one.id === report.id).reduce((a, b) => newest(b, a), report),
        ),
      }
    },
  })
}

/**
 * My weeks. The list stays on screen while more weeks are read. It is read again each time the
 * window gets the focus back: a report may have changed in another tab or on a phone.
 */
export function useWeeklyReports(limit: number = WEEKS_PAGE, enabled = true) {
  const list = useQuery({
    ...weeklyReportsQueryOptions(limit),
    enabled,
    placeholderData: keepPreviousData,
    // The app asks nothing again on focus by itself (`createQueryClient`); this read does.
    refetchOnWindowFocus: 'always',
  })
  // TanStack Query only follows the tab coming into view. A switch back from another window, with
  // the tab in view all along, is heard here (as in `useRunning`).
  const { refetch } = list
  useEffect(() => {
    if (!enabled) return undefined
    const again = (): void => {
      void refetch({ cancelRefetch: false })
    }
    window.addEventListener('focus', again)
    return () => {
      window.removeEventListener('focus', again)
    }
  }, [refetch, enabled])
  return list
}

/** One of my weeks in numbers, by its Monday, and against the week before. */
export function weekNumbersQueryOptions(weekStart: string) {
  return queryOptions({
    queryKey: [...weeklyReportsKey(), 'numbers', weekStart] as const,
    queryFn: async ({ signal }): Promise<WeekNumbersNow> =>
      unwrap(
        await api.GET('/companies/weekly-reports/numbers', {
          params: { query: { week_start: weekStart } },
          signal,
        }),
      ),
  })
}

export function useWeekNumbers(weekStart: string) {
  return useQuery(weekNumbersQueryOptions(weekStart))
}

/**
 * Puts a report, as the server just gave it, into every list of mine in the cache: in place of
 * its older copy, or at its week's place (the newest week first) when the list didn't have it. Two
 * boxes may save at once, and their answers come in any order: the newest one stays.
 */
export function putReport(client: QueryClient, report: WeeklyReport): void {
  client.setQueriesData<WeeklyReports>({ queryKey: mineKey() }, (list) => {
    if (!list) return list
    const had = list.reports.some((one) => one.id === report.id)
    const reports = had
      ? list.reports.map((one) => (one.id === report.id ? newest(one, report) : one))
      : [...list.reports, report].sort((a, b) => b.week_start.localeCompare(a.week_start))
    return { ...list, reports, total: had ? list.total : list.total + 1 }
  })
}

/** Asks for my weeks again, quietly: the server's own answer on what can be drafted now. */
function readMineAgain(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: mineKey() })
}

/**
 * One report, read every 2 seconds while AI drafts it. Each answer goes into the lists. When the
 * draft ends, Today and Home ask again: a report ready to check may be an item there.
 */
export function useDraftingReport(report: WeeklyReport | null) {
  const client = useQueryClient()
  const id = report?.id ?? ''
  return useQuery({
    queryKey: [...weeklyReportsKey(), 'one', id] as const,
    queryFn: async ({ signal }): Promise<WeeklyReport> => {
      const now = unwrap(
        await api.GET('/companies/weekly-reports/{report_id}', {
          params: { path: { report_id: id } },
          signal,
        }),
      )
      putReport(client, now)
      if (now.status !== 'drafting') {
        void readMineAgain(client)
        todayItemsChanged(client)
      }
      return now
    },
    enabled: report !== null && report.status === 'drafting',
    // Never from the cache: a draft that started again must be read again.
    gcTime: 0,
    staleTime: 0,
    // `enabled` stops it: the list's own copy says when the draft has ended.
    refetchInterval: DRAFT_POLL_MS,
  })
}

/**
 * "Draft it now": this week's draft, or last week's with its Monday. The server answers at once
 * with the report as `drafting`, or as it is when there is nothing to draft.
 */
export function useDraftWeeklyReport() {
  const client = useQueryClient()
  return useMutation<WeeklyReport, ApiProblem, { weekStart: string }>({
    mutationFn: async ({ weekStart }) =>
      unwrap(
        await api.POST('/companies/weekly-reports/draft', { body: { week_start: weekStart } }),
      ),
    onSuccess: (report) => {
      putReport(client, report)
      void readMineAgain(client)
    },
    onError: () => {
      // The server said no (not on the list, or the week is too old): show what it has.
      void readMineAgain(client)
    },
  })
}

/** One answer to save: its new words, and the ones the page showed before the person changed them. */
export interface WeeklyEdit {
  key: WeeklyAnswerKey
  text: string
  basedOn: string
}

/** Saves the answer given; one left out stays as it is. */
export function useEditWeeklyReport(reportId: string) {
  const client = useQueryClient()
  return useMutation<WeeklyReport, ApiProblem, WeeklyEdit>({
    mutationFn: async ({ key, text, basedOn }) =>
      unwrap(
        await api.PATCH('/companies/weekly-reports/{report_id}', {
          params: { path: { report_id: reportId } },
          body: { answers: [{ key, text, based_on: basedOn }] },
        }),
      ),
    onSuccess: (report) => {
      putReport(client, report)
    },
    onError: async (problem) => {
      if (problem.status !== 409) return
      // Sent, or being drafted, somewhere else: the page shows the report as it is now. The save
      // has failed once that is drawn, one turn after it is read, so the box never asks to try
      // again on its way out.
      await readMineAgain(client)
      await new Promise((drawn) => {
        window.setTimeout(drawn)
      })
    },
  })
}

/** A send, with what the person was looking at. */
export interface WeeklySend {
  reportId: string
  /** When AI had last written in it: its `ai_at`, null and all. */
  aiAt: string | null
  /** When its words were last changed: its `edited_at`, null and all (`editedAtToSend`). */
  editedAt: string | null
}

/**
 * "Send my report". Sent once: a second answer is the same sent report. One that AI, another tab
 * or a phone wrote in since isn't sent: 409, and the page reads it again.
 */
export function useSendWeeklyReport() {
  const client = useQueryClient()
  return useMutation<WeeklyReport, ApiProblem, WeeklySend>({
    mutationFn: async ({ reportId, aiAt, editedAt }) =>
      unwrap(
        await api.POST('/companies/weekly-reports/{report_id}/send', {
          params: { path: { report_id: reportId } },
          body: { ai_at: aiAt, edited_at: editedAt },
        }),
      ),
    onSuccess: (report) => {
      putReport(client, report)
      void readMineAgain(client)
      // Today's "Check and send your weekly report" goes, on Today and on Home.
      todayItemsChanged(client)
      void client.invalidateQueries({ queryKey: teamKey() })
    },
    onError: (problem) => {
      if (problem.status === 409) void readMineAgain(client)
    },
  })
}

/** How many weeks Reporting shows at first, and each "Show earlier weeks" adds. */
export const TEAM_WEEKS_PAGE = 4
/** The most the server gives at once: half a year of weeks. */
export const TEAM_WEEKS_MOST = 26

/** Everyone's weekly reports by week, the newest week first (the BD pipeline tick). */
export function teamWeeksQueryOptions(limit: number = TEAM_WEEKS_PAGE) {
  return queryOptions({
    queryKey: [...teamKey(), limit] as const,
    queryFn: async ({ signal }): Promise<TeamWeeks> =>
      unwrap(
        await api.GET('/dashboards/bd/weekly-reports', { params: { query: { limit } }, signal }),
      ),
  })
}

export function useTeamWeeks(limit: number = TEAM_WEEKS_PAGE) {
  return useQuery({
    ...teamWeeksQueryOptions(limit),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) =>
      state.data?.weeks.some((week) => week.summary?.writing) ? SUMMARY_POLL_MS : false,
  })
}
