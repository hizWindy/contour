/**
 * How a project's name opens its panel on a page that isn't Key projects (PLAN-V40 choice 43): the
 * page's `ProjectPanelHost` gives this to every name inside it (`panel-host.tsx`). Its own small
 * file, with no screen in it, so a row that shows a name loads none of the panel's code.
 */
import { createContext, useContext } from 'react'

/** Opens the project's panel. `from`: the name pressed, which gets the focus back as it closes. */
export type OpenProject = (id: string, from: HTMLElement) => void

export const OpenProjectContext = createContext<OpenProject | null>(null)

/** Opens a project's panel in place, or null on a page with no panel host. */
export function useOpenProject(): OpenProject | null {
  return useContext(OpenProjectContext)
}
