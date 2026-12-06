/**
 * Delete for leads, and its Undo (PLAN-V34 Part 1, choices 8 to 10): a recycle bin, not a wipe.
 * A deleted lead leaves every list (Results with its counts and map, Home, Companies, Look-alikes
 * and Reporting), but its card still opens by its id, with `deleted_at`. The rules still read it.
 * Free. A Viewer gets 403 `viewer_read_only`.
 *
 * In a file of its own, like the marks' hooks, so the card loads it with the Lead Finder's pages.
 */
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { Schemas } from '../types'

export type LeadsDeleted = Schemas['LeadsDeleted']
export type LeadsRestored = Schemas['LeadsRestored']

/**
 * After a Delete or its Undo, everything that lists, counts or shows leads reads again: the lead
 * lists, counts, maps and cards, the look-alikes, Companies (and call prep) and Reporting (and
 * Home's cards). Only what is on screen reads at once; the rest when it is next shown.
 */
function refreshAfterDelete(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.leads.all })
  void queryClient.invalidateQueries({ queryKey: queryKeys.companies.all })
  void queryClient.invalidateQueries({ queryKey: queryKeys.dashboards.all })
}

/**
 * Moves leads to the recycle bin: one, or up to 100. The answer says how many moved, how many of
 * those are in HubSpot (they stay there), how many were deleted before, and the Delete's moment,
 * which its Undo sends back.
 */
export function useDeleteLeads() {
  const queryClient = useQueryClient()
  return useMutation<LeadsDeleted, ApiProblem, readonly string[]>({
    mutationFn: async (leadIds) =>
      unwrap(await api.POST('/lead-finder/leads/delete', { body: { lead_ids: [...leadIds] } })),
    onSuccess: () => {
      refreshAfterDelete(queryClient)
    },
  })
}

export interface UndoDeleteVariables {
  leadIds: readonly string[]
  /** The Delete's moment, exactly as its answer gave it. */
  deletedAt: string
}

/**
 * Brings back the leads one Delete moved. A lead deleted at another moment is left alone, so a
 * second click changes nothing. A plain function, not a hook: the toast's Undo outlives the card
 * it came from, which leaves after a Delete. It throws an `ApiProblem` when the server says no.
 */
export async function undoDeleteLeads(
  queryClient: QueryClient,
  { leadIds, deletedAt }: UndoDeleteVariables,
): Promise<LeadsRestored> {
  const restored = unwrap(
    await api.POST('/lead-finder/leads/delete/undo', {
      body: { lead_ids: [...leadIds], deleted_at: deletedAt },
    }),
  )
  refreshAfterDelete(queryClient)
  return restored
}
