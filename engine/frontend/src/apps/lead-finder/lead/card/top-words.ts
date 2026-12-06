/**
 * Words for the top of the lead card (PLAN-V34 T4-2, choice 25): the header's line and the strip's
 * numbers. Plain values and functions, so the parts that draw them stay components only.
 */
import type { LeadDetail } from '@/api/types'
import { formatDate, formatNumber } from '@/lib/format'
import { officeSource } from './v16-words'

/** What the strip says for a missing value. */
export const NOT_KNOWN_YET = 'Not known yet'

type Tiers = NonNullable<LeadDetail['tiers']>

/** "Professional services · Perth · Found 6 Dec 2026": the parts the lead has. */
export function identityLine(lead: LeadDetail): string {
  const parts = [lead.facts.industry.value, lead.facts.city.value]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter((part) => part !== '')
  parts.push(`Found ${formatDate(lead.created_at)}`)
  return parts.join(' · ')
}

/** A score kept between 0 and 100, for the bar. */
export function clamp(score: number): number {
  return Math.min(100, Math.max(0, score))
}

/** "Tier A" for a score, by the rules' lowest score of each tier, or "below Tier C". */
function tierWords(score: number, tiers: Tiers): string {
  if (score >= tiers.a) return 'Tier A'
  if (score >= tiers.b) return 'Tier B'
  if (score >= tiers.c) return 'Tier C'
  return 'below Tier C'
}

/** "It was 77, Tier A, before the dampener took off 10." Nothing when nothing was taken off. */
export function dampenedWords(lead: LeadDetail): string | null {
  const before = lead.score_before_dampeners ?? lead.score
  const off = before - lead.score
  if (off <= 0) return null
  const found = lead.dampeners.filter((item) => item.state === 'found' && !item.waived).length
  const what = found > 1 ? 'the dampeners' : 'the dampener'
  const tier = lead.tiers ? `, ${tierWords(before, lead.tiers)},` : ''
  return `It was ${formatNumber(before)}${tier} before ${what} took off ${formatNumber(off)}.`
}

/** "+36%", "-4%" or "0%": the change in 12 months, rounded. */
export function changeWords(change: number): string {
  const whole = Math.round(change)
  return `${whole > 0 ? '+' : ''}${String(whole)}%`
}

/** The office's one size on the strip, and where it came from. */
export interface OfficeSize {
  m2: number
  estimated: boolean
  /** "Property Daily", "Claude" or "the staff number". */
  source: string | null
}

/**
 * One office size, in the order the quick view used (choice 25): the current office's own area
 * when a tool gave one, else the size the rules used, else the research's own number.
 */
export function officeSize(lead: LeadDetail): OfficeSize | null {
  const office = lead.office
  if (office && office.area_m2 !== null) {
    return {
      m2: office.area_m2,
      estimated: office.area_basis === 'estimated',
      source: officeSource(office),
    }
  }
  const research = typeof lead.facts.office_m2.value === 'number' ? lead.facts.office_m2 : null
  if (lead.office_m2 !== null) {
    return {
      m2: lead.office_m2,
      estimated: lead.office_m2_estimated,
      source: research ? 'Claude' : lead.office_m2_estimated ? 'the staff number' : null,
    }
  }
  if (research && typeof research.value === 'number') {
    return { m2: research.value, estimated: research.label !== 'confirmed', source: 'Claude' }
  }
  return null
}
