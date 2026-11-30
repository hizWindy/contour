/**
 * The Research tab's requests (PLAN-V29 T3-3), on T3-2's routes under `/companies/research`. Every
 * one needs the Research tick (`companies.research`), and a start is never a Viewer's: the server
 * says so, and the website mirrors it with `auth/can.ts`.
 *
 * - **The list** (`GET /reports`): newest first, everyone's, mine or my team's, searchable by
 *   company or domain, a page at a time. `empty_reason` says why Mine or My team picks nothing.
 * - **What we already have** on one company (`GET /current`): its current report, a research of it
 *   going now, and the one question with its cost. Free, with no Claude request.
 * - **One report** (`GET /reports/{id}`), with its body once done. A missing one is a full page.
 * - **A start** (`POST /reports`), with an Idempotency-Key, so a double press starts one. While a
 *   research of the same company is going, the server gives that one back (`started` false).
 *
 * The findings as they arrive are a stream, not a query: `apps/research/use-findings.ts`.
 *
 * The keys sit here and not in `query.ts`: only the Research pages and their Home card use them.
 * This file is small, and the Home card brings it into the first visit.
 */
import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query'
import { api, isMissing, unwrap } from '../client'
import type { QueryOf, ResearchStarted, ResearchStartIn } from '../types'

/** What the list asks for: every value sent, so each list has one cache entry. */
export type ReportsQuery = NonNullable<QueryOf<'list_reports'>>

/** The company the box asks about: a name, plus a city, a website or a HubSpot id if known. */
export type CurrentAsk = NonNullable<QueryOf<'read_current'>>

export const researchKeys = {
  all: ['research'] as const,
  lists: () => ['research', 'list'] as const,
  list: (query: ReportsQuery) => ['research', 'list', query] as const,
  currents: () => ['research', 'current'] as const,
  current: (ask: CurrentAsk) => ['research', 'current', ask] as const,
  report: (id: string) => ['research', 'report', id] as const,
}

/** A page of reports, newest first. */
export function reportsQueryOptions(query: ReportsQuery) {
  return queryOptions({
    queryKey: researchKeys.list(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/companies/research/reports', { params: { query }, signal })),
  })
}

/** A page of reports. The rows on screen stay while the next page or filter loads. */
export function useReports(query: ReportsQuery) {
  return useQuery({ ...reportsQueryOptions(query), placeholderData: keepPreviousData })
}

/** What we already have on one company, and the question a new research asks. Free. */
export function currentReportQueryOptions(ask: CurrentAsk) {
  return queryOptions({
    queryKey: researchKeys.current(ask),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/companies/research/current', { params: { query: ask }, signal })),
  })
}

/**
 * `null` asks for nothing (no name yet). The last answer stays while the next one loads, marked
 * as a placeholder, so the box never jumps: it is dimmed then, and it starts nothing.
 */
export function useCurrentReport(ask: CurrentAsk | null) {
  return useQuery({
    ...currentReportQueryOptions(ask ?? {}),
    enabled: ask !== null,
    placeholderData: keepPreviousData,
  })
}

/** One report, with its body once done. */
export function reportQueryOptions(reportId: string) {
  return queryOptions({
    queryKey: researchKeys.report(reportId),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/companies/research/reports/{report_id}', {
          params: { path: { report_id: reportId } },
          signal,
        }),
      ),
  })
}

/** One report. A report that isn't there (404) shows the full Not found page. */
export function useReport(reportId: string) {
  return useQuery({
    ...reportQueryOptions(reportId),
    enabled: reportId !== '',
    throwOnError: isMissing,
  })
}

/**
 * Starts a research of one company, with the box's key, so a double press starts one. Answers its
 * report at once (`running`), or the one already going for the company, or the `ApiProblem` (403,
 * 404, 409, 422, 503).
 */
export async function startResearch(body: ResearchStartIn, key: string): Promise<ResearchStarted> {
  return unwrap(
    await api.POST('/companies/research/reports', {
      body,
      params: { header: { 'idempotency-key': key } },
    }),
  )
}
