/**
 * The words of Leads that worked (PLAN-V35 T5-6, choice 37; the plan's "Words on screen"). The
 * lines, the groups' names, "Not enough data yet" and how it is counted are the server's; these
 * are the page's labels around them.
 */
import type { LeadsWorkedPick } from '@/api/hooks/report-helpers'
import { formatShortDate } from '@/lib/format'

/** The title: the tab's words on one screen, and the card's on the page that scrolls. */
export const LEADS_WORKED = 'Leads that worked'

/** Under the title, in one line: what the card shows. */
export const LEADS_WORKED_HOW =
  'Which sources, signs and industries brought the leads that became meetings and deals.'

export const NOT_ENOUGH = 'Not enough data yet'

/** "1 of the 3 months it needs is saved so far." */
export function monthsSavedWords(months: number, needed: number): string {
  const verb = months === 1 ? 'is' : 'are'
  return `${months.toString()} of the ${needed.toString()} months it needs ${verb} saved so far.`
}

/** "4 weeks", or "30 days" when it isn't whole weeks. */
export function withinWords(days: number): string {
  if (days > 0 && days % 7 === 0) {
    const weeks = days / 7
    return weeks === 1 ? '1 week' : `${weeks.toString()} weeks`
  }
  return days === 1 ? '1 day' : `${days.toString()} days`
}

export const SENT = 'Leads sent to HubSpot'

export function metWithinWords(days: number): string {
  return `Met within ${withinWords(days)}`
}

export function dealWithinWords(days: number): string {
  return `Deal within ${withinWords(days)}`
}

/** The lines were written then: "As of 1 Dec". */
export function asOfWords(madeAt: string, today?: string): string {
  return `As of ${formatShortDate(madeAt, today)}`
}

export const LOOK_FOR = 'What the Lead Finder should look for more'

/** What kind of thing a pick is, after its name: "Fast growth, a sign". */
export const PICK_KINDS: Readonly<Record<LeadsWorkedPick['by'], string>> = {
  source: 'a source',
  sign: 'a sign',
  industry: 'an industry',
}

export const BY_SOURCE = 'By source'
export const BY_SIGN = 'By sign'
export const BY_INDUSTRY = 'By industry'

/** The tables' column heads. */
export const COL_SENT = 'Sent'
export const COL_MET = 'Met'
export const COL_DEALS = 'Deals'
export const COL_SHARE = 'Met share'

/** A group that did best in its table: said in words with an icon, never by colour alone. */
export const BEST = 'Best share'

/** What a screen reader hears in a small group's empty share cell. */
export const TOO_FEW = 'Too few to judge'

/** A group too small, when the server gives no line of its own. */
export function tooSmallWords(minLeads: number): string {
  return `Fewer than ${minLeads.toString()} leads: too few to judge.`
}

export const NO_GROUPS = 'No leads to group here yet.'
export const NO_INDUSTRIES = 'No lead has come from an industry search yet.'

export const LOADING_LEADS_WORKED = 'Loading the leads that worked.'
export const LEADS_WORKED_FAILED = 'Leads that worked could not be loaded.'

// Admin's Search log: where the suggestions come from, and the way there.
export const OPEN_BD = 'Open BD pipeline'

/** "Leads that worked says to look for more of: Fast growth and Web search." */
export function lookForLine(labels: readonly string[]): string {
  const [last, ...rest] = [...labels].reverse()
  if (last === undefined) return ''
  const names = rest.length === 0 ? last : `${rest.reverse().join(', ')} and ${last}`
  return `${LEADS_WORKED} says to look for more of: ${names}.`
}

/** Before it has enough months: "Leads that worked: Not enough data yet." */
export function notEnoughLine(words: string | null | undefined): string {
  return `${LEADS_WORKED}: ${words?.trim() || NOT_ENOUGH}.`
}
