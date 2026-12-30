/**
 * The Deals list (PLAN-V31 T5-2 to T5-4): each deal a table row or a card (`row.tsx`), 50 a page,
 * in the server's order.
 *
 * - **Each row has one next step** (T5-4), the button the server picked from its top flag: "Call
 *   now", "Set a next step", "Fix the close date", "Add a contact" or "Open". The shared module
 *   (`components/next-step`) names it and says where it goes, as on Reporting's "Do next". A step
 *   this person can't take opens the deal instead.
 * - **Newest first** (the default) is one flat list.
 * - **By rating** puts the deals under Off track, Needs a look and On track (PLAN-V32 T1-1), newest
 *   first inside each. Each group's head says its count and open value for the whole list, not
 *   just this page ("Off track: 3 deals worth A$1.25M", from `DealPage.groups`). A click on the
 *   head folds the group shut, and again opens it. The folds stay while the page is open, on
 *   every page of the list.
 * - **Lowest admin first** and **Lowest engagement first** (PLAN-V40 choice 19) are flat lists too,
 *   in the server's order: the lowest score first, one not known yet last.
 * - **J and K** move through the rows on screen (a folded group's are skipped), each loaded ahead
 *   for free, and **Enter** opens one, as on the tables (`useListKeyboard`). A pointer resting on
 *   a row loads its deal first too (`useRowIntent`).
 * - **Flat rows** in a box with the 10px corner, split by 1px lines. The rows never fade, slide or
 *   stagger: a list used all day barely moves (principles 02 #20). A group that opens fades in
 *   once, as every fold does (`Collapsible`).
 * - **A table on a wide box, a card on a narrow one** (`row.tsx`). The box decides, not the
 *   screen: it is a named container (`@container/deals-mine`, or `deals-all` in the Everyone view,
 *   with its Owner column), and `deals-table` in `styles/index.css` sets the widths. The head row
 *   shows only as a table: each card labels its own facts.
 * - **While the next page, order or filter loads,** the rows shown stay, dimmed. The first load
 *   shows the rows' still shape after 200 ms, at their real size.
 */
import { ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { DealPage, DealRating, DealRow } from '@/api/types'
import { dealNextStep, NextStepButton, useNextStepAccess } from '@/components/next-step'
import { Pager } from '@/components/pager'
import { Pending } from '@/components/skeletons'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Skeleton } from '@/components/ui/skeleton'
import { useListKeyboard } from '@/hooks/useListKeyboard'
import { useRowIntent } from '@/hooks/useRowIntent'
import { pluralise } from '@/lib/format'
import { cn } from '@/lib/utils'
import { PAGE_SIZE, RATINGS } from './params'
import { RatingMark } from './rating'
import { ColumnHeads, DealRowView } from './row'
import { DEALS, groupWords, RATING_GROUP, type DealSort } from './words'

/** The box the rows sit in: flat, with the 10px corner. */
const BOX = 'overflow-hidden rounded-lg border bg-card'
/** The rows in it, split by 1px lines. */
const ROWS = 'flex flex-col divide-y'
/** The box is the container `row.tsx` measures: the Everyone view needs more room for a table. */
const CONTAINER = { mine: '@container/deals-mine', everyone: '@container/deals-all' }

/**
 * A box of rows, with the head row over them when it is wide enough to be a table. The rows' still
 * shape while they load has it too, so nothing moves when they come.
 */
function RowsBox({
  label,
  everyone,
  children,
}: {
  /** The list's name for a screen reader. None for the still shape. */
  label?: string
  everyone: boolean
  children: ReactNode
}) {
  return (
    <div className={cn(BOX, CONTAINER[everyone ? 'everyone' : 'mine'])}>
      <ColumnHeads everyone={everyone} />
      <ul aria-label={label} className={ROWS}>
        {children}
      </ul>
    </div>
  )
}

/** How many rows of shapes show while the first page loads. */
const LOADING_ROWS = 8

/** The rows' still shape while the first page loads, as tall as real rows. */
function PendingRows({ everyone }: { everyone: boolean }) {
  return (
    <Pending label="Loading the deals.">
      <RowsBox everyone={everyone}>
        {Array.from({ length: LOADING_ROWS }, (_, index) => (
          <li
            key={index}
            className="flex flex-col gap-3 px-4 py-4 deals-table:flex-row deals-table:items-center deals-table:justify-between deals-table:gap-6 deals-table:py-3"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className={cn('h-5', index % 2 === 0 ? 'w-2/5' : 'w-1/3')} />
              <Skeleton className={cn('h-4', index % 2 === 0 ? 'w-1/2' : 'w-2/5')} />
            </div>
            <Skeleton className="h-16 w-full deals-table:h-8 deals-table:w-1/2" />
          </li>
        ))}
      </RowsBox>
    </Pending>
  )
}

/** The rows of a page under their ratings, red, then amber, then green, in the server's order. */
function byRating(items: readonly DealRow[]): { rating: DealRating; rows: DealRow[] }[] {
  return RATINGS.map((rating) => ({
    rating,
    rows: items.filter((row) => row.rating === rating),
  })).filter((group) => group.rows.length > 0)
}

export interface DealListProps {
  /** The page from the server, or nothing yet. */
  page: DealPage | undefined
  sort: DealSort
  /** The list is everyone's: each row says whose it is. */
  everyone: boolean
  /** From 0. */
  pageIndex: number
  onPageChange: (index: number) => void
  /** A deal's own address, carrying the list. */
  hrefOf: (dealId: string) => string
  onOpen: (dealId: string) => void
  /** J and K landed on a row, or the pointer rested on it: its page may load first. */
  onIntent: (dealId: string) => void
  /** A page, order or filter is loading: the rows shown stay, dimmed. */
  loading: boolean
  /** Shown in the box when there are no deals. */
  empty: ReactNode
}

export function DealList({
  page,
  sort,
  everyone,
  pageIndex,
  onPageChange,
  hrefOf,
  onOpen,
  onIntent,
  loading,
  empty,
}: DealListProps) {
  const [active, setActive] = useState<string | null>(null)
  const [folded, setFolded] = useState<ReadonlySet<DealRating>>(() => new Set())
  const boxRef = useRef<HTMLDivElement>(null)
  const rowIntent = useRowIntent(onIntent)
  const access = useNextStepAccess()

  const items = page?.items ?? []
  const grouped = sort === 'rating'
  // J and K move through the rows on screen: a folded group's are skipped.
  const ids = items.filter((row) => !grouped || !folded.has(row.rating)).map((row) => row.deal_id)

  useListKeyboard({
    enabled: ids.length > 0,
    ids,
    activeId: active,
    onActiveChange: (id) => {
      setActive(id)
      onIntent(id)
    },
    onOpen,
    containerRef: boxRef,
  })

  // Keep the active row in view as J and K move it.
  useEffect(() => {
    if (!active) return
    const row = boxRef.current?.querySelector(`[data-row-id="${CSS.escape(active)}"]`)
    row?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!page) return loading ? <PendingRows everyone={everyone} /> : null

  const today = page.checked_on
  const rowOf = (row: DealRow) => {
    const href = hrefOf(row.deal_id)
    // The deal's own page carries the list, as its name's link does.
    const step = dealNextStep(row, access, href)
    return (
      <DealRowView
        key={row.deal_id}
        row={row}
        today={today}
        href={href}
        active={row.deal_id === active}
        everyone={everyone}
        action={step ? <NextStepButton action={step} context={row.name} /> : null}
        onOpen={onOpen}
      />
    )
  }
  const fold = (rating: DealRating, open: boolean): void => {
    setFolded((before) => {
      const next = new Set(before)
      if (open) next.delete(rating)
      else next.add(rating)
      return next
    })
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        ref={boxRef}
        aria-busy={loading || undefined}
        className={cn('transition-opacity', loading && items.length > 0 && 'opacity-60')}
        {...rowIntent}
      >
        {items.length === 0 ? (
          <div className={cn(BOX, 'px-4 py-6')}>{empty}</div>
        ) : grouped ? (
          <div className="flex flex-col gap-4">
            {byRating(items).map(({ rating, rows }) => {
              const total = page.groups?.[rating]
              const open = !folded.has(rating)
              return (
                <Collapsible
                  key={rating}
                  open={open}
                  onOpenChange={(next) => {
                    fold(rating, next)
                  }}
                  className="flex flex-col gap-2"
                >
                  <h2 className="text-ui">
                    <CollapsibleTrigger className="group flex w-fit items-center gap-2 rounded-md py-1 pr-2 text-left font-semibold hover:text-foreground touch:min-h-11">
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 shrink-0 transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=closed]:-rotate-90"
                      />
                      <RatingMark rating={rating} />
                      {/* The colon keeps "Needs a look" and "3 deals" apart in the button's name. */}
                      <span className="sr-only">:</span>{' '}
                      <span>{total ? groupWords(total) : pluralise(rows.length, 'deal')}</span>
                    </CollapsibleTrigger>
                  </h2>
                  <CollapsibleContent>
                    <RowsBox label={RATING_GROUP[rating]} everyone={everyone}>
                      {rows.map(rowOf)}
                    </RowsBox>
                  </CollapsibleContent>
                </Collapsible>
              )
            })}
          </div>
        ) : (
          <RowsBox label={DEALS} everyone={everyone}>
            {items.map(rowOf)}
          </RowsBox>
        )}
      </div>
      {page.total > 0 ? (
        <Pager
          page={{ pageIndex, pageSize: PAGE_SIZE, total: page.total }}
          onPageChange={onPageChange}
        />
      ) : null}
    </div>
  )
}
