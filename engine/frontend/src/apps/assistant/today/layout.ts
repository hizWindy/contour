/**
 * Where Today's tiles sit on a laptop and a tablet (PLAN-V41 T1-4, choice 8), in plain code, so
 * each shape can be tested. A tile is as tall as what it holds: none has a tall empty foot.
 *
 * - **Your day decides the shape** (`dayShapeOf`), by how many meetings it lists without a click.
 *   The fuller it is, the less goes under it: Tasks under one meeting, Waiting on you under two or
 *   three, nothing under four or more. With no meeting today it is one line across the page.
 * - **By the room the page has** (a container query), so the side menu open or shut changes
 *   nothing: one column, two halves from 576px, and from 896px a wide left column (two thirds) and
 *   a narrow right one.
 * - **The two columns fill on their own** (floats). In a grid a row runs across both columns, so a
 *   short tile either stretches to the tall one beside it or leaves a hole under itself. A float
 *   sits right under the tile above it in its own column, and the tiles keep the page's one order
 *   for Tab, a screen reader, and J and K.
 * - My week, First calls and Worth a call are always the whole width, so they have no place here.
 */
import { cn } from '@/lib/utils'
import { showsTomorrow } from './rows'

/**
 * How Your day is laid out:
 * - `none`: this person has no Your day (no Meetings tick, or Meetings are off).
 * - `line`: no meeting today. One line across the page, and Next up takes the width.
 * - `short`: one meeting listed.
 * - `medium`: two or three.
 * - `tall`: four or more.
 */
export type DayShape = 'none' | 'line' | 'short' | 'medium' | 'tall'

export const DAY_SHAPES: readonly DayShape[] = ['none', 'line', 'short', 'medium', 'tall']

/** The shape of a day with this many meetings today and tomorrow. Null: no Your day at all. */
export function dayShapeOf(meetings: { today: number; tomorrow: number } | null): DayShape {
  if (!meetings) return 'none'
  const { today, tomorrow } = meetings
  if (today === 0) return 'line'
  const listed = today + (showsTomorrow(today) ? tomorrow : 0)
  if (listed === 1) return 'short'
  return listed <= 3 ? 'medium' : 'tall'
}

/** The tiles around Your day, each floated into its column. 24px apart, as `gap-6` is. */
export const COLUMNS = 'flow-root -mb-6 *:mb-6'

// Written out whole, so Tailwind finds each class. The widths leave the 24px between two columns.
const HALF_LEFT = '@xl/today:float-left @xl/today:clear-left @xl/today:w-[calc(50%-0.75rem)]'
const HALF_RIGHT = '@xl/today:float-right @xl/today:clear-right @xl/today:w-[calc(50%-0.75rem)]'
const WIDE_LEFT = '@4xl/today:float-left @4xl/today:clear-left @4xl/today:w-[calc(200%/3-0.5rem)]'
const NARROW_RIGHT =
  '@4xl/today:float-right @4xl/today:clear-right @4xl/today:w-[calc(100%/3-1rem)]'
/** Two narrow tiles side by side under the wide one. */
const PAIR_FIRST =
  '@4xl/today:float-left @4xl/today:clear-left @4xl/today:mr-6 @4xl/today:w-[calc(100%/3-1rem)]'
const PAIR_SECOND = '@4xl/today:float-left @4xl/today:clear-none @4xl/today:w-[calc(100%/3-1rem)]'

/** The classes that put each tile in its place. An empty one: the whole width. */
export interface TodayPlaces {
  next: string
  day: string
  tasks: string
  waiting: string
}

/** Next up and the day's line take the width, and the two small tiles share a row under them. */
const SIDE_BY_SIDE: TodayPlaces = { next: '', day: '', tasks: HALF_LEFT, waiting: HALF_RIGHT }

const PLACES: Readonly<Record<DayShape, TodayPlaces>> = {
  none: SIDE_BY_SIDE,
  line: SIDE_BY_SIDE,
  short: {
    next: WIDE_LEFT,
    day: cn(HALF_LEFT, NARROW_RIGHT),
    tasks: cn(HALF_RIGHT, NARROW_RIGHT),
    waiting: cn(HALF_LEFT, WIDE_LEFT),
  },
  medium: {
    next: WIDE_LEFT,
    day: cn(HALF_LEFT, NARROW_RIGHT),
    tasks: cn(HALF_RIGHT, WIDE_LEFT),
    waiting: cn(HALF_RIGHT, NARROW_RIGHT),
  },
  tall: {
    next: WIDE_LEFT,
    day: cn(HALF_LEFT, NARROW_RIGHT),
    tasks: cn(HALF_RIGHT, PAIR_FIRST),
    waiting: cn(HALF_RIGHT, PAIR_SECOND),
  },
}

/**
 * Where the tiles sit for this day. Whoever has Your day has both small tiles; someone with no
 * HubSpot user can have only one of them, and then it takes its row whole.
 */
export function placesOf(shape: DayShape, smallTiles = 2): TodayPlaces {
  const places = PLACES[shape]
  const alone = smallTiles === 1 && (shape === 'none' || shape === 'line')
  return alone ? { ...places, tasks: '', waiting: '' } : places
}
