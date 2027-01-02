/**
 * Today's tiles (PLAN-V33 T4-3, choice 21): the app's shared tile (`components/tile`, PLAN-V38
 * choice 29), named for Today. They stay solid: their `data-slot` is "today-tile", which the faint
 * glass doesn't reach, and the tests and the browser check (`scripts/today-page.js`) find them by it.
 *
 * - **A container:** a row inside puts its buttons beside its words only when the tile is wide
 *   enough for them (`RowShell`), never by the screen's width alone.
 * - **An empty tile** shrinks to one quiet line (`TileLine`), in the serif voice (choice 27).
 * - **As tall as what it holds** (PLAN-V41 choice 8): what stays one line across the page is a
 *   strip (`TileStrip`), like My week and Your day with no meetings.
 */
import { useId, type ReactNode } from 'react'
import { Tile as SharedTile, type TileProps } from '@/components/tile'
import { cn } from '@/lib/utils'

export { TileFoot, TileLine } from '@/components/tile'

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
  ...rest
}: Omit<TileProps, 'name' | 'slot' | 'icon' | 'figure'> & { name: TileName }) {
  return <SharedTile name={name} slot="today-tile" {...rest} />
}

/**
 * A tile as one slim line, the whole width of a laptop's or a tablet's page: its title, then what
 * it holds beside it. A container too, so the line can ask for its own room (48rem puts all of it
 * on one line).
 */
export function TileStrip({
  name,
  title,
  className,
  titleClassName,
  under,
  children,
}: {
  name: TileName
  title: string
  /** The line's own layout, while there isn't room for all of it on one line. */
  className?: string
  titleClassName?: string
  /** What opens under the line. */
  under?: ReactNode
  children: ReactNode
}) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      data-slot="today-tile"
      data-tile={name}
      className="@container min-w-0 overflow-hidden rounded-lg border bg-card"
    >
      <div
        className={cn(
          'flex gap-x-4 gap-y-2 px-4 py-2 sm:px-6 @3xl:items-center @3xl:gap-x-8 @3xl:py-3',
          className,
        )}
      >
        <h2
          id={titleId}
          className={cn('shrink-0 text-ui font-semibold text-foreground', titleClassName)}
        >
          {title}
        </h2>
        {children}
      </div>
      {under}
    </section>
  )
}
