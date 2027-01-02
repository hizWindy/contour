/**
 * For tests with the clock stopped (`startManualClock`): moves it in steps, as a clock goes, since
 * what one tick draws may start the next. To the millisecond. Then what takes no time on the clock,
 * like reading an answer. The app never uses it.
 */
import { act } from '@testing-library/react'
import { vi } from 'vitest'

/** The real one, from before the clock was stopped. */
const immediately = setImmediate

export async function pass(ms: number): Promise<void> {
  const step = ms > 20_000 ? 1000 : 250
  for (let left = ms; left > 0; left -= step) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(left, step))
    })
  }
  for (let turn = 0; turn < 4; turn += 1) {
    await act(async () => {
      await new Promise((next) => {
        immediately(next)
      })
      await vi.advanceTimersByTimeAsync(0)
    })
  }
}
