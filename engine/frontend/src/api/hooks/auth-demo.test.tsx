/**
 * "This is the demo site", from sign-in (PLAN-V39 choice 16): who-am-I's `demo` and the sign-in
 * answer's go into "who is signed in" as `demo`, only when the server says so, so on live every
 * answer reads as it did. The projects the demo hides (choices 10 and 11) travel the same way, as
 * `hiddenProjects`. Made-up names only; a fake server.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { queryKeys } from '@/api/query'
import { SAMPLE_USER, signedOut, stubAuthBackend } from '@/test/fake-auth'
import { createTestQueryClient } from '@/test/render'
import { meQueryOptions, useChangePassword, useLogin, useWelcome, type SignIn } from './auth'
import { useIsDemo } from './demo'

const SESSION = { id: 'session-1', current: true }
const BODY = { login: 'jsample', password: 'a long phrase of words', keep_signed_in: false }

function wrapperFor(client: ReturnType<typeof createTestQueryClient>) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

/** Who-am-I's answer, read as the app reads it. */
async function whoAmI(extra: Record<string, unknown>, signIn = true): Promise<SignIn> {
  stubAuthBackend({
    me: Response.json({
      auth_required: signIn,
      user: signIn ? SAMPLE_USER : null,
      session: signIn ? SESSION : null,
      ...extra,
    }),
  })
  return createTestQueryClient().fetchQuery(meQueryOptions())
}

describe('the demo site, from who-am-I', () => {
  it('is kept when the server says so', async () => {
    expect(await whoAmI({ demo: true })).toMatchObject({ state: 'signed_in', demo: true })
  })

  it('is left out on live, and with an older backend that says nothing', async () => {
    for (const extra of [{ demo: false }, {}]) {
      const me = await whoAmI(extra)
      expect(me.state).toBe('signed_in')
      expect(me).not.toHaveProperty('demo')
    }
  })

  it('is kept with sign-in off too, and left out there on live', async () => {
    expect(await whoAmI({ demo: true }, false)).toEqual({ state: 'off', demo: true })
    expect(await whoAmI({ demo: false }, false)).toEqual({ state: 'off' })
  })
})

describe('the demo site, right after signing in', () => {
  it('is known at once from the sign-in answer, and left out on live', async () => {
    for (const demo of [true, false, undefined]) {
      stubAuthBackend({
        me: signedOut(),
        login: Response.json({
          user: SAMPLE_USER,
          session: SESSION,
          ...(demo === undefined ? {} : { demo }),
        }),
      })
      const client = createTestQueryClient()
      const { result } = renderHook(() => useLogin(), { wrapper: wrapperFor(client) })
      await act(async () => {
        await result.current.mutateAsync(BODY)
      })
      const me = client.getQueryData<SignIn>(queryKeys.auth.me())
      expect(me?.state).toBe('signed_in')
      if (demo === true) expect(me).toMatchObject({ demo: true })
      else expect(me).not.toHaveProperty('demo')
    }
  })

  it('is known at once from an invite link too', async () => {
    stubAuthBackend({
      me: signedOut(),
      other: (url) =>
        url.pathname.endsWith('/auth/welcome')
          ? Response.json({ user: SAMPLE_USER, session: SESSION, demo: true })
          : undefined,
    })
    const client = createTestQueryClient()
    const { result } = renderHook(() => useWelcome(), { wrapper: wrapperFor(client) })
    await act(async () => {
      await result.current.mutateAsync({
        code: 'sample-code',
        password: 'a long phrase of words',
        keep_signed_in: false,
      })
    })
    expect(client.getQueryData<SignIn>(queryKeys.auth.me())).toMatchObject({ demo: true })
  })
})

describe('the demo site, after a password change', () => {
  it('stays as it was, so the band never blinks', async () => {
    // Who-am-I is asked again after the change. It never answers here, so what shows is what the
    // change itself kept.
    stubAuthBackend({
      me: () => new Promise<Response>(() => undefined),
      other: (url) =>
        url.pathname.endsWith('/auth/password') ? new Response(null, { status: 204 }) : undefined,
    })
    const client = createTestQueryClient()
    const before: SignIn = {
      state: 'signed_in',
      user: { ...SAMPLE_USER, apps: [], features: [] },
      firstSignIn: true,
      demo: true,
    }
    client.setQueryData(queryKeys.auth.me(), before)
    const { result } = renderHook(() => useChangePassword(), { wrapper: wrapperFor(client) })
    await act(async () => {
      await result.current.mutateAsync({
        current: 'the old phrase of words',
        new: 'a new phrase of words',
      })
    })
    const after = client.getQueryData<SignIn>(queryKeys.auth.me())
    expect(after).toMatchObject({ state: 'signed_in', demo: true })
    expect(after).not.toHaveProperty('firstSignIn')
  })
})

describe('the projects the demo hides, from sign-in (PLAN-V39 choices 10 and 11)', () => {
  const HIDDEN = ['ops', 'finance']

  it('are kept from who-am-I, in the server’s order', async () => {
    expect(await whoAmI({ demo: true, hidden_projects: HIDDEN })).toMatchObject({
      state: 'signed_in',
      demo: true,
      hiddenProjects: HIDDEN,
    })
    expect(await whoAmI({ demo: true, hidden_projects: HIDDEN }, false)).toEqual({
      state: 'off',
      demo: true,
      hiddenProjects: HIDDEN,
    })
  })

  it('are left out when nothing is hidden, as on live', async () => {
    for (const extra of [{ hidden_projects: [] }, { demo: false, hidden_projects: [] }, {}]) {
      expect(await whoAmI(extra)).not.toHaveProperty('hiddenProjects')
      expect(await whoAmI(extra, false)).not.toHaveProperty('hiddenProjects')
    }
  })

  it('are known at once from the sign-in answer and from an invite link', async () => {
    stubAuthBackend({
      me: signedOut(),
      login: Response.json({
        user: SAMPLE_USER,
        session: SESSION,
        demo: true,
        hidden_projects: HIDDEN,
      }),
      other: (url) =>
        url.pathname.endsWith('/auth/welcome')
          ? Response.json({
              user: SAMPLE_USER,
              session: SESSION,
              demo: true,
              hidden_projects: ['calendar'],
            })
          : undefined,
    })
    const client = createTestQueryClient()
    const login = renderHook(() => useLogin(), { wrapper: wrapperFor(client) })
    await act(async () => {
      await login.result.current.mutateAsync(BODY)
    })
    expect(client.getQueryData<SignIn>(queryKeys.auth.me())).toMatchObject({
      hiddenProjects: HIDDEN,
    })

    const welcome = renderHook(() => useWelcome(), { wrapper: wrapperFor(client) })
    await act(async () => {
      await welcome.result.current.mutateAsync({
        code: 'sample-code',
        password: 'a long phrase of words',
        keep_signed_in: false,
      })
    })
    expect(client.getQueryData<SignIn>(queryKeys.auth.me())).toMatchObject({
      hiddenProjects: ['calendar'],
    })
  })

  it('stay as they were after a password change, so no tab comes back for a moment', async () => {
    stubAuthBackend({
      me: () => new Promise<Response>(() => undefined),
      other: (url) =>
        url.pathname.endsWith('/auth/password') ? new Response(null, { status: 204 }) : undefined,
    })
    const client = createTestQueryClient()
    const before: SignIn = {
      state: 'signed_in',
      user: { ...SAMPLE_USER, apps: [], features: [] },
      demo: true,
      hiddenProjects: HIDDEN,
    }
    client.setQueryData(queryKeys.auth.me(), before)
    const { result } = renderHook(() => useChangePassword(), { wrapper: wrapperFor(client) })
    await act(async () => {
      await result.current.mutateAsync({
        current: 'the old phrase of words',
        new: 'a new phrase of words',
      })
    })
    expect(client.getQueryData<SignIn>(queryKeys.auth.me())).toMatchObject({
      hiddenProjects: HIDDEN,
    })
  })
})

describe('"is this the demo site"', () => {
  function ask(me: Response, health?: { demo?: boolean }) {
    const backend = stubAuthBackend({
      me,
      other: (url) =>
        url.pathname.endsWith('/health') && health
          ? Response.json({ status: 'ok', database: 'ok', pgvector: 'ok', apps: [], ...health })
          : undefined,
    })
    const client = createTestQueryClient()
    const { result } = renderHook(() => useIsDemo(), { wrapper: wrapperFor(client) })
    return { backend, client, result }
  }

  it('is no until who-am-I has answered', () => {
    const { result } = ask(new Response(null, { status: 500 }))
    expect(result.current).toBe(false)
  })

  it('follows who-am-I for someone signed in, and never asks the health answer', async () => {
    const { backend, client, result } = ask(
      Response.json({ auth_required: true, user: SAMPLE_USER, session: SESSION, demo: true }),
      { demo: false },
    )
    await waitFor(() => {
      expect(result.current).toBe(true)
    })
    expect(client.getQueryData<SignIn>(queryKeys.auth.me())).toMatchObject({ demo: true })
    expect(backend.calls.some((call) => call.path === '/health')).toBe(false)
  })

  it('follows the health answer while nobody is signed in', async () => {
    const demo = ask(signedOut(), { demo: true })
    await waitFor(() => {
      expect(demo.result.current).toBe(true)
    })
    const live = ask(signedOut(), { demo: false })
    await waitFor(() => {
      expect(live.backend.calls.some((call) => call.path === '/health')).toBe(true)
    })
    expect(live.result.current).toBe(false)
  })

  it('is no when the health answer fails', async () => {
    const { backend, result } = ask(signedOut())
    await waitFor(() => {
      expect(backend.calls.some((call) => call.path === '/health')).toBe(true)
    })
    expect(result.current).toBe(false)
  })
})
