/**
 * "Try again" on the Calendar tab keeps the focus (PLAN-V41 T2-11, the browser round's 15e), in each
 * place that has it: the line over the days, the message in the days' place, Table and Board.
 *
 * - **While it works** the message stays, and the focus on its button, which takes no second press.
 * - **When the days come** their heading has the focus, never the top of the page.
 * - **When it fails again** the focus is still on the button, and a screen reader hears that it did.
 */
import { act, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import {
  browserIn,
  calendarServer,
  outlookDown,
  RANGE_PATH,
  refused,
  sentTo,
  WEEK_PATH,
  WITH_MEETINGS,
} from './fake-server'
import { MELBOURNE, NOW } from './fixtures'
import CalendarPage from './index'

/** The reads that fail, each until it is let through. */
type Down = Set<string>

/** The page with these reads down. Once `hold` is called, they wait until `release`. */
function open(address: string, features: string[], down: Down) {
  let waiting: Promise<void> | null = null
  let release = (): void => undefined
  const server = calendarServer({
    features,
    routes: async ({ path }) => {
      if (path !== WEEK_PATH && path !== RANGE_PATH) return undefined
      await waiting
      if (!down.has(path)) return undefined
      return path === WEEK_PATH ? outlookDown() : refused(500, 'broken', 'Broken', 'It broke.')
    },
  })
  const router = createMemoryRouter([{ path: '/calendar', element: <CalendarPage /> }], {
    initialEntries: [address],
  })
  const { user } = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return {
    user,
    asked: (path: string) => sentTo(server, 'GET', path).length,
    hold: () => {
      waiting = new Promise((done) => {
        release = done
      })
    },
    release: () => {
      release()
      waiting = null
    },
  }
}

const tryAgain = (): Promise<HTMLElement> =>
  screen.findByRole('button', { name: 'Try again' }, { timeout: 15_000 })
const heading = (): HTMLElement =>
  screen.getByRole('heading', { level: 2, name: '7 to 13 December 2026' })
const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
})

afterEach(() => {
  window.localStorage.clear()
})

const OUTLOOK = "Outlook didn't answer, so only client meetings show."
const OURS = "Your client meetings couldn't be loaded, so only Outlook's events show."
const WEEK = "Your week couldn't be loaded."
const LIST = "The client meetings couldn't be loaded."

describe.each([
  ['Outlook’s line', '/calendar', WITH_MEETINGS, [WEEK_PATH], OUTLOOK],
  ['our own line', '/calendar', WITH_MEETINGS, [RANGE_PATH], OURS],
  ['nothing came', '/calendar', WITH_MEETINGS, [WEEK_PATH, RANGE_PATH], WEEK],
  ['without the Meetings tick', '/calendar', ['calendar.book'], [WEEK_PATH], WEEK],
  ['Table', '/calendar?look=table', WITH_MEETINGS, [RANGE_PATH], LIST],
  ['Board', '/calendar?look=board', WITH_MEETINGS, [RANGE_PATH], LIST],
])('%s', (_, address, features, paths, words) => {
  it('has the focus while it works, then the days’ heading has it', async () => {
    const down: Down = new Set(paths)
    const { user, asked, hold, release } = open(address, features, down)
    const button = await tryAgain()
    expect(screen.getByText(words)).toBeInTheDocument()
    button.focus()

    hold()
    down.clear()
    await user.keyboard('{Enter}')
    await pass(1_000)
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('Trying again.')).toBeInTheDocument()
    expect(screen.getByText(words)).toBeInTheDocument()
    const before = paths.map(asked)
    await user.keyboard('{Enter}')
    await pass(1_000)
    expect(paths.map(asked)).toEqual(before)

    release()
    await waitFor(() => {
      expect(button).not.toBeInTheDocument()
    })
    expect(screen.queryByText(words)).toBeNull()
    expect(heading()).toHaveFocus()
  })

  it('keeps it when it fails again', async () => {
    const { user, hold, release } = open(address, features, new Set(paths))
    const button = await tryAgain()
    button.focus()
    hold()
    await user.keyboard('{Enter}')
    await pass(1_000)
    release()
    await waitFor(
      () => {
        expect(button).not.toHaveAttribute('aria-disabled')
      },
      { timeout: 15_000 },
    )
    expect(button).toHaveFocus()
    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.getByText("That didn't work.")).toBeInTheDocument()
  })
})

it('only one of two comes back: the days’ heading has the focus, and a line says the rest', async () => {
  const down: Down = new Set([WEEK_PATH, RANGE_PATH])
  const { user, hold, release } = open('/calendar', WITH_MEETINGS, down)
  const button = await tryAgain()
  button.focus()
  hold()
  down.delete(RANGE_PATH)
  await user.keyboard('{Enter}')
  await pass(1_000)
  release()
  expect(await screen.findByText(OUTLOOK)).toBeInTheDocument()
  expect(heading()).toHaveFocus()
})

it('the focus stays where the person took it meanwhile', async () => {
  const down: Down = new Set([WEEK_PATH])
  const { user, hold, release } = open('/calendar', WITH_MEETINGS, down)
  const button = await tryAgain()
  hold()
  down.clear()
  await user.click(button)
  const summary = screen.getByRole('button', { name: 'Summary' })
  summary.focus()
  release()
  await waitFor(() => {
    expect(screen.queryByText(OUTLOOK)).toBeNull()
  })
  expect(summary).toHaveFocus()
})
