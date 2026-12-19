/**
 * Whether the website can talk to Contour's server right now (PLAN-V15 T2-2, T2-4).
 *
 * One small store per query client holds the state: `online`, `offline` (the browser says so),
 * `updating` (a deploy: the proxy answers 502, 503 or 504 with no JSON, or the backend says it is
 * `starting`) or `unreachable` (a network error while the browser is online). Every failed query
 * and change feeds it (`createQueryClient` wires the caches), and any good answer puts it back to
 * `online`. The connection bar and the full error pages read it, so a page never has to.
 *
 * When the state comes back to `online`, the reads that failed run again by themselves. That is
 * how the account menu comes back after a deploy without a reload: `/auth/me` is one of them.
 *
 * A single slow answer (`timeout`) or a busy server (`busy`) is not a connection problem: the page
 * that asked shows it, and the rest of the site carries on.
 *
 * `resetting` is the demo site's own (PLAN-V39 choice 12): while its samples reset, every request
 * but the health route answers 503 `demo_resetting`. It is not an error. The bar says so in one
 * calm line and asks again every 10 seconds, and when the reset is done every read on screen is
 * asked again, because every sample changed. Live never sends that code.
 */
import { onlineManager, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import {
  api,
  apiPastReset,
  demoResetSeen,
  isApiProblem,
  problemFromResponse,
  type ApiProblem,
} from './client'

export type ConnectionState = 'online' | 'offline' | 'updating' | 'unreachable' | 'resetting'

/**
 * What kind of failure a thrown value is. `answer` is any other answer from the server (a 403, a
 * 404, a 409, a 422): the connection is fine. `null` is anything that isn't a failed call.
 */
export type ProblemKind =
  'offline' | 'unreachable' | 'timeout' | 'updating' | 'busy' | 'resetting' | 'server' | 'answer'

/** The server's code while the demo site resets its samples (PLAN-V39 choice 12). */
export const DEMO_RESETTING = 'demo_resetting'

/** How long between two checks while the server can't be reached or is updating. */
export const RETRY_EVERY_MS = 10_000

export function problemKind(error: unknown): ProblemKind | null {
  if (!isApiProblem(error)) {
    return null
  }
  return kindOf(error)
}

function kindOf(problem: ApiProblem): ProblemKind {
  switch (problem.code) {
    case 'offline':
    case 'unreachable':
    case 'timeout':
    case 'updating':
      return problem.code
  }
  if (problem.status === 503 && problem.code === 'busy') {
    return 'busy'
  }
  if (problem.status === 503 && problem.code === 'starting') {
    return 'updating'
  }
  if (problem.status === 503 && problem.code === DEMO_RESETTING) {
    return 'resetting'
  }
  if (problem.status >= 500 && problem.status !== 501) {
    return 'server'
  }
  return 'answer'
}

/** The state a failure puts the connection in, or `null` when the connection is fine. */
function stateFor(kind: ProblemKind | null): Exclude<ConnectionState, 'online'> | null {
  return kind === 'offline' || kind === 'unreachable' || kind === 'updating' || kind === 'resetting'
    ? kind
    : null
}

export interface ConnectionSnapshot {
  state: ConnectionState
  /** When the next automatic check runs (ms since 1970), while one is waiting. */
  nextCheckAt: number | null
  /** A full error page says it already, so the bar hides. */
  fullPage: boolean
}

/** The store. Made by `connectionOf`, one per query client. */
export class Connection {
  private snapshot: ConnectionSnapshot = { state: 'online', nextCheckAt: null, fullPage: false }
  private readonly listeners = new Set<() => void>()
  private checking: Promise<boolean> | null = null
  private pages = 0
  private readonly onBack: (from: ConnectionState) => void

  /** `onBack` is told the state the connection came back from, like `resetting`. */
  constructor(onBack: (from: ConnectionState) => void) {
    this.onBack = onBack
  }

  readonly get = (): ConnectionSnapshot => this.snapshot

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private publish(snapshot: ConnectionSnapshot): void {
    this.snapshot = snapshot
    for (const listener of this.listeners) {
      listener()
    }
  }

  /** Moves to `state`. Back to `online` from anything else runs the failed reads again. */
  set(state: ConnectionState, nextCheckAt: number | null = null): void {
    const was = this.snapshot
    const at = state === 'online' ? null : nextCheckAt
    if (was.state === state && was.nextCheckAt === at) {
      return
    }
    this.publish({ ...was, state, nextCheckAt: at })
    if (was.state !== 'online' && state === 'online') {
      this.onBack(was.state)
    }
  }

  /**
   * A full error page is on screen (T2-4), so the thin bar keeps quiet instead of saying the same
   * thing twice. Returns the release, for when the page goes.
   */
  claimPage(): () => void {
    this.pages += 1
    this.publish({ ...this.snapshot, fullPage: true })
    let released = false
    return () => {
      if (released) return
      released = true
      this.pages -= 1
      this.publish({ ...this.snapshot, fullPage: this.pages > 0 })
    }
  }

  /** A failed query or change. Only the connection's own failures change the state. */
  readonly noteError = (error: unknown): void => {
    const next = stateFor(problemKind(error))
    if (next && next !== this.snapshot.state) {
      this.set(next)
    }
  }

  /**
   * Any good answer: the server is there. Not while the demo resets: the health check stays open
   * then, so a good answer says nothing until a call that waits behind the reset gets through
   * (`demoResetSeen`). Ending it early asked every read again, in a loop.
   */
  readonly noteSuccess = (): void => {
    if (this.snapshot.state === 'resetting' && demoResetSeen()) return
    this.set('online')
  }

  /**
   * Asks the server's health route once. True when it answered (any answer that isn't a
   * connection failure), and the state is then `online`. One check at a time.
   *
   * While the demo resets, the health route stays open, so it asks who is signed in instead: that
   * waits behind the reset as every page's reads do, and any other answer means the reset is done.
   */
  check(): Promise<boolean> {
    this.checking ??= this.askHealth().finally(() => {
      this.checking = null
    })
    return this.checking
  }

  private async askHealth(): Promise<boolean> {
    if (!onlineManager.isOnline()) {
      this.set('offline')
      return false
    }
    let failure: Exclude<ConnectionState, 'online'> | null = null
    try {
      const { response, error } =
        this.snapshot.state === 'resetting'
          ? await apiPastReset.GET('/auth/me')
          : await api.GET('/health')
      if (!response.ok) {
        failure = stateFor(problemKind(problemFromResponse(response, error)))
      }
    } catch (error) {
      failure = stateFor(problemKind(error)) ?? 'unreachable'
    }
    if (failure === null) {
      // The server answered. A 503 with JSON (its database is out of reach) is still an answer:
      // each page says what it couldn't load.
      this.set('online')
      return true
    }
    this.set(failure)
    return false
  }
}

const connections = new WeakMap<QueryClient, Connection>()

/** The reads that failed and are on screen now, asked again ("Try again" on an error box). */
export function runFailedReadsAgain(client: QueryClient): void {
  void client.refetchQueries({
    type: 'active',
    predicate: (query) => query.state.status === 'error',
  })
}

/** The store for this query client, made on first use. */
export function connectionOf(client: QueryClient): Connection {
  let connection = connections.get(client)
  if (!connection) {
    connection = new Connection((from) => {
      // After the demo's reset every sample changed, so every read on screen is asked again, not
      // only the ones that failed (PLAN-V39 choice 12).
      if (from === 'resetting') void client.invalidateQueries()
      else runFailedReadsAgain(client)
    })
    connections.set(client, connection)
  }
  return connection
}

/** The connection's state, for a part that only reads it. */
export function useConnection(): ConnectionSnapshot {
  const connection = connectionOf(useQueryClient())
  return useSyncExternalStore(connection.subscribe, connection.get, connection.get)
}

/**
 * The state, plus the automatic checks. One part runs them at a time: the connection bar inside
 * the app frame, or a full error page shown without the frame (`active` is false for the others):
 * - the browser going offline sets `offline`; coming back online checks the server at once;
 * - while `updating`, `unreachable` or `resetting`, the server is checked every 10 seconds;
 * - back to `online`, the failed reads run again (`Connection.set`).
 */
export function useConnectionWatch(active = true): ConnectionSnapshot & { checkNow: () => void } {
  const connection = connectionOf(useQueryClient())
  const snapshot = useSyncExternalStore(connection.subscribe, connection.get, connection.get)

  useEffect(() => {
    if (!active) return
    if (!onlineManager.isOnline()) {
      connection.set('offline')
    }
    return onlineManager.subscribe((online) => {
      if (online) {
        void connection.check()
      } else {
        connection.set('offline')
      }
    })
  }, [connection, active])

  const { state } = snapshot
  useEffect(() => {
    if (!active || (state !== 'updating' && state !== 'unreachable' && state !== 'resetting')) {
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const wait = (): void => {
      const at = Date.now() + RETRY_EVERY_MS
      connection.set(state, at)
      timer = setTimeout(() => {
        void connection.check().then((back) => {
          if (!back && !stopped && connection.get().state === state) {
            wait()
          }
        })
      }, RETRY_EVERY_MS)
    }
    wait()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [connection, state, active])

  return {
    ...snapshot,
    checkNow: () => {
      void connection.check()
    },
  }
}
