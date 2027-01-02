/**
 * The layout of a person's last visit to Today, kept in this browser (PLAN-V41 T1-4), so the
 * loading shape (`pending.tsx`) has the tiles the page is about to draw, each in its place and at
 * its height, and nothing jumps when Today answers.
 *
 * - **What is kept:** which tiles there were and how tall each was, how Your day was laid out
 *   (`layout.ts`), whether a phone's small tiles took the whole width, the room of "Since
 *   yesterday" under the greeting, and whether there was a Sync button. Numbers and the tiles' own
 *   names only: never a company, a task or a person's name.
 * - **One person's, the last one here,** with their account's id ("everyone" with sign-in off). On
 *   a shared computer, another person's sign-in gets the usual shape, then leaves their own.
 * - **A phone's or a laptop's:** the two are laid out differently, so the one isn't used for the
 *   other.
 * - **Nothing kept, junk, or a browser that blocks storage:** the usual shape, as on a first visit.
 */
import type { SignIn } from '@/api/hooks/auth'
import { DAY_SHAPES, type DayShape } from './layout'
import type { TileName } from './tile'

const KEY = 'assistant.today.last-shape'

/** Every tile, so a new one has to be added here too. */
const TILES: Readonly<Record<TileName, true>> = {
  'my-week': true,
  'next-up': true,
  'your-day': true,
  tasks: true,
  waiting: true,
  'first-calls': true,
  worth: true,
}

/** The tallest a tile is ever kept at: far beyond a real one, so junk can't make an endless page. */
const MOST_PX = 4000

export interface LastShape {
  phone: boolean
  /** How Your day was laid out. */
  day: DayShape
  /** On a phone, Tasks and Waiting on you each took the whole width. */
  wide: boolean
  /** Each tile's height (px). A tile that wasn't there has none. */
  tiles: Readonly<Partial<Record<TileName, number>>>
  /** The room of "Since yesterday" under the greeting (px), or null without it. */
  since: { width: number; height: number } | null
  /** There was a Sync button: this person has HubSpot tasks. */
  sync: boolean
}

/** A first visit's shape: the usual tiles, each a few lines tall. */
export function usualShape(phone: boolean): LastShape {
  return {
    phone,
    day: 'medium',
    wide: false,
    tiles: phone
      ? { 'next-up': 162, 'my-week': 138, tasks: 114, waiting: 114, 'your-day': 210 }
      : { 'my-week': 50, 'next-up': 162, 'your-day': 210, tasks: 114, waiting: 114 },
    since: null,
    sync: true,
  }
}

/** Whose visit it is: the account's id, "everyone" with sign-in off, or null while not known. */
export function visitorOf(signIn: SignIn | undefined): string | null {
  if (signIn?.state === 'signed_in') return signIn.user.id
  return signIn?.state === 'off' ? 'everyone' : null
}

/** A height or a width the page could have had, or null for anything else. */
function px(value: unknown): number | null {
  return typeof value === 'number' && value > 0 && value <= MOST_PX ? value : null
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

/** What the browser kept, checked: null when it isn't this person's, this size's or a layout. */
export function parseShape(raw: string | null, who: string, phone: boolean): LastShape | null {
  if (raw === null) return null
  try {
    const kept = record(JSON.parse(raw))
    if (!kept || kept.who !== who || kept.phone !== phone) return null
    const day = DAY_SHAPES.find((shape) => shape === kept.day)
    if (!day) return null
    const heights = record(kept.tiles) ?? {}
    const tiles: Partial<Record<TileName, number>> = {}
    for (const name of Object.keys(TILES) as TileName[]) {
      const height = px(heights[name])
      if (height !== null) tiles[name] = height
    }
    if (Object.keys(tiles).length === 0) return null
    const room = record(kept.since)
    const width = px(room?.width)
    const height = px(room?.height)
    return {
      phone,
      day,
      wide: kept.wide === true,
      tiles,
      since: width !== null && height !== null ? { width, height } : null,
      sync: kept.sync === true,
    }
  } catch {
    return null
  }
}

/** The shape of this person's last visit here, on a screen of this kind, or null. */
export function lastShapeOf(who: string | null, phone: boolean): LastShape | null {
  if (who === null) return null
  try {
    return parseShape(window.localStorage.getItem(KEY), who, phone)
  } catch {
    return null
  }
}

type Drawn = Pick<LastShape, 'phone' | 'day' | 'wide' | 'sync'>

function tilesIn(page: Element): NodeListOf<HTMLElement> {
  return page.querySelectorAll<HTMLElement>('[data-slot="today-tile"]')
}

function keep(who: string, page: Element, shape: Drawn): void {
  const tiles: Partial<Record<TileName, number>> = {}
  for (const tile of tilesIn(page)) {
    tiles[tile.dataset.tile as TileName] = tile.getBoundingClientRect().height
  }
  const since = document.querySelector('[data-slot="since-yesterday"]')?.getBoundingClientRect()
  const kept = JSON.stringify({
    who,
    ...shape,
    tiles,
    since: since ? { width: since.width, height: since.height } : null,
  })
  // A page that isn't drawn has no heights: it says nothing about the next visit.
  if (parseShape(kept, who, shape.phone) === null) return
  try {
    window.localStorage.setItem(KEY, kept)
  } catch {
    // Storage is blocked or full: the next visit gets the usual shape.
  }
}

/**
 * Keeps the tiles drawn in `page` as this person's last visit: now, and each time one of them
 * changes its height, as when a task is ticked off or Next up goes on to the next thing. Returns
 * what stops it.
 */
export function keepLastShape(who: string | null, page: Element, shape: Drawn): () => void {
  if (who === null) return () => undefined
  keep(who, page, shape)
  const sizes = new ResizeObserver(() => {
    keep(who, page, shape)
  })
  for (const tile of tilesIn(page)) sizes.observe(tile)
  return () => {
    sizes.disconnect()
  }
}
