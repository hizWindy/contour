/**
 * A deal page's buttons (PLAN-V32 T2-5, choice 18), against the fake backend (`fake-server.ts`), at
 * a laptop's width (1440px) and a phone's (390px):
 *
 * - one Navy button, "Do this week"'s, that follows its kind; every other one an outline;
 * - Draft the email opens the suggested email, brings it into view and puts the focus in it; with
 *   no email it is Make it a task, an email task;
 * - Make it a task: the step as one task (its words, its why, due today), its preview and its send
 *   under one Idempotency-Key, and the focus back on the button that opened it;
 * - Call opens call prep; without call prep it is Make it a task, a call task;
 * - Fill in HubSpot: the preview, 5 seconds with Undo, one send, Copy while writing is off, and the
 *   row's own words after; a field off the fill list opens the deal in HubSpot (each row in the
 *   gaps, PLAN-V40 T3-2, once Show opens them; Send to {owner} is `gaps.test.tsx`);
 * - what a Viewer and an account with no HubSpot user see.
 *
 * The page's parts and the review's states are `deal-page.test.tsx`. The clock is 12:00 pm on
 * Monday 30 Nov 2026 in Melbourne. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { todayKey } from '@/api/hooks/assistant'
import { queryKeys } from '@/api/query'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import DealPage from './deal-page'
import { DEALS_PATH, dealServer, sentTo, TASKS_PATH, WORDS } from './fake-server'
import {
  AMBER,
  dealPage,
  fillsOut,
  GREEN,
  oldReview,
  readyReview,
  RED,
  RED_ID,
  REVIEW_ID,
  sampleDeal,
  sampleReview,
  WRITE_ID,
} from './fixtures'

/** 12:00 pm on Monday 30 Nov 2026 in Melbourne (+11:00). */
const NOW = new Date('2026-11-30T01:00:00Z')

const RED_PAGE = `${DEALS_PATH}/${RED_ID}`
const PREVIEW = `${RED_PAGE}/fills/preview`
const FILLS = `${RED_PAGE}/fills`
const TASK_PREVIEW = `${TASKS_PATH}/preview`

const CLAUDE_WEEK = 'Call the CFO before the board meets on Friday.'
const QUICK_WEEK = 'Call the main contact this week'
const SAMPLE_NAME = 'Northwind Logistics Sydney office'

/** A step as the task it becomes: due today in Melbourne, on the company and the deal. */
function taskOf(subject: string, kind: 'call' | 'email' | 'todo', body = '') {
  return { company_key: '201', subject, body, due: '2026-11-30', kind, deal_id: RED_ID }
}

/** A clock that moves only when the test says. */
function exactClock(): void {
  startManualClock()
  vi.setSystemTime(NOW)
}

/** A clock that also moves by itself: for the 5-second hold, as Results' tests do. */
function easyClock(): void {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(NOW)
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function Stub({ what }: { what: string }) {
  const { pathname, search } = useLocation()
  return <h1>{`${what} ${pathname}${search}`}</h1>
}

/** A deal's page, opened from the list. */
function renderDeal(path = `/deals/${RED_ID}?owner=me`) {
  const router = createMemoryRouter(
    [
      { path: '/deals', element: <Stub what="The list" /> },
      { path: '/deals/:dealId', element: <DealPage /> },
      { path: '/companies/:key', element: <Stub what="A company" /> },
    ],
    { initialEntries: ['/deals', path], initialIndex: 1 },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

/** The sample deal (PLAN-V32 T2-4) in Me's list, with Claude's review of it ready. */
function sampleServer() {
  const sample = sampleDeal()
  return dealServer({
    deals: [sample.deal, AMBER, GREEN],
    pages: { [RED_ID]: sample },
    reviews: { [RED_ID]: sampleReview() },
    reads: 0,
  })
}

async function opened(name = 'Northwind fitout'): Promise<void> {
  await screen.findByRole('heading', { level: 1, name })
}

/** The left half of "Do this week": the action and its button. */
function action(): HTMLElement {
  const half = screen
    .getByRole('region', { name: 'Do this week' })
    .querySelector<HTMLElement>('[data-half=action]')
  if (!half) throw new Error('No left half')
  return half
}

/** Every Navy button on the page, links styled as buttons too. */
function navy(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-slot=button][data-variant=default]')]
}

/** One row of Next steps, by its step. */
function stepRow(text: string): HTMLElement {
  const steps = screen.getByRole('region', { name: 'Next steps' })
  const row = within(steps)
    .getAllByRole('listitem')
    .find((item) => item.textContent.startsWith(text))
  if (!row) throw new Error(`No step "${text}"`)
  return row
}

/** The gaps' one line (PLAN-V40 T3-2): the part, named by the server's sentence. */
function gapsPart(): HTMLElement {
  const part = document.querySelector<HTMLElement>('[data-slot=deal-gaps]')
  if (!part) throw new Error('No gaps')
  return part
}

/** Show: the gaps' groups open in place. */
async function openGaps(user: { click: (element: Element) => Promise<void> }): Promise<void> {
  await user.click(within(gapsPart()).getByRole('button', { name: 'Show' }))
}

/** One row of the gaps' groups, by its field, once they are open. */
function gapRow(field: string): HTMLElement {
  const row = gapsPart().querySelector<HTMLElement>(`[data-field=${field}]`)
  if (!row) throw new Error(`No row for ${field}`)
  return row
}

function readyWithout(change: 'email'): ReturnType<typeof readyReview> {
  const ready = readyReview()
  if (!ready.review) throw new Error('No review')
  return readyReview({ review: { ...ready.review, [change]: null } })
}

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file.
  toast.dismiss()
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])("a deal page's buttons, on %s", (_width, size) => {
  it("has one Navy button, Do this week's, and each step's button follows its kind", async () => {
    size()
    exactClock()
    dealServer({ reviews: { [RED_ID]: readyReview() } })
    renderDeal()
    await opened()

    // This week is a call: its Navy "Call" opens call prep, and names the step for a screen reader.
    const call = within(action()).getByRole('link', { name: 'Call' })
    expect(navy()).toEqual([call])
    expect(call).toHaveAttribute('href', '/companies/201?prep=1')
    expect(call).toHaveAccessibleDescription(CLAUDE_WEEK)

    // Each next step has its own outline button, by its kind.
    const walk = within(stepRow('Book a site walk with the CFO.')).getByRole('button', {
      name: 'Make it a task',
    })
    expect(walk).toHaveAttribute('data-variant', 'outline')
    expect(walk).toHaveAccessibleDescription('Book a site walk with the CFO.')
    const plan = within(stepRow('Send the revised floor plan.')).getByRole('button', {
      name: 'Draft the email',
    })
    expect(plan).toHaveAttribute('data-variant', 'outline')
    // Review again stays as quiet as before: an outline.
    expect(screen.getByRole('button', { name: 'Review again' })).toHaveAttribute(
      'data-variant',
      'outline',
    )
  })

  it("before Claude's review, the quick This week's button follows the deal's row", async () => {
    size()
    exactClock()
    const server = dealServer({ pages: { [RED_ID]: { deal: { ...RED, next_step: 'open' } } } })
    const { user } = renderDeal()
    await opened()
    expect(within(action()).getByText(QUICK_WEEK)).toBeInTheDocument()
    // Not "Call now" on the list: a to-do task, with the action's words.
    const task = within(action()).getByRole('button', { name: 'Make it a task' })
    expect(navy()).toEqual([task])
    await user.click(task)
    await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
    await waitFor(() => {
      expect(sentTo(server, 'POST', TASK_PREVIEW)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', TASK_PREVIEW)[0]?.body).toEqual(taskOf(QUICK_WEEK, 'todo'))
  })

  it('before Claude\'s review, a deal marked "Call now" gets Call', async () => {
    size()
    exactClock()
    dealServer()
    renderDeal()
    await opened()
    const call = within(action()).getByRole('link', { name: 'Call' })
    expect(navy()).toEqual([call])
    expect(call).toHaveAttribute('href', '/companies/201?prep=1')
  })

  it("Call opens call prep for the deal's company", async () => {
    size()
    exactClock()
    dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user, router } = renderDeal()
    await opened()
    await user.click(within(action()).getByRole('link', { name: 'Call' }))
    expect(
      await screen.findByRole('heading', { name: 'A company /companies/201?prep=1' }),
    ).toBeInTheDocument()
    expect(router.state.location.search).toBe('?prep=1')
  })

  it('without call prep, Call is Make it a task: a call task with the step', async () => {
    size()
    exactClock()
    // The Deals tick alone: no call prep.
    const server = dealServer({ signIn: 'staff', reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    await waitFor(() => {
      expect(sentTo(server, 'GET', '/api/v1/auth/me')).toHaveLength(1)
    })
    expect(screen.queryByRole('link', { name: 'Call' })).toBeNull()
    const task = within(action()).getByRole('button', { name: 'Make it a task' })
    expect(navy()).toEqual([task])
    await user.click(task)
    await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
    await waitFor(() => {
      expect(sentTo(server, 'POST', TASK_PREVIEW)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', TASK_PREVIEW)[0]?.body).toEqual(taskOf(CLAUDE_WEEK, 'call'))
  })

  it('Draft the email opens the suggested email, brings it into view and puts the focus in it', async () => {
    size()
    exactClock()
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    sampleServer()
    const { user } = renderDeal()
    await opened(SAMPLE_NAME)
    const name = screen.getByRole('button', { name: 'Suggested email' })
    expect(name).toHaveAttribute('aria-expanded', 'false')

    // This week is an email: the Navy button.
    const draft = within(action()).getByRole('button', { name: 'Draft the email' })
    expect(navy()).toEqual([draft])
    await user.click(draft)
    const email = screen.getByRole('region', { name: 'Suggested email' })
    expect(name).toHaveAttribute('aria-expanded', 'true')
    expect(within(email).getByText('Northwind Logistics: your Sydney office')).toBeInTheDocument()
    expect(email).toHaveFocus()
    expect(scrolled.mock.contexts).toContain(email)

    // A step's Draft the email, with the email already open, goes to it again.
    act(() => {
      draft.focus()
    })
    scrolled.mockClear()
    await user.click(
      within(stepRow('Send the revised proposal with a Green Star option.')).getByRole('button', {
        name: 'Draft the email',
      }),
    )
    expect(email).toHaveFocus()
    expect(scrolled.mock.contexts).toContain(email)
  })

  it('with no suggested email, Draft the email is Make it a task: an email task with the step', async () => {
    size()
    exactClock()
    const server = dealServer({ reviews: { [RED_ID]: readyWithout('email') } })
    const { user } = renderDeal()
    await opened()
    expect(screen.queryByRole('button', { name: 'Suggested email' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Draft the email' })).toBeNull()
    await user.click(
      within(stepRow('Send the revised floor plan.')).getByRole('button', {
        name: 'Make it a task',
      }),
    )
    await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
    await waitFor(() => {
      expect(sentTo(server, 'POST', TASK_PREVIEW)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', TASK_PREVIEW)[0]?.body).toEqual(
      taskOf('Send the revised floor plan.', 'email'),
    )
  })

  it('Make it a task: the step as one task, its preview and its send under one Idempotency-Key', async () => {
    size()
    easyClock()
    const server = dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    const button = within(stepRow('Book a site walk with the CFO.')).getByRole('button', {
      name: 'Make it a task',
    })

    await user.click(button)
    const dialog = await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
    await waitFor(() => {
      expect(sentTo(server, 'POST', TASK_PREVIEW)).toHaveLength(1)
    })
    const [preview] = sentTo(server, 'POST', TASK_PREVIEW)
    // Its words as the subject, its why as the body.
    expect(preview?.body).toEqual(
      taskOf(
        'Book a site walk with the CFO.',
        'todo',
        'The CFO asked to see the space on the 12 Nov call.',
      ),
    )
    const key = preview?.headers.get('Idempotency-Key') ?? ''
    expect(key).not.toBe('')

    await user.click(await within(dialog).findByRole('button', { name: 'Add the task' }))
    expect(
      within(dialog).getByText('Adding the task in 5 s.', { selector: '[aria-hidden]' }),
    ).toBeVisible()
    expect(sentTo(server, 'POST', TASKS_PATH)).toHaveLength(0)
    await wait(5000)
    await waitFor(() => {
      expect(sentTo(server, 'POST', TASKS_PATH)).toHaveLength(1)
    })
    const [added] = sentTo(server, 'POST', TASKS_PATH)
    expect(added?.body).toEqual(preview?.body)
    expect(added?.headers.get('Idempotency-Key')).toBe(key)
    expect(await within(dialog).findByRole('heading', { name: 'Task added' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(button).toHaveFocus()
    })

    // A new open is a new task: a new key.
    await user.click(button)
    await waitFor(() => {
      expect(sentTo(server, 'POST', TASK_PREVIEW)).toHaveLength(2)
    })
    expect(sentTo(server, 'POST', TASK_PREVIEW)[1]?.headers.get('Idempotency-Key')).not.toBe(key)
  })

  it('a review saved before PLAN-V32 has no kinds: its This week and steps are to-do tasks', async () => {
    size()
    exactClock()
    const server = dealServer({ reviews: { [RED_ID]: oldReview() } })
    const { user } = renderDeal()
    await opened()
    const main = within(action()).getByRole('button', { name: 'Make it a task' })
    expect(navy()).toEqual([main])
    expect(screen.queryByRole('button', { name: 'Draft the email' })).toBeNull()
    await user.click(
      within(stepRow('Send the revised floor plan.')).getByRole('button', {
        name: 'Make it a task',
      }),
    )
    await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
    await waitFor(() => {
      expect(sentTo(server, 'POST', TASK_PREVIEW)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', TASK_PREVIEW)[0]?.body).toEqual(
      taskOf('Send the revised floor plan.', 'todo'),
    )
  })

  it('Esc or Cancel on Make it a task puts the focus back on the button that opened it (WCAG 2.4.3)', async () => {
    size()
    easyClock()
    dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    // A step's button, then the email's own, once its part is open.
    await user.click(screen.getByRole('button', { name: 'Suggested email' }))
    const email = screen.getByRole('region', { name: 'Suggested email' })
    const buttons = [
      within(stepRow('Book a site walk with the CFO.')).getByRole('button', {
        name: 'Make it a task',
      }),
      within(email).getByRole('button', { name: 'Make it a task' }),
    ]
    for (const button of buttons) {
      act(() => {
        button.focus()
      })
      await user.keyboard('{Enter}')
      await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('alertdialog')).toBeNull()
      })
      await waitFor(() => {
        expect(button).toHaveFocus()
      })

      await user.keyboard('{Enter}')
      const dialog = await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => {
        expect(screen.queryByRole('alertdialog')).toBeNull()
      })
      await waitFor(() => {
        expect(button).toHaveFocus()
      })
    }
  })

  it('Fill in HubSpot: the preview, 5 seconds with Undo, and Undo sends nothing; then one send', async () => {
    size()
    easyClock()
    const server = dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    await openGaps(user)
    // A fill for a field this stage doesn't need keeps its row, under "Also from the calls".
    const row = gapRow('second_contact_talked_to')
    expect(row.closest('section')).toHaveAccessibleName('Also from the calls')
    expect(within(row).getByText('Second contact talked to')).toBeInTheDocument()
    expect(within(row).getByText('Yes')).toBeInTheDocument()
    expect(within(row).getByText('the call on 12 Nov 2026')).toBeInTheDocument()

    await user.click(within(row).getByRole('button', { name: 'Fill in HubSpot' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await waitFor(() => {
      expect(sentTo(server, 'POST', PREVIEW)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', PREVIEW)[0]?.body).toEqual({ review_id: REVIEW_ID })
    const fields = await within(dialog).findByRole('list', { name: 'The fields' })
    expect(within(fields).getByText('Will be filled')).toBeInTheDocument()
    expect(within(fields).getByText('Second contact talked to:')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Update HubSpot' }))
    expect(
      within(dialog).getByText('Updating HubSpot in 5 s.', { selector: '[aria-hidden]' }),
    ).toBeVisible()
    const undo = within(dialog).getByRole('button', { name: 'Undo' })
    expect(undo).toHaveFocus()
    await wait(2000)
    expect(sentTo(server, 'POST', FILLS)).toHaveLength(0)

    await user.click(undo)
    await wait(6000)
    expect(sentTo(server, 'POST', FILLS)).toHaveLength(0)
    const send = within(dialog).getByRole('button', { name: 'Update HubSpot' })
    expect(send).toHaveFocus()

    await user.click(send)
    await wait(5000)
    await waitFor(() => {
      expect(sentTo(server, 'POST', FILLS)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', FILLS)[0]?.body).toEqual({ write_id: WRITE_ID })
    expect(
      await within(dialog).findByRole('heading', { name: 'HubSpot is updated' }),
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))

    // The deal is read again: the row says it was written, and has nothing left to fill.
    await waitFor(() => {
      expect(
        within(gapRow('second_contact_talked_to')).getByText('Written to HubSpot'),
      ).toBeInTheDocument()
    })
    expect(
      within(gapRow('second_contact_talked_to')).queryByRole('button', {
        name: 'Fill in HubSpot',
      }),
    ).toBeNull()
    expect(sentTo(server, 'POST', FILLS)).toHaveLength(1)
  })

  it("until updating deals is on, Fill in HubSpot's preview says so in the server's words, with Copy", async () => {
    size()
    easyClock()
    const preview = fillsOut()
    const server = dealServer({
      reviews: { [RED_ID]: readyReview() },
      preview: fillsOut({
        can_write: false,
        waiting_for: WORDS.updatesOff,
        write_id: null,
        status: null,
        fills: preview.fills.map((line) => ({ ...line, state: 'unchecked' })),
      }),
    })
    const { user } = renderDeal()
    await opened()
    await openGaps(user)
    await user.click(
      within(gapRow('second_contact_talked_to')).getByRole('button', {
        name: 'Fill in HubSpot',
      }),
    )
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    expect(await within(dialog).findByText(WORDS.updatesOff)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Update HubSpot' })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'Copy the fields' }))
    expect(await navigator.clipboard.readText()).toBe('Second contact talked to: Yes')
    expect(sentTo(server, 'POST', FILLS)).toHaveLength(0)
  })

  it('Esc or Cancel on Fill in HubSpot puts the focus back on it (WCAG 2.4.3)', async () => {
    size()
    easyClock()
    dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    await openGaps(user)
    const button = within(gapRow('second_contact_talked_to')).getByRole('button', {
      name: 'Fill in HubSpot',
    })
    act(() => {
      button.focus()
    })
    await user.keyboard('{Enter}')
    await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })

    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })
  })

  it('a field off the fill list opens the deal in HubSpot, in a new tab', async () => {
    size()
    exactClock()
    dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    await openGaps(user)
    // Amount has a line from the calls and no fill; Close date has neither.
    expect(within(gapRow('amount')).getByText('No call names a budget yet.')).toBeInTheDocument()
    for (const field of ['amount', 'close_date']) {
      const row = gapRow(field)
      expect(within(row).queryByRole('button', { name: 'Fill in HubSpot' })).toBeNull()
      const link = within(row).getByRole('link', { name: /^Open in HubSpot/ })
      expect(link).toHaveAttribute('href', RED.hubspot_url)
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow')
      expect(link).toHaveTextContent('Open in HubSpot (opens in a new tab)')
    }
  })

  it('after Fill in HubSpot, the lists and Today are read again, for the new rating', async () => {
    size()
    easyClock()
    const server = dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user, queryClient } = renderDeal()
    // What other pages hold: the list a rating shows on, and Today's lines.
    const list = queryKeys.deals.list({ owner: 'me', limit: 50, offset: 0 })
    queryClient.setQueryData(list, dealPage())
    queryClient.setQueryData(todayKey(), { parts: ['deals'], deal_steps: [] })
    await opened()
    await openGaps(user)
    await user.click(
      within(gapRow('second_contact_talked_to')).getByRole('button', {
        name: 'Fill in HubSpot',
      }),
    )
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await within(dialog).findByRole('list', { name: 'The fields' })
    expect(queryClient.getQueryState(list)?.isInvalidated).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Update HubSpot' }))
    await wait(5000)
    await waitFor(() => {
      expect(sentTo(server, 'POST', FILLS)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(queryClient.getQueryState(list)?.isInvalidated).toBe(true)
    })
    expect(queryClient.getQueryState(todayKey())?.isInvalidated).toBe(true)
  })

  it('a Viewer reads the whole page, with no button to act on it', async () => {
    size()
    exactClock()
    const server = dealServer({ signIn: 'viewer', reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    await waitFor(() => {
      expect(sentTo(server, 'GET', '/api/v1/auth/me')).toHaveLength(1)
    })
    expect(within(action()).getByText(CLAUDE_WEEK)).toBeInTheDocument()
    expect(screen.getByText('Book a site walk with the CFO.')).toBeInTheDocument()
    expect(navy()).toEqual([])
    for (const name of ['Draft the email', 'Make it a task', 'Fill in HubSpot', 'Review again']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    expect(screen.queryByRole('link', { name: 'Call' })).toBeNull()
    // The gaps read, with no button: no Send to {owner}, and no row's.
    const gaps = screen.getByRole('region', { name: 'HubSpot needs 2 fixes: amount, close date.' })
    expect(within(gaps).queryByRole('button', { name: /^Send to/ })).toBeNull()
    await openGaps(user)
    expect(within(gaps).getAllByRole('listitem').length).toBeGreaterThan(0)
    expect(within(gaps).queryByRole('link', { name: /^Open in HubSpot/ })).toBeNull()
    expect(within(gaps).queryByRole('button', { name: 'Fill in HubSpot' })).toBeNull()
    // The email still reads, with Copy.
    await user.click(screen.getByRole('button', { name: 'Suggested email' }))
    const email = screen.getByRole('region', { name: 'Suggested email' })
    expect(within(email).getByRole('button', { name: 'Copy the email' })).toBeInTheDocument()
    expect(within(email).queryByRole('button', { name: 'Make it a task' })).toBeNull()
    // Next and Previous still go through the list.
    expect(screen.getByRole('button', { name: 'Next deal' })).toBeEnabled()
    await wait(3000)
    expect(server.sent.filter((one) => one.method === 'POST')).toEqual([])
  })

  it('an account with no HubSpot user gets no HubSpot link and no task; Fill in HubSpot still works', async () => {
    size()
    easyClock()
    const server = dealServer({ signIn: 'no_hubspot_user', reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    await waitFor(() => {
      expect(sentTo(server, 'GET', '/api/v1/auth/me')).toHaveLength(1)
    })
    // No link into HubSpot anywhere: not the deal's, not a call's.
    const intoHubSpot = screen
      .queryAllByRole('link')
      .filter((link) => (link.getAttribute('href') ?? '').includes('hubspot.com'))
    expect(intoHubSpot).toEqual([])
    // No task: the server refuses one without a HubSpot user. No Send to {owner} either. The
    // call, in words.
    expect(screen.queryByRole('button', { name: 'Make it a task' })).toBeNull()
    expect(within(gapsPart()).queryByRole('button', { name: /^Send to/ })).toBeNull()
    await openGaps(user)
    const row = gapRow('second_contact_talked_to')
    expect(within(row).getByText('the call on 12 Nov 2026')).toBeInTheDocument()

    await user.click(within(row).getByRole('button', { name: 'Fill in HubSpot' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await within(dialog).findByRole('list', { name: 'The fields' })
    expect(within(dialog).queryByRole('link')).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Update HubSpot' }))
    await wait(5000)
    expect(
      await within(dialog).findByRole('heading', { name: 'HubSpot is updated' }),
    ).toBeInTheDocument()
    expect(within(dialog).queryByRole('link', { name: /The deal in HubSpot/ })).toBeNull()
  })
})

describe('a deal page while the demo site hides the Assistant (PLAN-V39 T4-3, F3)', () => {
  it('offers no task, and the step still has its button and its words', async () => {
    asLaptop()
    exactClock()
    const server = dealServer({ hidden: ['assistant'], reviews: { [RED_ID]: readyReview() } })
    renderDeal()
    await opened()
    // The demo's answer is in: the buttons that make a task are gone, everywhere on the page.
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Make it a task' })).toBeNull()
    })
    // This week is a call, and call prep is still there: the page's one Navy button.
    const call = within(action()).getByRole('link', { name: 'Call' })
    expect(navy()).toEqual([call])
    expect(within(action()).getByText(CLAUDE_WEEK)).toBeInTheDocument()
    // A step that would be a task keeps its words, with no button. An email step keeps its own.
    const walk = stepRow('Book a site walk with the CFO.')
    expect(walk.querySelector('[data-slot=button]')).toBeNull()
    expect(walk).toHaveTextContent('Book a site walk with the CFO.')
    expect(
      within(stepRow('Send the revised floor plan.')).getByRole('button', {
        name: 'Draft the email',
      }),
    ).toBeInTheDocument()
    expect(sentTo(server, 'POST', TASK_PREVIEW)).toHaveLength(0)
  })

  it('says the quick step in words when a task was its only button', async () => {
    asLaptop()
    exactClock()
    dealServer({
      hidden: ['assistant'],
      pages: { [RED_ID]: { deal: { ...RED, next_step: 'open' } } },
    })
    renderDeal()
    await opened()
    expect(within(action()).getByText(QUICK_WEEK)).toBeInTheDocument()
    await waitFor(() => {
      expect(within(action()).queryByRole('button', { name: 'Make it a task' })).toBeNull()
    })
    expect(navy()).toEqual([])
  })

  it('keeps the suggested email, without its task button', async () => {
    asLaptop()
    exactClock()
    const server = sampleServer()
    server.hidden = ['assistant']
    const { user } = renderDeal()
    await opened(SAMPLE_NAME)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Make it a task' })).toBeNull()
    })
    await user.click(screen.getByRole('button', { name: 'Suggested email' }))
    const email = document.querySelector<HTMLElement>('#deal-email')
    expect(email).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Make it a task' })).toBeNull()
    expect(screen.getByRole('button', { name: /^Copy/ })).toBeInTheDocument()
  })

  it('on live nothing changes: a hidden list that names no project leaves the task', async () => {
    asLaptop()
    exactClock()
    dealServer({ pages: { [RED_ID]: { deal: { ...RED, next_step: 'open' } } } })
    renderDeal()
    await opened()
    const task = within(action()).getByRole('button', { name: 'Make it a task' })
    expect(navy()).toEqual([task])
  })
})
