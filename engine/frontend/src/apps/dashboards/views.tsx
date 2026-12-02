/**
 * Each built module's view, by its key (PLAN-V30 T3-1, T4-1, T4-2), in the switcher's order. A
 * module drops in as one more entry here, and its key in `BUILT_MODULES` (`params.ts`, read by the
 * prefetch without this file's code):
 *
 *   overview: { draw: (props) => <OverviewView {...props} />, scoped: true }, // T4-3
 *
 * A key with no view here shows "This dashboard isn't built yet", and is never asked for.
 */
import type { ReactNode } from 'react'
import { SalesView } from './sales-view'
import { StandardView, type ViewProps } from './standard-view'

export interface ModuleView {
  /** Draws the module's dashboard. */
  draw: (props: ViewProps) => ReactNode
  /**
   * It offers Whole team and Just me (the server says so too, `DashboardOut.scopes`): while it is
   * counted, the page keeps the switch's room, so nothing jumps when the numbers come.
   */
  scoped: boolean
}

export const VIEWS: Readonly<Record<string, ModuleView>> = {
  bd: { draw: (props) => <StandardView {...props} />, scoped: true },
  sales: { draw: (props) => <SalesView {...props} />, scoped: true },
}

/** The module's view, or null when this website hasn't built it. */
export function viewOf(key: string): ModuleView | null {
  return Object.hasOwn(VIEWS, key) ? (VIEWS[key] ?? null) : null
}
