/**
 * The projects with an open page, from sign-in (PLAN-V35 choice 4 and T1-5): who-am-I's
 * `open_apps` and the sign-in answer's go into "who is signed in" as `openApps`, so a page marked
 * open shows only when the backend names its project. Made-up names only; a fake server.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { queryKeys } from '@/api/query'
import { isOpenApp } from '@/auth/can'
import { SAMPLE_USER, stubAuthBackend } from '@/test/fake-auth'
import { createTestQueryClient } from '@/test/render'
import { meQueryOptions, useChangePassword, useLogin, type SignIn } from './auth'

const SESSION = { id: 'session-1', current: true }
const BODY = { login: 'jsample', password: 'a long phrase of words', keep_signed_in: false }

function wrapperFor(client: ReturnType<typeof createTestQueryClient>) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

/** Who-am-I's answer, read as the app reads it. */
async function whoAmI(openApps: readonly string[] | undefined): Promise<SignIn> {
  stubAuthBackend({
    me: Response.json({
      auth_required: true,
      user: SAMPLE_USER,
      session: SESSION,
      ...(openApps === undefined ? {} : { open_apps: openApps }),
    }),
  })
  return createTestQueryClient().fetchQuery(meQueryOptions())
}

describe('the projects with an open page, from who-am-I', () => {
  it('are kept as the backend names them', async () => {
    const me = await whoAmI(['finance'])
    expect(me).toMatchObject({ state: 'signed_in', openApps: ['finance'] })
    expect(isOpenApp(me, 'finance')).toBe(true)
    expect(isOpenApp(me, 'ops')).toBe(false)
  })

  it('are none when the list is empty, or left out (an older backend)', async () => {
    for (const openApps of [[], undefined]) {
      const me = await whoAmI(openApps)
      expect(me.state).toBe('signed_in')
      expect(me).not.toHaveProperty('openApps')
      expect(isOpenApp(me, 'finance')).toBe(false)
    }
  })

  it('are not read with sign-in off: every page shows there anyway', async () => {
    stubAuthBackend({
      me: Response.json({
        auth_required: false,
        user: null,
        session: null,
        open_apps: ['finance'],
      }),
    })
    const me = await createTestQueryClient().fetchQuery(meQueryOptions())
    expect(me).toEqual({ state: 'off' })
    expect(isOpenApp(me, 'finance')).toBe(false)
  })
})

describe('the projects with an open page, right after signing in', () => {
  function signIn(openApps: readonly string[] | undefined) {
    stubAuthBackend({
      me: Response.json({ auth_required: true, user: null, session: null }),
      login: Response.json({
        user: SAMPLE_USER,
        session: SESSION,
        ...(openApps === undefined ? {} : { open_apps: openApps }),
      }),
    })
    const client = createTestQueryClient()
    const { result } = renderHook(() => useLogin(), { wrapper: wrapperFor(client) })
    return { client, result }
  }

  it('are known at once, from the sign-in answer', async () => {
    const { client, result } = signIn(['finance'])
    await act(async () => {
      await result.current.mutateAsync(BODY)
    })
    const me = client.getQueryData<SignIn>(queryKeys.auth.me())
    expect(me).toMatchObject({ state: 'signed_in', openApps: ['finance'] })
  })

  it('are none when the answer has none', async () => {
    for (const openApps of [[], undefined]) {
      const { client, result } = signIn(openApps)
      await act(async () => {
        await result.current.mutateAsync(BODY)
      })
      expect(client.getQueryData<SignIn>(queryKeys.auth.me())).not.toHaveProperty('openApps')
    }
  })
})

describe('the projects with an open page, after a password change', () => {
  it('stay as they were: they do not depend on the person', async () => {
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
      openApps: ['finance'],
    }
    client.setQueryData(queryKeys.auth.me(), before)
    const { result } = renderHook(() => useChangePassword(), { wrapper: wrapperFor(client) })
    await act(async () => {
      await result.current.mutateAsync({
        current: 'a long phrase of words',
        new: 'another long phrase of words',
      })
    })
    const after = client.getQueryData<SignIn>(queryKeys.auth.me())
    expect(after).toMatchObject({ state: 'signed_in', openApps: ['finance'] })
    // The first-sign-in prompt is cleared, as before.
    expect(after).not.toHaveProperty('firstSignIn')
  })
})
