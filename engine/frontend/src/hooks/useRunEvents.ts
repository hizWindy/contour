/**
 * `useRunEvents(runId)`: the live feed of one run.
 *
 * It opens a server-sent events stream on `/api/v1/runs/{id}/events?after=<lastSeq>`. The server
 * sends one JSON `RunEvent` in each message and no `event:` line, so the hook reads every message
 * with `onmessage` and switches on `data.type` (in the reducer, `run-events.ts`).
 *
 * What it does when the connection breaks, or ends:
 *  1. It closes the stream itself (the browser's own retry would ignore a 204 and keep trying).
 *  2. It waits (right away when the last event was `run_finished`, otherwise 1 s, then 2 s, 4 s ...
 *     up to 15 s) and asks `GET /runs/{id}` for the truth.
 *  3. A run that is still going: it reopens the stream with `?after=<lastSeq>`, so no event is
 *     missed and none is counted twice (events are deduplicated by `seq`).
 *  4. A run that has ended and whose `run_finished` was seen: done, the connection is `closed`.
 *     A run that has ended but whose end was not seen: one more read of the stream, to collect
 *     what is left, then done.
 *  5. A 4xx from the poll (404 for an unknown run) stops with `error` set. A network error or a
 *     5xx keeps trying with the backoff.
 *
 * It closes on unmount, and it is safe under React StrictMode (two mounts open two streams, the
 * first one is closed again at once).
 *
 * `connection` is `live` while the stream is open, `reconnecting` while it is being (re)opened or
 * waiting to retry, and `closed` when there is nothing more to read.
 *
 * **Done is done** (PLAN-V36 T3-1, choice 11). A page that has read the run first passes it as
 * `run`. When that run has ended (done, stopped, failed or interrupted), no stream opens: the hook
 * reads the saved events in one go (`GET /runs/{id}/log`, page after page) and applies them all at
 * once, so the page shows the end state with nothing played back. A run that is still going opens
 * the live stream, as before. When the page's run goes on again (Resume sets it to queued), the
 * stream opens after the last event read; when it has ended again, one more read collects what is
 * left. Without `run` (the Assistant's research panel), it streams as before.
 */
import { useEffect, useReducer, useRef } from 'react'
import { API_BASE_URL, api, isAbort, toApiProblem, unwrap, type ApiProblem } from '@/api/client'
import type { Run, RunEvent, RunStatus } from '@/api/types'
import { isTerminalRunStatus } from '@/lib/labels'
import {
  initialRunEventsState,
  parseRunEvent,
  readRunEvent,
  runEventsReducer,
  type RunEventsState,
} from './run-events'

export {
  describeEvent,
  foldRunEvents,
  initialRunEventsState,
  parseRunEvent,
  runEventsReducer,
  type FeedContext,
  type FeedItem,
  type FeedTone,
  type RunEventsAction,
  type RunEventsState,
  type SliceState,
  type SweepState,
  type ToppedUp,
} from './run-events'

export type RunConnection = 'live' | 'reconnecting' | 'closed'

export interface UseRunEventsOptions {
  /** Pass `false` to keep the stream closed (for example while the run id is not known yet). */
  enabled?: boolean
  /** The first wait before a retry, in milliseconds. It doubles each time. Default 1000. */
  backoffMs?: number
  /** The longest wait before a retry, in milliseconds. Default 15000. */
  maxBackoffMs?: number
  /**
   * Change it to open the stream again: after Resume, a run that had ended goes on, but a stream
   * that saw its end stays closed. The new stream asks only for the events after the last one read.
   */
  restartKey?: number
  /**
   * The run as the page read it (PLAN-V36 T3-1). When it has ended, its events are read in one go
   * and no stream opens. Pass the page's own fresh read, so a run that ended while the page was
   * away is never played back. Left out: the stream opens, as before.
   */
  run?: Run | null
}

export interface UseRunEventsResult {
  state: RunEventsState
  connection: RunConnection
  /** The run's status: from the last poll when the run has ended, otherwise from the events. */
  status: RunStatus | null
  /** The run as the last poll saw it. `null` until the stream has broken once. */
  run: Run | null
  /** Set when the run could not be read (for example 404, an unknown run). */
  error: ApiProblem | null
  /** True while the saved events of an ended run are being read, before the first read is in. */
  reading: boolean
}

interface Store {
  runId: string | null
  state: RunEventsState
  connection: RunConnection
  run: Run | null
  error: ApiProblem | null
  /** True once an ended run's saved events have been read. */
  read: boolean
}

type StoreAction = { runId: string } & (
  | { type: 'event'; event: RunEvent }
  | { type: 'events'; events: readonly RunEvent[]; run: Run }
  | { type: 'connection'; connection: RunConnection }
  | { type: 'run'; run: Run }
  | { type: 'stream' }
  | { type: 'error'; error: ApiProblem }
)

/** What the stream and the poll report. The hook adds the run id. */
type StoreMessage = StoreAction extends infer A
  ? A extends unknown
    ? Omit<A, 'runId'>
    : never
  : never

function freshStore(runId: string | null): Store {
  return {
    runId,
    state: initialRunEventsState,
    connection: 'reconnecting',
    run: null,
    error: null,
    read: false,
  }
}

function storeReducer(store: Store, action: StoreAction): Store {
  // An action for a run id that is no longer the current one starts over from nothing.
  const base = store.runId === action.runId ? store : freshStore(action.runId)
  switch (action.type) {
    case 'event': {
      const state = runEventsReducer(base.state, { type: 'event', event: action.event })
      if (state === base.state) {
        return base
      }
      // A resumed run goes on: the poll that read it as ended no longer holds, so the status
      // follows the events again.
      const run = action.event.type === 'run_resumed' ? null : base.run
      return { ...base, state, run, connection: 'live' }
    }
    case 'events': {
      // An ended run's saved events, all at once: one new state, one render, nothing played back.
      const state = action.events.reduce(
        (folded, event) => runEventsReducer(folded, { type: 'event', event }),
        base.state,
      )
      return { ...base, state, run: action.run, error: null, connection: 'closed', read: true }
    }
    case 'connection':
      return base.connection === action.connection
        ? base
        : { ...base, connection: action.connection }
    case 'run':
      return { ...base, run: action.run, error: null }
    case 'stream':
      // The page's run goes on (a Resume, here or by someone else): an ended run kept from an
      // earlier read no longer holds, so the status follows the events (PLAN-V36 T3-5).
      return base.run === null ? base : { ...base, run: null }
    case 'error':
      return { ...base, error: action.error }
  }
}

const DEFAULT_BACKOFF_MS = 1000
const DEFAULT_MAX_BACKOFF_MS = 15_000
/** The most the log route gives in one page. */
const LOG_PAGE = 200
/** At most this many pages (40,000 events): far more than any run has, so a loop always ends. */
const LOG_MAX_PAGES = 200

export function useRunEvents(
  runId: string | null | undefined,
  options: UseRunEventsOptions = {},
): UseRunEventsResult {
  const enabled = (options.enabled ?? true) && typeof runId === 'string' && runId !== ''
  const backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS
  const maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS
  const restartKey = options.restartKey ?? 0
  // The page's run, when it has ended: read the log, don't stream. Kept in a ref (set by the first
  // effect, which runs before the one below), so a new read of the same ended run doesn't start
  // the effect again; only the change from going to ended does.
  const given = options.run ?? null
  const ended = given !== null && given.id === runId && isTerminalRunStatus(given.status)
  const endedRun = useRef<Run | null>(null)
  useEffect(() => {
    endedRun.current = ended ? given : null
  })

  const [store, dispatch] = useReducer(storeReducer, null, () => freshStore(runId ?? null))
  // The highest seq read for a run. It outlives an effect run, so a second mount asks for
  // `?after=<lastSeq>` and not for everything again.
  const seen = useRef<{ runId: string | null; seq: number }>({ runId: null, seq: 0 })

  useEffect(() => {
    if (!enabled || !runId) {
      return undefined
    }
    if (seen.current.runId !== runId) {
      seen.current = { runId, seq: 0 }
    }
    const progress = seen.current

    let disposed = false
    let source: EventSource | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined
    let attempt = 0
    let finishedSeen = false
    let reopenedAfterEnd = false

    const send = (message: StoreMessage): void => {
      if (!disposed) {
        dispatch({ runId, ...message })
      }
    }

    const stop = (): void => {
      source?.close()
      source = null
      send({ type: 'connection', connection: 'closed' })
    }

    const open = (): void => {
      if (disposed) {
        return
      }
      const url = `${API_BASE_URL}/runs/${encodeURIComponent(runId)}/events?after=${progress.seq}`
      const stream = new EventSource(url)
      source = stream
      stream.onopen = () => {
        attempt = 0
        send({ type: 'connection', connection: 'live' })
      }
      stream.onmessage = (message: MessageEvent) => {
        const event = parseRunEvent(typeof message.data === 'string' ? message.data : '')
        if (!event || event.seq <= progress.seq) {
          return
        }
        progress.seq = event.seq
        attempt = 0
        finishedSeen = event.type === 'run_finished'
        send({ type: 'event', event })
      }
      stream.onerror = () => {
        // The stream broke, or ended. Close it so the browser does not retry by itself.
        stream.close()
        if (source === stream) {
          source = null
        }
        streamEnded()
      }
    }

    const streamEnded = (): void => {
      if (disposed) {
        return
      }
      send({ type: 'connection', connection: 'reconnecting' })
      const delay = finishedSeen ? 0 : Math.min(backoffMs * 2 ** attempt, maxBackoffMs)
      attempt += 1
      timer = setTimeout(() => {
        void check()
      }, delay)
    }

    /**
     * An ended run: its saved events after the last one read, page after page, then all at once.
     * A network error or a 5xx tries again with the backoff; a 4xx stops with `error` set.
     */
    const readLog = async (run: Run): Promise<void> => {
      controller = new AbortController()
      const events: RunEvent[] = []
      let after = progress.seq
      try {
        for (let page = 0; page < LOG_MAX_PAGES; page += 1) {
          const log = unwrap(
            await api.GET('/runs/{run_id}/log', {
              params: { path: { run_id: runId }, query: { after, limit: LOG_PAGE } },
              signal: controller.signal,
            }),
          )
          let last = after
          for (const item of log.items as unknown[]) {
            const event = readRunEvent(item)
            if (event && event.seq > last) {
              events.push(event)
              last = event.seq
            }
          }
          if (log.items.length < LOG_PAGE || last <= after || last >= log.last_seq) {
            break
          }
          after = last
        }
      } catch (error) {
        if (disposed || isAbort(error)) {
          return
        }
        const problem = toApiProblem(error)
        send({ type: 'error', error: problem })
        if (problem.status >= 400 && problem.status < 500 && problem.status !== 429) {
          send({ type: 'connection', connection: 'closed' })
          return
        }
        const delay = Math.min(backoffMs * 2 ** attempt, maxBackoffMs)
        attempt += 1
        timer = setTimeout(() => {
          void readLog(run)
        }, delay)
        return
      }
      if (disposed) {
        return
      }
      const lastSeq = events.at(-1)?.seq
      if (lastSeq !== undefined) {
        progress.seq = lastSeq
      }
      send({ type: 'events', events, run })
    }

    const check = async (): Promise<void> => {
      controller = new AbortController()
      let run: Run
      try {
        // Until PLAN-V16 M1: the run's new fields are in `v16.ts`.
        run = unwrap(
          await api.GET('/runs/{run_id}', {
            params: { path: { run_id: runId } },
            signal: controller.signal,
          }),
        )
      } catch (error) {
        if (disposed || isAbort(error)) {
          return
        }
        const problem = toApiProblem(error)
        send({ type: 'error', error: problem })
        const permanent = problem.status >= 400 && problem.status < 500 && problem.status !== 429
        if (permanent) {
          stop()
        } else {
          streamEnded()
        }
        return
      }
      if (disposed) {
        return
      }
      send({ type: 'run', run })
      if (isTerminalRunStatus(run.status)) {
        if (finishedSeen || reopenedAfterEnd) {
          stop()
          return
        }
        // The run is over but its end was not read. Read what is left once.
        reopenedAfterEnd = true
      } else {
        reopenedAfterEnd = false
      }
      open()
    }

    const over = endedRun.current
    if (over) {
      send({ type: 'connection', connection: 'closed' })
      void readLog(over)
    } else {
      send({ type: 'stream' })
      open()
    }

    return () => {
      disposed = true
      source?.close()
      source = null
      if (timer !== undefined) {
        clearTimeout(timer)
      }
      controller?.abort()
    }
  }, [enabled, runId, backoffMs, maxBackoffMs, restartKey, ended])

  const current = store.runId === (runId ?? null) ? store : freshStore(runId ?? null)
  const polled = current.run
  const status =
    polled && isTerminalRunStatus(polled.status)
      ? polled.status
      : (current.state.status ?? polled?.status ?? null)

  return {
    state: current.state,
    connection: enabled ? current.connection : 'closed',
    status,
    run: polled,
    error: current.error,
    reading: enabled && ended && !current.read,
  }
}
