/**
 * A fake backend for Calendar's tests (PLAN-V35 Part 6). It answers as the routes do
 * (`apps/calendar/api_connect.py`, `api_times.py`), keeps what changes between requests (a
 * disconnect), and records every request, so a test can check what was sent and how often. The
 * bookings' routes are in `booking/fake-server.ts`, which builds on this one.
 * Made-up names only (`fixtures.ts`).
 *
 *     const server = calendarServer({ week: weekOut() })
 *     ... sentTo(server, 'GET', WEEK_PATH) lists each read of the week.
 *
 * Client meetings (PLAN-V41 T2-2) come from `meetings`, everyone's, for someone with the Meetings
 * tick: `calendarServer({ features: WITH_MEETINGS })`. Without the tick it refuses, as the route
 * does. So does the week's Summary (T2-7), from `summary`. My deals with no next meeting (T2-10) come
 * from `deals`, for someone with the Deals tick.
 */
import { vi } from 'vitest'
import type { CalendarWeek, OutlookConnection } from '@/api/hooks/calendar'
import type { MeetingRange, MeetingRangeItem } from '@/api/hooks/meetings'
import type { NoNextMeeting } from '@/api/hooks/no-next-meeting'
import type { MyWeekSummary } from '@/api/hooks/week-summary'
import { SAMPLE_USER } from '@/test/fake-auth'
import { connectionOut, MICROSOFT_ADDRESS, NOT_CONNECTED, THIS_MONDAY, weekOut } from './fixtures'
import { dealsToMeet } from './fixtures-deals'
import { MEETINGS, rangeOf, type RangeAsked } from './fixtures-meetings'
import { noMeetings, summaryOut } from './fixtures-summary'

export const CONNECTION_PATH = '/api/v1/calendar/connection'
export const WEEK_PATH = '/api/v1/calendar/week'
export const RANGE_PATH = '/api/v1/companies/meetings/range'
export const MEETINGS_SYNC_PATH = '/api/v1/companies/meetings/sync'
export const SUMMARY_PATH = '/api/v1/companies/week-summary'
export const DEALS_PATH = '/api/v1/companies/deals/no-next-meeting'
/** The ticks of someone who has client meetings on Calendar too. */
export const WITH_MEETINGS = ['calendar.book', 'companies.companies', 'companies.meetings']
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
  /** The week for a `start` (null: none given) and its days, or a Response for a failure. */
  week?: CalendarWeek | ((start: string | null, days: number) => CalendarWeek | Response)
  /** Everyone's client meetings: each request picks its days and people from these. */
  meetings?: MeetingRangeItem[]
  /** What a request for client meetings answers, when it isn't just that. */
  range?: (asked: RangeAsked, answer: MeetingRange) => MeetingRange | Response
  /** The week's summary, for its Monday. Default: this week's from AI, and nothing in any other. */
  summary?: (week: string) => MyWeekSummary | Response
  /** My deals with no next meeting, as each read finds them. Default: none. */
  deals?: () => NoNextMeeting | Response | Promise<NoNextMeeting | Response>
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

/**
 * The browser's own time zone, for the tests that need one. The real formatter's prototype is
 * kept from before the fake clock starts: the fake clock puts its own `Intl` in place, and its
 * formatters are still the real ones underneath.
 */
const realFormat = Intl.DateTimeFormat.prototype
// eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own formatter
const realOptions = realFormat.resolvedOptions

export function browserIn(zone: string): void {
  vi.spyOn(realFormat, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...realOptions.call(this), timeZone: zone }
  })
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
        const days = Number(search.get('days') ?? 7)
        const week = state.week ?? weekOut()
        if (typeof week === 'function') {
          const answer = week(start, days)
          return answer instanceof Response ? answer : Response.json(answer)
        }
        // This week is the one given. Any other days hold those of its events that are on them.
        if ((start === null || start === THIS_MONDAY) && days === 7) return Response.json(week)
        const { state: how, error, time_zone: zone } = week
        const other = weekOut([], { state: how, error, time_zone: zone }, start ?? undefined, days)
        return Response.json({
          ...other,
          events: week.events.filter(
            (event) => event.starts_at < other.ends_at && event.ends_at > other.starts_at,
          ),
        })
      }
      if (path === RANGE_PATH && method === 'GET') {
        if (!(state.features ?? []).includes('companies.meetings')) {
          return refused(403, 'no_access', 'Not open to you', "You don't have access to Meetings.")
        }
        const asked: RangeAsked = {
          start: search.get('start'),
          days: Number(search.get('days') ?? 7),
          who: (search.get('who') ?? 'mine') as MeetingRange['who'],
        }
        const answer = rangeOf(state.meetings ?? MEETINGS, asked)
        const said = state.range ? state.range(asked, answer) : answer
        return said instanceof Response ? said : Response.json(said)
      }
      if (path === SUMMARY_PATH && method === 'GET') {
        if (!(state.features ?? []).includes('companies.meetings')) {
          return refused(403, 'no_access', 'Not open to you', "You don't have access to Meetings.")
        }
        const week = search.get('week_start') ?? THIS_MONDAY
        const own = (): MyWeekSummary => (week === THIS_MONDAY ? summaryOut() : noMeetings(week))
        const said = state.summary ? state.summary(week) : own()
        return said instanceof Response ? said : Response.json(said)
      }
      if (path === DEALS_PATH && method === 'GET') {
        if (!(state.features ?? []).includes('companies.deals')) {
          return refused(403, 'feature_not_allowed', 'Not open to you', "You can't open Deals.")
        }
        const said = state.deals ? await state.deals() : dealsToMeet([])
        return said instanceof Response ? said : Response.json(said)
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
