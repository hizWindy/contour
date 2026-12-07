/**
 * Finance's panel box (PLAN-V35 T2-3) on a phone and on a laptop. The page keeps its open claim in
 * the address and takes it out as the panel closes; on a phone the sheet's own history step must
 * be gone first, or the entry under it would keep the claim and Back would open it again.
 */
import { act, screen, waitFor } from '@testing-library/react'
import { useLocation, useSearchParams } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { useClosePanel } from './panel-close'
import { PanelShell } from './shell'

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
      <PanelShell
        open={open}
        onClose={() => {
          setParams({}, { replace: true })
        }}
        title="Taxi to the Northwind site"
        slot="claim-panel"
      >
        <Done />
      </PanelShell>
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
