/**
 * Where "Connect Outlook calendar" may send the browser (PLAN-V35 T6-2, and PLAN-V39 T4-3 for the
 * demo site): Microsoft's sign-in page on live, and on the demo only this site's own return
 * address, so the browser never leaves the demo. A fake server.
 */
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { SAMPLE_USER } from '@/test/fake-auth'
import { createTestQueryClient } from '@/test/render'
import {
  connectingDone,
  connectOutlook,
  demoReturnAddress,
  microsoftAddress,
  outside,
} from './use-connect'
import { BAD_ADDRESS_TITLE } from './words'

const MICROSOFT = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=sample'
const DEMO_RETURN = '/api/v1/calendar/connect/return?code=demo-sample&state=sample-state'

const USER = { ...SAMPLE_USER, apps: [], features: [] }
const LIVE: SignIn = { state: 'signed_in', user: USER }
const DEMO: SignIn = { state: 'signed_in', user: USER, demo: true }

/** Presses Connect as `me`, with the server answering `address`. Gives where the browser went. */
async function connectAs(me: SignIn | undefined, address: string) {
  const go = vi.spyOn(outside, 'go').mockImplementation(() => undefined)
  const errors = vi.spyOn(toast, 'error')
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({ address }))),
  )
  const client = createTestQueryClient()
  if (me) client.setQueryData(queryKeys.auth.me(), me)
  const left = await connectOutlook(client)
  return { left, go, errors }
}

beforeEach(() => {
  connectingDone()
})

afterEach(() => {
  connectingDone()
  toast.dismiss()
  vi.restoreAllMocks()
})

describe('the demo site’s own return address', () => {
  it('is a path on this site with its search, and nothing else', () => {
    expect(demoReturnAddress(DEMO_RETURN)).toBe(DEMO_RETURN)
    expect(demoReturnAddress(`${DEMO_RETURN}#part`)).toBe(DEMO_RETURN)
    for (const bad of [
      '/api/v1/calendar/connect/return',
      '/api/v1/calendar/connect/returns?code=x',
      '/api/v1/calendar/connect/return/../../people?code=x',
      '/api/v1/calendar/connect/start?code=x',
      '//example.com/api/v1/calendar/connect/return?code=x',
      'https://example.com/api/v1/calendar/connect/return?code=x',
      `${window.location.origin}/api/v1/calendar/connect/return?code=x`,
      '/api/v1/calendar/connect/return?code=x\\@example.com',
      '/api/v1/calendar/connect/return?code=x y',
      ' /api/v1/calendar/connect/return?code=x',
      'javascript:alert(1)',
      '',
      null,
      42,
    ]) {
      expect(demoReturnAddress(bad), String(bad)).toBeNull()
    }
    expect(demoReturnAddress(`${DEMO_RETURN}&pad=${'x'.repeat(4000)}`)).toBeNull()
  })

  it('is never Microsoft’s address, and Microsoft’s is never it', () => {
    expect(microsoftAddress(DEMO_RETURN)).toBeNull()
    expect(demoReturnAddress(MICROSOFT)).toBeNull()
  })
})

describe('Connect Outlook calendar', () => {
  it('on the demo site, opens the site’s own return address and never leaves the site', async () => {
    const { left, go, errors } = await connectAs(DEMO, DEMO_RETURN)
    expect(left).toBe(true)
    expect(go).toHaveBeenCalledExactlyOnceWith(DEMO_RETURN)
    expect(errors).not.toHaveBeenCalled()
  })

  it('on the demo site with sign-in off, the same', async () => {
    const { go } = await connectAs({ state: 'off', demo: true }, DEMO_RETURN)
    expect(go).toHaveBeenCalledExactlyOnceWith(DEMO_RETURN)
  })

  it('on live, refuses an on-site address as before', async () => {
    for (const me of [LIVE, { state: 'off' } as const, undefined]) {
      const { left, go, errors } = await connectAs(me, DEMO_RETURN)
      expect(left).toBe(false)
      expect(go).not.toHaveBeenCalled()
      expect(errors).toHaveBeenCalledWith(BAD_ADDRESS_TITLE, expect.anything())
      vi.restoreAllMocks()
      connectingDone()
    }
  })

  it('on live, opens Microsoft’s address as before', async () => {
    const { left, go } = await connectAs(LIVE, MICROSOFT)
    expect(left).toBe(true)
    expect(go).toHaveBeenCalledExactlyOnceWith(MICROSOFT)
  })

  it('on the demo site, still refuses any other address', async () => {
    for (const address of [
      'https://example.com/sign-in',
      '/calendar?connected=1',
      '/api/v1/people',
    ]) {
      const { left, go, errors } = await connectAs(DEMO, address)
      expect(left).toBe(false)
      expect(go).not.toHaveBeenCalled()
      expect(errors).toHaveBeenCalledWith(BAD_ADDRESS_TITLE, expect.anything())
      vi.restoreAllMocks()
      connectingDone()
    }
  })
})
