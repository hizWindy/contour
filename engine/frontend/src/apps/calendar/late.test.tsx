/**
 * The first switch to Table and to Board in a visit (PLAN-V41 T2-11, the browser round's 12). Their
 * code is fetched ahead, so the look is drawn with the press: no loading shape, which React would
 * keep on the screen for 0.3 seconds.
 *
 * In a file of its own: a look counts as new only until its first test has drawn it.
 */
import { fireEvent, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { browserIn, calendarServer, WITH_MEETINGS } from './fake-server'
import { MELBOURNE, NOW } from './fixtures'
import CalendarPage from './index'
import { LOADING_MEETINGS } from './view-words'
import { loadBoard, loadTable } from './warm-looks'

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
})

afterEach(() => {
  window.localStorage.clear()
})

it.each([
  ['Table', loadTable, 'table-view'],
  ['Board', loadBoard, 'board-view'],
] as const)('%s is there with the press once its code is here', async (name, load, slot) => {
  calendarServer({ features: WITH_MEETINGS })
  const router = createMemoryRouter([{ path: '/calendar', element: <CalendarPage /> }], {
    initialEntries: ['/calendar?look=calendar&time=week'],
  })
  renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  await screen.findByRole('button', { name: /^Sample Logistics growth plans/ })
  await load()

  fireEvent.click(screen.getByRole('radio', { name }))
  // With no wait at all.
  expect(document.querySelector(`[data-slot="${slot}"]`)).not.toBeNull()
  expect(screen.queryByText(LOADING_MEETINGS)).toBeNull()
  expect(screen.getAllByText('Sample Logistics').length).toBeGreaterThan(0)
})
