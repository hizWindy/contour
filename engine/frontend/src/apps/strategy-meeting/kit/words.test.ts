/**
 * What changed since the last meeting, in words: Key projects' panel and the meeting screen say it
 * the same way (`listChangeWords`, `noChangesSince`). Made-up values only.
 */
import { describe, expect, it } from 'vitest'
import type { StrategyChange } from '@/api/hooks/strategy-projects'
import { listChangeWords, noChangesSince } from './words'

const TODAY = '2026-12-22'
const SINCE = '2026-12-15'
const SECTIONS = { bd_now: 'BD this quarter', bd_next: 'BD next quarter' }

function change(kind: StrategyChange['kind'], more: Partial<StrategyChange> = {}): StrategyChange {
  return {
    kind,
    from_cents: null,
    to_cents: null,
    from_on: null,
    to_on: null,
    from_section: null,
    to_section: null,
    ...more,
  }
}

describe('what changed since the last meeting', () => {
  it.each([
    [change('new'), 'New on the list since 15 Dec'],
    [
      change('value', { from_cents: 110_000_000, to_cents: 150_000_000 }),
      'Value went from A$1.1M to A$1.5M',
    ],
    [
      change('value', { from_cents: null, to_cents: 85_000_000 }),
      'Value went from Not set to A$850K',
    ],
    [
      change('strategy_on', { from_on: '2026-12-12', to_on: '2026-12-22' }),
      'Strategy date moved from 12 Dec to 22 Dec',
    ],
    [
      change('close_on', { from_on: '2027-03-01', to_on: null }),
      'Contract by moved from 1 Mar 2027 to Not set',
    ],
    [
      change('section', { from_section: 'bd_next', to_section: 'bd_now' }),
      'Moved from BD next quarter to BD this quarter',
    ],
    [
      change('section', { from_section: 'cr_now', to_section: 'bd_now' }),
      'Moved to another section',
    ],
  ])('says %o as "%s"', (one, words) => {
    expect(listChangeWords(one, SINCE, SECTIONS, TODAY)).toBe(words)
  })

  it('says "New on the list" alone when there was no meeting before', () => {
    expect(listChangeWords(change('new'), null, SECTIONS, TODAY)).toBe('New on the list')
  })

  it('says when nothing changed', () => {
    expect(noChangesSince(SINCE, TODAY)).toBe('No changes since 15 Dec')
  })
})
