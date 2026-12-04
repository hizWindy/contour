/**
 * Deals as a project of the website (PLAN-V29 T5-5, choices 1 and 2): one page in the menu, right
 * after Research ("Decided in chat", 5), for those with the Deals tick only (a Platform admin
 * ticks it person by person). A Viewer with the tick may look. Made-up names only.
 */
import { matchRoutes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { MODULES } from '@/modules'
import { routes } from '@/router'
import { visibleModules } from '@/shell/visible-modules'
import { SAMPLE_USER } from '@/test/fake-auth'
import { DEALS_MODULE } from './module'

function person(role: 'staff' | 'viewer' | 'admin', features: string[]): SignIn {
  return {
    state: 'signed_in',
    user: { ...SAMPLE_USER, role, apps: ['companies'], features },
  }
}

const names = (signIn: SignIn): string[] => visibleModules(signIn).map((module) => module.name)

describe('Deals in the menu', () => {
  it('is one page, a plain link right after Research', () => {
    // Reporting is the first project, right after Home (PLAN-V31 choice 24), then Companies and
    // Research.
    expect(MODULES.map((module) => module.name).slice(0, 4)).toEqual([
      'Reporting',
      'Companies',
      'Research',
      'Deals',
    ])
    expect(MODULES.indexOf(DEALS_MODULE)).toBe(3)
    expect(DEALS_MODULE.pages.map((page) => [page.to, page.label, page.features])).toEqual([
      ['/deals', 'Deals', ['companies.deals']],
    ])
  })

  it('shows only with the Deals tick: no role has it by itself, an Admin has every tick', () => {
    expect(names(person('staff', ['companies.companies']))).not.toContain('Deals')
    expect(names(person('staff', ['companies.companies', 'companies.deals']))).toContain('Deals')
    expect(names(person('viewer', ['companies.deals']))).toContain('Deals')
    expect(names(person('admin', []))).toContain('Deals')
    expect(names({ state: 'off' })).toContain('Deals')
  })

  it("opens the list and a deal's own page", () => {
    expect(matchRoutes(routes, '/deals')?.at(-1)?.route.index).toBe(true)
    expect(matchRoutes(routes, '/deals/501')?.at(-1)?.route.path).toBe(':dealId')
  })
})
