/**
 * A project's name on Minutes opens its panel in place (PLAN-V40 T6-4, choice 43): in a task's
 * line under "What goes out", by click and by keyboard, with the focus back on the name as the
 * panel closes. A change's and a note's title stay the tick's label, so a click there still ticks.
 * Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Feature } from '@/auth/can'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { strategyPerson } from '../now-fixtures'
import { strategyProject } from '../projects/fixtures'
import { alsoServePanel } from '../projects/test-server'
import { NORTHWIND, serveMinutes } from './fixtures'
import MinutesPage from './index'

const RUN: Feature = 'strategy_meeting.run'
const ROUTE = '/strategy-meeting/minutes'

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

function where(): string {
  return screen.getByTestId('where').textContent
}

function open() {
  asWidth(1440)
  const server = serveMinutes(strategyPerson('staff', [RUN]))
  const panelCalls = alsoServePanel(
    strategyProject({ id: NORTHWIND, company_name: null, deal_name: 'Northwind fit-out' }),
  )
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path={ROUTE} element={<MinutesPage />} />
      </Routes>
      <Where />
    </>,
    { queryClient: server.queryClient, route: ROUTE },
  )
  return { ...server, ...view, panelCalls }
}

async function panel(): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog', { name: 'Northwind fit-out' })
  await within(dialog).findByRole('tab', { name: 'Status' })
  return dialog
}

describe("a project's name on Minutes", () => {
  it("opens the panel from a task's line by click, and gives the focus back as it closes", async () => {
    const { user, panelCalls, calls } = open()
    await screen.findByRole('heading', { name: 'What goes out' })
    await user.click(screen.getByRole('button', { name: 'Show the 2 tasks' }))
    const name = screen.getByRole('button', { name: 'Northwind fit-out' })
    // Nothing of the panel is asked for until a name is pressed.
    expect(panelCalls).toEqual([])

    await user.click(name)
    await panel()
    expect(where()).toBe(`${ROUTE}?project=${NORTHWIND}`)
    // The tick beside it is as it was: the name isn't the tick's label.
    expect(screen.getByRole('checkbox', { name: 'Send the test fit' })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(where()).toBe(ROUTE)
    expect(name).toHaveFocus()
    // Looking something up sends nothing.
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it('opens the panel by keyboard', async () => {
    const { user } = open()
    await screen.findByRole('heading', { name: 'What goes out' })
    await user.click(screen.getByRole('button', { name: 'Show the 2 tasks' }))
    screen.getByRole('button', { name: 'Northwind fit-out' }).focus()
    await user.keyboard(' ')
    const dialog = await panel()
    expect(within(dialog).getAllByRole('tab')).toHaveLength(4)
  })
})
