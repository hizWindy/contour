/**
 * "Prep a call moved here" (PLAN-V36 T4-3, choice 16): a one-time hint by the Companies page's new
 * "Prep a call" button, since the prep box that was at the top of the list is now a dialog.
 *
 * Kept in this browser: once the person presses "Prep a call" or hides the hint, it never shows
 * again (decided in the lane, TBC: shown until used or hidden, rather than gone after one look).
 * As in `apps/assistant/voice/v-switch.ts`, every read and write is in try/catch: storage that is
 * blocked (a private window) keeps it for this visit only.
 */
import { useSyncExternalStore } from 'react'

const KEY = 'companies.prep-moved-seen'
const SEEN = '1'

/** True for this visit when storage couldn't keep it. */
let seenThisVisit = false
const listeners = new Set<() => void>()

export function isPrepHintSeen(): boolean {
  if (seenThisVisit) return true
  try {
    return window.localStorage.getItem(KEY) === SEEN
  } catch {
    return false
  }
}

export function markPrepHintSeen(): void {
  if (isPrepHintSeen()) return
  try {
    window.localStorage.setItem(KEY, SEEN)
  } catch {
    // Storage is blocked or full: the hint stays hidden for this visit.
    seenThisVisit = true
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  // Another tab of this browser saw it.
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/** Whether the hint was seen. The server render (there is none) would say yes, so nothing shows. */
export function usePrepHintSeen(): boolean {
  return useSyncExternalStore(subscribe, isPrepHintSeen, () => true)
}
