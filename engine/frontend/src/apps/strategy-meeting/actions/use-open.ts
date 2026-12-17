/**
 * The open actions of a view that the page has read (To do now and Later), by id: the names the
 * confirm before a tile's button lists. Each list joins the page's own read, or its warm-up.
 */
import { useQueries } from '@tanstack/react-query'
import { actionsQueryOptions, type Action, type ActionView } from './queries'

/** The open actions of a view that the page has read, by id. */
export function useOpenActions(view: ActionView, enabled: boolean): ReadonlyMap<string, Action> {
  const lists = useQueries({
    queries: (['now', 'later'] as const).map((tab) => ({
      ...actionsQueryOptions(view, tab),
      enabled,
    })),
  })
  const known = new Map<string, Action>()
  for (const list of lists) {
    for (const action of list.data?.items ?? []) known.set(action.id, action)
  }
  return known
}
