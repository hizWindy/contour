/**
 * The messages at the foot of the page (PLAN-V41 T1-6): two that can be undone both show whole, so
 * each can be read and undone. Otherwise they are stacked, with the newest in front.
 */
import { act, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'

const undo = { label: 'Undo', onClick: vi.fn() }

/** Each message, the newest first, and whether it shows whole. */
function shown(): [string | null, boolean][] {
  return [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')].map((one) => [
    one.querySelector('[data-title]')?.textContent ?? null,
    one.dataset.expanded === 'true',
  ])
}

async function say(...messages: (() => void)[]): Promise<void> {
  for (const message of messages) {
    act(message)
    await act(() => new Promise((done) => setTimeout(done, 5)))
  }
}

afterEach(() => {
  toast.dismiss()
})

describe('two messages', () => {
  it('both show whole while both can be undone', async () => {
    renderWithProviders(<p>Page</p>)
    await say(
      () => toast('First booking', { action: undo, duration: Infinity }),
      // A booking's own button, with its seconds (`booking/message.tsx`).
      () => toast('Second booking', { action: <b key="undo">Undo</b>, duration: Infinity, id: 2 }),
    )
    await waitFor(() => {
      expect(shown()).toEqual([
        ['Second booking', true],
        ['First booking', true],
      ])
    })
    // The second one has gone to Outlook: it can't be undone any more, and they stack again.
    await say(() => toast('Second booking', { action: undefined, duration: Infinity, id: 2 }))
    await waitFor(() => {
      expect(shown()).toEqual([
        ['Second booking', false],
        ['First booking', false],
      ])
    })
  })

  it('are stacked when one of them can’t be undone, or has another button', async () => {
    renderWithProviders(<p>Page</p>)
    await say(
      () => toast('Saved', { duration: Infinity }),
      () => toast('Booked', { action: { label: 'Open', onClick: vi.fn() }, duration: Infinity }),
      () => toast('Booking', { action: undo, duration: Infinity }),
    )
    await waitFor(() => {
      expect(shown()).toHaveLength(3)
    })
    expect(shown().some(([, whole]) => whole)).toBe(false)
    expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible()
  })
})
