/**
 * Set up Key projects' list in value bands (20 Dec 2026, Al-khair's ask, waiting for his look): a
 * long list reads as three short ones, the biggest first. The edges, A$10M and A$5M, are **TBC**
 * with Levi. No band is drawn with no deal in it, and a list in one band has no band at all.
 */
import type { StrategyDeal } from '@/api/hooks/strategy-projects'
import { bandAbove, bandBetween, bandUnder } from './pop-up-words'

/** A$10M and A$5M, in cents. */
const TOP = 1_000_000_000
const MIDDLE = 500_000_000

/** Up to this many deals, the list stays one plain list: it is short anyway. */
export const FLAT_UP_TO = 8

export interface DealBand {
  key: 'top' | 'middle' | 'rest'
  label: string
  deals: StrategyDeal[]
  /** The band's deals' value, in cents. */
  cents: number
}

function amountOf(deal: StrategyDeal): number {
  return deal.amount_cents ?? 0
}

/** The bands that have a deal, the biggest first, each in the list's own order. */
export function bandsOf(deals: readonly StrategyDeal[], minCents: number): DealBand[] {
  const rest = minCents > 0 && minCents < MIDDLE ? bandBetween(minCents, MIDDLE) : bandUnder(MIDDLE)
  const bands: Omit<DealBand, 'cents'>[] = [
    { key: 'top', label: bandAbove(TOP), deals: deals.filter((deal) => amountOf(deal) >= TOP) },
    {
      key: 'middle',
      label: bandBetween(MIDDLE, TOP),
      deals: deals.filter((deal) => amountOf(deal) >= MIDDLE && amountOf(deal) < TOP),
    },
    { key: 'rest', label: rest, deals: deals.filter((deal) => amountOf(deal) < MIDDLE) },
  ]
  return bands
    .filter((band) => band.deals.length > 0)
    .map((band) => ({ ...band, cents: band.deals.reduce((sum, deal) => sum + amountOf(deal), 0) }))
}

/** The value of some deals, in cents. */
export function valueOf(deals: readonly StrategyDeal[]): number {
  return deals.reduce((sum, deal) => sum + amountOf(deal), 0)
}

const SEPARATOR = /^\s*[-–:|·,/]\s*/

/**
 * The deal's name without the company it starts with, as "Northwind Traders - Level 12" reads
 * "Level 12" beside "Northwind Traders". The whole name when nothing else is left.
 */
export function dealWithoutCompany(dealName: string, company: string | null): string {
  if (!company) return dealName
  const name = dealName.trim()
  if (!name.toLowerCase().startsWith(company.trim().toLowerCase())) return name
  const rest = name.slice(company.trim().length)
  if (rest !== '' && !SEPARATOR.test(rest)) return name // "Acme Foodservice" isn't "Acme Food"
  const left = rest.replace(SEPARATOR, '').trim()
  return left === '' ? name : left
}
