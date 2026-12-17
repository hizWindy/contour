/**
 * The send's state (PLAN-V38 choice 27): the ticks, the 5 second hold and what happened. The
 * buttons that use it are in `send.tsx`.
 *
 * - **Nothing leaves for 5 seconds** (`lib/hold.ts`, through `useDialogHold`). Undo, or Esc, stops
 *   it, and closing the page in those 5 seconds sends nothing.
 * - **One send at a time:** the main button, "Send the summary" and a part's Try again share one
 *   hold, and the others wait while it runs.
 */
import { useCallback, useEffect, useState } from 'react'
import { toApiProblem, type ApiProblem } from '@/api/client'
import { useDialogHold } from '@/apps/deals/use-hold'
import { useSendMinutes } from './queries'

/** What started the hold: the main button, "Send the summary", or one part's Try again. */
export type SendKind = 'all' | 'summary' | `retry:${string}`

export interface SendDone {
  kind: SendKind
  /** The server's words: "Sent: 6 tasks, ... to the team." */
  words: string
  failed: number
}

export interface MinutesSend {
  /** The parts the person unticked. Every other part that can go is ticked. */
  unticked: ReadonlySet<string>
  toggle: (keys: readonly string[], on: boolean) => void
  /** What the hold is for, while its 5 seconds run. */
  holding: SendKind | null
  /** What is being sent, while the server sends it. */
  sending: SendKind | null
  /** A hold or a send runs: every other send waits. */
  busy: boolean
  start: (kind: SendKind, keys: readonly string[]) => void
  undo: () => void
  /** The last send's words, this visit. */
  done: SendDone | null
  /** The last send's own failure (cut off, refused), in the server's words. */
  failure: ApiProblem | null
  /** The last hold was undone: nothing was sent. */
  undone: boolean
}

export function useMinutesSend(meetingId: string): MinutesSend {
  const hold = useDialogHold()
  const mutation = useSendMinutes(meetingId)
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(() => new Set())
  const [kind, setKind] = useState<SendKind | null>(null)
  const [done, setDone] = useState<SendDone | null>(null)
  const [failure, setFailure] = useState<ApiProblem | null>(null)
  const [undone, setUndone] = useState(false)
  const holding = hold.holding ? kind : null
  const sending = mutation.isPending ? kind : null
  const busy = holding !== null || sending !== null

  const toggle = useCallback((keys: readonly string[], on: boolean) => {
    setUnticked((before) => {
      const next = new Set(before)
      for (const key of keys) {
        if (on) next.delete(key)
        else next.add(key)
      }
      return next
    })
  }, [])

  const start = (what: SendKind, keys: readonly string[]): void => {
    if (busy || keys.length === 0) return
    const chosen = [...keys]
    setKind(what)
    setDone(null)
    setFailure(null)
    setUndone(false)
    hold.start(() => {
      mutation.mutate(chosen, {
        onSuccess: (result) => {
          setDone({ kind: what, words: result.words, failed: result.failed.length })
        },
        onError: (error) => {
          setFailure(toApiProblem(error))
        },
      })
    })
  }

  const undo = (): void => {
    if (!hold.holding) return
    hold.undo()
    setUndone(true)
  }

  // Esc undoes the hold at once, wherever the focus is (a second press of Enter never does).
  const { holding: isHolding, undo: undoHold } = hold
  useEffect(() => {
    if (!isHolding) return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      undoHold()
      setUndone(true)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [isHolding, undoHold])

  return { unticked, toggle, holding, sending, busy, start, undo, done, failure, undone }
}
