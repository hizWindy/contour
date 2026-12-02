/** The order of the dashboards in the switcher (PLAN-V30 "Decided in chat" 2): Overview first. */
import type { DashModule } from './types'

/** The key of the Overview dashboard, which always comes first. */
export const OVERVIEW = 'overview'

/** Overview first, then the rest in the order given. */
export function inSwitcherOrder(modules: readonly DashModule[]): DashModule[] {
  return [
    ...modules.filter((module) => module.key === OVERVIEW),
    ...modules.filter((module) => module.key !== OVERVIEW),
  ]
}
