/**
 * The Calendar page's address, and how each part of the page changes it (PLAN-V41 T2-2).
 *
 * It is the router's own `useSearchParams` but for one thing: **a change starts from what was asked
 * for last,** not from what is on the screen. The router draws a change when it is ready, and its
 * updater reads the address *drawn* last. So "Board" and then D, pressed while Board is still being
 * drawn, would both start from the same address, and the first press would be lost.
 *
 * The page keeps what its parts asked for (`useAsked`) and gives it to them (`AskedContext`).
 */
import { createContext, use, useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import { useLocation, useSearchParams, type NavigateOptions } from 'react-router'

/** Each address asked for and not drawn yet, the oldest first. */
type Asked = RefObject<readonly string[]>

/** Null where no page keeps them: a change then starts from the address on the screen. */
export const AskedContext = createContext<Asked | null>(null)

/** For the page itself. */
export function useAsked(): Asked {
  const asked = useRef<readonly string[]>([])
  const location = useLocation()
  useLayoutEffect(() => {
    // Two quick presses can be drawn one after the other, so only what this address answers is let
    // go. One nobody here asked for, like Back or a link, lets go of them all.
    const at = asked.current.indexOf(new URLSearchParams(location.search).toString())
    asked.current = at === -1 ? [] : asked.current.slice(at + 1)
  }, [location])
  return asked
}

/** Changes the address from the last one asked for. Null from `next`: no change. */
export type ChangeAddress = (
  next: (current: URLSearchParams) => URLSearchParams | null,
  options?: NavigateOptions,
) => void

/** The address on the screen, and how to change it. */
export function useAddress(): readonly [URLSearchParams, ChangeAddress] {
  const [params, setParams] = useSearchParams()
  const askedRef = use(AskedContext)
  const change = useCallback<ChangeAddress>(
    (next, options) => {
      const to = next(new URLSearchParams(askedRef?.current.at(-1) ?? params))
      if (to === null) return
      if (askedRef) askedRef.current = [...askedRef.current, to.toString()]
      setParams(to, options)
    },
    [askedRef, params, setParams],
  )
  return [params, change]
}
