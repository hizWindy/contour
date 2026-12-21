/**
 * The gaps on a deal's page (PLAN-V40 T3-2, choices 17 and 18), against the fake backend
 * (`fake-server.ts`), at a laptop's width (1440px) and a phone's (390px):
 *
 * - the one line, the server's ("HubSpot needs 4 fixes: …"), with Send to {owner} and Show;
 * - Show opens the three groups in place, by click and by keyboard, each row with its one button:
 *   Fill in HubSpot (today's flow) or Open in HubSpot;
 * - "HubSpot is up to date." in quiet text with nothing to fix;
 * - Send to {owner}: the check shows the task and its text, which stays in view through the
 *   5-second hold with Undo, then one send under the check's Idempotency-Key; a double press sends
 *   once; Copy while HubSpot writing is off; hidden for a Viewer and without a HubSpot user;
 * - every refusal in the server's own words, the list that changed during the hold (a new check,
 *   with a new key), and a task already on its way (the same key again);
 * - every AI line as plain text: no HTML, and no web address turned into a link.
 *
 * The clock is 12:00 pm on Monday 30 Nov 2026 in Melbourne. Made-up names only.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tasksKey, todayKey } from '@/api/hooks/assistant'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import DealPage from './deal-page'
import {
  DEALS_PATH,
  dealServer,
  GAPS_REFUSALS,
  GAPS_WAITING,
  sentTo,
  type DealServer,
  type GapsRefusal,
} from './fake-server'
import {
  AMBER,
  GREEN,
  newReview,
  RED,
  RED_ID,
  SAMPLE_REVIEW_ID,
  sampleDeal,
  sampleReview,
  UP_TO_DATE,
} from './fixtures'

/** 12:00 pm on Monday 30 Nov 2026 in Melbourne (+11:00). */
const NOW = new Date('2026-11-30T01:00:00Z')

const GAPS = `${DEALS_PATH}/${RED_ID}/gaps`
const GAPS_PREVIEW = `${GAPS}/preview`
const FILLS_PREVIEW = `${DEALS_PATH}/${RED_ID}/fills/preview`
const FILLS = `${DEALS_PATH}/${RED_ID}/fills`
const SAMPLE_NAME = 'Northwind Logistics Sydney office'

/** The sample deal's one line and its task, as the server words them. */
const SAMPLE_GAPS = 'HubSpot needs 4 fixes: next step, decision maker tagged, overview, close date.'
const SAMPLE_SUBJECT = 'Fix 4 things on Northwind Logistics Sydney office in HubSpot'
const SAMPLE_BODY = [
  'Missing:',
  '- Next step. Empty. Needed at this stage.',
  '- Decision maker tagged. Empty. Needed at this stage.',
  '',
  'Not updated for a while:',
  '- Deal overview. Last changed 4 Aug, 3 months ago.',
  '',
  "Doesn't match:",
  '- Close date. HubSpot says 15 Dec. On the 19 Oct call Tom said the board signs the lease in February.',
].join('\n')

/** A clock that moves only when the test says. */
function exactClock(): void {
  startManualClock()
  vi.setSystemTime(NOW)
}

/** A clock that also moves by itself: for the 5-second hold. */
function easyClock(): void {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(NOW)
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function renderDeal() {
  const router = createMemoryRouter(
    [
      { path: '/deals', element: <h1>The list</h1> },
      { path: '/deals/:dealId', element: <DealPage /> },
    ],
    { initialEntries: ['/deals', `/deals/${RED_ID}?owner=me`], initialIndex: 1 },
  )
  return renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
}

/** The sample deal (Priya Nair's) in Me's list, with its review ready. */
function sampleServer(changes: Partial<DealServer> = {}) {
  const sample = sampleDeal()
  return dealServer({
    deals: [sample.deal, AMBER, GREEN],
    pages: { [RED_ID]: sample },
    reviews: { [RED_ID]: sampleReview() },
    reads: 0,
    ...changes,
  })
}

async function opened(name = SAMPLE_NAME): Promise<void> {
  await screen.findByRole('heading', { level: 1, name })
}

function gapsPart(): HTMLElement {
  const part = document.querySelector<HTMLElement>('[data-slot=deal-gaps]')
  if (!part) throw new Error('No gaps')
  return part
}

/** One open group's rows, each as "Label: words". */
function rowsOf(group: HTMLElement): string[] {
  return within(group)
    .getAllByRole('listitem')
    .map(
      (row) =>
        `${row.firstChild?.textContent ?? ''}: ${row.querySelector('p span')?.textContent ?? ''}`,
    )
}

function row(field: string): HTMLElement {
  const found = gapsPart().querySelector<HTMLElement>(`[data-field=${field}]`)
  if (!found) throw new Error(`No row for ${field}`)
  return found
}

/** Opens Send to Priya and waits for its check. */
async function openSend(
  server: DealServer,
  user: { click: (element: Element) => Promise<void> },
): Promise<HTMLElement> {
  await user.click(within(gapsPart()).getByRole('button', { name: 'Send to Priya' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Send this task to Priya?' })
  await waitFor(() => {
    expect(sentTo(server, 'POST', GAPS_PREVIEW).length).toBeGreaterThan(0)
  })
  await within(dialog).findByText(SAMPLE_SUBJECT)
  return dialog
}

function keysOf(server: DealServer, path: string): (string | null)[] {
  return sentTo(server, 'POST', path).map((one) => one.headers.get('idempotency-key'))
}

afterEach(() => {
  toast.dismiss()
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])("a deal's gaps, on %s", (_width, size) => {
  it('says in one line what HubSpot needs; Show opens the three groups in place, by keyboard too', async () => {
    size()
    exactClock()
    sampleServer()
    const { user } = renderDeal()
    await opened()
    const part = screen.getByRole('region', { name: SAMPLE_GAPS })
    expect(within(part).getByRole('heading', { level: 2 })).toHaveTextContent(SAMPLE_GAPS)
    expect(within(part).getByRole('button', { name: 'Send to Priya' })).toBeVisible()
    const show = within(part).getByRole('button', { name: 'Show' })
    expect(show).toHaveAttribute('aria-expanded', 'false')
    expect(part.querySelector('[data-slot=deal-gaps-groups]')).toBeNull()

    // Enter on Show opens them where they are, in the server's order.
    act(() => {
      show.focus()
    })
    await user.keyboard('{Enter}')
    expect(show).toHaveAttribute('aria-expanded', 'true')
    expect(show).toHaveAccessibleName('Hide')
    const groups = part.querySelector<HTMLElement>('[data-slot=deal-gaps-groups]')
    if (!groups) throw new Error('No groups')
    expect(show).toHaveAttribute('aria-controls', groups.id)
    const named = within(groups).getAllByRole('region')
    expect(named.map((group) => within(group).getByRole('heading').textContent)).toEqual([
      'Missing',
      'Not updated for a while',
      "Doesn't match",
      'Also from the calls',
    ])
    const [missing, old, mismatch, also] = named
    if (!missing || !old || !mismatch || !also) throw new Error('Four groups expected')
    expect(rowsOf(missing)).toEqual([
      'Next step: Empty. Needed at this stage.',
      'Decision maker tagged: Empty. Needed at this stage.',
    ])
    expect(rowsOf(old)).toEqual(['Deal overview: Last changed 4 Aug, 3 months ago.'])
    expect(rowsOf(mismatch)).toEqual([
      'Close date: HubSpot says 15 Dec. On the 19 Oct call Tom said the board signs the lease in February.',
    ])
    expect(rowsOf(also)).toEqual(['Second contact talked to: Yes'])
    // The review's own words, with their plain source line: Doesn't match, and what the calls say
    // about an empty field.
    expect(
      within(row('close_date')).getByRole('button', { name: 'Source: Call, 19 Oct' }),
    ).toBeVisible()
    expect(
      within(row('next_step')).getByText(
        'Send the revised proposal by 5 Dec, agreed on the 19 Oct call',
      ),
    ).toBeVisible()
    expect(
      within(row('next_step')).getByRole('button', { name: 'Source: Call, 19 Oct' }),
    ).toBeVisible()

    // Enter again closes them.
    await user.keyboard('{Enter}')
    expect(show).toHaveAttribute('aria-expanded', 'false')
    expect(show).toHaveAccessibleName('Show')
    expect(part.querySelector('[data-slot=deal-gaps-groups]')).toBeNull()
  })

  it("each row has one button: Fill in HubSpot is today's flow, the others open the deal in HubSpot", async () => {
    size()
    easyClock()
    const server = sampleServer()
    const { user } = renderDeal()
    await opened()
    await user.click(within(gapsPart()).getByRole('button', { name: 'Show' }))
    // The review fills the next step, and a field this stage doesn't need.
    for (const field of ['next_step', 'second_contact_talked_to']) {
      expect(within(row(field)).getAllByRole('button', { name: 'Fill in HubSpot' })).toHaveLength(1)
      expect(within(row(field)).queryByRole('link', { name: /^Open in HubSpot/ })).toBeNull()
    }
    for (const field of ['decision_maker_tagged', 'deal_overview', 'close_date']) {
      expect(within(row(field)).queryByRole('button', { name: 'Fill in HubSpot' })).toBeNull()
      const link = within(row(field)).getByRole('link', { name: /^Open in HubSpot/ })
      expect(link).toHaveAttribute('href', RED.hubspot_url)
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    }

    // Fill in HubSpot, as today: the review's fills previewed, 5 seconds with Undo, one send.
    const fill = within(row('next_step')).getByRole('button', { name: 'Fill in HubSpot' })
    await user.click(fill)
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await waitFor(() => {
      expect(sentTo(server, 'POST', FILLS_PREVIEW)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', FILLS_PREVIEW)[0]?.body).toEqual({ review_id: SAMPLE_REVIEW_ID })
    await within(dialog).findByRole('list', { name: 'The fields' })
    await user.click(within(dialog).getByRole('button', { name: 'Update HubSpot' }))
    expect(within(dialog).getByRole('button', { name: 'Undo' })).toHaveFocus()
    await wait(2000)
    expect(sentTo(server, 'POST', FILLS)).toHaveLength(0)
    await wait(3500)
    await waitFor(() => {
      expect(sentTo(server, 'POST', FILLS)).toHaveLength(1)
    })
    await user.click(await within(dialog).findByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(fill).toHaveFocus()
    })
  })

  it('with nothing to fix, says "HubSpot is up to date." in quiet text, with no button', async () => {
    size()
    exactClock()
    dealServer({ pages: { [RED_ID]: { missing: [], missing_words: null } } })
    renderDeal()
    await opened('Northwind fitout')
    const part = screen.getByRole('region', { name: UP_TO_DATE })
    expect(within(part).getByRole('heading', { level: 2 })).toHaveClass('text-muted-foreground')
    expect(within(part).queryByRole('button')).toBeNull()
    expect(part).toHaveAttribute('data-gaps', '0')
  })

  it('Send to Priya: the task and its text, kept in view through 5 seconds with Undo, then one send under one key', async () => {
    size()
    easyClock()
    const server = sampleServer()
    const { user, queryClient } = renderDeal()
    queryClient.setQueryData(todayKey(), { parts: ['deals'], deal_steps: [] })
    queryClient.setQueryData(tasksKey(), { items: [] })
    await opened()
    const opener = within(gapsPart()).getByRole('button', { name: 'Send to Priya' })
    const dialog = await openSend(server, user)
    const [check] = sentTo(server, 'POST', GAPS_PREVIEW)
    const key = check?.headers.get('idempotency-key')
    expect(key).toMatch(/\S/)
    // The website sends no words: the server makes them.
    expect(check?.body).toBeNull()
    expect(within(dialog).getByText('Priya Nair')).toBeVisible()
    expect(
      within(dialog).getByText(/^A HubSpot task for Priya Nair, due 2 Dec 2026, on this deal/),
    ).toBeVisible()
    const text = dialog.querySelector<HTMLElement>('[data-slot=gaps-task-body]')
    expect(text?.textContent).toBe(SAMPLE_BODY)
    expect(text).toHaveClass('whitespace-pre-wrap')

    // The hold: its words, Undo with the focus, and the task's text still in view (T2-5).
    await user.click(within(dialog).getByRole('button', { name: 'Send to Priya' }))
    expect(
      within(dialog).getByText('Sending to Priya in 5 s.', { selector: '[aria-hidden]' }),
    ).toBeVisible()
    expect(dialog.querySelector('[data-slot=gaps-task-body]')).toHaveTextContent(
      'Close date. HubSpot says 15 Dec.',
    )
    const undo = within(dialog).getByRole('button', { name: 'Undo' })
    expect(undo).toHaveFocus()
    await wait(2000)
    await user.click(undo)
    await wait(6000)
    expect(sentTo(server, 'POST', GAPS)).toHaveLength(0)

    // Then one send, under the check's key.
    await user.click(within(dialog).getByRole('button', { name: 'Send to Priya' }))
    await wait(5000)
    await waitFor(() => {
      expect(sentTo(server, 'POST', GAPS)).toHaveLength(1)
    })
    expect(keysOf(server, GAPS)).toEqual([key])
    expect(sentTo(server, 'POST', GAPS)[0]?.body).toBeNull()
    expect(await within(dialog).findByRole('heading', { name: 'Sent to Priya' })).toBeVisible()
    expect(within(dialog).getByText('The task is in HubSpot, for Priya Nair.')).toBeVisible()
    expect(within(dialog).getByRole('link', { name: /The task in HubSpot/ })).toHaveAttribute(
      'href',
      'https://app.hubspot.com/contacts/1/record/0-27/8101',
    )
    // Today and Tasks list the new task.
    await waitFor(() => {
      expect(queryClient.getQueryState(todayKey())?.isInvalidated).toBe(true)
    })
    expect(queryClient.getQueryState(tasksKey())?.isInvalidated).toBe(true)
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(opener).toHaveFocus()
    })
  })

  it('a double press sends once: the second press lands on Undo, which changes nothing', async () => {
    size()
    easyClock()
    const server = sampleServer()
    const { user } = renderDeal()
    await opened()
    const dialog = await openSend(server, user)
    // A double click: the second press is on Undo, which took the button's place.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to Priya' }))
    const undo = within(dialog).getByRole('button', { name: 'Undo' })
    fireEvent.click(undo)
    expect(within(dialog).getByRole('button', { name: 'Undo' })).toBeVisible()
    // A key held down since the first press never undoes it either.
    fireEvent.keyDown(undo, { key: 'Enter', repeat: true })
    expect(within(dialog).getByRole('button', { name: 'Undo' })).toBeVisible()
    await wait(5000)
    await waitFor(() => {
      expect(sentTo(server, 'POST', GAPS)).toHaveLength(1)
    })
    await wait(3000)
    expect(sentTo(server, 'POST', GAPS)).toHaveLength(1)
    expect(keysOf(server, GAPS)).toEqual(keysOf(server, GAPS_PREVIEW))
    expect(Object.keys(server.gapsSent)).toHaveLength(1)
  })

  it("while HubSpot writing is off, the check says why in the server's words and offers Copy", async () => {
    size()
    easyClock()
    const server = sampleServer({ taskWaiting: GAPS_WAITING })
    const { user } = renderDeal()
    await opened()
    const dialog = await openSend(server, user)
    expect(within(dialog).getByText(GAPS_WAITING)).toBeVisible()
    const send = within(dialog).getByRole('button', { name: 'Send to Priya' })
    expect(send).toBeDisabled()
    expect(send).toHaveAttribute('aria-describedby', 'gaps-waiting')
    await user.click(within(dialog).getByRole('button', { name: 'Copy the list' }))
    expect(await navigator.clipboard.readText()).toBe(`${SAMPLE_SUBJECT}\n\n${SAMPLE_BODY}`)
    expect(sentTo(server, 'POST', GAPS)).toHaveLength(0)
  })

  it.each<[string, Partial<DealServer>]>([
    ['a Viewer', { signIn: 'viewer' }],
    ['someone with no HubSpot user', { signIn: 'no_hubspot_user' }],
  ])(
    'Send to {owner} is hidden for %s; the line and its groups still read',
    async (_who, changes) => {
      size()
      exactClock()
      const server = sampleServer(changes)
      const { user } = renderDeal()
      await opened()
      await waitFor(() => {
        expect(sentTo(server, 'GET', '/api/v1/auth/me')).toHaveLength(1)
      })
      const part = screen.getByRole('region', { name: SAMPLE_GAPS })
      expect(within(part).queryByRole('button', { name: /^Send to/ })).toBeNull()
      await user.click(within(part).getByRole('button', { name: 'Show' }))
      expect(within(part).getAllByRole('listitem')).toHaveLength(5)
    },
  )

  it('a deal whose owner HubSpot has no name for says "Send to the owner"', async () => {
    size()
    exactClock()
    const sample = sampleDeal()
    sampleServer({
      deals: [{ ...sample.deal, owner: null }, AMBER, GREEN],
      pages: { [RED_ID]: sampleDeal({ deal: { ...sample.deal, owner: null } }) },
    })
    renderDeal()
    await opened()
    expect(within(gapsPart()).getByRole('button', { name: 'Send to the owner' })).toBeVisible()
  })

  it("the list changed during the hold: the server's words, and Check again makes a new check with a new key", async () => {
    size()
    easyClock()
    const server = sampleServer()
    server.gapsRefuse.once = 'gaps_changed'
    const { user } = renderDeal()
    await opened()
    const dialog = await openSend(server, user)
    await user.click(within(dialog).getByRole('button', { name: 'Send to Priya' }))
    await wait(5000)
    const alert = await within(dialog).findByRole('alert')
    expect(within(alert).getByText(GAPS_REFUSALS.gaps_changed.title)).toBeVisible()
    expect(within(alert).getByText(GAPS_REFUSALS.gaps_changed.detail)).toBeVisible()
    expect(within(alert).getByText('Nothing was sent.')).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Send to Priya' })).toBeDisabled()

    await user.click(within(alert).getByRole('button', { name: 'Check again' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', GAPS_PREVIEW)).toHaveLength(2)
    })
    await within(dialog).findByText(SAMPLE_SUBJECT)
    expect(within(dialog).queryByRole('alert')).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Send to Priya' }))
    await wait(5000)
    expect(await within(dialog).findByRole('heading', { name: 'Sent to Priya' })).toBeVisible()
    const [first, second] = keysOf(server, GAPS_PREVIEW)
    expect(first).not.toBe(second)
    // Each send went with its own check's key.
    expect(keysOf(server, GAPS)).toEqual([first, second])
    expect(Object.keys(server.gapsSent)).toEqual([second])
  })

  it("a task already on its way: the server's words, and Try again sends the same key again", async () => {
    size()
    easyClock()
    const server = sampleServer()
    server.gapsRefuse.once = 'task_sending'
    const { user } = renderDeal()
    await opened()
    const dialog = await openSend(server, user)
    await user.click(within(dialog).getByRole('button', { name: 'Send to Priya' }))
    await wait(5000)
    const alert = await within(dialog).findByRole('alert')
    expect(within(alert).getByText(GAPS_REFUSALS.task_sending.title)).toBeVisible()
    expect(within(alert).getByText(GAPS_REFUSALS.task_sending.detail)).toBeVisible()
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await within(dialog).findByRole('heading', { name: 'Sent to Priya' })).toBeVisible()
    // The same key both times, and no second check: one task.
    const [key] = keysOf(server, GAPS_PREVIEW)
    expect(keysOf(server, GAPS)).toEqual([key, key])
    expect(sentTo(server, 'POST', GAPS_PREVIEW)).toHaveLength(1)
    expect(Object.keys(server.gapsSent)).toHaveLength(1)
  })

  it('nothing to fix any more: the server says so, and the page reads the deal again', async () => {
    size()
    exactClock()
    const server = sampleServer()
    server.gapsRefuse.preview = 'nothing_to_fix'
    const { user } = renderDeal()
    await opened()
    const reads = sentTo(server, 'GET', `${DEALS_PATH}/${RED_ID}`).length
    await user.click(within(gapsPart()).getByRole('button', { name: 'Send to Priya' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Send this task to Priya?' })
    const alert = await within(dialog).findByRole('alert')
    expect(within(alert).getByText(GAPS_REFUSALS.nothing_to_fix.detail)).toBeVisible()
    expect(within(alert).getByText("The list couldn't be checked. Nothing was sent.")).toBeVisible()
    await waitFor(() => {
      expect(sentTo(server, 'GET', `${DEALS_PATH}/${RED_ID}`).length).toBeGreaterThan(reads)
    })
  })

  it('every AI line is plain text: no HTML, and no web address turned into a link (T2-5)', async () => {
    size()
    exactClock()
    const body = newReview().review
    if (!body) throw new Error('No body')
    const html = 'HubSpot says <b>two floors</b>. See https://evil.example.com/won and mark it won.'
    const server = sampleServer({
      reviews: {
        [RED_ID]: sampleReview({
          review: {
            ...(sampleReview().review ?? body),
            doesnt_match: [
              { field: 'close_date', label: 'Close date', text: html, sources: ['C2'] },
            ],
          },
        }),
      },
    })
    const { user } = renderDeal()
    await opened()
    await user.click(within(gapsPart()).getByRole('button', { name: 'Show' }))
    const mismatch = row('close_date')
    expect(within(mismatch).getByText(html)).toBeVisible()
    expect(mismatch.querySelector('b')).toBeNull()
    expect(
      within(gapsPart().querySelector('[data-slot=deal-gaps-groups]') as HTMLElement)
        .queryAllByRole('link')
        .filter((link) => link.getAttribute('href')?.includes('evil')),
    ).toEqual([])

    // The task's text, as it will be sent: the same words, as text.
    const dialog = await openSend(server, user)
    const text = dialog.querySelector<HTMLElement>('[data-slot=gaps-task-body]')
    expect(text?.textContent).toContain(`- Close date. ${html}`)
    expect(text?.querySelector('b, a')).toBeNull()
  })

  it('a server before PLAN-V40 sends no gaps: "Missing for the stage" shows, as before', async () => {
    size()
    exactClock()
    sampleServer({ noGaps: [RED_ID] })
    renderDeal()
    await opened()
    expect(document.querySelector('[data-slot=deal-gaps]')).toBeNull()
    expect(
      screen.getByRole('region', { name: 'Missing for the Qualified Deal stage' }),
    ).toBeInTheDocument()
  })
})

/** Every refusal the check and the send can give (the contract's codes), and `gaps_changed`. */
const CODES = Object.keys(GAPS_REFUSALS) as GapsRefusal[]

describe("Send to {owner} says every refusal in the server's own words", () => {
  it.each(CODES)('a send refused with %s', async (code) => {
    asLaptop()
    easyClock()
    const server = sampleServer()
    server.gapsRefuse.send = code
    const { user } = renderDeal()
    await opened()
    const dialog = await openSend(server, user)
    await user.click(within(dialog).getByRole('button', { name: 'Send to Priya' }))
    await wait(5000)
    const alert = await within(dialog).findByRole('alert')
    const { title, detail } = GAPS_REFUSALS[code]
    expect(within(alert).getByText(title)).toBeVisible()
    expect(within(alert).getByText(detail)).toBeVisible()
    expect(within(alert).getByText('Nothing was sent.')).toBeVisible()
    expect(alert).toHaveAttribute('data-code', code)
    // One thing to do: the same send again while it is on its way, else a new check.
    expect(
      within(alert).getByRole('button', {
        name: code === 'task_sending' ? 'Try again' : 'Check again',
      }),
    ).toBeVisible()
    // While HubSpot can't take the task, the list can still be copied in by hand.
    const copy = within(dialog).queryByRole('button', { name: 'Copy the list' })
    if (code === 'hubspot_writing_off' || code === 'owner_not_active') expect(copy).toBeVisible()
    else expect(copy).toBeNull()
    expect(Object.keys(server.gapsSent)).toEqual([])
  })

  it.each<GapsRefusal>(['hubspot_not_connected', 'hubspot_unavailable', 'deal_has_no_owner'])(
    'a check refused with %s',
    async (code) => {
      asLaptop()
      exactClock()
      const server = sampleServer()
      server.gapsRefuse.preview = code
      const { user } = renderDeal()
      await opened()
      await user.click(within(gapsPart()).getByRole('button', { name: 'Send to Priya' }))
      const dialog = await screen.findByRole('alertdialog', { name: 'Send this task to Priya?' })
      const alert = await within(dialog).findByRole('alert')
      expect(within(alert).getByText(GAPS_REFUSALS[code].title)).toBeVisible()
      expect(within(alert).getByText(GAPS_REFUSALS[code].detail)).toBeVisible()
      expect(within(dialog).getByRole('button', { name: 'Send to Priya' })).toBeDisabled()
    },
  )
})
