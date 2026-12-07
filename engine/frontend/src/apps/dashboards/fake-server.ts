/**
 * A fake backend for Reporting's tests (PLAN-V30 T3-1, T4-1 to T4-3). It answers as the routes do
 * (`apps/dashboards/api.py`, `service.py`), in their own words, keeps the star between requests,
 * and records every request, so a test can check what was asked and how often. Made-up names only
 * (`fixtures.ts`).
 *
 *     const server = dashboardServer({ list: listOf([BD_MODULE]) })
 *     ... asked(server, 'GET', '/dashboards/bd') counts the reads of BD.
 */
import { vi } from 'vitest'
import type {
  DashboardKey,
  DashboardOut,
  DashboardScope,
  DashboardsOut,
  MeetingFormOut,
} from '@/api/types'
import type { TeamWeeks } from '@/api/hooks/weekly-reports'
import type { Feature } from '@/auth/can'
import { job } from '@/apps/ops/jobs/fixtures'
import { BD, BD_ME, OVERVIEW, SALES, SALES_ME } from './fixtures'
import { OPS, opsForReader } from './ops-fixtures'
import { answerFor, LEADS_NOT_ENOUGH, NUMBERS_OFF, type HelperAnswers } from './helper-fixtures'

const API = '/api/v1'

/** The backend's words (`service.py`), for the tests to check against. */
export const WORDS = {
  notFound: {
    title: "We can't find that report",
    detail: 'It may not be built yet. Go back to Reporting and pick one there.',
  },
  noLink: {
    title: 'Just me needs your HubSpot user',
    detail:
      'Your account has no HubSpot user, so there are no numbers of your own. Whole team still shows.',
  },
  noScope: {
    title: 'This report has no Just me',
    detail: 'It shows the whole team only. Pick Whole team.',
  },
  noAccount: {
    title: 'Nobody is signed in',
    detail: 'A star is kept for each person, so it needs sign-in. The first report opens for now.',
  },
  forbidden: { title: 'Not allowed', detail: "You don't have access to BD pipeline." },
  jobDeleted: {
    title: "This deal's job was deleted",
    detail: 'An Admin can bring it back from Show deleted on the Jobs page.',
  },
} as const

export interface Sent {
  method: string
  path: string
  search: string
  body: unknown
}

export interface DashboardServer {
  sent: Sent[]
  /** The star as the server keeps it. */
  star: DashboardKey | null
  /** The deals that have their job in Ops (`POST /ops/jobs/from-deal/{deal_id}`): one job a deal. */
  handedOver: string[]
}

type Answer = DashboardOut | Response | ((scope: DashboardScope) => DashboardOut | Response)

export interface ServerOptions {
  /** Who is signed in: `GET /auth/me`'s answer. Left out: sign-in is off. */
  me?: unknown
  /**
   * Reporting's AI helpers (PLAN-V35 T5-5, T5-6): Ask your numbers' list and answers, and Leads
   * that worked. Left out: Ask your numbers is switched off, and no month is saved yet.
   */
  helpers?: HelperAnswers
  /** The list of modules; its star is kept as the server keeps it. */
  list?: DashboardsOut | Response
  /** Each module by its key. Left out: BD, Sales and Overview answer with their samples. */
  modules?: Partial<Record<string, Answer>>
  /** `PUT /dashboards/star`'s answer instead of saving it. */
  star?: Response
  /**
   * Reads that never answer, to see the page while they are counted: "bd", or "bd:me"; and
   * "leads-worked" for Leads that worked.
   */
  stall?: string[]
  /** `POST /ops/jobs/from-deal/{deal_id}`'s answer instead of the deal's job. */
  fromDeal?: Response
  /**
   * Everyone's past weekly reports under the BD pipeline (PLAN-V35 T5-2), for the number of weeks
   * asked for. Left out: no week has a report yet.
   */
  weeks?: TeamWeeks | Response | ((limit: number) => TeamWeeks | Response)
}

export function problem(status: number, title: string, detail: string, code?: string): Response {
  return Response.json(
    { title, status, detail, code: code ?? null, request_id: 'R2D2C3PO' },
    { status },
  )
}

const EMPTY_SUMMARY = { text: '', by: 'ai' as const, sources: [] }

/** A pre-read just started, drafting, as `POST /companies/meetings/forms` answers. */
export function formStarted(meetingId: string): MeetingFormOut {
  return {
    id: `form-${meetingId}`,
    meeting: {
      meeting_id: meetingId,
      company_key: '304',
      company_name: 'Bluegum Sample',
      title: 'First meeting',
      starts_at: '2026-12-07T23:00:00Z',
      ends_at: '2026-12-08T00:00:00Z',
      where: 'online',
    },
    status: 'drafting',
    facts: [],
    summaries: {
      what_they_do: EMPTY_SUMMARY,
      what_we_know: EMPTY_SUMMARY,
      talks_so_far: EMPTY_SUMMARY,
    },
    next_step: null,
    going: null,
    sent_to: [],
    sent_at: null,
    sent_by: null,
    hubspot_copy: null,
    cost_usd: '0',
    error: null,
  }
}

/** Sign-in on, with this person and these ticks. */
export function meAs(
  role: 'platform_admin' | 'admin' | 'staff' | 'viewer',
  features: Feature[],
  hubspot: 'linked' | 'none' | 'not_set' = 'linked',
) {
  return {
    auth_required: true,
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role,
      apps: [...new Set(features.map((feature) => feature.split('.')[0] ?? ''))],
      features,
      hubspot,
    },
    session: null,
    platform_admin_name: 'Al Sample',
  }
}

export const SIGN_IN_OFF = { auth_required: false, user: null, session: null }

/**
 * This person can open Ops' Jobs, as the server decides it: sign-in is off, an Admin or the
 * Platform admin, or the Ops tick (`ops.jobs`).
 */
function opensJobs(me: unknown): boolean {
  const user = (me as { user?: { role?: string; features?: string[] } | null } | undefined)?.user
  if (!user) return true
  if (user.role === 'admin' || user.role === 'platform_admin') return true
  return user.features?.includes('ops.jobs') ?? false
}

/** A module's sample for a scope, as the server would count it. */
function sample(key: string, scope: DashboardScope): DashboardOut | undefined {
  if (key === 'bd') return scope === 'me' ? BD_ME : BD
  if (key === 'sales') return scope === 'me' ? SALES_ME : SALES
  if (key === 'overview') return { ...OVERVIEW, scope }
  // Ops counts the whole team only: Just me is refused, as the server does.
  if (key === 'ops') return scope === 'team' ? OPS : undefined
  return undefined
}

export function dashboardServer(options: ServerOptions = {}): DashboardServer {
  const server: DashboardServer = { sent: [], star: null, handedOver: [] }
  const listOf = (scope: DashboardScope): DashboardsOut | Response => {
    const list = options.list
    if (!list || list instanceof Response) return list ?? Response.json({})
    const keys = list.modules.map((module) => module.key)
    const star = server.star !== null && keys.includes(server.star) ? server.star : list.star
    return {
      ...list,
      scope,
      star,
      opens: star ?? list.opens,
      modules: list.modules.map((module) => ({ ...module, starred: module.key === star })),
    }
  }
  server.star = options.list instanceof Response ? null : (options.list?.star ?? null)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const path = url.pathname.startsWith(API) ? url.pathname.slice(API.length) : url.pathname
      const text = request.method === 'GET' ? '' : await request.text()
      const body: unknown = text ? JSON.parse(text) : null
      server.sent.push({ method: request.method, path, search: url.search, body })
      const scope: DashboardScope = url.searchParams.get('scope') === 'me' ? 'me' : 'team'
      if (path === '/auth/me') return Response.json(options.me ?? SIGN_IN_OFF)
      // Reporting's AI helpers, before the reports' own paths (`/dashboards/{module}`).
      if (path === '/dashboards/ask' || path === '/dashboards/bd/leads-worked') {
        const helpers = options.helpers ?? {}
        if (path.endsWith('/leads-worked')) {
          if (options.stall?.includes('leads-worked')) return new Promise<Response>(() => undefined)
          const leads = helpers.leadsWorked ?? LEADS_NOT_ENOUGH
          return leads instanceof Response ? leads : Response.json(leads)
        }
        if (request.method === 'GET') {
          const list = helpers.list ?? NUMBERS_OFF
          return list instanceof Response ? list : Response.json(list)
        }
        const said = await answerFor(helpers, body)
        return said instanceof Response ? said : Response.json(said)
      }
      if (path === '/dashboards') {
        const list = listOf(scope)
        return list instanceof Response ? list : Response.json(list)
      }
      if (path === '/dashboards/star' && request.method === 'PUT') {
        if (options.star) return options.star
        const module = (body as { module: DashboardKey | null }).module
        server.star = module
        const list = listOf('team')
        const opens = list instanceof Response ? module : list.opens
        return Response.json({ star: module, opens })
      }
      if (path === '/dashboards/bd/weekly-reports') {
        const limit = Number(url.searchParams.get('limit') ?? '4')
        const weeks =
          typeof options.weeks === 'function'
            ? options.weeks(limit)
            : (options.weeks ?? { weeks: [], total: 0, limit, offset: 0 })
        return weeks instanceof Response ? weeks : Response.json(weeks)
      }
      if (path.startsWith('/dashboards/')) {
        const key = decodeURIComponent(path.slice('/dashboards/'.length))
        const stalled = options.stall ?? []
        if (stalled.includes(key) || stalled.includes(`${key}:${scope}`)) {
          return new Promise<Response>(() => undefined)
        }
        const answer = options.modules?.[key] ?? sample(key, scope)
        if (answer === undefined && key === 'ops') {
          return problem(409, WORDS.noScope.title, WORDS.noScope.detail, 'scope_not_offered')
        }
        if (answer === undefined) {
          return problem(404, WORDS.notFound.title, WORDS.notFound.detail, 'dashboard_not_found')
        }
        const out = typeof answer === 'function' ? answer(scope) : answer
        if (out instanceof Response) return out
        // The links into Ops go only to someone who can open Jobs, as the server fits each
        // report to its reader (`ops.for_reader`).
        return Response.json(opensJobs(options.me) ? out : opsForReader(out))
      }
      if (path.startsWith('/ops/jobs/from-deal/') && request.method === 'POST') {
        if (options.fromDeal) return options.fromDeal
        // The deal's job, found or made: a second ask finds the first one's job.
        const dealId = decodeURIComponent(path.slice('/ops/jobs/from-deal/'.length))
        const made = !server.handedOver.includes(dealId)
        if (made) server.handedOver.push(dealId)
        return Response.json({
          job: job({ id: `job-${dealId}`, hubspot_deal_id: dealId, source: 'deal' }),
          made,
        })
      }
      if (path === '/companies/meetings/forms' && request.method === 'POST') {
        const meetingId = (body as { meeting_id: string }).meeting_id
        return Response.json(formStarted(meetingId), { status: 201 })
      }
      return Response.json({ title: 'Not found', status: 404 }, { status: 404 })
    }),
  )
  return server
}

/** The requests of a method to a path (any search), like reads of `/dashboards/bd`. */
export function asked(server: DashboardServer, method: string, path: string): Sent[] {
  return server.sent.filter((one) => one.method === method && one.path === path)
}
