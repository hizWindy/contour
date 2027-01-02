/**
 * For tests with the clock stopped (`startManualClock`): moves it in steps, as a clock goes, since
 * what one tick draws may start the next. To the millisecond. Then what takes no time on the clock,
 * like reading an answer. The app never uses it.
 */
import { act } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

/** The real one, from before the clock was stopped. */
const immediately = setImmediate

/*
  A test that runs out of time goes on in the background. In the middle of a step it also keeps
  React's `act` open, and then no test after it draws anything. So the test's end stops it at its
  next step, and waits for that step.
*/
let test = 0
let going: Promise<void> = Promise.resolve()
afterEach(async () => {
  test += 1
  await going.catch(() => undefined)
})

/** A short wait is followed closely. A day is followed by the minute, or it takes seconds. */
function stepOf(ms: number): number {
  if (ms > 3_600_000) return 60_000
  return ms > 20_000 ? 1000 : 250
}

async function move(ms: number, mine: number): Promise<void> {
  const step = async (wait: () => Promise<unknown>): Promise<void> => {
    if (test !== mine) throw new Error('This test ran out of time, so it stops here.')
    await act(async () => {
      await wait()
    })
  }
  const size = stepOf(ms)
  for (let left = ms; left > 0; left -= size) {
    await step(() => vi.advanceTimersByTimeAsync(Math.min(left, size)))
  }
  for (let turn = 0; turn < 4; turn += 1) {
    await step(async () => {
      await new Promise((next) => {
        immediately(next)
      })
      await vi.advanceTimersByTimeAsync(0)
    })
  }
}

export function pass(ms: number): Promise<void> {
  going = move(ms, test)
  return going
}
