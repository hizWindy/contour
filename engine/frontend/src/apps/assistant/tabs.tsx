/**
 * The Assistant's pages as tabs at the top, on a phone (PLAN-V33 T4-5, choice 26): Today, Tasks,
 * Meetings, Call logs and Weekly report (PLAN-V35 T5-2), those this person may see, in the menu's
 * order.
 *
 * - **Only on a phone** (under 640px, `PHONE`), and only on the pages themselves: a pre-read's
 *   own page keeps its own top. A laptop has the side menu.
 * - **Links, not a tab list:** each page has its own address, so Back works and a page can be
 *   shared, as Admin's tabs are. The page you are on is marked for a screen reader
 *   (`aria-current`), and the accent's underline slides to it (the motion kit's `TabIndicator`;
 *   with reduced motion it just moves).
 * - **One row,** each tab at least 44px tall and as wide as its name, with the room left shared
 *   evenly, so no name is cut: the five names fit 390px (TBC; four tabs had equal widths). Should
 *   they ever not fit (bigger text), the row scrolls sideways inside itself, and the page you
 *   are on is brought into view. Words only: the names with their icons wouldn't fit 390px.
 * - **Drawn once for the pages** (the Assistant's route holds it), so it stays put while a page's
 *   code comes, and the underline slides from tab to tab.
 */
import { useEffect, useRef } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { TabIndicator } from '@/components/motion/tab-indicator'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import type { NavItem } from '@/shell/nav'
import { useVisiblePages } from '@/shell/visible-pages'
import { ASSISTANT_NAME } from './words'

/** A path without its last slash: "/assistant/" is "/assistant". */
function bare(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, '') : path
}

/** The pages, and the backend's name of their project (`AppModule.app`), for an open page's rule. */
interface TabsProps {
  pages: readonly NavItem[]
  app: string | undefined
}

export function AssistantTabs({ pages, app }: TabsProps) {
  const phone = useMediaQuery(PHONE)
  const { pathname } = useLocation()
  const shown = useVisiblePages(pages, app)
  const here = bare(pathname)
  const row = useRef<HTMLElement>(null)
  const drawn = phone && shown.length >= 2 && shown.some((page) => page.to === here)
  // A row that had to scroll sideways (bigger text) keeps the page you are on in view.
  useEffect(() => {
    if (!drawn) return
    const current = row.current?.querySelector<HTMLElement>('[aria-current="page"]')
    if (typeof current?.scrollIntoView === 'function') {
      current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [drawn, here])
  if (!drawn) return null
  return (
    <nav
      ref={row}
      aria-label={ASSISTANT_NAME}
      data-slot="assistant-tabs"
      className="-mx-4 -mt-2 no-scrollbar flex overflow-x-auto border-b px-2"
    >
      {shown.map((page) => {
        // The page itself, with or without its last slash: "/assistant/" is Today.
        const active = page.to === here
        return (
          <Link
            key={page.to}
            to={page.to}
            aria-current={active ? 'page' : undefined}
            className={cn(
              // The focus ring is drawn just inside, so the row's edge never clips it.
              'relative flex min-h-11 shrink-0 grow items-center justify-center px-2 text-ui whitespace-nowrap transition-colors duration-150 focus-visible:outline-offset-[-2px]',
              active
                ? 'font-semibold text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {page.label}
            <TabIndicator group="assistant-tabs" active={active} />
          </Link>
        )
      })}
    </nav>
  )
}

/** The Assistant's pages, with the tabs over them on a phone. */
export function AssistantPages({ pages, app }: TabsProps) {
  return (
    <>
      <AssistantTabs pages={pages} app={app} />
      <Outlet />
    </>
  )
}
