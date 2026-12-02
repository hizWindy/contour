/**
 * The server's dashboard in the shared pieces' shape (`map.ts`, PLAN-V30 T4-1): the server's words
 * for counts and shares, money for `Money`, a blank target with no line and no status, the answer
 * split from its verdict, weeks named by their first day. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import {
  answerOf,
  barsOf,
  changeOf,
  kpiOf,
  meaningOf,
  stepsOf,
  trendOf,
  valueOf,
  weekLabel,
} from './map'
import {
  CALL_TO_MEETING,
  CALLS_MADE,
  FIRST_MEETINGS,
  FUNNEL,
  MY_WEEKS,
  REPS,
  WAITING,
} from './fixtures'

describe('a number', () => {
  it('keeps the server’s words for a count and a share, and leaves money to Money', () => {
    expect(valueOf('count', '12', '12')).toEqual({ kind: 'count', value: 12, display: '12' })
    expect(valueOf('percent', '37.5', '38%')).toEqual({
      kind: 'percent',
      value: 37.5,
      display: '38%',
    })
    expect(valueOf('aud', '1010000.00', '$1M')).toEqual({ kind: 'money', value: '1010000.00' })
    expect(valueOf('count', null, 'None yet')).toBeNull()
    // With no words of its own, the same rules as the server's.
    expect(valueOf('percent', '42.5')).toMatchObject({ display: '43%' })
    expect(valueOf('count', '0.9')).toMatchObject({ display: '0.9' })
  })
})

describe('a KPI card', () => {
  it('says its meaning with its period, and a count of how things stand alone', () => {
    expect(meaningOf(FIRST_MEETINGS)).toBe('First meetings with new leads, last 30 days.')
    expect(meaningOf(WAITING)).toBe('Leads called with no meeting since and no later call.')
  })

  it('shows the server’s target line, its change with an arrow, and its status', () => {
    const card = kpiOf(FIRST_MEETINGS)
    expect(card.value).toEqual({ kind: 'count', value: 3, display: '3' })
    expect(card.target?.words).toBe('Target 8: 4 a rep a month, 2 reps')
    expect(card.change).toEqual({ direction: 'up', words: 'Up 1 on the 30 days before' })
    expect(card.status).toBe('behind')
    expect(card.note).toBe('Plus 1 booked for the weeks ahead.')
    expect(kpiOf(CALLS_MADE).change?.direction).toBe('down')
  })

  it('draws a share’s change that rounds to nothing as flat, as its words say', () => {
    expect(changeOf(CALL_TO_MEETING)).toEqual({
      direction: 'flat',
      words: 'Same as the 30 days before',
    })
    expect(changeOf({ ...CALL_TO_MEETING, change_line: null })).toBeNull()
  })

  it('has no target, no pace and no status when its target is blank', () => {
    const blank = kpiOf({ ...FIRST_MEETINGS, target: null, target_line: null, status: 'behind' })
    expect(blank.target).toBeNull()
    expect(blank.pace).toBeNull()
    expect(blank.status).toBeNull()
  })

  it('says a count of problems has no target, and keeps Needs you', () => {
    const card = kpiOf(WAITING)
    expect(card.target?.words).toBe('Target: none')
    expect(card.status).toBe('needs_you')
  })

  it('writes a money target through Money, with today’s pace', () => {
    const won = kpiOf({
      ...FIRST_MEETINGS,
      unit: 'aud',
      value: '820000.00',
      value_text: '$820k',
      target: '1500000.00',
      target_line: 'Target $1.5M',
      pace: '1010000.00',
      pace_line: 'Where we should be today: $1M',
      trend: [{ day: '2026-12-03', value: '820000.00' }],
    })
    expect(won.value).toEqual({ kind: 'money', value: '820000.00' })
    expect(won.target).toEqual({ value: { kind: 'money', value: '1500000.00' }, words: null })
    expect(won.pace).toEqual({ kind: 'money', value: '1010000.00' })
    expect(won.trend).toEqual([{ label: '27 Nov', value: '820000.00' }])
  })
})

describe('the trend', () => {
  it('names each week by its first day, and leaves out a week that couldn’t be counted', () => {
    expect(weekLabel('2026-12-03')).toBe('27 Nov')
    expect(weekLabel('2026-11-05')).toBe('30 Oct')
    const points = trendOf(CALL_TO_MEETING)
    expect(points).toHaveLength(6)
    expect(points[0]).toEqual({ label: '23 Oct', value: 33.3, display: '33%' })
    expect(points.at(-1)).toEqual({ label: '27 Nov', value: 37.5, display: '38%' })
  })
})

describe('the answer', () => {
  it('splits the verdict from the rest of the server’s line', () => {
    expect(
      answerOf({
        verdict: 'Not yet',
        line: 'Not yet. 3 of 8 first meetings booked. Leads stall after the first call.',
      }),
    ).toEqual({
      verdict: 'Not yet',
      sentence: '3 of 8 first meetings booked. Leads stall after the first call.',
    })
  })

  it('is the sentence alone when there is no verdict (no target)', () => {
    expect(
      answerOf({ verdict: null, line: '3 first meetings booked in the last 30 days.' }),
    ).toEqual({ verdict: null, sentence: '3 first meetings booked in the last 30 days.' })
  })
})

describe('the charts', () => {
  it('has the funnel’s steps with the share that went on, and nobody stopped at the last', () => {
    const steps = stepsOf(FUNNEL)
    expect(steps.map((step) => step.count)).toEqual([12, 8, 3, 2, 1])
    expect(steps[1]).toEqual({
      key: 'called',
      label: 'Called',
      count: 8,
      went_on_pct: 37.5,
      stopped: 5,
      biggest_drop: true,
    })
    expect(steps.at(-1)).toMatchObject({ went_on_pct: null, stopped: null })
  })

  it('draws each rep’s target as a tick, and lights this week in a chart of weeks', () => {
    const reps = barsOf(REPS)
    expect(reps[0]).toEqual({
      key: '7001',
      label: 'Jo Sample',
      value: { kind: 'count', value: 2, display: '2' },
      marker: { kind: 'count', value: 4, display: '4' },
      highlight: false,
    })
    const weeks = barsOf(MY_WEEKS)
    expect(weeks.filter((bar) => bar.highlight).map((bar) => bar.label)).toEqual(['3 Dec'])
    expect(weeks[0]?.marker).toEqual({ kind: 'count', value: 0.9, display: '0.9' })
  })
})
