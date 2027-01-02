/**
 * Whether this person has seen today's plan (PLAN-V41 T3-5): it is open the first time they come to
 * Tasks that day, and folded after. Kept in this browser, one line for the newest day only, with
 * the person's id, so two people who share a browser each see theirs. Storage that is blocked (a
 * private window) keeps it for this visit only.
 */
const KEY = 'assistant.day-plan-seen'

/** What storage couldn't keep. */
let kept: string | null = null

function entry(person: string, day: string): string {
  return `${person} ${day}`
}

export function isPlanSeen(person: string, day: string): boolean {
  const mine = entry(person, day)
  if (kept === mine) return true
  try {
    return window.localStorage.getItem(KEY) === mine
  } catch {
    return false
  }
}

export function markPlanSeen(person: string, day: string): void {
  const mine = entry(person, day)
  try {
    window.localStorage.setItem(KEY, mine)
  } catch {
    kept = mine
  }
}
