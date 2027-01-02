/**
 * Back, and what opens over the Calendar tab (PLAN-V41 T2-11): a meeting, the Summary, my deals
 * with no next meeting, the brief and "How did it go?".
 *
 * Opening one is a step in the browser's history, so Back closes it. Closing it any other way (its
 * X, Esc, an answer that is saved) goes back over that step, so none is left, and the next Back
 * leaves the page.
 *
 * - **How far back:** the entry of what is open keeps the place of the entry under it, the one with
 *   nothing open. From the Summary to one of its meetings is two steps: Back shows the Summary
 *   again, and closing the meeting closes both.
 * - **With no step of ours under it** (a link on another page, a pasted address) there is nothing to
 *   go back over, so the address changes in its place. From that panel to a next one is a step:
 *   Back shows the first one again, and closing the next closes both.
 * - **What is on the screen stays.** Beside an open panel someone can go to another week, or
 *   scroll. The entry under it still has the page as it was, so it gets the page as it is, before
 *   anything of the old one is seen. Back closes the panel too, and does nothing else.
 * - **On a phone** the sheet has its own step on top (`back-step.ts`). That one goes first. So does
 *   any on the entry that closes: of a panel that opened there again on the way, or of one that was
 *   open through a reload.
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { NavigationType, useLocation, useNavigationType, type Location } from 'react-router'
import { onSheetStep, stepGoes } from '@/components/bottom-sheet/back-step'
import { hasOpen, withOpen } from './address'
import { useAddress } from './use-address'

const QUIETLY = { replace: true, preventScrollReset: true } as const

/** On the entry of something open: the place of the entry under it, which has nothing open. */
const UNDER = 'contour-calendar-under'
/** The longest a step may take to go. After that the address is changed in its place. */
const STEP_WAIT_MS = 500

/** What the page drew last. Places are the router's own count of its history, from 0. */
interface Drawn {
  location: Location
  open: boolean
  /** Null: this router keeps no places, like a test's. */
  place: number | null
  /** The place to go back to. Its own: nothing of ours is under it. */
  under: number | null
}

/** A way back that has begun. */
interface Going {
  to: number | null
  /** As it began, a phone's sheet had its own step on top. */
  sheet: boolean
  /** What is open on the entry it ends on closes too. Not after a Back that shows that entry. */
  closes: boolean
  /** The entry it waits to leave, as words. */
  at: string
  timer: number
  then: (() => void)[]
}

function entryNow(): Record<string, unknown> {
  const state: unknown = window.history.state
  return typeof state === 'object' && state !== null ? (state as Record<string, unknown>) : {}
}

function placeNow(): number | null {
  const { idx } = entryNow()
  return typeof idx === 'number' ? idx : null
}

export interface OpenSteps {
  /** Closes what is open. */
  close: () => void
  /** Closes it, then does this once its step is gone: what opens next may have a step of its own. */
  closeThen: (then: () => void) => void
  /** What was open has closed by itself (the booking card). Its sheet takes its own step away. */
  closed: () => void
}

export function useOpenSteps(): OpenSteps {
  const [, change] = useAddress()
  const location = useLocation()
  const how = useNavigationType()
  const changeNow = useRef(change)
  const drawn = useRef<Drawn | null>(null)
  const going = useRef<Going | null>(null)

  useLayoutEffect(() => {
    changeNow.current = change
  })

  useLayoutEffect(() => {
    const was = drawn.current
    // React's StrictMode runs this twice.
    if (was?.location === location) return
    const place = placeNow()
    const open = hasOpen(new URLSearchParams(location.search))
    let under = place
    if (open && place !== null) {
      const kept = entryNow()[UNDER]
      let to: unknown = kept
      // After Back or Forward only the entry itself can say it.
      if (kept === undefined && was !== null && how !== NavigationType.Pop) {
        to = was.open ? was.under : was.place
      }
      under = typeof to === 'number' ? Math.min(to, place) : place
      if (under < place) window.history.replaceState({ ...entryNow(), [UNDER]: under }, '')
    }
    drawn.current = { location, open, place, under }

    const closedByBack =
      was?.open === true && !open && place !== null && was.under === place && was.place !== place
    if (!closedByBack) return
    const shown = withOpen(new URLSearchParams(was.location.search), null)
    const scrolled = window.scrollY
    // Once the router has put this entry's own scroll back, and before the browser paints.
    queueMicrotask(() => {
      if (shown.toString() !== new URLSearchParams(location.search).toString()) {
        changeNow.current(() => shown, { ...QUIETLY, flushSync: true })
      }
      if (window.scrollY !== scrolled) window.scrollTo(0, scrolled)
    })
  }, [location, how])

  /** One step of the way back, or its end. */
  const onward = useCallback((): void => {
    const way = going.current
    if (way === null) return
    window.clearTimeout(way.timer)
    const end = (): void => {
      going.current = null
      if (way.closes && way.to === drawn.current?.under) {
        changeNow.current((now) => (hasOpen(now) ? withOpen(now, null) : null), QUIETLY)
      }
      for (const then of way.then) then()
    }
    const place = placeNow()
    let back = way.sheet ? 1 : 0
    if (!way.sheet && way.to !== null && place !== null) {
      // On the entry that closes, the address may change only once no sheet's step is over it.
      back = place > way.to ? place - way.to : way.closes && onSheetStep() ? 1 : 0
    }
    if (back === 0) {
      end()
      return
    }
    way.at = JSON.stringify(entryNow())
    way.timer = window.setTimeout(end, STEP_WAIT_MS)
    window.history.go(-back)
  }, [])

  useEffect(() => {
    const onPop = (): void => {
      const way = going.current
      // The very Back that closed a sheet is heard here too, and nothing has moved since.
      if (way === null || way.at === JSON.stringify(entryNow())) return
      window.clearTimeout(way.timer)
      way.sheet = false
      // Once the router and the sheet have heard it too.
      way.timer = window.setTimeout(onward)
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.clearTimeout(going.current?.timer)
      going.current = null
    }
  }, [onward])

  const start = useCallback(
    (then: (() => void) | null, byItself: boolean): void => {
      const now = drawn.current
      if (!now?.open) {
        then?.()
        return
      }
      if (going.current !== null) {
        if (then) going.current.then.push(then)
        return
      }
      const why = stepGoes()
      // A link in the sheet goes on to another page: Back from there opens this again.
      if (why === 'leave') return
      const { place, under } = now
      // Back, with a step of ours to go over: what is there shows again, as it is.
      const shows = why === 'back' && place !== null && under !== null && place > under
      const way: Going = {
        to: shows ? place - 1 : under,
        sheet: onSheetStep(),
        closes: !shows,
        at: JSON.stringify(entryNow()),
        timer: 0,
        then: then ? [then] : [],
      }
      going.current = way
      if (byItself && way.sheet) way.timer = window.setTimeout(onward, STEP_WAIT_MS)
      else onward()
    },
    [onward],
  )

  const close = useCallback((): void => {
    start(null, false)
  }, [start])
  const closeThen = useCallback(
    (then: () => void): void => {
      start(then, false)
    },
    [start],
  )
  const closed = useCallback((): void => {
    start(null, true)
  }, [start])
  return { close, closeThen, closed }
}
