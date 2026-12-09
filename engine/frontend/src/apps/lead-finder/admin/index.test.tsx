import { screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ADMIN_TABS } from '@/shell/nav'
import { asWidth } from '@/test/screen'
import { renderWithProviders } from '@/test/render'
import AdminPage from './index'

function renderAdmin(route: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/admin" element={<AdminPage />}>
        {ADMIN_TABS.map((tab) => (
          <Route
            key={tab.to}
            path={tab.to.replace('/admin/', '')}
            element={<p>{`Content of ${tab.label}`}</p>}
          />
        ))}
      </Route>
    </Routes>,
    { route },
  )
}

function follows(first: Node, second: Node): boolean {
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}

describe('the Admin tabs, without scrolling (PLAN-V37 T3-1, choice 17)', () => {
  it.each([1024, 1280, 1366, 1440])(
    'wrap onto a second line at %ipx instead of scrolling sideways, each tab with its address',
    (width) => {
      asWidth(width)
      renderAdmin('/admin/settings')
      const tabs = screen.getByRole('navigation', { name: 'Admin sections' })
      // Where the row doesn't fit, it wraps: it never scrolls sideways (scripts/admin-tabs.js
      // measures it in a browser).
      expect(tabs).toHaveClass('flex-wrap')
      expect(tabs).not.toHaveClass('overflow-x-auto')
      const links = within(tabs).getAllByRole('link')
      expect(links.map((link) => link.textContent)).toEqual(ADMIN_TABS.map((tab) => tab.label))
      expect(links.map((link) => link.getAttribute('href'))).toEqual(
        ADMIN_TABS.map((tab) => tab.to),
      )
      expect(within(tabs).getByRole('link', { current: 'page' })).toHaveTextContent('Settings')
      expect(screen.queryByRole('combobox', { name: 'Admin section' })).toBeNull()
    },
  )

  it('give a phone one "Admin section" list with every tab, and a pick opens its address', async () => {
    asWidth(390)
    const { user } = renderAdmin('/admin/health')
    // The tabs' landmark holds the list instead of the tabs (PLAN-V37 T3-3).
    const sections = screen.getByRole('navigation', { name: 'Admin sections' })
    expect(within(sections).queryAllByRole('link')).toHaveLength(0)
    const list = within(sections).getByRole('combobox', { name: 'Admin section' })
    expect(list).toHaveTextContent('Health')
    // The list, then the purpose line, then the tab.
    const purpose = screen.getByText('Is everything working?')
    expect(follows(list, purpose)).toBe(true)

    await user.click(list)
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(
      ADMIN_TABS.map((tab) => tab.label),
    )
    await user.click(screen.getByRole('option', { name: 'People' }))

    expect(await screen.findByText('Content of People')).toBeInTheDocument()
    expect(
      screen.getByText('Who can sign in, and which projects each may use.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Admin section' })).toHaveTextContent('People')
  })

  it("keeps the phone's list controlled at /admin, before it moves on to a tab (PLAN-V37 T3-3)", async () => {
    asWidth(390)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const { user } = renderAdmin('/admin')
      const list = screen.getByRole('combobox', { name: 'Admin section' })
      // No tab yet: the list shows none, and no purpose line.
      expect(list).not.toHaveTextContent('Health')
      expect(screen.queryByText('Is everything working?')).toBeNull()
      await user.click(list)
      await user.click(screen.getByRole('option', { name: 'Health' }))
      expect(await screen.findByText('Content of Health')).toBeInTheDocument()
      expect(screen.getByRole('combobox', { name: 'Admin section' })).toHaveTextContent('Health')
      const said = [...warn.mock.calls, ...error.mock.calls].flat().map(String).join('\n')
      expect(said).not.toMatch(/uncontrolled to controlled/)
    } finally {
      warn.mockRestore()
      error.mockRestore()
    }
  })
})

describe('the Admin tabs', () => {
  it('open on Health, and say what each is for in one short line (PLAN-V13 T1-6)', () => {
    expect(ADMIN_TABS.map((tab) => tab.label)).toEqual([
      'Health',
      'Runs and cost',
      'Schedules',
      'Search log',
      'Memory',
      'HubSpot',
      'Sources',
      'Newsletters', // PLAN-V34 T3-4
      'People',
      'Data', // PLAN-V26 T4-1
      'Settings',
    ])
    expect(ADMIN_TABS[0]?.purpose).toBe('Is everything working?')
    for (const tab of ADMIN_TABS) {
      expect(tab.purpose?.length, tab.label).toBeLessThanOrEqual(60)
    }
  })

  it('mark the open tab with the accent underline, and only that one', async () => {
    const { user } = renderAdmin('/admin/health')
    const tabs = screen.getByRole('navigation', { name: 'Admin sections' })
    const underlines = () => tabs.querySelectorAll('[data-slot=tab-indicator]')
    expect(underlines()).toHaveLength(1)
    expect(within(tabs).getByRole('link', { current: 'page' })).toContainElement(
      underlines()[0] as HTMLElement,
    )
    await user.click(within(tabs).getByRole('link', { name: 'People' }))
    expect(underlines()).toHaveLength(1)
    expect(within(tabs).getByRole('link', { name: 'People' })).toContainElement(
      underlines()[0] as HTMLElement,
    )
  })

  it('say what each tab is for, in a sentence, for every tab', () => {
    for (const tab of ADMIN_TABS) {
      expect(tab.purpose, tab.label).toBeTruthy()
      // One or two short sentences a person outside the team can read at a glance.
      expect(tab.purpose?.length, tab.label).toBeLessThan(160)
      expect(tab.purpose, tab.label).not.toContain('—')
    }
  })

  it('show the purpose of the open tab between the tabs and its content, and change with the tab', async () => {
    const { user } = renderAdmin('/admin/runs')
    const tabs = screen.getByRole('navigation', { name: 'Admin sections' })

    for (const tab of ADMIN_TABS) {
      await user.click(within(tabs).getByRole('link', { name: tab.label }))
      const purpose = await screen.findByText(tab.purpose ?? '')
      const content = screen.getByText(`Content of ${tab.label}`)
      // Order on the page: the tabs, then the purpose, then the content.
      expect(follows(tabs, purpose)).toBe(true)
      expect(follows(purpose, content)).toBe(true)
      // Only the open tab's purpose is shown.
      expect(document.querySelectorAll('[data-slot=admin-purpose]')).toHaveLength(1)
    }
  })
})
