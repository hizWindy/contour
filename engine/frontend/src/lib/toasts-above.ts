/**
 * The messages' room over an open box (PLAN-V41 T1-6). A message (a toast) sits at the foot of the
 * screen, and so do a box's own buttons: "Book it" in a card on a phone, "Log call" in a panel on a
 * laptop. Put `toastsAbove` on that row, as its `ref`, and while it shows no message covers it:
 *
 *   <div ref={toastsAbove} className="flex justify-end border-t">…</div>
 *
 * - **Only the messages move** (`--toast-room` on the page, which `--toast-bottom` in index.css
 *   reads). The page's own scrolling and the phone's Menu follow a page's bar: `use-bar-room.ts`.
 * - **Only when they would meet** (`roomAbove`). A card in the middle of a laptop's screen is beside
 *   the messages, and a short card on a phone is above them: they keep their usual place.
 * - **It follows the row:** as the box slides in, and as the box or the window changes size. A box
 *   that is closing lets go at once, and so does a view that another one covers (`inert`).
 */
import { bottomBarHeight } from './use-bar-room'

/** Clear of what is under it. Also a message's usual place on a phone, above the Menu. */
const GAP_PX = 16
/** A message's usual place from 640px up, and its room at the right (Sonner's own). */
const USUAL_PX = 24
/** As wide as Sonner draws a message from 600px up. */
const WIDE_PX = 356
/** About the tallest there is on a narrow phone: three lines, a reason and two buttons. */
const TALLEST_PX = 200
/** Under this the site is a phone's (Tailwind's `sm`), and under this Sonner's messages are. */
const PHONE_PX = 640
const SONNER_PHONE_PX = 600
/** The row stands still once it was in one place for this many frames. */
const STILL_FRAMES = 10

interface Screen {
  width: number
  height: number
}

/**
 * How far from the bottom edge a message has to start, so that it covers none of these rows. 0: its
 * usual place (`usual`) is free.
 */
export function roomAbove(
  rows: readonly Pick<DOMRect, 'top' | 'right' | 'bottom' | 'width' | 'height'>[],
  screen: Screen,
  usual: number,
): number {
  const left = screen.width <= SONNER_PHONE_PX ? 0 : screen.width - WIDE_PX - USUAL_PX
  // From the bottom edge up, the lowest row first.
  const met = rows
    .filter((row) => row.width > 0 && row.height > 0 && row.right > left)
    .map((row) => ({ from: screen.height - row.bottom, to: screen.height - row.top }))
    .sort((a, b) => a.from - b.from)
  let room = usual
  for (const { from, to } of met) {
    if (to > room && from < room + TALLEST_PX) room = to + GAP_PX
  }
  return room === usual ? 0 : Math.ceil(room)
}

/** The rows that are on the screen now. */
const rows = new Set<HTMLElement>()
let frame = 0

/** Puts the messages where the rows leave them room, and says how far up that is. */
function place(): number {
  const shown = [...rows].filter((row) => !row.closest('[inert], [data-state="closed"]'))
  const { innerWidth: width, innerHeight: height } = window
  const room = roomAbove(
    shown.map((row) => row.getBoundingClientRect()),
    { width, height },
    width < PHONE_PX ? bottomBarHeight() + GAP_PX : USUAL_PX,
  )
  const { style } = document.documentElement
  if (room === 0) style.removeProperty('--toast-room')
  else style.setProperty('--toast-room', `${String(room)}px`)
  return room
}

/** Now, and on each frame while a box slides in, until the rows stand still. */
function follow(): void {
  window.cancelAnimationFrame(frame)
  let last = place()
  if (rows.size === 0) return
  let still = 0
  const look = (): void => {
    const now = place()
    still = now === last ? still + 1 : 0
    last = now
    if (still < STILL_FRAMES) frame = window.requestAnimationFrame(look)
  }
  frame = window.requestAnimationFrame(look)
}

/** The `ref` of a box's row of buttons: no message covers it while it shows. */
export function toastsAbove(row: HTMLElement | null): (() => void) | undefined {
  if (row === null) return undefined
  rows.add(row)
  if (rows.size === 1) window.addEventListener('resize', follow)
  // A box in the middle of the screen grows both ways, and its row goes with it.
  const sizes = new ResizeObserver(follow)
  for (let at: HTMLElement | null = row; at && at !== document.body; at = at.parentElement) {
    sizes.observe(at)
  }
  const closing = new MutationObserver(follow)
  const box = row.closest('[role="dialog"], [role="alertdialog"]')
  if (box) closing.observe(box, { attributeFilter: ['data-state'] })
  follow()
  return () => {
    sizes.disconnect()
    closing.disconnect()
    rows.delete(row)
    if (rows.size === 0) window.removeEventListener('resize', follow)
    follow()
  }
}
