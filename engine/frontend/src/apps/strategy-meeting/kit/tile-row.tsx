/**
 * The tab's row of tiles (PLAN-V38 choices 15, 29 and 30): Now, This quarter, Changed since the
 * last meeting and the monthly check on Key projects, and the four tiles on Actions. Each tile is
 * the app's shared `Tile`.
 *
 * - **Faint glass:** the row is `glass-cards`, as Home's cards are, so each tile is the see-through
 *   card colour with a bright top edge. No blur, its words keep 4.5:1 in light and dark, and it is
 *   solid with reduced transparency (`styles/index.css`, `test/faint-glass.test.ts`). The list,
 *   its rows and every other card stay solid (choice 32).
 * - **The row's box decides the columns,** not the screen, so it follows the side menu. Every tile
 *   is in one row once each has room for its number and its button (about 180px): 3 tiles from a
 *   42rem (672px) box, a 1024px laptop with its menu open, and 4 from 48rem (768px). Below that,
 *   two across: the first tile (Now) takes the whole width, and so does a last tile on its own.
 * - **The Now tile** (`now`) follows the meeting's week for the person looking. It has a quiet
 *   accent edge, because it is what is live this week (TBC at Al-khair's look).
 * - **A tile's number** is big and its title a quiet label over it, as the prototype has them. Its
 *   icon sits on the Stone icon tile, only once the tile is wide enough for it and its number.
 */
import type { LucideIcon } from 'lucide-react'
import { Children, type ReactNode } from 'react'
import { Tile, TileFoot, TileLine } from '@/components/tile'
import { cn } from '@/lib/utils'

/**
 * Every tile in one row, once each has room: the columns, and the first and the last tile back to
 * one column each. Written out whole, so Tailwind finds each class.
 */
const ONE_ROW: Record<number, string> = {
  2: '@xl/tiles:grid-cols-2 @xl/tiles:[&>:first-child]:col-span-1 @xl/tiles:[&>:last-child:nth-child(even)]:col-span-1',
  3: '@2xl/tiles:grid-cols-3 @2xl/tiles:[&>:first-child]:col-span-1 @2xl/tiles:[&>:last-child:nth-child(even)]:col-span-1',
  4: '@3xl/tiles:grid-cols-4 @3xl/tiles:[&>:first-child]:col-span-1 @3xl/tiles:[&>:last-child:nth-child(even)]:col-span-1',
}

export function TileRow({ children, className }: { children: ReactNode; className?: string }) {
  const count = Children.toArray(children).length
  return (
    <div className={cn('@container/tiles', className)}>
      <div
        data-slot="tile-row"
        className={cn(
          'glass-cards grid grid-cols-2 gap-4',
          // Two across: the Now tile, and a last tile left on its own, take the whole width.
          '[&>:first-child]:col-span-2 [&>:last-child:nth-child(even)]:col-span-2',
          // The row has 3 or 4 tiles (the monthly check comes in Part 6); more wrap 4 across.
          ONE_ROW[Math.min(count, 4)],
        )}
      >
        {children}
      </div>
    </div>
  )
}

export interface QuickTileProps {
  /** Names the tile for the tests and the browser check (`data-tile`). */
  name: string
  /** Its quiet label, the tile's heading: "Changed since 9 Dec". */
  title: string
  /** Its one number, big: "6 projects", "2 to check", or money. */
  figure: ReactNode
  /** Choice 35's icon, on the Stone icon tile. */
  icon?: LucideIcon
  /** One line under the number: "2 new, 2 values up and 2 dates moved." */
  line?: ReactNode
  /** The tile's one button, at its bottom: "Update now", "Show only these". */
  action?: ReactNode
  /** The Now tile: what is live in the meeting's week, with a quiet accent edge. */
  now?: boolean
  /** More under the line, like the likely range and its "Why?" (Part 6). */
  children?: ReactNode
}

export function QuickTile({
  name,
  title,
  figure,
  icon,
  line,
  action,
  now = false,
  children,
}: QuickTileProps) {
  return (
    <Tile
      name={name}
      title={title}
      figure={figure}
      icon={icon}
      className={cn(now && 'border-accent-strong/50')}
    >
      {line ? <TileLine className="text-caption text-pretty">{line}</TileLine> : null}
      {children}
      {action ? <TileFoot plain>{action}</TileFoot> : null}
    </Tile>
  )
}
