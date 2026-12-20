/**
 * The view and the tab in the address (`?view=everyone`, `?tab=later` or `?tab=done`), so Back,
 * a link and a reload keep them. Mine and To do now are the page's own, and leave the address.
 */
import { ACTIONS_PATH } from '../names'
import type { ActionTab, ActionView } from './queries'

/** The search in the address (`?q=Northwind`), so a link can open Actions on one project. */
export const SEARCH_PARAM = 'q'

/**
 * Actions on Everyone with these words in its search box (PLAN-V40 choices 41 and 45): a project's
 * panel's "Show these on Actions", and a card's "Open the action".
 */
export function actionsHref(words: string): string {
  return `${ACTIONS_PATH}?${new URLSearchParams({ view: 'everyone', [SEARCH_PARAM]: words }).toString()}`
}

export function readView(params: URLSearchParams): ActionView {
  return params.get('view') === 'everyone' ? 'everyone' : 'mine'
}

export function readTab(params: URLSearchParams): ActionTab {
  const tab = params.get('tab')
  return tab === 'later' || tab === 'done' ? tab : 'now'
}

/** The address for a view and a tab, keeping what else it holds. */
export function writePlace(
  params: URLSearchParams,
  view: ActionView,
  tab: ActionTab,
): URLSearchParams {
  const out = new URLSearchParams(params)
  if (view === 'everyone') out.set('view', 'everyone')
  else out.delete('view')
  if (tab === 'now') out.delete('tab')
  else out.set('tab', tab)
  return out
}
