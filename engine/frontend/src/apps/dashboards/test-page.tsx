/**
 * The Reporting tab in a test, against its fake server (`fake-server.ts`): the page at an address,
 * with the Assistant's pages it may open, and what the server was asked. Made-up names only.
 */
import { screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { dashboardServer, meAs, type ServerOptions } from './fake-server'
import DashboardsPage from './index'

/** The page's code loads late: the first look waits this long. */
export const LAZY = 5000

/** An Admin, who has every tick. */
export const ADMIN = meAs('admin', [])

export function renderAt(path: string, options: ServerOptions = {}) {
  const server = dashboardServer(options)
  const router = createMemoryRouter(
    [
      { path: '/reporting', element: <DashboardsPage /> },
      { path: '/reporting/:module', element: <DashboardsPage /> },
      { path: '/assistant/meetings', element: <h1>Meetings</h1> },
      { path: '/assistant/meetings/:formId', element: <h1>Pre-read</h1> },
      { path: '/ops/jobs', element: <h1>Jobs</h1> },
      { path: '*', element: <h1>Elsewhere</h1> },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, {
    withRouter: false,
    queryClient: createTestQueryClient(),
  })
  return { ...result, router, server }
}

/** A dashboard, drawn: its question card is there. */
export async function shown(question: string) {
  return screen.findByRole('region', { name: question }, { timeout: LAZY })
}
