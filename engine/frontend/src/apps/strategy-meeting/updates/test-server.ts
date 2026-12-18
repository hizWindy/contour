/**
 * A made-up server for Status updates' tests (only tests load it): Sam Sample signed in with
 * either tick, and the reads, the changes, the check, the save and Remind answered from
 * `fixtures.ts`, the way the backend keeps them. A save makes its cards ready, so the page read
 * again shows them up to date. Each test changes what it needs.
 */
import { vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type {
  SavePick,
  StrategyTeam,
  StrategyUpdate,
  StrategyUpdateEdit,
  StrategyUpdates,
} from '@/api/hooks/strategy-updates'
import { queryKeys } from '@/api/query'
import type { Feature } from '@/auth/can'
import { SAMPLE_USER } from '@/test/fake-auth'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient } from '@/test/render'
import {
  applyEdit,
  DAY_BEFORE,
  pageAfter,
  previewOf,
  SAM,
  savedOf,
  teamPage,
  updatesCount,
  updatesPage,
} from './fixtures'
import { needsCheck } from './use-save'

export const BASE = '/api/v1/strategy-meeting/updates'
export const JOIN: Feature = 'strategy_meeting.join'
export const RUN: Feature = 'strategy_meeting.run'
/** 4:00 pm the day before the meeting, in Melbourne. */
export const AFTERNOON = new Date('2026-12-21T05:00:00Z')

/** Sam Sample, signed in with these ticks, and linked to a HubSpot user unless said. */
export function sam(
  role: 'staff' | 'viewer' | 'admin' = 'staff',
  features: Feature[] = [JOIN],
  hubspot: 'linked' | 'none' | 'not_set' = 'linked',
): SignIn {
  return {
    state: 'signed_in',
    user: {
      ...SAMPLE_USER,
      id: SAM.id,
      name: SAM.name,
      role,
      apps: ['strategy_meeting'],
      features,
      hubspot,
    },
  }
}

/** The page's day, without stopping its timers: the words say "tomorrow" for the meeting. */
export function onTheDayBefore(): void {
  vi.useFakeTimers({ toFake: ['Date'], now: AFTERNOON })
}

/** What the made-up server holds now: a test's own answer may change it. */
export interface ServerState {
  page: StrategyUpdates
  team: StrategyTeam
}

type OwnAnswer = (call: Call, state: ServerState) => Response | undefined

export interface UpdatesServer {
  page?: StrategyUpdates
  team?: StrategyTeam
  signIn?: SignIn
  /** Answers the check its own way, like a card it can't save now. */
  preview?: OwnAnswer
  /** Answers the save its own way, like HubSpot not answering. */
  save?: OwnAnswer
  /** Answers a change its own way, like someone else's change first. */
  patch?: OwnAnswer
  /** Each change waits for this before it is kept and answered, as on a slow connection. */
  slow?: () => Promise<void>
  remind?: OwnAnswer
  /** A call this gives a promise for waits for it, then is answered as usual (any route). */
  held?: (call: Call) => Promise<void> | undefined
}

/**
 * Holds every call `matches` picks until the test lets it go, oldest first: `held` for
 * `serveUpdates`, so a test sees a button while its call is on its way.
 */
export function holdCalls(matches: (call: Call) => boolean) {
  const waiting: (() => void)[] = []
  return {
    held: (call: Call): Promise<void> | undefined =>
      matches(call)
        ? new Promise<void>((go) => {
            waiting.push(go)
          })
        : undefined,
    /** Lets the oldest call still waiting go on. */
    release: () => {
      waiting.shift()?.()
    },
  }
}

/** Changes that wait until the test lets each one go, in order: `slow` for `serveUpdates`. */
export function slowChanges() {
  const waiting: (() => void)[] = []
  return {
    slow: () =>
      new Promise<void>((go) => {
        waiting.push(go)
      }),
    /** Lets the oldest change still waiting go on. */
    release: () => {
      waiting.shift()?.()
    },
  }
}

function picks(call: Call): SavePick[] {
  return (call.body as { items: SavePick[] }).items
}

export function serveUpdates(options: UpdatesServer = {}) {
  const signIn = options.signIn ?? sam()
  const state: ServerState = {
    page: options.page ?? updatesPage(),
    team: options.team ?? teamPage(),
  }
  const card = (id: string): StrategyUpdate | undefined =>
    state.page.items.find((item) => item.project_id === id)
  const byIds = (call: Call) =>
    picks(call)
      .map((pick) => card(pick.project_id))
      .filter((item): item is StrategyUpdate => item !== undefined)

  const answers: Record<string, unknown> = {
    '/api/v1/auth/me': () =>
      Response.json({
        auth_required: true,
        user: signIn.state === 'signed_in' ? signIn.user : null,
        session: null,
      }),
    [BASE]: () => Response.json(state.page),
    [`${BASE}/team`]: () => Response.json(state.team),
    [`${BASE}/count`]: () =>
      Response.json(updatesCount(state.page.items.filter(needsCheck).length)),
    [`${BASE}/preview`]: (call: Call) =>
      options.preview?.(call, state) ?? Response.json(previewOf(byIds(call))),
    [`${BASE}/save`]: (call: Call) => {
      const own = options.save?.(call, state)
      if (own) return own
      const cards = byIds(call)
      state.page = pageAfter(
        state.page,
        cards.map((item) => item.project_id),
      )
      return Response.json(savedOf(cards))
    },
    [`${BASE}/remind`]: (call: Call) => {
      const own = options.remind?.(call, state)
      if (own) return own
      const personId = (call.body as { person_id: string }).person_id
      state.team = {
        ...state.team,
        rows: state.team.rows.map((row) =>
          row.person.id === personId ? { ...row, reminded_today: true, can_remind: false } : row,
        ),
      }
      const person = state.team.rows.find((row) => row.person.id === personId)?.person
      return Response.json({ person, reminded_on: DAY_BEFORE })
    },
  }
  for (const item of state.page.items) {
    const keep = (call: Call): Response | undefined => {
      const before = card(item.project_id)
      if (!before) return undefined
      const body = call.body as StrategyUpdateEdit
      // As the server: a next action and "No next action" in one change is refused.
      if (body.no_next_action === true && body.next_action !== undefined) {
        return problem(422, 'invalid', 'Choose a next action or no next action, not both.')
      }
      const after = applyEdit(before, body)
      state.page = {
        ...state.page,
        items: state.page.items.map((each) =>
          each.project_id === after.project_id ? after : each,
        ),
      }
      return Response.json(after)
    }
    answers[`${BASE}/${item.project_id}`] = (call: Call) => {
      const own = options.patch?.(call, state)
      if (own) return own
      const slow = options.slow
      if (slow) {
        return slow().then(
          () => keep(call) ?? Response.json({ title: 'Not found', status: 404 }, { status: 404 }),
        )
      }
      return keep(call)
    }
  }
  const held = options.held
  if (held) {
    for (const [path, answer] of Object.entries(answers)) {
      if (typeof answer !== 'function') continue
      const own = answer as (call: Call) => unknown
      answers[path] = (call: Call) => {
        const wait = held(call)
        return wait ? wait.then(() => own(call)) : own(call)
      }
    }
  }
  const calls = mockApi(answers)
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return { calls, queryClient, state }
}

/** The calls to the updates' own routes, as "METHOD path", without the reads. */
export function writes(calls: readonly Call[]): string[] {
  return calls
    .filter((call) => call.method !== 'GET' && call.path.startsWith(BASE))
    .map((call) => `${call.method} ${call.path.slice(BASE.length) || '/'}`)
}

/** A problem as the backend words it. */
export function problem(status: number, code: string, detail: string): Response {
  return Response.json({ title: 'Not saved', status, code, detail }, { status })
}
