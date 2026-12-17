/**
 * Send the invite's state (PLAN-V38 T6-5): the 5-second hold, the send, and what went wrong. Its
 * buttons are in the head start's pop-up (`head-start.tsx`).
 *
 * - **Nothing leaves for 5 seconds** (`lib/hold.ts`, through `useDialogHold`): Undo or Esc stops
 *   it, and so does closing the pop-up. Then the invite goes, once.
 * - **One send at a time:** a second press while it books does nothing, and the server books one
 *   meeting an action, so Try again never sends a second invite.
 * - **What happened** goes to the page (`onInvited`): the row leaves, or says it is booked. What
 *   went wrong stays in the pop-up, in the server's words, with one thing to do (`InviteTrouble`).
 */
import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { toApiProblem, type ApiProblem } from '@/api/client'
import { problemKind } from '@/api/connection'
import { useDialogHold } from '@/apps/deals/use-hold'
import { sendInvite, type Invited } from './changes'
import { begin, end } from './use-changes'

/**
 * What to do after a failed send:
 * - `retry`: it didn't get an answer (no network, Outlook or the server didn't answer). Try again
 *   sends the same time at once.
 * - `pick`: that time is taken, too close or wasn't offered. Another time may go.
 * - `connect`: Outlook isn't connected, or needs a new sign-in. Calendar connects it.
 * - `stop`: nothing more can go from here (not yours, no tick, done already, no times left).
 */
export type InviteNext = 'retry' | 'pick' | 'connect' | 'stop'

export interface InviteTrouble {
  problem: ApiProblem
  next: InviteNext
  /** The time that was sent, for Try again. */
  startsAt: string
}

const PICK_AGAIN = new Set(['time_taken', 'time_passed', 'time_not_offered'])
const CONNECT = new Set(['outlook_not_connected', 'outlook_reconnect'])

/** What a failed send leaves to do. A refusal (4xx) is the server's answer; the rest is retried. */
export function inviteTrouble(error: unknown, startsAt: string): InviteTrouble {
  const problem = toApiProblem(error)
  const code = problem.code ?? ''
  let next: InviteNext = 'stop'
  if (problemKind(problem) !== 'answer') next = 'retry'
  else if (PICK_AGAIN.has(code)) next = 'pick'
  else if (CONNECT.has(code)) next = 'connect'
  return { problem, next, startsAt }
}

export interface InviteSend {
  /** The 5 seconds run. */
  holding: boolean
  /** The server books it. */
  sending: boolean
  trouble: InviteTrouble | null
  /** The last hold was undone: nothing was sent. */
  undone: boolean
  /** Send the invite: the hold, then the send. */
  start: (startsAt: string) => void
  /** Try again: the same time, at once (it was confirmed already). */
  retry: () => void
  undo: () => void
  /** The pop-up closes: a hold stops, and nothing is sent. */
  stop: () => void
  /** Another time was picked: the refusal goes. */
  clear: () => void
}

export function useInviteSend(
  actionId: string,
  open: boolean,
  onInvited: (answer: Invited) => void,
): InviteSend {
  const client = useQueryClient()
  const hold = useDialogHold()
  const [sending, setSending] = useState(false)
  const [trouble, setTrouble] = useState<InviteTrouble | null>(null)
  const [undone, setUndone] = useState(false)
  const busy = useRef(false)
  // Each opening starts clean. What the last one said goes as it opens again, not as it closes,
  // so a closing pop-up keeps its words while it fades.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setTrouble(null)
      setUndone(false)
    }
  }

  const send = (startsAt: string): void => {
    if (busy.current) return
    busy.current = true
    setSending(true)
    // The lists are read again once no change is on its way (`use-changes.ts`).
    begin(client)
    void sendInvite(actionId, startsAt)
      .then(
        (answer) => {
          onInvited(answer)
        },
        (error: unknown) => {
          setTrouble(inviteTrouble(error, startsAt))
        },
      )
      .finally(() => {
        busy.current = false
        setSending(false)
        // Then every list is read again, so a refusal shows what is left (the times, the action).
        end(client)
      })
  }

  return {
    holding: hold.holding,
    sending,
    trouble,
    undone,
    start: (startsAt) => {
      if (hold.holding || busy.current) return
      setTrouble(null)
      setUndone(false)
      hold.start(() => {
        send(startsAt)
      })
    },
    retry: () => {
      if (!trouble || busy.current) return
      setTrouble(null)
      send(trouble.startsAt)
    },
    undo: () => {
      if (!hold.holding) return
      hold.undo()
      setUndone(true)
    },
    stop: hold.stop,
    clear: () => {
      setTrouble(null)
    },
  }
}
