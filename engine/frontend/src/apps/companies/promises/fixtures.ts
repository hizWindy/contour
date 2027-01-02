/**
 * Made-up promises for the tests (PLAN-V41 T3-3), and a fake server that keeps them between
 * requests and answers as the routes do (`apps/companies/promises_api.py`): only the open ones, a
 * count on each of the company's meetings, and a promise joined to the task made for it. Made-up
 * names only.
 *
 *     const server = promisesServer({ promises: { '101': [promise('p1'), promise('p2')] } })
 *     ... server.sent('PATCH') lists what each Done and Undo carried.
 *
 * `behind: true` puts these routes in front of the fake server a page's own tests already have.
 */
import { vi } from 'vitest'
import type { ClientPromise, CompanyPromises } from '@/api/hooks/promises'
import type { MeetingItem, MeetingPage } from '@/api/types'
import { SAMPLE_USER } from '@/test/fake-auth'

/** 9:00 am on Wednesday 18 Nov 2026 in Melbourne. */
export const NOW = new Date('2026-11-17T22:00:00Z')

export const PROMISES_PATH = '/api/v1/companies/promises'
const MEETINGS_PATH = '/api/v1/companies/meetings'

export const LOGISTICS = { key: '101', name: 'Sample Logistics Pty Ltd' }
export const HEALTH = { key: '104', name: 'Sample Health Pty Ltd' }

/** The server's own words when HubSpot didn't answer about the tasks. */
export const TASKS_NOT_CHECKED =
  "HubSpot didn't answer, so we can't say which of these have a task that is done."

/** One promise, said on a call a week ago, for this Friday. */
export function promise(id: string, changes: Partial<ClientPromise> = {}): ClientPromise {
  return {
    id,
    words: 'Send the revised floor plan',
    quote: "I'll send the revised floor plan by Friday",
    said: 'From your call on 11 Nov',
    source: 'call',
    said_at: '2026-11-11T01:00:00Z',
    due_on: '2026-11-20',
    late: false,
    state: 'open',
    task_state: null,
    ...changes,
  }
}

/** Three of them: one with a day to come, one late, and one whose task is closed. */
export function threePromises(): ClientPromise[] {
  return [
    promise('p1'),
    promise('p2', {
      words: 'Bring two options for the front desk',
      quote: "I'll bring two options for the front desk on Monday",
      said: "From Priya's meeting on 12 Nov",
      source: 'meeting',
      said_at: '2026-11-12T01:00:00Z',
      due_on: '2026-11-16',
      late: true,
    }),
    promise('p3', {
      words: 'Ask our builder about the power',
      quote: "We'll ask our builder about the power",
      due_on: null,
      task_state: 'done',
    }),
  ]
}

/** A meeting still to come, tomorrow at 10:00 am. */
export function meetingWith(
  company: { key: string; name: string } = LOGISTICS,
  id = `m-${company.key}`,
): MeetingItem {
  return {
    meeting: {
      more_companies: false,
      id,
      company_id: company.key,
      contact_ids: [],
      owner_id: 'o-1',
      title: 'Office walk-through',
      starts_at: '2026-11-18T23:00:00Z',
      ends_at: '2026-11-19T00:00:00Z',
      where: 'in_person',
      location: null,
      outcome: 'scheduled',
      notes: null,
      hubspot_url: null,
    },
    company_name: company.name,
    group: 'tomorrow',
    form: null,
    notes_logged: false,
    typed: false,
    mine: true,
  }
}

export interface PromiseCall {
  method: string
  path: string
  search: URLSearchParams
  body: unknown
}

interface ServerState {
  /** False: the helper is switched off. */
  on: boolean
  /** Each company's, by its HubSpot id. One that isn't open is left out of the answers. */
  promises: Record<string, ClientPromise[]>
  sentence: string | null
  meetings: MeetingItem[]
  /** Who is signed in, and their ticks. */
  role: 'staff' | 'viewer'
  features: string[]
  /** What a read, a Done, or a promise's task answers instead. */
  read: (() => Response) | null
  decide: (() => Response | Promise<Response>) | null
  join: (() => Response) | null
}

export interface PromisesServer extends ServerState {
  calls: PromiseCall[]
  sent: (method: string) => PromiseCall[]
}

export function refused(status: number, code: string, title: string, detail: string): Response {
  return Response.json({ title, status, detail, code }, { status })
}

const isOpen = (one: ClientPromise): boolean => one.state === 'open'

export function promisesServer({
  behind = false,
  ...changes
}: Partial<ServerState> & { behind?: boolean } = {}): PromisesServer {
  const calls: PromiseCall[] = []
  const server: PromisesServer = {
    on: true,
    promises: { [LOGISTICS.key]: threePromises() },
    sentence: null,
    meetings: [meetingWith(LOGISTICS, 'm1'), meetingWith(HEALTH, 'm2')],
    role: 'staff',
    features: ['companies.companies', 'companies.meetings'],
    read: null,
    decide: null,
    join: null,
    calls,
    sent: (method) =>
      calls.filter((call) => call.method === method && call.path.startsWith(PROMISES_PATH)),
    ...changes,
  }

  const openOf = (key: string | null | undefined): ClientPromise[] =>
    server.on ? (server.promises[key ?? ''] ?? []).filter(isOpen) : []

  const change = (id: string, patch: Partial<ClientPromise>): Response => {
    for (const [key, list] of Object.entries(server.promises)) {
      const found = list.find((one) => one.id === id)
      if (!found) continue
      const next = { ...found, ...patch }
      server.promises[key] = list.map((one) => (one.id === id ? next : one))
      return Response.json(next)
    }
    return refused(404, 'promise_not_found', "We can't find that promise", 'It may be gone.')
  }

  const answer = async (call: PromiseCall): Promise<Response | undefined> => {
    const { method, path, search, body } = call
    if (path === PROMISES_PATH && method === 'GET') {
      if (server.read) return server.read()
      const open = openOf(search.get('company_key'))
      const list: CompanyPromises = {
        on: server.on,
        promises: open.slice(0, Number(search.get('limit') ?? '20')),
        total: open.length,
        sentence: server.sentence,
        copied_at: null,
      }
      return Response.json(list)
    }
    const one = /\/promises\/([^/]+)(\/task)?$/.exec(path)
    if (one?.[1] && one[2] && method === 'PUT') {
      return server.join ? server.join() : change(one[1], { task_state: 'open' })
    }
    if (one?.[1] && method === 'PATCH') {
      if (server.decide) return server.decide()
      return change(one[1], body as Pick<ClientPromise, 'state'>)
    }
    if (behind) return undefined
    if (path === '/api/v1/auth/me') {
      const user = { ...SAMPLE_USER, name: 'Jo Sample', role: server.role }
      return Response.json({
        auth_required: true,
        user: { ...user, apps: ['companies'], features: server.features },
        session: null,
      })
    }
    if (path === MEETINGS_PATH && method === 'GET') {
      const items = server.meetings.map((item) => ({
        ...item,
        promises: openOf(item.meeting.company_id).length,
      }))
      const page: MeetingPage = {
        items,
        total: items.length,
        meetings_state: 'ready',
        sentence: null,
        who: 'all',
        linked: true,
        team_state: 'ready',
        team_names: [],
        owners: [],
        checked_at: null,
        syncing: false,
        sync_problem: null,
      }
      return Response.json(page)
    }
    return Response.json({ title: 'Not found', status: 404 }, { status: 404 })
  }

  const next = behind ? globalThis.fetch : null
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const { pathname, searchParams } = new URL(request.url)
      const text = request.method === 'GET' ? '' : await request.clone().text()
      const call: PromiseCall = {
        method: request.method,
        path: pathname,
        search: searchParams,
        body: text ? (JSON.parse(text) as unknown) : null,
      }
      calls.push(call)
      return (await answer(call)) ?? (next ? next(request) : Response.error())
    }),
  )
  return server
}
