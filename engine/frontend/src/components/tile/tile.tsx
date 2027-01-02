/**
 * The app's tile (PLAN-V38 choice 29): one flat card with its title, shared by Today (PLAN-V33
 * T4-3) and the Strategy meeting tab, so the two never drift apart.
 *
 * - **A container:** a row inside puts its buttons beside its words only when the tile is wide
 *   enough for them, never by the screen's width alone.
 * - **Its title** is a heading the page's outline lists, in the tiles' order. `data-tile` names
 *   the tile for the tests and the browser checks.
 * - **Solid by itself.** In a row on faint glass (the Strategy meeting's `TileRow`), a tile whose
 *   `slot` is "tile" (the default) wears the glass (`styles/index.css`, PLAN-V38 choice 30).
 *   Today's tiles say "today-tile", so they stay solid, as DESIGN.md keeps them.
 * - **A number tile** (`figure`): the title turns into a quiet label and the number is big under
 *   it, as the Strategy meeting's tiles are ("Changed since 9 Dec", then "6 projects").
 * - **An icon** (`icon`) sits on the quiet Stone icon tile, as on Home's cards and page titles
 *   (DESIGN.md "Project colour"), once the tile is 216px wide: a narrower tile, two across on a
 *   phone, keeps its room for the number. The icon is decoration; the title says what it is.
 * - **An empty tile** shrinks to one quiet line (`TileLine`), in the serif voice.
 */
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useId } from 'react'
import { cn } from '@/lib/utils'

export interface TileProps {
  /** Names the tile for the tests and the browser checks (`data-tile`). */
  name: string
  /** The tile's heading. */
  title: string
  children?: ReactNode
  className?: string
  /** An id for a link on the page to land on. */
  id?: string
  /**
   * `data-slot`: "tile" by default, which the faint glass of a tile row reaches. Today's tiles
   * pass "today-tile" and stay solid.
   */
  slot?: string
  /** An icon on the quiet Stone icon tile, beside the title. Pass the component, not an element. */
  icon?: LucideIcon
  /** The tile's one number, big, under a quiet title ("6 projects", "A$12.4M"). */
  figure?: ReactNode
}

export function Tile({
  name,
  title,
  children,
  className,
  id,
  slot = 'tile',
  icon: Icon,
  figure,
}: TileProps) {
  const titleId = useId()
  const numbered = figure !== undefined && figure !== null
  const heading = numbered ? (
    <div className="flex min-w-0 flex-col gap-0.5">
      <h2 id={titleId} className="text-caption text-balance text-muted-foreground">
        {title}
      </h2>
      <p className="text-title font-semibold text-balance text-foreground tabular-nums">{figure}</p>
    </div>
  ) : (
    <h2
      id={titleId}
      className={cn(
        'text-section font-semibold text-balance text-foreground',
        !Icon && 'px-4 pt-4 pb-3 sm:px-6',
      )}
    >
      {title}
    </h2>
  )
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      data-slot={slot}
      data-tile={name}
      className={cn(
        '@container flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card scroll-mt-6',
        className,
      )}
    >
      {Icon || numbered ? (
        <div className="flex min-w-0 items-start gap-3 px-4 pt-4 pb-3 sm:px-6">
          {Icon ? (
            <span
              aria-hidden="true"
              // Only once the tile has room for it beside the title and the number (216px).
              className="hidden size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground @min-[13.5rem]:flex"
            >
              <Icon className="size-5" />
            </span>
          ) : null}
          {heading}
        </div>
      ) : (
        heading
      )}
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

/**
 * A tile's foot: a link ("See all tasks", with an arrow, because it opens a page) over a line, or,
 * `plain`, the tile's one button at its bottom with no line, as the Strategy meeting's tiles have.
 */
export function TileFoot({
  children,
  plain = false,
  className,
}: {
  children: ReactNode
  plain?: boolean
  className?: string
}) {
  return (
    <div className={cn('mt-auto px-4 sm:px-6', plain ? 'pb-4' : 'border-t py-3', className)}>
      {children}
    </div>
  )
}
