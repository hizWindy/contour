/**
 * The review card's waits (PLAN-V22 choices 19 and 22, PLAN-V33 choice 13), in one place, so a test
 * can shorten them.
 */
import { HOLD_MS } from '@/lib/hold'
import { TIMES } from '../voice/bar-session'

export const CARD_TIMES = {
  /** Enter does nothing for this long after the card opens (choice 19). */
  guard: 500,
  /** The hold before a send (choice 22). */
  hold: HOLD_MS,
  /**
   * No words for this long stops the card's listening (PLAN-V33 choice 13, TBC): the 2 minutes of
   * the conversation's own quiet stop.
   */
  quiet: TIMES.quiet,
  /** A task's or an email's preview waits this long after the last change. */
  preview: 400,
  /** How often a call's note is read again while the server sorts it. */
  sort: 2000,
}

export type CardTimes = typeof CARD_TIMES
