/**
 * A fake server for Key projects' tests: who is signed in, where the meeting's week is, the list,
 * each project's panel and its changes, its actions (a tick is kept, so the next read shows it)
 * and its meetings, the pop-ups' reads and saves, and the export. It records every call. Made-up
 * data only (`fixtures.ts`). Only tests load it.
 */
import { vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { StrategyNow } from '@/api/hooks/strategy-meeting'
import type {
  StrategyMeetingSettings,
  StrategyProject,
  StrategyProjectActions,
  StrategyProjectMeetings,
  StrategyProjectPanel,
  StrategyProjects,
} from '@/api/hooks/strategy-projects'
import { queryKeys } from '@/api/query'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient } from '@/test/render'
import { NOW_PATH, strategyNow } from '../now-fixtures'
import { allProjects } from './model'
import type { Action } from '../actions/queries'
import {
  keyProjects,
  meetingSettings,
  minutesPeople,
  projectActions,
  projectMeetings,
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
  /** A project's actions, else three: one late, one due this week and one done. */
  actions?: (id: string) => StrategyProjectActions | Response | Promise<Response> | undefined
  /** A project's meetings, the newest `limit`, else two. */
  meetings?: (
    id: string,
    limit: number,
  ) => StrategyProjectMeetings | Response | Promise<Response> | undefined
  /** Refuses an action's change, like HubSpot writing off. */
  refuseAction?: (id: string, change: 'done' | 'close' | 'reopen') => Response | null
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
    // Its actions, kept through a tick, and its meetings.
    const first = options.actions?.(project.id)
    // A canned answer (a failure, or one that waits) is asked for afresh at each read.
    const canned = first instanceof Response || first instanceof Promise
    let rows: Action[] =
      first instanceof Response || first instanceof Promise
        ? []
        : (first ?? projectActions(project)).items
    const before = new Map(rows.map((row) => [row.id, row]))
    panels[`${LIST_PATH}/${project.id}/actions`] = () => {
      if (!canned) return Response.json(projectActions(project, rows))
      const answer = options.actions?.(project.id) ?? projectActions(project, rows)
      return answer instanceof Response || answer instanceof Promise
        ? answer
        : Response.json(answer)
    }
    panels[`${LIST_PATH}/${project.id}/meetings`] = (call: Call) => {
      const limit = Number(new URLSearchParams(call.search).get('limit') ?? 50)
      const answer = options.meetings?.(project.id, limit) ?? projectMeetings(project, 2, limit)
      return answer instanceof Response || answer instanceof Promise
        ? answer
        : Response.json(answer)
    }
    for (const row of rows) {
      for (const change of ['done', 'close', 'reopen'] as const) {
        panels[`${API}/actions/${row.id}/${change}`] = () => {
          const refused = options.refuseAction?.(row.id, change)
          if (refused) return refused
          const now = rows.find((one) => one.id === row.id) ?? row
          const after: Action =
            change === 'reopen'
              ? { ...(before.get(row.id) ?? now), status: 'open' }
              : {
                  ...now,
                  status: change === 'done' ? 'done' : 'closed',
                  group: 'done',
                  done_at: '2026-12-21T01:00:00Z',
                  mark:
                    change === 'done'
                      ? { kind: 'done', words: 'Done · in HubSpot' }
                      : { kind: 'closed', words: 'Closed' },
                }
          rows = rows.map((one) => (one.id === row.id ? after : one))
          return Response.json({
            action: after,
            where: 'hubspot',
            words:
              change === 'done'
                ? 'Done, and its HubSpot task too.'
                : change === 'close'
                  ? 'Closed, and its HubSpot task too.'
                  : 'Open again, and its HubSpot task too.',
          })
        }
      }
    }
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
    // Undo of Take it off the list: the same row is back, one version on from the take off.
    panels[`${LIST_PATH}/${project.id}/restore`] = (call: Call) =>
      Response.json({
        id: project.id,
        hubspot_deal_id: project.hubspot_deal_id,
        deal_name: project.deal_name,
        company_name: project.company_name,
        group: project.group,
        focus: project.focus,
        rating: project.rating,
        strategy_on: project.strategy_on,
        on_list: true,
        version: (call.body as { version: number }).version + 1,
      })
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

/**
 * Adds a project's panel to another page's fake server (Actions, Status updates, Minutes), over
 * the answers already there: the Key projects list with this one project, its panel, its actions
 * and its meetings. `gone`: it was taken off the list, so its panel is a 404. Gives the calls it
 * answered, so a test can see that nothing of the panel is asked for before a name is pressed.
 */
export function alsoServePanel(project: StrategyProject, { gone = false } = {}): Call[] {
  const page = globalThis.fetch
  const calls: Call[] = []
  const answers: Record<string, () => Response> = {
    [LIST_PATH]: () => Response.json(keyProjects({ projects: gone ? [] : [project] })),
    [`${LIST_PATH}/${project.id}`]: () =>
      gone
        ? problem(
            404,
            'project_off_list',
            'Not on the list now',
            "This project was taken off the key projects list, so its panel isn't open any more.",
          )
        : Response.json(projectPanel(project)),
    [`${LIST_PATH}/${project.id}/actions`]: () => Response.json(projectActions(project)),
    [`${LIST_PATH}/${project.id}/meetings`]: () => Response.json(projectMeetings(project, 2, 5)),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const answer = request.method === 'GET' ? answers[url.pathname] : undefined
      if (!answer) return page(request)
      calls.push({ method: request.method, path: url.pathname, search: url.search, body: null })
      return answer()
    }),
  )
  return calls
}
