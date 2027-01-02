/**
 * Card coding's two file sheets (PLAN-V35 T3-4, choices 20 to 22) against the fake server: a card
 * statement with a preview, the columns picked the first time and remembered the next, how a spend
 * is written, the month and a name, then the load; the account list with its preview; and each
 * refusal in plain words under the file field. Made-up names only.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { PAT, signedIn } from '../fixtures'
import {
  cardServer,
  field,
  fileName,
  problem,
  sent,
  type CardServerOptions,
} from './fake-server'
import { csvProblem, matchAccounts } from './files'
import {
  ACCOUNTS,
  cafe,
  CAFE_ID,
  csvFile,
  hardware,
  line,
  PREVIEW_NEEDS_COLUMNS,
  PREVIEW_READY,
  SECOND_STATEMENT_ID,
} from './fixtures'
import CardCodingPage from './index'

/** Today, for every test here: a date of another year shows its year, and this data is from 2026. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-04T03:00:00Z') })
})

const PREVIEW = '/finance/card/statements/preview'
const LOAD = '/finance/card/statements/load'
const ACCOUNTS_PREVIEW_PATH = '/finance/card/accounts/preview'
const ACCOUNTS_LOAD = '/finance/card/accounts/load'

const CODER: SignIn = signedIn('staff', ['finance.card_coding'], PAT)

afterEach(() => {
  toast.dismiss()
})

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

function where(): string {
  return screen.getByTestId('where').textContent
}

function show(options: CardServerOptions = {}, route = '/finance/card?load=statement') {
  const server = cardServer(options)
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), CODER)
  const view = renderWithProviders(
    <>
      <CardCodingPage />
      <Where />
    </>,
    { route, queryClient },
  )
  return { ...view, server }
}

/** A new bank's file: no columns known until they are sent with it. */
function firstTime(form: string) {
  return field(form, 'columns') === null ? PREVIEW_NEEDS_COLUMNS : PREVIEW_READY
}

/** The two lines the sample file holds, as a second statement of November. */
const NEW_LINES = [
  line({ statement_id: SECOND_STATEMENT_ID }),
  cafe({ statement_id: SECOND_STATEMENT_ID }),
]

async function statementSheet(): Promise<HTMLElement> {
  return screen.findByRole('dialog', { name: 'Load the card statement' })
}

function fileInput(sheet: HTMLElement): HTMLInputElement {
  return within(sheet).getByLabelText('The CSV file')
}

describe('loading a card statement', () => {
  it("says the columns are a guess when the server picked them from the file's names", async () => {
    // The default look: columns picked, and not remembered from an earlier load.
    const { user } = show({ lines: [hardware()] })

    const sheet = await statementSheet()
    await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile('nov.csv'))
    await waitFor(() => {
      expect(sheet.querySelector('[data-slot="columns-source"]')).toHaveTextContent(
        "A guess from the file's column names. Change one if it is wrong.",
      )
    })
  })

  it('opens from the address (Ctrl+K), and says what the file is and what is kept', async () => {
    show({ lines: [hardware()] })

    const sheet = await statementSheet()
    expect(sheet).toHaveTextContent(
      'The file itself is never kept, and a card number keeps only its last 4 digits.',
    )
    expect(await within(sheet).findByLabelText('The CSV file')).toHaveAttribute('accept')
    expect(within(sheet).getByText('A CSV file from the bank, 5 MB at most.')).toBeInTheDocument()
    // Nothing to load yet: no button but Cancel.
    expect(within(sheet).queryByRole('button', { name: /^Load \d/ })).not.toBeInTheDocument()
  })

  it("asks which column is which for a new bank's file, then loads it with those", async () => {
    const { user, server } = show({ lines: [hardware()], preview: firstTime, loads: NEW_LINES })

    const sheet = await statementSheet()
    await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile('nov.csv'))

    // The first look sends the file alone: the server guesses, or remembers.
    await waitFor(() => {
      expect(sent(server, 'POST', PREVIEW)).toHaveLength(1)
    })
    const first = sent(server, 'POST', PREVIEW)[0]?.body
    expect(fileName(first)).not.toBeNull()
    expect(field(first, 'columns')).toBeNull()
    expect(field(first, 'spends_are')).toBeNull()

    expect(await within(sheet).findByRole('status')).toHaveTextContent(
      'Pick the date, the description and the amount to go on.',
    )
    // Nothing was guessed, so nothing says so.
    expect(sheet).not.toHaveTextContent("A guess from the file's column names.")
    // The file's own first rows help to pick.
    const raw = within(sheet).getByRole('group', { name: 'The first rows, as the file has them' })
    expect(within(raw).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Posted',
      'Details',
      'Debit',
      'Cardholder',
    ])
    expect(raw).toHaveTextContent('SAMPLE TAXI MELBOURNE')
    expect(within(sheet).queryByRole('button', { name: /^Load \d/ })).not.toBeInTheDocument()

    // "Check again" with a column missing says which.
    await user.click(within(sheet).getByRole('button', { name: 'Check again' }))
    expect(within(sheet).getByText('Pick the column with the date.')).toBeInTheDocument()
    expect(within(sheet).getByText('Pick the column with the amount.')).toBeInTheDocument()
    expect(sent(server, 'POST', PREVIEW)).toHaveLength(1)

    for (const [question, column] of [
      ['Which column is the date?', 'Posted'],
      ['Which column is the description?', 'Details'],
      ['Which column is the amount?', 'Debit'],
      ['Which column is the card holder?', 'Cardholder'],
    ] as const) {
      await user.click(within(sheet).getByRole('combobox', { name: question }))
      await user.click(await screen.findByRole('option', { name: column }))
    }
    await user.click(within(sheet).getByRole('radio', { name: 'Below zero, like -27.40' }))
    await user.click(within(sheet).getByRole('button', { name: 'Check again' }))

    await waitFor(() => {
      expect(sent(server, 'POST', PREVIEW)).toHaveLength(2)
    })
    const second = sent(server, 'POST', PREVIEW)[1]?.body
    expect(JSON.parse(field(second, 'columns') ?? '{}')).toEqual({
      date: 'Posted',
      description: 'Details',
      amount: 'Debit',
      card_holder: 'Cardholder',
    })
    expect(field(second, 'spends_are')).toBe('negative')
    // A name is for the load only.
    expect(field(second, 'label')).toBeNull()

    await waitFor(() => {
      expect(sheet.querySelector('[data-slot="statement-summary"]')).toHaveTextContent(
        "2 lines would load for November 2026. 1 row can't be read.",
      )
    })
    expect(sheet).toHaveTextContent("Row 4: The date can't be read: not a date.")
    // The columns are the person's own picks: nothing calls them a guess.
    expect(sheet.querySelector('[data-slot="columns-source"]')).toBeNull()
    const sample = sheet.querySelector<HTMLElement>('[data-slot="statement-sample"]')
    expect(sample).toHaveTextContent('SAMPLE TAXI MELBOURNE')
    expect(sample).toHaveTextContent('Row 2 · 3 Nov · Jo Sample')
    expect(sample).toHaveTextContent('A$27.40')
    expect(within(sheet).getByLabelText('Statement month')).toHaveValue('2026-11')

    await user.type(within(sheet).getByLabelText('Name'), 'Second card, November')
    // Two presses before the page draws again load once.
    const load = within(sheet).getByRole('button', { name: 'Load 2 lines' })
    fireEvent.click(load)
    fireEvent.click(load)

    await waitFor(() => {
      expect(sent(server, 'POST', LOAD)).toHaveLength(1)
    })
    const loaded = sent(server, 'POST', LOAD)[0]?.body
    expect(fileName(loaded)).not.toBeNull()
    expect(JSON.parse(field(loaded, 'columns') ?? '{}')).toEqual({
      date: 'Posted',
      description: 'Details',
      amount: 'Debit',
      card_holder: 'Cardholder',
    })
    expect(field(loaded, 'month')).toBe('2026-11')
    expect(field(loaded, 'label')).toBe('Second card, November')

    expect(
      await screen.findByText('2 lines loaded. 1 got the code its merchant had last time.'),
    ).toBeInTheDocument()
    // The sheet closes on the statement's month, with every line of it.
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Load the card statement' })).toBeNull()
    })
    expect(where()).toBe('/finance/card?month=2026-11')
    await waitFor(() => {
      expect(document.querySelector(`[data-line-row="${CAFE_ID}"]`)).not.toBeNull()
    })
    expect(sent(server, 'POST', LOAD)).toHaveLength(1)
    expect(screen.getByText('Second card, November')).toBeInTheDocument()
  })

  it('offers the columns it remembers the next time, ready to load at once', async () => {
    const { user, server } = show({
      lines: [hardware()],
      preview: () => ({ ...PREVIEW_READY, remembered: true }),
      loads: NEW_LINES,
    })

    const sheet = await statementSheet()
    await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile())

    await within(sheet).findByRole('button', { name: 'Load 2 lines' })
    expect(sheet).toHaveTextContent(
      "These are the columns picked last time for this bank's file. Change one if it is wrong.",
    )
    expect(within(sheet).getByRole('combobox', { name: 'Which column is the date?' })).toHaveTextContent(
      'Posted',
    )
    // Nothing to pick, so the file's raw rows stay out of the way.
    expect(
      within(sheet).queryByRole('group', { name: 'The first rows, as the file has them' }),
    ).not.toBeInTheDocument()
    expect(sent(server, 'POST', PREVIEW)).toHaveLength(1)

    // A changed pick must be checked before it can load.
    await user.click(within(sheet).getByRole('radio', { name: 'Below zero, like -27.40' }))
    expect(within(sheet).queryByRole('button', { name: /^Load \d/ })).not.toBeInTheDocument()
    expect(
      within(sheet).getByText('You changed something. Check again to see what would load.'),
    ).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })

  it("starts on the page's month when that month has no statement yet", async () => {
    const { user, server } = show(
      { lines: [hardware()], preview: () => PREVIEW_READY },
      '/finance/card?month=2026-12&load=statement',
    )

    const sheet = await statementSheet()
    await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile())
    await waitFor(() => {
      expect(sent(server, 'POST', PREVIEW)).toHaveLength(1)
    })
    expect(field(sent(server, 'POST', PREVIEW)[0]?.body, 'month')).toBe('2026-12')
  })

  describe('a month that hasn\'t started (PLAN-V35 T3-6)', () => {
    const NOT_STARTED =
      "A statement's month can't be after this month, December 2026. Pick this month or an earlier one."

    /** 8 pm on Friday 4 December 2026 in Melbourne. Only the date is set: timers stay real. */
    function december(): void {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-04T09:00:00Z'))
    }

    it("offers no month after this one, and says so at once for a typed one, with nothing sent", async () => {
      december()
      const { user, server } = show({
        lines: [hardware()],
        preview: () => ({ ...PREVIEW_READY, remembered: true }),
        loads: NEW_LINES,
      })

      const sheet = await statementSheet()
      await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile())
      const month = await within(sheet).findByLabelText('Statement month')
      // The month's own picker stops at this month, in Melbourne.
      expect(month).toHaveAttribute('max', '2026-12')

      fireEvent.change(month, { target: { value: '2027-01' } })
      expect(await within(sheet).findByText(NOT_STARTED)).toBeInTheDocument()
      expect(month).toHaveAttribute('aria-invalid', 'true')
      await user.click(within(sheet).getByRole('button', { name: 'Check again' }))
      expect(sent(server, 'POST', PREVIEW)).toHaveLength(1)
      expect(sent(server, 'POST', LOAD)).toHaveLength(0)

      // This month is fine.
      fireEvent.change(month, { target: { value: '2026-12' } })
      expect(within(sheet).queryByText(NOT_STARTED)).not.toBeInTheDocument()
      await user.click(within(sheet).getByRole('button', { name: 'Check again' }))
      await waitFor(() => {
        expect(sent(server, 'POST', PREVIEW)).toHaveLength(2)
      })
      expect(field(sent(server, 'POST', PREVIEW)[1]?.body, 'month')).toBe('2026-12')
    })

    it("doesn't start on a month from the address that hasn't started", async () => {
      december()
      const { user, server } = show(
        { lines: [hardware()], preview: () => PREVIEW_READY },
        '/finance/card?month=2027-03&load=statement',
      )

      const sheet = await statementSheet()
      await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile())
      await waitFor(() => {
        expect(sent(server, 'POST', PREVIEW)).toHaveLength(1)
      })
      expect(field(sent(server, 'POST', PREVIEW)[0]?.body, 'month')).toBeNull()
      expect(await within(sheet).findByLabelText('Statement month')).toHaveValue('2026-11')
    })

    it("says the server's refusal in its own words (422 month_not_started), under the month", async () => {
      // This computer's clock is a month ahead of the server's: the server still refuses.
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2027-01-04T09:00:00Z'))
      const refusal = (): Response =>
        Response.json(
          {
            title: "That month hasn't started",
            status: 422,
            detail: NOT_STARTED,
            code: 'month_not_started',
            errors: [{ field: 'body.month', message: NOT_STARTED }],
            request_id: 'R2D2C3PO',
          },
          { status: 422 },
        )
      const { user, server } = show({
        lines: [hardware()],
        preview: () => ({ ...PREVIEW_READY, remembered: true }),
        loads: NEW_LINES,
        instead: { [`POST ${LOAD}`]: refusal },
      })

      const sheet = await statementSheet()
      await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile())
      await user.click(await within(sheet).findByRole('button', { name: 'Load 2 lines' }))

      await waitFor(() => {
        expect(sent(server, 'POST', LOAD)).toHaveLength(1)
      })
      const month = within(sheet).getByLabelText('Statement month')
      await waitFor(() => {
        expect(month).toHaveAttribute('aria-invalid', 'true')
      })
      expect(month).toHaveAccessibleDescription(NOT_STARTED)
      // Said once: not under the file too.
      expect(within(sheet).getAllByText(NOT_STARTED)).toHaveLength(1)
      expect(where()).toBe('/finance/card?load=statement')
    })

    it("says the server's refusal under the file when it refuses the first look", async () => {
      const { user } = show({
        lines: [hardware()],
        preview: () =>
          Response.json(
            {
              title: "That month hasn't started",
              status: 422,
              detail: NOT_STARTED,
              code: 'month_not_started',
              request_id: 'R2D2C3PO',
            },
            { status: 422 },
          ),
      })

      const sheet = await statementSheet()
      await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile())
      expect(await within(sheet).findByText(NOT_STARTED)).toBeInTheDocument()
    })
  })

  it('refuses a file that is no CSV, is empty or is too big before it is sent', async () => {
    const { user, server } = show({ lines: [hardware()], form: { statement_max_bytes: 1024 } })

    const sheet = await statementSheet()
    const input = await within(sheet).findByLabelText<HTMLInputElement>('The CSV file')
    // The picker's own filter is not the check: a file of another kind still says why.
    fireEvent.change(input, {
      target: { files: [new File(['%PDF-'], 'statement.pdf', { type: 'application/pdf' })] },
    })
    expect(
      await within(sheet).findByText(
        "That file isn't a CSV file. In the bank's site, download the statement as CSV, then pick that.",
      ),
    ).toBeInTheDocument()

    await user.click(within(sheet).getByRole('button', { name: 'Pick another file' }))
    expect(fileInput(sheet)).toHaveFocus()
    fireEvent.change(fileInput(sheet), {
      target: { files: [new File([], 'empty.csv', { type: 'text/csv' })] },
    })
    expect(
      await within(sheet).findByText('That file is empty. Pick another one.'),
    ).toBeInTheDocument()

    fireEvent.change(fileInput(sheet), { target: { files: [csvFile('big.csv', 4096)] } })
    expect(
      await within(sheet).findByText(
        'That file is 4 KB. A card statement can be 1 KB at most. Split it and load each part.',
      ),
    ).toBeInTheDocument()
    expect(sent(server, 'POST', PREVIEW)).toHaveLength(0)
    expect(csvProblem({ name: 'nov.CSV', size: 10 }, 1024, 'statement')).toBeNull()
  })

  it.each([
    [
      422,
      'csv_unreadable',
      "Row 1 has no columns. Is this the bank's CSV file?",
      "Row 1 has no columns. Is this the bank's CSV file?",
    ],
    [
      422,
      'csv_columns',
      'The amount column "Debit" isn\'t in this file.',
      'The amount column "Debit" isn\'t in this file.',
    ],
    [413, 'csv_too_large', 'A card statement can be 5 MB at most.', 'A card statement can be 5 MB at most.'],
  ])("says the server's refusal under the file (%i %s)", async (status, code, detail, wanted) => {
    const { user } = show({
      lines: [hardware()],
      preview: () => problem(status, code, 'That file was refused', detail),
    })

    const sheet = await statementSheet()
    await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile())

    const refusal = await waitFor(() => {
      const found = sheet.querySelector<HTMLElement>('[data-slot="file-problem"]')
      if (!found) throw new Error('no refusal yet')
      return found
    })
    expect(refusal).toHaveTextContent(wanted)
    expect(fileInput(sheet)).toHaveAttribute('aria-invalid', 'true')
    expect(within(sheet).queryByRole('button', { name: /^Load \d/ })).not.toBeInTheDocument()
  })

  it('says so when every line is loaded already, before and after a load (409 nothing_new)', async () => {
    const { user } = show({
      lines: [hardware()],
      preview: () => ({ ...PREVIEW_READY, remembered: true, ready: 0, already_loaded: 2 }),
    })

    const sheet = await statementSheet()
    await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile())
    expect(
      await within(sheet).findByText(
        'Nothing new to load: every line of this file is loaded already.',
      ),
    ).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: /^Load \d/ })).not.toBeInTheDocument()
  })

  it('keeps the sheet open with the reason when the load is refused', async () => {
    // The preview said 2 were new; someone else loaded the same file meanwhile.
    const { user, server } = show({
      lines: [hardware()],
      preview: () => ({ ...PREVIEW_READY, remembered: true }),
      loads: [],
    })

    const sheet = await statementSheet()
    await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile())
    await user.click(await within(sheet).findByRole('button', { name: 'Load 2 lines' }))

    await waitFor(() => {
      expect(sent(server, 'POST', LOAD)).toHaveLength(1)
    })
    expect(
      await within(sheet).findByText(
        'Every line of this file is loaded already, so nothing new was loaded.',
      ),
    ).toBeInTheDocument()
    expect(where()).toBe('/finance/card?load=statement')
  })

  it('closes on Cancel and gives the focus back to the button that opened it', async () => {
    const { user } = show({ lines: [hardware()] }, '/finance/card')

    const open = await screen.findByRole('button', { name: 'Load the card statement' })
    await user.click(open)
    const sheet = await statementSheet()
    await user.click(within(sheet).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Load the card statement' })).toBeNull()
    })
    expect(where()).toBe('/finance/card')
    expect(screen.getByRole('button', { name: 'Load the card statement' })).toHaveFocus()
  })
})

describe('loading the account list', () => {
  it('shows what the file would change, then loads it once', async () => {
    const { user, server } = show({ lines: [hardware()] }, '/finance/card?load=accounts')

    const sheet = await screen.findByRole('dialog', { name: 'Load the account list' })
    expect(sheet).toHaveTextContent(
      'The chart of accounts as Xero or MYOB exports it, as a CSV file.',
    )
    await user.upload(
      await within(sheet).findByLabelText('The CSV file'),
      csvFile('chart-of-accounts.csv'),
    )

    await waitFor(() => {
      expect(sent(server, 'POST', ACCOUNTS_PREVIEW_PATH)).toHaveLength(1)
    })
    expect(fileName(sent(server, 'POST', ACCOUNTS_PREVIEW_PATH)[0]?.body)).not.toBeNull()
    await waitFor(() => {
      expect(sheet.querySelector('[data-slot="accounts-summary"]')).toHaveTextContent(
        "Xero's list of 5 accounts. 1 new, 1 changed, 3 the same. 1 account that can be picked today isn't in the file: it is switched off, and lines coded to it keep it. 1 row can't be read.",
      )
    })
    expect(sheet).toHaveTextContent('Row 7: The row has no code.')
    expect(sheet.querySelector('[data-slot="accounts-sample"]')).toHaveTextContent('6-1600Freight')

    const load = within(sheet).getByRole('button', { name: 'Load 5 accounts' })
    fireEvent.click(load)
    fireEvent.click(load)
    await waitFor(() => {
      expect(sent(server, 'POST', ACCOUNTS_LOAD)).toHaveLength(1)
    })
    expect(
      await screen.findByText('Account list loaded. 6 accounts can be picked.'),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Load the account list' })).toBeNull()
    })
    expect(sent(server, 'POST', ACCOUNTS_LOAD)).toHaveLength(1)
    expect(where()).toBe('/finance/card')
  })

  it("says the server's refusal under the file (422 no_accounts)", async () => {
    const { user } = show(
      {
        lines: [hardware()],
        accountsPreview: problem(422, 'no_accounts', 'No accounts found', 'No row has a code.'),
      },
      '/finance/card?load=accounts',
    )

    const sheet = await screen.findByRole('dialog', { name: 'Load the account list' })
    await user.upload(await within(sheet).findByLabelText('The CSV file'), csvFile('list.csv'))

    expect(
      await within(sheet).findByText(
        'No account in this file can be read. Check it is the chart of accounts, as CSV.',
      ),
    ).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: /^Load \d/ })).not.toBeInTheDocument()
  })

  it('says a file is too big for an account list, before it is sent', async () => {
    const { server } = show(
      { lines: [hardware()], form: { accounts_max_bytes: 1024 } },
      '/finance/card?load=accounts',
    )

    const sheet = await screen.findByRole('dialog', { name: 'Load the account list' })
    fireEvent.change(await within(sheet).findByLabelText('The CSV file'), {
      target: { files: [csvFile('big.csv', 4096)] },
    })
    expect(
      await within(sheet).findByText('That file is 4 KB. An account list can be 1 KB at most.'),
    ).toBeInTheDocument()
    expect(sent(server, 'POST', ACCOUNTS_PREVIEW_PATH)).toHaveLength(0)
  })
})

describe('finding an account to pick', () => {
  it('matches every typed word in the code or the name, codes that start with it first', () => {
    expect(matchAccounts(ACCOUNTS, '').map((account) => account.code)).toEqual(
      ACCOUNTS.map((account) => account.code),
    )
    expect(matchAccounts(ACCOUNTS, 'meals').map((account) => account.name)).toEqual([
      'Client meals',
      'Staff meals',
    ])
    expect(matchAccounts(ACCOUNTS, 'staff MEALS').map((account) => account.code)).toEqual([
      '6-1310',
    ])
    expect(matchAccounts(ACCOUNTS, '6-13').map((account) => account.code)).toEqual([
      '6-1300',
      '6-1310',
    ])
    expect(matchAccounts(ACCOUNTS, 'nothing')).toEqual([])
  })
})
