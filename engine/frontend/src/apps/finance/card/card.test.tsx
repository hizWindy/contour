/**
 * The Card coding page (PLAN-V35 T3-4) against its fake server (`fake-server.ts`): the tick and a
 * Viewer, what to load first, the filters in the address (every link shape), accepting and
 * changing a code, a question's two answers, the code picker, a line someone else changed first,
 * a batch with what it left as it was, the note and the receipt, the export with Undo, the locked
 * state, the suggestions and deleting a statement. Made-up names only.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { jpegFile, PAT, pdfFile, signedIn } from '../fixtures'
import {
  cardServer,
  dueOn,
  fileName,
  problem,
  sent,
  type CardServer,
  type CardServerOptions,
} from './fake-server'
import {
  cafe,
  CAFE_ID,
  CLIENT_MEALS,
  EXPORT_ID,
  fuel,
  FUEL_ID,
  hardware,
  HARDWARE_ID,
  line,
  OCTOBER_STATEMENT_ID,
  parking,
  PARKING_ID,
  refund,
  REFUND_ID,
  SECOND_STATEMENT_ID,
  software,
  SOFTWARE_ID,
  STATEMENT_ID,
  TAXI_ID,
} from './fixtures'
import CardCodingPage from './index'
import { forgetNoteDrafts } from './note-drafts'

/** Today, for every test here: a date of another year shows its year, and this data is from 2026. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-04T03:00:00Z') })
})

const LINES = '/finance/card/lines'
const CONFIRM = `${LINES}/confirm`
const UNCODE = `${LINES}/uncode`
const EXPORTS = '/finance/card/exports'

const CODER: SignIn = signedIn('staff', ['finance.card_coding'], PAT)
const VIEWER: SignIn = signedIn('viewer', ['finance.card_coding'], PAT)

// Toasts are kept outside the page: one test's would still show in the next.
afterEach(() => {
  toast.dismiss()
  forgetNoteDrafts()
})

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

/** The address with its query in a fixed order: the order of the filters in it means nothing. */
function where(): string {
  const [path = '', query = ''] = screen.getByTestId('where').textContent.split('?')
  const sorted = query.split('&').filter(Boolean).toSorted().join('&')
  return sorted ? `${path}?${sorted}` : path
}

function show(options: CardServerOptions = {}, route = '/finance/card', signIn = CODER) {
  const server = cardServer(options)
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(
    <>
      <CardCodingPage />
      <Where />
    </>,
    { route, queryClient },
  )
  return { ...view, server }
}

/** The last list request's filter, as the server reads it. */
function asked(server: CardServer): URLSearchParams {
  return new URLSearchParams(sent(server, 'GET', LINES).at(-1)?.search ?? '')
}

function row(id: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-line-row="${id}"]`)
  if (!found) throw new Error(`no row ${id}`)
  return found
}

async function rowShown(id: string): Promise<HTMLElement> {
  await waitFor(() => {
    expect(document.querySelector(`[data-line-row="${id}"]`)).not.toBeNull()
  })
  return row(id)
}

function slot(name: string, within_: ParentNode = document): HTMLElement {
  const found = within_.querySelector<HTMLElement>(`[data-slot="${name}"]`)
  if (!found) throw new Error(`no ${name}`)
  return found
}

/** November's six lines: three to code in three ways, one coded, a refund and one exported. */
const SIX = [line(), cafe(), hardware(), software(), refund(), parking()]

describe('Card coding, who may open it', () => {
  it('says "Not open to you" without the tick, and asks for nothing', async () => {
    const { server } = show({ lines: SIX }, '/finance/card', signedIn('staff'))

    expect(await screen.findByText('Not open to you')).toBeInTheDocument()
    expect(screen.queryByText('SAMPLE TAXI MELBOURNE')).not.toBeInTheDocument()
    expect(server.sent).toHaveLength(0)
  })

  it('lets a Viewer with the tick read everything, with nothing to change', async () => {
    const made = {
      id: EXPORT_ID,
      month: '2026-11-01',
      month_label: 'November 2026',
      layout: 'xero' as const,
      line_count: 1,
      total: '18.00',
      made_at: '2026-12-02T03:00:00Z',
      made_by: PAT,
      file_name: 'card-coding-2026-11-xero.csv',
      url: `/api/v1/finance/card/exports/${EXPORT_ID}/file`,
    }
    show(
      { lines: SIX, exports: [made], canCode: false },
      `/finance/card?line=${TAXI_ID}`,
      VIEWER,
    )

    expect(await screen.findByText(/^View only\./)).toBeInTheDocument()
    const taxi = await rowShown(TAXI_ID)
    // The suggestion is there to read, with no button to take it.
    expect(taxi).toHaveTextContent('Suggested: 6-1200 Travel')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Accept/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Confirm \d/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load the card statement' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Load the account list' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Export for/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Suggest codes' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Delete / })).not.toBeInTheDocument()
    // An export made can be downloaded again, and never undone.
    expect(screen.getByRole('button', { name: 'Download again' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Undo export' })).not.toBeInTheDocument()

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE TAXI MELBOURNE' })
    expect(panel.querySelector('[data-slot="line-actions"]')).toBeNull()
    expect(within(panel).queryByRole('textbox', { name: 'Note' })).not.toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Add a receipt' })).not.toBeInTheDocument()
  })

  it('never opens a file sheet for a Viewer, whatever the address says', async () => {
    show({ lines: SIX, canCode: false }, '/finance/card?load=statement', VIEWER)

    await rowShown(TAXI_ID)
    expect(screen.queryByRole('dialog', { name: 'Load the card statement' })).toBeNull()
  })
})

describe('Card coding, with nothing loaded yet', () => {
  it('starts with the account list: one Navy button, and no statement button yet', async () => {
    const { user } = show({ accounts: [], lines: [] })

    expect(
      await screen.findByRole('heading', { name: 'Start with the account list.' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Export the chart of accounts from Xero or MYOB/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load the card statement' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Load the account list' }))
    expect(where()).toBe('/finance/card?load=accounts')
    expect(await screen.findByRole('dialog', { name: 'Load the account list' })).toBeVisible()
  })

  it('then asks for a statement, and says what to do', async () => {
    const { user } = show({ lines: [] })

    expect(
      await screen.findByRole('heading', { name: 'No card statement yet.' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Download the month's statement from the bank/)).toBeInTheDocument()
    // The account list can still be loaded again, quietly.
    expect(screen.getByRole('button', { name: 'Load the account list' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Load the card statement' }))
    expect(where()).toBe('/finance/card?load=statement')
  })

  it('tells a Viewer who loads them, with no button', async () => {
    show({ accounts: [], lines: [], canCode: false }, '/finance/card', VIEWER)

    expect(
      await screen.findByText(
        'No account list is loaded yet. Someone who codes the card statement loads it first.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Load/ })).not.toBeInTheDocument()
  })

  it("says so when a link's month has no statement, and offers the load (Today's Load)", async () => {
    const { server } = show({ lines: SIX }, '/finance/card?month=2026-12')

    expect(
      await screen.findByRole('heading', { name: 'No statement for December 2026 yet.' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Month' })).toHaveTextContent('December 2026')
    expect(screen.getAllByRole('button', { name: 'Load the card statement' })).toHaveLength(1)
    // No lines are asked for: there are none to show.
    expect(sent(server, 'GET', LINES)).toHaveLength(0)
  })

  it('says a failure in plain words, with Try again', async () => {
    let fail = true
    const { user } = show({
      lines: SIX,
      instead: {
        'GET /finance/card/months': () =>
          fail
            ? problem(500, 'server_error', 'Something went wrong', 'Try again in a moment.')
            : undefined,
      },
    })

    expect(await screen.findByText("Card coding couldn't be loaded")).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await rowShown(TAXI_ID)).toBeInTheDocument()
  })
})

describe('the month', () => {
  it('opens on the newest month with a statement, with its counts, its total and its due day', async () => {
    const { server } = show({
      lines: [...SIX, line({ id: FUEL_ID, statement_id: OCTOBER_STATEMENT_ID, month: '2026-10-01' })],
      statements: [
        { id: STATEMENT_ID, month: '2026-11' },
        { id: OCTOBER_STATEMENT_ID, month: '2026-10' },
      ],
    })

    await rowShown(TAXI_ID)
    expect(where()).toBe('/finance/card')
    expect(asked(server).get('month')).toBe('2026-11')
    expect(screen.getByRole('combobox', { name: 'Month' })).toHaveTextContent('November 2026')

    const box = screen.getByRole('region', { name: 'The month' })
    const counts = slot('month-counts', box)
    expect(counts).toHaveTextContent('Lines to code4')
    expect(counts).toHaveTextContent('Ready to export1')
    expect(counts).toHaveTextContent('Exported1')
    expect(counts).toHaveTextContent('Missing receipts4')
    // 27.40 + 46.00 + 1,284.95 + 960.00 - 54.00 + 18.00, to the cent.
    expect(counts).toHaveTextContent('Spent, less refundsA$2,282.35')
    // The 5th working day of December 2026.
    expect(dueOn('2026-11', 5)).toBe('2026-12-07')
    expect(slot('month-due', box)).toHaveTextContent('Due Mon 7 Dec')
    expect(slot('month-due', box)).toHaveTextContent('Due on the 5th working day of December.')
    // Each number opens its lines, with the filter the server's links use.
    expect(within(counts).getByRole('link', { name: 'Lines to code: 4. Show them.' })).toHaveAttribute(
      'href',
      '/finance/card?month=2026-11&status=to_code',
    )
    expect(
      within(counts).getByRole('link', { name: 'Missing receipts: 4. Show them.' }),
    ).toHaveAttribute('href', '/finance/card?month=2026-11&receipt=missing')
  })

  it('says Overdue in words once the due day has passed with lines left, and Closed when done', async () => {
    const first = show({ lines: SIX, today: '2026-12-09' })
    await rowShown(TAXI_ID)
    expect(within(slot('month-due')).getByText('Overdue')).toBeInTheDocument()
    first.unmount()

    show({ lines: [parking()], today: '2026-12-09' })
    await rowShown(PARKING_ID)
    expect(within(slot('month-due')).getByText('Closed')).toBeInTheDocument()
    expect(slot('month-due')).toHaveTextContent('Every line is exported.')
    expect(slot('month-due')).not.toHaveTextContent('Overdue')
  })

  it('moves to another month from the pick, and drops a statement filter', async () => {
    const { user, server } = show(
      {
        lines: [...SIX, fuel({ statement_id: OCTOBER_STATEMENT_ID, month: '2026-10-01' })],
        statements: [
          { id: STATEMENT_ID, month: '2026-11' },
          { id: OCTOBER_STATEMENT_ID, month: '2026-10' },
        ],
      },
      `/finance/card?month=2026-11&statement=${STATEMENT_ID}&status=to_code&page=2`,
    )

    await screen.findByRole('combobox', { name: 'Month' })
    await user.click(screen.getByRole('combobox', { name: 'Month' }))
    await user.click(await screen.findByRole('option', { name: 'October 2026' }))

    expect(where()).toBe('/finance/card?month=2026-10&status=to_code')
    await rowShown(FUEL_ID)
    expect(asked(server).get('month')).toBe('2026-10')
    expect(asked(server).has('statement')).toBe(false)
  })
})

describe('the filters are the address', () => {
  it.each([
    ["Today's lines to code", '?month=2026-11&status=to_code', { month: '2026-11', status: 'to_code' }],
    ["Today's lines to export", '?month=2026-11&status=coded', { month: '2026-11', status: 'coded' }],
    ["Reporting's missing receipts", '?month=2026-11&receipt=missing', { receipt: 'missing' }],
    ["Reporting's account bar", '?month=2026-11&account=6-1200', { account: '6-1200' }],
    ['a card holder', '?month=2026-11&card_holder=Jo%20Sample', { card_holder: 'Jo Sample' }],
    ['a suggestion', '?month=2026-11&suggestion=question', { suggestion: 'question' }],
    ['words and an order', '?month=2026-11&q=taxi&sort=biggest', { q: 'taxi', sort: 'biggest' }],
    ['a statement', `?statement=${STATEMENT_ID}`, { statement: STATEMENT_ID, month: '2026-11' }],
    ['the second page', '?month=2026-11&page=2', { offset: '50', limit: '50' }],
  ])('asks the server for %s as the link says', async (_name, search, wanted) => {
    const { server } = show({ lines: SIX }, `/finance/card${search}`)

    await waitFor(() => {
      expect(sent(server, 'GET', LINES).length).toBeGreaterThan(0)
    })
    const query = asked(server)
    for (const [name, value] of Object.entries(wanted)) expect(query.get(name)).toBe(value)
  })

  it('asks for every picked step, and for no step at all with none picked', async () => {
    const first = show({ lines: SIX }, '/finance/card?status=coded&status=exported')
    await rowShown(SOFTWARE_ID)
    expect(asked(first.server).getAll('status')).toEqual(['coded', 'exported'])
    expect(document.querySelector(`[data-line-row="${TAXI_ID}"]`)).toBeNull()
    first.unmount()

    const second = show({ lines: SIX })
    await rowShown(TAXI_ID)
    expect(asked(second.server).has('status')).toBe(false)
    expect(screen.getByText('Every step shows until you pick one.')).toBeInTheDocument()
  })

  it('leaves out what the server would refuse', async () => {
    const { server } = show(
      { lines: SIX },
      '/finance/card?month=2026-13&status=paid&suggestion=maybe&receipt=lost&sort=random&page=0&statement=nope',
    )

    await rowShown(TAXI_ID)
    const query = asked(server)
    // The month falls back to the newest; nothing unknown is sent.
    expect(query.get('month')).toBe('2026-11')
    for (const name of ['status', 'suggestion', 'receipt', 'sort', 'statement']) {
      expect(query.has(name), name).toBe(false)
    }
    expect(query.get('offset')).toBe('0')
  })

  it('writes a picked filter to the address, from the first page', async () => {
    const { user, server } = show({ lines: SIX }, '/finance/card?month=2026-11&page=2')

    await screen.findByRole('button', { name: 'To code', pressed: false })
    await user.click(screen.getByRole('button', { name: 'To code', pressed: false }))
    expect(where()).toBe('/finance/card?month=2026-11&status=to_code')

    await user.click(screen.getByRole('combobox', { name: 'Suggestion' }))
    await user.click(await screen.findByRole('option', { name: 'One question' }))
    expect(where()).toBe('/finance/card?month=2026-11&status=to_code&suggestion=question')
    await rowShown(CAFE_ID)
    expect(document.querySelector(`[data-line-row="${TAXI_ID}"]`)).toBeNull()

    await user.click(screen.getByRole('combobox', { name: 'Receipt' }))
    await user.click(await screen.findByRole('option', { name: 'Missing receipt' }))
    await user.click(screen.getByRole('radio', { name: 'Biggest first' }))
    expect(where()).toBe(
      '/finance/card?month=2026-11&receipt=missing&sort=biggest&status=to_code&suggestion=question',
    )
    await waitFor(() => {
      expect(asked(server).get('sort')).toBe('biggest')
    })
    expect(asked(server).get('receipt')).toBe('missing')
  })

  it('lists the accounts and the card holders to filter by', async () => {
    const { user } = show({ lines: SIX })

    await rowShown(TAXI_ID)
    await user.click(screen.getByRole('combobox', { name: 'Card holder' }))
    expect(
      (await screen.findAllByRole('option')).map((option) => option.textContent),
    ).toEqual(['Every card holder', 'Jo Sample', 'Pat Sample'])
    await user.click(screen.getByRole('option', { name: 'Pat Sample' }))
    expect(where()).toBe('/finance/card?card_holder=Pat+Sample')

    await user.click(screen.getByRole('combobox', { name: 'Account' }))
    await user.click(await screen.findByRole('option', { name: '6-1410 Software' }))
    expect(where()).toBe('/finance/card?account=6-1410&card_holder=Pat+Sample')
    await rowShown(SOFTWARE_ID)
  })

  it('finds words in the description after a pause in the typing', async () => {
    const { user, server } = show({ lines: SIX })

    await rowShown(TAXI_ID)
    await user.type(screen.getByRole('searchbox', { name: 'Find in the description' }), 'hardware')
    await waitFor(() => {
      expect(where()).toBe('/finance/card?q=hardware')
    })
    await waitFor(() => {
      expect(asked(server).get('q')).toBe('hardware')
    })
    await waitFor(() => {
      expect(document.querySelector(`[data-line-row="${TAXI_ID}"]`)).toBeNull()
    })
    // The totals are the server's, for everything that matches: 1,284.95 less the 54.00 refund.
    expect(slot('lines-totals')).toHaveTextContent('2 lines match · A$1,230.95')
  })

  it('says "No lines match." for an empty filter, with a way back to every line', async () => {
    const { user } = show({ lines: SIX }, '/finance/card?month=2026-11&q=nothing+like+this')

    expect(await screen.findByRole('heading', { name: 'No lines match.' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show all lines' }))
    expect(where()).toBe('/finance/card?month=2026-11')
    await rowShown(TAXI_ID)
  })

  it("shows one statement's lines from its own button, as a note that comes off", async () => {
    const { user, server } = show({
      lines: [line(), fuel({ statement_id: SECOND_STATEMENT_ID })],
      statements: [
        { id: STATEMENT_ID, month: '2026-11' },
        { id: SECOND_STATEMENT_ID, month: '2026-11', label: 'Second card, November' },
      ],
    })

    await rowShown(TAXI_ID)
    const second = document.querySelector<HTMLElement>(`[data-statement="${SECOND_STATEMENT_ID}"]`)
    if (!second) throw new Error('no statement')
    await user.click(within(second).getByRole('link', { name: 'Show only its lines' }))

    expect(where()).toBe(`/finance/card?month=2026-11&statement=${SECOND_STATEMENT_ID}`)
    await waitFor(() => {
      expect(asked(server).get('statement')).toBe(SECOND_STATEMENT_ID)
    })
    await user.click(
      await screen.findByRole('button', {
        name: 'Remove this filter: Only: Second card, November',
      }),
    )
    expect(where()).toBe('/finance/card?month=2026-11')
  })

  it('pages a long list', async () => {
    const many = Array.from({ length: 60 }, (_, index) =>
      hardware({
        id: `dddddddd-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`,
        row: index + 2,
        description: `SAMPLE SHOP ${String(index + 1)}`,
      }),
    )
    const { user, server } = show({ lines: many })

    expect(await screen.findByRole('link', { name: 'SAMPLE SHOP 1' })).toBeInTheDocument()
    expect(document.querySelectorAll('[data-slot="card-line"]')).toHaveLength(50)
    await user.click(screen.getByRole('button', { name: /next/i }))
    expect(where()).toBe('/finance/card?page=2')
    expect(await screen.findByRole('link', { name: 'SAMPLE SHOP 60' })).toBeInTheDocument()
    expect(asked(server).get('offset')).toBe('50')
  })
})

describe('a line in the list', () => {
  it('shows each kind of suggestion, where it came from, the amount, the step and the marks', async () => {
    show({ lines: [...SIX, fuel()] })

    const taxi = await rowShown(TAXI_ID)
    expect(taxi).toHaveTextContent('Suggested: 6-1200 Travel')
    expect(taxi).toHaveTextContent('Same merchant as before')
    expect(taxi).toHaveTextContent('3 Nov · Jo Sample')
    expect(taxi).toHaveTextContent('A$27.40')
    expect(within(taxi).getByText('To code')).toBeInTheDocument()
    expect(within(taxi).getByText('Missing receipt')).toBeInTheDocument()

    expect(row(FUEL_ID)).toHaveTextContent('Suggested by AI')
    const question = row(CAFE_ID)
    expect(question).toHaveTextContent('Was this a meal with a client, or for staff?')
    expect(question).toHaveTextContent('AI asks')
    expect(row(HARDWARE_ID)).toHaveTextContent('No suggestion yet.')
    expect(row(HARDWARE_ID)).toHaveTextContent('A$1,284.95')

    const coded = row(SOFTWARE_ID)
    expect(coded).toHaveTextContent('6-1410 Software')
    expect(within(coded).getByText('Coded')).toBeInTheDocument()
    expect(within(coded).queryByText('Missing receipt')).not.toBeInTheDocument()

    // A refund keeps its minus sign, says so in words, and needs no receipt.
    const back = row(REFUND_ID)
    expect(back).toHaveTextContent('-A$54.00')
    expect(within(back).getByText('Refund')).toBeInTheDocument()
    expect(within(back).queryByText('Missing receipt')).not.toBeInTheDocument()

    expect(within(row(PARKING_ID)).getByText('Exported')).toBeInTheDocument()
    expect(within(row(PARKING_ID)).queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('accepts a sure code with one press, and Undo takes it back', async () => {
    const { user, server } = show({ lines: SIX })

    const taxi = await rowShown(TAXI_ID)
    await user.click(
      within(taxi).getByRole('button', {
        name: 'Accept 6-1200 Travel for SAMPLE TAXI MELBOURNE',
      }),
    )

    await waitFor(() => {
      expect(sent(server, 'POST', CONFIRM)).toHaveLength(1)
    })
    expect(sent(server, 'POST', CONFIRM)[0]?.body).toEqual({
      lines: [{ id: TAXI_ID, version: 1 }],
    })
    expect(await screen.findByText('Coded to 6-1200 Travel.')).toBeInTheDocument()
    await waitFor(() => {
      expect(within(row(TAXI_ID)).getByText('Coded')).toBeInTheDocument()
    })
    // The month's counts follow.
    await waitFor(() => {
      expect(slot('month-counts')).toHaveTextContent('Lines to code3')
    })

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(sent(server, 'POST', UNCODE)).toHaveLength(1)
    })
    // With the version the server just answered with.
    expect(sent(server, 'POST', UNCODE)[0]?.body).toEqual({
      lines: [{ id: TAXI_ID, version: 2 }],
    })
    await waitFor(() => {
      expect(within(row(TAXI_ID)).getByText('To code')).toBeInTheDocument()
    })
  })

  it('sends a double press once', async () => {
    const { user, server } = show({ lines: SIX })

    const taxi = await rowShown(TAXI_ID)
    const accept = within(taxi).getByRole('button', { name: /^Accept 6-1200 Travel/ })
    await user.dblClick(accept)

    await screen.findByText('Coded to 6-1200 Travel.')
    expect(sent(server, 'POST', CONFIRM)).toHaveLength(1)
  })

  it("codes a question's line with one of its two answers", async () => {
    const { user, server } = show({ lines: SIX })

    const question = await rowShown(CAFE_ID)
    expect(within(question).getAllByRole('button')).toHaveLength(2)
    await user.click(
      within(question).getByRole('button', {
        name: 'Code SAMPLE CAFE CARLTON to 6-1300 Client meals',
      }),
    )

    await waitFor(() => {
      expect(sent(server, 'PATCH', `${LINES}/${CAFE_ID}`)).toHaveLength(1)
    })
    expect(sent(server, 'PATCH', `${LINES}/${CAFE_ID}`)[0]?.body).toEqual({
      version: 1,
      account_code: CLIENT_MEALS.code,
    })
    expect(await screen.findByText('Coded to 6-1300 Client meals.')).toBeInTheDocument()
    await waitFor(() => {
      expect(row(CAFE_ID)).toHaveTextContent('6-1300 Client meals')
    })
  })

  it('opens the panel on the account picker from "Pick a code", and codes with the pick', async () => {
    const { user, server } = show({ lines: SIX })

    const shop = await rowShown(HARDWARE_ID)
    await user.click(
      within(shop).getByRole('button', { name: 'Pick a code for SAMPLE HARDWARE PTY LTD' }),
    )
    expect(where()).toBe(`/finance/card?line=${HARDWARE_ID}`)
    const panel = await screen.findByRole('dialog', { name: 'SAMPLE HARDWARE PTY LTD' })
    const search = await within(panel).findByPlaceholderText('Find an account by its code or name')
    await waitFor(() => {
      expect(within(panel).getAllByRole('option')).toHaveLength(5)
    })
    // By a word of its name, or by its code.
    await user.type(search, 'tools')
    expect(within(panel).getAllByRole('option').map((option) => option.textContent)).toEqual([
      '6-1500Tools and hardwareExpense',
    ])
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(sent(server, 'PATCH', `${LINES}/${HARDWARE_ID}`)).toHaveLength(1)
    })
    expect(sent(server, 'PATCH', `${LINES}/${HARDWARE_ID}`)[0]?.body).toEqual({
      version: 1,
      account_code: '6-1500',
    })
    // The picker closes, the panel stays, and the line says its account.
    await waitFor(() => {
      expect(panel.querySelector('[data-slot="account-picker"]')).toBeNull()
    })
    expect(slot('line-account', panel)).toHaveTextContent('6-1500 Tools and hardware')
    expect(within(panel).getByRole('button', { name: 'Change the code' })).toBeInTheDocument()
  })

  it('changes a coded line to another code, and takes it back to To code', async () => {
    const { user, server } = show({ lines: SIX }, `/finance/card?line=${SOFTWARE_ID}`)

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE SOFTWARE SUBSCRIPTION' })
    expect(panel).toHaveTextContent('Pat Sample on 2 Dec 2026')
    await user.click(await within(panel).findByRole('button', { name: 'Change the code' }))
    await user.type(
      within(panel).getByPlaceholderText('Find an account by its code or name'),
      '6-1200',
    )
    await user.click(await within(panel).findByRole('option', { name: /Travel/ }))
    await waitFor(() => {
      expect(sent(server, 'PATCH', `${LINES}/${SOFTWARE_ID}`)[0]?.body).toEqual({
        version: 1,
        account_code: '6-1200',
      })
    })
    await waitFor(() => {
      expect(slot('line-account', panel)).toHaveTextContent('6-1200 Travel')
    })

    await user.click(within(panel).getByRole('button', { name: 'Back to To code' }))
    await waitFor(() => {
      expect(sent(server, 'POST', UNCODE)[0]?.body).toEqual({
        lines: [{ id: SOFTWARE_ID, version: 2 }],
      })
    })
    await waitFor(() => {
      expect(within(panel).getByText('To code')).toBeInTheDocument()
    })
  })

  it('closes the panel with Esc and gives the focus back to its row', async () => {
    const { user } = show({ lines: SIX }, `/finance/card?month=2026-11&line=${CAFE_ID}`)

    await screen.findByRole('dialog', { name: 'SAMPLE CAFE CARLTON' })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(where()).toBe('/finance/card?month=2026-11')
    expect(within(row(CAFE_ID)).getByRole('link', { name: 'SAMPLE CAFE CARLTON' })).toHaveFocus()
  })

  it('says a line is gone when its statement was deleted', async () => {
    show({ lines: SIX }, '/finance/card?line=dddddddd-0000-4000-8000-00000000ffff')

    expect(
      await screen.findByRole('heading', { name: "That line isn't there any more" }),
    ).toBeInTheDocument()
  })
})

describe('a line someone else changed first', () => {
  it('reads the line again and says so in its panel (409 line_changed)', async () => {
    const { user, server } = show({ lines: SIX }, `/finance/card?line=${CAFE_ID}`)

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE CAFE CARLTON' })
    await within(panel).findByRole('button', { name: /^Code SAMPLE CAFE CARLTON to 6-1300/ })
    // Meanwhile Pat's colleague codes it to Staff meals.
    server.change(CAFE_ID, {
      status: 'coded',
      account: { code: '6-1310', name: 'Staff meals', kind: 'Expense', active: true },
      suggestion: null,
    })
    const reads = sent(server, 'GET', `${LINES}/${CAFE_ID}`).length
    await user.click(
      within(panel).getByRole('button', { name: /^Code SAMPLE CAFE CARLTON to 6-1300/ }),
    )

    const notice = await within(panel).findByRole('alert')
    expect(notice).toHaveTextContent('Someone else changed this line')
    expect(notice).toHaveTextContent(
      'Your change was not saved. The line now shows their change. Check it, then make yours again.',
    )
    // Read again: the panel shows their change, not mine.
    await waitFor(() => {
      expect(sent(server, 'GET', `${LINES}/${CAFE_ID}`).length).toBeGreaterThan(reads)
    })
    await waitFor(() => {
      expect(slot('line-account', panel)).toHaveTextContent('6-1310 Staff meals')
    })
    await user.click(within(notice).getByRole('button', { name: 'Got it' }))
    expect(within(panel).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says so in a notice when the change was made on the row', async () => {
    const { user, server } = show({ lines: SIX })

    const taxi = await rowShown(TAXI_ID)
    server.change(TAXI_ID, { note: 'Airport run' })
    await user.click(within(taxi).getByRole('button', { name: /^Accept 6-1200 Travel/ }))

    expect(await screen.findByText('Someone else changed this line')).toBeInTheDocument()
    // The list is read again, so the row shows their note.
    await waitFor(() => {
      expect(row(TAXI_ID)).toHaveTextContent('Airport run')
    })
    expect(document.querySelector('[data-slot="lines-skipped"]')).toBeNull()
  })

  it('says a line an export took meanwhile is locked (409 line_exported)', async () => {
    const { user, server } = show({ lines: SIX }, `/finance/card?line=${SOFTWARE_ID}`)

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE SOFTWARE SUBSCRIPTION' })
    const note = await within(panel).findByRole('textbox', { name: 'Note' })
    await user.type(note, 'Yearly plan')
    server.change(SOFTWARE_ID, { status: 'exported', export_id: EXPORT_ID })
    await user.click(within(panel).getByRole('button', { name: 'Save the note' }))

    const notice = await within(panel).findByRole('alert')
    expect(notice).toHaveTextContent('This line was exported')
    expect(notice).toHaveTextContent(
      'It is locked, so your change was not saved. Undo the export to change it.',
    )
    await waitFor(() => {
      expect(slot('line-locked', panel)).toBeInTheDocument()
    })
  })
})

describe('many lines at once', () => {
  it('confirms every sure code that matches with one button, and Undo takes them back', async () => {
    const { user, server } = show({ lines: [...SIX, fuel()] })

    await rowShown(TAXI_ID)
    // Two lines have a sure code: the taxi and the fuel.
    await user.click(await screen.findByRole('button', { name: 'Confirm 2 codes' }))

    await waitFor(() => {
      expect(sent(server, 'POST', CONFIRM)).toHaveLength(1)
    })
    // It asked for the lines that match and are sure, 200 at most, then confirmed those.
    const read = sent(server, 'GET', LINES)
      .map((one) => new URLSearchParams(one.search))
      .find((query) => query.get('limit') === '200')
    expect(read?.getAll('status')).toEqual(['to_code'])
    expect(read?.get('suggestion')).toBe('sure')
    expect(read?.get('month')).toBe('2026-11')
    expect(sent(server, 'POST', CONFIRM)[0]?.body).toEqual({
      lines: [
        { id: TAXI_ID, version: 1 },
        { id: FUEL_ID, version: 1 },
      ],
    })
    expect(await screen.findByText('2 codes confirmed.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Confirm \d/ })).not.toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(sent(server, 'POST', UNCODE)[0]?.body).toEqual({
        lines: [
          { id: TAXI_ID, version: 2 },
          { id: FUEL_ID, version: 2 },
        ],
      })
    })
    expect(await screen.findByText('2 lines are To code again.')).toBeInTheDocument()
  })

  it('keeps the filters when it confirms them all', async () => {
    const { user, server } = show(
      { lines: [...SIX, fuel()] },
      '/finance/card?month=2026-11&card_holder=Pat+Sample',
    )

    await rowShown(FUEL_ID)
    await user.click(await screen.findByRole('button', { name: 'Confirm 1 code' }))

    await waitFor(() => {
      expect(sent(server, 'POST', CONFIRM)[0]?.body).toEqual({
        lines: [{ id: FUEL_ID, version: 1 }],
      })
    })
  })

  it('confirms only the picked lines, and lists what was left as it was, with why', async () => {
    const { user, server } = show({ lines: [...SIX, fuel()] })

    await rowShown(TAXI_ID)
    await user.click(
      screen.getByRole('checkbox', { name: 'Pick SAMPLE TAXI MELBOURNE, 3 Nov' }),
    )
    await user.click(screen.getByRole('checkbox', { name: 'Pick SAMPLE FUEL RICHMOND, 12 Nov' }))
    expect(slot('lines-totals')).toHaveTextContent('2 picked')
    // Someone else changes the fuel before the button is pressed.
    server.change(FUEL_ID, { note: 'Site visit' })
    await user.click(screen.getByRole('button', { name: 'Confirm 2 codes' }))

    await waitFor(() => {
      expect(sent(server, 'POST', CONFIRM)).toHaveLength(1)
    })
    expect(await screen.findByText('1 code confirmed.')).toBeInTheDocument()
    const box = await waitFor(() => slot('lines-skipped'))
    expect(within(box).getByRole('status')).toHaveTextContent('1 line was left as it was')
    expect(box).toHaveTextContent(
      'SAMPLE FUEL RICHMOND: Someone else changed it just now. Look at it again, then decide.',
    )
    // Nothing stays picked, and the box goes when it is hidden.
    await waitFor(() => {
      expect(slot('lines-totals')).not.toHaveTextContent('picked')
    })
    await user.click(within(box).getByRole('button', { name: 'Hide this' }))
    expect(document.querySelector('[data-slot="lines-skipped"]')).toBeNull()
  })

  it('takes picked coded lines back to To code', async () => {
    const { user, server } = show({ lines: SIX })

    await rowShown(SOFTWARE_ID)
    await user.click(
      screen.getByRole('checkbox', { name: 'Pick SAMPLE SOFTWARE SUBSCRIPTION, 9 Nov' }),
    )
    await user.click(screen.getByRole('button', { name: 'Take 1 line back to To code' }))

    await waitFor(() => {
      expect(sent(server, 'POST', UNCODE)[0]?.body).toEqual({
        lines: [{ id: SOFTWARE_ID, version: 1 }],
      })
    })
    expect(await screen.findByText('1 line is To code again.')).toBeInTheDocument()
  })

  it('picks every line a batch can change with one box, and never an exported one', async () => {
    const { user } = show({ lines: [...SIX, fuel()] })

    await rowShown(TAXI_ID)
    await user.click(
      screen.getByRole('checkbox', { name: 'Pick every line on this page that can change' }),
    )
    // The taxi and the fuel (sure), and the software (coded): never the question or the locked one.
    expect(slot('lines-totals')).toHaveTextContent('3 picked')
    expect(screen.getByRole('button', { name: 'Confirm 2 codes' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take 1 line back to To code' })).toBeInTheDocument()
    expect(within(row(CAFE_ID)).queryByRole('checkbox')).not.toBeInTheDocument()
    expect(within(row(PARKING_ID)).queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('says one go takes 200 when more are sure', async () => {
    const many = Array.from({ length: 205 }, (_, index) =>
      line({
        id: `dddddddd-0000-4000-8000-000000000${String(index + 100)}`,
        row: index + 2,
        description: `SAMPLE TAXI ${String(index + 1)}`,
      }),
    )
    const { user, server } = show({ lines: many })

    const confirm = await screen.findByRole('button', { name: 'Confirm 200 codes' })
    expect(
      screen.getByText('205 lines have a sure code. One go takes 200, so press it again for the rest.'),
    ).toBeInTheDocument()
    await user.click(confirm)
    await waitFor(() => {
      expect(sent(server, 'POST', CONFIRM)).toHaveLength(1)
    })
    expect((sent(server, 'POST', CONFIRM)[0]?.body as { lines: unknown[] }).lines).toHaveLength(200)
    // The button stays for the rest.
    expect(await screen.findByRole('button', { name: 'Confirm 5 codes' })).toBeInTheDocument()
  })
})

describe("a line's note and receipt", () => {
  it('saves a note, and takes it away when it is emptied', async () => {
    const { user, server } = show({ lines: SIX }, `/finance/card?line=${TAXI_ID}`)

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE TAXI MELBOURNE' })
    const note = await within(panel).findByRole('textbox', { name: 'Note' })
    expect(within(panel).queryByRole('button', { name: 'Save the note' })).not.toBeInTheDocument()
    await user.type(note, 'Airport run for Northwind')
    await user.click(within(panel).getByRole('button', { name: 'Save the note' }))

    await waitFor(() => {
      expect(sent(server, 'PATCH', `${LINES}/${TAXI_ID}`)[0]?.body).toEqual({
        version: 1,
        note: 'Airport run for Northwind',
      })
    })
    expect(await screen.findByText('Note saved.')).toBeInTheDocument()
    await waitFor(() => {
      expect(row(TAXI_ID)).toHaveTextContent('Airport run for Northwind')
    })

    await user.clear(note)
    await user.click(await within(panel).findByRole('button', { name: 'Save the note' }))
    await waitFor(() => {
      expect(sent(server, 'PATCH', `${LINES}/${TAXI_ID}`)[1]?.body).toEqual({
        version: 2,
        note: '',
      })
    })
    expect(await screen.findByText('Note removed.')).toBeInTheDocument()
  })

  it('adds a receipt as a file, and the line stops saying "Missing receipt"', async () => {
    const { user, server } = show({ lines: SIX }, `/finance/card?line=${TAXI_ID}`)

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE TAXI MELBOURNE' })
    await within(panel).findByRole('button', { name: 'Add a receipt' })
    expect(within(panel).getByText('Missing receipt')).toBeInTheDocument()
    await user.upload(slot('receipt-file', panel), pdfFile('taxi.pdf', 4096))

    await waitFor(() => {
      expect(sent(server, 'PUT', `${LINES}/${TAXI_ID}/receipt`)).toHaveLength(1)
    })
    // The file itself went, as a form.
    expect(fileName(sent(server, 'PUT', `${LINES}/${TAXI_ID}/receipt`)[0]?.body)).not.toBeNull()
    expect(await screen.findByText('Receipt saved.')).toBeInTheDocument()
    const link = await within(panel).findByRole('link', { name: /Open the receipt \(PDF\)/ })
    expect(link).toHaveAttribute('href', `/api/v1/finance/card/lines/${TAXI_ID}/receipt`)
    expect(within(panel).queryByText('Missing receipt')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(within(row(TAXI_ID)).queryByText('Missing receipt')).not.toBeInTheDocument()
    })
    expect(within(panel).getByRole('button', { name: 'Swap the receipt' })).toBeInTheDocument()
  })

  it('removes a receipt only after asking', async () => {
    const { user, server } = show({ lines: SIX }, `/finance/card?line=${SOFTWARE_ID}`)

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE SOFTWARE SUBSCRIPTION' })
    await user.click(await within(panel).findByRole('button', { name: 'Remove the receipt' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Remove the receipt?' })
    expect(sent(server, 'DELETE', `${LINES}/${SOFTWARE_ID}/receipt`)).toHaveLength(0)
    await user.click(within(ask).getByRole('button', { name: 'Remove the receipt' }))

    await waitFor(() => {
      expect(sent(server, 'DELETE', `${LINES}/${SOFTWARE_ID}/receipt`)).toHaveLength(1)
    })
    expect(await screen.findByText('Receipt removed.')).toBeInTheDocument()
    await waitFor(() => {
      expect(within(panel).getByText('Missing receipt')).toBeInTheDocument()
    })
  })

  it('refuses a file that is too big before it is sent, in plain words', async () => {
    const { user, server } = show({ lines: SIX }, `/finance/card?line=${TAXI_ID}`)

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE TAXI MELBOURNE' })
    await within(panel).findByRole('button', { name: 'Add a receipt' })
    await user.upload(slot('receipt-file', panel), pdfFile('scan.pdf', 3 * 1024 * 1024))

    const refusal = await waitFor(() => slot('receipt-problem', panel))
    expect(refusal).toHaveTextContent(/2 MB/)
    expect(sent(server, 'PUT', `${LINES}/${TAXI_ID}/receipt`)).toHaveLength(0)
  })

  it("says the server's refusal under the receipt (413 and 422)", async () => {
    const { user } = show(
      {
        lines: SIX,
        instead: {
          [`PUT ${LINES}/${TAXI_ID}/receipt`]: () =>
            problem(413, 'receipt_too_big', 'That file is too big', 'A receipt can be 2 MB.'),
        },
      },
      `/finance/card?line=${TAXI_ID}`,
    )

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE TAXI MELBOURNE' })
    await within(panel).findByRole('button', { name: 'Add a receipt' })
    await user.upload(slot('receipt-file', panel), jpegFile())

    const refusal = await waitFor(() => slot('receipt-problem', panel))
    expect(refusal).toHaveTextContent("The receipt wasn't saved.")
    expect(refusal).toHaveTextContent(/2 MB/)
  })
})

/** Catches a file the page downloads, so the test can read its name. */
function watchDownloads(): HTMLAnchorElement[] {
  class TestURL extends URL {
    static override createObjectURL = vi.fn(() => 'blob:card-export')
    static override revokeObjectURL = vi.fn()
  }
  vi.stubGlobal('URL', TestURL)
  const clicked: HTMLAnchorElement[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this)
  })
  return clicked
}

describe('the export', () => {
  it("offers Admin's layout first, says what stays behind, and exports the coded lines", async () => {
    const clicked = watchDownloads()
    const { server } = show({ lines: SIX })

    await rowShown(TAXI_ID)
    const exports = await waitFor(() => slot('card-exports'))
    expect(
      within(exports)
        .getAllByRole('button', { name: /^Export for/ })
        .map((button) => button.textContent),
    ).toEqual(['Export for Xero', 'Export for MYOB'])
    expect(exports).toHaveTextContent('4 lines are still to code. They stay for a later export.')
    expect(exports).toHaveTextContent('4 spends have no receipt. They are exported all the same.')
    // Two presses before the page draws again.
    const xero = within(exports).getByRole('button', { name: 'Export for Xero' })
    fireEvent.click(xero)
    fireEvent.click(xero)

    await waitFor(() => {
      expect(clicked).toHaveLength(1)
    })
    // A double press makes one export.
    expect(sent(server, 'POST', EXPORTS)).toHaveLength(1)
    expect(sent(server, 'POST', EXPORTS)[0]?.body).toEqual({ month: '2026-11', layout: 'xero' })
    expect(clicked[0]?.download).toBe('card-coding-2026-11-xero.csv')
    expect(
      await screen.findByText('1 line exported for Xero. The file is in your downloads.'),
    ).toBeInTheDocument()
    // Its line is locked, and the export is listed.
    await waitFor(() => {
      expect(within(row(SOFTWARE_ID)).getByText('Exported')).toBeInTheDocument()
    })
    expect(within(row(SOFTWARE_ID)).queryByRole('checkbox')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(slot('exports-made')).toHaveTextContent('For Xero · 1 line · made 3 Dec 2026 by Pat Sample')
    })
    expect(slot('exports-made')).toHaveTextContent('A$960.00')
  })

  it('exports for MYOB when asked', async () => {
    watchDownloads()
    const { user, server } = show({ lines: SIX, form: { export_layout: 'myob' } })

    await rowShown(TAXI_ID)
    const exports = await waitFor(() => slot('card-exports'))
    // MYOB is Admin's layout here, so it comes first.
    expect(
      within(exports)
        .getAllByRole('button', { name: /^Export for/ })
        .map((button) => button.textContent),
    ).toEqual(['Export for MYOB', 'Export for Xero'])
    await user.click(within(exports).getByRole('button', { name: 'Export for MYOB' }))

    await waitFor(() => {
      expect(sent(server, 'POST', EXPORTS)[0]?.body).toEqual({ month: '2026-11', layout: 'myob' })
    })
  })

  it('undoes an export only after asking, and the lines can change again', async () => {
    watchDownloads()
    const { user, server } = show({ lines: SIX })

    await rowShown(TAXI_ID)
    await user.click(await screen.findByRole('button', { name: 'Export for Xero' }))
    await waitFor(() => {
      expect(server.exports).toHaveLength(1)
    })
    const id = server.exports[0]?.id ?? ''
    await user.click(await screen.findByRole('button', { name: 'Undo export' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Undo this export?' })
    expect(ask).toHaveTextContent(
      'Its 1 line goes back to Coded and can change again. If the file is already imported in Xero, take it out there too, or the lines will be there twice.',
    )
    expect(sent(server, 'POST', `${EXPORTS}/${id}/undo`)).toHaveLength(0)
    await user.click(within(ask).getByRole('button', { name: 'Undo the export' }))

    await waitFor(() => {
      expect(sent(server, 'POST', `${EXPORTS}/${id}/undo`)).toHaveLength(1)
    })
    expect(await screen.findByText('Export undone. 1 line is Coded again.')).toBeInTheDocument()
    await waitFor(() => {
      expect(within(row(SOFTWARE_ID)).getByText('Coded')).toBeInTheDocument()
    })
    expect(document.querySelector('[data-slot="exports-made"]')).toBeNull()
    // "Undo export" went with its row: the Exports box has the focus, and it never left the
    // page, so the keyboard carries on from the export buttons.
    const box = screen.getByRole('region', { name: 'Exports' })
    await waitFor(() => {
      expect(box).toHaveFocus()
    })
    expect(within(box).getByRole('button', { name: 'Export for Xero' })).toBeEnabled()
  })

  it('downloads an export again without making a new one', async () => {
    const clicked = watchDownloads()
    const { user, server } = show({
      lines: [parking(), line()],
      exports: [
        {
          id: EXPORT_ID,
          month: '2026-11-01',
          month_label: 'November 2026',
          layout: 'myob',
          line_count: 1,
          total: '18.00',
          made_at: '2026-12-02T03:00:00Z',
          made_by: PAT,
          file_name: 'card-coding-2026-11-myob.csv',
          url: `/api/v1/finance/card/exports/${EXPORT_ID}/file`,
        },
      ],
    })

    await user.click(await screen.findByRole('button', { name: 'Download again' }))
    await waitFor(() => {
      expect(clicked).toHaveLength(1)
    })
    expect(clicked[0]?.download).toBe('card-coding-2026-11-myob.csv')
    expect(sent(server, 'GET', `${EXPORTS}/${EXPORT_ID}/file`)).toHaveLength(1)
    expect(sent(server, 'POST', EXPORTS)).toHaveLength(0)
    // Nothing is coded and waiting, so there is nothing to export.
    expect(screen.queryByRole('button', { name: /^Export for/ })).not.toBeInTheDocument()
  })

  it('says so in plain words when someone else exported first (409 nothing_to_export)', async () => {
    watchDownloads()
    const { user } = show({
      lines: SIX,
      instead: {
        [`POST ${EXPORTS}`]: () =>
          problem(409, 'nothing_to_export', 'Nothing to export', 'No coded line waits.'),
      },
    })

    await user.click(await screen.findByRole('button', { name: 'Export for Xero' }))
    expect(await screen.findByText("The month wasn't exported")).toBeInTheDocument()
    expect(
      await screen.findByText(/Nothing is coded and waiting|No line of this month is coded/),
    ).toBeInTheDocument()
  })

  it('makes the export the Navy button once nothing is left to code', async () => {
    const first = show({ lines: SIX })
    await rowShown(TAXI_ID)
    const outline = await screen.findByRole('button', { name: 'Export for Xero' })
    expect(outline.dataset.variant).toBe('outline')
    first.unmount()

    show({ lines: [software(), parking()] })
    await rowShown(SOFTWARE_ID)
    const navy = await screen.findByRole('button', { name: 'Export for Xero' })
    expect(navy.dataset.variant).toBe('default')
    expect(screen.getByRole('button', { name: 'Export for MYOB' }).dataset.variant).toBe('outline')
  })
})

describe('the focus never falls off the page (engine/DESIGN.md, PLAN-V35 T3-6)', () => {
  /** Nothing a keyboard can use has the focus: the top of the page. */
  function lost(): boolean {
    const active = document.activeElement
    return active === null || active === document.body || !active.isConnected
  }

  it.each([
    ['Esc', async (user: UserEvent) => user.keyboard('{Escape}')],
    [
      '"Keep it"',
      async (user: UserEvent) => user.click(screen.getByRole('button', { name: 'Keep it' })),
    ],
  ])('gives it back to "Undo export" after %s in "Undo this export?"', async (_name, no) => {
    watchDownloads()
    const { user, server } = show({ lines: SIX })

    await rowShown(TAXI_ID)
    await user.click(await screen.findByRole('button', { name: 'Export for Xero' }))
    const opener = await screen.findByRole('button', { name: 'Undo export' })
    await waitFor(() => {
      expect(opener).toBeEnabled()
    })
    opener.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('alertdialog', { name: 'Undo this export?' })
    await no(user)

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Undo export' })).toHaveFocus()
    })
    expect(sent(server, 'POST', `${EXPORTS}/${server.exports[0]?.id ?? ''}/undo`)).toHaveLength(0)
  })

  it.each([
    ['Esc', async (user: UserEvent) => user.keyboard('{Escape}')],
    [
      '"Keep it"',
      async (user: UserEvent) => user.click(screen.getByRole('button', { name: 'Keep it' })),
    ],
  ])('gives it back to "Delete" after %s in "Delete this statement?"', async (_name, no) => {
    const { user, server } = show({ lines: [line(), cafe()] })

    await rowShown(TAXI_ID)
    const opener = screen.getByRole('button', { name: 'Delete November 2026 card statement' })
    opener.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('alertdialog', { name: 'Delete this statement?' })
    await no(user)

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(opener).toHaveFocus()
    })
    expect(sent(server, 'DELETE', `/finance/card/statements/${STATEMENT_ID}`)).toHaveLength(0)
  })

  it('goes to the statement\'s row when "Suggest codes" leaves while AI works', async () => {
    const { user } = show({ lines: [hardware(), line()] })

    await rowShown(HARDWARE_ID)
    const button = screen.getByRole('button', { name: /^Suggest codes for/ })
    button.focus()
    await user.keyboard('{Enter}')

    await screen.findByText('Reading the November 2026 card statement')
    expect(screen.queryByRole('button', { name: /^Suggest codes for/ })).not.toBeInTheDocument()
    await waitFor(() => {
      expect(slot('card-statement')).toHaveFocus()
    })
    expect(lost()).toBe(false)
  })

  it('goes to the Exports box after an export, when the export buttons leave', async () => {
    watchDownloads()
    const { user, server } = show({ lines: [software()] })

    await rowShown(SOFTWARE_ID)
    const button = await screen.findByRole('button', { name: 'Export for Xero' })
    button.focus()
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(server.exports).toHaveLength(1)
    })
    // Nothing is left to export: both buttons go.
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Export for/ })).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Exports' })).toHaveFocus()
    })
  })

  it("goes to the Exports box after the export toast's Undo", async () => {
    watchDownloads()
    const { user, server } = show({ lines: [software()] })

    await rowShown(SOFTWARE_ID)
    await user.click(await screen.findByRole('button', { name: 'Export for Xero' }))
    const undo = await screen.findByRole('button', { name: 'Undo' })
    const id = server.exports[0]?.id ?? ''
    undo.focus()
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(sent(server, 'POST', `${EXPORTS}/${id}/undo`)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Exports' })).toHaveFocus()
    })
    await waitFor(() => {
      expect(lost()).toBe(false)
    })
  })

  it("goes to the line's row after a code toast's Undo", async () => {
    const { user, server } = show({ lines: SIX })

    const taxi = await rowShown(TAXI_ID)
    await user.click(
      within(taxi).getByRole('button', { name: 'Accept 6-1200 Travel for SAMPLE TAXI MELBOURNE' }),
    )
    const undo = await screen.findByRole('button', { name: 'Undo' })
    undo.focus()
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(sent(server, 'POST', UNCODE)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(
        within(row(TAXI_ID)).getByRole('link', { name: 'SAMPLE TAXI MELBOURNE' }),
      ).toHaveFocus()
    })
  })

  it("keeps it on the line's row when the notices go, after Undo by Tab from another control", async () => {
    const { user, server } = show({ lines: SIX })

    const taxi = await rowShown(TAXI_ID)
    await user.click(
      within(taxi).getByRole('button', { name: 'Accept 6-1200 Travel for SAMPLE TAXI MELBOURNE' }),
    )
    const undo = await screen.findByRole('button', { name: 'Undo' })
    // The keyboard comes into the notice from another control, as Tab does.
    const before = within(row(CAFE_ID)).getByRole('link', { name: 'SAMPLE CAFE CARLTON' })
    before.focus()
    undo.focus()
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(sent(server, 'POST', UNCODE)).toHaveLength(1)
    })
    const link = (): HTMLElement =>
      within(row(TAXI_ID)).getByRole('link', { name: 'SAMPLE TAXI MELBOURNE' })
    await waitFor(() => {
      expect(link()).toHaveFocus()
    })
    // The last notice goes: the notices' library must not take the focus back to where it was
    // before the notice.
    toast.dismiss()
    await waitFor(() => {
      expect(document.querySelector('[data-sonner-toast]')).toBeNull()
    })
    expect(link()).toHaveFocus()
  })

  it('stays on the note after "Save the note", when Save and Cancel leave', async () => {
    const { user } = show({ lines: SIX }, `/finance/card?line=${TAXI_ID}`)

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE TAXI MELBOURNE' })
    const note = await within(panel).findByRole('textbox', { name: 'Note' })
    await user.type(note, 'Airport run for Northwind')
    const save = within(panel).getByRole('button', { name: 'Save the note' })
    save.focus()
    await user.keyboard('{Enter}')

    expect(await screen.findByText('Note saved.')).toBeInTheDocument()
    await waitFor(() => {
      expect(within(panel).queryByRole('button', { name: 'Save the note' })).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(within(panel).getByRole('textbox', { name: 'Note' })).toHaveFocus()
    })
  })
})

describe("a line's note is never lost quietly (PLAN-V35 T3-6)", () => {
  it('shows the note as the server saved it, with nothing left to save', async () => {
    // The server hides an email address and a card number in a note.
    const kept = 'Ask [email hidden] about card **** 3333'
    const made: { server?: CardServer } = {}
    const { user, server } = show(
      {
        lines: SIX,
        instead: {
          [`PATCH ${LINES}/${TAXI_ID}`]: () => {
            made.server?.change(TAXI_ID, { note: kept })
            return Response.json({ ...line(), version: 2, note: kept })
          },
        },
      },
      `/finance/card?line=${TAXI_ID}`,
    )
    made.server = server

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE TAXI MELBOURNE' })
    const note = await within(panel).findByRole('textbox', { name: 'Note' })
    await user.type(note, 'Ask jo@sample.test about card 4000.1111.2222.3333')
    await user.click(within(panel).getByRole('button', { name: 'Save the note' }))

    await waitFor(() => {
      expect(note).toHaveValue(kept)
    })
    expect(within(panel).queryByRole('button', { name: 'Save the note' })).not.toBeInTheDocument()
    // And it stays so once the line is read again.
    await waitFor(() => {
      expect(row(TAXI_ID)).toHaveTextContent(kept)
    })
    expect(note).toHaveValue(kept)
  })

  it('keeps words typed and not saved when the panel is closed with Esc and opened again', async () => {
    const { user, server } = show({ lines: SIX }, `/finance/card?line=${TAXI_ID}`)

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE TAXI MELBOURNE' })
    await user.type(await within(panel).findByRole('textbox', { name: 'Note' }), 'Airport run')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(sent(server, 'PATCH', `${LINES}/${TAXI_ID}`)).toHaveLength(0)

    // Another line has its own note: nothing is carried over.
    await user.click(within(row(CAFE_ID)).getByRole('link', { name: 'SAMPLE CAFE CARLTON' }))
    const other = await screen.findByRole('dialog', { name: 'SAMPLE CAFE CARLTON' })
    expect(await within(other).findByRole('textbox', { name: 'Note' })).toHaveValue('')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    await user.click(within(row(TAXI_ID)).getByRole('link', { name: 'SAMPLE TAXI MELBOURNE' }))
    const again = await screen.findByRole('dialog', { name: 'SAMPLE TAXI MELBOURNE' })
    expect(await within(again).findByRole('textbox', { name: 'Note' })).toHaveValue('Airport run')
    expect(within(again).getByText("This note isn't saved yet.")).toBeInTheDocument()
    // Cancel drops them for good.
    await user.click(within(again).getByRole('button', { name: 'Cancel' }))
    expect(within(again).getByRole('textbox', { name: 'Note' })).toHaveValue('')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    await user.click(within(row(TAXI_ID)).getByRole('link', { name: 'SAMPLE TAXI MELBOURNE' }))
    const last = await screen.findByRole('dialog', { name: 'SAMPLE TAXI MELBOURNE' })
    expect(await within(last).findByRole('textbox', { name: 'Note' })).toHaveValue('')
  })
})

describe('on a phone (390px), PLAN-V35 T3-6', () => {
  it("gives a count's link a fingertip's width, even for one digit", async () => {
    show({ lines: SIX })

    await rowShown(TAXI_ID)
    const link = await screen.findByRole('link', { name: 'Lines to code: 4. Show them.' })
    // 44px each way on a touch screen (the real sizes are checked in scripts/card-coding.js).
    expect(link).toHaveClass('touch:min-h-11', 'touch:min-w-11')
  })

  it('puts the badges under the description, so only the amount sits beside it', async () => {
    show({ lines: SIX })

    const taxi = await rowShown(TAXI_ID)
    const amount = slot('line-amount', taxi)
    const badges = slot('line-badges', taxi)
    expect(badges).toHaveTextContent('To code')
    // On a narrow list the side column is no box of its own: the amount stays on the first
    // line, and the badges take a line of their own under the description.
    expect(amount.parentElement).toBe(badges.parentElement)
    expect(badges.parentElement).toHaveClass('contents', '@3xl/lines:flex')
    expect(badges).toHaveClass('basis-full', '@3xl/lines:basis-auto')
    expect(amount).not.toHaveClass('basis-full')
  })
})

describe('an exported line is locked', () => {
  it('says why, has no way to change its code or its note, and still takes a receipt', async () => {
    const { user, server } = show({ lines: SIX }, `/finance/card?line=${PARKING_ID}`)

    const panel = await screen.findByRole('dialog', { name: 'SAMPLE PARKING DOCKLANDS' })
    expect(await waitFor(() => slot('line-locked', panel))).toHaveTextContent(
      'This line was exported, so its code and its note are locked. Undo the export to change them. A receipt can still be added.',
    )
    expect(slot('line-account', panel)).toHaveTextContent('6-1200 Travel')
    expect(panel.querySelector('[data-slot="line-actions"]')).toBeNull()
    expect(within(panel).queryByRole('textbox', { name: 'Note' })).not.toBeInTheDocument()

    await user.upload(slot('receipt-file', panel), jpegFile('parking.jpg'))
    await waitFor(() => {
      expect(sent(server, 'PUT', `${LINES}/${PARKING_ID}/receipt`)).toHaveLength(1)
    })
    expect(await within(panel).findByRole('img', { name: 'The receipt' })).toBeInTheDocument()
  })
})

describe('a statement', () => {
  it('starts the suggestions once, shows AI working, and reads the lines when it ends', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, server } = show({ lines: [hardware(), line()] })

    const shop = await rowShown(HARDWARE_ID)
    expect(shop).toHaveTextContent('No suggestion yet.')
    expect(
      screen.getByText(/AI suggests the rest: it sees the date, the description and the amount/),
    ).toBeInTheDocument()
    await user.dblClick(
      screen.getByRole('button', { name: 'Suggest codes for November 2026 card statement' }),
    )

    expect(await screen.findByText('Reading the November 2026 card statement')).toBeInTheDocument()
    expect(sent(server, 'POST', `/finance/card/statements/${STATEMENT_ID}/suggest`)).toHaveLength(1)
    expect(
      screen.getByText("You can leave this page. We'll tell you when it's done."),
    ).toBeInTheDocument()
    // While it runs there is no second button.
    expect(screen.queryByRole('button', { name: /^Suggest codes/ })).not.toBeInTheDocument()

    // The server ends: the hardware line now has a sure code from AI.
    server.finishSuggest(STATEMENT_ID, [
      hardware({
        suggestion: {
          kind: 'sure',
          by: 'ai',
          account: { code: '6-1500', name: 'Tools and hardware', kind: 'Expense', active: true },
          question: null,
          answers: [],
        },
      }),
    ])
    await vi.advanceTimersByTimeAsync(3_500)

    await waitFor(() => {
      expect(row(HARDWARE_ID)).toHaveTextContent('Suggested: 6-1500 Tools and hardware')
    })
    expect(row(HARDWARE_ID)).toHaveTextContent('Suggested by AI')
    expect(screen.queryByText('Reading the November 2026 card statement')).not.toBeInTheDocument()
    expect(await screen.findByText('The suggestions are in.')).toBeInTheDocument()
  })

  it("doesn't say the suggestions are in when the run failed: the row says why", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, server } = show({ lines: [hardware()] })

    await rowShown(HARDWARE_ID)
    await user.click(screen.getByRole('button', { name: /^Suggest codes for/ }))
    expect(await screen.findByText('Suggesting codes. The lines fill in as they come.')).toBeVisible()
    server.finishSuggest(STATEMENT_ID, [], {
      status: 'failed',
      note: "Our server couldn't reach Claude, so some lines have no suggestion. Code them by hand, or ask again.",
    })
    await vi.advanceTimersByTimeAsync(3_500)

    expect(
      await screen.findByText("Couldn't finish reading the November 2026 card statement"),
    ).toBeInTheDocument()
    expect(screen.getByText(/Our server couldn't reach Claude/)).toBeInTheDocument()
    expect(screen.queryByText('The suggestions are in.')).not.toBeInTheDocument()
  })

  it('says the run\'s own line when it ended with lines left, never "The suggestions are in."', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, server } = show({ lines: [hardware()] })
    const note =
      'Card coding has reached its AI limit for today, so the lines left have no suggestion. Code them by hand, or ask again tomorrow.'

    await rowShown(HARDWARE_ID)
    await user.click(screen.getByRole('button', { name: /^Suggest codes for/ }))
    await screen.findByText('Reading the November 2026 card statement')
    server.finishSuggest(STATEMENT_ID, [], { note })
    await vi.advanceTimersByTimeAsync(3_500)

    // Under the statement, and said once as a toast.
    await waitFor(() => {
      expect(screen.getAllByText(note)).toHaveLength(2)
    })
    expect(slot('suggest-note')).toHaveTextContent(note)
    expect(screen.queryByText('The suggestions are in.')).not.toBeInTheDocument()
  })

  it('with AI off, a press never says AI is suggesting: the merchant rule runs, in plain words', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const off =
      'AI suggestions are switched off, so lines only get the code their merchant got last time. An admin can switch them on in Admin, Settings.'
    const { user, server } = show({
      lines: [hardware()],
      form: { ai_on: false, ai_note: off },
    })

    await rowShown(HARDWARE_ID)
    await user.click(screen.getByRole('button', { name: /^Suggest codes for/ }))
    // While the rule runs: a plain line, and nothing that says AI is at work.
    expect(
      await screen.findByText('Filling in the code each merchant got last time…'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Suggesting codes. The lines fill in as they come.')).toBeNull()
    expect(screen.queryByText('Reading the November 2026 card statement')).toBeNull()
    expect(screen.queryByText(/We'll tell you when it's done/)).toBeNull()

    server.finishSuggest(STATEMENT_ID, [], { note: off })
    await vi.advanceTimersByTimeAsync(3_500)
    await waitFor(() => {
      expect(slot('suggest-note')).toHaveTextContent(off)
    })
    expect(screen.queryByText('The suggestions are in.')).not.toBeInTheDocument()
  })

  it('says why in plain words when the suggestions failed, with a way to ask again', async () => {
    show({
      lines: [hardware()],
      statements: [
        {
          id: STATEMENT_ID,
          month: '2026-11',
          suggest: {
            status: 'failed',
            note: "AI couldn't be reached. The lines can still be coded by hand.",
            started_at: '2026-12-03T00:00:00Z',
            finished_at: '2026-12-03T00:00:05Z',
          },
        },
      ],
    })

    await rowShown(HARDWARE_ID)
    expect(
      await screen.findByText("Couldn't finish reading the November 2026 card statement"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("AI couldn't be reached. The lines can still be coded by hand."),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Suggest codes for November 2026 card statement' }),
    ).toBeEnabled()
  })

  it('says to load the account list when there is none (409 accounts_missing)', async () => {
    const { user } = show({
      lines: [hardware()],
      instead: {
        [`POST /finance/card/statements/${STATEMENT_ID}/suggest`]: () =>
          problem(409, 'accounts_missing', 'No account list', 'Load the account list first.'),
      },
    })

    await rowShown(HARDWARE_ID)
    await user.click(screen.getByRole('button', { name: /^Suggest codes for/ }))
    expect(await screen.findByText(/Load the account list first/)).toBeInTheDocument()
  })

  it('says AI is off in the words the server gives, and still offers the merchant rule', async () => {
    show({
      lines: [hardware()],
      form: { ai_on: false, ai_note: 'AI suggestions are switched off in Admin.' },
    })

    await rowShown(HARDWARE_ID)
    expect(screen.getByText('AI suggestions are switched off in Admin.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Suggest codes for/ })).toBeEnabled()
  })

  it('deletes a statement only after asking, and says what goes with it', async () => {
    const { user, server } = show({ lines: [line(), cafe()] })

    await rowShown(TAXI_ID)
    await user.click(screen.getByRole('button', { name: 'Delete November 2026 card statement' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Delete this statement?' })
    expect(ask).toHaveTextContent(
      "November 2026 card statement goes, with its 2 lines, their codes, notes and receipts. This can't be undone. You can load the right file after.",
    )
    expect(sent(server, 'DELETE', `/finance/card/statements/${STATEMENT_ID}`)).toHaveLength(0)
    await user.click(within(ask).getByRole('button', { name: 'Delete the statement' }))

    await waitFor(() => {
      expect(sent(server, 'DELETE', `/finance/card/statements/${STATEMENT_ID}`)).toHaveLength(1)
    })
    expect(await screen.findByText('Statement deleted.')).toBeInTheDocument()
    // Nothing is left: the page asks for a statement again.
    expect(
      await screen.findByRole('heading', { name: 'No card statement yet.' }),
    ).toBeInTheDocument()
    // "Delete" went with its month: the next step has the focus, not the top of the page.
    await waitFor(() => {
      expect(document.activeElement).toHaveAttribute('data-load')
    })
  })

  it('has no Delete once a line is exported, and says why if the server refuses', async () => {
    const first = show({ lines: SIX })
    await rowShown(TAXI_ID)
    expect(screen.queryByRole('button', { name: /^Delete / })).not.toBeInTheDocument()
    first.unmount()

    const { user } = show({
      lines: [line()],
      instead: {
        [`DELETE /finance/card/statements/${STATEMENT_ID}`]: () =>
          problem(409, 'statement_exported', 'Exported already', 'Undo the export first.'),
      },
    })
    await rowShown(TAXI_ID)
    await user.click(screen.getByRole('button', { name: /^Delete / }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Delete the statement',
      }),
    )
    expect(await screen.findByText("The statement wasn't deleted")).toBeInTheDocument()
    expect(await screen.findByText(/Undo the export/)).toBeInTheDocument()
  })
})
