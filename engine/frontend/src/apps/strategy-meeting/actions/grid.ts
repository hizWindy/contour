/**
 * A row's grid in each of its three shapes (PLAN-V38 "Screen sizes"), by its box: a card under
 * 36rem (576px), two lines from 36rem, and one row from 44rem (704px), so a tablet's 668px box has
 * two lines and a laptop's, its side menu open or not, one row. The parts take their places by
 * area (`row.tsx`).
 */
import { cn } from '@/lib/utils'
import type { ActionView } from './queries'

/**
 * The row's grid in each shape, by its parts' areas. With no tick (a Viewer, or the Done tab) the
 * first column goes. Written out whole, so Tailwind finds each class. No gap between the rows of
 * the grid: an area with nothing in it takes no room, and each part keeps its own space above.
 */
const GRID = {
  tick: {
    mine: [
      "grid-cols-[2.75rem_minmax(0,1fr)] [grid-template-areas:'tick_what''._from''._meta''._lines']",
      "@xl/actions:grid-cols-[2.75rem_minmax(0,1fr)_auto] @xl/actions:[grid-template-areas:'tick_what_mark''._from_.''._lines_lines']",
      "@min-[44rem]/actions:grid-cols-[2.75rem_minmax(0,1fr)_11rem] @min-[44rem]/actions:[grid-template-areas:'tick_what_mark''._from_mark''._lines_mark']",
    ],
    everyone: [
      "grid-cols-[2.75rem_minmax(0,1fr)] [grid-template-areas:'tick_what''._from''._meta''._lines']",
      "@xl/actions:grid-cols-[2.75rem_minmax(0,1fr)_auto] @xl/actions:[grid-template-areas:'tick_what_mark''._from_owner''._lines_lines']",
      "@min-[44rem]/actions:grid-cols-[2.75rem_minmax(0,1fr)_9rem_11rem] @min-[44rem]/actions:[grid-template-areas:'tick_what_owner_mark''._from_owner_mark''._lines_owner_mark']",
    ],
  },
  bare: {
    mine: [
      "grid-cols-[minmax(0,1fr)] [grid-template-areas:'what''from''meta''lines']",
      "@xl/actions:grid-cols-[minmax(0,1fr)_auto] @xl/actions:[grid-template-areas:'what_mark''from_.''lines_lines']",
      "@min-[44rem]/actions:grid-cols-[minmax(0,1fr)_11rem] @min-[44rem]/actions:[grid-template-areas:'what_mark''from_mark''lines_mark']",
    ],
    everyone: [
      "grid-cols-[minmax(0,1fr)] [grid-template-areas:'what''from''meta''lines']",
      "@xl/actions:grid-cols-[minmax(0,1fr)_auto] @xl/actions:[grid-template-areas:'what_mark''from_owner''lines_lines']",
      "@min-[44rem]/actions:grid-cols-[minmax(0,1fr)_9rem_11rem] @min-[44rem]/actions:[grid-template-areas:'what_owner_mark''from_owner_mark''lines_owner_mark']",
    ],
  },
} as const

/** The classes of a row's grid: with or without its tick, and with or without the owner. */
export function rowGrid(tick: boolean, view: ActionView): string {
  return cn(
    'grid items-start gap-x-3 px-4 py-3 text-ui outline-none',
    tick && 'pl-1',
    GRID[tick ? 'tick' : 'bare'][view],
  )
}
