/**
 * A fake backend for Calendar's tests (PLAN-V35 Part 6). It answers as the routes do
 * (`apps/calendar/api_connect.py`, `api_times.py`), keeps what changes between requests (a
 * disconnect), and records every request, so a test can check what was sent and how often. The
 * bookings' routes are in `booking/fake-server.ts`, which builds on this one.
 * Made-up names only (`fixtures.ts`).
 *
 *     const server = calendarServer({ week: weekOut() })
 *     ... sentTo(server, 'GET', WEEK_PATH) lists each read of the week.
 */
import { vi } from 'vitest'
import type { CalendarWeek, OutlookConnection } from '@/api/hooks/calendar'
import { SAMPLE_USER } from '@/test/fake-auth'
import { connectionOut, MICROSOFT_ADDRESS, NOT_CONNECTED, THIS_MONDAY, weekOut } from './fixtures'

export const CONNECTION_PATH = '/api/v1/calendar/connection'
export const WEEK_PATH = '/api/v1/calendar/week'
export const START_PATH = '/api/v1/calendar/connect/start'
export const PEOPLE_PATH = '/api/v1/calendar/connections'

export interface Sent {
  method: string
  path: string
  search: URLSearchParams
  /** What a write carried, read as JSON. Undefined for a read. */
  body?: unknown
}

export type Role = 'staff' | 'viewer' | 'admin' | 'platform_admin'

export interface CalendarServerOptions {
  /** Who is signed in. `null`: sign-in is off on this backend. */
  role?: Role | null
  /** Their ticks. Default: only "Book meetings in Outlook". */
  features?: string[]
  /** Their HubSpot user (PLAN-V23 T3-1). Default: not said, as an older backend. */
  hubspot?: 'linked' | 'none' | 'not_set'
  connection?: OutlookConnection
  /** The week for a `start` (null: none given), or a Response for a failure. */
  week?: CalendarWeek | ((start: string | null) => CalendarWeek | Response)
  /** What `POST /connect/start` answers. */
  start?: () => Response
  /** Each person's connection, for an Admin, by their id. */
  people?: Record<string, OutlookConnection>
  /** What an Admin's Disconnect answers, instead of the person's connection, now not connected. */
  disconnectPerson?: () => Response
  /** What my own Disconnect answers, instead of my connection, now not connected. */
  disconnect?: () => Response
  /**
   * More routes, asked before this file's own, like the bookings' (`booking/fake-server.ts`).
   * Undefined: not one of theirs.
   */
  routes?: (call: Sent) => Response | undefined | Promise<Response | undefined>
}

export interface CalendarServer {
  sent: Sent[]
  /** Change what the server answers from now on. */
  set: (changes: Partial<CalendarServerOptions>) => void
}

/** Outlook didn't answer: the server's 503, in its own words. */
export function outlookDown(): Response {
  return Response.json(
    {
      title: "Outlook didn't answer",
      status: 503,
      detail: "Outlook didn't answer just now. Try again in a minute.",
      code: 'outlook_unavailable',
    },
    { status: 503, headers: { 'content-type': 'application/problem+json' } },
  )
}

export function refused(status: number, code: string, title: string, detail: string): Response {
  return Response.json(
    { title, status, detail, code },
    { status, headers: { 'content-type': 'application/problem+json' } },
  )
}

export function sentTo(server: CalendarServer, method: string, path: string): Sent[] {
  return server.sent.filter((call) => call.method === method && call.path === path)
}

export function calendarServer(options: CalendarServerOptions = {}): CalendarServer {
  const state: CalendarServerOptions = { ...options }
  const sent: Sent[] = []
  const people: Record<string, OutlookConnection> = { ...options.people }

  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const { pathname: path, searchParams: search } = url
      const method = request.method
      const call: Sent = { method, path, search }
      if (method !== 'GET' && method !== 'DELETE') {
        call.body = await request
          .clone()
          .json()
          .catch(() => undefined)
      }
      sent.push(call)
      await Promise.resolve()
      const other = await state.routes?.(call)
      if (other) return other

      if (path === '/api/v1/auth/me') {
        const role = state.role === undefined ? 'staff' : state.role
        if (role === null) return Response.json({ auth_required: false, user: null, session: null })
        return Response.json({
          auth_required: true,
          user: {
            ...SAMPLE_USER,
            name: 'Jo Sample',
            role,
            apps: ['calendar'],
            features: state.features ?? ['calendar.book'],
            ...(state.hubspot ? { hubspot: state.hubspot } : {}),
          },
          session: null,
          platform_admin_name: 'Pat Sample',
        })
      }
      if (path === CONNECTION_PATH && method === 'GET') {
        return Response.json(state.connection ?? connectionOut())
      }
      if (path === CONNECTION_PATH && method === 'DELETE') {
        if (state.disconnect) return state.disconnect()
        state.connection = NOT_CONNECTED
        state.week = weekOut([], { state: 'not_connected', error: null })
        return Response.json(NOT_CONNECTED)
      }
      if (path === WEEK_PATH && method === 'GET') {
        const start = search.get('start')
        const week = state.week ?? weekOut()
        if (typeof week === 'function') {
          const answer = week(start)
          return answer instanceof Response ? answer : Response.json(answer)
        }
        // A week asked for by its day is that week, with the same events moved to it.
        return Response.json(
          start === null || start === THIS_MONDAY
            ? week
            : weekOut(
                [],
                { state: week.state, error: week.error, time_zone: week.time_zone },
                start,
              ),
        )
      }
      if (path === START_PATH && method === 'POST') {
        return state.start ? state.start() : Response.json({ address: MICROSOFT_ADDRESS })
      }
      if (path.startsWith(`${PEOPLE_PATH}/`)) {
        const id = path.slice(PEOPLE_PATH.length + 1)
        if (method === 'GET') return Response.json(people[id] ?? NOT_CONNECTED)
        if (method === 'DELETE') {
          if (state.disconnectPerson) return state.disconnectPerson()
          people[id] = NOT_CONNECTED
          return Response.json(NOT_CONNECTED)
        }
      }
      return Response.json({ title: 'Not found', status: 404 }, { status: 404 })
    }),
  )

  return {
    sent,
    set: (changes) => {
      Object.assign(state, changes)
      if (changes.people) Object.assign(people, changes.people)
    },
  }
}
