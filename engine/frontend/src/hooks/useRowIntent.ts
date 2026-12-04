/**
 * Pointer handlers for a list of rows that call `onIntent` with a row's id after the pointer has
 * rested on the row for `POINT_MS` (PLAN-V7 C2), so a page can start loading what opening the row
 * needs. One pair of handlers goes on the element that holds the rows, and covers every row: the
 * row is found from the event, by its `data-row-id`. A touch has no resting, so it starts nothing
 * here: the tap that opens the row does.
 *
 * The results-style table uses it (`data-table.tsx`), and so does a plain list of rows, like the
 * Deals list (PLAN-V31 T5-2).
 */
import { useEffect, useRef, type PointerEvent } from 'react'
import { POINT_MS } from '@/lib/pointing'

export interface RowIntentHandlers {
  onPointerOver?: (event: PointerEvent) => void
  onPointerOut?: (event: PointerEvent) => void
}

export function useRowIntent(onIntent: ((id: string) => void) | undefined): RowIntentHandlers {
  const resting = useRef<{ id: string; timer: number } | null>(null)
  const stop = (): void => {
    if (resting.current) {
      window.clearTimeout(resting.current.timer)
      resting.current = null
    }
  }
  useEffect(() => stop, [])
  if (!onIntent) {
    return {}
  }
  return {
    onPointerOver: (event: PointerEvent) => {
      const row = (event.target as Element).closest<HTMLElement>('[data-row-id]')
      const id = row?.dataset.rowId
      if (event.pointerType === 'touch' || !id || id === resting.current?.id) {
        return
      }
      stop()
      resting.current = {
        id,
        timer: window.setTimeout(() => {
          resting.current = null
          onIntent(id)
        }, POINT_MS),
      }
    },
    onPointerOut: (event: PointerEvent) => {
      const into = event.relatedTarget
      const stays =
        into instanceof Element && into.closest('[data-row-id]')?.getAttribute('data-row-id')
      if (resting.current && stays !== resting.current.id) {
        stop()
      }
    },
  }
}
