/**
 * The words of Admin's Core Signal credits (PLAN-V30 T1-2, choice 12), apart from the card so they
 * can be tested on their own. The backend sends the numbers and the level; these say them.
 *
 * The level is `ok`, `amber` from 80% of the month's budget, or `stopped` once a company read (14
 * credits) no longer fits, when paid reads wait for next month. Searches and checks are free, so
 * they never stop. The Health row above the card says the same level as its state: OK, "Look
 * soon" (amber) or Problem.
 */
import type { CoreSignalMonth, CoreSignalPurpose, CoreSignalUsage } from '@/api/types'
import { monthLabel, monthName } from '@/components/growth/growth-words'
import { formatDateTime, formatNumber, pluralise } from '@/lib/format'

export const USAGE_TITLE = 'Core Signal credits this month'
export const USAGE_ABOUT =
  'Every call, by what it was for. Searches and checks are free; reading a company costs 14 credits.'
export const USAGE_LOADING = "Loading Core Signal's credits."
export const USAGE_FAILED = "Core Signal's credits couldn't be loaded."
export const USAGE_NONE = 'No calls to Core Signal this month.'
export const USAGE_OFF = 'Core Signal is off, and nothing has been used.'

/** What each kind of call is, in the order the backend sends them. */
export const PURPOSES: Record<CoreSignalPurpose, { label: string; meaning: string }> = {
  research: { label: 'Research', meaning: 'Growth numbers for the leads a run researches' },
  trigger: { label: 'Trigger', meaning: 'Growing companies found for a run' },
  tracking: { label: 'Monthly tracking', meaning: 'The companies we follow, read again' },
  check: { label: 'Checks', meaning: "Health's free check, and test reads" },
  alerts: { label: 'Change alerts', meaning: "Core Signal's daily changes" },
  contacts: { label: 'Get email', meaning: "A person's work email, on a click" },
}

/** "1 Jan", from a calendar date like "2027-01-01". */
export function dayMonth(day: string): string {
  const found = /^\d{4}-(\d{2})-(\d{2})/.exec(day)
  return found ? `${String(Number(found[2]))} ${monthName(Number(found[1]) - 1)}` : day
}

/** "1,640 of 2,000 credits used." The card's title says it is this month. */
export function usedWords(usage: CoreSignalUsage): string {
  return `${formatNumber(usage.used)} of ${pluralise(usage.budget, 'credit')} used.`
}

export type UsageTone = 'ok' | 'amber' | 'stopped'

/**
 * The level in words, under the meter. With an icon in the card, so it never rests on colour.
 * - ok: "33% of the month's budget. It starts again on 1 Jan."
 * - amber: "Close to the month's budget: 82% used. Paid reads stop at 2,000 credits."
 * - stopped: "Paid reads wait until 1 Jan: a company read is 14 credits, and 10 are left."
 */
export function levelWords(usage: CoreSignalUsage): { tone: UsageTone; text: string } {
  const again = dayMonth(usage.starts_again)
  if (usage.budget <= 0) {
    return { tone: 'stopped', text: "Paid reads are off: the month's budget is 0 credits." }
  }
  if (usage.level === 'stopped') {
    return {
      tone: 'stopped',
      text: `Paid reads wait until ${again}: a company read is 14 credits, and ${formatNumber(usage.left)} ${usage.left === 1 ? 'is' : 'are'} left.`,
    }
  }
  if (usage.level === 'amber') {
    return {
      tone: 'amber',
      text: `Close to the month's budget: ${String(usage.used_per_cent)}% used. Paid reads stop at ${pluralise(usage.budget, 'credit')}.`,
    }
  }
  return {
    tone: 'ok',
    text: `${String(usage.used_per_cent)}% of the month's budget. It starts again on ${again}.`,
  }
}

/** "Core Signal says 3,860 credits are left on the account (2 Dec 2026, 2:00 pm)." */
export function balanceWords(usage: CoreSignalUsage): string | null {
  if (usage.credits_left === null) {
    return null
  }
  const when = usage.credits_left_at ? ` (${formatDateTime(usage.credits_left_at)})` : ''
  const verb = usage.credits_left === 1 ? 'is' : 'are'
  return `Core Signal says ${pluralise(usage.credits_left, 'credit')} ${verb} left on the account${when}.`
}

/** "Last error: Too many requests to Core Signal (2 Dec 2026, 9:10 am)." This month's. */
export function lastErrorWords(usage: CoreSignalUsage): string | null {
  if (!usage.last_error) {
    return null
  }
  const when = usage.last_error_at ? ` (${formatDateTime(usage.last_error_at)})` : ''
  const said = usage.last_error.replace(/[.\s]+$/, '')
  return `Last error: ${said}${when}.`
}

/** "Nov 2026, 280 credits in 50 calls", or "Oct 2026, none". */
function monthWords(month: CoreSignalMonth): string {
  const name = monthLabel(`${month.month}-01`)
  return month.calls === 0
    ? `${name}, none`
    : `${name}, ${pluralise(month.credits, 'credit')} in ${pluralise(month.calls, 'call')}`
}

/** "Before this month: Nov 2026, 280 credits in 50 calls; Oct 2026, none." Null with none before. */
export function earlierWords(usage: CoreSignalUsage): string | null {
  const earlier = usage.months.slice(1)
  if (earlier.length === 0) {
    return null
  }
  return `Before this month: ${earlier.map(monthWords).join('; ')}.`
}

/** The month's credits for the tracking: its share of the budget, rounded down, as the backend's. */
export function trackingCredits(budget: number, share: number): number {
  return Math.floor(Math.round(budget * share * 1e6) / 1e6)
}

/**
 * Monthly tracking against its share of the month (PLAN-V30 T2-3), the share from the Settings
 * page: "Monthly tracking has used 324 of its 1,000 credits. Its share of the month, 50%, is set
 * on the Settings tab." Null while the share isn't known.
 */
export function trackingWords(usage: CoreSignalUsage, share: number | null): string | null {
  if (share === null || !Number.isFinite(share) || share < 0 || usage.budget <= 0) {
    return null
  }
  const per = `${String(Math.round(share * 100))}%`
  const credits = trackingCredits(usage.budget, share)
  if (credits < 14) {
    return `Monthly tracking reads nothing: its share of the month is ${per}, on the Settings tab.`
  }
  const used = usage.months[0]?.by_purpose.find((item) => item.purpose === 'tracking')?.credits ?? 0
  if (used + 14 > credits) {
    return `Monthly tracking has used its share: ${formatNumber(used)} of ${pluralise(credits, 'credit')}. It reads again from ${dayMonth(usage.starts_again)}.`
  }
  return `Monthly tracking has used ${formatNumber(used)} of its ${pluralise(credits, 'credit')}. Its share of the month, ${per}, is set on the Settings tab.`
}

/** Whether anything was called in any month listed. */
export function anyUse(usage: CoreSignalUsage): boolean {
  return usage.months.some((month) => month.calls > 0)
}
