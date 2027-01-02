/**
 * What we promised (PLAN-V41 T3-3, choice 35), on a meeting's row, on its own (the pre-read and the
 * brief use it so), and its three buttons. The fake server (`fixtures.ts`) keeps the promises
 * between requests. The date is 18 Nov 2026 in Melbourne. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { joinPromiseTask } from '@/api/hooks/promises'
import { queryKeys } from '@/api/query'
import { closeCard, openedCard } from '@/apps/assistant/card/store'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import MeetingsPage from '../meetings/index'
import {
  HEALTH,
  LOGISTICS,
  meetingWith,
  NOW,
  promise,
  promisesServer,
  refused,
  TASKS_NOT_CHECKED,
} from './fixtures'
import { WhatWePromised } from './what-we-promised'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
})

afterEach(() => {
  closeCard()
  toast.dismiss()
})

/** The promises on screen, without the one that is leaving. */
function rows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-slot="promise"]:not([inert])')]
}

const words = (): (string | null | undefined)[] =>
  rows().map((row) => row.querySelector('p')?.textContent)

function row(text: string): HTMLElement {
  const found = rows().find((one) => one.textContent?.includes(text))
  if (!found) throw new Error(`No promise says ${text}`)
  return found
}

const button = (name: RegExp, inside: HTMLElement): HTMLElement =>
  within(inside).getByRole('button', { name })

/** The Meetings page, and the first meeting's promises open. */
async function openOnRow() {
  const shown = renderWithProviders(<MeetingsPage />, { route: '/assistant/meetings' })
  const folds = await screen.findAllByRole('button', { name: /^\d+ promises?: Sample Logistics/ })
  await shown.user.click(folds[0])
  await waitFor(() => {
    expect(rows().length).toBeGreaterThan(0)
  })
  return shown
}

const folds = (): (string | null)[] =>
  screen.queryAllByRole('button', { name: /^\d+ promises?: / }).map((one) => one.textContent)

describe("a meeting's row", () => {
  it('says how many on each of the company’s meetings, and asks for the list once it is opened', async () => {
    const server = promisesServer({
      meetings: [meetingWith(LOGISTICS, 'm1'), meetingWith(LOGISTICS, 'm2'), meetingWith(HEALTH)],
    })
    const { user } = renderWithProviders(<MeetingsPage />, { route: '/assistant/meetings' })
    await screen.findAllByText('Sample Health Pty Ltd')
    // Sample Health was promised nothing: its row looks as it did.
    expect(folds()).toEqual([
      '3 promises: Sample Logistics Pty Ltd',
      '3 promises: Sample Logistics Pty Ltd',
    ])
    expect(server.sent('GET')).toHaveLength(0)

    const first = screen.getAllByRole('button', { name: /^3 promises/ })[0]
    await user.click(first)
    expect(first).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => {
      expect(words()).toEqual([
        'Send the revised floor plan',
        'Bring two options for the front desk',
        'Ask our builder about the power',
      ])
    })
    expect(screen.getByRole('list', { name: /^3 promises/ })).toBeVisible()
    expect(server.sent('GET').map((call) => call.search.get('company_key'))).toEqual(['101'])
  })

  it('shows when and where each was said, the day it names, and "Looks done" once its task is closed', async () => {
    promisesServer()
    await openOnRow()
    expect(row('revised floor plan')).toHaveTextContent('From your call on 11 Nov')
    expect(row('revised floor plan')).toHaveTextContent('By 20 Nov')
    expect(row('front desk')).toHaveTextContent("From Priya's meeting on 12 Nov")
    expect(row('front desk')).toHaveTextContent('Late, was due 16 Nov')
    expect(row('the power')).toHaveTextContent('Looks done')
    expect(row('the power')).not.toHaveTextContent('In HubSpot tasks')
    // One with a task gets no second one.
    expect(within(row('the power')).queryByRole('button', { name: /^Make it a task/ })).toBeNull()
    expect(screen.getByText('Written by AI')).toBeVisible()
  })

  it('opens the words that show it, one tap away', async () => {
    promisesServer()
    const { user } = await openOnRow()
    expect(screen.queryByText(/I'll send the revised floor plan by Friday/)).toBeNull()
    await user.click(button(/^From your call on 11 Nov: Send the revised/, row('revised floor')))
    expect(screen.getByText(/I'll send the revised floor plan by Friday/)).toBeVisible()
  })

  it('a click in what it opened never presses the meeting’s own button', async () => {
    const server = promisesServer()
    const { user } = await openOnRow()
    await user.click(within(row('front desk')).getByText('Bring two options for the front desk'))
    expect(server.calls.some((call) => call.method === 'POST')).toBe(false)
  })

  it('shows nothing with the helper off', async () => {
    promisesServer({ on: false })
    renderWithProviders(<MeetingsPage />, { route: '/assistant/meetings' })
    await screen.findByText('Sample Logistics Pty Ltd')
    expect(folds()).toEqual([])
    for (const more of document.querySelectorAll('[data-slot="row-more"]')) {
      expect(more).toBeEmptyDOMElement()
    }
  })

  it('follows the list when a teammate ticked one off since', async () => {
    const server = promisesServer()
    const { user } = renderWithProviders(<MeetingsPage />, { route: '/assistant/meetings' })
    const fold = await screen.findByRole('button', { name: /^3 promises/ })
    server.promises[LOGISTICS.key] = [promise('p1')]
    await user.click(fold)
    expect(await screen.findByRole('button', { name: /^1 promise:/ })).toBeVisible()
    expect(words()).toEqual(['Send the revised floor plan'])
  })

  it('says so when the list can’t be read, with Try again', async () => {
    const server = promisesServer({
      read: () => Response.json({ title: 'Something went wrong on our side' }, { status: 500 }),
    })
    const { user } = renderWithProviders(<MeetingsPage />, { route: '/assistant/meetings' })
    await user.click(await screen.findByRole('button', { name: /^3 promises/ }))
    expect(await screen.findByText("What we promised couldn't be loaded.")).toBeVisible()
    server.read = null
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(rows()).toHaveLength(3)
    })
  })

  it('shows the first 5, then all of them', async () => {
    const many = Array.from({ length: 7 }, (_, index) =>
      promise(`p${index}`, { words: `Send floor plan ${index + 1}` }),
    )
    promisesServer({ promises: { [LOGISTICS.key]: many } })
    const { user } = await openOnRow()
    expect(rows()).toHaveLength(5)
    await user.click(screen.getByRole('button', { name: /^Show all\s*7 promises$/ }))
    expect(rows()).toHaveLength(7)
  })
})

describe('Done and Not a promise', () => {
  it('takes it off at once, tells the server, and Undo puts it back where it was', async () => {
    const server = promisesServer()
    const { user } = await openOnRow()
    await user.click(button(/^Done: Bring two options/, row('front desk')))
    expect(words()).toEqual(['Send the revised floor plan', 'Ask our builder about the power'])
    expect(folds()).toEqual(['2 promises: Sample Logistics Pty Ltd'])
    expect(await screen.findByText('Done: Bring two options for the front desk')).toBeVisible()
    await waitFor(() => {
      expect(server.sent('PATCH')).toHaveLength(1)
    })
    expect(server.sent('PATCH')[0]).toMatchObject({
      path: '/api/v1/companies/promises/p2',
      body: { state: 'done' },
    })

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(words()).toEqual([
      'Send the revised floor plan',
      'Bring two options for the front desk',
      'Ask our builder about the power',
    ])
    expect(folds()).toEqual(['3 promises: Sample Logistics Pty Ltd'])
    await waitFor(() => {
      expect(server.sent('PATCH').at(-1)?.body).toEqual({ state: 'open' })
    })
    expect(await screen.findByText('Undone. The promise is back.')).toBeVisible()
    expect(server.promises[LOGISTICS.key]?.every((one) => one.state === 'open')).toBe(true)
    // On it again, never at the top of the page with the message's button.
    expect(button(/^From /, row('front desk'))).toHaveFocus()
  })

  it('an Undo of the last one brings the list back, still open', async () => {
    promisesServer({ promises: { [LOGISTICS.key]: [promise('p1')] } })
    const { user } = await openOnRow()
    await user.click(button(/^Done/, row('revised floor')))
    await waitFor(() => {
      expect(folds()).toEqual([])
    })
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(folds()).toEqual(['1 promise: Sample Logistics Pty Ltd'])
    expect(words()).toEqual(['Send the revised floor plan'])
    await waitFor(() => {
      expect(button(/^From /, row('revised floor'))).toHaveFocus()
    })
  })

  it('"Not a promise" takes it off as well', async () => {
    const server = promisesServer()
    const { user } = await openOnRow()
    await user.click(button(/^Not a promise: Send the revised/, row('revised floor')))
    expect(words()).not.toContain('Send the revised floor plan')
    await waitFor(() => {
      expect(server.sent('PATCH')[0]?.body).toEqual({ state: 'not_a_promise' })
    })
    expect(await screen.findByText('Not a promise: Send the revised floor plan')).toBeVisible()
  })

  it('puts it back and says why when the server says no', async () => {
    promisesServer({
      decide: () =>
        refused(403, 'viewer_read_only', 'You can look, not change', 'Ask an admin to change it.'),
    })
    const { user } = await openOnRow()
    await user.click(button(/^Done: Send the revised/, row('revised floor')))
    expect(
      await screen.findByText('Not saved. The promise is still on the list.'),
    ).toBeInTheDocument()
    expect(words()[0]).toBe('Send the revised floor plan')
    expect(folds()).toEqual(['3 promises: Sample Logistics Pty Ltd'])
  })

  it('an Undo pressed before the server answers follows its answer', async () => {
    let answer: (response: Response) => void = () => undefined
    const server = promisesServer({
      decide: () =>
        new Promise<Response>((resolve) => {
          answer = resolve
        }),
    })
    const { user } = await openOnRow()
    await user.click(button(/^Done: Send the revised/, row('revised floor')))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(words()[0]).toBe('Send the revised floor plan')
    expect(server.sent('PATCH')).toHaveLength(1)
    server.decide = null
    answer(Response.json(promise('p1', { state: 'done' })))
    await waitFor(() => {
      expect(server.sent('PATCH').map((call) => call.body)).toEqual([
        { state: 'done' },
        { state: 'open' },
      ])
    })
    expect(words()[0]).toBe('Send the revised floor plan')
  })

  it('says that its task in HubSpot stays open, when it has one', async () => {
    promisesServer({ promises: { [LOGISTICS.key]: [promise('p1', { task_state: 'open' })] } })
    const { user } = await openOnRow()
    expect(row('revised floor')).toHaveTextContent('In HubSpot tasks')
    await user.click(button(/^Done/, row('revised floor')))
    expect(await screen.findByText('Its task in HubSpot stays open.')).toBeVisible()
  })

  it('hands the focus to the next one, then to the one before, then to the meeting', async () => {
    promisesServer()
    const { user } = await openOnRow()
    button(/^Done/, row('front desk')).focus()
    await user.keyboard('{Enter}')
    expect(document.activeElement).toHaveAccessibleName(/^From your call.*Ask our builder/)
    button(/^Done/, row('the power')).focus()
    await user.keyboard('{Enter}')
    expect(document.activeElement).toHaveAccessibleName(/^From your call.*Send the revised/)
    button(/^Done/, row('revised floor')).focus()
    await user.keyboard('{Enter}')
    // None is left: the fold goes, and the focus is on the meeting's own button.
    await waitFor(() => {
      expect(folds()).toEqual([])
    })
    expect(document.activeElement).toHaveAccessibleName(/^Draft it.*Sample Logistics/)
  })
})

describe('Make it a task', () => {
  it('opens the app’s own task card, filled in from the promise', async () => {
    promisesServer()
    const { user } = await openOnRow()
    await user.click(button(/^Make it a task/, row('front desk')))
    const card = openedCard()
    expect(card?.kind === 'draft' ? card.draft : null).toMatchObject({
      action: 'task',
      kind: 'todo',
      company: { found: LOGISTICS },
      subject: 'Bring two options for the front desk',
      // Its day has passed, so today.
      due: '2026-11-18',
      promiseId: 'p2',
    })
  })

  it('joins the promise to its task once HubSpot has it, and the focus goes to Done', async () => {
    const server = promisesServer()
    const { user, queryClient } = await openOnRow()
    const make = button(/^Make it a task/, row('revised floor'))
    make.focus()
    await user.keyboard('{Enter}')
    closeCard()
    make.focus()
    await joinPromiseTask(queryClient, 'p1', 'w-1')
    await waitFor(() => {
      expect(row('revised floor')).toHaveTextContent('In HubSpot tasks')
    })
    expect(
      within(row('revised floor')).queryByRole('button', { name: /^Make it a task/ }),
    ).toBeNull()
    expect(document.activeElement).toHaveAccessibleName('Done: Send the revised floor plan')
    expect(server.sent('PUT')[0]).toMatchObject({
      path: '/api/v1/companies/promises/p1/task',
      body: { write_id: 'w-1' },
    })
  })

  it('says nothing when the two can’t be joined, and offers the task again', async () => {
    promisesServer({
      join: () => refused(422, 'promise_task_unknown', 'No task', 'That task was not made here.'),
    })
    const { queryClient } = await openOnRow()
    await joinPromiseTask(queryClient, 'p1', 'w-1')
    await waitFor(() => {
      expect(button(/^Make it a task/, row('revised floor'))).toBeVisible()
    })
    expect(screen.queryByText('That task was not made here.')).toBeNull()
  })
})

describe('with its own heading', () => {
  const part = () => document.querySelector('[data-slot="what-we-promised"]')
  const onPreRead = (
    <WhatWePromised companyKey={LOGISTICS.key} companyName={LOGISTICS.name} level={2} />
  )

  it('lists them under "What we promised"', async () => {
    promisesServer()
    renderWithProviders(onPreRead)
    expect(await screen.findByRole('heading', { level: 2, name: 'What we promised' })).toBeVisible()
    expect(rows()).toHaveLength(3)
  })

  it('says it in the server’s own words when HubSpot is too slow for the tasks', async () => {
    promisesServer({ sentence: TASKS_NOT_CHECKED })
    renderWithProviders(onPreRead)
    expect(await screen.findByText(TASKS_NOT_CHECKED)).toBeVisible()
    expect(rows()).toHaveLength(3)
  })

  it.each([
    ['the helper is off', { on: false }],
    ['nothing was promised', { promises: {} }],
  ])('shows nothing when %s, not even the heading', async (_, changes) => {
    const server = promisesServer(changes)
    const { container } = renderWithProviders(onPreRead)
    await waitFor(() => {
      expect(server.sent('GET')).toHaveLength(1)
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(part()).toBeNull()
    expect(container.textContent).toBe('')
  })

  it('asks nothing and shows nothing without the Meetings tick', async () => {
    const server = promisesServer({ features: ['calendar.book'] })
    const { queryClient, container } = renderWithProviders(onPreRead)
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.auth.me())).toBeDefined()
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(server.sent('GET')).toHaveLength(0)
    expect(container.textContent).toBe('')
  })

  it('lets a Viewer read them, and the words that show them, with no buttons', async () => {
    promisesServer({ role: 'viewer' })
    const { user } = renderWithProviders(onPreRead)
    await screen.findByRole('heading', { name: 'What we promised' })
    await user.click(screen.getByRole('button', { name: /^From your call.*Send the revised/ }))
    expect(screen.getByText(/I'll send the revised floor plan by Friday/)).toBeVisible()
    for (const name of [/^Done/, /^Make it a task/, /^Not a promise/]) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
  })

  it('says so quietly when they can’t be read, and Try again reads them', async () => {
    const server = promisesServer({
      read: () => Response.json({ title: 'Something went wrong on our side' }, { status: 500 }),
    })
    const { user } = renderWithProviders(onPreRead)
    expect(await screen.findByText(/What we promised couldn't be loaded\./)).toBeVisible()
    server.read = null
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'What we promised' })).toBeVisible()
  })

  it('shows nothing for a company that is gone: there is nothing to try again', async () => {
    const server = promisesServer({
      read: () =>
        refused(404, 'company_not_found', "We can't find that company", 'It may be gone.'),
    })
    const { container } = renderWithProviders(onPreRead)
    await waitFor(() => {
      expect(server.sent('GET')).toHaveLength(1)
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(container.textContent).toBe('')
  })
})

describe('the counts', () => {
  it('a booking or a Sync reads the promises again with the meetings', () => {
    const client = createTestQueryClient()
    client.setQueryData([...queryKeys.companies.meetings(), 'promises', '101', 50], {})
    void client.invalidateQueries({ queryKey: queryKeys.companies.meetings() })
    expect(
      client.getQueryState([...queryKeys.companies.meetings(), 'promises', '101', 50])
        ?.isInvalidated,
    ).toBe(true)
  })
})
