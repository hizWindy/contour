import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { RunEmailTestOut, SettingsOut, SettingValue } from '../types'

/** The editable settings with their limits, and what is left of today's cost limit. */
export function settingsQueryOptions() {
  return queryOptions({
    queryKey: queryKeys.settings.all,
    queryFn: async ({ signal }) => unwrap(await api.GET('/settings', { signal })),
  })
}

export function useSettings() {
  return useQuery(settingsQueryOptions())
}

/**
 * A change to settings alters the caps the Start page shows, so those are refreshed too, and the
 * live voice month's line, which names its limit (PLAN-V28 T1-5), and the dashboards, whose
 * targets are settings (PLAN-V30 choice 5): the server counts them again with a changed target, so
 * it shows at once. Admin's AI tasks are read again too (PLAN-V31 T1-5): a row may follow the
 * setting that changed. The promise ends once they are, so a save can wait for its row.
 */
export function refreshAfterSettings(
  queryClient: QueryClient,
  settings: SettingsOut,
): Promise<void> {
  queryClient.setQueryData(queryKeys.settings.all, settings)
  void queryClient.invalidateQueries({ queryKey: queryKeys.runOptions.all })
  void queryClient.invalidateQueries({ queryKey: ['runs', 'estimate'] })
  void queryClient.invalidateQueries({ queryKey: queryKeys.settings.liveVoiceMonth() })
  void queryClient.invalidateQueries({ queryKey: queryKeys.dashboards.all })
  return queryClient.invalidateQueries({ queryKey: queryKeys.settings.aiTasks() })
}

/** Saves some settings (`PATCH /settings`). Wrong values come back as field errors `values.<key>`. */
export function useUpdateSettings() {
  const queryClient = useQueryClient()
  return useMutation<SettingsOut, ApiProblem, Record<string, SettingValue>>({
    mutationFn: async (values) => unwrap(await api.PATCH('/settings', { body: { values } })),
    onSuccess: (settings) => {
      void refreshAfterSettings(queryClient, settings)
    },
  })
}

/** Puts one setting back to its default. */
export function useResetSetting() {
  const queryClient = useQueryClient()
  return useMutation<SettingsOut, ApiProblem, string>({
    mutationFn: async (key) =>
      unwrap(await api.DELETE('/settings/{key}', { params: { path: { key } } })),
    onSuccess: (settings) => {
      void refreshAfterSettings(queryClient, settings)
    },
  })
}

/**
 * Sends a short test of the run email to the saved list now (PLAN-V37 T4-1, choice 23), so the
 * Platform admin knows it arrives. At most once a minute: the server's 429 says when to try again.
 */
export function useSendRunEmailTest() {
  return useMutation<RunEmailTestOut, ApiProblem, undefined>({
    mutationFn: async () => unwrap(await api.POST('/settings/run-email/test')),
  })
}
