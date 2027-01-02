/**
 * The code of Table and Board (PLAN-V41 T2-3 and T2-4): each is its own file, so opening Calendar
 * stays light, and a switch to one of them still takes no time. It is fetched when the browser is
 * idle, when the pointer or the focus reaches its switch, or with the page for an address that
 * opens on it. `late.tsx` draws the same files, so the browser fetches each once, and asks here
 * whether one has come (T2-11). A failed one tries again on the press.
 */
import type { ComponentType } from 'react'
import type { ClientListProps } from './client-list'
import type { Look } from './view'

/** A look whose code comes late. */
export type LateLook = Exclude<Look, 'calendar'>
export type LateLookPart = ComponentType<ClientListProps>

/** The ones whose code is here. */
const here: Partial<Record<LateLook, LateLookPart>> = {}

async function load(look: LateLook, file: Promise<{ default: LateLookPart }>) {
  const loaded = await file
  here[look] = loaded.default
  return loaded
}

export const loadTable = () => load('table', import('./table'))
export const loadBoard = () => load('board', import('./board'))

const LOADS: Readonly<Partial<Record<Look, () => Promise<unknown>>>> = {
  table: loadTable,
  board: loadBoard,
}

export function warmLook(look: Look): void {
  void LOADS[look]?.().catch(() => undefined)
}

/** A look's part, once its code is here. */
export function lookHere(look: LateLook): LateLookPart | undefined {
  return here[look]
}
