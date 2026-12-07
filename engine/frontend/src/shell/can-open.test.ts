/**
 * Whether a person may open a page by its address (PLAN-V35 T2-5): the menu's own rule, so a link
 * on a report shows only where it leads somewhere. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { Feature } from '@/auth/can'
import { canOpen, pageAt } from './can-open'

function signedIn(
  role: 'admin' | 'staff' | 'viewer',
  features: Feature[],
  openApps: string[] = ['finance'],
): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role,
      apps: [...new Set(features.map((feature) => feature.split('.')[0] ?? ''))],
      features,
    },
    ...(openApps.length > 0 ? { openApps } : {}),
  }
}

describe('pageAt', () => {
  it('finds the page an address belongs to, whatever its query or hash', () => {
    expect(pageAt('/finance/approve?status=sent&age=8%2B')?.page.label).toBe('Claims to approve')
    expect(pageAt('/finance/approve#top')?.page.label).toBe('Claims to approve')
    expect(pageAt('/finance/claims?claim=abc')?.page.label).toBe('My claims')
    expect(pageAt('/finance/approve')?.app).toBe('finance')
  })

  it('does not take a longer word for a page', () => {
    expect(pageAt('/finance/approved')).toBeNull()
    expect(pageAt('/somewhere/else')).toBeNull()
  })
})

describe('canOpen', () => {
  const LIST = '/finance/approve?status=sent&status=approved'

  it('follows the tick of the page the address leads to', () => {
    expect(canOpen(signedIn('staff', ['dashboards.claims']), LIST)).toBe(false)
    expect(canOpen(signedIn('staff', ['dashboards.claims', 'finance.approve']), LIST)).toBe(true)
    expect(canOpen(signedIn('viewer', ['finance.approve']), LIST)).toBe(true)
    expect(canOpen(signedIn('admin', []), LIST)).toBe(true)
  })

  it('lets anyone signed in open My claims, where the backend runs Finance', () => {
    expect(canOpen(signedIn('viewer', []), '/finance/claims?new=1')).toBe(true)
    expect(canOpen(signedIn('staff', [], []), '/finance/claims?new=1')).toBe(false)
  })

  it('opens nothing before it knows who is signed in, and everything where sign-in is off', () => {
    expect(canOpen(undefined, LIST)).toBe(false)
    expect(canOpen({ state: 'signed_out', reason: null, detail: null }, LIST)).toBe(false)
    expect(canOpen({ state: 'off' }, LIST)).toBe(true)
  })

  it('leaves an address no project lists to its own page', () => {
    expect(canOpen(signedIn('staff', []), '/leads/3f2b9c1d-0000-4000-8000-000000000000')).toBe(true)
  })
})
