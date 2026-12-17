/**
 * Ops as a module (PLAN-V35 T4-3 and T4-4): its place in the menu and on Home, who sees it, its
 * addresses, Ctrl+K's "Add a job", and its status line on Home. Made-up names only.
 */
import { screen, waitFor } from '@testing-library/react'
import { matchRoutes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { GROUPS, groupOf } from '@/apps/lead-finder/admin/settings-groups'
import { Command, CommandList } from '@/components/ui/command'
import { HOME_ORDER, MODULES, PHONE_ORDER } from '@/modules'
import { routes } from '@/router'
import { byBestMatch } from '@/shell/command-order'
import { visibleModules } from '@/shell/visible-modules'
import { SAMPLE_USER } from '@/test/fake-auth'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import OpsCommands from './commands'
import { opsServer } from './jobs/fake-server'
import { EASTWIND, SOUTHWIND } from './jobs/fixtures'
import { OPS } from './module'
import OpsSummary from './summary'

function person(role: 'staff' | 'viewer' | 'admin', features: string[]): SignIn {
  return {
    state: 'signed_in',
    user: { ...SAMPLE_USER, role, apps: ['ops'], features },
  }
}

const names = (signIn: SignIn): string[] => visibleModules(signIn).map((module) => module.name)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Ops in the menu', () => {
  it('comes right after the Lead Finder, and after Calendar on Home (choice 5)', () => {
    const menu = MODULES.map((module) => module.name)
    expect(menu.indexOf('Ops')).toBe(menu.indexOf('Lead Finder') + 1)
    const home = HOME_ORDER.map((module) => module.name)
    // Home's order (choice 5): ..., the Assistant, the Strategy meeting (PLAN-V38 choice 1),
    // Calendar, Ops, Finance.
    expect(home.indexOf('Ops')).toBe(home.indexOf('Calendar') + 1)
    expect(home.indexOf('Calendar')).toBe(home.indexOf('Strategy meeting') + 1)
    // The phone's bottom menu keeps its three.
    expect(PHONE_ORDER).not.toContain(OPS)
  })

  it('is one page, named Ops in the menu (never "Ops Dashboard")', () => {
    expect(OPS.pages.map((page) => [page.to, page.label, page.features])).toEqual([
      ['/ops/jobs', 'Ops', ['ops.jobs']],
    ])
    expect(JSON.stringify([OPS.name, OPS.description, OPS.pages])).not.toMatch(/dashboard/i)
  })

  it('shows only with the Ops tick, to a Viewer too', () => {
    expect(names(person('staff', ['companies.companies']))).not.toContain('Ops')
    expect(names(person('staff', ['ops.jobs']))).toContain('Ops')
    expect(names(person('viewer', ['ops.jobs']))).toContain('Ops')
    expect(names(person('admin', []))).toContain('Ops')
    expect(names({ state: 'off' })).toContain('Ops')
  })

  it('opens the Jobs list, and sends /ops on to it with what the address carried', async () => {
    expect(matchRoutes(routes, '/ops/jobs')?.at(-1)?.route.path).toBe('jobs')
    const index = matchRoutes(routes, '/ops')?.at(-1)?.route
    expect(index?.index).toBe(true)
    const loader = index?.loader
    if (typeof loader !== 'function') throw new Error('No loader')
    const answer = (await loader(
      { request: new Request('http://localhost/ops?late=true'), params: {}, context: {} } as never,
      undefined,
    )) as Response
    expect(answer.status).toBe(302)
    expect(answer.headers.get('Location')).toBe('/ops/jobs?late=true')
  })

  it.each(['jobs', 'handover', 'variations', 'fit-out', 'over budget'])(
    'is found in Ctrl+K by "%s"',
    (word) => {
      expect(byBestMatch(MODULES, { state: 'off' }, word)[0]?.name).toBe('Ops')
    },
  )
})

describe('"Add a job" in Ctrl+K', () => {
  function renderCommands(signIn: SignIn) {
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), signIn)
    const go = vi.fn()
    const result = renderWithProviders(
      <Command>
        <CommandList>
          <OpsCommands go={go} run={vi.fn()} />
        </CommandList>
      </Command>,
      { queryClient },
    )
    return { ...result, go }
  }

  it('opens the Jobs page with the form open', async () => {
    const { user, go } = renderCommands(person('staff', ['ops.jobs']))
    await user.click(screen.getByRole('option', { name: 'Add a job' }))
    expect(go).toHaveBeenCalledWith('/ops/jobs?add=1')
  })

  it('is not there for a Viewer, or without the Ops tick', () => {
    renderCommands(person('viewer', ['ops.jobs']))
    expect(screen.queryByRole('option', { name: 'Add a job' })).toBeNull()
    renderCommands(person('staff', ['companies.companies']))
    expect(screen.queryByRole('option', { name: 'Add a job' })).toBeNull()
  })
})

describe("Ops' status line on Home", () => {
  function renderLine(signIn: SignIn = { state: 'off' }) {
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), signIn)
    return renderWithProviders(<OpsSummary />, { queryClient })
  }

  it('says the most pressing thing first: a late job', async () => {
    opsServer()
    renderLine()
    const strong = await screen.findByText('1 job')
    expect(strong.tagName).toBe('STRONG')
    expect(strong.parentElement).toHaveTextContent('1 job is late')
  })

  it('then handovers due this week, then "Nothing new"', async () => {
    const server = opsServer()
    server.jobs = server.jobs.filter((job) => !job.late)
    renderLine()
    expect((await screen.findByText('1 handover')).parentElement).toHaveTextContent(
      '1 handover is due this week',
    )
    opsServer({ jobs: [EASTWIND, SOUTHWIND] })
    renderLine()
    expect(await screen.findByText('Nothing new')).toBeInTheDocument()
  })

  it('asks nothing and shows nothing without the Ops tick', async () => {
    const server = opsServer({ signIn: 'no_tick' })
    renderLine(person('staff', ['companies.companies']))
    // Time for a request to have gone, if one were sent.
    await waitFor(() => {
      expect(document.querySelector('[data-slot="status-line"]')).toBeNull()
    })
    expect(server.sent).toHaveLength(0)
  })
})

describe("Ops' settings", () => {
  it('has its own group on Admin’s Settings, for its two numbers (T4-4)', () => {
    expect(groupOf('ops_won_deal_days')).toBe('ops')
    expect(groupOf('ops_variation_waiting_days')).toBe('ops')
    expect(GROUPS.find((group) => group.value === 'ops')?.label).toBe('Ops')
  })
})
