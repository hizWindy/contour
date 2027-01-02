import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ASSISTANT } from '@/apps/assistant/module'
import { LEAD_FINDER } from '@/apps/lead-finder/module'
import { PLANNED } from '@/modules'
import { routes } from '@/router'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'

// The pages call the API. These tests are about the menu, so every call answers 404.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(Response.json({ title: 'Not found', status: 404 }, { status: 404 })),
    ),
  )
})

const LAZY = 5000

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
}

function mainMenu() {
  return within(screen.getByRole('navigation', { name: 'Main menu' }))
}

describe("a project's dropdown in the open menu", () => {
  it('starts open, with the pages under the project name', async () => {
    asLaptop()
    renderAt('/runs')
    await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })

    const toggle = mainMenu().getByRole('button', { name: LEAD_FINDER.name })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const group = within(mainMenu().getByRole('group', { name: LEAD_FINDER.name }))
    for (const item of LEAD_FINDER.pages) {
      expect(group.getByRole('link', { name: item.label })).toHaveAttribute('href', item.to)
    }
    expect(group.getByRole('link', { name: 'Runs' })).toHaveAttribute('aria-current', 'page')
  })

  it('closes and opens again, and marks the project while closed on one of its pages', async () => {
    asLaptop()
    const { user } = renderAt('/results')
    await screen.findByRole('heading', { level: 1, name: 'Results' }, { timeout: LAZY })
    const toggle = mainMenu().getByRole('button', { name: LEAD_FINDER.name })

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(mainMenu().queryByRole('link', { name: 'Results' })).not.toBeInTheDocument()
    expect(toggle).toHaveAttribute('data-active', 'true')

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(mainMenu().getByRole('link', { name: 'Results' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(toggle).toHaveAttribute('data-active', 'false')
  })
})

describe('the projects still to be developed, in the open menu', () => {
  it('fold into one row that starts closed, since Home shows them as cards', async () => {
    asLaptop()
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: /^Good/ }, { timeout: LAZY })

    const group = within(mainMenu().getByRole('group', { name: 'To be developed' }))
    const row = group.getByRole('button', { name: 'To be developed' })
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(group.queryAllByRole('link')).toHaveLength(0)

    await user.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(group.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
      PLANNED.map((project) => project.to),
    )
  })

  it('opens by itself on one of their pages, with that page marked', async () => {
    asLaptop()
    const project = PLANNED[0]
    if (!project) return
    renderAt(project.to)
    await screen.findByRole('heading', { level: 1, name: project.name }, { timeout: LAZY })

    const group = within(mainMenu().getByRole('group', { name: 'To be developed' }))
    expect(group.getByRole('button', { name: 'To be developed' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(group.getByRole('link', { name: project.name })).toHaveAttribute('aria-current', 'page')
  })
})

describe('the menu folded to icons', () => {
  /*
    10 Dec 2026, at Al-khair's look: folded, a project with several pages is one icon, not one icon
    a page, so the folded menu stays short. The icon opens a list of its pages to its right.
  */
  it('shows each project as one icon, marked while you are on one of its pages', async () => {
    // A tablet: the menu starts folded.
    renderAt('/runs')
    await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
    expect(document.querySelector('[data-slot=sidebar]')).toHaveAttribute('data-state', 'collapsed')

    for (const app of [ASSISTANT, LEAD_FINDER]) {
      const group = within(mainMenu().getByRole('group', { name: app.name }))
      const icon = group.getByRole('button', { name: app.name })
      expect(icon).toHaveAttribute('aria-haspopup', 'menu')
      expect(icon).toHaveAttribute('aria-expanded', 'false')
      // Its pages wait in the list: none of them is a row of its own.
      expect(group.queryAllByRole('link')).toHaveLength(0)
    }
    expect(mainMenu().queryByRole('link', { name: 'Runs' })).not.toBeInTheDocument()
    expect(mainMenu().getByRole('button', { name: LEAD_FINDER.name })).toHaveAttribute(
      'data-active',
      'true',
    )
    expect(mainMenu().getByRole('button', { name: ASSISTANT.name })).toHaveAttribute(
      'data-active',
      'false',
    )
  })

  it("opens the project's pages beside it, the page you are on marked, and goes to the one picked", async () => {
    const { user } = renderAt('/runs')
    await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })

    await user.click(mainMenu().getByRole('button', { name: LEAD_FINDER.name }))
    const list = await screen.findByRole('menu')
    expect(within(list).getByText(LEAD_FINDER.name)).toBeInTheDocument()
    const pages = within(list).getAllByRole('menuitem')
    expect(pages.map((page) => page.getAttribute('href'))).toEqual(
      LEAD_FINDER.pages.map((item) => item.to),
    )
    expect(within(list).getByRole('menuitem', { name: 'Runs' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(list).getByRole('menuitem', { name: 'Results' })).not.toHaveAttribute(
      'aria-current',
    )

    await user.click(within(list).getByRole('menuitem', { name: 'Results' }))
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Results' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    })
    expect(mainMenu().getByRole('button', { name: LEAD_FINDER.name })).toHaveAttribute(
      'data-active',
      'true',
    )
  })
})

/*
  PLAN-V33 T1-1 (choice 7): one rhythm. The projects with pages sit in the plain rows' column, with
  its gap (2px with a mouse, 4px on touch) and no padding of their own, open and folded alike. The
  gap is bigger only above "To be developed" (its own padding) and above the foot.
  `scripts/menu-gaps.js` measures the gaps in a real browser.
*/
describe('folding the menu (PLAN-V41 T1-1)', () => {
  /*
    An invisible strip along the menu's edge folded it too. It hung over the page, so a line came
    and went beside the menu as the pointer crossed it. `scripts/menu-gaps.js` checks the edge in a
    browser.
  */
  it('takes the top bar button or Ctrl+B, and has no strip along its edge', async () => {
    asLaptop()
    const { user } = renderAt('/runs')
    await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
    const menu = document.querySelector('[data-slot=sidebar]')
    expect(menu).toHaveAttribute('data-state', 'expanded')
    expect(screen.queryByRole('button', { name: 'Toggle Sidebar' })).not.toBeInTheDocument()
    expect(screen.queryByTitle('Toggle Sidebar')).not.toBeInTheDocument()

    await user.keyboard('{Control>}b{/Control}')
    expect(menu).toHaveAttribute('data-state', 'collapsed')
    await user.keyboard('{Meta>}b{/Meta}')
    expect(menu).toHaveAttribute('data-state', 'expanded')

    const button = screen.getByRole('button', { name: 'Show or hide the menu' })
    await user.click(button)
    expect(menu).toHaveAttribute('data-state', 'collapsed')
    await user.click(button)
    expect(menu).toHaveAttribute('data-state', 'expanded')
  })
})

describe('one rhythm in the menu (PLAN-V33 T1-1)', () => {
  /** The column of rows: the parent of Home's list. */
  function column(): HTMLElement {
    const list = mainMenu().getByRole('link', { name: 'Home' }).closest('ul')
    const parent = list?.parentElement
    if (!parent) throw new Error('No column round the plain rows')
    return parent
  }

  function expectOneColumn() {
    const rows = column()
    expect(rows).toHaveClass('flex', 'flex-col', 'gap-0.5', 'touch:gap-1')
    for (const name of [ASSISTANT.name, LEAD_FINDER.name]) {
      // Still a group named by its project, as a screen reader hears it.
      const group = mainMenu().getByRole('group', { name })
      expect(group.parentElement).toBe(rows)
      expect(group).toHaveClass('p-0')
      expect(group).not.toHaveClass('p-2')
    }
    // The bigger gap stays above "To be developed": a group of its own, with its own padding.
    const planned = mainMenu().getByRole('group', { name: 'To be developed' })
    expect(planned.parentElement).not.toBe(rows)
    expect(planned).toHaveClass('p-2')
    return planned
  }

  it('puts the projects in the plain rows column, their pages 2px under their row', async () => {
    asLaptop()
    renderAt('/runs')
    await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
    expect(document.querySelector('[data-slot=sidebar]')).toHaveAttribute('data-state', 'expanded')
    // "To be developed" and its rows: a column with the rows' gap.
    expect(expectOneColumn()).toHaveClass('gap-0.5', 'touch:gap-1')

    // A project's row and its pages: one column with the rows' gap, and no padding round the pages.
    const row = mainMenu().getByRole('button', { name: LEAD_FINDER.name })
    const item = row.closest('li')
    expect(item).toHaveClass('flex', 'flex-col', 'gap-0.5', 'touch:gap-1')
    const pages = item?.querySelector('[data-slot=sidebar-menu-sub]')
    expect(pages).toHaveClass('py-0')
    expect(pages).not.toHaveClass('py-0.5')
    expect(mainMenu().getByRole('link', { name: 'Runs' })).toHaveClass('h-8', 'touch:h-11')

    // "To be developed": the rows' height on touch, and its words 36px in, where theirs start.
    expect(mainMenu().getByRole('button', { name: /To be developed/ })).toHaveClass(
      'h-8',
      'touch:h-11',
      'pl-9',
    )
  })

  it('keeps the same column and classes folded to icons', async () => {
    // A tablet: the menu starts folded.
    renderAt('/runs')
    await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
    expect(document.querySelector('[data-slot=sidebar]')).toHaveAttribute('data-state', 'collapsed')
    expectOneColumn()
  })

  it('names each folded group for a screen reader only, with no box over the row above it', async () => {
    // A tablet: the menu starts folded. The menu's folded label is a 32px box pulled 32px up, so
    // it would sit over the row above the group and take its clicks.
    renderAt('/runs')
    await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
    for (const name of [ASSISTANT.name, LEAD_FINDER.name, 'To be developed']) {
      const group = mainMenu().getByRole('group', { name })
      const label = document.getElementById(group.getAttribute('aria-labelledby') ?? '')
      expect(label).toHaveClass('sr-only')
      expect(label).toHaveTextContent(name)
      expect(group.querySelector('[data-sidebar=group-label]')).toBeNull()
    }
  })
})

describe('the account at the foot of the menu (PLAN-V13 T1-6, PLAN-V19 T3-2)', () => {
  it('shows the name and role, and opens the account menu', async () => {
    asLaptop()
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) =>
        Promise.resolve(
          new URL(request.url).pathname === '/api/v1/auth/me'
            ? Response.json({
                auth_required: true,
                user: {
                  id: '11111111-2222-3333-4444-555555555555',
                  email: 'al@example.test',
                  username: 'alkhair',
                  name: 'Al-khair M. Pama',
                  position: null,
                  role: 'platform_admin',
                  apps: ['lead_finder', 'companies'],
                  features: [
                    'lead_finder.start_run',
                    'lead_finder.results',
                    'lead_finder.rules',
                    'lead_finder.send_to_hubspot',
                    'companies.companies',
                    'companies.call_logs',
                    'companies.meetings',
                    'companies.call_prep',
                  ],
                },
                session: null,
              })
            : Response.json({ title: 'Not found', status: 404 }, { status: 404 }),
        ),
      ),
    )
    const { user } = renderAt('/')
    const account = await screen.findByRole(
      'button',
      { name: 'Account menu, Al-khair M. Pama, Platform admin' },
      { timeout: LAZY },
    )
    expect(mainMenu().getByText('Al-khair M. Pama')).toBeInTheDocument()
    expect(mainMenu().getByText('Platform admin')).toBeInTheDocument()
    // Folded to icons, only the initials show: the name and the arrows would spill out (10 Dec).
    expect(account.querySelector('svg.lucide-chevrons-up-down')).toHaveClass(
      'group-data-[collapsible=icon]:hidden',
    )
    expect(mainMenu().getByText('Platform admin').parentElement).toHaveClass(
      'group-data-[collapsible=icon]:hidden',
    )
    await user.click(account)
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByText('al@example.test')).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument()
  })
})

describe('the glass on the menu (Improvements 1, #7)', () => {
  const panes = (link: HTMLElement, kind: 'hover' | 'selected') =>
    link.querySelectorAll(`[data-slot=glass][data-kind=${kind}]`)

  it('sits under the page you are on, in the accent tint', async () => {
    asLaptop()
    renderAt('/runs')
    await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
    const runs = mainMenu().getByRole('link', { name: 'Runs' })
    expect(runs).toHaveAttribute('aria-current', 'page')
    expect(panes(runs, 'selected')).toHaveLength(1)
    expect(panes(runs, 'selected')[0]).toHaveClass('bg-(--glass-selected-fill)')
    // Only that one row has it.
    expect(document.querySelectorAll('[data-kind=selected]')).toHaveLength(1)
    // The row is its own layer and does not clip its box, so the pane can slide in from the next.
    expect(runs).toHaveClass('relative', 'isolate')
    expect(runs).not.toHaveClass('overflow-hidden')
  })

  it('follows the pointer along the menu, in the project rows and the group rows alike', async () => {
    asLaptop()
    renderAt('/runs')
    await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
    const results = mainMenu().getByRole('link', { name: 'Results' })
    const group = mainMenu().getByRole('button', { name: LEAD_FINDER.name })
    fireEvent.pointerOver(results, { pointerType: 'mouse' })
    expect(panes(results, 'hover')).toHaveLength(1)
    fireEvent.pointerOver(group, { pointerType: 'mouse' })
    await waitFor(() => {
      expect(panes(results, 'hover')).toHaveLength(0)
    })
    expect(panes(group, 'hover')).toHaveLength(1)
    // Out of the menu: it fades away, and nothing is left behind.
    fireEvent.pointerOut(group, { pointerType: 'mouse', relatedTarget: document.body })
    await waitFor(() => {
      expect(document.querySelector('[data-kind=hover]')).toBeNull()
    })
  })

  it('also shows on the quiet "To be developed" row', async () => {
    asLaptop()
    renderAt('/runs')
    await screen.findByRole('heading', { level: 1, name: 'Runs' }, { timeout: LAZY })
    const planned = mainMenu().getByRole('button', { name: /To be developed/ })
    fireEvent.pointerOver(planned, { pointerType: 'mouse' })
    expect(panes(planned, 'hover')).toHaveLength(1)
  })
})
