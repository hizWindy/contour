/**
 * Where the meeting's week is (`GET /strategy-meeting/now`), made up for the tests: the meeting on
 * Tuesday 22 Dec 2026 at 9:00 am in Melbourne, the day before it, with 12 of 18 key projects ready,
 * 2 of my updates to check and A$3.3M this quarter. Each test changes what it needs. With a person
 * by their ticks, and a fake server that answers where the week is. Only tests load it.
 */
import type { SignIn } from '@/api/hooks/auth'
import type { StrategyNow } from '@/api/hooks/strategy-meeting'
import { queryKeys } from '@/api/query'
import type { Feature } from '@/auth/can'
import { SAMPLE_USER } from '@/test/fake-auth'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient } from '@/test/render'

export const NOW_PATH = '/api/v1/strategy-meeting/now'

/** Monday 21 Dec 2026, the day before the meeting, in Melbourne. */
export const DAY_BEFORE = '2026-12-21'
/** Tuesday 22 Dec 2026, the meeting's day. */
export const MEETING_DAY = '2026-12-22'

export function strategyNow(change: Partial<StrategyNow> = {}): StrategyNow {
  return {
    phase: 'day_before',
    meeting_on: MEETING_DAY,
    // 9:00 am in Melbourne (AEDT, UTC+11).
    meeting_at: '2026-12-21T22:00:00Z',
    meeting_open: false,
    projects: 18,
    ready: 12,
    people: 6,
    people_ready: 4,
    mine: 2,
    mine_ready: 0,
    to_check: 2,
    minutes_to_send: false,
    my_actions_this_week: 3,
    can_run: false,
    ready_words: 'Ready means updated, or nothing new since the last update.',
    // This quarter's key projects, BD and CR, as Key projects adds them up (Part 7).
    quarter_cents: 330_000_000,
    ...change,
  }
}

/** Jo Sample, signed in with these ticks. */
export function strategyPerson(role: 'staff' | 'viewer' | 'admin', features: Feature[]): SignIn {
  return {
    state: 'signed_in',
    user: {
      ...SAMPLE_USER,
      name: 'Jo Sample',
      role,
      apps: features.length > 0 ? ['strategy_meeting'] : [],
      features,
    },
  }
}

/** A fake server for this person, where the week is `now`, and a client that knows them. */
export function serveNow(signIn: SignIn, now: StrategyNow = strategyNow()) {
  const calls = mockApi({
    '/api/v1/auth/me': () =>
      Response.json({
        auth_required: true,
        user: signIn.state === 'signed_in' ? signIn.user : null,
        session: null,
      }),
    [NOW_PATH]: now,
  })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return { calls, queryClient }
}

/** The requests that aren't the sign-in's own. */
export function askedPaths(calls: readonly Call[]): string[] {
  return calls.filter((call) => call.path !== '/api/v1/auth/me').map((call) => call.path)
}
