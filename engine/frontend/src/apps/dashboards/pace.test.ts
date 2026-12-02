/**
 * The Sales pipeline's main chart, worked out (`pace.ts`, PLAN-V30 T4-2): the quarter across, clean
 * steps of money up, the money won from nothing on the first morning to Today, the target's
 * straight pace, the forecast from Today to the quarter's end, and the day under the pointer.
 * Made-up numbers only.
 */
import { describe, expect, it } from 'vitest'
import { PACE, PACE_ME } from './fixtures'
import { dayAt, daysBetween, moneySteps, pacePlot, paceTicks, stepWords } from './pace'

describe('the money axis', () => {
  it('steps in clean amounts to just past the biggest number', () => {
    expect(moneySteps(1_530_000)).toEqual([0, 500_000, 1_000_000, 1_500_000, 2_000_000])
    expect(moneySteps(1_000_000)).toEqual([0, 250_000, 500_000, 750_000, 1_000_000])
    expect(moneySteps(90_000)).toEqual([0, 25_000, 50_000, 75_000, 100_000])
    // Nothing at all still has an axis.
    expect(moneySteps(0)).toEqual([0, 25_000, 50_000, 75_000, 100_000])
  })

  it('writes each step short, as money is written on every page', () => {
    expect([0, 500_000, 1_500_000].map(stepWords)).toEqual(['A$0', 'A$500K', 'A$1.5M'])
  })
})

describe('the days', () => {
  it('counts whole days between two calendar days', () => {
    expect(daysBetween('2026-10-01', '2026-12-31')).toBe(91)
    expect(daysBetween('2026-10-01', '2026-10-01')).toBe(0)
  })

  it('names the quarter’s first day, each month’s first, and its last', () => {
    const ticks = paceTicks('2026-10-01', '2026-12-31')
    expect(ticks.map((tick) => [tick.label, tick.align])).toEqual([
      ['1 Oct', 'start'],
      ['1 Nov', 'center'],
      ['1 Dec', 'center'],
      ['31 Dec', 'end'],
    ])
    expect(ticks[1]?.x).toBeCloseTo(31 / 92)
  })
})

describe('the lines', () => {
  it('draws the money won from nothing on the first morning to Today, each day at its end', () => {
    const plot = pacePlot(PACE)
    expect(plot.steps.at(-1)).toBe(2_000_000)
    expect(plot.won[0]).toEqual({ x: 0, y: 0 })
    expect(plot.won).toHaveLength(PACE.points.length + 1)
    expect(plot.won.at(-1)?.x).toBeCloseTo(64 / 92)
    expect(plot.won.at(-1)?.y).toBeCloseTo(0.45)
    expect(plot.today).toBeCloseTo(64 / 92)
  })

  it('draws the target’s pace straight to the target, with its point at Today', () => {
    const pace = pacePlot(PACE).pace
    expect(pace?.to).toEqual({ x: 1, y: 0.75 })
    expect(pace?.today.x).toBeCloseTo(64 / 92)
    expect(pace?.today.y).toBeCloseTo(0.75 * (64 / 92))
    expect(pacePlot(PACE_ME).pace).toBeNull()
  })

  it('draws the forecast from the money won at Today to the quarter’s end', () => {
    const { forecast } = pacePlot(PACE)
    expect(forecast.from.y).toBeCloseTo(0.45)
    expect(forecast.to.x).toBe(1)
    expect(forecast.to.y).toBeCloseTo(0.765)
  })
})

describe('the day under the pointer', () => {
  it('finds the nearest day up to Today, with its money won and where we should have been', () => {
    const first = dayAt(PACE, 0)
    expect(first).toMatchObject({ day: '2026-10-01', won: 0 })
    expect(first?.pace).toBeCloseTo(1_500_000 / 92)
    expect(dayAt(PACE, 24 / 92)).toMatchObject({ day: '2026-10-24', won: 550_000 })
    // Past Today it stays on Today.
    expect(dayAt(PACE, 1)).toMatchObject({ day: '2026-12-03', won: 900_000 })
    expect(dayAt(PACE_ME, 1)?.pace).toBeNull()
    expect(dayAt({ ...PACE, points: [] }, 0.5)).toBeNull()
  })
})
