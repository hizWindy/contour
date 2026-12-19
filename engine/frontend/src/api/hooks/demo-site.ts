/**
 * Settings → Demo's own calls (PLAN-V39 T3-1, choices 10 to 12), for the Platform admin on the demo
 * site. Live has none of these routes (each answers 404 there), and nothing here is asked unless
 * the server says this is the demo.
 *
 * - `useDemoSite`: when the samples reset by themselves, as the server knows it.
 * - `useShowProject`: one project's switch. It saves at once, and the menu and the pages follow at
 *   once, with no reload.
 * - `useResetDemo`: "Reset now". Every page's data is read again when it is done.
 *
 * Not in the first visit: only Admin's Settings page loads this file.
 */
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DEMO_PROJECTS } from '@/auth/can'
import { api, type ApiProblem, forgetDemoReset, unwrap } from '../client'
import { queryKeys } from '../query'
import type { Schemas, SettingsOut } from '../types'
import type { SignIn } from './auth'

export type DemoSite = Schemas['DemoSite']
export type DemoReset = Schemas['DemoReset']

export const DEMO_SITE_KEY = ['demo-site'] as const

/** The start of each project's switch in the settings, like `demo_show_ops`. */
export const DEMO_SWITCH = 'demo_show_'

export function demoSiteQueryOptions() {
  return queryOptions({
    queryKey: DEMO_SITE_KEY,
    queryFn: async ({ signal }) => unwrap(await api.GET('/demo', { signal })),
  })
}

export function useDemoSite() {
  return useQuery(demoSiteQueryOptions())
}

/** The projects these settings hide, by id and in the menu's order: each switch that is off. */
export function hiddenIn(settings: SettingsOut): string[] {
  return DEMO_PROJECTS.map((project) => project.id).filter(
    (id) => settings.fields.find((field) => field.key === `${DEMO_SWITCH}${id}`)?.value === false,
  )
}

/** "Who is signed in", with these projects hidden. Signed out, or not known yet: as it was. */
function withHidden(me: SignIn | undefined, hidden: readonly string[]): SignIn | undefined {
  if (!me || me.state === 'signed_out') return me
  const { hiddenProjects: _was, ...rest } = me
  return hidden.length > 0 ? { ...rest, hiddenProjects: hidden } : rest
}

/**
 * Shows or hides one project of the demo (its switch, `PATCH /settings`). The server's answer
 * holds from its next request, so:
 *
 * 1. "who is signed in" takes the new list at once, and the menu, Home and every page follow with
 *    no reload;
 * 2. then every read is asked again: who is signed in (its open pages change too), the health
 *    answer and the lists other pages show.
 */
export function useShowProject() {
  const queryClient = useQueryClient()
  return useMutation<SettingsOut, ApiProblem, { setting: string; shown: boolean }>({
    mutationFn: async ({ setting, shown }) =>
      unwrap(await api.PATCH('/settings', { body: { values: { [setting]: shown } } })),
    onSuccess: (settings) => {
      queryClient.setQueryData(queryKeys.settings.all, settings)
      queryClient.setQueryData<SignIn>(queryKeys.auth.me(), (me) =>
        withHidden(me, hiddenIn(settings)),
      )
      void queryClient.invalidateQueries()
    },
  })
}

/**
 * "Reset now": every sample goes back to how it started. It answers when the reset is done, which
 * takes a few seconds (the client gives it two minutes, `LONG_CALLS`). Then every page's data is
 * read again, after a reset that couldn't finish too: some samples may be missing, so what is on
 * screen may be old. A 503 `demo_reset_failed` has the server's own words, and it can be pressed
 * again. Its answer also ends this tab's own wait for the reset (`forgetDemoReset`).
 */
export function useResetDemo() {
  const queryClient = useQueryClient()
  return useMutation<DemoReset, ApiProblem, undefined>({
    mutationFn: async () => unwrap(await api.POST('/demo/reset')),
    onSettled: () => {
      forgetDemoReset()
      void queryClient.invalidateQueries()
    },
  })
}
