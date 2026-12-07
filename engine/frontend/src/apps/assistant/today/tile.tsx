/**
 * One of Today's tiles (PLAN-V33 T4-3, choice 21): a flat card with its title, as Home's cards are,
 * but solid (DESIGN.md keeps the faint glass for the page header and Home's cards).
 *
 * - **A container:** a row inside puts its buttons beside its words only when the tile is wide
 *   enough for them (`RowShell`), never by the screen's width alone.
 * - **An empty tile** shrinks to one quiet line (`TileLine`), in the serif voice (choice 27).
 * - **Its title** is a heading the page's outline lists, in the tiles' order. `data-tile` names
 *   the tile for the tests and the browser check (`scripts/today-page.js`).
 */
import type { ReactNode } from 'react'
import { useId } from 'react'
import { cn } from '@/lib/utils'

export type TileName =
  | 'next-up'
  | 'your-day'
  | 'tasks'
  | 'waiting'
  | 'my-week'
  // Who to call today (PLAN-V35 T5-3): only when the morning's picks came with Today's answer.
  | 'first-calls'
  | 'worth'

export function Tile({
  name,
  title,
  children,
  className,
  id,
}: {
  name: TileName
  title: string
  children: ReactNode
  className?: string
  /** An id for a link on the page to land on (Since yesterday's news). */
  id?: string
}) {
  const titleId = useId()
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      data-slot="today-tile"
      data-tile={name}
      className={cn(
        '@container flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card scroll-mt-6',
        className,
      )}
    >
      <h2
        id={titleId}
        className="px-4 pt-4 pb-3 text-section font-semibold text-balance text-foreground sm:px-6"
      >
        {title}
      </h2>
      {children}
    </section>
  )
}

/** A tile's one quiet line: empty (in the serif voice), or a note. */
export function TileLine({
  children,
  serif = false,
  className,
}: {
  children: ReactNode
  serif?: boolean
  className?: string
}) {
  return (
    <p
      className={cn(
        'px-4 pb-4 text-ui text-muted-foreground sm:px-6',
        serif && 'font-serif',
        className,
      )}
    >
      {children}
    </p>
  )
}

/** A tile's link at its foot: "See all tasks", "See all". An arrow, because it opens a page. */
export function TileFoot({ children }: { children: ReactNode }) {
  return <div className="mt-auto border-t px-4 py-3 sm:px-6">{children}</div>
}
