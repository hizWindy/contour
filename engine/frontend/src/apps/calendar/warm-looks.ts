/**
 * The code of Table and Board (PLAN-V41 T2-3 and T2-4): each is its own file, so opening Calendar
 * stays light, and a switch to one of them still takes no time. It is fetched when the browser is
 * idle, when the pointer or the focus reaches its switch, or with the page for an address that
 * opens on it. `late.tsx` draws the same files, so the browser fetches each once. A failed one
 * tries again on the press.
 */
import type { Look } from './view'

export const loadTable = () => import('./table')
export const loadBoard = () => import('./board')

const LOADS: Readonly<Partial<Record<Look, () => Promise<unknown>>>> = {
  table: loadTable,
  board: loadBoard,
}

export function warmLook(look: Look): void {
  void LOADS[look]?.().catch(() => undefined)
}
