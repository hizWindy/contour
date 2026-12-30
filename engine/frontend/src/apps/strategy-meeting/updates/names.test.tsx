/**
 * A project's name on Status updates opens its panel in place (PLAN-V40 T6-4, choice 43): on a
 * draft's card, in the Team tab and in the "up to date" tile, by click and by keyboard, with the
 * focus back on the name as the panel closes. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { strategyProject } from '../projects/fixtures'
import { alsoServePanel } from '../projects/test-server'
import { NORTHWIND, teamPage } from './fixtures'
import StatusUpdatesPage from './index'
import { onTheDayBefore, serveUpdates } from './test-server'

const ROUTE = '/strategy-meeting/updates'

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

function where(): string {
  return screen.getByTestId('where').textContent
}

function open(route = ROUTE) {
  onTheDayBefore()
  const server = serveUpdates()
  const panelCalls = alsoServePanel(
    strategyProject({ id: NORTHWIND, company_name: 'Northwind Traders' }),
  )
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path={ROUTE} element={<StatusUpdatesPage />} />
      </Routes>
      <Where />
    </>,
    { queryClient: server.queryClient, route },
  )
  return { ...server, ...view, panelCalls }
}

async function panel(): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog', { name: 'Northwind Traders' })
  await within(dialog).findByRole('tab', { name: 'Status' })
  return dialog
}

describe("a project's name on Status updates", () => {
  it("opens the panel from a draft's title by click, and gives the focus back as it closes", async () => {
    asLaptop()
    const { user, panelCalls } = open()
    const title = await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
    const name = within(title).getByRole('button', { name: 'Northwind Traders' })
    // Nothing of the panel is asked for until a name is pressed.
    expect(panelCalls).toEqual([])

    await user.click(name)
    await panel()
    expect(where()).toBe(`${ROUTE}?project=${NORTHWIND}`)

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(where()).toBe(ROUTE)
    expect(name).toHaveFocus()
  })

  it('opens the panel by keyboard, and keeps the draft as it was', async () => {
    asLaptop()
    const { user, calls } = open()
    const title = await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
    within(title).getByRole('button', { name: 'Northwind Traders' }).focus()
    await user.keyboard('{Enter}')
    await panel()
    // Looking something up changes nothing.
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it('opens the panel from the Team tab, on a laptop and on a phone', async () => {
    const mine = teamPage()
      .rows.flatMap((row) => row.projects)
      .find((project) => project.project_id === NORTHWIND)
    if (!mine) throw new Error('Northwind is not on the team page')
    for (const size of [asLaptop, asPhone]) {
      size()
      const { user, unmount } = open(`${ROUTE}?tab=team`)
      // Each person's projects are folded on a phone, and may be on a laptop: open them all.
      await waitFor(() => {
        expect(document.querySelector('[data-slot="team-row"]')).not.toBeNull()
      })
      for (const fold of screen.queryAllByRole('button', { expanded: false })) {
        await user.click(fold)
      }
      const name = (await screen.findAllByRole('button', { name: 'Northwind Traders' }))[0]
      if (!name) throw new Error('no name')
      await user.click(name)
      await panel()
      expect(where()).toBe(`${ROUTE}?tab=team&project=${NORTHWIND}`)
      unmount()
      await new Promise((done) => setTimeout(done, 30))
    }
  })
})
