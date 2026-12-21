/**
 * A made-up server for Actions' tests (only tests load it): Sam Sample signed in with a tick, and
 * the reads, the changes, several at once and the task check answered from `fixtures.ts`, the way
 * the backend keeps them, so the next read says what a change did. Each test changes what it needs.
 */
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { Feature } from '@/auth/can'
import { SAMPLE_USER } from '@/test/fake-auth'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient } from '@/test/render'
import {
  actionsState,
  changeManyOn,
  changeOn,
  checked,
  inviteOn,
  pageOf,
  SAM,
  type ActionsState,
  type Person,
  type Refusal,
} from './fixtures'
import type { TasksChecked } from './queries'

export const BASE = '/api/v1/strategy-meeting/actions'
export const JOIN: Feature = 'strategy_meeting.join'
export const RUN: Feature = 'strategy_meeting.run'

/** Someone signed in with these ticks. */
export function signedIn(
  person: Person,
  role: 'staff' | 'viewer' | 'admin' = 'staff',
  features: Feature[] = [JOIN],
): SignIn {
  return {
    state: 'signed_in',
    user: {
      ...SAMPLE_USER,
      id: person.id,
      name: person.name,
      role,
      apps: ['strategy_meeting'],
      features,
    },
  }
}

/** Sam Sample, signed in with these ticks. */
export function sam(
  role: 'staff' | 'viewer' | 'admin' = 'staff',
  features: Feature[] = [JOIN],
): SignIn {
  return signedIn(SAM, role, features)
}

export interface ActionsServer {
  state?: ActionsState
  signIn?: SignIn
  /** Refuses one action's change, like HubSpot writing off. */
  refuse?: (id: string, change: string) => Refusal | null
  /** The task check's answer. */
  check?: TasksChecked
  /** Send the invite books, then the tick is refused (sending to HubSpot is off). */
  inviteNotTicked?: boolean
  /** Send the invite answers only once this settles, to see the pop-up while Calendar books. */
  inviteWait?: Promise<unknown>
}

function problem(refusal: Refusal): Response {
  return Response.json(
    { title: refusal.title, status: refusal.status, code: refusal.code, detail: refusal.detail },
    { status: refusal.status },
  )
}

export function serveActions(options: ActionsServer = {}) {
  const signIn = options.signIn ?? sam()
  const user = signIn.state === 'signed_in' ? signIn.user : null
  const state =
    options.state ??
    actionsState({
      viewer: user?.role === 'viewer',
      canRun: user?.features.includes(RUN) ?? false,
    })
  const answers: Record<string, unknown> = {
    '/api/v1/auth/me': () => Response.json({ auth_required: true, user, session: null }),
    [BASE]: (call: Call) => {
      const search = new URLSearchParams(call.search)
      const view = search.get('view') === 'everyone' ? 'everyone' : 'mine'
      const tab = search.get('tab')
      return Response.json(
        pageOf(state, view, tab === 'later' || tab === 'done' ? tab : 'now', search.get('q') ?? ''),
      )
    },
    [`${BASE}/check`]: () => Response.json(options.check ?? checked()),
    [`${BASE}/bulk`]: (call: Call) => {
      const body = call.body as { change: 'done' | 'close' | 'reopen'; ids: string[] }
      return Response.json(
        changeManyOn(
          state,
          body.change,
          body.ids,
          (id) => options.refuse?.(id, body.change) ?? null,
        ),
      )
    },
  }
  for (const action of state.rows) {
    // Send the invite (T6-5): a refusal (`refuse`, as "invite"), or booked and then ticked.
    answers[`${BASE}/${action.id}/invite`] = (call: Call) => {
      const answer = (): Response => {
        const refused = options.refuse?.(action.id, 'invite')
        if (refused) return problem(refused)
        const body = call.body as { starts_at: string }
        const sent = inviteOn(state, action.id, body.starts_at, !options.inviteNotTicked)
        return 'status' in sent ? problem(sent) : Response.json(sent)
      }
      return options.inviteWait ? options.inviteWait.then(answer) : answer()
    }
    for (const change of ['done', 'close', 'reopen', 'not-yet'] as const) {
      answers[`${BASE}/${action.id}/${change}`] = () => {
        const refused = options.refuse?.(action.id, change)
        if (refused) return problem(refused)
        const answer = changeOn(state, action.id, change)
        return 'status' in answer ? problem(answer) : Response.json(answer)
      }
    }
  }
  const calls = mockApi(answers)
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return { calls, queryClient, state }
}

/** The changes sent, as "POST /id/done" or "POST /bulk", without the reads and the check. */
export function changesSent(calls: readonly Call[]): string[] {
  return calls
    .filter(
      (call) =>
        call.method === 'POST' && call.path.startsWith(BASE) && !call.path.endsWith('/check'),
    )
    .map((call) => `POST ${call.path.slice(BASE.length)}`)
}
