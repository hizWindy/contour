/**
 * The shared panel box (PLAN-V35 T2-3, PLAN-V38 choice 16), as Finance's panels and a Key
 * project's panel use it, on a phone and on a laptop. The page keeps its open panel in the address
 * and takes it out as the panel closes; on a phone the sheet's own history step must be gone
 * first, or the entry under it would keep the panel and Back would open it again. Made-up names
 * only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import {
  createBrowserRouter,
  Link,
  RouterProvider,
  useLocation,
  useSearchParams,
} from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sheetStepState } from '@/components/bottom-sheet/back-step'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { atTheFoot, toastRoom } from '@/test/toast-room'
import { useClosePanel } from './close'
import { PanelFrame } from './panel-frame'

/** The mark the sheet puts on its history step, or undefined on the page's own entry. */
function sheetStep(): unknown {
  const state: unknown = window.history.state
  return typeof state === 'object' && state !== null
    ? (state as Record<string, unknown>)['contour-sheet']
    : undefined
}

/** Each address the page was at, and whether the sheet's step was still there at that moment. */
const seen: { at: string; step: boolean }[] = []

function Where() {
  const { pathname, search } = useLocation()
  const at = `${pathname}${search}`
  if (seen.at(-1)?.at !== at) seen.push({ at, step: sheetStep() !== undefined })
  return <output data-testid="where">{at}</output>
}

function Done() {
  const close = useClosePanel()
  return (
    <button type="button" onClick={close}>
      Done
    </button>
  )
}

/** A page that keeps its panel in the address, as My claims does. */
function Page() {
  const [params, setParams] = useSearchParams()
  const open = params.has('claim')
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setParams({ claim: 'c1' }, { replace: true })
        }}
      >
        Open the claim
      </button>
      <PanelFrame
        open={open}
        onClose={() => {
          setParams({}, { replace: true })
        }}
        title="Taxi to the Northwind site"
        slot="claim-panel"
      >
        <Done />
      </PanelFrame>
      <Where />
    </>
  )
}

function panel(): HTMLElement | null {
  return screen.queryByRole('dialog', { name: 'Taxi to the Northwind site' })
}

// A test that ends with a sheet open takes its step away as it is cleared: let that finish first.
beforeEach(async () => {
  seen.length = 0
  await new Promise((done) => setTimeout(done, 30))
})

describe('the panel on a phone (a sheet from the bottom)', () => {
  it('takes the claim out of the address only once its history step is gone', async () => {
    asPhone()
    const push = vi.spyOn(window.history, 'pushState')
    const { user } = renderWithProviders(<Page />, { route: '/finance/claims?claim=c1' })
    await waitFor(() => {
      expect(panel()).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(sheetStep()).toBeDefined()
    })

    await user.click(screen.getByRole('button', { name: 'Done' }))

    await waitFor(() => {
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/finance\/claims$/)
    })
    expect(seen.at(-1)).toEqual({ at: '/finance/claims', step: false })
    expect(sheetStep()).toBeUndefined()
    expect(panel()).not.toBeInTheDocument()
    // The sheet never opened again on its way out: one step in all.
    await act(async () => {
      await new Promise((done) => setTimeout(done, 30))
    })
    expect(push).toHaveBeenCalledTimes(1)
  })

  it("closes on the phone's Back button, and goes back no further", async () => {
    asPhone()
    renderWithProviders(<Page />, { route: '/finance/claims?claim=c1' })
    await waitFor(() => {
      expect(sheetStep()).toBeDefined()
    })
    const back = vi.spyOn(window.history, 'back')

    act(() => {
      window.history.back()
    })

    await waitFor(() => {
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/finance\/claims$/)
    })
    await act(async () => {
      await new Promise((done) => setTimeout(done, 30))
    })
    expect(back).toHaveBeenCalledTimes(1)
    expect(panel()).not.toBeInTheDocument()
  })

  it('closes with Esc and opens again', async () => {
    asPhone()
    const { user } = renderWithProviders(<Page />, { route: '/finance/claims?claim=c1' })
    await waitFor(() => {
      expect(sheetStep()).toBeDefined()
    })

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/finance\/claims$/)
    })
    expect(seen.at(-1)?.step).toBe(false)

    await user.click(screen.getByRole('button', { name: 'Open the claim' }))
    await waitFor(() => {
      expect(panel()).toBeInTheDocument()
    })
  })
})

describe('the panel on a laptop (a side panel)', () => {
  it('adds no history step, and closes at once', async () => {
    asLaptop()
    const { user } = renderWithProviders(<Page />, { route: '/finance/claims?claim=c1' })
    await waitFor(() => {
      expect(panel()).toBeInTheDocument()
    })
    expect(sheetStep()).toBeUndefined()

    await user.click(screen.getByRole('button', { name: 'Done' }))

    expect(screen.getByTestId('where')).toHaveTextContent(/^\/finance\/claims$/)
    await waitFor(() => {
      expect(panel()).not.toBeInTheDocument()
    })
  })
})

/** A list with a panel beside it, as Key projects has: its group over the title, its foot, and Edit. */
function Beside() {
  const [open, setOpen] = useState(true)
  const [editing, setEditing] = useState(false)
  return (
    <>
      <button type="button">Sample Legal</button>
      <PanelFrame
        open={open}
        onClose={() => {
          setOpen(false)
        }}
        title="Northwind Traders"
        description="Head office over two levels · Melbourne"
        eyebrow={<p>Business development · This quarter</p>}
        foot={<a href="/deals/1">Open the deal page</a>}
        beside
        slot="project-panel"
      >
        {editing ? (
          <form aria-label="Edit" data-holds-escape="">
            <input aria-label="Rating" />
          </form>
        ) : (
          <button
            type="button"
            onClick={() => {
              setEditing(true)
            }}
          >
            Edit
          </button>
        )}
      </PanelFrame>
    </>
  )
}

describe('a panel beside the list (a Key project)', () => {
  it('shows its group over the title and its foot, on a laptop and on a phone', async () => {
    for (const size of [asLaptop, asPhone]) {
      size()
      const { unmount } = renderWithProviders(<Beside />)
      const dialog = await screen.findByRole('dialog', { name: 'Northwind Traders' })
      expect(dialog).toHaveTextContent('Business development · This quarter')
      expect(within(dialog).getByRole('link', { name: 'Open the deal page' })).toBeInTheDocument()
      // The page's name for it, for its tests and browser script: the panel, or the sheet's body.
      expect(document.querySelector('[data-slot="project-panel"]')).not.toBeNull()
      unmount()
      await act(async () => {
        await new Promise((done) => setTimeout(done, 30))
      })
    }
  })

  it('keeps a message off its foot on a laptop (PLAN-V41 T1-6)', async () => {
    asLaptop()
    atTheFoot({ 'Open the deal page': 69 })
    const { unmount } = renderWithProviders(<Beside />)
    await screen.findByRole('dialog', { name: 'Northwind Traders' })
    expect(toastRoom()).toBe('85px')
    unmount()
    expect(toastRoom()).toBe('')
  })

  it('stays open on a click on the list, and leaves Esc to a form that holds it', async () => {
    asLaptop()
    const { user } = renderWithProviders(<Beside />)
    const dialog = await screen.findByRole('dialog', { name: 'Northwind Traders' })

    await user.click(screen.getByRole('button', { name: 'Sample Legal' }))
    expect(dialog).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Edit' }))
    await user.click(within(dialog).getByRole('textbox', { name: 'Rating' }))
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Northwind Traders' })).toBeInTheDocument()

    // Outside the form, Esc is the panel's.
    await user.click(within(dialog).getByRole('heading', { name: 'Northwind Traders' }))
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })
})

/**
 * A page that changes the address while its sheet is open, as a Key project's panel does for its
 * tab and its Previous and Next (PLAN-V40 choices 41 and 42): it carries the sheet's step.
 */
function Tabbed() {
  const [params, setParams] = useSearchParams()
  return (
    <>
      <PanelFrame
        open={params.has('claim')}
        onClose={() => {
          setParams({}, { replace: true })
        }}
        title="Taxi to the Northwind site"
        slot="claim-panel"
      >
        <button
          type="button"
          onClick={() => {
            setParams({ claim: 'c1', part: 'notes' }, { replace: true, state: sheetStepState() })
          }}
        >
          Notes
        </button>
        <Link to="/elsewhere">Elsewhere</Link>
        <Done />
      </PanelFrame>
      <Where />
    </>
  )
}

function addressNow(): string {
  return `${window.location.pathname}${window.location.search}`
}

/** The real browser router, on the test window's own history, as the app runs. */
function showTabbed() {
  window.history.replaceState(null, '', '/finance/claims?claim=c1')
  const router = createBrowserRouter([
    { path: '/finance/claims', element: <Tabbed /> },
    { path: '/elsewhere', element: <Where /> },
  ])
  const view = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...view, router }
}

describe('a change of address while the sheet is open (a tab of the panel)', () => {
  it("keeps the sheet's step, so closing takes it away and leaves no panel under it", async () => {
    asPhone()
    const { user, unmount } = showTabbed()
    await waitFor(() => {
      expect(sheetStep()).toBeDefined()
    })
    const push = vi.spyOn(window.history, 'pushState')
    const back = vi.spyOn(window.history, 'back')

    await user.click(screen.getByRole('button', { name: 'Notes' }))
    await waitFor(() => {
      expect(addressNow()).toBe('/finance/claims?claim=c1&part=notes')
    })
    // Still the sheet's step, written in place: no new entry, and the sheet stays open.
    expect(sheetStepState()).toBeDefined()
    expect(push).not.toHaveBeenCalled()
    expect(panel()).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => {
      expect(addressNow()).toBe('/finance/claims')
    })
    // The step went by one Back, and the entry under it lost the panel: Back can't open it again.
    expect(back).toHaveBeenCalledTimes(1)
    expect(sheetStepState()).toBeUndefined()
    await waitFor(() => {
      expect(panel()).not.toBeInTheDocument()
    })
    unmount()
    window.history.replaceState(null, '', '/')
  })

  it('leaves for another page with the last address under it, so Back opens what was on screen', async () => {
    asPhone()
    const { user, unmount } = showTabbed()
    await waitFor(() => {
      expect(sheetStep()).toBeDefined()
    })
    await user.click(screen.getByRole('button', { name: 'Notes' }))
    await waitFor(() => {
      expect(addressNow()).toBe('/finance/claims?claim=c1&part=notes')
    })

    await user.click(screen.getByRole('link', { name: 'Elsewhere' }))
    await waitFor(() => {
      expect(addressNow()).toBe('/elsewhere')
    })

    act(() => {
      window.history.back()
    })
    await waitFor(() => {
      expect(addressNow()).toBe('/finance/claims?claim=c1&part=notes')
    })
    expect(await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })).toBeVisible()
    unmount()
    await act(async () => {
      await new Promise((done) => setTimeout(done, 30))
    })
    window.history.replaceState(null, '', '/')
  })
})
