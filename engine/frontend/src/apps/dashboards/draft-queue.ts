/**
 * "Draft all" for follow-ups (PLAN-V30 choice 24, "Draft all 4" for the biggest drop), and the quick
 * actions "Draft all follow-ups" and "Nudge quiet deals" (PLAN-V31 choice 29): the Assistant's
 * review card shows one draft at a time, so the drafts take turns.
 *
 * - **The first card opens at once.** Each card is the rep's to check: Send starts its 5 second
 *   hold with Undo, as every card does, and only then does the next card open.
 * - **Closing a card stops the turns** (Esc, Close or a click outside: the card keeps its draft, as
 *   always). So does another card taking its place (the V key, or a hold's Undo). A toast says
 *   where it stopped; the rest stay on the list, each with its own button.
 * - **Nothing is sent on its own.** The queue only opens cards.
 *
 * A small store of its own, so the page reads whether it runs, and the page's effect hands it each
 * change of the open card (`cardChanged`). Leaving the page stops it (`stopDrafts`).
 */
import { useSyncExternalStore } from 'react'
import type { TaskDraft } from '@/apps/assistant/card/draft'
import { isHolding } from '@/apps/assistant/card/drafts'
import { openCard, type CardRequest } from '@/apps/assistant/card/store'
import { followUpsStopped } from './words'

/** Where the turns stopped, in words: "Stopped at follow-up 2 of 3. ..." */
export type StoppedWords = (at: number, total: number) => string

interface Queue {
  drafts: readonly TaskDraft[]
  stopped: StoppedWords
  /** The draft whose card is open (or opening) now. */
  at: number
  /** Its card has been seen open, so its going means something. */
  seen: boolean
}

let queue: Queue | null = null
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

/** Opens the first draft's card; the others wait their turn. */
export function startDrafts(
  drafts: readonly TaskDraft[],
  stopped: StoppedWords = followUpsStopped,
): void {
  const [first] = drafts
  if (!first) return
  queue = { drafts, stopped, at: 0, seen: false }
  openCard({ kind: 'draft', draft: first })
  tell()
}

/** Stops the turns: the open card stays as it is. */
export function stopDrafts(): void {
  if (queue === null) return
  queue = null
  tell()
}

/**
 * The open card changed: the next draft's turn after a send, or the end. Returns the words to say
 * when the turns stopped early, else null.
 */
export function cardChanged(request: CardRequest | null): string | null {
  if (queue === null) return null
  const current = queue.drafts[queue.at]
  if (!current) {
    stopDrafts()
    return null
  }
  if (request?.kind === 'draft' && request.draft.key === current.key) {
    queue.seen = true
    return null
  }
  // Not open yet: the card is drawn a moment after it is asked for.
  if (!queue.seen) return null
  if (request === null && isHolding(current.by, current.key)) {
    const next = queue.drafts[queue.at + 1]
    if (!next) {
      stopDrafts()
      return null
    }
    queue = { ...queue, at: queue.at + 1, seen: false }
    openCard({ kind: 'draft', draft: next })
    tell()
    return null
  }
  // Closed without a send, or another card took its place. One draft alone needs no words.
  const total = queue.drafts.length
  const words = total > 1 ? queue.stopped(queue.at + 1, total) : null
  stopDrafts()
  return words
}

/** True while drafts take turns. */
export function useDraftsRunning(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => queue !== null,
    () => false,
  )
}
