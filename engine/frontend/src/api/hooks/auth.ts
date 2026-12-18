/**
 * Who is signed in, signing in and signing out (PLAN-V6 C2, C3). The contract is the backend's
 * `/auth/*` routes (B3):
 *
 * - `GET /auth/me`: `auth_required: false` means sign-in is off on this backend (the laptop's
 *   default), so there is no sign-in page and no "Sign out". With sign-in on, no session is a 401
 *   `auth_required`, whose `reason` says why a session ended (`idle`, `expired`, `ended`).
 * - `POST /auth/login` sets the session cookie. A wrong login or password is a 401
 *   `invalid_credentials`; too many tries is a 429 `too_many_attempts`. Both may say how long to
 *   wait (`retry_after_seconds`).
 * - `POST /auth/logout` ends this browser's session.
 * - `POST /auth/welcome/check` and `POST /auth/welcome` (PLAN-V37 T1-1): the Welcome page asks who
 *   an invite link is for, then sets their own password and signs them in, as sign-in does.
 *
 * `useMe` turns the answer into one of three states, so the app never has to read a 401 itself.
 */
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { playSplash } from '@/pwa/splash'
import { api, isApiProblem, isSignInNeeded, unwrap, type ApiProblem } from '../client'
import { queryKeys, retryDelay, shouldRetry } from '../query'
import type { Schemas } from '../types'

export type SignedInUser = Schemas['UserOut']

export type SignIn =
  /** Sign-in is off on this backend: everyone may use it, and there is nothing to sign out of. */
  | { state: 'off'; liveVoice?: boolean; demo?: boolean; hiddenProjects?: readonly string[] }
  | {
      state: 'signed_in'
      user: SignedInUser
      platformAdminName?: string | null
      firstSignIn?: boolean
      /**
       * Live voice may start for me now (PLAN-V28: `MeOut.live_voice`, and `LoginOut.live_voice`
       * just after signing in). Left out: off, so the free mic.
       */
      liveVoice?: boolean
      /**
       * The projects with a page that needs no tick, by the backend's names, of the projects this
       * backend runs (PLAN-V35 choice 4: `MeOut.open_apps`, and `LoginOut.open_apps` just after
       * signing in). A page marked `NavItem.open` shows only when its project is named here, so a
       * project this backend doesn't run never offers a page that would answer 404. Left out: none.
       */
      openApps?: readonly string[]
      /**
       * True on the demo site (PLAN-V39 choice 16: `MeOut.demo`, and `LoginOut.demo` just after
       * signing in): made-up data, and nothing reaches HubSpot, email or Claude. One website build
       * serves live and the demo, and reads only this. Left out: live.
       */
      demo?: boolean
      /**
       * The projects of the menu the demo site hides now, by the server's ids, like "ops" (PLAN-V39
       * choice 10: `MeOut.hidden_projects`, and `LoginOut.hidden_projects` just after signing in).
       * A hidden project is gone for every role, the Platform admin too: `isHiddenProject` and
       * `isHiddenPath` in `auth/can.ts` are the one rule. Left out: nothing is hidden, as on live.
       */
      hiddenProjects?: readonly string[]
    }
  /** No session. `reason` and `detail` say why one ended, when one did. */
  | { state: 'signed_out'; reason: string | null; detail: string | null }

/** Live voice may start for this person now (PLAN-V28 T2-3). Not known: no. */
export function liveVoiceOf(signIn: SignIn | undefined): boolean {
  return signIn?.state === 'off' || signIn?.state === 'signed_in'
    ? signIn.liveVoice === true
    : false
}

/** The state for a 401 `auth_required` from any route. */
export function signedOutBy(problem: ApiProblem): SignIn {
  return { state: 'signed_out', reason: problem.reason, detail: problem.detail }
}

/**
 * The projects the demo site hides, as "who is signed in" keeps them: only when the server names
 * one, so on live (and with every switch on) the answer reads as it always has.
 */
function hiddenFrom(projects: readonly string[] | null | undefined): {
  hiddenProjects?: readonly string[]
} {
  return projects && projects.length > 0 ? { hiddenProjects: projects } : {}
}

/**
 * Who is signed in. A 401 is an answer, not a failure (`signed_out`). A network error, a time
 * limit or a 5xx is retried like any read (PLAN-V15 T2-2): one failed answer during a deploy used
 * to leave the app with no account menu until a reload. It is also asked again when the connection
 * comes back (`connection.ts` runs the failed reads again).
 *
 * A failed answer is not asked again when another part mounts (`retryOnMount: false`): the
 * sign-in guard and the account menu both read it, and asking again would hide the page, show it,
 * and ask again, forever.
 */
export function meQueryOptions() {
  return queryOptions<SignIn, ApiProblem>({
    queryKey: queryKeys.auth.me(),
    queryFn: async ({ signal }) => {
      try {
        const me = unwrap(await api.GET('/auth/me', { signal }))
        // Live voice (PLAN-V28): kept only when it is on, so every other answer reads as before.
        const live = me.live_voice === true ? { liveVoice: true } : {}
        // The projects with an open page: kept only when there is one, for the same reason.
        const open = me.open_apps && me.open_apps.length > 0 ? { openApps: me.open_apps } : {}
        // The demo site (PLAN-V39 choice 16): kept only when the server says so, as the two above.
        const demo = me.demo === true ? { demo: true } : {}
        const hidden = hiddenFrom(me.hidden_projects)
        if (!me.auth_required) return { state: 'off', ...live, ...demo, ...hidden }
        return me.user
          ? {
              state: 'signed_in',
              user: me.user,
              ...(me.platform_admin_name ? { platformAdminName: me.platform_admin_name } : {}),
              ...(me.first_sign_in ? { firstSignIn: me.first_sign_in } : {}),
              ...live,
              ...open,
              ...demo,
              ...hidden,
            }
          : { state: 'signed_out', reason: null, detail: null }
      } catch (error) {
        if (isSignInNeeded(error)) return signedOutBy(error)
        // A backend with no sign-in routes at all (before PLAN-V6) has no sign-in.
        if (isApiProblem(error) && error.status === 404) return { state: 'off' }
        throw error
      }
    },
    retry: shouldRetry,
    retryDelay,
    retryOnMount: false,
    staleTime: 60_000,
  })
}

export function useMe() {
  return useQuery(meQueryOptions())
}

export interface LoginBody {
  login: string
  password: string
  keep_signed_in: boolean
}

/**
 * Starts afresh after a sign-in or a sign-out: every saved answer was for someone else (or for
 * no one), so nothing of it is kept. Only "who is signed in" is set straight away.
 */
function startOver(queryClient: QueryClient, signIn: SignIn): void {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'auth' })
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
}

/** What a page keeps for a person outside the query cache, forgotten when they sign out. */
const signOutSteps = new Set<(userId: string) => void>()

/**
 * Runs `step` with the person's id when they sign out of this browser ("Sign out"). A page's own
 * code adds its step when it loads, like the call note drafts (PLAN-V17 T3-8). Returns a function
 * that takes the step away again.
 */
export function onSignOut(step: (userId: string) => void): () => void {
  signOutSteps.add(step)
  return () => {
    signOutSteps.delete(step)
  }
}

function runSignOutSteps(userId: string): void {
  for (const step of signOutSteps) {
    try {
      step(userId)
    } catch {
      // A step that fails never stops the sign-out.
    }
  }
}

/**
 * Signs in (`POST /auth/login`). The cookie is set by the answer; the page never sees it. The
 * answer says whether live voice may start (PLAN-V28, `LoginOut.live_voice`, as who-am-I does), so
 * the first V after signing in knows it at once, and which projects have an open page
 * (`LoginOut.open_apps`), so the first menu after signing in is right.
 */
export function useLogin() {
  const queryClient = useQueryClient()
  return useMutation<SignedInUser, ApiProblem, LoginBody>({
    mutationFn: async (body) => {
      const answer = unwrap(await api.POST('/auth/login', { body }))
      // The splash covers the move from the sign-in page to the first page (pwa/splash/).
      playSplash()
      startOver(queryClient, {
        state: 'signed_in',
        user: answer.user,
        ...(answer.platform_admin_name ? { platformAdminName: answer.platform_admin_name } : {}),
        ...(answer.first_sign_in ? { firstSignIn: answer.first_sign_in } : {}),
        ...(answer.live_voice === true ? { liveVoice: true } : {}),
        ...(answer.open_apps && answer.open_apps.length > 0 ? { openApps: answer.open_apps } : {}),
        ...(answer.demo === true ? { demo: true } : {}),
        ...hiddenFrom(answer.hidden_projects),
      })
      return answer.user
    },
  })
}

export type ChangePasswordBody = Schemas['ChangePasswordIn']

/**
 * Changes the signed-in person's password (`POST /auth/password`). The backend ends all other
 * sessions and clears any first-sign-in prompt.
 */
export function useChangePassword() {
  const queryClient = useQueryClient()
  return useMutation<undefined, ApiProblem, ChangePasswordBody>({
    mutationFn: async (body) => {
      unwrap(await api.POST('/auth/password', { body }))
      return undefined
    },
    onSuccess: () => {
      const current = queryClient.getQueryData<SignIn>(queryKeys.auth.me())
      if (current?.state === 'signed_in') {
        const next: SignIn = { state: 'signed_in', user: current.user }
        if (current.platformAdminName !== undefined) {
          next.platformAdminName = current.platformAdminName
        }
        // The projects with an open page don't depend on the person or the password.
        if (current.openApps !== undefined) {
          next.openApps = current.openApps
        }
        // Nor does which site this is (PLAN-V39): the Demo band stays while "me" is asked again.
        if (current.demo !== undefined) {
          next.demo = current.demo
        }
        if (current.hiddenProjects !== undefined) {
          next.hiddenProjects = current.hiddenProjects
        }
        queryClient.setQueryData(queryKeys.auth.me(), next)
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.auth.me() })
    },
  })
}

/**
 * Signs this browser out (`POST /auth/logout`). Whatever the answer, the page forgets the user,
 * and each `onSignOut` step runs for the person who pressed it.
 */
export function useLogout() {
  const queryClient = useQueryClient()
  return useMutation<undefined, ApiProblem, undefined, { userId: string | null }>({
    mutationFn: async () => {
      unwrap(await api.POST('/auth/logout'))
      return undefined
    },
    // Who is signing out, read as they press it, before anything changes "who is signed in".
    onMutate: () => {
      const signIn = queryClient.getQueryData<SignIn>(queryKeys.auth.me())
      return { userId: signIn?.state === 'signed_in' ? signIn.user.id : null }
    },
    onSettled: (_data, _error, _variables, started) => {
      if (started?.userId) runSignOutSteps(started.userId)
      // The splash covers the move to the sign-in page (pwa/splash/).
      playSplash()
      startOver(queryClient, { state: 'signed_out', reason: 'signed_out', detail: null })
    },
  })
}

export type WelcomeCheck = Schemas['WelcomeOut']
export type WelcomeBody = Schemas['WelcomeIn']

/**
 * Who an invite link is for (`POST /auth/welcome/check`, PLAN-V37 choice 5): their first name and
 * what they'll sign in with. It doesn't use the code. The code goes in the body only, and the key
 * holds no code. It sits under "auth", so signing in with the link keeps it while the page moves
 * on. A used, ended or unknown link (410) is an answer, never tried again.
 */
export function useWelcomeCheck(code: string) {
  return useQuery({
    queryKey: [...queryKeys.auth.all, 'welcome'] as const,
    queryFn: async ({ signal }) =>
      unwrap(await api.POST('/auth/welcome/check', { body: { code }, signal })),
    retry: shouldRetry,
    retryDelay,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

/**
 * Sets a new person's own password with their invite link, and signs them in (`POST
 * /auth/welcome`), as sign-in does: the cookie comes with the answer, and every saved answer
 * starts afresh.
 */
export function useWelcome() {
  const queryClient = useQueryClient()
  return useMutation<SignedInUser, ApiProblem, WelcomeBody>({
    mutationFn: async (body) => {
      const answer = unwrap(await api.POST('/auth/welcome', { body }))
      playSplash()
      startOver(queryClient, {
        state: 'signed_in',
        user: answer.user,
        ...(answer.platform_admin_name ? { platformAdminName: answer.platform_admin_name } : {}),
        ...(answer.live_voice === true ? { liveVoice: true } : {}),
        ...(answer.open_apps && answer.open_apps.length > 0 ? { openApps: answer.open_apps } : {}),
        ...(answer.demo === true ? { demo: true } : {}),
        ...hiddenFrom(answer.hidden_projects),
      })
      return answer.user
    },
  })
}
