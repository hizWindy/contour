/**
 * The menu's list (PLAN-V33 T5-4): the side menu and the phone's Menu draw from one list, so a
 * page added to a project shows in both, in the same place, and a tick hides it in both. Here the
 * Assistant's Tasks page (PLAN-V33 T3-4) sits between Today and Meetings, and the Assistant gets
 * a made-up page behind the Deals tick. Made-up names only: Jo Sample, Northwind.
 */
import { screen, within } from '@testing-library/react'
import { Handshake } from 'lucide-react'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { Feature } from '@/auth/can'
import { SidebarProvider } from '@/components/ui/sidebar'
import { MODULES, PLANNED } from '@/modules'
import type * as Modules from '@/modules'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { AppSidebar } from './app-sidebar'
import { BottomMenu } from './bottom-menu'
import { menuList } from './menu-list'
import { ADMIN, HOME, type AppModule } from './nav'

vi.mock('@/modules', async (importOriginal) => {
  const real = await importOriginal<typeof Modules>()
  return {
    ...real,
    MODULES: real.MODULES.map((app): AppModule => {
      if (app.id !== 'assistant') return app
      return {
        ...app,
        pages: [
          ...app.pages,
          {
            to: '/assistant/northwind-board',
            label: 'Northwind board',
            icon: Handshake,
            features: ['companies.deals'],
          },
        ],
      }
    }),
  }
})

const TICKS: Feature[] = ['companies.companies', 'companies.call_logs', 'companies.meetings']

function signedInAs(role: 'platform_admin' | 'staff', features: readonly Feature[]): SignIn {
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
      features: [...features],
    },
    platformAdminName: 'Al Sample',
  }
}

/** The fake server: who is signed in. Everything else answers 404. */
function stubBackend(role: 'platform_admin' | 'staff', features: readonly Feature[]): void {
  const signIn = signedInAs(role, features)
  const me = {
    auth_required: true,
    user: signIn.state === 'signed_in' ? signIn.user : null,
    session: null,
    platform_admin_name: 'Al Sample',
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) =>
      Promise.resolve(
        new URL(request.url).pathname === '/api/v1/auth/me'
          ? Response.json(me)
          : Response.json({ title: 'Not found', status: 404 }, { status: 404 }),
      ),
    ),
  )
}

/** Both menus, as the frame draws them: the side menu, and the Menu at the bottom of a phone. */
function renderMenus() {
  return renderWithProviders(
    <SidebarProvider>
      <AppSidebar />
      <BottomMenu />
    </SidebarProvider>,
    { route: '/assistant/tasks' },
  )
}

const ASSISTANT_PAGES = [
  '/assistant',
  '/assistant/tasks',
  '/assistant/meetings',
  '/assistant/call-logs',
  '/assistant/weekly-report',
]

function hrefs(box: HTMLElement): string[] {
  return within(box)
    .getAllByRole('link')
    .map((link) => link.getAttribute('href') ?? '')
}

describe('a page added to a project', () => {
  it('shows in the side menu, in its place', async () => {
    asLaptop()
    stubBackend('staff', TICKS)
    renderMenus()
    const menu = await screen.findByRole('navigation', { name: 'Main menu' })
    const assistant = await within(menu).findByRole('group', { name: 'Assistant' })
    expect(hrefs(assistant)).toEqual(ASSISTANT_PAGES)
    expect(within(menu).queryByRole('link', { name: 'Northwind board' })).toBeNull()
  })

  it('shows in the phone’s Menu too, in the same place', async () => {
    asPhone()
    stubBackend('staff', TICKS)
    const { user } = renderMenus()
    await user.click(await screen.findByRole('button', { name: 'Menu' }))
    const sheet = await screen.findByRole('dialog', { name: 'Menu' })
    const assistant = await within(sheet).findByRole('group', { name: 'Assistant' })
    expect(hrefs(assistant)).toEqual(ASSISTANT_PAGES)
    expect(within(sheet).getByRole('link', { name: 'Tasks' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(sheet).queryByRole('link', { name: 'Northwind board' })).toBeNull()
  })
})

describe('menuList', () => {
  it('reads Home, the one-page projects, each project with its pages, then Admin', () => {
    const { rows, groups, planned, admin } = menuList(
      signedInAs('platform_admin', ['companies.companies', 'companies.call_logs']),
    )
    // Calendar has one page (PLAN-V35 T6-9), so it is the last of the plain links.
    expect(rows.map(({ item }) => item.to)).toEqual([
      '/',
      '/reporting',
      '/companies',
      '/research',
      '/deals',
      '/calendar',
      '/ops/jobs',
    ])
    expect(rows[0]).toEqual({ item: HOME, app: null })
    expect(rows[1]?.app?.id).toBe('dashboards')
    // The Strategy meeting has four pages, so it is a group, right after the Assistant (PLAN-V38
    // choice 1), Key projects first.
    expect(groups.map(({ app }) => app.id)).toEqual([
      'assistant',
      'strategy-meeting',
      'lead-finder',
      'finance',
    ])
    expect(groups[0]?.pages.map((page) => page.to)).toEqual([
      ...ASSISTANT_PAGES,
      '/assistant/northwind-board',
    ])
    expect(groups[1]?.pages.map((page) => page.label)).toEqual([
      'Key projects',
      'Status updates',
      'Actions',
      'Minutes',
    ])
    expect(planned.map((page) => page.to)).toEqual(PLANNED.map((project) => project.to))
    expect(planned[0]?.label).toBe(PLANNED[0]?.name)
    expect(admin).toBe(ADMIN)
  })

  it('leaves out the pages and projects without their tick, and Admin for anyone but the Platform admin', () => {
    const { rows, groups, admin } = menuList(signedInAs('staff', ['companies.call_logs']))
    expect(rows.map(({ item }) => item.to)).toEqual(['/'])
    expect(groups.map(({ app }) => app.id)).toEqual(['assistant'])
    expect(groups[0]?.pages.map((page) => page.to)).toEqual([
      '/assistant',
      '/assistant/tasks',
      '/assistant/call-logs',
      '/assistant/weekly-report',
    ])
    expect(admin).toBeNull()
  })

  it('puts a project that asks for it above Home', () => {
    const [reporting, companies] = MODULES
    if (!reporting || !companies) throw new Error('No projects')
    const { rows } = menuList(signedInAs('platform_admin', []), [
      reporting,
      { ...companies, aboveHome: true },
    ])
    expect(rows.map(({ item }) => item.to)).toEqual(['/companies', '/', '/reporting'])
  })

  it('offers only Home while nobody knows who this is', () => {
    const { rows, groups, admin } = menuList(undefined)
    expect(rows.map(({ item }) => item.to)).toEqual(['/'])
    expect(groups).toEqual([])
    expect(admin).toBeNull()
  })
})
