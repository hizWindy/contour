/**
 * The review card's countdown (PLAN-V22 T3-4, "How it should look and move"): a bar that empties
 * once over a real span of time, never a loop. The 5 second hold's toast shows it with the seconds
 * left. The card's listening has none: it listens until the card closes (PLAN-V33 choice 13).
 *
 * The parts are shared (`components/countdown.tsx`, PLAN-V27 T3-2): this keeps the card's words.
 */
import { Countdown } from '@/components/countdown'
import { holdWords } from './words'

/** The toast's line and its bar: the seconds left, and a bar that empties once. */
export function HoldCountdown({ ms }: { ms: number }) {
  return <Countdown ms={ms} words={holdWords} />
}
