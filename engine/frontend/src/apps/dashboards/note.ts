/**
 * A report's note and its one button (PLAN-V35 T5-4, choice 35). Pure code, tested without a page
 * (`note.test.tsx`); the note itself is drawn by `report-note.tsx`.
 *
 * - **The note's one thing to do is a button the page already has.** The server names a Do next
 *   row (`row_key`) and one of its buttons (`action`). The button here is that row's own button,
 *   built by the same code as the list's (`actionsOf` in `actions.ts`), and a click goes through
 *   the same hook (`use-row-actions.ts`). There is no second way to act.
 * - **No row, no button.** A row that has left the page, or a button this person can't use, leaves
 *   the note with its lines only. Never a button that does nothing.
 * - **Words only.** These are the page's own words; the note's lines and its reason are the
 *   server's.
 */
import type { ReportNote } from '@/api/hooks/report-helpers'
import type { DashboardRow } from '@/api/types'
import type { DoNextAction } from '@/components/dashboards'
import { formatShortDate } from '@/lib/format'
import { actionsOf, type RowAccess } from './actions'

/** The note's title, when the server sends none. */
export const WHAT_CHANGED = 'What changed'

/** On one screen the note is one line: this button opens every line (PLAN-V35 T5-7). */
export const READ_ALL = 'Read all'

/**
 * When the note was written: "As of 7 Dec". The note is Monday's and the answer line is today's,
 * so the day keeps the two from looking like they disagree. `today` is for tests.
 */
export function asOfWords(madeAt: string, today?: string): string {
  return `As of ${formatShortDate(madeAt, today)}`
}

/** A note's button says whose row it works on: "For Northwind, from Do next." */
export function forRowWords(name: string): string {
  return `For ${name}, from Do next.`
}

export interface NoteButton {
  /** The Do next row the button belongs to. */
  row: DashboardRow
  /** The row's own button, as the list draws it. */
  button: DoNextAction
  /** The row's name, said after the button's for a screen reader: "Northwind". */
  name: string
}

/** A row's name, as the list shows it: its deal, else its company. */
function nameOf(row: DashboardRow): string {
  return row.deal?.name ?? row.company.name
}

/**
 * The note's button: the named row's own button, or null when the page doesn't have it for this
 * person now. `busy` is the page's busy mark, so the button waits while its row's does.
 */
export function noteButtonOf(
  note: ReportNote | null | undefined,
  rows: readonly DashboardRow[],
  access: RowAccess,
  busy: string | null = null,
): NoteButton | null {
  const asked = note?.action
  if (!asked) return null
  const row = rows.find((one) => one.key === asked.row_key)
  if (!row) return null
  const button = actionsOf(row, access, busy).find((one) => one.key === asked.action)
  if (!button) return null
  const name = nameOf(row)
  // The row's button may already say more (AI drafts a pre-read): that stays, after whose it is.
  const says = [forRowWords(name), button.note].filter(Boolean).join(' ')
  return { row, button: { ...button, note: says }, name }
}

/** The lines worth showing: none empty. */
export function noteLines(note: ReportNote): ReportNote['lines'] {
  return note.lines.filter((line) => line.text.trim() !== '')
}
