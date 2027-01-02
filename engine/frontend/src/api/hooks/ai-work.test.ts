/**
 * Asking what runs as a send lands (PLAN-V41 T3-9): now, and once more about 2 seconds later, since
 * what a send starts begins a moment after it. What the top bar shows is in `shell/ai-work.test.tsx`.
 */
import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LANDING_GAP_MS, refreshAiWorkSoon, runningKey, STARTED_BY_MS } from './ai-work'

/** A query client that writes down when it was asked to ask again, in seconds. */
function listening(): { client: QueryClient; asked: number[] } {
  const client = new QueryClient()
  const start = performance.now()
  const asked: number[] = []
  vi.spyOn(client, 'invalidateQueries').mockImplementation((filters) => {
    expect(filters?.queryKey).toEqual(runningKey())
    asked.push((performance.now() - start) / 1000)
    return Promise.resolve()
  })
  return { client, asked }
}

beforeEach(() => {
  vi.useFakeTimers()
})

describe('as a send lands', () => {
  it('asks now, once more about 2 seconds later, and then no more', () => {
    const { client, asked } = listening()
    refreshAiWorkSoon(client)
    expect(asked).toEqual([0])
    vi.advanceTimersByTime(STARTED_BY_MS)
    expect(asked).toEqual([0, 2])
    vi.advanceTimersByTime(60_000)
    expect(asked).toEqual([0, 2])
  })

  it('asks at most once a second for a batch of 30 notes, and 2 seconds after the last', () => {
    const { client, asked } = listening()
    for (let note = 0; note < 30; note += 1) {
      refreshAiWorkSoon(client)
      vi.advanceTimersByTime(300)
    }
    vi.advanceTimersByTime(60_000)
    const gaps = asked.slice(1).map((at, index) => at - (asked[index] ?? 0))
    expect(Math.min(...gaps) * 1000).toBeGreaterThanOrEqual(LANDING_GAP_MS)
    expect(asked.length).toBeLessThanOrEqual(10)
    expect(asked.at(-1)).toBeCloseTo(29 * 0.3 + 2)
  })

  it('asks once for two notes that land together', () => {
    const { client, asked } = listening()
    refreshAiWorkSoon(client)
    refreshAiWorkSoon(client)
    vi.advanceTimersByTime(STARTED_BY_MS)
    expect(asked).toEqual([0, 2])
  })

  it('keeps each query client to its own', () => {
    const one = listening()
    const two = listening()
    refreshAiWorkSoon(one.client)
    refreshAiWorkSoon(two.client)
    vi.advanceTimersByTime(STARTED_BY_MS)
    expect(one.asked).toEqual([0, 2])
    expect(two.asked).toEqual([0, 2])
  })
})
