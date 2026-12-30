/**
 * Actions' reads (PLAN-V38 T5-3, choice 29), on the routes under `/strategy-meeting/actions`. The
 * page's own file, out of `api/hooks/strategy-meeting.ts`, so it loads only when Actions opens,
 * and from its `prefetch.ts`, late. The changes are in `changes.ts`.
 *
 * - **One read a view and a tab** (either tick, a Viewer's too): Mine or Everyone, and To do now,
 *   Later or Done. Each answer has the view's four tiles and its three tabs' counts, and the tab's
 *   rows. From Contour HQ's own tables: no AI and no HubSpot request, so it may be asked at once.
 * - **A search** (`q`, PLAN-V40 choice 44) is the server's: it looks in every action's words, its
 *   project, its company and its owner, past the rows one read holds. The answer says how many it
 *   found in this tab (`total`), how many the tab has (`tab_total`) and how many it found in each
 *   tab (`tabs[].found`). The tiles and the counts keep counting every action.
 * - **The check** (`POST /check`, never for a Viewer) reads the actions' tasks in HubSpot, at most
 *   once a minute (the server's own rule), so a task done in HubSpot shows done here.
 * - Every key starts with `strategy-meeting`, as the tab's other keys do, so one call reads the
 *   whole tab again.
 */
import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { api, unwrap } from '@/api/client'
import { strategyKeys } from '@/api/hooks/strategy-meeting'
import type { Schemas } from '@/api/types'

export type ActionsPage = Schemas['StrategyActionsOut']
export type Action = Schemas['StrategyActionOut']
export type ActionView = ActionsPage['view']
export type ActionTab = ActionsPage['tab']
export type ActionTiles = ActionsPage['tiles']
export type ActionMarkKind = Action['mark']['kind']
export type TasksChecked = Schemas['StrategyActionsCheckOut']

export const VIEWS = ['mine', 'everyone'] as const satisfies readonly ActionView[]
export const TABS = ['now', 'later', 'done'] as const satisfies readonly ActionTab[]

/** The most rows one read asks for: the server's own most. A tab rarely holds this many. */
export const PAGE_LIMIT = 200

/** The longest search the server takes. */
export const SEARCH_MAX = 100

export const actionKeys = {
  /** Every view and tab, searched or not: what a change reads again. */
  all: () => [...strategyKeys.all, 'actions'] as const,
  /** `q`: the search, or '' for none. */
  page: (view: ActionView, tab: ActionTab, q = '') =>
    [...strategyKeys.all, 'actions', view, tab, q] as const,
}

export function actionsQueryOptions(view: ActionView, tab: ActionTab, q = '') {
  return queryOptions({
    queryKey: actionKeys.page(view, tab, q),
    queryFn: async ({ signal }): Promise<ActionsPage> =>
      unwrap(
        await api.GET('/strategy-meeting/actions', {
          params: { query: { view, tab, limit: PAGE_LIMIT, ...(q ? { q } : {}) } },
          signal,
        }),
      ),
  })
}

/**
 * Once a tab is in, the page's next likely clicks are asked for quietly: this view's other two
 * tabs, and this tab in the other view, with the same search. Each joins a read already on its way.
 */
export function warmOthers(client: QueryClient, view: ActionView, tab: ActionTab, q = ''): void {
  for (const other of TABS) {
    if (other !== tab) void client.prefetchQuery(actionsQueryOptions(view, other, q))
  }
  void client.prefetchQuery(actionsQueryOptions(view === 'mine' ? 'everyone' : 'mine', tab, q))
}

/** Reads the actions' tasks in HubSpot: a task done or deleted there shows here. */
export async function checkTasks(): Promise<TasksChecked> {
  return unwrap(await api.POST('/strategy-meeting/actions/check'))
}
