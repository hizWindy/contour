/**
 * The Calendar tab's keys (PLAN-V41 choice 28): N books, T goes to today, D, W and M set the time,
 * and J, K and Enter move through the events and open one. Each is shown on the button it presses.
 *
 * A key does nothing while someone types, with Ctrl, Cmd, Alt or Shift held, or while a card, a
 * panel, a menu or a list is open: that keeps its own keys. A held key acts once.
 */
import { useEffect, useEffectEvent, useLayoutEffect, useRef, type FocusEvent } from 'react'
import { isTyping } from '@/lib/is-typing'
import { eventButton } from './booking/event-actions'

const SOMETHING_OPEN = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

/** A card, a panel, a menu or a list is open. */
export function somethingOpen(): boolean {
  return document.querySelector(SOMETHING_OPEN) !== null
}

/** The letter pressed, in lower case, when it is the page's to act on. Null when it isn't. */
export function pageKey(event: KeyboardEvent): string | null {
  if (event.defaultPrevented || event.repeat || isTyping(event)) return null
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null
  return somethingOpen() ? null : event.key.toLowerCase()
}

/** Runs a page's own letters. A letter with nothing to do (null) is left alone. */
export function usePageKeys(keys: Readonly<Record<string, (() => void) | null>>): void {
  const onKey = useEffectEvent((event: KeyboardEvent): void => {
    const key = pageKey(event)
    const run = key !== null && Object.hasOwn(keys, key) ? keys[key] : null
    if (!run) return
    event.preventDefault()
    run()
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      onKey(event)
    }
    document.addEventListener('keydown', listener)
    return () => {
      document.removeEventListener('keydown', listener)
    }
  }, [])
}

/** What J and K stop at: every event's own button, or its row in a list. */
const STOPS = '[data-calendar-event]'
/** A meeting's whole card or row (`focus-after.ts`): on its button, J and K go on from there. */
const ROW = '[data-row-id]'

/**
 * J and K through the events inside one box, in the order Tab reaches them. Give it `box`, and its
 * `onFocus` and `onBlur`: an event that is drawn again on another day, or by another answer, keeps
 * the focus it had.
 */
export function useEventKeys() {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const key = pageKey(event)
      if (key !== 'j' && key !== 'k') return
      // A card that is fading out of its list is no stop any more.
      const stops = Array.from(box.current?.querySelectorAll<HTMLElement>(STOPS) ?? []).filter(
        (stop) => stop.closest('[inert]') === null,
      )
      if (stops.length === 0) return
      const active = document.activeElement
      const row = active?.closest(ROW) ?? null
      const at = stops.findIndex((stop) => stop.contains(active) || row?.contains(stop) === true)
      const last = stops.length - 1
      const to =
        at === -1
          ? key === 'j'
            ? 0
            : last
          : Math.min(last, Math.max(0, at + (key === 'j' ? 1 : -1)))
      stops[to]?.focus()
      event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  const focused = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (focused.current === null || document.activeElement !== document.body) return
    eventButton(focused.current)?.focus({ preventScroll: true })
  })

  return {
    box,
    onFocus: (event: FocusEvent<HTMLElement>): void => {
      focused.current = event.target.dataset.eventId ?? null
    },
    onBlur: (): void => {
      focused.current = null
    },
  }
}
