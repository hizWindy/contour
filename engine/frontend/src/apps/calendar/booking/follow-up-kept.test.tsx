/**
 * "How did it go?" never loses what was written (PLAN-V41 T3-9): closed at any step, it opens again
 * as it was left, and closed in the 5 seconds of its send, or before HubSpot answered, a message says
 * what happened. The panel's own steps are in `booked.test.tsx`. It is Tuesday 8 December 2026,
 * 10:15 am in Melbourne. Made-up names only: Northwind and Jo Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLogout, useMe, type SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { SAMPLE_USER } from '@/test/fake-auth'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { refused } from '../fake-server'
import { NOW } from '../fixtures'
import CalendarPage from '../index'
import { bookingServer, forgetBookings, type BookingServer } from './fake-server'
import { followUpCard, PAST_BOOKING, PAST_BOOKING_ID } from './fixtures'
import { UNDO_GUARD_MS } from './hold-undo'
import { InFrame } from './in-frame'

const LAZY = 5000
const HREF = `/calendar?follow_up=${PAST_BOOKING_ID}`
const ANSWER = 'Went well, they want a proposal by Friday, call Jo next week.'
const KEPT = 'Not sent. What you wrote is kept.'
const SENT = 'Follow-up sent to HubSpot.'
const QUESTION = 'What happened, in your own words'

let server: BookingServer

/** As the app does: signing out takes the page away. */
function SignedIn({ children }: { children: ReactNode }) {
  const me = useMe().data
  const logout = useLogout()
  if (me?.state === 'signed_out') return <h1>Signed out</h1>
  return (
    <>
      <button
        type="button"
        onClick={() => {
          logout.mutate(undefined)
        }}
      >
        Sign out
      </button>
      {children}
    </>
  )
}

function renderCalendar(path = HREF) {
  const router = createMemoryRouter(
    [
      {
        path: '/calendar',
        element: (
          <SignedIn>
            <InFrame>
              <CalendarPage />
            </InFrame>
          </SignedIn>
        ),
      },
      { path: '/', element: <h1>Home</h1> },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  const go = async (to: string): Promise<void> => {
    await act(async () => {
      await router.navigate(to)
    })
  }
  return { ...result, router, go }
}

type Opened = ReturnType<typeof renderCalendar>

const panel = (): Promise<HTMLElement> =>
  screen.findByRole('dialog', { name: /^How did it go\?/ }, { timeout: LAZY })

const question = (box: HTMLElement): Promise<HTMLElement> => within(box).findByLabelText(QUESTION)

async function cardIn(box: HTMLElement): Promise<HTMLElement> {
  return waitFor(() => {
    const found = box.querySelector<HTMLElement>('[data-slot="follow-up-card"]')
    if (!found) throw new Error('No card yet')
    return found
  })
}

async function gone(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
}

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** Answers the question and has it sorted. */
async function sortIt(user: Opened['user'], words = ANSWER): Promise<HTMLElement> {
  const box = await panel()
  await user.type(await question(box), words)
  await user.click(within(box).getByRole('button', { name: 'Sort it' }))
  await cardIn(box)
  return box
}

const send = async (user: Opened['user'], box: HTMLElement): Promise<void> => {
  // Send takes no press for its first moment.
  await pass(UNDO_GUARD_MS)
  await user.click(within(box).getByRole('button', { name: 'Send to HubSpot' }))
  expect(await within(box).findByRole('button', { name: 'Undo' })).toBeVisible()
}

/** The two ways out of the panel. */
const WAYS_OUT: [name: string, close: (user: Opened['user']) => Promise<void>][] = [
  ['the close button', async (user) => user.click(screen.getByRole('button', { name: 'Close' }))],
  ['Esc', async (user) => user.keyboard('{Escape}')],
]

const sends = (): unknown[] => server.wrote('follow-up/send').map((call) => call.body)

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  asLaptop()
  server = bookingServer({ bookings: [PAST_BOOKING] })
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
  window.history.replaceState(null, '', '/')
})

describe('closed before it is sent', () => {
  it.each(WAYS_OUT)('keeps the words before "Sort it", closed with %s', async (_name, close) => {
    const { user, go } = renderCalendar()
    await user.type(await question(await panel()), ANSWER)
    await close(user)
    await gone()
    // Nothing was about to be sent, so nothing needs saying.
    expect(screen.queryByText(KEPT)).not.toBeInTheDocument()

    await go(HREF)
    expect(await question(await panel())).toHaveValue(ANSWER)
  })

  it.each(WAYS_OUT)('keeps the card with every change, closed with %s', async (_name, close) => {
    const { user, go } = renderCalendar()
    const box = await sortIt(user)
    await user.click(within(box).getByRole('radio', { name: "They didn't come" }))
    await user.type(within(box).getByLabelText('Notes'), ' Budget is set.')
    await user.clear(within(box).getByLabelText('Next step'))
    await user.click(within(box).getByRole('button', { name: /^Remove .*: Call Jo Sample$/ }))
    await user.click(within(box).getByRole('button', { name: 'Add a follow-up' }))
    await user.type(within(box).getByLabelText('What to do'), 'Send the floor')
    // A row's box saves as it is left, and this one is still being typed in.
    const row = within(box).getByLabelText('Follow-up 1: what to do')
    await user.clear(row)
    await user.type(row, 'Email the proposal')
    await close(user)
    await gone()

    await go(HREF)
    const again = await panel()
    await cardIn(again)
    expect(within(again).getByRole('radio', { name: "They didn't come" })).toBeChecked()
    expect(within(again).getByLabelText('Notes')).toHaveValue(
      'Went well. They want a proposal by Friday. Budget is set.',
    )
    expect(within(again).getByLabelText('Next step')).toHaveValue('')
    expect(within(again).getByLabelText('Follow-up 1: what to do')).toHaveValue(
      'Email the proposal',
    )
    expect(within(again).queryByLabelText('Follow-up 2: what to do')).toBeNull()
    expect(within(again).getByLabelText('What to do')).toHaveValue('Send the floor')
    // It was sorted once: nothing is asked of AI again.
    expect(server.wrote('follow-up/sort')).toHaveLength(1)
  })

  it('saves the box being typed in before the browser’s Back takes the card away', async () => {
    const navigation = new EventTarget()
    vi.stubGlobal('navigation', navigation)
    const { user, go } = renderCalendar()
    const box = await sortIt(user)
    await user.type(within(box).getByLabelText('Follow-up 1: what to do'), ' today')
    act(() => {
      navigation.dispatchEvent(new Event('navigate'))
    })
    await go('/calendar')
    await gone()
    await go(HREF)
    await cardIn(await panel())
    expect(screen.getByLabelText('Follow-up 1: what to do')).toHaveValue('Send the proposal today')
  })

  it('has the sorted card once it opens again, when it was closed while AI sorted it', async () => {
    let sorted: (() => void) | undefined
    server.set({
      sort: () =>
        new Promise((resolve) => {
          sorted = () => {
            resolve(followUpCard())
          }
        }),
    })
    const { user, go } = renderCalendar()
    const box = await panel()
    await user.type(await question(box), ANSWER)
    await user.click(within(box).getByRole('button', { name: 'Sort it' }))
    await waitFor(() => {
      expect(sorted).toBeDefined()
    })
    await user.keyboard('{Escape}')
    await gone()
    await act(async () => {
      sorted?.()
      await Promise.resolve()
    })

    await go(HREF)
    await cardIn(await panel())
    expect(screen.getByLabelText('Notes')).toHaveValue('Went well. They want a proposal by Friday.')
  })

  it('keeps words that were changed since, and not the card of the older ones', async () => {
    let sorted: (() => void) | undefined
    server.set({
      sort: () =>
        new Promise((resolve) => {
          sorted = () => {
            resolve(followUpCard())
          }
        }),
    })
    const { user, go } = renderCalendar()
    const box = await panel()
    await user.type(await question(box), ANSWER)
    await user.click(within(box).getByRole('button', { name: 'Sort it' }))
    await waitFor(() => {
      expect(sorted).toBeDefined()
    })
    await user.keyboard('{Escape}')
    await gone()
    await go(HREF)
    const again = await panel()
    await user.type(await question(again), ' Budget is set.')
    await act(async () => {
      sorted?.()
      await Promise.resolve()
    })
    await pass(100)
    expect(await question(again)).toHaveValue(`${ANSWER} Budget is set.`)
    expect(again.querySelector('[data-slot="follow-up-card"]')).toBeNull()
  })

  it('goes back to the words with "Start again", and keeps them', async () => {
    const { user, go } = renderCalendar()
    const box = await sortIt(user)
    await user.click(within(box).getByRole('button', { name: 'Start again' }))
    expect(await question(box)).toHaveValue(ANSWER)
    await user.keyboard('{Escape}')
    await gone()
    await go(HREF)
    expect(await question(await panel())).toHaveValue(ANSWER)
  })

  it('shuts only "Add a follow-up" with Esc in its box, and the focus stays on its button', async () => {
    const { user } = renderCalendar()
    const box = await sortIt(user)
    await user.click(within(box).getByRole('button', { name: 'Add a follow-up' }))
    const what = within(box).getByLabelText('What to do')
    expect(what).toHaveFocus()
    await user.type(what, 'Send the floor')
    await user.keyboard('{Escape}')
    expect(within(box).queryByLabelText('What to do')).toBeNull()
    expect(within(box).getByRole('button', { name: 'Add a follow-up' })).toHaveFocus()
    expect(await panel()).toBe(box)
  })

  it('writes nothing in the browser’s storage', async () => {
    const { user } = renderCalendar()
    const box = await sortIt(user)
    await user.type(within(box).getByLabelText('Notes'), ' Budget is set.')
    await user.keyboard('{Escape}')
    await gone()
    const stored = JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }])
    expect(stored).not.toMatch(/proposal|Budget/)
  })
})

describe('closed in the 5 seconds', () => {
  it.each(WAYS_OUT)(
    'sends nothing, says so, and Open has the card as it was, closed with %s',
    async (_name, close) => {
      const { user, router } = renderCalendar()
      const box = await sortIt(user)
      await user.type(within(box).getByLabelText('Notes'), ' Budget is set.')
      await send(user, box)
      await pass(2000)
      await close(user)
      expect(await screen.findByText(KEPT)).toBeVisible()
      await gone()
      await pass(6000)
      expect(sends()).toEqual([])
      expect(screen.queryByText(SENT)).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Open' }))
      const again = await panel()
      await cardIn(again)
      expect(router.state.location.search).toBe(`?follow_up=${PAST_BOOKING_ID}`)
      const notes = 'Went well. They want a proposal by Friday. Budget is set.'
      expect(within(again).getByLabelText('Notes')).toHaveValue(notes)
      // The panel has the focus: the message gave it back to the page behind, and let go.
      await waitFor(() => {
        expect(again).toContainElement(document.activeElement as HTMLElement)
      })
      await waitFor(() => {
        expect(screen.queryByText(KEPT)).not.toBeInTheDocument()
      })

      await send(user, again)
      await pass(5000)
      expect(await screen.findByText(SENT)).toBeVisible()
      expect(sends()).toEqual([expect.objectContaining({ went: 'held', notes })])
      await gone()
    },
  )

  it('says so on a phone too', async () => {
    asPhone()
    const { user } = renderCalendar()
    const box = await sortIt(user)
    await send(user, box)
    await user.click(within(box).getByRole('button', { name: 'Close' }))
    expect(await screen.findByText(KEPT)).toBeVisible()
    await gone()
    await pass(6000)
    expect(sends()).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await cardIn(await panel())
  })

  it('says so when another page took its place, and Open goes back to it', async () => {
    const { user, router, go } = renderCalendar()
    const box = await sortIt(user)
    await send(user, box)
    await go('/')
    expect(await screen.findByText(KEPT)).toBeVisible()
    await pass(6000)
    expect(sends()).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await cardIn(await panel())
    expect(router.state.location.pathname).toBe('/calendar')
  })

  it('opens over the look and the days that Calendar shows by then', async () => {
    const { user, router } = renderCalendar()
    const box = await sortIt(user)
    await send(user, box)
    await user.keyboard('{Escape}')
    await screen.findByText(KEPT)
    window.history.replaceState(null, '', '/calendar?look=table&time=week&week=2026-12-14')
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await panel()
    expect(router.state.location.search).toBe(
      `?look=table&time=week&week=2026-12-14&follow_up=${PAST_BOOKING_ID}`,
    )
  })

  it('says nothing and keeps nothing once its person has signed out', async () => {
    const { user, unmount } = renderCalendar()
    const box = await sortIt(user)
    await send(user, box)
    await user.click(screen.getByRole('button', { name: 'Sign out', hidden: true }))
    expect(await screen.findByRole('heading', { name: 'Signed out' })).toBeVisible()
    await pass(6000)
    expect(screen.queryByText(KEPT)).not.toBeInTheDocument()
    expect(sends()).toEqual([])
    unmount()

    renderCalendar()
    expect(await question(await panel())).toHaveValue('')
  })
})

describe('once it is answered', () => {
  /** The page drawn anew, with a meeting that the server asks about again. */
  const drawnAnew = async (unmount: () => void): Promise<HTMLElement> => {
    unmount()
    server = bookingServer({ bookings: [PAST_BOOKING] })
    renderCalendar()
    return question(await panel())
  }

  it('is forgotten as soon as it is sent', async () => {
    const { user, unmount } = renderCalendar()
    const box = await sortIt(user)
    await send(user, box)
    await pass(5000)
    await screen.findByText(SENT)
    await gone()
    expect(await drawnAnew(unmount)).toHaveValue('')
  })

  it('is forgotten with "Don’t ask again"', async () => {
    const { user, unmount } = renderCalendar()
    const box = await panel()
    await user.type(await question(box), ANSWER)
    await user.click(within(box).getByRole('button', { name: "Don't ask again" }))
    await screen.findByText('Closed. Nothing was sent to HubSpot.')
    await gone()
    expect(await drawnAnew(unmount)).toHaveValue('')
  })

  /** A send that the server answers only when told to, with the panel closed in between. */
  async function closedWhileItSends(answer: () => Response | object) {
    let tell: (() => void) | undefined
    server.set({
      sendFollowUp: () =>
        new Promise<never>((resolve) => {
          tell = () => {
            resolve(answer() as never)
          }
        }),
    })
    const opened = renderCalendar()
    const box = await sortIt(opened.user)
    await send(opened.user, box)
    await pass(5000)
    await waitFor(() => {
      expect(tell).toBeDefined()
    })
    await opened.user.keyboard('{Escape}')
    await gone()
    expect(screen.queryByText(KEPT)).not.toBeInTheDocument()
    await act(async () => {
      tell?.()
      await Promise.resolve()
    })
    return opened
  }

  it('is forgotten when it was closed before HubSpot answered, and the message still comes', async () => {
    const { unmount } = await closedWhileItSends(() => ({
      status: 'done',
      detail: null,
      booking: { ...PAST_BOOKING, follow_up: 'done' },
    }))
    expect(await screen.findByText(SENT)).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await drawnAnew(unmount)).toHaveValue('')
  })

  it('is kept when HubSpot refused it after it was closed, and a message says why, with Open', async () => {
    const { user } = await closedWhileItSends(() =>
      refused(502, 'hubspot_error', 'HubSpot is down', 'Try again in a few minutes.'),
    )
    expect(await screen.findByText('HubSpot is down')).toBeVisible()
    expect(screen.getByText('Try again in a few minutes.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Open' }))
    const again = await panel()
    await cardIn(again)
    expect(again.querySelector('[data-slot="follow-up-refused"]')).toHaveTextContent(
      'HubSpot is down. Try again in a few minutes.',
    )
  })

  it('is kept when HubSpot took only part of it after it was closed', async () => {
    const words = 'HubSpot took the note but not the tasks. Send it again: nothing lands twice.'
    const { user } = await closedWhileItSends(() => ({
      status: 'partial',
      detail: words,
      booking: PAST_BOOKING,
    }))
    expect(await screen.findByText(words)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Open' }))
    const again = await panel()
    await cardIn(again)
    expect(again.querySelector('[data-slot="follow-up-trouble"]')).toHaveTextContent(words)
  })
})

it('keeps one person’s words from another who signs in on the same page', async () => {
  const { user, queryClient, go } = renderCalendar()
  await user.type(await question(await panel()), ANSWER)
  await user.keyboard('{Escape}')
  await gone()
  const as = (id: string): void => {
    act(() => {
      queryClient.setQueryData<SignIn>(queryKeys.auth.me(), (now) =>
        now?.state === 'signed_in' ? { ...now, user: { ...now.user, id } } : now,
      )
    })
  }
  as('00000000-0000-4000-8000-00000000000b')
  await go(HREF)
  expect(await question(await panel())).toHaveValue('')
  await user.keyboard('{Escape}')
  await gone()
  as(SAMPLE_USER.id)
  await go(HREF)
  expect(await question(await panel())).toHaveValue(ANSWER)
})
