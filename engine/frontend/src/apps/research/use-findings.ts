/**
 * `useFindings(reportId, options)`: a research's findings as they arrive (PLAN-V29 T3-3, choice
 * 21), from `GET /companies/research/reports/{id}/findings`. That route relays the run's own
 * events for everyone with the Research tick, with or without the Lead Finder's: each `finding`,
 * then `company_done` (or `company_failed`, `company_skipped`) and `run_finished`. It is the run's
 * feed, so the run page's reducer reads it (`hooks/run-events.ts`): one event a message, deduped by
 * its `seq`.
 *
 * The report is the truth, not the stream: the page passes `check`, which reads the report again
 * and says whether it is still running.
 *
 *  1. The stream breaks or ends (the server answers 204 once the run is over with nothing left to
 *     replay, and the browser reads that as an error). The hook closes it, so the browser never
 *     retries by itself, and waits: at once after `run_finished`, else 1 s, then 2 s, 4 s ... up to
 *     15 s.
 *  2. It asks `check`. Still running (or not known, for a server out of reach): it opens the stream
 *     again after the last `seq` read, so no finding is missed and none shows twice. Over: done,
 *     the page shows the report. Lost (the report answers 4xx): done, and `lost` says so.
 *
 * It closes when `enabled` goes false (the report is done), on unmount, and under StrictMode's
 * second mount.
 */
import { useEffect, useEffectEvent, useReducer, useRef } from 'react'
import { API_BASE_URL } from '@/api/client'
import type { RunEvent } from '@/api/types'
import {
  initialRunEventsState,
  parseRunEvent,
  runEventsReducer,
  type RunEventsState,
} from '@/hooks/run-events'

/** What `check` found: the report still runs (or its state isn't known yet), it is over, or gone. */
export type FindingsCheck = 'running' | 'over' | 'lost'

export interface UseFindingsOptions {
  /** Open the stream while true: the report is running. */
  enabled: boolean
  /** Reads the report again. */
  check: () => Promise<FindingsCheck>
  /** The first wait before a retry, in milliseconds. It doubles each time. Default 1000. */
  backoffMs?: number
  /** The longest wait before a retry, in milliseconds. Default 15000. */
  maxBackoffMs?: number
}

export type FindingsConnection = 'live' | 'reconnecting' | 'closed'

export interface UseFindingsResult {
  state: RunEventsState
  connection: FindingsConnection
  /** The report could no longer be read while it ran (a 4xx). */
  lost: boolean
}

/** The stream's address: the events after the last one read. */
export function findingsUrl(reportId: string, after: number): string {
  return `${API_BASE_URL}/companies/research/reports/${encodeURIComponent(reportId)}/findings?after=${String(after)}`
}

interface Store {
  reportId: string
  state: RunEventsState
  connection: FindingsConnection
  lost: boolean
}

type Action = { reportId: string } & (
  | { type: 'event'; event: RunEvent }
  | { type: 'connection'; connection: FindingsConnection }
  | { type: 'lost' }
)

function fresh(reportId: string): Store {
  return { reportId, state: initialRunEventsState, connection: 'reconnecting', lost: false }
}

function reduce(store: Store, action: Action): Store {
  // An action for another report starts over from nothing.
  const base = store.reportId === action.reportId ? store : fresh(action.reportId)
  switch (action.type) {
    case 'event': {
      const state = runEventsReducer(base.state, { type: 'event', event: action.event })
      return state === base.state ? base : { ...base, state, connection: 'live' }
    }
    case 'connection':
      return base.connection === action.connection
        ? base
        : { ...base, connection: action.connection }
    case 'lost':
      return { ...base, lost: true, connection: 'closed' }
  }
}

const DEFAULT_BACKOFF_MS = 1000
const DEFAULT_MAX_BACKOFF_MS = 15_000

export function useFindings(reportId: string, options: UseFindingsOptions): UseFindingsResult {
  const enabled = options.enabled && reportId !== ''
  const backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS
  const maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS
  const [store, dispatch] = useReducer(reduce, reportId, fresh)
  // The highest seq read for a report. It outlives an effect run, so a second mount, or the stream
  // opened again, asks only for what came after it.
  const seen = useRef<{ reportId: string; seq: number }>({ reportId: '', seq: 0 })
  const check = useEffectEvent(() => options.check())

  useEffect(() => {
    if (!enabled) return undefined
    if (seen.current.reportId !== reportId) seen.current = { reportId, seq: 0 }
    const progress = seen.current
    let disposed = false
    let source: EventSource | null = null
    let timer: number | undefined
    let attempt = 0
    let finishedSeen = false

    const send = (
      action:
        | { type: 'event'; event: RunEvent }
        | { type: 'connection'; connection: FindingsConnection }
        | { type: 'lost' },
    ): void => {
      if (!disposed) dispatch({ reportId, ...action })
    }

    const close = (stream: EventSource): void => {
      stream.close()
      if (source === stream) source = null
    }

    const open = (): void => {
      if (disposed) return
      const stream = new EventSource(findingsUrl(reportId, progress.seq))
      source = stream
      stream.onopen = () => {
        attempt = 0
        send({ type: 'connection', connection: 'live' })
      }
      stream.onmessage = (message: MessageEvent) => {
        const event = parseRunEvent(typeof message.data === 'string' ? message.data : '')
        if (!event || event.seq <= progress.seq) return
        progress.seq = event.seq
        attempt = 0
        send({ type: 'event', event })
        if (event.type === 'run_finished') {
          // The last event: nothing more will come, so the report is read at once.
          finishedSeen = true
          close(stream)
          ended()
        }
      }
      stream.onerror = () => {
        close(stream)
        ended()
      }
    }

    const ended = (): void => {
      if (disposed) return
      send({ type: 'connection', connection: 'reconnecting' })
      const delay = finishedSeen ? 0 : Math.min(backoffMs * 2 ** attempt, maxBackoffMs)
      attempt += 1
      timer = window.setTimeout(() => {
        void look()
      }, delay)
    }

    const look = async (): Promise<void> => {
      let found: FindingsCheck
      try {
        found = await check()
      } catch {
        found = 'running' // not known: try again, with the next wait
      }
      if (disposed) return
      if (found === 'lost') {
        send({ type: 'lost' })
        return
      }
      if (found === 'over') {
        send({ type: 'connection', connection: 'closed' })
        return
      }
      if (finishedSeen) {
        // Its end was read, but the report isn't filled yet: look again after a wait.
        finishedSeen = false
        ended()
        return
      }
      open()
    }

    open()
    return () => {
      disposed = true
      source?.close()
      source = null
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [enabled, reportId, backoffMs, maxBackoffMs])

  const current = store.reportId === reportId ? store : fresh(reportId)
  return {
    state: current.state,
    connection: enabled ? current.connection : 'closed',
    lost: current.lost,
  }
}
