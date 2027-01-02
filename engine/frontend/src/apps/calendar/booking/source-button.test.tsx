/**
 * The button a booking came from (PLAN-V41 T1-2, `source-button.tsx`), and where the focus goes
 * when such a button goes (`hand-focus.ts`).
 */
import { screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { useHandFocus } from './hand-focus'
import { SourceButton } from './source-button'

describe('SourceButton', () => {
  it('is a plain button while nothing is on its way', async () => {
    const press = vi.fn()
    const { user } = renderWithProviders(
      <SourceButton off={null} onClick={press}>
        Book it
      </SourceButton>,
    )
    const button = screen.getByRole('button', { name: 'Book it' })
    expect(button).not.toHaveAttribute('aria-disabled')
    await user.click(button)
    expect(press).toHaveBeenCalledTimes(1)
  })

  it('off: says so, takes no press by mouse or key, and keeps the focus', async () => {
    const press = vi.fn()
    const { user } = renderWithProviders(
      <SourceButton off="Booking…" onClick={press}>
        Book it
      </SourceButton>,
    )
    const button = screen.getByRole('button', { name: 'Booking…' })
    // Never `disabled`: the card closes onto it, and a disabled button can't hold the focus.
    expect(button).toBeEnabled()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await user.click(button)
    await user.keyboard('{Enter}')
    await user.keyboard(' ')
    expect(press).not.toHaveBeenCalled()
    expect(button).toHaveFocus()
    // Its own words still hold its width, unseen and unheard.
    expect(screen.getByText('Book it')).toHaveClass('invisible')
    expect(screen.getByText('Book it')).toHaveAttribute('aria-hidden', 'true')
  })
})

function Part() {
  const [there, setThere] = useState(true)
  const heading = useRef<HTMLHeadingElement>(null)
  const ref = useHandFocus<HTMLButtonElement>(() => heading.current)
  return (
    <>
      <h3 ref={heading} tabIndex={-1}>
        Booked
      </h3>
      {there ? (
        <button
          ref={ref}
          type="button"
          onKeyDown={() => {
            setThere(false)
          }}
        >
          Book it
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => {
          setThere(false)
        }}
      >
        Take it away
      </button>
    </>
  )
}

describe('useHandFocus', () => {
  it('a button that goes while it has the focus hands it on', async () => {
    const { user } = renderWithProviders(<Part />)
    screen.getByRole('button', { name: 'Book it' }).focus()
    await user.keyboard('x')
    expect(screen.queryByRole('button', { name: 'Book it' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Booked' })).toHaveFocus()
  })

  it('and moves nothing when the focus was elsewhere', async () => {
    const { user } = renderWithProviders(<Part />)
    await user.click(screen.getByRole('button', { name: 'Take it away' }))
    expect(screen.queryByRole('button', { name: 'Book it' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Take it away' })).toHaveFocus()
  })
})
