/**
 * Today's tiles (PLAN-V33 T4-3, choice 21): the app's shared tile (`components/tile`, PLAN-V38
 * choice 29), named for Today. They stay solid: their `data-slot` is "today-tile", which the faint
 * glass doesn't reach, and the tests and the browser check (`scripts/today-page.js`) find them by it.
 *
 * - **A container:** a row inside puts its buttons beside its words only when the tile is wide
 *   enough for them (`RowShell`), never by the screen's width alone.
 * - **An empty tile** shrinks to one quiet line (`TileLine`), in the serif voice (choice 27).
 */
import { Tile as SharedTile, type TileProps } from '@/components/tile'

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
