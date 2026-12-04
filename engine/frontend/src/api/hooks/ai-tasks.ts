/**
 * Admin's AI tasks (PLAN-V31 T1-5, choice 11), for the Platform admin only. Not in `index.ts`:
 * they load with Admin's Settings, never in the first visit. None of these asks Claude anything.
 *
 * - **The rows:** `GET /ai/tasks`, one for each kind of request to Claude, with its model, effort,
 *   Think first, output limit, usual time and failures. Any saved setting reads them again
 *   (`refreshAfterSettings`), since a row may follow a shared setting.
 * - **A change** goes through `PATCH /settings`, as the Settings page saves, with the row's own
 *   keys only. It ends once the rows are read again, so the row shows the server's answer and
 *   never its old value for a moment.
 * - **Reset:** `POST /ai/tasks/{key}/reset` puts the row's own four settings back, and answers the
 *   row as it is then.
 */
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { AITask, AITasks, SettingsOut, SettingValue } from '../types'
import { refreshAfterSettings } from './settings'

export function aiTasksQueryOptions() {
  return queryOptions<AITasks>({
    queryKey: queryKeys.settings.aiTasks(),
    queryFn: async ({ signal }) => unwrap(await api.GET('/ai/tasks', { signal })),
  })
}

/** The rows. Only the Platform admin asks: the server answers anyone else 403. */
export function useAITasks(enabled: boolean) {
  return useQuery({ ...aiTasksQueryOptions(), enabled })
}

/** One change to a row: the settings it sends, and the caller's own note, given back after. */
export interface AITaskChange<Note> {
  values: Record<string, SettingValue>
  note: Note
}

/**
 * What the caller does after each change. These run for every change, even when another one
 * started meanwhile, unlike callbacks passed to `mutate`, which only the newest one gets.
 */
export interface AITaskChangeCallbacks<Note> {
  saved?: (change: AITaskChange<Note>) => void
  failed?: (problem: ApiProblem, change: AITaskChange<Note>) => void
  settled?: (change: AITaskChange<Note>) => void
}

/** Saves a change to one AI task. A refused value is a 422 whose fields are `body.values.<key>`. */
export function useSaveAITask<Note>(on: AITaskChangeCallbacks<Note> = {}) {
  const queryClient = useQueryClient()
  return useMutation<SettingsOut, ApiProblem, AITaskChange<Note>>({
    mutationFn: async ({ values }) => unwrap(await api.PATCH('/settings', { body: { values } })),
    onSuccess: async (settings, change) => {
      await refreshAfterSettings(queryClient, settings)
      on.saved?.(change)
    },
    onError: (problem, change) => {
      on.failed?.(problem, change)
    },
    onSettled: (_settings, _problem, change) => {
      on.settled?.(change)
    },
  })
}

/**
 * Puts one AI task back to its defaults. The row shows the server's answer at once, and the
 * settings are read again, since the row's own settings changed.
 */
export function useResetAITask() {
  const queryClient = useQueryClient()
  return useMutation<AITask, ApiProblem, string>({
    mutationFn: async (key) =>
      unwrap(await api.POST('/ai/tasks/{key}/reset', { params: { path: { key } } })),
    onSuccess: async (row) => {
      queryClient.setQueryData<AITasks>(queryKeys.settings.aiTasks(), (list) =>
        list
          ? { ...list, tasks: list.tasks.map((one) => (one.key === row.key ? row : one)) }
          : list,
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.runOptions.all })
      void queryClient.invalidateQueries({ queryKey: ['runs', 'estimate'] })
      await queryClient.invalidateQueries({ queryKey: queryKeys.settings.all, exact: true })
    },
  })
}
