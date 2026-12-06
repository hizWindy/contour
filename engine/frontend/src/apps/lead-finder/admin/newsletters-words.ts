/**
 * The Newsletters tab's words (PLAN-V34 T3-4, "Words on screen": "Newsletters", "On", "Off",
 * "Last read 6:30 am" and "12 items, 2 companies in 30 days"), apart from the page so it exports
 * only the page.
 */
import type { NewsletterKind } from '@/api/hooks/newsletters'
import { addDays } from '@/lib/due-date'
import { formatShortDate, formatTime, melbourneDate, pluralise } from '@/lib/format'

export const NEWSLETTERS = 'Newsletters'
export const ON = 'On'
export const OFF = 'Off'

/**
 * The card's line under its title: when the outlets that are on are read, and the job that reads
 * them (its name on the Schedules tab, which the page links to).
 */
export const READ_WHEN = 'Read on weekday mornings, while “Read the newsletters” is on in'
export const SCHEDULES = 'Schedules'

/** Choice 21: an outlet goes on in the file, with a commit at the laptop, after its terms are read. */
export const SWITCH_ON_LINE =
  'A newsletter is switched on in the outlets file at the laptop, after its terms are read.'

export const EMPTY_TITLE = 'No newsletters yet.'
export const EMPTY_NEXT =
  'Add them to the outlets file at the laptop. Each one starts off until its terms are read.'

/** Choice 24: property news only marks a company past the lead stage. */
export const PROPERTY_NOTE =
  'It brings no company into a run: a signed lease or a move only shows a company has picked its next office.'

const KIND_WORDS: Record<NewsletterKind, string> = {
  national: 'National news',
  city: 'City news',
  growth: 'Growth news',
  trade: 'Trade news',
  property: 'Property news',
}

/** "Growth news for all of Australia", "City news for Perth", "Trade news for insurance". */
export function kindWords(kind: NewsletterKind, covers: string | null): string {
  const what = covers?.trim() ? covers.trim() : 'all of Australia'
  return `${KIND_WORDS[kind]} for ${what}`
}

/**
 * "Last read 6:30 am" today, "Last read yesterday, 6:30 am", "Last read 2 Dec, 6:30 am", or
 * "Never read". In Melbourne time. Pass `today` (`YYYY-MM-DD`) in a test.
 */
export function lastReadWords(at: string | null, today: string = melbourneDate()): string {
  if (!at) return 'Never read'
  const day = melbourneDate(at)
  const time = formatTime(at)
  if (day === today) return `Last read ${time}`
  if (day === addDays(today, -1)) return `Last read yesterday, ${time}`
  return `Last read ${formatShortDate(at, today)}, ${time}`
}

/** "12 items, 2 companies in 30 days", "12 items, no companies in 30 days" or "No items in 30 days". */
export function countsWords(items: number, companies: number, days: number): string {
  const span = `in ${pluralise(days, 'day')}`
  if (items === 0 && companies === 0) return `No items ${span}`
  const found = companies === 0 ? 'no companies' : pluralise(companies, 'company', 'companies')
  return `${pluralise(items, 'item')}, ${found} ${span}`
}
