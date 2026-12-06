/**
 * A project's status line in plain data (PLAN-V33 T5-1, choice 33), with no screen, so each rule
 * can be tested on its own. The line on screen is `status-line.tsx`.
 *
 * - **The first fact with a number above 0** shows, its number and what it counts in bold: "**2
 *   deals** need a next step". One and many read right: "1 deal needs", "2 deals need".
 * - **With none above 0,** it says "Nothing new".
 * - **While a fact before it loads,** the line keeps its room, so nothing jumps.
 * - **A read that failed** before it: no line, so the row shows its name and arrow only. The same
 *   for a list that is empty and says why (`listCount`), like Deals for an account not linked to
 *   a HubSpot owner: "Nothing new" would be wrong there (PLAN-V33 T5-5).
 * - **Only what the person may see:** a project leaves a fact off its list for someone without
 *   its tick, like Companies' picks without the Research tick. With no facts, no line.
 */
import { pluralise } from '@/lib/format'

/** A status line with no number above 0. */
export const NOTHING_NEW = 'Nothing new'

/** What a fact says, for one and for many: "deal" and "deals", then "needs" and "need". */
export interface StatusWords {
  /** The thing counted, in bold with its number. */
  noun: readonly [one: string, many: string]
  /** The words after it: the same for one and many, or each its own. */
  tail: string | readonly [one: string, many: string]
}

export interface StatusFact extends StatusWords {
  /** How many: undefined while it loads, null when it couldn't be read. */
  count: number | null | undefined
}

/** What a list of facts comes to: its room, no line, "Nothing new", or one fact. */
export type Status =
  | { kind: 'pending' }
  | { kind: 'none' }
  | { kind: 'nothing_new' }
  | { kind: 'fact'; strong: string; tail: string }

/** The first fact above 0, in the list's order (choice 33). Pure, so each rule has its test. */
export function statusOf(facts: readonly StatusFact[]): Status {
  if (facts.length === 0) return { kind: 'none' }
  for (const { count, noun, tail } of facts) {
    if (count === undefined) return { kind: 'pending' }
    if (count === null) return { kind: 'none' }
    if (count > 0) {
      const one = count === 1
      return {
        kind: 'fact',
        strong: pluralise(count, noun[0], noun[1]),
        tail: typeof tail === 'string' ? tail : tail[one ? 0 : 1],
      }
    }
  }
  return { kind: 'nothing_new' }
}

/**
 * A count from a read: its data's count once there (even while a newer read fails), null when it
 * failed with nothing to show or its data can't say (`listCount`), and undefined while it comes.
 */
export function countOf<T>(
  read: { data: T | undefined; isError: boolean },
  count: (data: T) => number | null,
): number | null | undefined {
  if (read.data !== undefined) return count(read.data)
  return read.isError ? null : undefined
}

/**
 * A list's count, or null when it is empty and the server says why, like "Your account isn't
 * linked to a HubSpot owner yet": the list couldn't be filled, so its line can't say "Nothing new".
 */
export function listCount(total: number, why: string | null | undefined): number | null {
  return total === 0 && why ? null : total
}
