/**
 * A fake backend for the Ops tests (PLAN-V35 T4-3). It answers as the Ops routes do
 * (`apps/ops/api_jobs.py`), keeps the jobs between requests (a stage that moves, a variation
 * decided, a job deleted), and records every request, so a test can check what was sent and how
 * often. The words it answers with are the backend's own. Made-up names only (`fixtures.ts`).
 *
 * It checks each change's `version` as the server does, and raises it by one when the change is
 * saved: an edit, a stage move and a variation added, changed or decided send it in the body, a
 * delete in the address (`?version=`). An old one is refused (409 `job_changed`); none at all is
 * a 422. Only a restore sends none.
 *
 *     const server = opsServer({ signIn: 'viewer' })
 *     ... sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/stage`) lists each move.
 */
import { vi } from 'vitest'
import type {
  Job,
  JobCsvLoad,
  JobCsvPreview,
  JobLine,
  JobLines,
  JobStage,
  JobsPage,
  JobVariation,
  ThisWeek,
} from '@/api/hooks/ops'
import { SAMPLE_USER } from '@/test/fake-auth'
import { CLIENTS, csvPreview, JOBS, MANAGERS, rowOf, STAGES, TODAY, variation } from './fixtures'

export const OPS_API = '/api/v1/ops'
export const JOBS_API = `${OPS_API}/jobs`

export interface Sent {
  method: string
  path: string
  search: URLSearchParams
  body: unknown
  /** A file load's form: whether it carries a file, and the columns sent with it. */
  form: { file: boolean; columns: unknown } | null
}

export interface Refusal {
  status: number
  code: string
  title: string
  detail: string
}

export const JOB_CHANGED: Refusal = {
  status: 409,
  code: 'job_changed',
  title: 'This job changed while you had it open',
  detail: 'Someone else saved a change to it. Open the job again to see it, then make your change.',
}

export const BAD_FILE: Refusal = {
  status: 422,
  code: 'csv_unreadable',
  title: "This file can't be read",
  detail: 'Save the jobs as a CSV file (comma separated), then load that.',
}

const SERVER_ERROR: Refusal = {
  status: 500,
  code: 'server_error',
  title: 'Something went wrong on our side',
  detail: 'Try again in a minute.',
}

export interface OpsServer {
  sent: Sent[]
  /**
   * Sign-in off (everything open, as an Admin), an Admin, a staff member with the Ops tick, a
   * Viewer with it, or a staff member without it.
   */
  signIn: 'off' | 'admin' | 'staff' | 'viewer' | 'no_tick'
  /** Every job, deleted ones too, as the server holds them. */
  jobs: Job[]
  /** The list fails with a 500 this many times, then answers. */
  failList: number
  /** The "This week" box fails with a 500. */
  failWeek: boolean
  /** The file's preview, or what the server refuses it with. */
  preview: JobCsvPreview | Refusal
  /** The next "Hand over to Ops" for these deals is refused. */
  refuseDeal: Refusal | null
  /** Holds the list's answer until `release`. */
  hold: boolean
  release: (() => void) | null
}

function problem({ status, code, title, detail }: Refusal, errors?: unknown[]): Response {
  return Response.json({ title, status, detail, code, errors }, { status })
}

function fieldProblem(field: string, message: string): Response {
  return problem(
    {
      status: 422,
      code: 'validation_error',
      title: "Some fields aren't right",
      detail: 'Fix the fields marked, then save again.',
    },
    [{ field: `body.${field}`, message }],
  )
}

/** A change with no `version`, or one that isn't a whole number from 1: the server's 422. */
function versionProblem(field: string): Response {
  return problem(
    {
      status: 422,
      code: 'validation_error',
      title: "Some fields aren't right",
      detail: 'Fix the fields marked, then save again.',
    },
    [{ field, message: 'Field required' }],
  )
}

const VIEWER_ONLY: Refusal = {
  status: 403,
  code: 'viewer_read_only',
  title: 'Viewers can only look',
  detail: 'Your role can read this page but not change it.',
}

const NOT_FOUND: Refusal = {
  status: 404,
  code: 'job_not_found',
  title: "We can't find that job",
  detail: 'It may have been deleted. Go back to the Jobs list.',
}

function me(server: OpsServer): Response {
  if (server.signIn === 'off') {
    return Response.json({ auth_required: false, user: null, session: null })
  }
  const role = server.signIn === 'admin' ? 'admin' : server.signIn === 'viewer' ? 'viewer' : 'staff'
  return Response.json({
    auth_required: true,
    user: {
      ...SAMPLE_USER,
      role,
      apps: server.signIn === 'no_tick' ? ['companies'] : ['ops'],
      features: server.signIn === 'no_tick' ? ['companies.companies'] : ['ops.jobs'],
    },
    session: null,
  })
}

function isAdmin(server: OpsServer): boolean {
  return server.signIn === 'off' || server.signIn === 'admin'
}

const LABELS: Record<JobStage, string> = Object.fromEntries(
  STAGES.map((stage) => [stage.key, stage.label]),
) as Record<JobStage, string>

/** The parts of a job the server works out, set again after a change. */
function settle(job: Job): Job {
  const waiting = job.variations.filter((one) => one.status === 'waiting')
  const approved = job.variations
    .filter((one) => one.status === 'approved')
    .reduce((sum, one) => sum + one.amount_cents, 0)
  // A budget of A$0 is no budget, as an empty one: nothing to hold the spend against.
  const against =
    job.budget_cents === null || job.budget_cents <= 0 ? null : job.budget_cents + approved
  const done = job.stage === 'done'
  const day = job.handed_over_on ?? job.expected_handover ?? job.agreed_handover
  const late = !done && day !== null && day < TODAY
  const daysLate = late ? Math.round((Date.parse(TODAY) - Date.parse(day)) / 86_400_000) : 0
  return {
    ...job,
    stage_label: LABELS[job.stage],
    handover_day: day,
    late,
    days_late: daysLate,
    on_time: !done && day !== null && !late,
    approved_variations_cents: approved,
    budget_with_variations_cents: against,
    over_budget: against !== null && job.spent_cents > against,
    variations_waiting: waiting.length,
    variations_waiting_cents: waiting.reduce((sum, one) => sum + one.amount_cents, 0),
  }
}

function flag(search: URLSearchParams, name: string): boolean | null {
  const value = search.get(name)
  return value === null ? null : value === 'true'
}

function listOf(server: OpsServer, search: URLSearchParams): Job[] {
  const stages = search.getAll('stage')
  const q = (search.get('q') ?? '').toLowerCase()
  const late = flag(search, 'late')
  const open = flag(search, 'open')
  const over = flag(search, 'over_budget')
  const waiting = flag(search, 'variations_waiting')
  const from = search.get('handover_from')
  const to = search.get('handover_to')
  const rows = server.jobs.filter(
    (job) =>
      (search.get('include_deleted') === 'true' || job.deleted_at === null) &&
      (stages.length === 0 || stages.includes(job.stage)) &&
      (search.get('manager_id') === null || job.manager?.id === search.get('manager_id')) &&
      (search.get('unassigned') !== 'true' || job.manager === null) &&
      (late === null || job.late === late) &&
      (open === null || (job.stage !== 'done') === open) &&
      (over === null || job.over_budget === over) &&
      (waiting === null || job.variations_waiting > 0 === waiting) &&
      (from === null || (job.handover_day !== null && job.handover_day >= from)) &&
      (to === null || (job.handover_day !== null && job.handover_day <= to)) &&
      (search.get('company_id') === null || job.hubspot_company_id === search.get('company_id')) &&
      (q === '' ||
        `${job.client_name} ${job.site_address} ${job.deal_name ?? ''}`.toLowerCase().includes(q)),
  )
  const sort = search.get('sort') ?? 'handover'
  if (sort === 'client') return rows.sort((a, b) => a.client_name.localeCompare(b.client_name))
  if (sort === 'newest') return rows.sort((a, b) => b.created_at.localeCompare(a.created_at))
  return rows
}

function listPage(server: OpsServer, search: URLSearchParams): JobsPage {
  const limit = Number(search.get('limit') ?? '50')
  const offset = Number(search.get('offset') ?? '0')
  const rows = listOf(server, search)
  return { items: rows.slice(offset, offset + limit).map(rowOf), total: rows.length, limit, offset }
}

function thisWeek(server: OpsServer): ThisWeek {
  const live = server.jobs.filter((job) => job.deleted_at === null)
  const last = '2026-12-13'
  const due = live.filter(
    (job) =>
      job.stage !== 'done' &&
      job.handover_day !== null &&
      job.handover_day >= TODAY &&
      job.handover_day <= last,
  )
  const late = live.filter((job) => job.late)
  const waiting = live.flatMap((job) =>
    job.variations
      .filter((one) => one.status === 'waiting')
      .map((one) => ({ job, variation: one })),
  )
  const weekJob = (job: Job, line: string) => ({
    id: job.id,
    client_name: job.client_name,
    site_address: job.site_address,
    stage: job.stage,
    stage_label: job.stage_label,
    manager: job.manager,
    handover_day: job.handover_day,
    days_late: job.days_late,
    line,
  })
  return {
    from_day: TODAY,
    to_day: last,
    handovers: due.slice(0, 5).map((job) => weekJob(job, `Thursday 10 Dec. ${job.stage_label}`)),
    handovers_total: due.length,
    late: late.slice(0, 5).map((job) => weekJob(job, `${String(job.days_late)} days late`)),
    late_total: late.length,
    variations: waiting.slice(0, 5).map(({ job, variation: one }) => ({
      id: one.id,
      job_id: job.id,
      client_name: job.client_name,
      description: one.description,
      amount_cents: one.amount_cents,
      sent_on: one.sent_on,
      days_waiting: one.days_waiting ?? 0,
      line: `Waiting ${String(one.days_waiting ?? 0)} days`,
    })),
    variations_total: waiting.length,
  }
}

function lineOf(job: Job): JobLine {
  return {
    id: job.id,
    client_name: job.client_name,
    site_address: job.site_address,
    stage: job.stage,
    stage_label: job.stage_label,
    done: job.stage === 'done',
    handover_day: job.handover_day,
    late: job.late,
    days_late: job.days_late,
    over_budget: job.over_budget,
    status_label: job.status_label,
    line: `${job.stage_label}. ${job.status_label}`,
    link: `/ops/jobs?job=${job.id}`,
  }
}

function linesOf(server: OpsServer, jobs: Job[]): JobLines {
  if (server.signIn === 'no_tick') return { jobs: [], total: 0, can_see: false }
  const live = jobs.filter((job) => job.deleted_at === null)
  return { jobs: live.map(lineOf), total: live.length, can_see: true }
}

let made = 0

function newId(prefix: string): string {
  made += 1
  return `${prefix}-0000-4000-8000-${String(100 + made).padStart(12, '0')}`
}

function put(server: OpsServer, job: Job): Job {
  const next = settle(job)
  server.jobs = server.jobs.map((one) => (one.id === next.id ? next : one))
  return next
}

type Body = Record<string, unknown>

async function respond(server: OpsServer, request: Request): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname
  const method = request.method
  const search = url.searchParams
  let body: unknown = null
  let form: Sent['form'] = null
  if (method !== 'GET') {
    if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
      const data = await request.clone().formData()
      const file = data.get('file')
      const columns = data.get('columns')
      form = {
        // The test's File and the form's aren't the same class here, so its name doesn't
        // survive: `jobCsvForm`'s own test checks the name.
        file: typeof file === 'object' && file !== null,
        columns: typeof columns === 'string' ? (JSON.parse(columns) as unknown) : null,
      }
    } else {
      const text = await request.clone().text()
      body = text ? (JSON.parse(text) as unknown) : null
    }
  }
  server.sent.push({ method, path, search, body, form })

  if (path === '/api/v1/auth/me') return me(server)
  if (path === '/api/v1/companies/assistant/today') return Response.json({})

  // What a deal's page and a company's page show: quiet without the tick.
  if (path.startsWith('/api/v1/client-jobs/by-deal/')) {
    const dealId = path.split('/').pop()
    return Response.json(
      linesOf(
        server,
        server.jobs.filter((job) => job.hubspot_deal_id === dealId),
      ),
    )
  }
  if (path.startsWith('/api/v1/client-jobs/by-company/')) {
    const companyId = path.split('/').pop()
    return Response.json(
      linesOf(
        server,
        server.jobs.filter((job) => job.hubspot_company_id === companyId),
      ),
    )
  }
  if (!path.startsWith(OPS_API)) {
    return problem({ status: 404, code: 'not_found', title: 'Not found', detail: 'Not here.' })
  }
  if (server.signIn === 'no_tick') {
    return problem({
      status: 403,
      code: 'feature_off',
      title: 'Not open to you',
      detail: "Your account doesn't have this page.",
    })
  }
  if (method !== 'GET' && server.signIn === 'viewer') return problem(VIEWER_ONLY)

  if (path === `${OPS_API}/stages`) return Response.json({ stages: STAGES })
  if (path === `${OPS_API}/managers`) return Response.json({ people: MANAGERS })
  if (path === `${OPS_API}/clients`) {
    const q = (search.get('q') ?? '').toLowerCase()
    return Response.json({
      clients: CLIENTS.filter((client) => client.name.toLowerCase().includes(q)),
    })
  }
  if (path === `${JOBS_API}/this-week`) {
    return server.failWeek ? problem(SERVER_ERROR) : Response.json(thisWeek(server))
  }
  if (path === JOBS_API && method === 'GET') {
    if (server.hold) {
      await new Promise<void>((resolve) => {
        server.release = resolve
      })
    }
    if (server.failList > 0) {
      server.failList -= 1
      return problem(SERVER_ERROR)
    }
    if (search.get('include_deleted') === 'true' && !isAdmin(server)) {
      return problem({
        status: 403,
        code: 'admin_only',
        title: 'Only an Admin can do this',
        detail: 'Ask an Admin to show deleted jobs.',
      })
    }
    return Response.json(listPage(server, search))
  }
  if (path === JOBS_API && method === 'POST') {
    const sent = body as Body
    const client =
      typeof sent.hubspot_company_id === 'string'
        ? CLIENTS.find((one) => one.hubspot_company_id === sent.hubspot_company_id)
        : undefined
    if (typeof sent.hubspot_company_id === 'string' && !client) {
      return fieldProblem(
        'hubspot_company_id',
        "We can't find that company. Pick it from the list again, or type the name.",
      )
    }
    const addedDone = sent.stage === 'done'
    const handover =
      (sent.expected_handover as string | null | undefined) ??
      (sent.agreed_handover as string | null | undefined) ??
      null
    const added = settle({
      ...JOBS[0],
      id: newId('70000000'),
      client_name: client?.name ?? String(sent.client_name),
      hubspot_company_id: client?.hubspot_company_id ?? null,
      hubspot_deal_id: null,
      deal_name: null,
      source: 'hand',
      site_address: typeof sent.site_address === 'string' ? sent.site_address : '',
      stage: (sent.stage as JobStage | undefined) ?? 'design_approvals',
      manager: MANAGERS.find((person) => person.id === sent.manager_id) ?? null,
      start_on: (sent.start_on as string | null | undefined) ?? null,
      agreed_handover: (sent.agreed_handover as string | null | undefined) ?? null,
      expected_handover: (sent.expected_handover as string | null | undefined) ?? null,
      // Added as Done: all the work done, handed over on its handover date (never after
      // today), or today with no date, as a move to Done makes a job.
      handed_over_on: addedDone ? (handover !== null && handover < TODAY ? handover : TODAY) : null,
      budget_cents: (sent.budget_cents as number | null | undefined) ?? null,
      spent_cents: Number(sent.spent_cents ?? 0),
      percent_done: addedDone ? 100 : Number(sent.percent_done ?? 0),
      note: typeof sent.note === 'string' ? sent.note : '',
      variations: [],
      history: [],
      version: 1,
      deleted_at: null,
    })
    server.jobs = [added, ...server.jobs]
    return Response.json(added, { status: 201 })
  }
  if (path === `${JOBS_API}/csv/preview` && method === 'POST') {
    if ('status' in server.preview) return problem(server.preview)
    const columns = form?.columns as Record<string, string> | null
    return Response.json(
      columns ? { ...server.preview, columns, remembered: false } : server.preview,
    )
  }
  if (path === `${JOBS_API}/csv/load` && method === 'POST') {
    if ('status' in server.preview) return problem(server.preview)
    const done: JobCsvLoad = {
      loaded: server.preview.ready,
      already_loaded: server.preview.already_loaded,
      problems: server.preview.problems,
      problems_total: server.preview.problems_total,
    }
    // The same file again loads nothing twice.
    server.preview = {
      ...server.preview,
      ready: 0,
      already_loaded: server.preview.already_loaded + done.loaded,
    }
    return Response.json(done)
  }
  if (path.startsWith(`${JOBS_API}/from-deal/`) && method === 'POST') {
    if (server.refuseDeal) return problem(server.refuseDeal)
    const dealId = path.split('/').pop() ?? ''
    const has = server.jobs.find((job) => job.hubspot_deal_id === dealId)
    if (has) return Response.json({ job: has, made: false })
    const added = settle({
      ...JOBS[2],
      id: newId('70000000'),
      client_name: 'Westwind Sample Ltd',
      hubspot_deal_id: dealId,
      deal_name: 'Westwind fit-out',
      source: 'deal',
      version: 1,
    })
    server.jobs = [added, ...server.jobs]
    return Response.json({ job: added, made: true })
  }

  const [jobId, part, variationId, last] = path.slice(JOBS_API.length + 1).split('/')
  const job = server.jobs.find((one) => one.id === jobId)
  if (!job || (job.deleted_at !== null && !isAdmin(server))) return problem(NOT_FOUND)
  const sent = (body ?? {}) as Body

  if (part === undefined && method === 'GET') return Response.json(job)
  if (part === undefined && method === 'PATCH') {
    if (sent.version !== job.version) return problem(JOB_CHANGED)
    if (
      typeof sent.agreed_handover === 'string' &&
      job.start_on !== null &&
      sent.agreed_handover < job.start_on
    ) {
      return fieldProblem('agreed_handover', "The agreed handover can't be before the start date.")
    }
    const changes: Partial<Job> = {}
    for (const [key, value] of Object.entries(sent)) {
      if (key === 'version') continue
      if (key === 'manager_id') {
        changes.manager = MANAGERS.find((person) => person.id === value) ?? null
      } else {
        Object.assign(changes, { [key]: value })
      }
    }
    return Response.json(put(server, { ...job, ...changes, version: job.version + 1 }))
  }
  if (part === 'restore' && method === 'POST') {
    if (!isAdmin(server)) {
      return problem({
        status: 403,
        code: 'admin_only',
        title: 'Only an Admin can do this',
        detail: 'Ask an Admin to restore the job.',
      })
    }
    // No version: nothing else can change a deleted job. A live one is given back as it is.
    if (job.deleted_at === null) return Response.json(job)
    return Response.json(put(server, { ...job, deleted_at: null, version: job.version + 1 }))
  }
  // Every other change is to a live job, and carries the version it was read at.
  if (job.deleted_at !== null) return problem(NOT_FOUND)
  if (part === undefined && method === 'DELETE') {
    const version = search.get('version')
    if (version === null || !/^[1-9]\d*$/.test(version)) {
      return versionProblem('query.version')
    }
    if (Number(version) !== job.version) return problem(JOB_CHANGED)
    return Response.json(
      put(server, { ...job, deleted_at: '2026-12-07T01:00:00Z', version: job.version + 1 }),
    )
  }
  if (part === 'variations') {
    if (typeof sent.version !== 'number') return versionProblem('body.version')
    if (sent.version !== job.version) return problem(JOB_CHANGED)
  }
  if (part === 'stage' && method === 'POST') {
    if (sent.version !== job.version) return problem(JOB_CHANGED)
    const stage = sent.stage as JobStage
    const day = (sent.handed_over_on as string | null | undefined) ?? null
    if (day !== null && day > TODAY) {
      return fieldProblem('handed_over_on', "This day can't be after today.")
    }
    const done = stage === 'done'
    return Response.json(
      put(server, {
        ...job,
        stage,
        handed_over_on: done ? (day ?? job.handed_over_on ?? TODAY) : null,
        percent_done: done ? 100 : job.percent_done,
        version: job.version + 1,
      }),
    )
  }
  if (part === 'variations' && variationId === undefined && method === 'POST') {
    const added: JobVariation = variation({
      id: newId('71000000'),
      job_id: job.id,
      description: String(sent.description),
      amount_cents: Number(sent.amount_cents),
      sent_on: (sent.sent_on as string | undefined) ?? TODAY,
      days_waiting: 0,
    })
    return Response.json(
      put(server, { ...job, variations: [...job.variations, added], version: job.version + 1 }),
      { status: 201 },
    )
  }
  const one = job.variations.find((item) => item.id === variationId)
  if (part === 'variations' && variationId !== undefined) {
    if (!one) {
      return problem({
        status: 404,
        code: 'variation_not_found',
        title: "We can't find that variation",
        detail: 'It may have been removed. Open the job again.',
      })
    }
    const swap = (next: JobVariation): Response =>
      Response.json(
        put(server, {
          ...job,
          variations: job.variations.map((item) => (item.id === next.id ? next : item)),
          version: job.version + 1,
        }),
      )
    if (last === undefined && method === 'PATCH') {
      // The version is the job's, not a fact of the variation.
      const changes = Object.fromEntries(Object.entries(sent).filter(([key]) => key !== 'version'))
      return swap({ ...one, ...changes })
    }
    if (last === 'decide' && method === 'POST') {
      const status = sent.status as JobVariation['status']
      return swap({
        ...one,
        status,
        status_label:
          status === 'approved' ? 'Approved' : status === 'declined' ? 'Declined' : 'Waiting',
        decided_on: status === 'waiting' ? null : TODAY,
        days_waiting: status === 'waiting' ? 14 : null,
      })
    }
  }
  return problem({ status: 404, code: 'not_found', title: 'Not found', detail: 'Not here.' })
}

/** Starts the fake backend: the four sample jobs, sign-in off. */
export function opsServer(changes: Partial<OpsServer> = {}): OpsServer {
  made = 0
  const server: OpsServer = {
    sent: [],
    signIn: 'off',
    jobs: JOBS.map(settle),
    failList: 0,
    failWeek: false,
    preview: csvPreview(),
    refuseDeal: null,
    hold: false,
    release: null,
    ...changes,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => respond(server, request)),
  )
  return server
}

/** The requests a test sent to one address, in order. */
export function sentTo(server: OpsServer, method: string, path: string): Sent[] {
  return server.sent.filter((one) => one.method === method && one.path === path)
}
