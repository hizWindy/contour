/**
 * The words of the run page's story and its companies (design 2C, 9 Dec 2026): the sentence under
 * the story's title, the left-out reasons, and a group's names.
 */
import type { LeadRow } from '@/api/types'
import { formatNumber, pluralise } from '@/lib/format'
import { NO_REASON_IN_LOG, type RunTally, type SkipReason } from './details-data'

/** A part of the run's one line, or 0 when it has none. */
export function part(tally: RunTally, label: string): number {
  return tally.parts.find((item) => item.label === label)?.value ?? 0
}

/** "15 already in HubSpot, 3 government bodies": the reasons, the commonest first. */
export function reasonWords(reasons: readonly SkipReason[], most = 4): string {
  const words = reasons.slice(0, most).map((item) => {
    const reason =
      item.reason === NO_REASON_IN_LOG
        ? 'with no reason in the log'
        : item.reason.charAt(0).toLowerCase() + item.reason.slice(1)
    return `${formatNumber(item.count)} ${reason}`
  })
  const rest = reasons.slice(most).reduce((sum, item) => sum + item.count, 0)
  if (rest > 0) words.push(`${formatNumber(rest)} more`)
  return words.join(', ')
}

/** "It found 72 companies, left out 21 and researched 51. 8 of them are good leads." */
export function storySentence(tally: RunTally, ended: boolean): string {
  if (tally.deciding) {
    const sofar = part(tally, 'Found so far')
    return sofar > 0
      ? `It is searching for companies: ${pluralise(sofar, 'company', 'companies')} so far.`
      : 'It is searching for companies.'
  }
  const found = part(tally, 'Found')
  const leftOut = part(tally, 'Left out')
  const researched = part(tally, 'Researched')
  const good = part(tally, 'Good leads')
  const goodWords = good === 1 ? '1 is a good lead' : `${formatNumber(good)} are good leads`
  if (ended) {
    return `It found ${pluralise(found, 'company', 'companies')}, left out ${formatNumber(leftOut)} and researched ${formatNumber(researched)}. ${good === 1 ? '1 of them is a good lead' : `${formatNumber(good)} of them are good leads`}.`
  }
  const toDo = found - leftOut
  return `It found ${pluralise(found, 'company', 'companies')} and left out ${formatNumber(leftOut)}. It has researched ${formatNumber(researched)} of ${formatNumber(toDo)} so far, and ${goodWords}.`
}

/** "Wattle Recruitment 58, Redgum Analytics 55, Lyrebird Media 52 and 14 more." */
export function namesLine(leads: readonly LeadRow[], total: number, most = 3): string {
  if (total === 0) return 'None.'
  const shown = leads.slice(0, most)
  if (shown.length === 0) return `${pluralise(total, 'company', 'companies')}.`
  const names = shown.map((lead) => `${lead.company} ${String(lead.score)}`).join(', ')
  const more = total - shown.length
  return more > 0 ? `${names} and ${formatNumber(more)} more.` : `${names}.`
}
