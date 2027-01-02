/**
 * The last look and time picked on Calendar, kept in this browser (PLAN-V41 choice 10): the page
 * opens on them when its address names neither. Only the two switches are kept. The days, whose
 * meetings and a filter are not: the page always opens on now and on my own.
 *
 * A browser that keeps nothing (a private window) opens on Calendar and Week each time.
 */
import { LOOKS, SPANS, type Choice } from './view'

const CHOICE_KEY = 'calendar.view'

function oneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return values.some((item) => item === value)
}

/** The choice kept, or null when there is none, or none that can be read. */
export function keptChoice(): Choice | null {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(CHOICE_KEY) ?? 'null')
    if (typeof kept !== 'object' || kept === null) return null
    const { look, time } = kept as { look?: unknown; time?: unknown }
    return oneOf(LOOKS, look) && oneOf(SPANS, time) ? { look, span: time } : null
  } catch {
    return null
  }
}

export function keepChoice({ look, span }: Choice): void {
  try {
    window.localStorage.setItem(CHOICE_KEY, JSON.stringify({ look, time: span }))
  } catch {
    // Kept for this visit only.
  }
}
