/**
 * The Calendar page's address (PLAN-V41 T2-2): what two parts of the page ask for at once both
 * count, also while the first isn't drawn yet.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { AskedContext, useAddress, useAsked, type ChangeAddress } from './use-address'

/** Adds one word to an address: "look" makes `?look=1`. */
const withWord =
  (name: string): Parameters<ChangeAddress>[0] =>
  (current) => {
    current.set(name, '1')
    return current
  }

/** One part of the page, with a button for each word, and one that changes nothing. */
function Part({ words }: { words: readonly string[] }) {
  const [params, change] = useAddress()
  return (
    <section aria-label={words.join()} data-seen={params.toString()}>
      {words.map((name) => (
        <button
          key={name}
          type="button"
          onClick={() => {
            change(withWord(name))
          }}
        >
          {name}
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          change(() => null)
        }}
      >
        {`nothing ${words.join()}`}
      </button>
    </section>
  )
}

function Page() {
  const asked = useAsked()
  return (
    <AskedContext value={asked}>
      <Part words={['look', 'time']} />
      <Part words={['who']} />
    </AskedContext>
  )
}

function open(path = '/') {
  const router = createMemoryRouter([{ path: '/', element: <Page /> }], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return { router, search: () => router.state.location.search }
}

const button = (name: string): HTMLElement => screen.getByRole('button', { name })
/** Presses before the page has drawn any of them. */
const pressAtOnce = (...names: string[]): void => {
  act(() => {
    for (const name of names) fireEvent.click(button(name))
  })
}

describe('a change of the address', () => {
  it('starts from the last one asked for, whichever part asked', async () => {
    const { search } = open('/?week=2026-12-14')
    pressAtOnce('look', 'who', 'time')
    await waitFor(() => {
      expect(search()).toBe('?week=2026-12-14&look=1&who=1&time=1')
    })
    for (const part of screen.getAllByRole('region')) {
      expect(part).toHaveAttribute('data-seen', 'week=2026-12-14&look=1&who=1&time=1')
    }
  })

  it('starts from the screen again after Back, or a link', async () => {
    const { router, search } = open()
    pressAtOnce('look')
    await waitFor(() => {
      expect(search()).toBe('?look=1')
    })
    await act(() => router.navigate(-1))
    expect(search()).toBe('')
    pressAtOnce('time')
    await waitFor(() => {
      expect(search()).toBe('?time=1')
    })
    await act(() => router.navigate('/?day=2026-12-09'))
    pressAtOnce('who')
    await waitFor(() => {
      expect(search()).toBe('?day=2026-12-09&who=1')
    })
  })

  it('can be none at all', async () => {
    const { router } = open('/?look=1')
    const { key } = router.state.location
    pressAtOnce('nothing who')
    await act(() => Promise.resolve())
    expect(router.state.location.key).toBe(key)
  })
})
