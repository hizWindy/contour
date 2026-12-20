/** Set up Key projects' value bands and short deal names (20 Dec 2026). */
import { describe, expect, it } from 'vitest'
import type { StrategyDeal } from '@/api/hooks/strategy-projects'
import { manySuggestedDeals, suggestedDeals } from './fixtures'
import { bandsOf, dealWithoutCompany, valueOf } from './set-up-bands'

const MILLION = 100_000_000

function withAmount(id: string, cents: number | null): StrategyDeal {
  return { ...suggestedDeals().deals[0], hubspot_deal_id: id, amount_cents: cents }
}

describe('bandsOf', () => {
  it('puts each deal in its band, the biggest first, in the list’s own order', () => {
    const { deals, min_value_cents: min } = manySuggestedDeals()
    const bands = bandsOf(deals, min)
    expect(
      bands.map((band) => [band.label, band.deals.map((d) => d.hubspot_deal_id), band.cents]),
    ).toEqual([
      ['A$10M or more', ['9201', '9202'], 30 * MILLION],
      ['A$5M to A$10M', ['9203', '9204', '9205', '9206'], 27 * MILLION],
      ['A$2M to A$5M', ['9101', '9207', '9208', '9103', '9102', '9104'], 1_820_000_000],
    ])
  })

  it('counts A$10M and A$5M in the band above, and draws no empty band', () => {
    const bands = bandsOf(
      [
        withAmount('a', 10 * MILLION),
        withAmount('b', 5 * MILLION),
        withAmount('c', 4.99 * MILLION),
      ],
      2 * MILLION,
    )
    expect(bands.map((band) => band.key)).toEqual(['top', 'middle', 'rest'])
    expect(bandsOf([withAmount('a', 3 * MILLION)], 2 * MILLION).map((b) => b.key)).toEqual(['rest'])
  })

  it('names the last band "Under A$5M" when the list has no lower limit, and puts a deal with no value there', () => {
    const bands = bandsOf([withAmount('a', 12 * MILLION), withAmount('b', null)], 0)
    expect(bands.map((band) => [band.label, band.cents])).toEqual([
      ['A$10M or more', 12 * MILLION],
      ['Under A$5M', 0],
    ])
  })

  it('adds up some deals’ value', () => {
    expect(valueOf([withAmount('a', 3 * MILLION), withAmount('b', null)])).toBe(3 * MILLION)
  })
})

describe('dealWithoutCompany', () => {
  it.each([
    ['Fabrikam Health - New head office', 'Fabrikam Health', 'New head office'],
    ['Litware: Melbourne office', 'Litware', 'Melbourne office'],
    ['northwind traders | Level 12', 'Northwind Traders', 'Level 12'],
    ['Fourth Coffee – Roastery offices', 'Fourth Coffee', 'Roastery offices'],
  ])('leaves out the company the deal starts with: %s', (name, company, short) => {
    expect(dealWithoutCompany(name, company)).toBe(short)
  })

  it.each([
    ['Alpine Ski House', 'Alpine Ski House'],
    ['Acme Foodservice upgrade', 'Acme Food'],
    ['Head office over two levels', 'Northwind Traders'],
    ['Head office', null],
  ])(
    'keeps the whole name when nothing else is left or it isn’t the company: %s',
    (name, company) => {
      expect(dealWithoutCompany(name, company)).toBe(name)
    },
  )
})
