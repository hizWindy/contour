/**
 * The Demo band (PLAN-V39 choices 15 and 16, T3-2): one solid line across the top of every page of
 * the demo site, so nobody takes it for live. It shows only when the server says this is the demo
 * (`useIsDemo`). On live it draws nothing and does nothing.
 *
 * - **Its look:** Ink with the page's colour for its words (Stone on Ink in light, Ink on Stone in
 *   dark), solid, never glass. It is not a status, so it wears none of the state colours: the
 *   connection bar's Ochre and Cobalt lines stay their own, and both can show at once, the band
 *   first.
 * - **Its words** are the plan's. Under 640px the second sentence is kept for a screen reader
 *   only, so the band is one line on a phone.
 * - **Where:** in the app frame it is in the page's flow, above the connection bar and the top bar,
 *   and scrolls away with the page. The pages outside the frame draw it too: the sign-in and
 *   Welcome pages lay it over their top edge (`className`), so their layout doesn't change.
 * - **The browser tab's title** starts with "Demo · " while the band shows, whoever writes the
 *   title: the top bar, or a page's own `<title>` (`useDemoTitle`).
 */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { useIsDemo } from '@/api/hooks/demo'
import { askWhoAgainOnDemo } from '@/api/query'
import { cn } from '@/lib/utils'
import { ResetLine } from './connection-bar'

/** What the tab's title starts with on the demo site. */
export const DEMO_TITLE = 'Demo · '

/**
 * For a page outside the frame whose layout fills the screen (sign-in, Welcome): the band lies
 * over the page's top edge and scrolls with it, so nothing under it moves or grows.
 */
export const DEMO_BAND_OVER_PAGE = 'absolute inset-x-0 top-0 z-20'

/**
 * Keeps "Demo · " at the start of the tab's title while `on`. It watches the page's head, so a
 * title written later (a new page's name, a page's own `<title>`) gets it too. When it stops, the
 * title is as its writer left it.
 */
function useDemoTitle(on: boolean): void {
  useEffect(() => {
    if (!on) return undefined
    const mark = (): void => {
      if (!document.title.startsWith(DEMO_TITLE)) document.title = DEMO_TITLE + document.title
    }
    mark()
    const watch = new MutationObserver(mark)
    watch.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => {
      watch.disconnect()
      if (document.title.startsWith(DEMO_TITLE)) {
        document.title = document.title.slice(DEMO_TITLE.length)
      }
    }
  }, [on])
}

/**
 * The band over the top edge of a page outside the frame (sign-in, Welcome), so the page keeps its
 * layout. While the demo resets, the reset's calm line sits under it.
 */
export function DemoBandOverPage() {
  if (!useIsDemo()) return null
  return (
    <div className={DEMO_BAND_OVER_PAGE}>
      <DemoBand />
      <ResetLine />
    </div>
  )
}

/**
 * On the demo site, asks "who is signed in" again when the tab gets the focus back and when the
 * person moves to another page, so a project hidden or shown by an admin meanwhile changes here
 * too, with no reload (PLAN-V39 T4-3). At most once in five seconds (`askWhoAgainOnDemo`).
 */
function useDemoSwitchesFresh(on: boolean): void {
  const client = useQueryClient()
  const { pathname } = useLocation()
  const was = useRef(pathname)
  useEffect(() => {
    if (!on || was.current === pathname) return
    was.current = pathname
    askWhoAgainOnDemo(client)
  }, [on, pathname, client])
  useEffect(() => {
    if (!on) return undefined
    const ask = (): void => {
      if (document.visibilityState === 'visible') askWhoAgainOnDemo(client)
    }
    window.addEventListener('focus', ask)
    document.addEventListener('visibilitychange', ask)
    return () => {
      window.removeEventListener('focus', ask)
      document.removeEventListener('visibilitychange', ask)
    }
  }, [on, client])
}

export function DemoBand({ className }: { className?: string }) {
  const demo = useIsDemo()
  useDemoTitle(demo)
  useDemoSwitchesFresh(demo)
  if (!demo) return null
  return (
    <div
      role="note"
      data-slot="demo-band"
      className={cn(
        'shrink-0 bg-foreground px-3 py-1.5 text-ui text-background sm:px-4 print:hidden',
        className,
      )}
    >
      <p>
        <span className="font-semibold">Demo site</span> · Made-up data.
        <span className="max-sm:sr-only"> Nothing here reaches HubSpot, email or Claude.</span>
      </p>
    </div>
  )
}
