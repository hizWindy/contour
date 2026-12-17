/**
 * The words of Part 6's two helpers on Key projects (PLAN-V38 T6-3 and T6-6): the monthly check's
 * tile and its "Keep the list right" pop-up, and the likely range beside this quarter's total with
 * its "Why?". The prototype's, with "AI" for "Claude", and this plan's own where it has none. Every
 * word is Al-khair's to change at the look (A2).
 *
 * - **Truthful:** the list is Contour HQ's own until S2, so a take says "Added to the list" and
 *   "Taken off the list", never the prototype's "Added in HubSpot".
 * - **"Drop" never stands alone on screen** (`test/screen-words.test.ts`): the tile's "1 to drop"
 *   is the server's, and this pop-up's group says "To drop".
 */
import { formatShortDate, pluralise } from '@/lib/format'
import { formatMoney } from '@/lib/money'
import { centsToDecimal } from './model'

/** The fourth tile (choice 15). */
export const CHECK_TITLE = 'Monthly check'
export const REVIEW = 'Review'

/** "Open deals, checked against the key project rules on 1 Dec." */
export function checkTileLine(checkedOn: string, today: string): string {
  return `Open deals, checked against the key project rules on ${formatShortDate(checkedOn, today)}.`
}

/** Keep the list right (choice 9's pop-up). */
export const KEEP_THE_LIST_RIGHT = 'Keep the list right'
export const LOADING_CHECK = 'Loading the monthly check.'
export const CHECK_FAILED = "The monthly check couldn't be loaded right now."
export const NOTHING_TO_DO = 'Nothing to add or drop this month.'
export const AI_PART = 'Code checks the value and the timing, and AI judges the other three.'
export const TO_ADD = 'To add'
export const TO_DROP = 'To drop'
export const TAKE_IT_OFF = 'Take it off'
export const ADD_TO_LIST = 'Add to the list'
export const ADDING = 'Adding…'
export const TAKING_OFF = 'Taking it off…'
export const ADDED_TO_LIST = 'Added to the list'
export const TAKEN_OFF_LIST = 'Taken off the list'
export const UNDO = 'Undo'
export const DONE = 'Done'

/** The add's button, by the section it would join: "Add to this quarter". */
export function addWords(quarter: 'this' | 'next' | null): string {
  if (quarter === 'this') return 'Add to this quarter'
  if (quarter === 'next') return 'Add to next quarter'
  return ADD_TO_LIST
}

/** A button's name for a screen reader, ending with its project: "Take it off, Northwind". */
export function withProject(words: string, project: string): string {
  return `${words}, ${project}`
}

/** "a, b, c and d", as the app lists things. */
function listWords(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`
}

/**
 * The pop-up's line under its title, with the rules' names from the server, in the sheet's order:
 * "Open deals and key projects, checked against the key project rules: A$2M or more, …".
 */
export function rulesLine(names: readonly string[]): string {
  return `Open deals and key projects, checked against the key project rules: ${listWords(names)}.`
}

/** "Checked on 1 Dec · 212 deals". */
export function checkedWords(checkedOn: string, deals: number, today: string): string {
  return `Checked on ${formatShortDate(checkedOn, today)} · ${pluralise(deals, 'deal')}`
}

/**
 * A take or an undo the server refused, in this pop-up's own words where the server's would send
 * the person away ("Open Keep the list right again"): the pop-up has read the check again by
 * itself. Else the server's own plain words (PLAN-V15).
 */
export const CHANGED_FIRST = 'Someone else changed this first. It shows as it is now.'
export const CHANGED_MEANWHILE =
  'Someone changed this project meanwhile. It shows as it is now, so try again.'
export const CHECK_CHANGED = 'The monthly check changed meanwhile. It shows as it is now.'

export const CHECK_PROBLEMS: Readonly<Record<string, string>> = {
  already_on_list: CHANGED_FIRST,
  already_off_list: CHANGED_FIRST,
  nothing_to_undo: CHANGED_FIRST,
  project_changed: CHANGED_MEANWHILE,
  version_needed: CHANGED_MEANWHILE,
  not_suggested: CHECK_CHANGED,
  no_list_check: CHECK_CHANGED,
}

/** The likely range (T6-6) beside this quarter's total. */
export const WHY = 'Why?'
export const WHY_LABEL = 'Why this range'
export const OPEN = 'Open:'

/** "Likely A$17.2M to A$19.8M", or "Likely A$17.2M" when both ends read the same. */
export function likelyWords(lowCents: number, highCents: number): string {
  const low = shortMoney(lowCents)
  const high = shortMoney(highCents)
  return low === high ? `Likely ${low}` : `Likely ${low} to ${high}`
}

/** "Open Northwind Traders", for a screen reader. */
export function openWords(name: string): string {
  return `Open ${name}`
}

function shortMoney(cents: number): string {
  return formatMoney(centsToDecimal(cents), { currency: 'AUD', compact: true, decimals: 0 })
}
