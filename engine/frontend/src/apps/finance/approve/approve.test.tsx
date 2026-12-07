/**
 * Claims to approve (PLAN-V35 T2-3): the tick, the filters in the address (every link shape), the
 * totals, picking many, Approve with Undo, Mark paid with its pay date, Send back with a note,
 * what a batch left as it was, a Viewer, an approver's own claim, an empty filter and the pay run.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { ApproverClaims, Claim, ClaimSeen } from '@/api/hooks/finance'
import { queryKeys } from '@/api/query'
import { melbourneDate } from '@/lib/format'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import {
  CLAIM_ID,
  FORM,
  JO,
  OWN_ID,
  PAT,
  SECOND_ID,
  THIRD_ID,
  approverPage,
  claim,
  sentBack,
  signedIn,
  skipped,
  toApprove,
} from '../fixtures'
import { payDateEarly } from '../words'
import ApproveClaimsPage from './index'
import { payFloor } from './pay-floor'

const LIST = '/api/v1/finance/approver/claims'
const APPROVE = `${LIST}/approve`
const UNDO = `${LIST}/undo-approve`
const PAY = `${LIST}/pay`
const FORM_PATH = '/api/v1/finance/claims/form'
const PAY_RUN = '/api/v1/finance/approver/pay-run.csv'

const APPROVER: SignIn = signedIn('admin', ['finance.approve'], PAT)

// Toasts are kept outside the page: one test's would still show in the next.
afterEach(() => {
  toast.dismiss()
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

function show(answers: Record<string, unknown>, route = '/finance/approve', signIn = APPROVER) {
  const calls = mockApi({ [FORM_PATH]: FORM, ...answers })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(
    <>
      <ApproveClaimsPage />
      <Where />
    </>,
    { route, queryClient },
  )
  return { ...view, calls }
}

function sent(calls: Call[], method: string, path: string): Call[] {
  return calls.filter((call) => call.method === method && call.path === path)
}

/** The last list request's filter, as the server reads it. */
function asked(calls: Call[]): URLSearchParams {
  return new URLSearchParams(sent(calls, 'GET', LIST).at(-1)?.search ?? '')
}

/** The claims a decision named, by id: each with the change mark the page read. */
function seen(call: Call | undefined): ClaimSeen[] {
  const { claims } = call?.body as { claims: ClaimSeen[] }
  return claims.toSorted((a, b) => a.id.localeCompare(b.id))
}

/** The mark of a claim as the list first shows it, and once a decision has changed it. */
const MARK = toApprove().updated_at
const NEXT_MARK = '2026-12-05T01:00:00.000002Z'

function approved(over: Partial<Claim> = {}): Claim {
  return toApprove({
    status: 'approved',
    status_word: 'Approved',
    decided_by: PAT,
    decided_at: '2026-12-05T01:00:00Z',
    updated_at: NEXT_MARK,
    actions: ['undo_approve', 'mark_paid'],
    ...over,
  })
}

const FIRST = toApprove()
const SECOND = toApprove({ id: SECOND_ID, what_for: 'Paint samples', amount: '620.00' })
/** Pat's own claim, as Pat reads it on the approver's page: nothing to decide. */
const OWN = toApprove({ id: OWN_ID, person: PAT, mine: true, what_for: 'Parking', actions: [] })

function row(id: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-claim-row="${id}"]`)
  if (!found) throw new Error(`no row ${id}`)
  return found
}

describe('Claims to approve, who may open it', () => {
  it('says "Not open to you" without the Approve claims tick, and asks for no claims', async () => {
    const { calls } = show({ [LIST]: approverPage([FIRST]) }, '/finance/approve', signedIn('staff'))

    expect(await screen.findByText('Not open to you')).toBeInTheDocument()
    expect(screen.queryByText('Taxi to the Northwind site')).not.toBeInTheDocument()
    expect(sent(calls, 'GET', LIST)).toHaveLength(0)
  })

  it('lets a Viewer with the tick read the list and the pay run, with nothing to change', async () => {
    const one = claim({ mine: false, actions: [] })
    show(
      {
        [LIST]: approverPage([one], { can_decide: false }),
        [`/api/v1/finance/claims/${CLAIM_ID}`]: one,
      },
      `/finance/approve?claim=${CLAIM_ID}`,
      signedIn('viewer', ['finance.approve'], PAT),
    )

    expect(await screen.findByText(/^View only\./)).toBeInTheDocument()
    expect(row(CLAIM_ID)).toHaveTextContent('Jo Sample')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Approve \d/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download for the pay run' })).toBeEnabled()
    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    expect(panel.querySelector('[data-slot="claim-actions"]')).toBeNull()
    expect(within(panel).getByRole('img', { name: 'The receipt' })).toBeInTheDocument()
  })

  it("shows an approver's own claim with no tick box and no buttons", async () => {
    const { user } = show(
      { [LIST]: approverPage([FIRST, OWN]), [`/api/v1/finance/claims/${OWN_ID}`]: OWN },
      `/finance/approve?claim=${OWN_ID}`,
    )

    await screen.findByRole('link', { name: 'Parking' })
    expect(within(row(OWN_ID)).getByText('Your claim')).toBeInTheDocument()
    expect(within(row(OWN_ID)).queryByRole('checkbox')).not.toBeInTheDocument()
    expect(within(row(CLAIM_ID)).getByRole('checkbox')).toBeInTheDocument()

    const panel = await screen.findByRole('dialog', { name: 'Parking' })
    expect(panel.querySelector('[data-slot="own-claim"]')).toHaveTextContent(
      'This is your own claim. Another approver decides it.',
    )
    expect(panel.querySelector('[data-slot="claim-actions"]')).toBeNull()
    expect(within(panel).queryByRole('button', { name: 'Approve' })).toBeNull()

    // "Pick every claim" never picks my own.
    await user.click(screen.getByRole('checkbox', { name: /^Pick every claim/ }))
    expect(screen.getByRole('button', { name: 'Approve 1 claim' })).toBeInTheDocument()
  })
})

describe('Claims to approve, the filters in the address', () => {
  it.each([
    // Today's and Reporting's links, one of each shape.
    ['?status=sent', { status: ['sent'] }],
    ['?status=sent&age=8%2B', { status: ['sent'], age: ['8+'] }],
    ['?status=sent&age=8+', { status: ['sent'], age: ['8+'] }],
    ['?status=sent&status=approved', { status: ['sent', 'approved'] }],
    ['?status=sent&age=3-7', { status: ['sent'], age: ['3-7'] }],
    ['?status=paid&paid_month=2026-12', { status: ['paid'], paid_month: ['2026-12'] }],
    ['?status=paid&paid_days=30', { status: ['paid'], paid_days: ['30'] }],
    ['?flag=any&status=sent', { status: ['sent'], flag: ['any'] }],
    ['?flag=no_receipt', { flag: ['no_receipt'] }],
    ['?category=travel&month=2026-11', { category: ['travel'], month: ['2026-11'] }],
    [`?person=${JO.id}&sort=newest`, { person: [JO.id], sort: ['newest'] }],
    ['?page=3', { offset: ['50'] }],
    // Nothing a link can't mean reaches the server.
    ['?status=lost&age=9&flag=odd&paid_days=0&month=2026-13&page=-2', {}],
  ])('asks the server for what %s says', async (search, expected) => {
    const { calls } = show({ [LIST]: approverPage([FIRST]) }, `/finance/approve${search}`)

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    const query = asked(calls)
    const got: Record<string, string[]> = {}
    for (const key of new Set(query.keys())) {
      if (key === 'limit' || (key === 'offset' && query.get(key) === '0')) continue
      got[key] = query.getAll(key)
    }
    expect(got).toEqual(expected)
    expect(query.get('limit')).toBe('25')
  })

  it('shows what the address picked, and a link-only filter as a note that comes off', async () => {
    const { user, calls } = show(
      { [LIST]: approverPage([FIRST]) },
      '/finance/approve?status=paid&paid_days=30&age=8%2B',
    )

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    expect(screen.getByRole('button', { name: 'Paid', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sent', pressed: false })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Sent' })).toHaveTextContent('8 days ago or more')

    await user.click(
      screen.getByRole('button', { name: 'Remove this filter: Paid in the last 30 days' }),
    )
    expect(where()).toBe('/finance/approve?age=8%2B&status=paid')
    await waitFor(() => {
      expect(asked(calls).has('paid_days')).toBe(false)
    })
  })

  it('writes a picked filter to the address, from the first page', async () => {
    const { user, calls } = show({ [LIST]: approverPage([FIRST]) }, '/finance/approve?page=2')

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    await user.click(screen.getByRole('button', { name: 'Sent', pressed: false }))
    expect(where()).toBe('/finance/approve?status=sent')

    await user.click(screen.getByRole('combobox', { name: 'Flag' }))
    await user.click(await screen.findByRole('option', { name: 'Over the limit' }))
    expect(where()).toBe('/finance/approve?flag=over_limit&status=sent')

    await user.click(screen.getByRole('radio', { name: 'Newest first' }))
    expect(where()).toBe('/finance/approve?flag=over_limit&sort=newest&status=sent')
    await waitFor(() => {
      expect(asked(calls).get('sort')).toBe('newest')
    })
    expect(asked(calls).get('flag')).toBe('over_limit')
  })

  it('says "No claims match." for an empty filter, with a way back to every claim', async () => {
    const { user, calls } = show(
      {
        [LIST]: (call: Call) =>
          Response.json(
            call.search.includes('flag=')
              ? approverPage([], { amount_total: '0.00' })
              : approverPage([FIRST]),
          ),
      },
      '/finance/approve?flag=over_limit&sort=newest',
    )

    expect(await screen.findByText('No claims match.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show all claims' }))

    expect(where()).toBe('/finance/approve?sort=newest')
    expect(await screen.findByRole('link', { name: 'Taxi to the Northwind site' })).toBeVisible()
    expect(asked(calls).has('flag')).toBe(false)
  })

  it('says "No claims yet." when nobody has sent one', async () => {
    show({ [LIST]: approverPage([], { amount_total: '0.00', people: [] }) })

    expect(await screen.findByText('No claims yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show all claims' })).not.toBeInTheDocument()
  })

  it('says what went wrong in plain words, and Try again reads it again', async () => {
    let fail = true
    const { user } = show({
      [LIST]: () =>
        fail
          ? Response.json(
              { title: 'Something went wrong', status: 500, code: 'server_error' },
              { status: 500 },
            )
          : Response.json(approverPage([FIRST])),
    })

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("The claims couldn't be loaded")
    fail = false
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: 'Taxi to the Northwind site' })).toBeVisible()
  })
})

describe('Claims to approve, the list', () => {
  it("shows the server's totals, whose claim each is, and the flags in words", async () => {
    show({
      [LIST]: approverPage(
        [
          toApprove({
            flags: ['no_receipt', 'over_limit', 'waiting'],
            flag_words: ['No receipt', 'Over the limit', 'Waiting 8 days'],
            receipt: null,
          }),
          SECOND,
        ],
        { total: 12, amount_total: '1240.00' },
      ),
    })

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    const totals = document.querySelector('[data-slot="claims-totals"]')
    expect(totals).toHaveTextContent('12 claims match · A$1,240.00')
    expect(row(CLAIM_ID)).toHaveTextContent('Jo Sample')
    const flags = within(row(CLAIM_ID))
    expect(flags.getByText('No receipt')).toBeInTheDocument()
    expect(flags.getByText('Over the limit')).toBeInTheDocument()
    expect(flags.getByText('Waiting 8 days')).toBeInTheDocument()
    expect(row(SECOND_ID).querySelector('[data-slot="claim-flags"]')).toBeNull()
  })

  it('approves the picked claims with one button, and Undo takes it back', async () => {
    const { user, calls, queryClient } = show({
      [LIST]: approverPage([FIRST, SECOND]),
      [APPROVE]: { done: [approved(), approved({ id: SECOND_ID })], skipped: [] },
      [UNDO]: { done: [FIRST, SECOND], skipped: [] },
    })
    const refreshed = vi.spyOn(queryClient, 'invalidateQueries')

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    expect(screen.queryByRole('button', { name: /^Approve \d/ })).not.toBeInTheDocument()
    await user.click(
      screen.getByRole('checkbox', { name: "Pick Jo Sample's claim: Paint samples" }),
    )
    expect(screen.getByRole('button', { name: 'Approve 1 claim' })).toBeInTheDocument()
    await user.click(
      screen.getByRole('checkbox', { name: "Pick Jo Sample's claim: Taxi to the Northwind site" }),
    )
    expect(document.querySelector('[data-slot="claims-totals"]')).toHaveTextContent('2 picked')
    await user.click(screen.getByRole('button', { name: 'Approve 2 claims' }))

    expect(await screen.findByText('2 claims approved.')).toBeInTheDocument()
    const posts = sent(calls, 'POST', APPROVE)
    expect(posts).toHaveLength(1)
    // Each claim goes with the change mark of its row.
    expect(seen(posts[0])).toEqual([
      { id: CLAIM_ID, updated_at: MARK },
      { id: SECOND_ID, updated_at: MARK },
    ])
    // The lists and Today's items are read again, and nothing stays picked.
    expect(refreshed).toHaveBeenCalledWith({ queryKey: queryKeys.today.items() })
    await waitFor(() => {
      expect(document.querySelector('[data-slot="claims-totals"]')).not.toHaveTextContent('picked')
    })

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(sent(calls, 'POST', UNDO)).toHaveLength(1)
    })
    // Undo names the claims as the approval left them: their new marks.
    expect(seen(sent(calls, 'POST', UNDO)[0])).toEqual([
      { id: CLAIM_ID, updated_at: NEXT_MARK },
      { id: SECOND_ID, updated_at: NEXT_MARK },
    ])
    expect(await screen.findByText('Approval undone for 2 claims.')).toBeInTheDocument()
  })

  it('says, claim by claim, why a batch left some as they were', async () => {
    const third = toApprove({ id: THIRD_ID, what_for: 'Site lunch' })
    const { user } = show({
      [LIST]: approverPage([FIRST, SECOND, third]),
      [APPROVE]: {
        done: [approved()],
        skipped: [
          skipped(SECOND_ID, 'changed', 'This claim was changed by someone else.'),
          skipped(THIRD_ID, 'withdrawn', 'This claim was withdrawn.'),
        ],
      },
    })

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    await user.click(screen.getByRole('checkbox', { name: /^Pick every claim/ }))
    await user.click(screen.getByRole('button', { name: 'Approve 3 claims' }))

    expect(await screen.findByText('1 claim approved.')).toBeInTheDocument()
    const box = document.querySelector<HTMLElement>('[data-slot="claims-skipped"]')
    expect(box).not.toBeNull()
    expect(within(box!).getByRole('status')).toHaveTextContent('2 claims were left as they were')
    const lines = within(box!).getAllByRole('listitem')
    expect(lines[0]).toHaveTextContent(
      'Jo Sample, Paint samples: It changed after you opened it. Look at it again, then decide.',
    )
    expect(lines[1]).toHaveTextContent('Jo Sample, Site lunch: Its person withdrew it.')

    await user.click(within(box!).getByRole('button', { name: 'Hide this' }))
    expect(document.querySelector('[data-slot="claims-skipped"]')).toBeNull()
  })

  it("says the server's own reason when a claim is skipped for being the approver's own", async () => {
    const { user } = show({
      [LIST]: approverPage([FIRST]),
      [APPROVE]: { done: [], skipped: [skipped(CLAIM_ID, 'own_claim', 'It is your own claim.')] },
    })

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    await user.click(screen.getByRole('checkbox', { name: /^Pick Jo Sample's claim/ }))
    await user.click(screen.getByRole('button', { name: 'Approve 1 claim' }))

    const box = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-slot="claims-skipped"]')
      if (!found) throw new Error('no box yet')
      return found
    })
    expect(box).toHaveTextContent('1 claim was left as it was')
    expect(box).toHaveTextContent("It's your own claim. Another approver decides it.")
    expect(screen.queryByText(/approved\.$/)).not.toBeInTheDocument()
  })

  it('marks the picked claims paid on the pay date', async () => {
    // Spent on 27 November. One was sent that day, the other on the 28th in Melbourne.
    const first = approved({ spent_on: '2026-11-27', sent_at: '2026-11-27T03:10:00Z' })
    const second = approved({
      id: SECOND_ID,
      what_for: 'Paint samples',
      spent_on: '2026-11-27',
      // 9:30 pm on the 27th in UTC is 8:30 am on the 28th in Melbourne.
      sent_at: '2026-11-27T21:30:00Z',
    })
    const { user, calls } = show(
      {
        [LIST]: approverPage([first, second]),
        [PAY]: { done: [first, second], skipped: [] },
      },
      '/finance/approve?status=approved',
    )

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    await user.click(screen.getByRole('checkbox', { name: /^Pick every claim/ }))
    expect(screen.getByRole('button', { name: 'Undo approve for 2 claims' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Mark 2 claims paid' }))

    const dialog = await screen.findByRole('dialog', { name: 'Mark 2 claims paid?' })
    const date = within(dialog).getByLabelText('Pay date')
    expect(date).toHaveValue(melbourneDate())
    expect(date).toHaveAttribute('max', melbourneDate())
    // Never before the day the last of them was sent, in Melbourne.
    expect(date).toHaveAttribute('min', '2026-11-28')
    expect(sent(calls, 'POST', PAY)).toHaveLength(0)

    // A day after today is refused before anything is sent.
    await user.clear(date)
    await user.type(date, '2999-01-01')
    await user.click(within(dialog).getByRole('button', { name: 'Mark 2 claims paid' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      "The pay date can't be after today.",
    )
    expect(sent(calls, 'POST', PAY)).toHaveLength(0)

    // So is a day before one of them was sent: the 27th suits the first claim only.
    await user.clear(date)
    await user.type(date, '2026-11-27')
    await user.click(within(dialog).getByRole('button', { name: 'Mark 2 claims paid' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Pick 28 Nov 2026 or later. One of these claims was sent that day.',
    )
    expect(sent(calls, 'POST', PAY)).toHaveLength(0)

    await user.clear(date)
    await user.type(date, '2026-12-01')
    await user.click(within(dialog).getByRole('button', { name: 'Mark 2 claims paid' }))

    expect(await screen.findByText('2 claims marked paid.')).toBeInTheDocument()
    const posts = sent(calls, 'POST', PAY)
    expect(posts).toHaveLength(1)
    expect((posts[0]?.body as { paid_on: string }).paid_on).toBe('2026-12-01')
    expect(seen(posts[0])).toEqual([
      { id: CLAIM_ID, updated_at: NEXT_MARK },
      { id: SECOND_ID, updated_at: NEXT_MARK },
    ])
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Mark 2 claims paid?' })).not.toBeInTheDocument()
    })
  })

  it("says the server's reason for a pay date before the claim was sent", async () => {
    const one = approved()
    const { user } = show({
      [LIST]: approverPage([one]),
      [PAY]: {
        done: [],
        skipped: [skipped(CLAIM_ID, 'pay_date_before_sent', 'The pay date is too early.')],
      },
    })

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    await user.click(screen.getByRole('checkbox', { name: /^Pick Jo Sample's claim/ }))
    await user.click(screen.getByRole('button', { name: 'Mark 1 claim paid' }))
    const dialog = await screen.findByRole('dialog', { name: 'Mark 1 claim paid?' })
    await user.click(within(dialog).getByRole('button', { name: 'Mark 1 claim paid' }))

    const box = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-slot="claims-skipped"]')
      if (!found) throw new Error('no box yet')
      return found
    })
    expect(box).toHaveTextContent(
      'Jo Sample, Taxi to the Northwind site: The pay date is before the day the claim was sent.',
    )
  })

  it('downloads the pay run as the file the server names', async () => {
    const created = vi.fn(() => 'blob:pay-run')
    class TestURL extends URL {
      static override createObjectURL = created
      static override revokeObjectURL = vi.fn()
    }
    vi.stubGlobal('URL', TestURL)
    const clicked: HTMLAnchorElement[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this)
    })
    const { user, calls } = show({
      [LIST]: approverPage([FIRST]),
      [PAY_RUN]: () =>
        new Response('person,total\nJo Sample,84.50\n', {
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': 'attachment; filename="pay-run-2026-12-07.csv"',
          },
        }),
    })

    await user.click(await screen.findByRole('button', { name: 'Download for the pay run' }))

    await waitFor(() => {
      expect(clicked).toHaveLength(1)
    })
    expect(sent(calls, 'GET', PAY_RUN)).toHaveLength(1)
    expect(clicked[0]?.download).toBe('pay-run-2026-12-07.csv')
    expect(clicked[0]?.getAttribute('href')).toBe('blob:pay-run')
    expect(screen.getByRole('button', { name: 'Download for the pay run' })).toBeEnabled()
  })
})

describe('The earliest pay date', () => {
  it('is the Melbourne day the claim was sent, or its day of the spend when that is later', () => {
    expect(payFloor([])).toBeNull()
    // 9:30 pm on 7 December in UTC is 8:30 am on the 8th in Melbourne.
    expect(payFloor([{ spent_on: '2026-12-01', sent_at: '2026-12-07T21:30:00Z' }])).toEqual({
      day: '2026-12-08',
      why: 'sent',
    })
    // The day of the spend was changed to a later day after it was sent.
    expect(payFloor([{ spent_on: '2026-12-06', sent_at: '2026-12-04T03:10:00Z' }])).toEqual({
      day: '2026-12-06',
      why: 'spent',
    })
  })

  it('is the latest of a few claims, so one date suits them all', () => {
    expect(
      payFloor([
        { spent_on: '2026-12-01', sent_at: '2026-12-02T03:00:00Z' },
        { spent_on: '2026-12-05', sent_at: '2026-12-05T03:00:00Z' },
        { spent_on: '2026-11-20', sent_at: '2026-11-21T03:00:00Z' },
      ]),
    ).toEqual({ day: '2026-12-05', why: 'sent' })
  })

  it('says which day and why, for one claim and for a few', () => {
    expect(payDateEarly('8 Dec 2026', 'sent', 1)).toBe(
      'Pick 8 Dec 2026 or later. The claim was sent that day.',
    )
    expect(payDateEarly('6 Dec 2026', 'spent', 3)).toBe(
      'Pick 6 Dec 2026 or later. One of these claims was spent that day.',
    )
  })
})

describe('Claims to approve, one claim', () => {
  function withClaim(
    one: Claim,
    more: Record<string, unknown> = {},
    over: Partial<ApproverClaims> = {},
  ) {
    return show(
      {
        [LIST]: approverPage([one], over),
        [`/api/v1/finance/claims/${one.id}`]: one,
        ...more,
      },
      `/finance/approve?claim=${one.id}`,
    )
  }

  it('approves a claim from its panel', async () => {
    const { user, calls } = withClaim(FIRST, { [APPROVE]: { done: [approved()], skipped: [] } })

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    expect(panel).toHaveTextContent('Jo Sample')
    await user.click(within(panel).getByRole('button', { name: 'Approve' }))

    expect(await screen.findByText('1 claim approved.')).toBeInTheDocument()
    expect(sent(calls, 'POST', APPROVE)[0]?.body).toEqual({
      claims: [{ id: CLAIM_ID, updated_at: MARK }],
    })
    // The panel shows the new step at once, with what an approved claim can do.
    expect(await within(panel).findByRole('button', { name: 'Mark paid' })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Undo approve' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })

  it('sends a claim back only with a note saying what needs fixing', async () => {
    const back = sentBack({ mine: false, actions: [] })
    const path = `${LIST}/${CLAIM_ID}/send-back`
    const { user, calls } = withClaim(FIRST, { [path]: back })

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.click(within(panel).getByRole('button', { name: 'Send back' }))
    const dialog = await screen.findByRole('dialog', { name: 'Send this claim back?' })
    expect(dialog).toHaveTextContent('Jo Sample, Taxi to the Northwind site, A$84.50')

    await user.click(within(dialog).getByRole('button', { name: 'Send it back' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Say what needs fixing.')
    expect(sent(calls, 'POST', path)).toHaveLength(0)

    await user.type(
      within(dialog).getByLabelText('What needs fixing?'),
      '  The receipt is cut off.  ',
    )
    await user.click(within(dialog).getByRole('button', { name: 'Send it back' }))

    expect(await screen.findByText('Claim sent back to Jo Sample.')).toBeInTheDocument()
    expect(sent(calls, 'POST', path)[0]?.body).toEqual({
      note: 'The receipt is cut off.',
      updated_at: MARK,
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Send this claim back?' })).toBeNull()
    })
    // The approver reads the note, without "Saving sends the claim again."
    const note = await waitFor(() => {
      const found = panel.querySelector<HTMLElement>('[data-slot="sent-back-note"]')
      if (!found) throw new Error('no note yet')
      return found
    })
    expect(note).toHaveTextContent('The receipt is cut off. Please add the whole receipt.')
    expect(note).not.toHaveTextContent('Saving sends the claim again.')
  })

  it("shows the server's refusal under the note, and keeps the note", async () => {
    const path = `${LIST}/${CLAIM_ID}/send-back`
    const { user } = withClaim(FIRST, {
      [path]: () =>
        Response.json(
          {
            title: "That claim can't be sent back",
            status: 409,
            code: 'already_approved',
            detail: 'It was approved already.',
          },
          { status: 409 },
        ),
    })

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.click(within(panel).getByRole('button', { name: 'Send back' }))
    const dialog = await screen.findByRole('dialog', { name: 'Send this claim back?' })
    await user.type(within(dialog).getByLabelText('What needs fixing?'), 'Wrong day')
    await user.click(within(dialog).getByRole('button', { name: 'Send it back' }))

    await waitFor(() => {
      expect(dialog.querySelector('[data-slot="send-back-problem"]')).toHaveTextContent(
        "The claim wasn't sent back. It was approved already.",
      )
    })
    expect(within(dialog).getByLabelText('What needs fixing?')).toHaveValue('Wrong day')
  })

  it('undoes an approval and marks one claim paid from its panel', async () => {
    const one = approved()
    const { user, calls } = withClaim(one, {
      [UNDO]: { done: [FIRST], skipped: [] },
    })

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.click(within(panel).getByRole('button', { name: 'Mark paid' }))
    const dialog = await screen.findByRole('dialog', { name: 'Mark 1 claim paid?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(sent(calls, 'POST', PAY)).toHaveLength(0)

    await user.click(within(panel).getByRole('button', { name: 'Undo approve' }))
    expect(await screen.findByText('Approval undone for 1 claim.')).toBeInTheDocument()
    expect(sent(calls, 'POST', UNDO)[0]?.body).toEqual({
      claims: [{ id: CLAIM_ID, updated_at: NEXT_MARK }],
    })
    expect(await within(panel).findByRole('button', { name: 'Approve' })).toBeInTheDocument()
  })

  it('leaves a claim that changed after it was opened, says why, and shows it as it is now', async () => {
    // Jo made it A$5,000.00 and took the receipt away after Pat opened it.
    const now = toApprove({
      amount: '5000.00',
      receipt: null,
      flags: ['no_receipt', 'over_limit'],
      flag_words: ['No receipt', 'Over the limit'],
      updated_at: '2026-12-06T00:00:00.000003Z',
    })
    let changed = false
    const one = `/api/v1/finance/claims/${CLAIM_ID}`
    const { user, calls } = show(
      {
        [LIST]: () => Response.json(approverPage([changed ? now : FIRST])),
        [one]: () => Response.json(changed ? now : FIRST),
        [APPROVE]: () => {
          changed = true
          return Response.json({
            done: [],
            skipped: [skipped(CLAIM_ID, 'changed', 'It changed since it was last read.')],
          })
        },
      },
      `/finance/approve?claim=${CLAIM_ID}`,
    )

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    expect(panel).toHaveTextContent('A$84.50')
    await user.click(within(panel).getByRole('button', { name: 'Approve' }))

    // What Pat read went with the click: the mark of the claim at A$84.50.
    await waitFor(() => {
      expect(sent(calls, 'POST', APPROVE)).toHaveLength(1)
    })
    expect(seen(sent(calls, 'POST', APPROVE)[0])).toEqual([{ id: CLAIM_ID, updated_at: MARK }])
    // The box says why, as for any other claim a batch left.
    const box = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-slot="claims-skipped"]')
      if (!found) throw new Error('no box yet')
      return found
    })
    expect(box).toHaveTextContent('1 claim was left as it was')
    expect(box).toHaveTextContent(
      'Jo Sample, Taxi to the Northwind site: It changed after you opened it. Look at it again, then decide.',
    )
    expect(screen.queryByText(/approved\.$/)).not.toBeInTheDocument()
    // The claim is read again: the panel and the row show A$5,000.00 and no receipt.
    await waitFor(() => {
      expect(panel).toHaveTextContent('A$5,000.00')
    })
    expect(within(panel).getByText('No receipt', { selector: 'p' })).toBeInTheDocument()
    await waitFor(() => {
      expect(row(CLAIM_ID)).toHaveTextContent('A$5,000.00')
    })

    // Approve again sends the new mark: what Pat reads now.
    await user.click(within(panel).getByRole('button', { name: 'Approve' }))
    await waitFor(() => {
      expect(sent(calls, 'POST', APPROVE)).toHaveLength(2)
    })
    expect(seen(sent(calls, 'POST', APPROVE)[1])).toEqual([
      { id: CLAIM_ID, updated_at: now.updated_at },
    ])
  })

  it('reads the claim again when Send back finds it changed, and says why under the note', async () => {
    const now = toApprove({ amount: '5000.00', updated_at: '2026-12-06T00:00:00.000003Z' })
    let changed = false
    const path = `${LIST}/${CLAIM_ID}/send-back`
    const { user, calls } = show(
      {
        [LIST]: () => Response.json(approverPage([changed ? now : FIRST])),
        [`/api/v1/finance/claims/${CLAIM_ID}`]: () => Response.json(changed ? now : FIRST),
        [path]: () => {
          changed = true
          return Response.json(
            {
              title: 'Nothing was changed',
              status: 409,
              code: 'changed',
              detail: 'It changed since it was last read. Open it again.',
            },
            { status: 409 },
          )
        },
      },
      `/finance/approve?claim=${CLAIM_ID}`,
    )

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.click(within(panel).getByRole('button', { name: 'Send back' }))
    const dialog = await screen.findByRole('dialog', { name: 'Send this claim back?' })
    await user.type(within(dialog).getByLabelText('What needs fixing?'), 'Wrong day')
    await user.click(within(dialog).getByRole('button', { name: 'Send it back' }))

    await waitFor(() => {
      expect(dialog.querySelector('[data-slot="send-back-problem"]')).toHaveTextContent(
        "The claim wasn't sent back. It changed after you opened it. Look at it again, then decide.",
      )
    })
    expect(sent(calls, 'POST', path)[0]?.body).toEqual({ note: 'Wrong day', updated_at: MARK })
    await waitFor(() => {
      expect(panel).toHaveTextContent('A$5,000.00')
    })
  })

  it('closes the claim back to the same filter', async () => {
    const { user } = show(
      { [LIST]: approverPage([FIRST]), [`/api/v1/finance/claims/${CLAIM_ID}`]: FIRST },
      `/finance/approve?status=sent&age=8%2B&claim=${CLAIM_ID}`,
    )

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.click(within(panel).getByRole('button', { name: 'Close' }))

    await waitFor(() => {
      expect(where()).toBe('/finance/approve?age=8%2B&status=sent')
    })
  })
})

describe('Claims to approve, where the focus goes after a change', () => {
  const SENT_BACK_PATH = `${LIST}/${CLAIM_ID}/send-back`

  /** The list as it is before a change, then (once `moved` says so) as it is after. */
  function listThatMoves(before: Claim[], after: Claim[], moved: () => boolean) {
    return () => Response.json(approverPage(moved() ? after : before))
  }

  function list(): HTMLElement {
    return screen.getByRole('region', { name: 'Claims to approve' })
  }

  it("puts the focus on the approved claim's row once its button is gone", async () => {
    const { user } = show({
      [LIST]: approverPage([FIRST, SECOND]),
      [APPROVE]: { done: [approved({ id: SECOND_ID })], skipped: [] },
    })

    await screen.findByRole('link', { name: 'Paint samples' })
    await user.click(
      screen.getByRole('checkbox', { name: "Pick Jo Sample's claim: Paint samples" }),
    )
    await user.click(screen.getByRole('button', { name: 'Approve 1 claim' }))

    expect(await screen.findByText('1 claim approved.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Approve 1 claim' })).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Paint samples' })).toHaveFocus()
    })
  })

  it('puts the focus on the next row when the approved claim leaves the list', async () => {
    let done = false
    const { user, calls } = show(
      {
        [LIST]: listThatMoves([FIRST, SECOND], [SECOND], () => done),
        [APPROVE]: () => {
          done = true
          return Response.json({ done: [approved()], skipped: [] })
        },
      },
      '/finance/approve?status=sent',
    )

    await screen.findByRole('link', { name: 'Paint samples' })
    await user.click(
      screen.getByRole('checkbox', { name: "Pick Jo Sample's claim: Taxi to the Northwind site" }),
    )
    await user.click(screen.getByRole('button', { name: 'Approve 1 claim' }))

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Taxi to the Northwind site' })).toBeNull()
    })
    expect(sent(calls, 'POST', APPROVE)).toHaveLength(1)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Paint samples' })).toHaveFocus()
    })
  })

  it('puts the focus on the list itself when its last row is gone', async () => {
    let done = false
    const { user } = show(
      {
        [LIST]: listThatMoves([FIRST], [], () => done),
        [APPROVE]: () => {
          done = true
          return Response.json({ done: [approved()], skipped: [] })
        },
      },
      '/finance/approve?status=sent',
    )

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    await user.click(screen.getByRole('checkbox', { name: /^Pick every claim/ }))
    await user.click(screen.getByRole('button', { name: 'Approve 1 claim' }))

    expect(await screen.findByText('No claims match.')).toBeInTheDocument()
    await waitFor(() => {
      expect(list()).toHaveFocus()
    })
    expect(document.body).not.toHaveFocus()
  })

  it('gives the focus back to Mark paid on Esc, and to the row once the claims are paid', async () => {
    const one = approved()
    const { user } = show(
      {
        [LIST]: approverPage([one]),
        [PAY]: { done: [one], skipped: [] },
      },
      '/finance/approve?status=approved',
    )

    await screen.findByRole('link', { name: 'Taxi to the Northwind site' })
    await user.click(screen.getByRole('checkbox', { name: /^Pick every claim/ }))
    const open = screen.getByRole('button', { name: 'Mark 1 claim paid' })
    await user.click(open)
    await screen.findByRole('dialog', { name: 'Mark 1 claim paid?' })

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Mark 1 claim paid?' })).toBeNull()
    })
    await waitFor(() => {
      expect(open).toHaveFocus()
    })

    await user.click(open)
    const dialog = await screen.findByRole('dialog', { name: 'Mark 1 claim paid?' })
    await user.click(within(dialog).getByRole('button', { name: 'Mark 1 claim paid' }))
    expect(await screen.findByText('1 claim marked paid.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Mark 1 claim paid?' })).toBeNull()
    })
    // Nothing is picked now, so its button is gone: the claim's row.
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Taxi to the Northwind site' })).toHaveFocus()
    })
  })

  it("keeps the focus in the claim's panel after Approve and after Send back", async () => {
    const back = sentBack({ mine: false, actions: [] })
    const { user } = show(
      {
        [LIST]: approverPage([FIRST]),
        [`/api/v1/finance/claims/${CLAIM_ID}`]: FIRST,
        [SENT_BACK_PATH]: back,
      },
      `/finance/approve?claim=${CLAIM_ID}`,
    )

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    // Cancel gives the focus back to the button that asked.
    const ask = within(panel).getByRole('button', { name: 'Send back' })
    await user.click(ask)
    const first = await screen.findByRole('dialog', { name: 'Send this claim back?' })
    await user.click(within(first).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(ask).toHaveFocus()
    })

    // Sent back: its buttons are gone, so the panel itself.
    await user.click(ask)
    const dialog = await screen.findByRole('dialog', { name: 'Send this claim back?' })
    await user.type(within(dialog).getByLabelText('What needs fixing?'), 'The receipt is cut off.')
    await user.click(within(dialog).getByRole('button', { name: 'Send it back' }))
    expect(await screen.findByText('Claim sent back to Jo Sample.')).toBeInTheDocument()
    await waitFor(() => {
      expect(within(panel).queryByRole('button', { name: 'Send back' })).toBeNull()
    })
    await waitFor(() => {
      expect(panel).toHaveFocus()
    })
  })

  it("keeps the focus in the claim's panel after Approve takes its button away", async () => {
    const { user } = show(
      {
        [LIST]: approverPage([FIRST]),
        [`/api/v1/finance/claims/${CLAIM_ID}`]: FIRST,
        [APPROVE]: { done: [approved()], skipped: [] },
      },
      `/finance/approve?claim=${CLAIM_ID}`,
    )

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.click(within(panel).getByRole('button', { name: 'Approve' }))

    expect(await within(panel).findByRole('button', { name: 'Mark paid' })).toBeInTheDocument()
    await waitFor(() => {
      expect(panel).toHaveFocus()
    })
  })

  it('puts the focus on the list when a closed claim has no row in it', async () => {
    const { user } = show(
      {
        [LIST]: approverPage([SECOND]),
        [`/api/v1/finance/claims/${CLAIM_ID}`]: approved(),
      },
      `/finance/approve?claim=${CLAIM_ID}&status=sent`,
    )

    await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Taxi to the Northwind site' })).toBeNull()
    })
    await waitFor(() => {
      expect(list()).toHaveFocus()
    })
  })

  it('keeps the focus on "Download for the pay run" while the file is made and after', async () => {
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = vi.fn(() => 'blob:pay-run')
        static override revokeObjectURL = vi.fn()
      },
    )
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    let send: (answer: Response) => void = () => undefined
    const { user, calls } = show({
      [LIST]: approverPage([FIRST]),
      [PAY_RUN]: () =>
        new Promise<Response>((answer) => {
          send = answer
        }),
    })

    const button = await screen.findByRole('button', { name: 'Download for the pay run' })
    await user.click(button)

    // Marked as off, never `disabled`: a disabled button drops the focus to the top of the page.
    const busy = await screen.findByRole('button', { name: 'Getting the file…' })
    expect(busy).toBe(button)
    await waitFor(() => {
      expect(busy).toHaveAttribute('aria-disabled', 'true')
    })
    expect(busy).not.toHaveAttribute('disabled')
    expect(busy).toHaveFocus()
    // A second press while it runs asks for nothing more.
    await user.click(busy)
    expect(sent(calls, 'GET', PAY_RUN)).toHaveLength(1)

    send(
      new Response('person,total\n', {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="pay-run-2026-12-07.csv"',
        },
      }),
    )
    await waitFor(() => {
      expect(busy).not.toHaveAttribute('aria-disabled')
    })
    expect(busy).toHaveFocus()
  })
})
