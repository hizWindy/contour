/**
 * The words of Call tips, the folded line at the top of History (PLAN-V41 T3-8, choice 40). The
 * plan's own are "What your best calls share", "Only you see these." and the server's "Not enough
 * calls yet. Tips need about 20 connected calls with notes." The rest is a first draft, Al-khair's
 * to change at his look (TBC).
 *
 * A file of its own, as `words.ts` also goes with the Assistant's card and Today.
 */
import type { MyCallTips, TipCall } from '@/api/hooks/call-tips'
import { formatNumber, melbourneDate } from '@/lib/format'
import { dayHeading } from './words'

export const BEST_CALLS_SHARE = 'What your best calls share'
export const ONLY_YOU = 'Only you see these.'
/** What makes one of my calls a best call (`call_tips.py`: both numbers are TBC). */
export const WHAT_IS_BEST =
  'A best call led to a meeting within 21 days, or to a deal within 30 days.'

/** "Show the 6 calls", under a tip. */
export function showCallsWords(count: number): string {
  return count === 1 ? 'Show the call' : `Show the ${formatNumber(count)} calls`
}

/** "Written by AI on Mon 14 Dec." New ones come every 4 weeks. */
export function tipsWrittenWords(at: string, today: string): string {
  const day = melbourneDate(at)
  const words = dayHeading(day, today)
  const when = day === today ? 'today' : words === 'Yesterday' ? 'yesterday' : `on ${words}`
  return `Written by AI ${when}. New ones come every 4 weeks.`
}

/** Why there are none yet, with how far along I am: the server's sentence, then "You have 7." */
export function noTipsWords(tips: MyCallTips): string {
  const sentence = tips.sentence ?? ''
  if (tips.state !== 'not_enough' || tips.connected_calls === null) return sentence
  return `${sentence} You have ${formatNumber(tips.connected_calls)}.`.trim()
}

/** When one of its calls was: "Today", "Mon 9 Nov". */
export function tipCallDay(call: TipCall, today: string): string {
  return dayHeading(melbourneDate(call.called_at), today)
}

/** Who a call was with, for a call whose company we don't know. */
export const SOMEONE = 'A company not in Contour'
