/**
 * The Jobs list keeps its state in the address (PLAN-V35 T4-3), under the names the list route
 * itself uses: `stage` (once for each stage), `manager_id`, `unassigned`, `late`, `over_budget`,
 * `open`, `variations_waiting`, `handover_from`, `handover_to`, `company_id`, `q`, `sort` and
 * `include_deleted`. So a link from Reporting ("Jobs on time" is `?open=true&late=false`) or from
 * Today opens the list with the same jobs, a copied link shows the same list, and Back works.
 *
 * - `job` is the job whose panel is open, and `add=1` opens "Add a job" (Ctrl+K's entry).
 * - `page` counts from 1 in the address. Defaults are left out of it.
 * - **A value that can't be read is ignored,** so a bad link still opens the page and the server
 *   is never asked something it would refuse: a stage it doesn't have, a day that isn't a day, an
 *   id of the wrong shape.
 * - **Deleted jobs** are asked for only by an Admin: for anyone else the server refuses, so
 *   `include_deleted` in their address is ignored.
 *
 * Pure code, tested without a page (`params.test.ts`).
 */
import type { JobListQuery, JobStage } from '@/api/hooks/ops'
import { JOBS_PATH } from '../names'
import { STAGE_ORDER } from './words'

export const PAGE_SIZE = 50

/** Matches the server's limit on the words searched (`q`, 100 characters). */
export const MAX_TEXT = 100

export type JobSort = NonNullable<JobListQuery['sort']>

export const SORTS: readonly JobSort[] = ['handover', 'newest', 'client', 'stage']

export interface JobsState {
  /** None picked: every stage. */
  stages: readonly JobStage[]
  /** A project manager's account id. */
  manager: string | null
  /** Only jobs with no project manager. Never with `manager`. */
  unassigned: boolean
  /** true: late. false: on time. null: both. */
  late: boolean | null
  overBudget: boolean | null
  /** true: not Done. false: Done only. null: both. */
  open: boolean | null
  variationsWaiting: boolean | null
  /** Days as `YYYY-MM-DD`: the handover day from here, to here. */
  handoverFrom: string | null
  handoverTo: string | null
  /** A HubSpot company's id: that client's jobs. */
  company: string | null
  q: string
  sort: JobSort
  /** Deleted jobs too. For an Admin. */
  deleted: boolean
  /** From 0. The address shows it from 1. */
  page: number
  /** The job whose panel is open. */
  job: string | null
  /** "Add a job" is open. */
  add: boolean
}

export const NO_STATE: JobsState = {
  stages: [],
  manager: null,
  unassigned: false,
  late: null,
  overBudget: null,
  open: null,
  variationsWaiting: null,
  handoverFrom: null,
  handoverTo: null,
  company: null,
  q: '',
  sort: 'handover',
  deleted: false,
  page: 0,
  job: null,
  add: false,
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HUBSPOT_ID = /^[A-Za-z0-9_-]{1,32}$/
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

function flag(value: string | null): boolean | null {
  return value === 'true' ? true : value === 'false' ? false : null
}

function uuid(value: string | null): string | null {
  return value !== null && UUID.test(value) ? value.toLowerCase() : null
}

/** A real calendar day, or null: "2026-02-31" is none. */
export function day(value: string | null): string | null {
  const match = value === null ? null : DAY.exec(value)
  if (!match || value === null) return null
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null
}

function page(value: string | null): number {
  const number = value !== null && /^\d{1,6}$/.test(value) ? Number(value) : 0
  return number > 0 ? number - 1 : 0
}

function stages(values: readonly string[]): JobStage[] {
  // In the stages' own order, each once, whatever order the address has them in.
  return STAGE_ORDER.filter((stage) => values.includes(stage))
}

export function readJobs(params: URLSearchParams): JobsState {
  const manager = uuid(params.get('manager_id'))
  const sort = params.get('sort')
  const company = params.get('company_id')
  return {
    stages: stages(params.getAll('stage')),
    manager,
    unassigned: manager === null && params.get('unassigned') === 'true',
    late: flag(params.get('late')),
    overBudget: flag(params.get('over_budget')),
    open: flag(params.get('open')),
    variationsWaiting: flag(params.get('variations_waiting')),
    handoverFrom: day(params.get('handover_from')),
    handoverTo: day(params.get('handover_to')),
    company: company !== null && HUBSPOT_ID.test(company) ? company : null,
    q: (params.get('q') ?? '').slice(0, MAX_TEXT),
    sort: SORTS.find((one) => one === sort) ?? 'handover',
    deleted: params.get('include_deleted') === 'true',
    page: page(params.get('page')),
    job: uuid(params.get('job')),
    add: params.get('add') === '1',
  }
}

export function writeJobs(state: JobsState): URLSearchParams {
  const params = new URLSearchParams()
  for (const stage of state.stages) params.append('stage', stage)
  if (state.manager) params.set('manager_id', state.manager)
  else if (state.unassigned) params.set('unassigned', 'true')
  if (state.open !== null) params.set('open', String(state.open))
  if (state.late !== null) params.set('late', String(state.late))
  if (state.overBudget !== null) params.set('over_budget', String(state.overBudget))
  if (state.variationsWaiting !== null) {
    params.set('variations_waiting', String(state.variationsWaiting))
  }
  if (state.handoverFrom) params.set('handover_from', state.handoverFrom)
  if (state.handoverTo) params.set('handover_to', state.handoverTo)
  if (state.company) params.set('company_id', state.company)
  if (state.q.trim() !== '') params.set('q', state.q)
  if (state.sort !== 'handover') params.set('sort', state.sort)
  if (state.deleted) params.set('include_deleted', 'true')
  if (state.page > 0) params.set('page', String(state.page + 1))
  if (state.job) params.set('job', state.job)
  if (state.add) params.set('add', '1')
  return params
}

/** True when the list shows less than every job: any filter or words. The order isn't one. */
export function isFiltered(state: JobsState): boolean {
  return (
    state.stages.length > 0 ||
    state.manager !== null ||
    state.unassigned ||
    state.late !== null ||
    state.overBudget !== null ||
    state.open !== null ||
    state.variationsWaiting !== null ||
    state.handoverFrom !== null ||
    state.handoverTo !== null ||
    state.company !== null ||
    state.q.trim() !== ''
  )
}

/** The state with every filter let go: the order, deleted jobs and the open job stay. */
export function cleared(state: JobsState): JobsState {
  return { ...NO_STATE, sort: state.sort, deleted: state.deleted, job: state.job }
}

/** The filters with no control of their own on the page: they show as a line, with a way out. */
export function hasExtras(state: JobsState): boolean {
  return (
    state.handoverFrom !== null ||
    state.handoverTo !== null ||
    state.company !== null ||
    state.overBudget === false ||
    state.variationsWaiting === false
  )
}

/** The state without the filters that have no control of their own. */
export function withoutExtras(state: JobsState): JobsState {
  return {
    ...state,
    handoverFrom: null,
    handoverTo: null,
    company: null,
    overBudget: state.overBudget === false ? null : state.overBudget,
    variationsWaiting: state.variationsWaiting === false ? null : state.variationsWaiting,
    page: 0,
  }
}

/** One page of the list, as the API takes it. `admin`: this person may ask for deleted jobs. */
export function listQuery(state: JobsState, admin: boolean): JobListQuery {
  const query: JobListQuery = { limit: PAGE_SIZE, offset: state.page * PAGE_SIZE }
  if (state.stages.length > 0) query.stage = [...state.stages]
  if (state.manager) query.manager_id = state.manager
  else if (state.unassigned) query.unassigned = true
  if (state.open !== null) query.open = state.open
  if (state.late !== null) query.late = state.late
  if (state.overBudget !== null) query.over_budget = state.overBudget
  if (state.variationsWaiting !== null) query.variations_waiting = state.variationsWaiting
  if (state.handoverFrom) query.handover_from = state.handoverFrom
  if (state.handoverTo) query.handover_to = state.handoverTo
  if (state.company) query.company_id = state.company
  if (state.q.trim() !== '') query.q = state.q.trim()
  if (state.sort !== 'handover') query.sort = state.sort
  if (state.deleted && admin) query.include_deleted = true
  return query
}

/** The Jobs list at a state: "/ops/jobs?late=true". */
export function jobsHref(state: Partial<JobsState> = {}): string {
  const search = writeJobs({ ...NO_STATE, ...state }).toString()
  return search ? `${JOBS_PATH}?${search}` : JOBS_PATH
}
