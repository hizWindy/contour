/**
 * A fake server for Key projects' tests: who is signed in, where the meeting's week is, the list,
 * each project's panel and its changes, the pop-ups' reads and saves, and the export. It records
 * every call. Made-up data only (`fixtures.ts`). Only tests load it.
 */
import type { SignIn } from '@/api/hooks/auth'
import type { StrategyNow } from '@/api/hooks/strategy-meeting'
import type {
  StrategyMeetingSettings,
  StrategyProjectPanel,
  StrategyProjects,
} from '@/api/hooks/strategy-projects'
import { queryKeys } from '@/api/query'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient } from '@/test/render'
import { NOW_PATH, strategyNow } from '../now-fixtures'
import { allProjects } from './model'
import {
  keyProjects,
  meetingSettings,
  minutesPeople,
  projectPanel,
  suggestedDeals,
} from './fixtures'

export const API = '/api/v1/strategy-meeting'
export const LIST_PATH = `${API}/projects`

export interface ServeOptions {
  list?: StrategyProjects
  now?: StrategyNow
  settings?: StrategyMeetingSettings
  /** A project's panel, else one made from its row. */
  panel?: (id: string) => StrategyProjectPanel | Response
  /** More answers, by path: they win over these. */
  more?: Record<string, unknown>
}

/** A JSON problem, as the server sends one. */
export function problem(status: number, code: string, title: string, detail: string): Response {
  return Response.json({ title, detail, status, code }, { status })
}

/** A fake server for this person, and a client that knows them. */
export function serveProjects(signIn: SignIn, options: ServeOptions = {}) {
  const list = options.list ?? keyProjects()
  const panels: Record<string, unknown> = {}
  for (const project of allProjects(list)) {
    panels[`${LIST_PATH}/${project.id}`] = (call: Call) => {
      if (call.method === 'GET') {
        const panel = options.panel?.(project.id) ?? projectPanel(project)
        return panel instanceof Response ? panel : Response.json(panel)
      }
      return Response.json({
        id: project.id,
        hubspot_deal_id: project.hubspot_deal_id,
        deal_name: project.deal_name,
        company_name: project.company_name,
        group: project.group,
        focus: project.focus,
        rating: project.rating,
        strategy_on: project.strategy_on,
        on_list: call.method !== 'DELETE',
        version: project.version + 1,
      })
    }
  }
  const calls = mockApi({
    '/api/v1/auth/me': () =>
      Response.json({
        auth_required: true,
        user: signIn.state === 'signed_in' ? signIn.user : null,
        session: null,
      }),
    [NOW_PATH]: options.now ?? strategyNow(),
    '/api/v1/hubspot/syncs': [],
    [LIST_PATH]: (call: Call) => {
      if (call.method === 'GET') return Response.json(list)
      return Response.json(
        {
          id: 'b0000000-0000-4000-8000-000000000999',
          hubspot_deal_id: '9301',
          deal_name: 'Two floors',
          company_name: 'Sample Health',
          group: 'bd',
          focus: false,
          rating: null,
          strategy_on: null,
          on_list: true,
          version: 1,
        },
        { status: 201 },
      )
    },
    [`${LIST_PATH}/suggested`]: suggestedDeals(),
    [`${LIST_PATH}/deals`]: { deals: suggestedDeals().deals.slice(0, 3) },
    [`${LIST_PATH}/set-up`]: { added: 3, already: 0, not_found: [] },
    [`${API}/settings`]: (call: Call) => {
      const saved = options.settings ?? meetingSettings()
      return Response.json(call.method === 'PUT' ? { ...saved, ...(call.body as object) } : saved)
    },
    [`${API}/settings/people`]: minutesPeople(),
    ...panels,
    ...options.more,
  })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return { calls, queryClient, list }
}

/** The calls that change something. */
export function changes(calls: readonly Call[]): Call[] {
  return calls.filter((call) => call.method !== 'GET')
}

/** The paths asked, without the sign-in's own. */
export function asked(calls: readonly Call[]): string[] {
  return calls.filter((call) => call.path !== '/api/v1/auth/me').map((call) => call.path)
}
