/**
 * "Show all" under a list that holds more than it shows, and "Show less" to fold it again
 * (PLAN-V40 T4-2: a company's People and Activity show 5 rows first). The reader keeps their
 * place either way (T4-5):
 *
 * - **After "Show all"** the new rows appear under the fifth, and nothing else moves. Focus goes
 *   to the first new row, so the next Tab carries on down the list. Before, it stayed on the
 *   button, which was now "Show less" under the last row and often off the screen, and the new
 *   rows were behind it.
 * - **After "Show less"** the button jumps up to under the fifth row. The page follows it at
 *   once: the part's heading and the button are both in view, clear of the top bar and a phone's
 *   bar, and focus stays on the button (`keep-in-view.ts`).
 *
 * Nothing slides: the rows come and go at once, so reduced motion has nothing to turn off.
 *
 * Calendar's Board uses it too (PLAN-V41 T2-4), with 8 cards first (`shown`). J and K move through
 * its cards, so there the focus goes to the first new card's own link (`focusIn`). So does Today's
 * Waiting on you (T1-6), which says how many there are on the button (`count`: "Show all 8").
 */
import { useLayoutEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/format'
import { ROWS_SHOWN } from './activity-rows'
import { keepInView } from './keep-in-view'
import { SHOW_ALL, SHOW_LESS } from './words'

export function ShowAll({
  open,
  onChange,
  controls,
  what,
  count,
  shown = ROWS_SHOWN,
  focusIn,
}: {
  open: boolean
  onChange: (open: boolean) => void
  /** The list's id: the `ul` this button opens, drawn before it. */
  controls: string
  /** What all of them are, for a screen reader: "12 calls and meetings". */
  what: string
  /** How many there are, on the button itself ("Show all 8"). `what` then leaves the number out. */
  count?: number
  /** How many rows show first. */
  shown?: number
  /** What takes the focus in the first new row, as a selector. Left out: the row itself. */
  focusIn?: string
}) {
  const button = useRef<HTMLButtonElement | null>(null)
  // True from a press until the list is drawn at its new length.
  const pressed = useRef(false)
  useLayoutEffect(() => {
    if (!pressed.current) return
    pressed.current = false
    const list = document.getElementById(controls)
    if (open) {
      const row = list?.children[shown]
      const own = focusIn === undefined ? null : row?.querySelector<HTMLElement>(focusIn)
      if (own) own.focus()
      else if (row instanceof HTMLElement) {
        // The first new row: a place to stand, not a stop for Tab.
        row.tabIndex = -1
        row.focus()
      }
    } else {
      keepInView(list?.closest('section') ?? list, button.current)
    }
  }, [open, controls, shown, focusIn])
  return (
    <Button
      ref={button}
      type="button"
      variant="ghost"
      size="sm"
      // Room under it when the page moves to show it (`keepInView`).
      className="scroll-mb-4 self-start"
      aria-expanded={open}
      aria-controls={controls}
      onClick={() => {
        pressed.current = true
        onChange(!open)
      }}
    >
      {open ? SHOW_LESS : count === undefined ? SHOW_ALL : `${SHOW_ALL} ${formatNumber(count)}`}
      {open ? null : (
        <>
          {/* A space of its own: one inside the hidden words is lost, "Show all 8things". */}{' '}
          <span className="sr-only">{what}</span>
        </>
      )}
    </Button>
  )
}
