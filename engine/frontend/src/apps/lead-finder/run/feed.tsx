/**
 * The run's events, as one plain line each, newest first (PLAN-V36 T3-4). "What happened" shows the
 * last 5, and "Show the full log" opens all of them in a panel, with "Leads only" (each company
 * researched) and "Problems only" (each warning and error). On one laptop screen the last 5 scroll
 * inside their box when the screen is too short for them (Al-khair's look, 9 Dec 2026).
 */
import { CircleCheck, CircleX, Info, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react'
import { Segmented } from '@/components/motion'
import { Pending } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import type { FeedItem, FeedTone } from '@/hooks/run-events'
import { formatNumber, formatTime, pluralise } from '@/lib/format'
import { cn } from '@/lib/utils'
import { foundByLine } from './found-by'

/** How many events "What happened" shows before "Show the full log". */
export const LATEST_EVENTS = 5

const TONE_ICON: Record<FeedTone, LucideIcon> = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleX,
}

type LogFilter = 'all' | 'leads' | 'problems'

const FILTERS: readonly { value: LogFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'leads', label: 'Leads only' },
  { value: 'problems', label: 'Problems only' },
]

/** The events a filter keeps: a company researched, or a warning or an error. */
function filterFeed(feed: readonly FeedItem[], filter: LogFilter): FeedItem[] {
  if (filter === 'leads') return feed.filter((item) => item.type === 'company_done')
  if (filter === 'problems') {
    return feed.filter((item) => item.tone === 'warning' || item.tone === 'error')
  }
  return [...feed]
}

/** Events newest first, each with its icon, its line and its time. */
export function FeedList({
  items,
  label,
  className,
  tabIndex,
  ref,
}: {
  items: readonly FeedItem[]
  label: string
  className?: string
  tabIndex?: number
  ref?: Ref<HTMLOListElement>
}) {
  return (
    <ol
      ref={ref}
      aria-label={label}
      tabIndex={tabIndex}
      className={cn('flex flex-col gap-2', className)}
    >
      {[...items].reverse().map((item) => {
        const Icon = TONE_ICON[item.tone]
        // What found the company, under its "Researching ..." line (PLAN-V34 T2-4)
        const foundBy = foundByLine(item.event)
        return (
          <li key={item.seq} className="flex items-start gap-3 text-ui">
            <Icon
              aria-hidden="true"
              className={cn(
                'mt-0.5 size-4 shrink-0',
                item.tone === 'error' && 'text-destructive',
                item.tone === 'warning' && 'text-review',
                item.tone === 'success' && 'text-pass',
                item.tone === 'info' && 'text-muted-foreground',
              )}
            />
            {foundBy ? (
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="break-words">{item.message}</span>
                <span className="text-caption text-muted-foreground">{foundBy}</span>
              </span>
            ) : (
              <span className="min-w-0 flex-1 break-words">{item.message}</span>
            )}
            <time className="shrink-0 text-caption text-muted-foreground" dateTime={item.at}>
              {formatTime(item.at)}
            </time>
          </li>
        )
      })}
    </ol>
  )
}

/**
 * True while the list is taller than its box, so it scrolls inside: measured after each new event
 * and each time the box changes size. A test with no layout measures nothing, so it stays false.
 */
function useScrollsInside(list: RefObject<HTMLElement | null>, newest: number): boolean {
  const [scrolls, setScrolls] = useState(false)
  useLayoutEffect(() => {
    const element = list.current
    if (!element) return undefined
    const measure = () => {
      setScrolls(element.scrollHeight > element.clientHeight + 1)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [list, newest])
  return scrolls
}

/**
 * "What happened"'s last events. They fill the box's room: on one laptop screen a list too tall
 * for it scrolls inside the box, never the page, and then it takes the focus too, so a keyboard
 * can scroll it (as Reporting's lists do).
 */
export function LatestEvents({ feed }: { feed: readonly FeedItem[] }) {
  const list = useRef<HTMLOListElement>(null)
  const scrolls = useScrollsInside(list, feed.at(-1)?.seq ?? 0)
  return (
    <FeedList
      ref={list}
      items={feed.slice(-LATEST_EVENTS)}
      label="Run events"
      tabIndex={scrolls ? 0 : undefined}
      className="min-h-0 overflow-y-auto focus-visible:outline-offset-[-2px]"
    />
  )
}

/**
 * The last events' room while an ended run's saved events are read (T3-5): five lines of ui text
 * (20px each, 8px apart, as `FeedList`), so the box doesn't grow when they come in (DESIGN.md
 * check 10). Still, and only after 200ms.
 */
export function FeedPending() {
  return (
    <Pending label="Reading the run's events.">
      <div className="flex flex-col gap-2">
        {Array.from({ length: LATEST_EVENTS }, (_, index) => (
          <Skeleton key={index} className={cn('h-5', index % 2 === 0 ? 'w-full' : 'w-4/5')} />
        ))}
      </div>
    </Pending>
  )
}

/** Every event of the run, with its filters: the "Show the full log" panel. */
export function FullLog({ feed }: { feed: readonly FeedItem[] }) {
  const [filter, setFilter] = useState<LogFilter>('all')
  const shown = filterFeed(feed, filter)
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        aria-label="Show"
        options={FILTERS}
        value={filter}
        onChange={setFilter}
        size="sm"
        scroll
      />
      <p className="text-caption text-muted-foreground" aria-live="polite">
        {filter === 'all'
          ? `${pluralise(feed.length, 'event')}, newest first.`
          : `${formatNumber(shown.length)} of ${pluralise(feed.length, 'event')}, newest first.`}
      </p>
      {shown.length > 0 ? (
        <FeedList items={shown} label="The full log" />
      ) : (
        <p className="font-serif text-ui text-muted-foreground">
          {filter === 'leads' ? 'No company researched yet.' : 'No problems.'}
        </p>
      )}
    </div>
  )
}
