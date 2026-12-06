/**
 * "Found by: Energy transition, Perth" (PLAN-V34 T2-4, choice 19, "Words on screen"): what found a
 * company, under its "Researching ..." line in a run's feed. The backend sends the words in
 * `company_started`'s `found_by`: the sign or the industry and the place, or the feed that brought
 * it in ("Property Daily, Melbourne"). A typed or watchlist company, and a run from before
 * PLAN-V34, has none, and then nothing shows.
 */
import type { RunEvent } from '@/api/types'

export const FOUND_BY = 'Found by: '

/** The line for a `company_started` event that says what found its company, else null. */
export function foundByLine(event: RunEvent): string | null {
  if (event.type !== 'company_started') return null
  // The feed trusts the payload only so far (`parseRunEvent`), so the words are checked here.
  const words: unknown = event.data.found_by
  const found = typeof words === 'string' ? words.trim() : ''
  return found ? `${FOUND_BY}${found}` : null
}
