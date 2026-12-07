/**
 * Ops (PLAN-V35 Part 4): the Jobs list, one job, and every change to a job. A file of its own, out
 * of `./index`, which is in the first visit: only the Ops page, its late prefetch and the parts of
 * other tabs that show a job load it.
 *
 * - **Free reads** of our own tables: the stages, who can be a project manager, the list, the
 *   "This week" box, one job, and the quiet lines a deal's page and a company's page show.
 * - **Every change to a job that is there sends the job's `version`** as this page read it: its
 *   facts, its stage, a variation added, changed or decided (in the body), and a delete (in the
 *   address, `?version=`). The server refuses a change made from an older copy (409
 *   `job_changed`), so two people never undo each other. Only a restore sends none: nothing else
 *   can change a deleted job, and the server gives back a job that is live already as it is.
 * - **Every change answers the whole job as it stands,** so its panel shows it at once, and the
 *   lists and the box are read again. A change that can clear one of Today's items (a move to
 *   Done, a variation decided, a new project manager, a delete) asks Today again too.
 */
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import type { QueryOf, Schemas } from '../types'
import { todayItemsChanged } from './assistant'

export type Job = Schemas['JobOut']
export type JobRow = Schemas['JobRow']
export type JobsPage = Schemas['JobsOut']
export type JobStage = JobRow['stage']
export type JobStageOut = Schemas['JobStageOut']
export type JobPerson = Schemas['JobPersonOut']
export type JobClient = Schemas['JobClientOut']
export type JobVariation = Schemas['VariationOut']
export type JobChange = Schemas['JobChangeOut']
export type JobIn = Schemas['JobIn']
export type JobEdit = Schemas['JobEdit']
export type JobStageIn = Schemas['JobStageIn']
export type VariationIn = Schemas['VariationIn']
export type VariationEdit = Schemas['VariationEdit']
export type VariationDecision = Schemas['VariationDecisionIn']
export type ThisWeek = Schemas['ThisWeekOut']
export type WeekJob = Schemas['WeekJob']
export type WeekVariation = Schemas['WeekVariation']
export type FromDeal = Schemas['FromDealOut']
export type JobCsvPreview = Schemas['JobCsvPreviewOut']
export type JobCsvLoad = Schemas['JobCsvLoadOut']
export type JobCsvRow = Schemas['JobCsvRow']
export type JobLines = Schemas['JobLinesOut']
export type JobLine = Schemas['JobLineOut']
export type JobListQuery = NonNullable<QueryOf<'list_jobs'>>

/** Every Ops query starts with `ops`, so one call reads them all again. */
export const opsKeys = {
  all: ['ops'] as const,
  stages: () => ['ops', 'stages'] as const,
  managers: () => ['ops', 'managers'] as const,
  clients: (word: string) => ['ops', 'clients', word] as const,
  lists: () => ['ops', 'jobs', 'list'] as const,
  list: (query: JobListQuery) => ['ops', 'jobs', 'list', query] as const,
  week: () => ['ops', 'jobs', 'week'] as const,
  job: (jobId: string) => ['ops', 'jobs', 'one', jobId] as const,
  /** A deal's job and a company's jobs, on the other tabs' pages. */
  lines: () => ['ops', 'lines'] as const,
  dealLines: (dealId: string) => ['ops', 'lines', 'deal', dealId] as const,
  companyLines: (companyId: string) => ['ops', 'lines', 'company', companyId] as const,
}

/** The stages never change while the page is open: fixed by the server's code. */
const FIXED = { staleTime: 10 * 60_000 }

export function jobStagesQueryOptions() {
  return queryOptions({
    queryKey: opsKeys.stages(),
    queryFn: async ({ signal }) => unwrap(await api.GET('/ops/stages', { signal })).stages,
    ...FIXED,
  })
}

export function useJobStages() {
  return useQuery(jobStagesQueryOptions())
}

export function jobManagersQueryOptions() {
  return queryOptions({
    queryKey: opsKeys.managers(),
    queryFn: async ({ signal }) => unwrap(await api.GET('/ops/managers', { signal })).people,
    staleTime: 60_000,
  })
}

export function useJobManagers() {
  return useQuery(jobManagersQueryOptions())
}

/** The HubSpot companies whose name holds the word (at most 20). An empty word asks nothing. */
export function useJobClients(word: string) {
  const q = word.trim()
  return useQuery({
    queryKey: opsKeys.clients(q),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/ops/clients', { params: { query: { q } }, signal })).clients,
    enabled: q !== '',
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
}

export function jobsQueryOptions(query: JobListQuery) {
  return queryOptions({
    queryKey: opsKeys.list(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/ops/jobs', { params: { query }, signal })),
  })
}

/** The page on screen stays while the next one loads (a filter, an order, a page). */
export function useJobs(query: JobListQuery) {
  return useQuery({ ...jobsQueryOptions(query), placeholderData: keepPreviousData })
}

export function thisWeekQueryOptions() {
  return queryOptions({
    queryKey: opsKeys.week(),
    queryFn: async ({ signal }) => unwrap(await api.GET('/ops/jobs/this-week', { signal })),
  })
}

export function useThisWeek(enabled = true) {
  return useQuery({ ...thisWeekQueryOptions(), enabled })
}

export function jobQueryOptions(jobId: string) {
  return queryOptions({
    queryKey: opsKeys.job(jobId),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/ops/jobs/{job_id}', { params: { path: { job_id: jobId } }, signal })),
  })
}

export function useJob(jobId: string | null) {
  return useQuery({ ...jobQueryOptions(jobId ?? ''), enabled: jobId !== null })
}

/** A deal's job, for its page. Without the Ops tick the server answers no jobs, never an error. */
export function useDealJobs(dealId: string, enabled = true) {
  return useQuery({
    queryKey: opsKeys.dealLines(dealId),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/client-jobs/by-deal/{deal_id}', {
          params: { path: { deal_id: dealId } },
          signal,
        }),
      ),
    enabled: enabled && dealId !== '',
    staleTime: 60_000,
  })
}

/** A company's jobs, for its page: the same quiet answer. */
export function useCompanyJobs(companyId: string, enabled = true) {
  return useQuery({
    queryKey: opsKeys.companyLines(companyId),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/client-jobs/by-company/{company_id}', {
          params: { path: { company_id: companyId } },
          signal,
        }),
      ),
    enabled: enabled && companyId !== '',
    staleTime: 60_000,
  })
}

/**
 * A job changed: its own copy is the server's answer, and every list, the box and the other tabs'
 * lines are read again. Today's items too, since a job's stage, manager and variations make them.
 */
export function jobChanged(client: QueryClient, job: Job): void {
  client.setQueryData(opsKeys.job(job.id), job)
  void client.invalidateQueries({ queryKey: opsKeys.lists() })
  void client.invalidateQueries({ queryKey: opsKeys.week() })
  void client.invalidateQueries({ queryKey: opsKeys.lines() })
  todayItemsChanged(client)
}

/** Jobs were added or loaded: the lists and the box are read again. */
export function jobsChanged(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: opsKeys.lists() })
  void client.invalidateQueries({ queryKey: opsKeys.week() })
  void client.invalidateQueries({ queryKey: opsKeys.lines() })
  todayItemsChanged(client)
}

/** The newest copy of a job, after the server said ours was old (409 `job_changed`). */
export async function readJobAgain(client: QueryClient, jobId: string): Promise<void> {
  await client.invalidateQueries({ queryKey: opsKeys.job(jobId) })
  void client.invalidateQueries({ queryKey: opsKeys.lists() })
  void client.invalidateQueries({ queryKey: opsKeys.week() })
}

/** True for the server's "someone else changed this job" (409 `job_changed`). */
export function isJobChanged(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'code' in error && error.code === 'job_changed'
  )
}

export function useAddJob() {
  const client = useQueryClient()
  return useMutation<Job, ApiProblem, JobIn>({
    mutationFn: async (body) => unwrap(await api.POST('/ops/jobs', { body })),
    onSuccess: (job) => {
      client.setQueryData(opsKeys.job(job.id), job)
      jobsChanged(client)
    },
  })
}

export function useEditJob(jobId: string) {
  const client = useQueryClient()
  return useMutation<Job, ApiProblem, JobEdit>({
    mutationFn: async (body) =>
      unwrap(await api.PATCH('/ops/jobs/{job_id}', { params: { path: { job_id: jobId } }, body })),
    onSuccess: (job) => {
      jobChanged(client, job)
    },
  })
}

export function useMoveJobStage(jobId: string) {
  const client = useQueryClient()
  return useMutation<Job, ApiProblem, JobStageIn>({
    mutationFn: async (body) =>
      unwrap(
        await api.POST('/ops/jobs/{job_id}/stage', { params: { path: { job_id: jobId } }, body }),
      ),
    onSuccess: (job) => {
      jobChanged(client, job)
    },
  })
}

/** What a job was before a stage move, for its Undo. */
export type BeforeMove = Pick<Job, 'stage' | 'percent_done' | 'handed_over_on'>

/**
 * Undoes a stage move: the job goes back to the stage it had, with the version the move answered.
 * A move to Done also set the work to 100% done, so that share goes back too. If someone changed
 * the job in between, the server refuses (409 `job_changed`), and nothing is undone.
 */
export async function moveJobBack(
  client: QueryClient,
  moved: Job,
  before: BeforeMove,
): Promise<Job> {
  const path = { job_id: moved.id }
  let job = unwrap(
    await api.POST('/ops/jobs/{job_id}/stage', {
      params: { path },
      body: {
        version: moved.version,
        stage: before.stage,
        // Only a Done job has a handed over day.
        ...(before.stage === 'done' && before.handed_over_on
          ? { handed_over_on: before.handed_over_on }
          : {}),
      },
    }),
  )
  if (job.percent_done !== before.percent_done) {
    job = unwrap(
      await api.PATCH('/ops/jobs/{job_id}', {
        params: { path },
        body: { version: job.version, percent_done: before.percent_done },
      }),
    )
  }
  jobChanged(client, job)
  return job
}

/** Deletes the job as this page read it: a job someone else changed since is not deleted. */
export function useDeleteJob() {
  const client = useQueryClient()
  return useMutation<Job, ApiProblem, Pick<Job, 'id' | 'version'>>({
    mutationFn: async ({ id, version }) =>
      unwrap(
        await api.DELETE('/ops/jobs/{job_id}', {
          params: { path: { job_id: id }, query: { version } },
        }),
      ),
    onSuccess: (job) => {
      jobChanged(client, job)
    },
  })
}

/** Brings a deleted job back. It sends no version: nothing else can change a deleted job. */
export function useRestoreJob() {
  const client = useQueryClient()
  return useMutation<Job, ApiProblem, string>({
    mutationFn: async (jobId) =>
      unwrap(await api.POST('/ops/jobs/{job_id}/restore', { params: { path: { job_id: jobId } } })),
    onSuccess: (job) => {
      jobChanged(client, job)
    },
  })
}

export function useAddVariation(jobId: string) {
  const client = useQueryClient()
  return useMutation<Job, ApiProblem, VariationIn>({
    mutationFn: async (body) =>
      unwrap(
        await api.POST('/ops/jobs/{job_id}/variations', {
          params: { path: { job_id: jobId } },
          body,
        }),
      ),
    onSuccess: (job) => {
      jobChanged(client, job)
    },
  })
}

export function useEditVariation(jobId: string) {
  const client = useQueryClient()
  return useMutation<Job, ApiProblem, { variationId: string; body: VariationEdit }>({
    mutationFn: async ({ variationId, body }) =>
      unwrap(
        await api.PATCH('/ops/jobs/{job_id}/variations/{variation_id}', {
          params: { path: { job_id: jobId, variation_id: variationId } },
          body,
        }),
      ),
    onSuccess: (job) => {
      jobChanged(client, job)
    },
  })
}

export function useDecideVariation(jobId: string) {
  const client = useQueryClient()
  return useMutation<Job, ApiProblem, { variationId: string; body: VariationDecision }>({
    mutationFn: async ({ variationId, body }) =>
      unwrap(
        await api.POST('/ops/jobs/{job_id}/variations/{variation_id}/decide', {
          params: { path: { job_id: jobId, variation_id: variationId } },
          body,
        }),
      ),
    onSuccess: (job) => {
      jobChanged(client, job)
    },
  })
}

/**
 * Sales' "Hand over to Ops": the won deal's job, found or made. `made` is false when the deal had
 * its job already, so a second click never makes a second one.
 */
export function useJobFromDeal() {
  const client = useQueryClient()
  return useMutation<FromDeal, ApiProblem, string>({
    mutationFn: async (dealId) =>
      unwrap(
        await api.POST('/ops/jobs/from-deal/{deal_id}', { params: { path: { deal_id: dealId } } }),
      ),
    onSuccess: ({ job, made }) => {
      client.setQueryData(opsKeys.job(job.id), job)
      if (made) jobsChanged(client)
    },
  })
}

/** Which column of the file is which: `{ client: "Customer", site: "Address" }`. */
export type CsvColumns = Record<string, string>

/** The form a file goes in, with the columns picked, if any. Exported so a test can read it. */
export function jobCsvForm(file: File, columns: CsvColumns | null): FormData {
  const form = new FormData()
  form.append('file', file, file.name)
  if (columns !== null) form.append('columns', JSON.stringify(columns))
  return form
}

interface CsvAsk {
  file: File
  columns: CsvColumns | null
}

/** What the old tool's file would load. Nothing is saved. */
export function usePreviewJobCsv() {
  return useMutation<JobCsvPreview, ApiProblem, CsvAsk>({
    mutationFn: async ({ file, columns }) =>
      unwrap(
        await api.POST('/ops/jobs/csv/preview', {
          // The typed body names the file; the real form carries it (as the HubSpot export does).
          body: { file: file.name },
          bodySerializer: () => jobCsvForm(file, columns),
        }),
      ),
  })
}

/** Loads the file's rows as jobs. The same file twice loads nothing twice. */
export function useLoadJobCsv() {
  const client = useQueryClient()
  return useMutation<JobCsvLoad, ApiProblem, CsvAsk>({
    mutationFn: async ({ file, columns }) =>
      unwrap(
        await api.POST('/ops/jobs/csv/load', {
          body: { file: file.name },
          bodySerializer: () => jobCsvForm(file, columns),
        }),
      ),
    onSuccess: () => {
      jobsChanged(client)
    },
  })
}
