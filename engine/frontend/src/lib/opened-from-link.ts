import type { Location } from 'react-router'

/**
 * True when a page has no page of ours behind it: it was opened from a link (the first page of a
 * visit has the key "default"), or reached from one by a change that took its place in the history
 * and carried `{ fromLink: true }` in its state, like a deal's Next deal or the lead card's tabs.
 */
export function openedFromLink(location: Pick<Location, 'key' | 'state'>): boolean {
  if (location.key === 'default') return true
  const state: unknown = location.state
  return (
    typeof state === 'object' && state !== null && 'fromLink' in state && state.fromLink === true
  )
}
