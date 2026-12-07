/**
 * The Assistant's pages as tabs at the top on a phone (PLAN-V33 T4-5, choice 26): Today, Tasks,
 * Meetings, Call logs and Weekly report (PLAN-V35 T5-2), in the menu's order, only those this
 * person may see, each a link at least 44px tall with the page you are on marked and its name
 * never cut, under the module's own route. Not on a laptop (the side menu has them), and not on a
 * pre-read's own page. Made-up names only.
 */
import { screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { signedInAs } from '@/apps/research/test-reports'
import type { Feature } from '@/auth/can'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { ASSISTANT } from './module'
import { AssistantPages, AssistantTabs } from './tabs'

const BOTH: Feature[] = ['companies.call_logs', 'companies.meetings']

function openAt(path: string, signIn: SignIn = signedInAs('staff', BOTH)) {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return renderWithProviders(<AssistantTabs pages={ASSISTANT.pages} app={ASSISTANT.app} />, {
    queryClient,
    route: path,
  })
}

function tabs() {
  return within(screen.getByRole('navigation', { name: 'Assistant' })).getAllByRole('link')
}

describe('on a phone (390px)', () => {
  it.each([
    ['/assistant', 'Today'],
    ['/assistant/', 'Today'],
    ['/assistant/tasks', 'Tasks'],
    ['/assistant/meetings', 'Meetings'],
    ['/assistant/call-logs', 'Call logs'],
    ['/assistant/weekly-report', 'Weekly report'],
  ])('on %s: the pages in order, with %s marked', (path, current) => {
    asPhone()
    openAt(path)
    const links = tabs()
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Today', '/assistant'],
      ['Tasks', '/assistant/tasks'],
      ['Meetings', '/assistant/meetings'],
      ['Call logs', '/assistant/call-logs'],
      ['Weekly report', '/assistant/weekly-report'],
    ])
    for (const link of links) {
      // A thumb finds each one, and five names fit: none shrinks or is cut.
      expect(link).toHaveClass('min-h-11', 'shrink-0', 'grow', 'whitespace-nowrap')
      expect(link.querySelector('.truncate')).toBeNull()
      if (link.textContent === current) expect(link).toHaveAttribute('aria-current', 'page')
      else expect(link).not.toHaveAttribute('aria-current')
    }
  })

  it('shows only the pages this person may see', () => {
    asPhone()
    openAt('/assistant/call-logs', signedInAs('staff', ['companies.call_logs']))
    expect(tabs().map((link) => link.textContent)).toEqual([
      'Today',
      'Tasks',
      'Call logs',
      'Weekly report',
    ])
  })

  it('goes on a pre-read’s own page, which keeps its own top', () => {
    asPhone()
    openAt('/assistant/meetings/0f3c9a2e-1111-2222-3333-444444444444')
    expect(screen.queryByRole('navigation', { name: 'Assistant' })).toBeNull()
  })

  it('goes with one page or none to show', () => {
    asPhone()
    openAt('/assistant/call-logs', signedInAs('staff', ['companies.companies']))
    expect(screen.queryByRole('navigation', { name: 'Assistant' })).toBeNull()
  })

  it('sits over the page, under the module’s own route', () => {
    asPhone()
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
    renderWithProviders(
      <Routes>
        <Route
          path="assistant"
          element={<AssistantPages pages={ASSISTANT.pages} app={ASSISTANT.app} />}
        >
          <Route path="tasks" element={<h1>Tasks page</h1>} />
        </Route>
      </Routes>,
      { queryClient, route: '/assistant/tasks' },
    )
    const nav = screen.getByRole('navigation', { name: 'Assistant' })
    const page = screen.getByRole('heading', { name: 'Tasks page' })
    expect(nav.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('on a laptop (1440px)', () => {
  it('has no tabs: the side menu has the pages', () => {
    asLaptop()
    openAt('/assistant/tasks')
    expect(screen.queryByRole('navigation', { name: 'Assistant' })).toBeNull()
  })
})
