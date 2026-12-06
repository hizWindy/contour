/**
 * Reset and Delete (PLAN-V34 Part 1, T1-5): the boxes' previews, a Reset of runs with its Undo
 * and Restore, and a Delete to the recycle bin with its Undo and an admin's Restore, for runs and
 * for leads. Results, the run pages and the lead card's Delete (T4-3) all use these. It has a file
 * of its own, out of `./index`, because that file is in the first visit and only the Lead Finder's
 * pages reset or delete (like `./lead-marks`).
 *
 * Each change reads again what it touches: the runs (their lists and pages), the leads (their
 * lists, facets, maps, marks and an open card), a run's review bar, and Companies and Reporting,
 * which leave deleted leads out. Only what is on screen is asked for at once.
 */
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { Schemas } from '../types'

export type ResetPreview = Schemas['ResetPreview']
export type ResetDone = Schemas['ResetDone']
export type ResetBack = Schemas['ResetBack']
export type RunDeletePreview = Schemas['RunDeletePreview']
export type RunsDeleted = Schemas['RunsDeleted']
export type RunsRestored = Schemas['RunsRestored']
export type LeadsDeleted = Schemas['LeadsDeleted']
export type LeadsRestored = Schemas['LeadsRestored']

/** The previews sit under the runs' own key, so a change to the runs reads an open one again. */
const PREVIEW_KEYS = {
  reset: (runIds: readonly string[]) =>
    [...queryKeys.runs.all, 'reset-preview', [...runIds].sort()] as const,
  delete: (runIds: readonly string[]) =>
    [...queryKeys.runs.all, 'delete-preview', [...runIds].sort()] as const,
}

/**
 * The numbers for the Reset box (choice 4). Free, and nothing changes. Each opening of the box
 * asks again (`gcTime: 0`), so it never shows the numbers of an earlier look.
 */
export function resetPreviewQueryOptions(runIds: readonly string[]) {
  return queryOptions({
    queryKey: PREVIEW_KEYS.reset(runIds),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.POST('/lead-finder/runs/reset/preview', {
          body: { run_ids: [...runIds] },
          signal,
        }),
      ),
    staleTime: 0,
    gcTime: 0,
  })
}

/** The Reset box's numbers while the box is open (`enabled`). */
export function useResetPreview(runIds: readonly string[], enabled: boolean) {
  return useQuery({ ...resetPreviewQueryOptions(runIds), enabled: enabled && runIds.length > 0 })
}

/** The numbers for the Delete box of runs (choice 9), like the Reset box's. */
export function deletePreviewQueryOptions(runIds: readonly string[]) {
  return queryOptions({
    queryKey: PREVIEW_KEYS.delete(runIds),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.POST('/lead-finder/runs/delete/preview', {
          body: { run_ids: [...runIds] },
          signal,
        }),
      ),
    staleTime: 0,
    gcTime: 0,
  })
}

/** The Delete box's numbers while the box is open (`enabled`). */
export function useDeletePreview(runIds: readonly string[], enabled: boolean) {
  return useQuery({ ...deletePreviewQueryOptions(runIds), enabled: enabled && runIds.length > 0 })
}

/** Everything a Reset, a Delete or their Undo and Restore can change. */
export function refreshAfterResetOrDelete(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.runs.all })
  void queryClient.invalidateQueries({ queryKey: queryKeys.leads.all })
  void queryClient.invalidateQueries({ queryKey: ['review'] })
  void queryClient.invalidateQueries({ queryKey: queryKeys.companies.all })
  void queryClient.invalidateQueries({ queryKey: queryKeys.dashboards.all })
}

/** A change, then the reads it touches. */
function useChange<Answer, Body>(send: (body: Body) => Promise<Answer>) {
  const queryClient = useQueryClient()
  return useMutation<Answer, ApiProblem, Body>({
    mutationFn: send,
    onSuccess: () => {
      refreshAfterResetOrDelete(queryClient)
    },
  })
}

type RunIds = readonly string[]
type LeadIds = readonly string[]

/** Resets these runs (one, or up to 50 ticked). Its answer carries what Undo sends back. */
export function useResetRuns() {
  return useChange<ResetDone, RunIds>(async (runIds) =>
    unwrap(await api.POST('/lead-finder/runs/reset', { body: { run_ids: [...runIds] } })),
  )
}

/** Undoes the Reset made at `resetAt`: every lead it marked is a real lead again. */
export function useUndoReset() {
  return useChange<ResetBack, { runIds: RunIds; resetAt: string }>(async ({ runIds, resetAt }) =>
    unwrap(
      await api.POST('/lead-finder/runs/reset/undo', {
        body: { run_ids: [...runIds], reset_at: resetAt },
      }),
    ),
  )
}

/** Restores reset runs later: a lead whose company has a newer lead stays a test lead. */
export function useRestoreReset() {
  return useChange<ResetBack, RunIds>(async (runIds) =>
    unwrap(await api.POST('/lead-finder/runs/reset/restore', { body: { run_ids: [...runIds] } })),
  )
}

/** Moves these runs to the recycle bin, with their leads but the ones sent to HubSpot. */
export function useDeleteRuns() {
  return useChange<RunsDeleted, RunIds>(async (runIds) =>
    unwrap(await api.POST('/lead-finder/runs/delete', { body: { run_ids: [...runIds] } })),
  )
}

/** Undoes the Delete made at `deletedAt`: the runs come back, with the leads it moved. */
export function useUndoDeleteRuns() {
  return useChange<RunsRestored, { runIds: RunIds; deletedAt: string }>(
    async ({ runIds, deletedAt }) =>
      unwrap(
        await api.POST('/lead-finder/runs/delete/undo', {
          body: { run_ids: [...runIds], deleted_at: deletedAt },
        }),
      ),
  )
}

/** An admin's Restore of deleted runs, whenever they were deleted. */
export function useRestoreRuns() {
  return useChange<RunsRestored, RunIds>(async (runIds) =>
    unwrap(await api.POST('/lead-finder/runs/delete/restore', { body: { run_ids: [...runIds] } })),
  )
}

/** Moves these leads to the recycle bin (one, or up to 100 ticked). */
export function useDeleteLeads() {
  return useChange<LeadsDeleted, LeadIds>(async (leadIds) =>
    unwrap(await api.POST('/lead-finder/leads/delete', { body: { lead_ids: [...leadIds] } })),
  )
}

/**
 * Undoes the Delete made at `deletedAt`: its leads come back to every list. The toast's Undo can
 * come after the screen that asked has gone, like the lead card, which leaves after a Delete: its
 * `mutateAsync` still sends it, and the reads still refresh.
 */
export function useUndoDeleteLeads() {
  return useChange<LeadsRestored, { leadIds: LeadIds; deletedAt: string }>(
    async ({ leadIds, deletedAt }) =>
      unwrap(
        await api.POST('/lead-finder/leads/delete/undo', {
          body: { lead_ids: [...leadIds], deleted_at: deletedAt },
        }),
      ),
  )
}

/** An admin's Restore of deleted leads, whenever they were deleted. */
export function useRestoreLeads() {
  return useChange<LeadsRestored, LeadIds>(async (leadIds) =>
    unwrap(
      await api.POST('/lead-finder/leads/delete/restore', { body: { lead_ids: [...leadIds] } }),
    ),
  )
}
