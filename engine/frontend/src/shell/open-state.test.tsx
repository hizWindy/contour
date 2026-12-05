/**
 * The small stores that say whether the top bar's command menu and account menu are open (PLAN-V33
 * T5-2): the phone Home's top row draws the same menus in other places, so a menu that is open
 * stays open while the bar changes rows, and is forgotten once no menu is drawn.
 */
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { openState, useOpenState, type OpenState } from './open-state'

function Menu({ state, where }: { state: OpenState; where: string }) {
  const [open, setOpen] = useOpenState(state)
  return (
    <button
      type="button"
      onClick={() => {
        setOpen(!open)
      }}
    >
      {`${where}: ${open ? 'open' : 'closed'}`}
    </button>
  )
}

/** The menu at the start of a row, or at its end: one place or the other, never both. */
function Bar({ state, home }: { state: OpenState; home: boolean }) {
  return home ? (
    <div>
      <Menu state={state} where="start" />
      <span>Contour</span>
    </div>
  ) : (
    <p>
      <span>Breadcrumbs</span>
      <Menu state={state} where="end" />
    </p>
  )
}

describe('a menu’s open state', () => {
  it('opens, closes and toggles, and tells who listens', () => {
    const state = openState()
    const heard = vi.fn()
    const stop = state.subscribe(heard)
    state.setOpen(true)
    expect(state.isOpen()).toBe(true)
    state.setOpen(true)
    state.toggle()
    expect(state.isOpen()).toBe(false)
    expect(heard).toHaveBeenCalledTimes(2)
    stop()
    state.toggle()
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('stays open while the bar changes rows: the same menu, moved', () => {
    const state = openState()
    const { rerender } = render(<Bar state={state} home />)
    act(() => {
      screen.getByRole('button', { name: 'start: closed' }).click()
    })
    rerender(<Bar state={state} home={false} />)
    expect(screen.getByRole('button', { name: 'end: open' })).toBeInTheDocument()
  })

  it('is forgotten once no menu is drawn, as after signing out', async () => {
    const state = openState()
    const { unmount } = render(<Bar state={state} home />)
    act(() => {
      state.setOpen(true)
    })
    unmount()
    await act(async () => {
      await Promise.resolve()
    })
    expect(state.isOpen()).toBe(false)
  })
})
