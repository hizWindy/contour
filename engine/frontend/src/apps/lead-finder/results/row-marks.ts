/**
 * Where a Results row shows its mark, and whether the person may change it (PLAN-V29 T1-4). The
 * page works it out once and hands it to the cells through context, like the tick boxes
 * (`tick-context.ts`), so the columns stay the same objects.
 *
 * - `column`: wider than a phone, the mark has a column of its own, after Score.
 * - `name`: on a phone that column is hidden (only the columns that tell rows apart show), so the
 *   mark sits under the company's name instead, and the row needs no sideways scroll.
 *
 * Only one of the two places draws it, so a row never has two menus. `canMark` is false for a
 * Viewer, who sees the mark as words.
 */
import { createContext } from 'react'

export type MarkPlace = 'column' | 'name'

export interface RowMarks {
  place: MarkPlace
  canMark: boolean
}

export const RowMarksContext = createContext<RowMarks>({ place: 'column', canMark: false })
