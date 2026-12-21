/**
 * The view, the tab and the search in the address (`?view=everyone`, `?tab=later` or `?tab=done`,
 * `?q=northwind`), so Back, a link and a reload keep them. Mine, To do now and no search are the
 * page's own, and leave the address.
 */
import { ACTIONS_PATH } from '../names'
import { SEARCH_MAX, type ActionTab, type ActionView } from './queries'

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

/** The search as the server reads it: its words one space apart, 100 characters at most. */
export function tidySearch(words: string): string {
  return words.trim().split(/\s+/).join(' ').slice(0, SEARCH_MAX).trim()
}

/** The search in the address, tidied, or '' for none. */
export function readSearch(params: URLSearchParams): string {
  return tidySearch(params.get(SEARCH_PARAM) ?? '')
}

/** The address with this search, keeping what else it holds. No words: no search. */
export function writeSearch(params: URLSearchParams, words: string): URLSearchParams {
  const out = new URLSearchParams(params)
  const tidy = tidySearch(words)
  if (tidy) out.set(SEARCH_PARAM, tidy)
  else out.delete(SEARCH_PARAM)
  return out
}
