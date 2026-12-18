/**
 * The meeting screen's outbox, as a hook (`./outbox.ts` says how it works): a note or a move goes
 * in, is kept in the browser, and is sent with the same key until the server has it. Each answer
 * goes in the cache (`keepNote`, `keepMeeting`), so the card and the agenda follow at once.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { isAbort, toApiProblem } from '@/api/client'
import { problemKind } from '@/api/connection'
import { useMe } from '@/api/hooks/auth'
import {
  keepMeeting,
  keepNote,
  meetingKeys,
  postNote,
  putStep,
  type StepIn,
  type StepMark,
} from './api'
import {
  forgetOtherMeetings,
  noteKey,
  Outbox,
  outboxKey,
  OutboxSender,
  type OutboxSnapshot,
  type OutEntry,
  type Outcome,
} from './outbox'

function browserStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export interface MeetingOutbox {
  state: OutboxSnapshot
  /** A note, said or typed, on the project on screen. Returns its key. */
  addNote: (body: string, projectId: string | null) => string
  /** A move to `atStep`, with the mark for the project left. */
  addStep: (atStep: number, projectId: string | null, mark: StepMark | null) => void
  /** A refused note, taken away by the chair. */
  remove: (key: string) => void
  /** A note handled on this screen: it isn't shown again. */
  dismiss: (noteId: string) => void
  /** Resolves once nothing is left to send. */
  whenSent: (signal?: AbortSignal) => Promise<void>
}

/** `onGone`: the server says the meeting ended or isn't there: the screen reads it again. */
export function useOutbox(meetingId: string, onGone: () => void): MeetingOutbox {
  const client = useQueryClient()
  const me = useMe().data
  const owner = me?.state === 'signed_in' ? me.user.id : null
  const outbox = useMemo(
    () => new Outbox(outboxKey(owner, meetingId), browserStorage()),
    [owner, meetingId],
  )
  const state = useSyncExternalStore(outbox.subscribe, outbox.getSnapshot)
  const gone = useRef(onGone)
  useEffect(() => {
    gone.current = onGone
  }, [onGone])

  useEffect(() => {
    forgetOtherMeetings(browserStorage(), owner, meetingId)
    const send = async (entry: OutEntry): Promise<Outcome> => {
      try {
        if (entry.kind === 'note') {
          const note = await postNote(meetingId, {
            client_key: entry.key,
            body: entry.body,
            project_id: entry.projectId,
          })
          keepNote(client, meetingId, note)
        } else {
          const body: StepIn =
            entry.mark && entry.projectId
              ? { at_step: entry.atStep, project_id: entry.projectId, mark: entry.mark }
              : { at_step: entry.atStep }
          keepMeeting(client, await putStep(meetingId, body))
        }
        return { kind: 'sent' }
      } catch (error) {
        if (isAbort(error)) return { kind: 'later', offline: false, soon: true }
        switch (problemKind(error)) {
          case 'offline':
          case 'unreachable':
          case 'updating':
          case 'resetting': // the demo site's reset: kept and sent when it is done (PLAN-V39)
            return { kind: 'later', offline: true, soon: false }
          case 'timeout':
            // The server has the note, and AI may still be reading it: asking again answers it.
            return { kind: 'later', offline: false, soon: true }
          case 'busy':
          case 'server':
            return { kind: 'later', offline: false, soon: false }
          default: {
            const problem = toApiProblem(error)
            if (
              entry.kind === 'step' ||
              problem.code === 'meeting_not_open' ||
              problem.status === 404
            ) {
              gone.current()
            }
            return { kind: 'refused', why: { title: problem.title, detail: problem.detail } }
          }
        }
      }
    }
    const sender = new OutboxSender(outbox, send)
    const unsubscribe = outbox.subscribe(sender.pump)
    window.addEventListener('online', sender.online)
    sender.pump()
    return () => {
      unsubscribe()
      window.removeEventListener('online', sender.online)
      sender.stop()
    }
  }, [outbox, client, meetingId, owner])

  return useMemo(
    () => ({
      state,
      addNote: (body, projectId) => {
        const key = noteKey()
        outbox.add({ kind: 'note', key, body, projectId, at: Date.now(), refused: null })
        return key
      },
      addStep: (atStep, projectId, mark) => {
        outbox.move({
          kind: 'step',
          key: `s-${crypto.randomUUID()}`,
          atStep,
          projectId,
          mark,
          at: Date.now(),
        })
      },
      remove: (key) => {
        outbox.remove(key)
      },
      dismiss: (noteId) => {
        outbox.dismiss(noteId)
      },
      whenSent: (signal) => outbox.whenSent(signal),
    }),
    [outbox, state],
  )
}

/** Reads the meeting again: after a refusal, or when it ended elsewhere. */
export function useReadAgain(): () => void {
  const client = useQueryClient()
  return useMemo(
    () => () => {
      void client.invalidateQueries({ queryKey: meetingKeys.current() })
    },
    [client],
  )
}
