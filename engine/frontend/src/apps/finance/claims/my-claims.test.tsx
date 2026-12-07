/**
 * My claims (PLAN-V35 T2-3): the list by step, every state, sending a claim with and without a
 * receipt, a double tap, a file that can't be a receipt, the server's own refusal, a sent-back
 * claim, withdrawing, and the receipt shown through its own route only.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { Claim } from '@/api/hooks/finance'
import { queryKeys } from '@/api/query'
import { melbourneDate } from '@/lib/format'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asPhone } from '@/test/screen'
import {
  CLAIM_ID,
  FORM,
  SECOND_ID,
  claim,
  fakePhoto,
  jpegFile,
  myPage,
  pdfFile,
  sentBack,
  signedIn,
} from '../fixtures'
import MyClaimsPage from './index'

const LIST = '/api/v1/finance/claims'
const FORM_PATH = '/api/v1/finance/claims/form'
const ONE = `/api/v1/finance/claims/${CLAIM_ID}`

// Toasts are kept outside the page: one test's would still show in the next.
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

function show(
  answers: Record<string, unknown>,
  route = '/finance/claims',
  signIn: SignIn = signedIn('staff'),
) {
  const calls = mockApi({ [FORM_PATH]: FORM, ...answers })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(
    <>
      <MyClaimsPage />
      <Where />
    </>,
    { route, queryClient },
  )
  return { ...view, calls }
}

function problem(status: number, code: string, title: string, detail: string): Response {
  return Response.json({ title, status, code, detail }, { status })
}

function sent(calls: Call[], method: string, path: string): Call[] {
  return calls.filter((call) => call.method === method && call.path === path)
}

/** A text field of the multipart body, or null when it wasn't sent. */
function field(body: unknown, name: string): string | null {
  const match = new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`).exec(String(body))
  return match ? (match[1] ?? '') : null
}

function hasFile(body: unknown): boolean {
  return /name="file"; filename="/.test(String(body))
}

function receiptInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('[data-slot="receipt-file"]')
  if (!input) throw new Error('no receipt input')
  return input
}

type User = ReturnType<typeof show>['user']

/** Opens the form and fills what a claim must have. */
async function fill(user: User, amount = '84.50'): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: 'New claim' }))
  const form = await screen.findByRole('dialog', { name: 'New claim' })
  await user.type(await within(form).findByLabelText('What was it for?'), 'Taxi to the site')
  await user.click(within(form).getByRole('combobox', { name: 'Category' }))
  await user.click(await screen.findByRole('option', { name: 'Travel' }))
  await user.type(within(form).getByLabelText('Amount, GST included'), amount)
  return form
}

describe('My claims, the list', () => {
  it('shows a skeleton, then each claim with its step in words', async () => {
    show({
      [LIST]: myPage([
        claim(),
        claim({
          id: SECOND_ID,
          what_for: 'Paint samples',
          amount: '1240.00',
          status: 'paid',
          status_word: 'Paid',
          flags: ['over_limit'],
          flag_words: ['Over the limit'],
          actions: [],
        }),
      ]),
    })

    expect(screen.getByText('Loading the claims.').closest('[role="status"]')).not.toBeNull()
    const rows = await screen.findAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Taxi to the Northwind site')
    expect(rows[0]).toHaveTextContent('A$84.50')
    expect(within(rows[0]).getByText('Sent')).toBeInTheDocument()
    expect(rows[1]).toHaveTextContent('A$1,240.00')
    expect(within(rows[1]).getByText('Paid')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Over the limit')).toBeInTheDocument()
    expect(screen.queryByText('Loading the claims.')).not.toBeInTheDocument()
  })

  it('says "No claims yet." with what to do next', async () => {
    const { user } = show({ [LIST]: myPage([]) })

    expect(await screen.findByText('No claims yet.')).toBeInTheDocument()
    expect(screen.getByText(/Send it with New claim/)).toBeInTheDocument()
    const buttons = screen.getAllByRole('button', { name: 'New claim' })
    expect(buttons).toHaveLength(2)
    await user.click(buttons[1])
    expect(where()).toBe('/finance/claims?new=1')
  })

  it('says "No claims at this step." with a way back to all of them', async () => {
    const { user, calls } = show({ [LIST]: myPage([]) }, '/finance/claims?status=paid')

    expect(await screen.findByText('No claims at this step.')).toBeInTheDocument()
    expect(sent(calls, 'GET', LIST)[0]?.search).toBe('?status=paid&limit=25&offset=0')
    await user.click(screen.getByRole('button', { name: 'Show all my claims' }))
    expect(where()).toBe('/finance/claims')
    expect(await screen.findByText('No claims yet.')).toBeInTheDocument()
  })

  it('asks for a step, and keeps it in the address', async () => {
    const { user, calls } = show({ [LIST]: myPage([claim()]) })

    await screen.findAllByRole('listitem')
    await user.click(screen.getByRole('radio', { name: 'Sent back' }))

    expect(where()).toBe('/finance/claims?status=sent_back')
    await waitFor(() => {
      expect(sent(calls, 'GET', LIST).at(-1)?.search).toContain('status=sent_back')
    })
  })

  it('says what went wrong in plain words, and Try again reads it again', async () => {
    let fail = true
    const { user } = show({
      [LIST]: () =>
        fail
          ? problem(500, 'server_error', 'Something went wrong', 'Try again in a moment.')
          : Response.json(myPage([claim()])),
    })

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("The claims couldn't be loaded")
    fail = false
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Taxi to the Northwind site')).toBeInTheDocument()
  })

  it('says claims need an account where sign-in is off, and asks the server nothing', () => {
    const { calls } = show({ [LIST]: myPage([claim()]) }, '/finance/claims?new=1', {
      state: 'off',
    })

    expect(screen.getByText('Claims need an account')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New claim' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  it("says claims need an account for the server's no_account", async () => {
    const none = (): Response =>
      problem(401, 'no_account', 'Sign in first', 'Claims need an account.')
    show({ [LIST]: none, [FORM_PATH]: none })

    expect(await screen.findByText('Claims need an account')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New claim' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('My claims, sending a claim', () => {
  it('sends a claim with no receipt: money as text, no GST field, then the list and a clear form', async () => {
    let made = false
    const { user, calls } = show({
      [LIST]: (call: Call) => {
        if (call.method === 'POST') {
          made = true
          return Response.json(claim({ receipt: null, what_for: 'Taxi to the site' }), {
            status: 201,
          })
        }
        return Response.json(
          myPage(made ? [claim({ receipt: null, what_for: 'Taxi to the site' })] : []),
        )
      },
    })

    const form = await fill(user, '84.5')
    expect(within(form).getByText(/No receipt yet/)).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Send claim' }))

    expect(await screen.findByText('Claim sent.')).toBeInTheDocument()
    const posts = sent(calls, 'POST', LIST)
    expect(posts).toHaveLength(1)
    const body = posts[0]?.body
    expect(posts[0]?.headers?.get('content-type')).toMatch(/^multipart\/form-data; boundary=/)
    expect(field(body, 'amount')).toBe('84.50')
    expect(field(body, 'what_for')).toBe('Taxi to the site')
    expect(field(body, 'category')).toBe('travel')
    expect(field(body, 'spent_on')).toBe(melbourneDate())
    expect(field(body, 'job_kind')).toBe('none')
    expect(field(body, 'gst')).toBeNull()
    expect(field(body, 'job_id')).toBeNull()
    expect(hasFile(body)).toBe(false)

    // The panel closes, the new claim is in the list, and the form is empty when opened again.
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(where()).toBe('/finance/claims')
    expect(await screen.findByRole('link', { name: 'Taxi to the site' })).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'New claim' })[0])
    const again = await screen.findByRole('dialog', { name: 'New claim' })
    expect(within(again).getByLabelText('What was it for?')).toHaveValue('')
    expect(within(again).getByLabelText('Amount, GST included')).toHaveValue('')
  })

  it('sends "No GST on this receipt" as a GST of 0.00', async () => {
    const { user, calls } = show({
      [LIST]: (call: Call) =>
        call.method === 'POST'
          ? Response.json(claim({ gst: '0.00' }), { status: 201 })
          : Response.json(myPage([])),
    })

    const form = await fill(user)
    await user.click(within(form).getByRole('checkbox', { name: 'No GST on this receipt' }))
    await user.click(within(form).getByRole('button', { name: 'Send claim' }))

    await screen.findByText('Claim sent.')
    expect(field(sent(calls, 'POST', LIST)[0]?.body, 'gst')).toBe('0.00')
  })

  it('sends a claim with its receipt, after showing which file it is', async () => {
    const { user, calls } = show({
      [LIST]: (call: Call) =>
        call.method === 'POST'
          ? Response.json(claim(), { status: 201 })
          : Response.json(myPage([])),
    })

    const form = await fill(user)
    await user.upload(receiptInput(), pdfFile('taxi.pdf', 4096))
    const preview = await waitFor(() => {
      const box = form.querySelector<HTMLElement>('[data-slot="receipt-preview"]')
      if (!box) throw new Error('no preview yet')
      return box
    })
    expect(preview).toHaveTextContent('taxi.pdf')
    expect(preview).toHaveTextContent('4 KB')
    expect(within(form).queryByText(/No receipt yet/)).not.toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Send claim' }))

    await screen.findByText('Claim sent.')
    const posts = sent(calls, 'POST', LIST)
    expect(posts).toHaveLength(1)
    expect(hasFile(posts[0]?.body)).toBe(true)
  })

  it('sends once when Send claim is tapped twice', async () => {
    let release: (response: Response) => void = () => undefined
    const { user, calls } = show({
      [LIST]: (call: Call) => {
        if (call.method !== 'POST') return Response.json(myPage([]))
        return new Promise<Response>((resolve) => {
          release = resolve
        }) as unknown as Response
      },
    })

    const form = await fill(user)
    const send = within(form).getByRole('button', { name: 'Send claim' })
    // Two taps before the page draws again, then the form's own submit once more.
    fireEvent.click(send)
    fireEvent.click(send)
    fireEvent.submit(form.querySelector('form')!)

    const busy = await within(form).findByRole('button', { name: 'Sending…' })
    expect(busy).toBeDisabled()
    await user.click(busy)
    expect(sent(calls, 'POST', LIST)).toHaveLength(1)

    release(Response.json(claim(), { status: 201 }))
    await screen.findByText('Claim sent.')
    expect(sent(calls, 'POST', LIST)).toHaveLength(1)
  })

  it('says a file is too big before anything is sent', async () => {
    const { user, calls } = show({ [LIST]: myPage([]) })

    const form = await fill(user)
    await user.upload(receiptInput(), pdfFile('scan.pdf', 3 * 1024 * 1024))

    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'That file is 3 MB. A receipt can be 2 MB at most. Take a new photo, or choose a smaller file.',
    )
    expect(form.querySelector('[data-slot="receipt-preview"]')).toBeNull()
    expect(sent(calls, 'POST', LIST)).toHaveLength(0)
  })

  it('says a file just over the most is more than 2 MB, never "2 MB" beside "2 MB at most"', async () => {
    const { user, calls } = show({ [LIST]: myPage([]) })

    const form = await fill(user)
    await user.upload(receiptInput(), pdfFile('scan.pdf', 2 * 1024 * 1024 + 20_000))

    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'That file is more than 2 MB. A receipt can be 2 MB at most. Take a new photo, or choose a smaller file.',
    )
    expect(sent(calls, 'POST', LIST)).toHaveLength(0)
  })

  it('says a file of the wrong kind is not a receipt, whatever its name says', async () => {
    const { user, calls } = show({ [LIST]: myPage([]) })

    const form = await fill(user)
    await user.upload(receiptInput(), fakePhoto('notes.jpg'))

    expect(await within(form).findByRole('alert')).toHaveTextContent(
      "That file isn't a JPEG, a PNG or a PDF. Take a photo, or choose another file.",
    )
    expect(form.querySelector('[data-slot="receipt-preview"]')).toBeNull()
    expect(sent(calls, 'POST', LIST)).toHaveLength(0)
  })

  it("shows the server's own refusal as it is, and keeps what was typed", async () => {
    const { user, calls } = show({
      [LIST]: (call: Call) =>
        call.method === 'POST'
          ? problem(
              413,
              'receipt_too_big',
              'That file is too big',
              'A receipt can be 2 MB at most. Take a new photo, or choose a smaller file.',
            )
          : Response.json(myPage([])),
    })

    const form = await fill(user)
    await user.upload(receiptInput(), jpegFile())
    await waitFor(() => {
      expect(form.querySelector('[data-slot="receipt-preview"]')).not.toBeNull()
    })
    await user.click(within(form).getByRole('button', { name: 'Send claim' }))

    await waitFor(() => {
      expect(form).toHaveTextContent('A receipt can be 2 MB at most.')
    })
    expect(sent(calls, 'POST', LIST)).toHaveLength(1)
    expect(screen.queryByText('Claim sent.')).not.toBeInTheDocument()
    expect(within(form).getByLabelText('What was it for?')).toHaveValue('Taxi to the site')
    expect(within(form).getByRole('button', { name: 'Send claim' })).toBeEnabled()
  })

  it('says what is missing under each field, and sends nothing', async () => {
    const { user, calls } = show({ [LIST]: myPage([]) })

    await user.click(await screen.findByRole('button', { name: 'New claim' }))
    const form = await screen.findByRole('dialog', { name: 'New claim' })
    await user.click(await within(form).findByRole('button', { name: 'Send claim' }))

    expect(within(form).getByText('Say what it was for.')).toBeInTheDocument()
    expect(within(form).getByText('Pick a category.')).toBeInTheDocument()
    expect(
      within(form).getByText('Enter the amount in dollars and cents, like 84.50.'),
    ).toBeInTheDocument()
    expect(within(form).getByLabelText('What was it for?')).toHaveFocus()
    expect(sent(calls, 'POST', LIST)).toHaveLength(0)
  })

  it('takes a field’s error away as soon as that field is fixed, and keeps the others', async () => {
    const { user } = show({ [LIST]: myPage([]) })

    await user.click(await screen.findByRole('button', { name: 'New claim' }))
    const form = await screen.findByRole('dialog', { name: 'New claim' })
    await user.click(await within(form).findByRole('button', { name: 'Send claim' }))
    const what = within(form).getByLabelText('What was it for?')
    expect(what).toBeInvalid()

    await user.type(what, 'T')

    expect(within(form).queryByText('Say what it was for.')).not.toBeInTheDocument()
    expect(what).not.toBeInvalid()
    // The fields not touched yet still say what is wrong.
    expect(within(form).getByText('Pick a category.')).toBeInTheDocument()
    const amount = within(form).getByLabelText('Amount, GST included')
    expect(amount).toBeInvalid()
    await user.type(amount, '8')
    expect(amount).not.toBeInvalid()
    expect(
      within(form).queryByText('Enter the amount in dollars and cents, like 84.50.'),
    ).not.toBeInTheDocument()
    expect(within(form).getByText('Pick a category.')).toBeInTheDocument()
  })

  it('says an amount over the limit can still be sent', async () => {
    const { user } = show({ [LIST]: myPage([]) })

    const form = await fill(user, '500.01')

    expect(
      within(form).getByText(/Over the A\$500\.00 limit\. You can still send it/),
    ).toBeVisible()
  })

  it('lets a Viewer send a claim', async () => {
    const { user, calls } = show(
      {
        [LIST]: (call: Call) =>
          call.method === 'POST'
            ? Response.json(claim(), { status: 201 })
            : Response.json(myPage([])),
      },
      '/finance/claims',
      signedIn('viewer'),
    )

    const form = await fill(user)
    await user.click(within(form).getByRole('button', { name: 'Send claim' }))

    await screen.findByText('Claim sent.')
    expect(sent(calls, 'POST', LIST)).toHaveLength(1)
  })

  it('opens the form from the address Home and Ctrl+K use', async () => {
    show({ [LIST]: myPage([]) }, '/finance/claims?new=1')

    expect(await screen.findByRole('dialog', { name: 'New claim' })).toBeInTheDocument()
  })
})

describe('My claims, one claim', () => {
  function withClaim(one: Claim, more: Record<string, unknown> = {}) {
    return show({ [LIST]: myPage([one]), [ONE]: one, ...more }, `/finance/claims?claim=${CLAIM_ID}`)
  }

  it('opens the claim named in the address, with its receipt through its own route', async () => {
    withClaim(claim())

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    expect(within(panel).getByText('Waiting for an approver.')).toBeInTheDocument()
    const picture = within(panel).getByRole('img', { name: 'The receipt' })
    expect(picture).toHaveAttribute('src', `/api/v1/finance/claims/${CLAIM_ID}/receipt`)
    expect(within(panel).getByText('Northwind fit-out')).toBeInTheDocument()
    expect(within(panel).getByText('A$7.68')).toBeInTheDocument()
  })

  it.each([
    'https://example.test/receipt.jpg',
    '//example.test/receipt.jpg',
    '/api/v1/finance/claims/../../auth/logout',
    'javascript:alert(1)',
  ])('never draws a receipt from %s', async (url) => {
    withClaim(
      claim({
        receipt: { content_type: 'image/jpeg', size_bytes: 10, added_at: '2026-12-04', url },
      }),
    )

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    expect(within(panel).queryByRole('img')).not.toBeInTheDocument()
    expect(panel.querySelector(`[href="${url}"], [src="${url}"]`)).toBeNull()
  })

  it('shows a PDF receipt as a link, not a picture', async () => {
    withClaim(
      claim({
        receipt: {
          content_type: 'application/pdf',
          size_bytes: 4096,
          added_at: '2026-12-04T03:10:00Z',
          url: `/api/v1/finance/claims/${CLAIM_ID}/receipt`,
        },
      }),
    )

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    const link = within(panel).getByRole('link', { name: /Open the receipt \(PDF\)/ })
    expect(link).toHaveAttribute('href', `/api/v1/finance/claims/${CLAIM_ID}/receipt`)
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(within(panel).queryByRole('img')).not.toBeInTheDocument()
  })

  it('shows a sent-back claim with the note first, and saving sends it again', async () => {
    const back = sentBack()
    const { user, calls } = withClaim(back, {
      [ONE]: (call: Call) =>
        call.method === 'PATCH'
          ? Response.json(claim({ status: 'sent', status_word: 'Sent' }))
          : Response.json(back),
    })

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    const note = panel.querySelector<HTMLElement>('[data-slot="sent-back-note"]')
    expect(note).toHaveTextContent('Sent back by Pat Sample')
    expect(note).toHaveTextContent('The receipt is cut off. Please add the whole receipt.')
    expect(note).toHaveTextContent('Saving sends the claim again.')
    // First in the claim: nothing comes before the note.
    expect(panel.querySelector('[data-slot="claim"]')?.firstElementChild).toBe(note)

    await user.click(await within(panel).findByRole('button', { name: 'Change the claim' }))
    expect(panel.querySelector('[data-slot="sent-back-note"]')).toHaveTextContent(
      'Saving sends the claim again.',
    )
    await user.click(within(panel).getByRole('button', { name: 'Save and send again' }))

    expect(await screen.findByText('Claim sent again.')).toBeInTheDocument()
    const patches = sent(calls, 'PATCH', ONE)
    expect(patches).toHaveLength(1)
    // Nothing was changed: an empty change still sends the claim again.
    expect(patches[0]?.body).toEqual({})
    await waitFor(() => {
      expect(panel.querySelector('[data-slot="claim"]')).toHaveAttribute('data-status', 'sent')
    })
  })

  it('saves only what was changed on a claim that is Sent', async () => {
    const one = claim()
    const { user, calls } = withClaim(one, {
      [ONE]: (call: Call) =>
        call.method === 'PATCH'
          ? Response.json(claim({ amount: '90.00', gst: '8.18' }))
          : Response.json(one),
    })

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.click(await within(panel).findByRole('button', { name: 'Change the claim' }))
    const amount = within(panel).getByLabelText('Amount, GST included')
    await user.clear(amount)
    await user.type(amount, '90')
    await user.click(within(panel).getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Claim saved.')).toBeInTheDocument()
    expect(sent(calls, 'PATCH', ONE)[0]?.body).toEqual({ amount: '90.00' })
    expect(await within(panel).findByText('A$90.00')).toBeInTheDocument()
  })

  it('takes the error off a changed field when changing a claim too', async () => {
    const one = claim()
    const { user, calls } = withClaim(one)

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.click(await within(panel).findByRole('button', { name: 'Change the claim' }))
    const amount = within(panel).getByLabelText('Amount, GST included')
    await user.clear(amount)
    await user.click(within(panel).getByRole('button', { name: 'Save changes' }))
    expect(
      within(panel).getByText('Enter the amount in dollars and cents, like 84.50.'),
    ).toBeInTheDocument()
    expect(amount).toHaveFocus()

    await user.type(amount, '9')

    expect(
      within(panel).queryByText('Enter the amount in dollars and cents, like 84.50.'),
    ).not.toBeInTheDocument()
    expect(amount).not.toBeInvalid()
    expect(sent(calls, 'PATCH', ONE)).toHaveLength(0)
  })

  it('asks before it withdraws a claim', async () => {
    const one = claim()
    const { user, calls } = withClaim(one, {
      [`${ONE}/withdraw`]: claim({ status: 'withdrawn', status_word: 'Withdrawn', actions: [] }),
    })

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.click(within(panel).getByRole('button', { name: 'Withdraw' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Withdraw this claim?' })
    expect(sent(calls, 'POST', `${ONE}/withdraw`)).toHaveLength(0)
    await user.click(within(ask).getByRole('button', { name: 'Keep it' }))
    expect(sent(calls, 'POST', `${ONE}/withdraw`)).toHaveLength(0)

    await user.click(within(panel).getByRole('button', { name: 'Withdraw' }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Withdraw the claim',
      }),
    )

    expect(await screen.findByText('Claim withdrawn.')).toBeInTheDocument()
    expect(sent(calls, 'POST', `${ONE}/withdraw`)).toHaveLength(1)
    await waitFor(() => {
      expect(within(panel).queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument()
    })
    expect(within(panel).queryByRole('button', { name: 'Change the claim' })).toBeNull()
  })

  it.each([
    ['Approved', 'approved'],
    ['Paid', 'paid'],
    ['Withdrawn', 'withdrawn'],
  ] as const)(
    'offers no change, withdraw or receipt swap once a claim is %s',
    async (word, step) => {
      withClaim(claim({ status: step, status_word: word, actions: [] }))

      const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
      expect(within(panel).getByRole('img', { name: 'The receipt' })).toBeInTheDocument()
      expect(within(panel).queryByRole('button', { name: 'Change the claim' })).toBeNull()
      expect(within(panel).queryByRole('button', { name: 'Withdraw' })).toBeNull()
      expect(within(panel).queryByRole('button', { name: 'Swap the receipt' })).toBeNull()
      expect(within(panel).queryByRole('button', { name: 'Remove the receipt' })).toBeNull()
      expect(panel.querySelector('[data-slot="receipt-file"]')).toBeNull()
    },
  )

  it('closes only the question on the phone’s Back button, and keeps the claim open', async () => {
    asPhone()
    const one = claim()
    const { user, calls } = withClaim(one)
    const step = (): unknown =>
      (window.history.state as Record<string, unknown> | null)?.['contour-sheet']

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await waitFor(() => {
      expect(step()).toBeDefined()
    })
    const sheetStep = step()
    await user.click(within(panel).getByRole('button', { name: 'Withdraw' }))
    await screen.findByRole('alertdialog', { name: 'Withdraw this claim?' })
    // The question has a step of its own, on top of the sheet's.
    await waitFor(() => {
      expect(step()).not.toBe(sheetStep)
    })

    act(() => {
      window.history.back()
    })

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    await act(async () => {
      await new Promise((done) => setTimeout(done, 30))
    })
    expect(screen.getByRole('dialog', { name: 'Taxi to the Northwind site' })).toBeInTheDocument()
    expect(where()).toBe(`/finance/claims?claim=${CLAIM_ID}`)
    expect(step()).toBe(sheetStep)
    expect(sent(calls, 'POST', `${ONE}/withdraw`)).toHaveLength(0)

    // "Keep it" takes the question's step away too, and the claim stays.
    await user.click(
      within(screen.getByRole('dialog', { name: 'Taxi to the Northwind site' })).getByRole(
        'button',
        { name: 'Withdraw' },
      ),
    )
    const ask = await screen.findByRole('alertdialog', { name: 'Withdraw this claim?' })
    await waitFor(() => {
      expect(step()).not.toBe(sheetStep)
    })
    await user.click(within(ask).getByRole('button', { name: 'Keep it' }))
    await waitFor(() => {
      expect(step()).toBe(sheetStep)
    })
    expect(screen.getByRole('dialog', { name: 'Taxi to the Northwind site' })).toBeInTheDocument()

    // Back once more closes the claim itself.
    act(() => {
      window.history.back()
    })
    await waitFor(() => {
      expect(where()).toBe('/finance/claims')
    })
  })

  it('swaps the receipt, and shows the server refusing one as it is', async () => {
    const one = claim()
    let refuse = true
    const { user, calls } = withClaim(one, {
      [`${ONE}/receipt`]: (call: Call) => {
        if (call.method !== 'PUT') return undefined
        return refuse
          ? problem(
              415,
              'receipt_wrong_type',
              "That file can't be a receipt",
              'A receipt is a JPEG, a PNG or a PDF.',
            )
          : Response.json(
              claim({
                receipt: {
                  content_type: 'application/pdf',
                  size_bytes: 4096,
                  added_at: '2026-12-07T01:00:00Z',
                  url: `/api/v1/finance/claims/${CLAIM_ID}/receipt`,
                },
              }),
            )
      },
    })

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await within(panel).findByRole('button', { name: 'Swap the receipt' })
    await user.upload(receiptInput(), fakePhoto())
    expect(await within(panel).findByRole('alert')).toHaveTextContent("That file isn't a JPEG")
    expect(sent(calls, 'PUT', `${ONE}/receipt`)).toHaveLength(0)

    await user.upload(receiptInput(), pdfFile())
    await waitFor(() => {
      expect(within(panel).getByRole('alert')).toHaveTextContent(
        "The receipt wasn't saved. A receipt is a JPEG, a PNG or a PDF.",
      )
    })
    expect(sent(calls, 'PUT', `${ONE}/receipt`)).toHaveLength(1)

    refuse = false
    await user.upload(receiptInput(), pdfFile())
    expect(await screen.findByText('Receipt saved.')).toBeInTheDocument()
    expect(
      await within(panel).findByRole('link', { name: /Open the receipt \(PDF\)/ }),
    ).toBeInTheDocument()
    expect(within(panel).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('asks before it removes the receipt', async () => {
    const one = claim()
    const { user, calls } = withClaim(one, {
      [`${ONE}/receipt`]: (call: Call) =>
        call.method === 'DELETE'
          ? Response.json(
              claim({ receipt: null, flags: ['no_receipt'], flag_words: ['No receipt'] }),
            )
          : undefined,
    })

    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })
    await user.click(await within(panel).findByRole('button', { name: 'Remove the receipt' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Remove the receipt?' })
    expect(sent(calls, 'DELETE', `${ONE}/receipt`)).toHaveLength(0)
    await user.click(within(ask).getByRole('button', { name: 'Remove the receipt' }))

    expect(await screen.findByText('Receipt removed.')).toBeInTheDocument()
    expect(sent(calls, 'DELETE', `${ONE}/receipt`)).toHaveLength(1)
    await waitFor(() => {
      expect(within(panel).queryByRole('img')).not.toBeInTheDocument()
    })
    expect(within(panel).getByRole('button', { name: 'Choose a file' })).toBeInTheDocument()
  })

  it("says a claim isn't open to you when it is someone else's or gone", async () => {
    show(
      {
        [LIST]: myPage([]),
        [ONE]: () => problem(404, 'not_found', 'Not found', 'No claim with that id.'),
      },
      `/finance/claims?claim=${CLAIM_ID}`,
    )

    const panel = await screen.findByRole('dialog', { name: 'Claim' })
    expect(await within(panel).findByText("That claim isn't open to you")).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('opens a claim from its row and closes back to the list', async () => {
    const one = claim()
    const { user } = show({ [LIST]: myPage([one]), [ONE]: one }, '/finance/claims?status=sent')

    await user.click(await screen.findByRole('link', { name: 'Taxi to the Northwind site' }))
    expect(where()).toBe(`/finance/claims?status=sent&claim=${CLAIM_ID}`)
    const panel = await screen.findByRole('dialog', { name: 'Taxi to the Northwind site' })

    await user.click(within(panel).getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(where()).toBe('/finance/claims?status=sent')
    })
  })
})
