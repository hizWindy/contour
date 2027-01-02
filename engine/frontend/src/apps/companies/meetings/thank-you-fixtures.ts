/**
 * A made-up thank-you email for the tests (PLAN-V41 T3-4), and a fake server that keeps it between
 * requests and answers as the routes do (`apps/companies/thank_you_service.py`): one draft for one
 * meeting, found by HubSpot's id or its booking's, "none" for any other, and my own words kept as the
 * server keeps them (trimmed, with an email address left out). Made-up names only.
 *
 *     const server = thankYouServer({ draft: thankYou({ state: 'drafting' }) })
 *     ... server.sent('PATCH') lists what each save carried.
 *
 * `behind: true` puts these routes in front of the fake server a page's own tests already have.
 */
import { vi } from 'vitest'
import type { ThankYou, ThankYouChange } from '@/api/hooks/thank-you'
import type { MeetingItem, MeetingPage } from '@/api/types'
import { API, write } from '@/apps/assistant/card/fixtures'
import { SAMPLE_USER } from '@/test/fake-auth'
import { HEALTH, LOGISTICS, meetingWith } from '../promises/fixtures'

export const THANK_YOU_PATH = '/api/v1/companies/meetings/thank-you'
const MEETINGS_PATH = '/api/v1/companies/meetings'

/** 9:00 am on Wednesday 18 Nov 2026 in Melbourne: the meeting was the day before. */
export const NOW = new Date('2026-11-17T22:00:00Z')

export const DRAFT_ID = '5d0c5b8e-0000-4000-8000-000000000041'
export const BODY = `Hi Jo,

Thank you for your time today.

Next steps:
- We'll send you two floor layouts by Friday.

Kind regards,
Sam`

/** The email, ready to check. */
export function thankYou(change: Partial<ThankYou> = {}): ThankYou {
  return {
    state: 'ready',
    id: DRAFT_ID,
    stage: 2,
    person_name: 'Jo Sample',
    company_name: LOGISTICS.name,
    company_key: LOGISTICS.key,
    subject: 'Thank you for your time on Tuesday 17 November',
    body: BODY,
    edited: false,
    ai_written: true,
    source: 'From your notes of the meeting on 17 Nov',
    left_out: 'Left out: money.',
    error: null,
    can_try_again: false,
    ...change,
  }
}

/** Being written, with no email in it yet. */
export function beingWritten(change: Partial<ThankYou> = {}): ThankYou {
  return thankYou({
    state: 'drafting',
    stage: 0,
    subject: null,
    body: null,
    ai_written: false,
    source: null,
    left_out: null,
    ...change,
  })
}

const NONE: ThankYou = {
  ...beingWritten(),
  state: 'none',
  id: null,
  person_name: null,
  company_name: null,
  company_key: null,
}

/** A meeting yesterday at 10:00 am, held. */
export function heldMeeting(company = LOGISTICS, id = 'm1'): MeetingItem {
  const item = meetingWith(company, id)
  return {
    ...item,
    group: null,
    notes_logged: true,
    meeting: {
      ...item.meeting,
      starts_at: '2026-11-16T23:00:00Z',
      ends_at: '2026-11-17T00:00:00Z',
      outcome: 'completed',
    },
  }
}

interface ServerState {
  draft: ThankYou
  /** The meeting it is about: HubSpot's id, and its booking's. */
  of: readonly string[]
  meetings: MeetingItem[]
  role: 'staff' | 'viewer'
  features: string[]
  /** What a read, a save or Try again answers instead. */
  read: (() => Response | Promise<Response>) | null
  save: ((words: ThankYouChange) => Response | Promise<Response>) | null
  again: (() => Response) | null
}

export interface ThankYouCall {
  method: string
  path: string
  search: URLSearchParams
  body: unknown
}

export interface ThankYouServer extends ServerState {
  calls: ThankYouCall[]
  sent: (method: string) => ThankYouCall[]
  /** What the server makes of my words, as a save. */
  keep: (words: ThankYouChange) => ThankYou
}

const tidy = (words: string): string =>
  words.trim().replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email left out]')

export function thankYouServer({
  behind = false,
  ...changes
}: Partial<ServerState> & { behind?: boolean } = {}): ThankYouServer {
  const calls: ThankYouCall[] = []
  const server: ThankYouServer = {
    draft: thankYou(),
    of: ['m1'],
    meetings: [heldMeeting(), heldMeeting(HEALTH, 'm2')],
    role: 'staff',
    features: ['companies.companies', 'companies.meetings'],
    read: null,
    save: null,
    again: null,
    calls,
    sent: (method) =>
      calls.filter((call) => call.method === method && call.path.startsWith(THANK_YOU_PATH)),
    keep: ({ subject, body }) => {
      server.draft = {
        ...server.draft,
        state: 'ready',
        subject: subject ? tidy(subject) : server.draft.subject,
        body: body ? tidy(body) : server.draft.body,
        edited: true,
        error: null,
        can_try_again: false,
      }
      return server.draft
    },
    ...changes,
  }

  const answer = async (call: ThankYouCall): Promise<Response | undefined> => {
    const { method, path, search, body } = call
    if (path === THANK_YOU_PATH && method === 'GET') {
      if (server.read) return server.read()
      const id = search.get('meeting_id') ?? search.get('booking_id') ?? ''
      return Response.json(server.of.includes(id) ? server.draft : NONE)
    }
    if (path === `${THANK_YOU_PATH}/${DRAFT_ID}` && method === 'PATCH') {
      const words = body as ThankYouChange
      return server.save ? server.save(words) : Response.json(server.keep(words))
    }
    if (path === `${THANK_YOU_PATH}/${DRAFT_ID}/try-again` && method === 'POST') {
      if (server.again) return server.again()
      server.draft = { ...server.draft, state: 'drafting', stage: 0, error: null }
      return Response.json(server.draft, { status: 202 })
    }
    if (behind) return undefined
    // Its task, from the Assistant's card.
    if (path === API.taskPreview) return Response.json(write())
    if (path === API.tasks && method === 'POST') return Response.json(write({ status: 'done' }))
    if (path === '/api/v1/auth/me') {
      const user = { ...SAMPLE_USER, name: 'Sam Sample', role: server.role }
      return Response.json({
        auth_required: true,
        user: { ...user, apps: ['companies'], features: server.features },
        session: null,
      })
    }
    if (path === MEETINGS_PATH && method === 'GET') {
      const has = server.draft.state !== 'none'
      const wanted = (search.get('q') ?? '').toLowerCase()
      const items = server.meetings
        .filter((item) => item.company_name.toLowerCase().includes(wanted))
        .map((item) => ({ ...item, thank_you: has && server.of.includes(item.meeting.id) }))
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
      const call: ThankYouCall = {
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
