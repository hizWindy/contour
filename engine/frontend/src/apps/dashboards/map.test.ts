/**
 * The server's dashboard in the shared pieces' shape (`map.ts`, PLAN-V30 T4-1 and T4-2): the
 * server's words for counts, shares and ratios, money for `Money`, a blank target with no line and
 * no status, the answer split from its verdict, weeks named by their first day, your own bar lit,
 * and a stage's open deals with the part that counts. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import {
  answerOf,
  barsOf,
  barsPickable,
  changeOf,
  dayLabel,
  kpiOf,
  meaningOf,
  stageBarsOf,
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
  PIPELINE_COVER,
  PIPELINE_COVER_ME,
  REPS,
  STAGES,
  WAITING,
  WON_QUARTER,
  WON_QUARTER_ME,
} from './fixtures'

describe('a number', () => {
  it('keeps the server’s words for a count and a share, and leaves money to Money', () => {
    expect(valueOf('count', '12', '12')).toEqual({ kind: 'count', value: 12, display: '12' })
    expect(valueOf('percent', '37.5', '38%')).toEqual({
      kind: 'percent',
      value: 37.5,
      display: '38%',
    })
    expect(valueOf('aud', '1010000.00', 'A$1.01M')).toEqual({ kind: 'money', value: '1010000.00' })
    expect(valueOf('count', null, 'None yet')).toBeNull()
    // With no words of its own, the same rules as the server's.
    expect(valueOf('percent', '42.5')).toMatchObject({ display: '43%' })
    expect(valueOf('count', '0.9')).toMatchObject({ display: '0.9' })
  })

  it('keeps a ratio as one, in the server’s words or with one place and an x', () => {
    expect(valueOf('ratio', '1.05', '1.1x')).toEqual({
      kind: 'ratio',
      value: 1.05,
      display: '1.1x',
    })
    expect(valueOf('ratio', '1')).toEqual({ kind: 'ratio', value: 1, display: '1.0x' })
    expect(valueOf('ratio', '0.84')).toMatchObject({ display: '0.8x' })
  })
})

describe('a KPI card', () => {
  it('says its meaning with its period, and a count of how things stand alone', () => {
    expect(meaningOf(FIRST_MEETINGS)).toBe('First meetings with new leads, last 30 days.')
    expect(meaningOf(WAITING)).toBe('Leads called with no meeting since and no later call.')
    // A month's name keeps its capital (Card coding's cards, PLAN-V35 T3-5).
    expect(meaningOf({ meaning: 'Coded, and not exported yet', period: 'November 2026' })).toBe(
      'Coded, and not exported yet, November 2026.',
    )
    expect(meaningOf({ meaning: 'Claims paid', period: 'This month' })).toBe(
      'Claims paid, this month.',
    )
    // So does a quarter's short months (the Strategy meeting report, PLAN-V38 T7-1).
    expect(meaningOf({ meaning: 'Key projects', period: 'Oct to Dec 2026' })).toBe(
      'Key projects, Oct to Dec 2026.',
    )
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
      value_text: 'A$820K',
      target: '1500000.00',
      target_line: 'Target A$1.5M',
      pace: '1010000.00',
      pace_line: 'Where we should be today: A$1.01M',
      trend: [{ day: '2026-12-03', value: '820000.00' }],
    })
    expect(won.value).toEqual({ kind: 'money', value: '820000.00' })
    expect(won.target).toEqual({ value: { kind: 'money', value: '1500000.00' }, words: null })
    expect(won.pace).toEqual({ kind: 'money', value: '1010000.00' })
    expect(
      trendOf({
        ...FIRST_MEETINGS,
        unit: 'aud',
        trend: [{ day: '2026-12-03', value: '820000.00' }],
      }),
    ).toEqual([{ label: '27 Nov', value: '820000.00' }])
  })
})

describe('the Sales pipeline’s cards', () => {
  it('shows won this quarter in money against its target and today’s pace', () => {
    const won = kpiOf(WON_QUARTER)
    expect(won.value).toEqual({ kind: 'money', value: '900000.00' })
    expect(won.target?.value).toEqual({ kind: 'money', value: '1500000.00' })
    expect(won.pace).toEqual({ kind: 'money', value: '1027173.91' })
    expect(won.status).toBe('watch')
  })

  it('shows pipeline cover as a ratio, with the server’s target line, and no trend of one week', () => {
    const cover = kpiOf(PIPELINE_COVER)
    expect(cover.value).toEqual({ kind: 'ratio', value: 1.05, display: '1.1x' })
    expect(cover.target?.words).toBe('Target 1.0x')
    // Only today's is known: one week says nothing the number doesn't.
    expect(trendOf(PIPELINE_COVER)).toEqual([{ label: '27 Nov', value: 1.05, display: '1.1x' }])
    expect(cover.trend).toEqual([])
  })

  it('says why there is no number in the server’s words, and has no target, pace or status on Just me', () => {
    const cover = kpiOf(PIPELINE_COVER_ME)
    expect(cover.value).toBeNull()
    expect(cover.blank).toBe('No target')
    expect(cover.target).toBeNull()
    expect(kpiOf(PIPELINE_COVER).blank).toBeNull()
    const won = kpiOf(WON_QUARTER_ME)
    expect(won.target).toBeNull()
    expect(won.pace).toBeNull()
    expect(won.status).toBeNull()
    expect(won.note).toBe("The quarter's target is the team's, so Just me has no target line.")
  })
})

describe('the trend', () => {
  it('names each week by its first day, and leaves out a week that couldn’t be counted', () => {
    expect(dayLabel('2026-12-03')).toBe('3 Dec')
    expect(dayLabel('not a day')).toBe('not a day')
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

  it('draws each rep’s target as a tick, lights your own bar, and this week in a chart of weeks', () => {
    const reps = barsOf(REPS)
    expect(reps[0]).toEqual({
      key: '7001',
      label: 'Jo Sample',
      value: { kind: 'count', value: 2, display: '2' },
      marker: { kind: 'count', value: 4, display: '4' },
      highlight: true,
    })
    expect(reps[1]?.highlight).toBe(false)
    const weeks = barsOf(MY_WEEKS)
    expect(weeks.filter((bar) => bar.highlight).map((bar) => bar.label)).toEqual(['3 Dec'])
    expect(weeks[0]?.marker).toEqual({ kind: 'count', value: 0.9, display: '0.9' })
  })

  it('lets bars be picked only when the server sends what each counts', () => {
    expect(barsPickable(REPS)).toBe(true)
    const before = { ...REPS, bars: REPS.bars.map(({ rows: _rows, ...bar }) => bar) }
    expect(barsPickable(before)).toBe(false)
  })

  it('draws each stage as its open deals, with the part that counts solid, and its deals in words', () => {
    expect(stageBarsOf(STAGES).map((bar) => [bar.label, bar.detail])).toEqual([
      ['Early stages', '2 deals.'],
      ['Proposal', '3 deals, 1 gone quiet.'],
      ['Negotiation', 'No open deals.'],
      ['On hold', '1 deal.'],
    ])
    expect(stageBarsOf(STAGES)[1]).toMatchObject({
      key: 'proposal',
      value: { kind: 'money', value: '1150000.00' },
      part: { kind: 'money', value: '500000.00' },
    })
    // A stage with no deals has nothing to count.
    expect(stageBarsOf(STAGES)[2]?.part).toBeNull()
  })
})
