/**
 * A project with a page that needs no tick, on the screens (PLAN-V35 T1-3, choice 4): the side
 * menu, Ctrl+K, Home and the addresses themselves. Two made-up projects join the real ones here:
 * "Northwind desk", with a page marked `open` and a page behind the Finance approver's tick, and
 * "Northwind vault", behind the Ops tick. The rule itself, in plain lists, is in
 * `open-pages.test.ts`. Made-up names only.
 *
 * Sign-in's `open_apps` names the desk's project ("finance") here, as a backend that runs it does.
 * The last tests leave it out, as a backend without the project does (PLAN-V35 T1-5).
 */
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Feature, Role } from '@/auth/can'
import type * as Modules from '@/modules'
import { routes } from '@/router'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import type { AppModule } from './nav'

vi.mock('@/modules', async (importOriginal) => {
  const real = await importOriginal<typeof Modules>()
  // Loaded here, and drawn with `createElement`: the file's own imports aren't ready yet while
  // this runs, and JSX would need one of them.
  const { createElement } = await import('react')
  const { ClipboardList, Inbox, Vault } = await import('lucide-react')
  const { FeatureGuard } = await import('@/auth/guard')
  const desk: AppModule = {
    id: 'northwind-desk',
    app: 'finance',
    name: 'Northwind desk',
    icon: Inbox,
    description: 'A made-up project with a page that needs no tick.',
    pages: [
      { to: '/northwind-desk', label: 'My Northwind notes', icon: Inbox, open: true },
      {
        to: '/northwind-desk/approvals',
        label: 'Northwind approvals',
        icon: ClipboardList,
        features: ['finance.approve'],
      },
    ],
    routes: [
      {
        path: 'northwind-desk',
        handle: { crumb: 'Northwind desk' },
        children: [
          // An open page wears no guard: being signed in is enough.
          { index: true, element: createElement('h1', null, 'My Northwind notes, open to all') },
          {
            path: 'approvals',
            element: createElement(FeatureGuard, {
              feature: 'finance.approve',
              page: 'Northwind approvals',
              children: createElement('h1', null, 'Northwind approvals, for approvers'),
            }),
          },
        ],
      },
    ],
  }
  const vault: AppModule = {
    id: 'northwind-vault',
    app: 'ops',
    name: 'Northwind vault',
    icon: Vault,
    description: 'A made-up project behind a tick.',
    pages: [
      { to: '/northwind-vault', label: 'Northwind vault', icon: Vault, features: ['ops.jobs'] },
    ],
    routes: [
      {
        path: 'northwind-vault',
        element: createElement(FeatureGuard, {
          feature: 'ops.jobs',
          page: 'Northwind vault',
          children: createElement('h1', null, 'The Northwind vault, for Ops'),
        }),
      },
    ],
  }
  return {
    ...real,
    MODULES: [...real.MODULES, desk, vault],
    HOME_ORDER: [...real.HOME_ORDER, desk, vault],
  }
})

const LAZY = 5000

/** What the backend says has an open page: the desk's project. */
const OPEN_APPS = ['finance']

function me(role: Role, features: readonly Feature[], openApps: readonly string[]) {
  return {
    auth_required: true,
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role,
      apps: [],
      features: [...features],
    },
    session: { id: 'sess-1', current: true },
    platform_admin_name: 'Al Sample',
    open_apps: [...openApps],
  }
}

/** The whole app at `path`, for this person. Everything but "who is signed in" answers 404. */
function renderAppAt(
  path: string,
  role: Role,
  features: readonly Feature[] = [],
  openApps: readonly string[] = OPEN_APPS,
) {
  asLaptop()
  mockApi({ '/api/v1/auth/me': me(role, features, openApps) })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
}

async function sideMenu(): Promise<HTMLElement> {
  return screen.findByRole('navigation', { name: 'Main menu' }, { timeout: LAZY })
}

describe('a Staff person with no ticks', () => {
  it('sees the project with an open page in the menu, with that page only, and no other project', async () => {
    renderAppAt('/northwind-desk', 'staff')
    const menu = await sideMenu()
    const desk = await within(menu).findByRole('group', { name: 'Northwind desk' })
    expect(
      within(desk)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/northwind-desk'])
    expect(within(menu).getByRole('link', { name: 'My Northwind notes' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(menu).queryByRole('link', { name: 'Northwind approvals' })).toBeNull()
    expect(within(menu).queryByRole('link', { name: 'Northwind vault' })).toBeNull()
    // No real project shows: none has an open page, and this person has no tick.
    for (const name of ['Reporting', 'Companies', 'Research', 'Deals', 'Today', 'Results']) {
      expect(within(menu).queryByRole('link', { name }), name).toBeNull()
    }
    expect(within(menu).queryByRole('link', { name: 'Admin' })).toBeNull()
  })

  it('is let in at the open page’s address', async () => {
    renderAppAt('/northwind-desk', 'staff')
    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'My Northwind notes, open to all' },
        { timeout: LAZY },
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/You don't have access/)).toBeNull()
  })

  it('is still refused at the ticked page of the same project, and at the other project', async () => {
    const first = renderAppAt('/northwind-desk/approvals', 'staff')
    expect(
      await screen.findByText(
        "You don't have access to Northwind approvals. Ask Al Sample to turn it on.",
        undefined,
        { timeout: LAZY },
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText('Northwind approvals, for approvers')).toBeNull()
    first.unmount()

    renderAppAt('/northwind-vault', 'staff')
    expect(
      await screen.findByText(
        "You don't have access to Northwind vault. Ask Al Sample to turn it on.",
        undefined,
        { timeout: LAZY },
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText('The Northwind vault, for Ops')).toBeNull()
  })

  it('finds the open page in Ctrl+K, and not the ticked page or the other project', async () => {
    const { user } = renderAppAt('/northwind-desk', 'staff')
    await sideMenu()
    await user.keyboard('{Control>}k{/Control}')
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('My Northwind notes')).toBeInTheDocument()
    expect(within(dialog).queryByText('Northwind approvals')).toBeNull()
    expect(within(dialog).queryByText('Northwind vault')).toBeNull()
    expect(within(dialog).queryByText('Start a run')).toBeNull()
  })

  it('gets the project’s card on Home, with the open page, instead of "No projects"', async () => {
    renderAppAt('/', 'staff')
    const card = await screen.findByRole('region', { name: 'Northwind desk' }, { timeout: LAZY })
    expect(
      within(card)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/northwind-desk'])
    expect(screen.queryByText('No projects are open to you yet.')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Northwind vault' })).toBeNull()
  })
})

describe('with the tick', () => {
  it('a Staff approver gets both pages in the menu and is let in at the ticked page', async () => {
    renderAppAt('/northwind-desk/approvals', 'staff', ['finance.approve'])
    const menu = await sideMenu()
    const desk = await within(menu).findByRole('group', { name: 'Northwind desk' })
    expect(
      within(desk)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/northwind-desk', '/northwind-desk/approvals'])
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Northwind approvals, for approvers' }),
    ).toBeInTheDocument()
    // The other project stays shut: its tick is its own.
    expect(within(menu).queryByRole('link', { name: 'Northwind vault' })).toBeNull()
  })

  it('a Viewer with the other project’s tick sees both projects, and only the open page of the first', async () => {
    renderAppAt('/northwind-vault', 'viewer', ['ops.jobs'])
    const menu = await sideMenu()
    await waitFor(() => {
      expect(within(menu).getByRole('link', { name: 'Northwind vault' })).toBeInTheDocument()
    })
    expect(within(menu).getByRole('link', { name: 'My Northwind notes' })).toBeInTheDocument()
    expect(within(menu).queryByRole('link', { name: 'Northwind approvals' })).toBeNull()
    expect(
      await screen.findByRole('heading', { level: 1, name: 'The Northwind vault, for Ops' }),
    ).toBeInTheDocument()
  })
})

describe('on a backend that does not name the project as open', () => {
  // The project isn't loaded there (or has no open page there), so sign-in's `open_apps` leaves
  // it out, and its open page would answer 404.
  const NONE: readonly string[] = []

  it('a Staff person with no ticks is not offered the open page: not in the menu, on Home or in Ctrl+K', async () => {
    const { user } = renderAppAt('/', 'staff', [], NONE)
    expect(
      await screen.findByText('No projects are open to you yet.', undefined, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Northwind desk' })).toBeNull()
    const menu = await sideMenu()
    expect(within(menu).queryByRole('group', { name: 'Northwind desk' })).toBeNull()
    expect(within(menu).queryByRole('link', { name: 'My Northwind notes' })).toBeNull()

    await user.keyboard('{Control>}k{/Control}')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByText('My Northwind notes')).toBeNull()
    expect(within(dialog).queryByText('Northwind approvals')).toBeNull()
  })

  it('a Staff approver keeps the ticked page, as with any project, without the open one', async () => {
    renderAppAt('/northwind-desk/approvals', 'staff', ['finance.approve'], NONE)
    const menu = await sideMenu()
    const desk = await within(menu).findByRole('group', { name: 'Northwind desk' })
    expect(
      within(desk)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/northwind-desk/approvals'])
    expect(within(menu).queryByRole('link', { name: 'My Northwind notes' })).toBeNull()
  })

  it('another project being named opens nothing here', async () => {
    renderAppAt('/', 'staff', [], ['ops'])
    expect(
      await screen.findByText('No projects are open to you yet.', undefined, { timeout: LAZY }),
    ).toBeInTheDocument()
    const menu = await sideMenu()
    expect(within(menu).queryByRole('link', { name: 'My Northwind notes' })).toBeNull()
    expect(within(menu).queryByRole('link', { name: 'Northwind vault' })).toBeNull()
  })
})
