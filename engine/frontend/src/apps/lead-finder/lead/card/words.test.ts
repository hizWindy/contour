import { describe, expect, it } from 'vitest'
import { fact, makeLead } from '../test-lead'
import {
  abnDetails,
  abnNameCheck,
  abnNumber,
  abnPage,
  abnStatus,
  officeLine,
  whenWords,
  type AbnFacts,
} from './words'

const TODAY = '2026-11-10'

function line(since: string | null, fitout: string | null = null): string {
  const lead = makeLead()
  return officeLine(
    { ...lead, facts: { ...lead.facts, office_since: fact(since), last_fitout: fact(fitout) } },
    TODAY,
  )
}

describe('the office line (PLAN-V11 B5)', () => {
  it('says how long the company has been at its address', () => {
    expect(line('2017')).toBe('At this address since 2017 (9 years).')
    expect(line('2017-03')).toBe('At this address since March 2017 (9 years).')
    expect(line('2017-12-04')).toBe('At this address since December 2017 (8 years).')
    expect(line('2025-11')).toBe('At this address since November 2025 (1 year).')
  })

  it('counts a year alone from 1 July, like the rules', () => {
    // 1 July 2018 to 10 Nov 2026 is 8.4 years; the rules count it the same way.
    expect(line('2018')).toBe('At this address since 2018 (8 years).')
    expect(line('2026')).toBe('At this address since 2026 (under a year).')
  })

  it('adds the last fitout when it came after the move-in', () => {
    expect(line('2015', '2024-05')).toBe(
      'At this address since 2015 (11 years). Last fitout May 2024.',
    )
    // A fitout before the move-in is part of the move.
    expect(line('2015-06', '2015-03')).toBe('At this address since June 2015 (11 years).')
    expect(line(null, '2019-06')).toBe('Last fitout June 2019.')
  })

  it('says a move still to come as one', () => {
    expect(line('2027-03')).toBe('Moving to this address in March 2027.')
  })

  it('says "Not known yet" when nothing is known or the date is unreadable', () => {
    expect(line(null)).toBe('Not known yet.')
    expect(line('some time ago')).toBe('Not known yet.')
    expect(line('2017-13')).toBe('Not known yet.')
  })
})

describe("a date the card's way (PLAN-V34 T6-4)", () => {
  it('writes a month as "March 2015" and a year as it is, and leaves other text alone', () => {
    expect(whenWords('2015-03')).toBe('March 2015')
    expect(whenWords('2015-3')).toBe('March 2015')
    expect(whenWords('2015-03-14')).toBe('March 2015')
    expect(whenWords(' 2015 ')).toBe('2015')
    expect(whenWords('mid-2028')).toBeNull()
    expect(whenWords('2028 or later')).toBeNull()
    expect(whenWords('2015-13')).toBeNull()
    expect(whenWords(null)).toBeNull()
  })
})

/** A made-up ABN record: the number fails the ABN's check digits, so it is nobody's. */
function abn(changes: Partial<AbnFacts> = {}): AbnFacts {
  return {
    number: '12345678901',
    official_name: 'ACME SAMPLE PTY LTD',
    status: 'active',
    status_since: '2009-05-14',
    years_trading: 17,
    entity_type: 'Australian Private Company',
    state: 'VIC',
    how_found: 'name_search',
    source_url: null,
    name_differs: false,
    read_at: '2026-12-01T00:00:00Z',
    ...changes,
  }
}

describe("ABN Lookup's words (PLAN-V34 T6-3, choice 41)", () => {
  it('says how long an active ABN has traded, with its year and whole years', () => {
    expect(abnStatus(abn())).toBe('Trading since 2009 · 17 years')
    expect(abnStatus(abn({ status_since: '2025-06-01', years_trading: 1 }))).toBe(
      'Trading since 2025 · 1 year',
    )
    expect(abnStatus(abn({ status_since: '2026-09-01', years_trading: 0 }))).toBe(
      'Trading since 2026 · under a year',
    )
    expect(abnStatus(abn({ years_trading: null }))).toBe('Trading since 2009')
  })

  it('says an active ABN with no day is active, with no "since" and no years', () => {
    expect(abnStatus(abn({ status_since: null, years_trading: null }))).toBe('ABN active')
    expect(abnStatus(abn({ status_since: 'not a day' }))).toBe('ABN active')
  })

  it('says a cancelled ABN is cancelled, never trading', () => {
    expect(abnStatus(abn({ status: 'cancelled', status_since: '2021-07-01' }))).toBe(
      'ABN cancelled since 2021',
    )
    expect(abnStatus(abn({ status: 'cancelled', status_since: null, years_trading: 4 }))).toBe(
      'ABN cancelled',
    )
  })

  it('writes the number as the ABR does, and links only 11 digits to its page', () => {
    // Made up: it fails the ABN's check digits too.
    expect(abnNumber('98765432109')).toBe('ABN 98 765 432 109')
    expect(abnPage('98765432109')).toBe('https://abr.business.gov.au/ABN/View?abn=98765432109')
    expect(abnNumber('9876 543')).toBe('ABN 9876 543')
    expect(abnPage('9876 543')).toBeNull()
    expect(abnPage('98765432109&x=1')).toBeNull()
  })

  it('gives the number, then the entity type and the state it has', () => {
    expect(abnDetails(abn())).toBe('ABN 12 345 678 901 · Australian Private Company · VIC')
    expect(abnDetails(abn({ entity_type: null }))).toBe('ABN 12 345 678 901 · VIC')
    expect(abnDetails(abn({ entity_type: ' ', state: null }))).toBe('ABN 12 345 678 901')
  })

  it("asks for a check with ABN Lookup's own name, as the ABR writes it", () => {
    expect(abnNameCheck(abn())).toBeNull()
    expect(abnNameCheck(abn({ name_differs: true, official_name: 'ABC SAMPLE PTY LTD' }))).toBe(
      "ABN Lookup's name is ABC SAMPLE PTY LTD.",
    )
    expect(abnNameCheck(abn({ name_differs: true, official_name: 'ABC SAMPLE PTY. LTD.' }))).toBe(
      "ABN Lookup's name is ABC SAMPLE PTY. LTD.",
    )
    expect(abnNameCheck(abn({ name_differs: true, official_name: ' ' }))).toBeNull()
  })
})
