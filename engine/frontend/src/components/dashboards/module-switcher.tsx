/**
 * The dashboards a person may see, as tabs (PLAN-V30 "Decided in chat" 2, choice 20). Each tab is a
 * link with its own address, like Admin's, so a dashboard can be shared and the back button works.
 *
 * - **One dashboard means no switcher:** with fewer than two, this draws nothing.
 * - **Overview comes first**, then the others in the order given.
 * - **Each tab shows its status** as the status's icon in its colour (the shapes differ, so colour
 *   is never the only signal), and its word is in the tab's name for a screen reader: "BD
 *   pipeline, Behind". A count of the numbers that need a look follows, if any.
 * - **The star** picks the dashboard that opens first. It sits at the end of the row and works on
 *   the open dashboard: pressed, that one opens first; pressed again, Overview does. The tab that
 *   opens first carries a small filled star. No drag-and-drop.
 * - **When the tabs don't fit** (a phone, or many reports in one screen's title row), the row
 *   scrolls sideways with no bar, and the open tab is kept in view, also when the row's room
 *   changes (a button beside it shows, the window is resized). A tab reached by Tab comes whole
 *   into view too.
 */
import { Star } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { TabIndicator } from '@/components/motion/tab-indicator'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { STATUS_META } from './status'
import { StatusIcon } from './status-pill'
import { inSwitcherOrder } from './switcher'
import type { DashModule } from './types'
import { amberWords, OPEN_FIRST_HINT, OPENS_FIRST, OPENS_FIRST_HINT, REPORTING } from './words'

/** Brings a tab whole into its row's view, when the row scrolls sideways. Only the row moves. */
function intoRow(box: HTMLElement, tab: HTMLElement): void {
  if (box.scrollWidth <= box.clientWidth) return
  const outer = box.getBoundingClientRect()
  const inner = tab.getBoundingClientRect()
  if (inner.left < outer.left) box.scrollLeft -= outer.left - inner.left
  else if (inner.right > outer.right) box.scrollLeft += inner.right - outer.right
}

export interface ModuleSwitcherProps {
  modules: readonly DashModule[]
  /** The open dashboard's key. */
  value: string
  /** A dashboard's address, for its tab: "/reporting/bd". */
  hrefFor: (key: string) => string
  /** The dashboard that opens first, or null for the default (Overview). */
  starred?: string | null
  /** Makes a dashboard open first (its key), or goes back to Overview (null). */
  onStar?: ((key: string | null) => void) | null
  className?: string
}

export function ModuleSwitcher({
  modules,
  value,
  hrefFor,
  starred = null,
  onStar,
  className,
}: ModuleSwitcherProps) {
  const row = useRef<HTMLElement>(null)
  const shown = modules.length >= 2

  // The open tab stays in view when the row scrolls sideways: as it opens, and when the row's room
  // changes. Only the row scrolls, on the next frame, never the page (see Segmented).
  useEffect(() => {
    const box = row.current
    if (!box) return
    let frame = 0
    const keep = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const open = box.querySelector<HTMLElement>('[aria-current=page]')
        if (open) intoRow(box, open)
      })
    }
    keep()
    const room = new ResizeObserver(keep)
    room.observe(box)
    return () => {
      cancelAnimationFrame(frame)
      room.disconnect()
    }
  }, [value, shown])

  if (!shown) {
    return null
  }
  const ordered = inSwitcherOrder(modules)
  const open = ordered.find((module) => module.key === value) ?? null
  const openStarred = open !== null && starred === open.key
  return (
    <div data-slot="module-switcher" className={cn('flex items-end gap-2 border-b', className)}>
      <nav
        ref={row}
        aria-label={REPORTING}
        className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        // A tab reached by Tab comes whole into view: the browser stops at a tab partly in view.
        // Never on a click, which would move the tab from under the pointer before it lands.
        onFocus={(event) => {
          const tab = event.target
          if (row.current && tab instanceof HTMLElement && tab.matches(':focus-visible')) {
            intoRow(row.current, tab)
          }
        }}
      >
        <ul className="flex gap-1">
          {ordered.map((module) => {
            const active = module.key === value
            const amber = module.amber ?? 0
            const status = module.status ? STATUS_META[module.status] : null
            return (
              <li key={module.key} className="shrink-0">
                <Link
                  to={hrefFor(module.key)}
                  aria-current={active ? 'page' : undefined}
                  data-module={module.key}
                  className={cn(
                    // The row scrolls sideways, which would clip a ring drawn outside the tab, so
                    // the focus ring is drawn just inside it.
                    'relative flex items-center gap-1.5 rounded-t-md px-3 py-2 text-ui whitespace-nowrap transition-colors duration-150 touch:min-h-11 focus-visible:outline-offset-[-2px]',
                    active
                      ? 'font-semibold text-foreground'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                  )}
                >
                  {module.status ? <StatusIcon status={module.status} /> : null}
                  <span>{module.label}</span>
                  {status ? <span className="sr-only">, {status.label}</span> : null}
                  {amber > 0 ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="text-caption font-normal text-muted-foreground tabular-nums"
                      >
                        {amber.toString()}
                      </span>
                      <span className="sr-only">, {amberWords(amber)}</span>
                    </>
                  ) : null}
                  {starred === module.key ? (
                    <>
                      <Star aria-hidden="true" className="size-3 fill-current text-accent-strong" />
                      <span className="sr-only">, {OPENS_FIRST}</span>
                    </>
                  ) : null}
                  <TabIndicator group="dashboard-modules" active={active} />
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
      {onStar && open ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-pressed={openStarred}
              aria-label={`Open ${open.label} first`}
              data-slot="star"
              className="mb-1"
              onClick={() => {
                onStar(openStarred ? null : open.key)
              }}
            >
              <Star
                aria-hidden="true"
                className={cn(openStarred && 'fill-current text-accent-strong')}
              />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{openStarred ? OPENS_FIRST_HINT : OPEN_FIRST_HINT}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  )
}
