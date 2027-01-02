/**
 * Room above a bar fixed at the bottom of the screen (WCAG 2.2 2.4.11, Focus Not Obscured). While
 * the bar shows, the page's scroller (the document) keeps `scroll-padding-bottom` of the bar's
 * height plus 1rem. A control the keyboard lands on then scrolls up above the bar, instead of
 * stopping under it. Without the bar, the padding goes.
 *
 * The bars use it: "Check and send" on the pre-read, Send on Call logs, "Prep a call" on a
 * company's page, "Start run" on a tablet or a phone, Results' send bar, Today's Speak bar and the
 * voice bar. A bar that is fixed only on a phone passes `active` for when it is.
 *
 * The height is measured, and measured again when the bar changes size (a reason line coming or
 * going). A bar that can't be measured, as in tests with no layout, gets 7rem.
 *
 * The tallest height is also `--bottom-bar` on the page, so something else fixed at the bottom
 * (the Assistant's research tray, PLAN-V27, and the toasts on a phone) sits above the bar instead
 * of over it.
 *
 * The phone's Menu at the bottom (PLAN-V33 T5-4, choice 37) keeps its room the same way, but it
 * isn't a page's bar: while a page pins its own bar (the voice bar too), the Menu hides, so nothing
 * stacks at the bottom. `usePageBar()` says when one does, and the Menu's own room never counts.
 * The room is taken before the screen is drawn, so the Menu never shows for a moment on a page
 * that has its own bar. That holds for a bar drawn in the page's first frame: a page whose bar is
 * sure to come draws it while the page loads too, greyed out (the company page, Today's Speak and
 * Start on a phone). Drawn late, the Menu would show first, and the top bar's menu button would
 * come in and push the breadcrumbs along (PLAN-V33 T5-4).
 */
import { useLayoutEffect, useState, useSyncExternalStore } from 'react'

/** The room over the bar's own height. */
const ROOM_PX = 16

/** When the bar can't be measured: about a bar with a line of words and a 44px button. */
const UNMEASURED = '7rem'

/** What keeps room at the bottom: a page's own bar, or the phone's Menu (which isn't a bar). */
export type BottomPart = 'bar' | 'menu'

/** Each part at the bottom showing now, by its own token, with its height. Usually one. */
const parts = new Map<object, { height: number; part: BottomPart }>()

/** Told when a page's bar comes or goes (`usePageBar`). */
const listeners = new Set<() => void>()
let barShown = false

function applyRoom(): void {
  const root = document.documentElement
  if (parts.size === 0) {
    root.style.removeProperty('scroll-padding-bottom')
    root.style.removeProperty('--bottom-bar')
  } else {
    const tallest = Math.max(...[...parts.values()].map(({ height }) => height))
    root.style.setProperty(
      'scroll-padding-bottom',
      tallest > 0 ? `${String(Math.ceil(tallest) + ROOM_PX)}px` : UNMEASURED,
    )
    root.style.setProperty(
      '--bottom-bar',
      tallest > 0 ? `${String(Math.ceil(tallest))}px` : UNMEASURED,
    )
  }
  const shown = [...parts.values()].some(({ part }) => part === 'bar')
  if (shown !== barShown) {
    barShown = shown
    for (const listener of listeners) listener()
  }
}

/** How tall what is at the foot of the page is now, in pixels. 0: nothing is there. */
export function bottomBarHeight(): number {
  return Math.max(0, ...[...parts.values()].map(({ height }) => height))
}

/** Keeps the room while the bar is there: the returned function gives it back. */
function holdRoom(bar: HTMLElement, part: BottomPart): () => void {
  const token = {}
  const measure = (): void => {
    parts.set(token, { height: bar.getBoundingClientRect().height, part })
    applyRoom()
  }
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(bar, { box: 'border-box' })
  return () => {
    observer.disconnect()
    parts.delete(token)
    applyRoom()
  }
}

/**
 * Pass the result as the bar's `ref`. `active`: the bar is fixed at the bottom now (false on a
 * laptop, for a bar that sits in the page there). `part`: "menu" only for the phone's Menu.
 */
export function useBarRoom(
  active = true,
  part: BottomPart = 'bar',
): (bar: HTMLElement | null) => void {
  const [bar, setBar] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!active || !bar) return undefined
    return holdRoom(bar, part)
  }, [active, bar, part])
  return setBar
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** True while a page pins its own bar at the bottom (the voice bar too), not the Menu. */
export function usePageBar(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => barShown,
    () => false,
  )
}
