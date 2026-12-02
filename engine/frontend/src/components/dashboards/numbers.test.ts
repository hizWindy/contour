// @vitest-environment node
/** The arithmetic and the words behind the Dashboards' pieces (PLAN-V30 T3-3). */
import { describe, expect, it } from 'vitest'
import {
  amountOf,
  biggestDropKey,
  scaleMax,
  shareOf,
  trendFormat,
  trendSummary,
  valueWords,
} from './numbers'
import { isDashStatus, STATUS_META, STATUS_ORDER, statusLabel } from './status'
import {
  FIELD_OPACITY_MAX,
  FIELDS,
  RING_OPACITY,
  RINGS,
  VIEW_HEIGHT,
  VIEW_WIDTH,
} from './surface-art'
import { inSwitcherOrder } from './switcher'
import type { FunnelStep, TrendPoint } from './types'
import { amberWords, verdictWords } from './words'

const weeks = (values: Array<number | string>): TrendPoint[] =>
  values.map((value, index) => ({ label: `${(index + 1).toString()} Nov`, value }))

describe('a value', () => {
  it('is a number for drawing, money included', () => {
    expect(amountOf({ kind: 'count', value: 12, display: '12' })).toBe(12)
    expect(amountOf({ kind: 'money', value: '1010000.00' })).toBe(1010000)
    expect(amountOf({ kind: 'money', value: 'not money' })).toBe(0)
  })

  it('is in words as on screen: the server’s, or Money’s short form in A$', () => {
    expect(valueWords({ kind: 'percent', value: 38, display: '38%' })).toBe('38%')
    expect(valueWords({ kind: 'ratio', value: 1.2, display: '1.2x' })).toBe('1.2x')
    expect(valueWords({ kind: 'money', value: '1010000' })).toBe('A$1.01M')
    expect(valueWords({ kind: 'money', value: '25000', currency: 'USD' })).toBe('US$25K')
  })
})

describe('the trend in words', () => {
  it('says every week, the last as this week, and the highest', () => {
    expect(trendSummary(weeks([2, 3, 2, 4, 3, 5, 4, 4]))).toBe(
      'Last 8 weeks: 2, 3, 2, 4, 3, 5, 4, and 4 this week. Highest: 5, in the week of 6 Nov.',
    )
  })

  it('says when the highest is this week, or when nothing changed', () => {
    expect(trendSummary(weeks([1, 2, 3]))).toBe(
      'Last 3 weeks: 1, 2, and 3 this week. Highest: 3, this week.',
    )
    expect(trendSummary(weeks([4, 4, 4]))).toBe(
      'Last 3 weeks: 4, 4, and 4 this week. The same every week.',
    )
  })

  it('handles one week and none', () => {
    expect(trendSummary(weeks([7]))).toBe('This week: 7.')
    expect(trendSummary([])).toBe('')
  })

  it('uses the server’s words, else writes them like the KPI’s own value', () => {
    expect(trendSummary([{ label: '1 Nov', value: 0.4, display: '40%' }])).toBe('This week: 40%.')
    expect(trendFormat({ kind: 'percent', value: 31, display: '31%' })(31.25)).toBe('31.3%')
    expect(trendFormat({ kind: 'ratio', value: 1.2, display: '1.2x' })(1.25)).toBe('1.3x')
    expect(trendFormat({ kind: 'money', value: '1' })(1010000)).toBe('A$1.01M')
    expect(trendFormat(null)('950000')).toBe('A$950K')
    expect(trendFormat(null)(1234)).toBe('1,234')
  })
})

describe('the biggest drop', () => {
  const steps: FunnelStep[] = [
    { key: 'new', label: 'New leads', count: 80, went_on_pct: 45, stopped: 44 },
    { key: 'called', label: 'Called', count: 36, went_on_pct: 33, stopped: 24 },
    { key: 'deal', label: 'Deal opened', count: 12 },
  ]

  it('is the step the server marks', () => {
    expect(
      biggestDropKey(steps.map((step) => ({ ...step, biggest_drop: step.key === 'new' }))),
    ).toBe('new')
  })

  it('else the step with the lowest share that went on, never the last step', () => {
    expect(biggestDropKey(steps)).toBe('called')
  })

  it('is none when nobody stopped, or nobody came', () => {
    expect(
      biggestDropKey(
        steps.map((step) => ({ ...step, went_on_pct: step.went_on_pct ? 100 : null })),
      ),
    ).toBeNull()
    expect(biggestDropKey([{ key: 'a', label: 'A', count: 0, went_on_pct: 0 }])).toBeNull()
    expect(biggestDropKey([])).toBeNull()
  })
})

describe('a bar’s length', () => {
  it('is its share of the longest, from 0 to 100', () => {
    expect(scaleMax([3, 5, 4])).toBe(5)
    expect(shareOf(3, 5)).toBe(60)
    expect(shareOf(9, 5)).toBe(100)
  })

  it('is never a division by nothing', () => {
    expect(scaleMax([])).toBe(1)
    expect(scaleMax([0, -2, Number.NaN])).toBe(1)
    expect(shareOf(0, 5)).toBe(0)
    expect(shareOf(-1, 5)).toBe(0)
    expect(shareOf(Number.NaN, 5)).toBe(0)
  })
})

describe('the status words', () => {
  it('are four, the most urgent first, each with a word and an icon', () => {
    expect(STATUS_ORDER).toEqual(['needs_you', 'behind', 'watch', 'on_track'])
    for (const status of STATUS_ORDER) {
      expect(STATUS_META[status].label.length).toBeGreaterThan(0)
      expect(STATUS_META[status].icon).toBeTruthy()
    }
    expect(STATUS_ORDER.filter((status) => STATUS_META[status].amber)).toEqual([
      'needs_you',
      'behind',
    ])
  })

  it('know a status from another word', () => {
    expect(isDashStatus('behind')).toBe(true)
    expect(isDashStatus('late')).toBe(false)
    expect(isDashStatus('toString')).toBe(false)
    expect(statusLabel('needs_you')).toBe('Needs you')
    expect(statusLabel(null)).toBeNull()
  })
})

describe('the words', () => {
  it('end a verdict as a sentence', () => {
    expect(verdictWords('Not yet')).toBe('Not yet.')
    expect(verdictWords(' Mostly. ')).toBe('Mostly.')
    expect(verdictWords('Yes!')).toBe('Yes!')
  })

  it('count what needs a look', () => {
    expect(amberWords(1)).toBe('1 needs a look')
    expect(amberWords(2)).toBe('2 need a look')
  })
})

describe('the switcher’s order', () => {
  it('puts Overview first and keeps the rest as given', () => {
    const order = inSwitcherOrder([
      { key: 'bd', label: 'BD pipeline' },
      { key: 'sales', label: 'Sales pipeline' },
      { key: 'overview', label: 'Overview' },
    ]).map((module) => module.key)
    expect(order).toEqual(['overview', 'bd', 'sales'])
    expect(
      inSwitcherOrder([{ key: 'bd', label: 'BD pipeline' }]).map((module) => module.key),
    ).toEqual(['bd'])
  })
})

describe('the colour fields', () => {
  it('are three families of rings, the tint strongest at their middle', () => {
    expect(FIELDS.map((field) => field.tone)).toEqual([1, 2, 3])
    for (const field of FIELDS) expect(field.rings).toHaveLength(RINGS)
    expect(FIELD_OPACITY_MAX).toBeCloseTo(1 - (1 - RING_OPACITY) ** RINGS, 10)
    expect(FIELD_OPACITY_MAX).toBeLessThan(0.8)
  })

  it('stay inside their drawing, so no ring is cut at its edge', () => {
    for (const field of FIELDS) {
      for (const ring of field.rings) {
        expect(ring).toMatch(/^M[\d.]+ [\d.]+C.*Z$/)
        const numbers = (ring.match(/-?[\d.]+/g) ?? []).map(Number)
        const xs = numbers.filter((_, index) => index % 2 === 0)
        const ys = numbers.filter((_, index) => index % 2 === 1)
        expect(Math.min(...xs), field.key).toBeGreaterThan(0)
        expect(Math.max(...xs), field.key).toBeLessThan(VIEW_WIDTH)
        expect(Math.min(...ys), field.key).toBeGreaterThan(0)
        expect(Math.max(...ys), field.key).toBeLessThan(VIEW_HEIGHT)
      }
    }
  })

  it('are the same every time', async () => {
    const again = await import('./surface-art')
    expect(again.FIELDS).toBe(FIELDS)
    expect(FIELDS[0]?.rings[0]?.slice(0, 40)).toMatch(/^M\d/)
  })
})
