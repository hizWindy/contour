/**
 * The Menu at the bottom of a phone page (PLAN-V33 T5-4, choices 36 to 38).
 *
 * Under 640px (`PHONE`) the side menu steps aside (`app-sidebar.tsx`), and a "Menu" button sits
 * at the bottom of every page, in the middle, where a thumb reaches it: Stone, with a thin border,
 * 10px corners, 44px tall, above the phone's safe area. It opens the menu as a sheet from the
 * bottom (`BottomSheet`): every page in 2 columns, in the side menu's order, each at least 44px
 * tall, a project's pages under its name, "To be developed" folded at the end, and Admin for the
 * Platform admin. The page you're on is tinted Cobalt, in bold, and marked with `aria-current`.
 * Both menus draw from one list (`menu-list.ts`), so a page added to a project shows in both.
 *
 * The sheet is the side menu's phone panel: it opens and closes with the sidebar's own state
 * (`openMobile`), so the top bar's menu button, Ctrl+K's "Show or hide the menu" and Ctrl+B open
 * it too. From 640 to 767px, the side menu's panel from the left stays.
 *
 * While the Menu shows, the page ends above it (so it never covers the page's last part), its
 * room goes into `--bottom-bar` (so the toasts and the research tray sit above it), and the top
 * bar's menu button hides: one menu button on each page. While a page pins its own bar at the
 * bottom (`useBarRoom`, the voice bar too), the Menu hides and the top bar's menu button shows,
 * so nothing stacks (choice 37).
 */
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { BottomSheet } from '@/components/bottom-sheet/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useSidebar } from '@/components/ui/sidebar'
import { useBarRoom } from '@/lib/use-bar-room'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { PageCount } from './menu-count'
import { useBottomMenuShows, useMenuList } from './menu-list'
import { isHere, isWithin, type NavItem } from './nav'
import { TONE_CLASSES } from './tone'

/** The words on the button, and the sheet's title. */
const MENU = 'Menu'

/**
 * The page's one menu button (`data-menu-button`): the Menu, or the top bar's while the Menu
 * hides. The focus comes back to it when the control that opened the sheet is gone (after Ctrl+K).
 */
function menuButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-menu-button]')
}

interface Entry {
  item: NavItem
  /** A one-page project's colour on its icon, as in the side menu. */
  iconClassName?: string
}

function PageLink({
  entry,
  pathname,
  planned = false,
}: {
  entry: Entry
  pathname: string
  planned?: boolean
}) {
  const { item, iconClassName } = entry
  const Icon = item.icon
  const here = isHere(pathname, item)
  return (
    <li className="min-w-0">
      {/* The sheet takes a click on a link: it closes, then goes (`BottomSheet`). */}
      <Link
        to={item.to}
        aria-current={here ? 'page' : undefined}
        className={cn(
          'flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-ui',
          here ? 'bg-accent-soft font-semibold text-accent-ink' : 'hover:bg-muted',
          planned && !here && 'text-muted-foreground',
        )}
      >
        <Icon aria-hidden="true" className={cn('size-5 shrink-0', iconClassName)} />
        <span className="min-w-0 flex-1 break-words">{item.label}</span>
        <PageCount item={item} />
      </Link>
    </li>
  )
}

/** Pages in 2 columns, in the menu's order: across, then down. */
function PageGrid({
  entries,
  pathname,
  planned = false,
}: {
  entries: readonly Entry[]
  pathname: string
  planned?: boolean
}) {
  return (
    <ul className="grid grid-cols-2 gap-1">
      {entries.map((entry) => (
        <PageLink key={entry.item.to} entry={entry} pathname={pathname} planned={planned} />
      ))}
    </ul>
  )
}

/** A project's name, quiet, over its pages. */
const GROUP_NAME = 'px-3 text-caption font-semibold text-muted-foreground'

/**
 * The projects still to be developed, folded into one row at the end, as in the side menu. It
 * opens by itself on one of their pages, so the page you're on shows.
 */
function PlannedPart({ items, pathname }: { items: readonly NavItem[]; pathname: string }) {
  const [open, setOpen] = useState(() => items.some((item) => isWithin(pathname, item.to)))
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="group/planned flex flex-col gap-1">
      <CollapsibleTrigger
        className={cn(
          GROUP_NAME,
          'flex min-h-11 w-full items-center justify-between rounded-lg hover:bg-muted',
        )}
      >
        <span>To be developed</span>
        <span className="flex items-center gap-1.5">
          {open ? null : (
            <span aria-hidden="true" className="tabular-nums">
              {items.length}
            </span>
          )}
          <ChevronRight
            aria-hidden="true"
            className="size-4 transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=open]/planned:rotate-90"
          />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <PageGrid entries={items.map((item) => ({ item }))} pathname={pathname} planned />
      </CollapsibleContent>
    </Collapsible>
  )
}

/** The menu as a sheet from the bottom: the side menu's list, in its order. */
function MenuSheet({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { pathname } = useLocation()
  const { rows, groups, planned, admin } = useMenuList()
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={MENU} returnFocus={menuButton}>
      <nav aria-label="Main menu" className="flex flex-col gap-4">
        <PageGrid
          entries={rows.map(({ item, app }) => ({
            item,
            iconClassName: app?.tone ? TONE_CLASSES[app.tone].icon : undefined,
          }))}
          pathname={pathname}
        />
        {groups.map(({ app, pages }) => {
          const nameId = `sheet-menu-${app.id}`
          return (
            <div key={app.id} role="group" aria-labelledby={nameId} className="flex flex-col gap-1">
              <h3 id={nameId} className={GROUP_NAME}>
                {app.name}
              </h3>
              <PageGrid entries={pages.map((item) => ({ item }))} pathname={pathname} />
            </div>
          )
        })}
        {planned.length > 0 ? <PlannedPart items={planned} pathname={pathname} /> : null}
        {admin ? <PageGrid entries={[{ item: admin }]} pathname={pathname} /> : null}
      </nav>
    </BottomSheet>
  )
}

/**
 * The Menu and its sheet, drawn once in the frame, inside the page's column (`app-frame.tsx`).
 * Nothing shows from 640px up.
 */
export function BottomMenu() {
  const phone = useMediaQuery(PHONE)
  const shows = useBottomMenuShows()
  const { openMobile, setOpenMobile } = useSidebar()
  const room = useBarRoom(shows, 'menu')
  if (!phone) return null
  return (
    <>
      {shows ? (
        <>
          {/* The page ends above the Menu: 44px and the safe area, past its own 16px. */}
          <div
            aria-hidden="true"
            data-slot="menu-room"
            className="h-[calc(2.75rem+max(1rem,env(safe-area-inset-bottom)))] shrink-0"
          />
          {/* Only the button takes a tap: the strip it sits in lets taps through to the page. */}
          <div
            ref={room}
            data-slot="bottom-menu"
            className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <Button
              type="button"
              variant="secondary"
              aria-haspopup="dialog"
              aria-expanded={openMobile}
              data-menu-button=""
              className="pointer-events-auto h-11 border-border px-8 shadow-float"
              onClick={() => {
                setOpenMobile(true)
              }}
            >
              {MENU}
            </Button>
          </div>
        </>
      ) : null}
      <MenuSheet open={openMobile} onOpenChange={setOpenMobile} />
    </>
  )
}
