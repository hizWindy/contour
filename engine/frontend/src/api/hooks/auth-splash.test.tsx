/**
 * The splash plays after a sign-in and after a sign-out (pwa/splash/, Al-khair, 10 Dec 2026),
 * just before the page changes, so the Navy covers the change. Made-up names only; a fake server.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import { playSplash } from '@/pwa/splash'
import { SAMPLE_USER, stubAuthBackend } from '@/test/fake-auth'
import { createTestQueryClient } from '@/test/render'
import { useLogin, useLogout, type SignIn } from './auth'

vi.mock('@/pwa/splash', () => ({ playSplash: vi.fn() }))

const BODY = { login: 'jsample', password: 'a long phrase of words', keep_signed_in: false }

function wrapperFor(client: ReturnType<typeof createTestQueryClient>) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

/** Who the page thought was signed in each time the splash was asked to play. */
function watchSplash(client: ReturnType<typeof createTestQueryClient>): (string | undefined)[] {
  const seen: (string | undefined)[] = []
  vi.mocked(playSplash).mockImplementation(() => {
    seen.push(client.getQueryData<SignIn>(queryKeys.auth.me())?.state)
  })
  return seen
}

beforeEach(() => {
  vi.mocked(playSplash).mockReset()
})

describe('the splash around signing in and out', () => {
  it('plays after a sign-in, before the page moves on to the first page', async () => {
    stubAuthBackend({
      me: Response.json({ auth_required: true, user: null, session: null }),
      login: Response.json({ user: SAMPLE_USER, session: { id: 'session-1', current: true } }),
    })
    const client = createTestQueryClient()
    const before: SignIn = { state: 'signed_out', reason: 'signed_out', detail: null }
    client.setQueryData(queryKeys.auth.me(), before)
    const seen = watchSplash(client)
    const { result } = renderHook(() => useLogin(), { wrapper: wrapperFor(client) })
    await act(async () => {
      await result.current.mutateAsync(BODY)
    })
    expect(seen).toEqual(['signed_out'])
    expect(client.getQueryData<SignIn>(queryKeys.auth.me())?.state).toBe('signed_in')
  })

  it('does not play after a wrong password: the page stays as it is', async () => {
    stubAuthBackend({
      me: Response.json({ auth_required: true, user: null, session: null }),
      login: Response.json(
        { title: 'Wrong login or password', status: 401, code: 'bad_login' },
        { status: 401 },
      ),
    })
    const client = createTestQueryClient()
    const { result } = renderHook(() => useLogin(), { wrapper: wrapperFor(client) })
    await act(async () => {
      await result.current.mutateAsync(BODY).catch(() => undefined)
    })
    expect(playSplash).not.toHaveBeenCalled()
  })

  it('plays after a sign-out, before the page moves on to the sign-in page', async () => {
    stubAuthBackend({ me: () => new Promise<Response>(() => undefined) })
    const client = createTestQueryClient()
    const before: SignIn = {
      state: 'signed_in',
      user: { ...SAMPLE_USER, apps: [], features: [] },
    }
    client.setQueryData(queryKeys.auth.me(), before)
    const seen = watchSplash(client)
    const { result } = renderHook(() => useLogout(), { wrapper: wrapperFor(client) })
    await act(async () => {
      await result.current.mutateAsync(undefined)
    })
    expect(seen).toEqual(['signed_in'])
    expect(client.getQueryData<SignIn>(queryKeys.auth.me())?.state).toBe('signed_out')
  })
})
