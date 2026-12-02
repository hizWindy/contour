/**
 * The Dashboards tab (PLAN-V30 T3-1): its reads and its one change. A file of its own, out of
 * `./index`, which is in the first visit: only the Dashboards page and its late prefetch load it.
 *
 * - **Free reads,** counted by the server from our copies (no live HubSpot call, no Claude) and
 *   kept there for 5 minutes: the modules open to me with my star (`GET /dashboards`), and one
 *   module (`GET /dashboards/{module}`), each for a scope, "team" (the whole team) or "me".
 * - **The star** (`PUT /dashboards/star`) is each person's own: it shows at once, and goes back if
 *   the server says no.
 */
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { DashboardKey, DashboardScope, DashboardStar, DashboardsOut } from '../types'

/** The modules open to me, Overview first, each with its status for the scope; my star. */
export function dashboardsQueryOptions(scope: DashboardScope) {
  return queryOptions({
    queryKey: queryKeys.dashboards.list(scope),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/dashboards', { params: { query: { scope } }, signal })),
  })
}

/** The list stays on screen while another scope's is read. */
export function useDashboards(scope: DashboardScope) {
  return useQuery({ ...dashboardsQueryOptions(scope), placeholderData: keepPreviousData })
}

/** One module: the question, today's answer, the KPIs, the charts with their lists, Do next. */
export function dashboardQueryOptions(key: string, scope: DashboardScope) {
  return queryOptions({
    queryKey: queryKeys.dashboards.module(key, scope),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/dashboards/{module}', {
          params: { path: { module: key }, query: { scope } },
          signal,
        }),
      ),
  })
}

/**
 * One module, or nothing for `null` (a module this website hasn't built). The same module stays
 * on screen while another scope of it is read; another module never shows in its place.
 */
export function useDashboard(key: string | null, scope: DashboardScope) {
  return useQuery({
    ...dashboardQueryOptions(key ?? '', scope),
    enabled: key !== null,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === key ? previous : undefined,
  })
}

/** Puts the star (and what opens first) on every list of modules in the cache, for each scope. */
function putStar(
  client: QueryClient,
  star: DashboardKey | null,
  opens?: DashboardKey | null,
): void {
  client.setQueriesData<DashboardsOut>({ queryKey: queryKeys.dashboards.lists() }, (list) => {
    if (!list) return list
    const listed = list.modules.map((module) => module.key)
    const kept = star !== null && listed.includes(star) ? star : null
    return {
      ...list,
      star: kept,
      opens: opens !== undefined ? opens : (kept ?? listed[0] ?? null),
      modules: list.modules.map((module) => ({ ...module, starred: module.key === kept })),
    }
  })
}

interface StarContext {
  before: [readonly unknown[], DashboardsOut | undefined][]
}

/**
 * Makes a module open first for me (`module`), or none (null: the first module opens). It shows at
 * once; a refusal puts the old star back, and the page says why.
 */
export function useStarDashboard() {
  const client = useQueryClient()
  return useMutation<DashboardStar, ApiProblem, { module: DashboardKey | null }, StarContext>({
    mutationFn: async ({ module }) =>
      unwrap(await api.PUT('/dashboards/star', { body: { module } })),
    onMutate: async ({ module }) => {
      await client.cancelQueries({ queryKey: queryKeys.dashboards.lists() })
      const before = client.getQueriesData<DashboardsOut>({
        queryKey: queryKeys.dashboards.lists(),
      })
      putStar(client, module)
      return { before }
    },
    onError: (_error, _asked, context) => {
      for (const [key, list] of context?.before ?? []) client.setQueryData(key, list)
    },
    onSuccess: (saved) => {
      putStar(client, saved.star, saved.opens)
    },
  })
}
