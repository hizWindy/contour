/**
 * The two boxes of the thank-you email as I type in them, and their save (PLAN-V41 T3-4: "it saves
 * by itself, and a changed draft is never lost").
 *
 * - **It saves by itself:** 1.5 seconds after the last key, as a box is left, and as the email goes
 *   from the screen. Only what changed is sent, one save at a time (`useEditThankYou`).
 * - **The boxes follow the server** while nothing in them is unsaved, so new notes that AI wrote in
 *   show by themselves. My own words always win: they go on top of a draft that came meanwhile.
 * - **A box in use never changes.** The server tidies what it keeps (spaces, and an email address or
 *   a phone number): that shows once the box is left.
 * - **A failed save keeps my words** and says why, with Try again. They also stay in the browser
 *   (`thank-you-kept.ts`) until the server has them, and a toast says so once the email is gone.
 * - **It is never empty:** a box left with nothing in it gets its last words back.
 */
import { useEffect, useEffectEvent, useReducer, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useEditThankYou, type ThankYou } from '@/api/hooks/thank-you'
import type { SaveState } from './pre-read/use-blank'
import { notSavedWords } from './pre-read/words'
import {
  EMAIL_PARTS,
  forgetWords,
  keepWords,
  keptWords,
  type EmailPart,
  type EmailText,
} from './thank-you-kept'
import { leftNotSavedWords } from './thank-you-words'

/** How long after the last key it saves by itself. */
export const SAVE_AFTER_MS = 1_500
/** The server's limits, a HubSpot task's too. */
export const EMAIL_MAX: Readonly<Record<EmailPart, number>> = { subject: 200, body: 2_000 }

/** A draft with an email in it. */
export type WrittenThankYou = ThankYou & { id: string; subject: string; body: string }

export interface ThankYouBoxes {
  /** What the boxes show. */
  text: EmailText
  change: (part: EmailPart, text: string) => void
  enter: (part: EmailPart) => void
  leave: (part: EmailPart) => void
  /** Save again after a failure. */
  retry: () => void
  state: SaveState
  /** Why the last save didn't go, in plain words. */
  problem: string | null
  /** The box that was left empty, and has its last words back. */
  refilled: EmailPart | null
  /** I changed it, saved or not. */
  edited: boolean
}

interface Boxes {
  text: EmailText
  /** The words that need no save: the server's, or mine that it has or is getting, as typed. */
  base: EmailText
  /** The words the server has, as far as we know. */
  held: EmailText
  inUse: EmailPart | null
  /** Saves on their way. */
  flying: number
  saved: boolean
  problem: string | null
  refilled: EmailPart | null
}

type Step =
  | { kind: 'server'; held: EmailText }
  | { kind: 'enter' | 'leave'; part: EmailPart }
  | { kind: 'type'; part: EmailPart; text: string }
  | { kind: 'sent'; words: Partial<EmailText> }
  | { kind: 'saved'; held: EmailText }
  | { kind: 'failed'; words: Partial<EmailText>; problem: string }

function wordsOf({ subject, body }: Pick<WrittenThankYou, 'subject' | 'body'>): EmailText {
  return { subject, body }
}

/** The server trims what it keeps, so spaces at the ends aren't a change. */
function same(a: string, b: string): boolean {
  return a.trim() === b.trim()
}

export function isTooLong(part: EmailPart, text: string): boolean {
  return text.trim().length > EMAIL_MAX[part]
}

/** The boxes with words to save. An empty one and one that is too long wait for more typing. */
function unsaved({ text, base }: Boxes): Partial<EmailText> {
  return Object.fromEntries(
    EMAIL_PARTS.filter(
      (part) =>
        !same(text[part], base[part]) && text[part].trim() !== '' && !isTooLong(part, text[part]),
    ).map((part) => [part, text[part]]),
  )
}

/** Each box that isn't in use, and has nothing unsaved, shows the server's words. */
function follow(now: Boxes): Boxes {
  if (now.flying > 0) return now
  const next = { ...now, text: { ...now.text }, base: { ...now.base } }
  for (const part of EMAIL_PARTS) {
    if (part === now.inUse || !same(now.text[part], now.base[part])) continue
    next.text[part] = now.held[part]
    next.base[part] = now.held[part]
  }
  return next
}

function step(now: Boxes, act: Step): Boxes {
  switch (act.kind) {
    case 'server':
      return follow({ ...now, held: act.held })
    case 'enter':
      return { ...now, inUse: act.part, refilled: null }
    case 'type':
      return {
        ...now,
        text: { ...now.text, [act.part]: act.text },
        saved: false,
        refilled: null,
      }
    case 'leave': {
      const empty = now.text[act.part].trim() === ''
      const text = empty ? { ...now.text, [act.part]: now.base[act.part] } : now.text
      return follow({ ...now, text, inUse: null, refilled: empty ? act.part : now.refilled })
    }
    case 'sent':
      return {
        ...now,
        base: { ...now.base, ...act.words },
        flying: now.flying + 1,
        problem: null,
      }
    case 'saved':
      return follow({ ...now, held: act.held, flying: now.flying - 1, saved: true })
    case 'failed': {
      // Not saved after all, unless newer words went since.
      const base = { ...now.base }
      for (const part of EMAIL_PARTS) {
        if (base[part] === act.words[part]) base[part] = now.held[part]
      }
      return { ...now, base, flying: now.flying - 1, problem: act.problem }
    }
  }
}

/** One draft's boxes. Keyed by the draft's id: another draft has its own. */
export function useThankYouBoxes(draft: WrittenThankYou): ThankYouBoxes {
  const edit = useEditThankYou(draft.id)
  const server = wordsOf(draft)
  const [boxes, act] = useReducer(step, null, (): Boxes => ({
    // Words the server never got on an earlier visit come back, and are saved.
    text: { ...server, ...keptWords(draft.id) },
    base: server,
    held: server,
    inUse: null,
    flying: 0,
    saved: false,
    problem: null,
    refilled: null,
  }))
  const [seen, setSeen] = useState(server)
  if (seen.subject !== server.subject || seen.body !== server.body) {
    setSeen(server)
    act({ kind: 'server', held: server })
  }

  const gone = useRef(false)
  const wait = useRef<number | undefined>(undefined)
  const save = (): void => {
    // This save takes the place of the one that waits, so a failed one isn't tried again by itself.
    window.clearTimeout(wait.current)
    const words = unsaved(boxes)
    if (Object.keys(words).length === 0) return
    act({ kind: 'sent', words })
    // Its promise answers even once the page is gone, which a callback given to `mutate` doesn't.
    void edit.mutateAsync(words).then(
      (answer) => {
        forgetWords(draft.id, words)
        act({
          kind: 'saved',
          held: { subject: answer.subject ?? '', body: answer.body ?? '' },
        })
      },
      (error: unknown) => {
        if (gone.current) {
          const { title, description } = leftNotSavedWords(error)
          toast.error(title, { description })
          return
        }
        act({ kind: 'failed', words, problem: notSavedWords(error) })
      },
    )
  }

  // By itself, a moment after the last key.
  const saveByItself = useEffectEvent(save)
  const { subject, body } = boxes.text
  useEffect(() => {
    wait.current = window.setTimeout(() => {
      saveByItself()
    }, SAVE_AFTER_MS)
    return () => {
      window.clearTimeout(wait.current)
    }
  }, [subject, body])
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      saveByItself()
    }
  }, [])

  return {
    text: boxes.text,
    change: (part, text) => {
      act({ kind: 'type', part, text })
      // Back to what the server has, or nothing at all: there are no words of mine to keep.
      const mine = text.trim() !== '' && (boxes.flying > 0 || !same(text, boxes.held[part]))
      keepWords(draft.id, part, mine ? text : null)
    },
    enter: (part) => {
      act({ kind: 'enter', part })
    },
    leave: (part) => {
      act({ kind: 'leave', part })
      save()
    },
    retry: save,
    state: boxes.flying > 0 ? 'saving' : boxes.problem ? 'failed' : boxes.saved ? 'saved' : 'idle',
    problem: boxes.problem,
    refilled: boxes.refilled,
    edited: draft.edited || EMAIL_PARTS.some((part) => !same(boxes.text[part], boxes.held[part])),
  }
}
