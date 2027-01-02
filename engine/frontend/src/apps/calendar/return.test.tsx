/**
 * Back from Microsoft (PLAN-V35 T6-2): the Calendar tab says how the sign-in went, once, from the
 * address's `?outlook=` word, then takes the word out of the address. Against the fake backend
 * (`fake-server.ts`). Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { calendarServer, sentTo, WEEK_PATH } from './fake-server'
import { NEXT_MONDAY, noWeek, NOW } from './fixtures'
import CalendarPage from './index'

function renderCalendar(path: string) {
  const router = createMemoryRouter([{ path: '/calendar', element: <CalendarPage /> }], {
    initialEntries: [path],
  })
  const result = renderWithProviders(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
    { withRouter: false },
  )
  return { ...result, router }
}

const note = (): HTMLElement | null => document.querySelector('[data-slot="return-note"]')

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  asLaptop()
})

afterEach(() => {
  toast.dismiss()
  window.localStorage.clear()
})

describe('back from Microsoft', () => {
  it('says Outlook is connected once, reads the week again and cleans the address', async () => {
    const server = calendarServer()
    const { router } = renderCalendar('/calendar?outlook=connected')

    expect(await screen.findByText('Outlook connected.')).toBeInTheDocument()
    expect(screen.getByText('Your week is on this page.')).toBeInTheDocument()
    // Once, even though React draws the page twice while developing.
    expect(screen.getAllByText('Outlook connected.')).toHaveLength(1)
    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
    expect(router.state.historyAction).toBe('REPLACE')
    expect(note()).toBeNull()
    await screen.findByRole('button', { name: /^Northwind fit-out meeting/ })
    expect(sentTo(server, 'GET', WEEK_PATH).length).toBeGreaterThan(0)
  })

  it('opens on the last choice too, and the word still goes (PLAN-V41 T2-2)', async () => {
    window.localStorage.setItem('calendar.view', '{"look":"calendar","time":"month"}')
    calendarServer()
    const { router } = renderCalendar('/calendar?outlook=connected')
    expect(await screen.findByText('Outlook connected.')).toBeInTheDocument()
    await waitFor(() => {
      expect(router.state.location.search).toBe('?look=calendar&time=month')
    })
    expect(screen.getAllByText('Outlook connected.')).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 2, name: 'December 2026' })).toBeInTheDocument()
  })

  it.each([
    [
      'cancelled',
      'status',
      'You stopped the Microsoft sign-in.',
      'Nothing was connected. Start again when you are ready.',
    ],
    [
      'refused',
      'alert',
      "That sign-in couldn't be finished.",
      'It took longer than 10 minutes, or it came back in another browser. Nothing was saved. Start again from this page.',
    ],
    [
      'failed',
      'alert',
      "Microsoft didn't finish the sign-in.",
      'Nothing was saved. Try again in a minute.',
    ],
  ])('says what happened for "%s", above the Connect button', async (word, role, title, detail) => {
    calendarServer({ week: noWeek('not_connected') })
    const { router } = renderCalendar(`/calendar?outlook=${word}`)

    await screen.findByRole('button', { name: 'Connect Outlook calendar' })
    const box = note() as HTMLElement
    expect(box).toHaveAttribute('role', role)
    expect(box).toHaveAttribute('data-result', word)
    expect(within(box).getByText(title)).toBeInTheDocument()
    expect(within(box).getByText(detail)).toBeInTheDocument()
    expect(router.state.location.search).toBe('')
    // The note is above the prompt.
    const connect = screen.getByRole('button', { name: 'Connect Outlook calendar' })
    expect(box.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // No toast as well: it is said once.
    expect(screen.getAllByText(title)).toHaveLength(1)
  })

  it('says Calendar is not set up for "off", with no Connect button', async () => {
    calendarServer({ week: noWeek('off') })
    renderCalendar('/calendar?outlook=off')

    await screen.findByRole('heading', { level: 2, name: "Calendar isn't set up yet." })
    expect(note()).toHaveAttribute('role', 'status')
    expect(note()).toHaveTextContent("An admin needs to add Contour's Microsoft app.")
    expect(screen.queryByRole('button', { name: /Connect/ })).toBeNull()
  })

  it('closes the note, and never says it again on that page', async () => {
    calendarServer({ week: noWeek('not_connected') })
    const { user } = renderCalendar('/calendar?outlook=cancelled')

    await waitFor(() => {
      expect(note()).not.toBeNull()
    })
    await user.click(screen.getByRole('button', { name: 'Close this note' }))
    expect(note()).toBeNull()
    expect(screen.getByRole('button', { name: 'Connect Outlook calendar' })).toBeEnabled()
  })

  it('says nothing for a word it does not know, and still cleans the address', async () => {
    calendarServer()
    const { router } = renderCalendar('/calendar?outlook=__proto__')

    await screen.findByRole('button', { name: /^Northwind fit-out meeting/ })
    expect(note()).toBeNull()
    expect(screen.queryByText('Outlook connected.')).toBeNull()
    expect(router.state.location.search).toBe('')
  })

  it('keeps the rest of the address, like the week', async () => {
    const server = calendarServer()
    const { router } = renderCalendar(`/calendar?week=${NEXT_MONDAY}&outlook=cancelled`)

    await waitFor(() => {
      expect(router.state.location.search).toBe(`?week=${NEXT_MONDAY}`)
    })
    expect(note()).toHaveAttribute('data-result', 'cancelled')
    expect(
      await screen.findByRole('heading', { level: 2, name: '14 to 20 December 2026' }),
    ).toBeInTheDocument()
    expect(sentTo(server, 'GET', WEEK_PATH).at(-1)?.search.get('start')).toBe(NEXT_MONDAY)
  })
})
