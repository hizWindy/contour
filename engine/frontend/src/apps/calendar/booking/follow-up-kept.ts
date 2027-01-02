/**
 * What was written under "How did it go?" and isn't in HubSpot yet (PLAN-V41 T3-9): the answer in
 * the person's own words, then the sorted card with every change made on it. Closing the panel never
 * loses it, before "Sort it", after it, or in the 5 seconds of a send: opened again, it is as it was
 * left.
 *
 * - **In this page's memory only,** never in the browser's storage: notes about a client don't stay
 *   on a shared computer. So a reload, or a closed tab, forgets it.
 * - **By person and meeting.** Signing out forgets it all.
 * - **It goes** once the meeting is answered: sent, or "Don't ask again" (`useOnceAnswered`).
 *
 * The panel draws straight from here, so there is no second copy to keep in step.
 */
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { ApiProblem } from '@/api/client'
import { onSignOut, useMe } from '@/api/hooks/auth'
import type { FollowUpCard, FollowUpSend } from '@/api/hooks/bookings'
import type { CallNoteTask } from '@/api/types'
import type { FollowUpDraft } from '@/apps/companies/call-notes/draft'

/** The sorted card as it stands, with every change. */
export interface CardNow {
  /** A new sort is a new card. */
  id: string
  sortedBy: FollowUpCard['sorted_by']
  /** What wasn't clear, or why Claude couldn't sort it. */
  unsure: string | null
  went: FollowUpCard['went']
  notes: string
  tasks: CallNoteTask[]
  /** "Add a follow-up" while it is open, with what is typed in it. */
  adding: FollowUpDraft | null
  nextStep: string
  /** The person changed something that AI wrote. */
  edited: boolean
  /** Why the last send didn't finish, or was refused. */
  trouble: string | null
  refused: ApiProblem | null
}

export interface Answer {
  /** In the person's own words, before "Sort it". */
  text: string
  source: 'typed' | 'mic'
  /** Null: not sorted yet, or started again. */
  card: CardNow | null
}

const NOTHING: Answer = { text: '', source: 'typed', card: null }

/** A card as the server sorted it. */
export function cardOf(sorted: FollowUpCard): CardNow {
  return {
    id: crypto.randomUUID(),
    sortedBy: sorted.sorted_by,
    unsure: sorted.unsure ?? null,
    went: sorted.went,
    notes: sorted.notes,
    // A task made on this card has no id on the server: the list needs one to tell them apart.
    tasks: sorted.tasks.map((task) => ({
      id: crypto.randomUUID(),
      subject: task.subject,
      due: task.due,
      due_words: task.due_words,
      kind: task.kind,
      in_hubspot: false,
      owner: null,
    })),
    adding: null,
    nextStep: sorted.next_step ?? '',
    edited: false,
    trouble: null,
    refused: null,
  }
}

/** What goes to HubSpot: the card as the person confirmed it. */
export function sendOf(card: CardNow): FollowUpSend {
  return {
    went: card.went,
    notes: card.notes.trim(),
    tasks: card.tasks.map(({ subject, due, due_words, kind }) => ({
      subject,
      due,
      due_words,
      kind,
    })),
    next_step: card.nextStep.trim() || null,
  }
}

const answers = new Map<string, Answer>()
const listeners = new Set<() => void>()

function tell(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Forgets every answer: as someone signs out, and between tests. */
export function forgetAnswers(): void {
  answers.clear()
  tell()
}

onSignOut(forgetAnswers)

export interface KeptAnswer {
  answer: Answer
  /** Changes it, from how it stands now. The same answer back: nothing changes. */
  change: (next: (now: Answer) => Answer) => void
  /** Changes the sorted card, while there is one. */
  changeCard: (next: Partial<CardNow>) => void
  forget: () => void
  /** Whether anything is kept now: nothing is, once its person has signed out. */
  isKept: () => boolean
}

/** My answer about this meeting, kept until it is sent. */
export function useKeptAnswer(bookingId: string): KeptAnswer {
  const me = useMe().data
  const entry = `${me?.state === 'signed_in' ? me.user.id : 'everyone'}:${bookingId}`
  const read = useCallback((): Answer => answers.get(entry) ?? NOTHING, [entry])
  const answer = useSyncExternalStore(subscribe, read)
  const acts = useMemo(() => {
    const change = (next: (now: Answer) => Answer): void => {
      const now = read()
      const then = next(now)
      if (then === now) return
      answers.set(entry, then)
      tell()
    }
    return {
      change,
      changeCard: (next: Partial<CardNow>): void => {
        change((now) => (now.card ? { ...now, card: { ...now.card, ...next } } : now))
      },
      forget: (): void => {
        if (answers.delete(entry)) tell()
      },
      isKept: (): boolean => answers.has(entry),
    }
  }, [entry, read])
  return { answer, ...acts }
}

/**
 * For the question, once its meeting is answered: `then` runs while the question is still on screen,
 * and what was written goes with it, so the box is never seen empty. Closed before the server
 * answered, there is no question left, and it goes at once.
 */
export function useOnceAnswered(forget: () => void): (then: () => void) => void {
  const shown = useRef(false)
  const answered = useRef(false)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
      if (answered.current) forget()
    }
  }, [forget])
  return (then) => {
    answered.current = true
    if (shown.current) then()
    else forget()
  }
}
