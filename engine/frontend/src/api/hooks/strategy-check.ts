/**
 * The monthly check, "Keep the list right" (PLAN-V38 T6-3, AI task 7), and the realistic total
 * (T6-6, AI task 10), under `/strategy-meeting`. A file of its own, so the lanes that build the
 * tab's other helpers never edit the same file.
 *
 * - **Reads are free:** the check and the range were written ahead. The page and the pop-up only
 *   read them, and no read asks AI or HubSpot.
 * - **The Run tick reads the check,** a Viewer's too. Take and Undo are the Run tick's, never a
 *   Viewer's. Neither writes to HubSpot: the list is Contour HQ's own until S2.
 * - **A drop and any undo send the project's version last read.** Someone else's change meanwhile
 *   is 409 `project_changed`; the check is read again, so the next press sends the new one.
 * - Every key starts with `strategy-meeting`, so a take or an undo reads the list, its tile and the
 *   menu's counts again with it (`projectsChanged`).
 */
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import type { Schemas } from '../types'
import { strategyKeys } from './strategy-meeting'
import { projectsChanged, type StrategyProjectState } from './strategy-projects'

export type StrategyListCheck = Schemas['StrategyListCheckOut']
export type StrategyListCheckTile = Schemas['StrategyListCheckTileOut']
export type StrategyListSuggestion = Schemas['StrategyListSuggestionOut']
export type StrategyListVerdict = Schemas['StrategyListVerdictOut']
export type StrategyListRule = Schemas['StrategyListRuleOut']
export type StrategyRealisticTotal = Schemas['StrategyRealisticTotalOut']
export type StrategyAtRisk = Schemas['StrategyAtRiskOut']

export const checkKeys = {
  check: () => [...strategyKeys.all, 'list-check'] as const,
}

/** The newest monthly check. 404 `no_list_check` before one. */
export function listCheckQueryOptions() {
  return queryOptions({
    queryKey: checkKeys.check(),
    queryFn: async ({ signal }): Promise<StrategyListCheck> =>
      unwrap(await api.GET('/strategy-meeting/list-check', { signal })),
  })
}

/** The check, once its pop-up is open (`enabled`). */
export function useListCheck(enabled: boolean) {
  return useQuery({ ...listCheckQueryOptions(), enabled })
}

/** The pointer or the focus is on Review: the check starts to read, so the pop-up opens on it. */
export function prefetchListCheck(client: QueryClient): void {
  void client.prefetchQuery(listCheckQueryOptions())
}

/** One suggestion, by its deal, with its project's version last read (a drop and an undo need it). */
export interface SuggestionInput {
  hubspot_deal_id: string
  version: number | null
}

/**
 * The answer, written into the check at once: the suggestion is done (or not), with its project and
 * the version the next press sends. The check is then read again from the server.
 */
function settle(client: QueryClient, dealId: string, state: StrategyProjectState): void {
  client.setQueryData<StrategyListCheck>(checkKeys.check(), (check) => {
    if (!check) return check
    return {
      ...check,
      suggestions: check.suggestions.map((item) =>
        item.hubspot_deal_id === dealId
          ? {
              ...item,
              project_id: state.id,
              version: state.version,
              done: item.kind === 'add' ? state.on_list : !state.on_list,
            }
          : item,
      ),
    }
  })
}

function useSuggestionMove(move: 'take' | 'undo') {
  const client = useQueryClient()
  return useMutation<StrategyProjectState, ApiProblem, SuggestionInput>({
    mutationFn: async ({ hubspot_deal_id, version }) => {
      const params = { path: { hubspot_deal_id } }
      const body = { version }
      return unwrap(
        move === 'take'
          ? await api.POST('/strategy-meeting/list-check/{hubspot_deal_id}/take', { params, body })
          : await api.POST('/strategy-meeting/list-check/{hubspot_deal_id}/undo', { params, body }),
      )
    },
    onSuccess: (state, { hubspot_deal_id }) => {
      settle(client, hubspot_deal_id, state)
    },
    // A refusal too: someone changed the list meanwhile, so the check and the list are read again.
    onSettled: () => {
      projectsChanged(client)
    },
  })
}

/** Does one suggestion: an add puts the deal on the list, a drop takes its project off. */
export function useTakeSuggestion() {
  return useSuggestionMove('take')
}

/** Takes one done suggestion back: an add's project comes off, a drop's goes back on. */
export function useUndoSuggestion() {
  return useSuggestionMove('undo')
}
