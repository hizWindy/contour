/**
 * A fake server for the meeting screen's tests (PLAN-V38 T4-3): the meeting's routes as T4-1 and
 * T4-2 answer them, held in memory, so a test can start a meeting, move through it, save notes,
 * add what AI heard, and end it. It records every call, and the network can drop (`setOnline`):
 * then each call fails as a fetch does with no network. Only tests load it.
 */
import type { QueryClient } from '@tanstack/react-query'
import { vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { Call } from '@/test/mock-api'
import { createTestQueryClient } from '@/test/render'
import { strategyNow } from '../now-fixtures'
import type { Meeting, MeetingAction, MeetingNote, MeetingNow, Pick, StepIn } from './api'
import { heardNote, meeting, TEAM } from './fixtures'

export const API = '/api/v1'
export const CURRENT_PATH = `${API}/strategy-meeting/meetings/current`
export const MEETINGS_PATH = `${API}/strategy-meeting/meetings`

export interface ServeOptions {
  /** What AI hears in a note, from its words. By default, one action and one change. */
  noteFor?: (body: { client_key: string; body: string; project_id?: string | null }) => MeetingNote
  /**
   * Answers a call first, when it gives an answer: a test holds a press on its way (a promise it
   * settles later, with `answer()` for the server's own) or makes it fail. Undefined: as usual.
   */
  before?: (call: Call, answer: () => Response) => Response | Promise<Response> | undefined
}

export interface FakeMeetingServer {
  calls: Call[]
  queryClient: QueryClient
  /** Where things stand on the server now. */
  now: () => MeetingNow
  /** False: every call fails as it does with no network, and the browser says it is offline. */
  setOnline: (online: boolean) => void
}

function problem(status: number, title: string, code: string, extra: object = {}): Response {
  return Response.json({ title, status, code, detail: null, ...extra }, { status })
}

/** The calls that aren't the sign-in's own, as "METHOD /path". */
export function asked(calls: readonly Call[]): string[] {
  return calls
    .filter((call) => call.path !== `${API}/auth/me`)
    .map((call) => `${call.method} ${call.path}`)
}

export function serveMeeting(
  signIn: SignIn,
  start: MeetingNow,
  { noteFor, before }: ServeOptions = {},
): FakeMeetingServer {
  let state: MeetingNow = start
  let online = true
  let made = 0
  const calls: Call[] = []
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)

  const open = (): Meeting => {
    if (!state.meeting) throw new Error('No meeting is open on the fake server')
    return state.meeting
  }
  const keep = (meeting: Meeting): Response => {
    const discussed = meeting.items.filter((item) => item.discussed).length
    const actions = meeting.actions.length
    const next: Meeting = {
      ...meeting,
      version: meeting.version + 1,
      so_far: {
        ...meeting.so_far,
        discussed,
        nothing_to_discuss: meeting.items.filter((item) => item.nothing_to_discuss).length,
        actions,
        changes: meeting.changes.length,
        words: `${String(discussed)} of ${String(meeting.items.length)} discussed · ${String(actions)} ${actions === 1 ? 'action' : 'actions'}`,
      },
    }
    state = { ...state, meeting: next }
    return Response.json(next)
  }

  const answer = (call: Call): Response => {
    const { method, path } = call
    const body = (call.body ?? {}) as Record<string, unknown>
    if (path === `${API}/auth/me`) {
      return Response.json({
        auth_required: true,
        user: signIn.state === 'signed_in' ? signIn.user : null,
        session: null,
      })
    }
    if (path === `${API}/strategy-meeting/now`) return Response.json(strategyNow())
    if (path === CURRENT_PATH) return Response.json(state)
    if (path === MEETINGS_PATH && method === 'POST') {
      if (state.meeting) {
        return problem(409, 'A meeting is already open', 'meeting_open', {
          meeting_id: state.meeting.id,
        })
      }
      const started = meeting()
      state = { ...state, meeting: started }
      return Response.json(started, { status: 201 })
    }
    const one = new RegExp(`^${MEETINGS_PATH}/([^/]+)(/.*)?$`).exec(path)
    if (!one) return problem(404, 'Not found', 'not_found')
    const rest = one[2] ?? ''
    if (!state.meeting || state.meeting.id !== one[1]) {
      return problem(409, 'The meeting has ended', 'meeting_not_open')
    }
    const current = open()
    if (rest === '' && method === 'GET') return Response.json(current)
    if (rest === '/step' && method === 'PUT') {
      const step = body as unknown as StepIn
      return keep({
        ...current,
        at_step: step.at_step,
        step_words: `${String(step.at_step + 1)} of ${String(current.steps)}`,
        items: current.items.map((item) =>
          item.project_id !== step.project_id || !step.mark
            ? item
            : {
                ...item,
                discussed: step.mark === 'discussed',
                nothing_to_discuss: step.mark === 'nothing_to_discuss',
              },
        ),
      })
    }
    if (rest === '/notes' && method === 'POST') {
      const sent = body as { client_key: string; body: string; project_id?: string | null }
      const before = current.notes.find((note) => note.client_key === sent.client_key)
      if (before) return Response.json(before)
      made += 1
      const note = noteFor
        ? noteFor(sent)
        : heardNote({
            id: `55555555-0000-4000-8000-${String(made).padStart(12, '0')}`,
            client_key: sent.client_key,
            body: sent.body,
            project_id: sent.project_id ?? null,
          })
      const saved = { ...note, client_key: sent.client_key }
      state = { ...state, meeting: { ...current, notes: [...current.notes, saved] } }
      return Response.json(saved)
    }
    const noteCall = /^\/notes\/([^/]+)\/(add|not-now|undo)$/.exec(rest)
    if (noteCall && method === 'POST') {
      const note = current.notes.find((one) => one.id === noteCall[1])
      if (!note) return problem(404, 'Note not found', 'meeting_item_not_found')
      if (noteCall[2] === 'not-now' || noteCall[2] === 'undo') {
        const keys = new Set((body.keys as string[] | undefined) ?? [])
        // Not now leaves what isn't added; Undo shows what Not now left again, as new.
        const [from, to] = noteCall[2] === 'undo' ? ['not_now', 'new'] : [null, 'not_now']
        const leave = <T extends { key: string; state: string }>(item: T): T =>
          keys.has(item.key) && item.state !== 'added' && (from === null || item.state === from)
            ? { ...item, state: to }
            : item
        const left = {
          ...note,
          actions: note.actions.map(leave),
          changes: note.changes.map(leave),
          already_open: note.already_open.map(leave),
        }
        return keep({
          ...current,
          notes: current.notes.map((one) => (one.id === note.id ? left : one)),
        })
      }
      const picks = (body.picks as Pick[] | undefined) ?? []
      const byKey = new Map(picks.map((pick) => [pick.key, pick]))
      const actions: MeetingAction[] = [...current.actions]
      for (const proposed of note.actions) {
        const pick = byKey.get(proposed.key)
        if (!pick) continue
        const ownerId = pick.owner_id ?? proposed.owner?.id ?? null
        const owner = TEAM.find((member) => member.id === ownerId)
        if (!owner) return problem(422, 'Who owns this?', 'meeting_person_invalid')
        actions.push({
          id: `66666666-0000-4000-8000-${String(actions.length + 1).padStart(12, '0')}`,
          meeting_id: current.id,
          project_id: pick.project_id ?? proposed.project_id,
          deal_name:
            current.items.find((item) => item.project_id === proposed.project_id)?.deal_name ??
            null,
          what: pick.what ?? proposed.what,
          owner,
          due_on: pick.due_on ?? proposed.due_on,
          status: 'open',
          late: false,
          in_hubspot: false,
          replaces: proposed.replaces?.id ?? null,
          can_remove: true,
        })
      }
      const changes = [...current.changes]
      for (const proposed of note.changes) {
        if (!byKey.has(proposed.key)) continue
        changes.push({
          id: `77777777-0000-4000-8000-${String(changes.length + 1).padStart(12, '0')}`,
          kind: proposed.kind,
          project_id: proposed.project_id,
          deal_name: null,
          field: proposed.field,
          field_label: proposed.field_label,
          from_value: proposed.from_value,
          to_value: proposed.to_value,
          action_id: proposed.action_id,
          action_what: proposed.action_what,
          where: 'hubspot',
          can_remove: true,
        })
      }
      const add = <T extends { key: string; state: string }>(item: T): T =>
        byKey.has(item.key) ? { ...item, state: 'added' } : item
      const added = {
        ...note,
        actions: note.actions.map(add),
        changes: note.changes.map(add),
        already_open: note.already_open.map(add),
      }
      return keep({
        ...current,
        actions,
        changes,
        notes: current.notes.map((one) => (one.id === note.id ? added : one)),
      })
    }
    if (rest === '/actions' && method === 'POST') {
      const owner = TEAM.find((member) => member.id === body.owner_id)
      if (!owner) return problem(422, 'Who owns this?', 'meeting_person_invalid')
      return keep({
        ...current,
        actions: [
          ...current.actions,
          {
            id: `66666666-0000-4000-8000-${String(current.actions.length + 1).padStart(12, '0')}`,
            meeting_id: current.id,
            project_id: String(body.project_id),
            deal_name: null,
            what: String(body.what),
            owner,
            due_on: String(body.due_on),
            status: 'open',
            late: false,
            in_hubspot: false,
            replaces: null,
            can_remove: true,
          },
        ],
      })
    }
    const removing = /^\/(actions|changes)\/([^/]+)$/.exec(rest)
    if (removing && method === 'DELETE') {
      return removing[1] === 'actions'
        ? keep({ ...current, actions: current.actions.filter((one) => one.id !== removing[2]) })
        : keep({ ...current, changes: current.changes.filter((one) => one.id !== removing[2]) })
    }
    if (rest === '/end' && method === 'POST') {
      state = { ...state, meeting: null }
      return Response.json({ id: current.id })
    }
    return problem(404, 'Not found', 'not_found')
  }

  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const text = request.method === 'GET' ? '' : await request.text()
      let body: unknown = null
      try {
        body = text ? JSON.parse(text) : null
      } catch {
        body = text
      }
      const call: Call = { method: request.method, path: url.pathname, search: url.search, body }
      calls.push(call)
      if (!online && url.pathname !== `${API}/auth/me`) throw new TypeError('Failed to fetch')
      return before?.(call, () => answer(call)) ?? answer(call)
    }),
  )

  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return {
    calls,
    queryClient,
    now: () => state,
    setOnline: (value) => {
      online = value
      onLine.mockReturnValue(value)
    },
  }
}
