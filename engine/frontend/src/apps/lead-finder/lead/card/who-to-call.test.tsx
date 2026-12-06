/**
 * Who to call's people and their buttons (PLAN-V34 T5-5, choices 36 to 38):
 *
 * - one list, a row a person, with the name, job title, source and since when, and Talk to first
 *   at the top;
 * - Get email and Get phone show only while the switch is on, for someone who may click, each with
 *   its price, and the list says once why one is off (Get email for a company in HubSpot too);
 * - Get phone says "Looking up…" until Signal Hire's answer comes, and each found email or phone
 *   says it is shown until the page closes, in the plan's words;
 * - Save to HubSpot holds 5 seconds with Undo (Esc too), then sends once, and says "Send the
 *   company first" until the company is in HubSpot;
 * - the email and the phone stay in the page's memory: never in the browser's storage.
 *
 * The fake API only, and made-up people (Jo Sample at Northwind Advisory).
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ContactsOffer, LeadDetail } from '@/api/types'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { FULL_LEAD_ID, FULL_PEOPLE, fullLead } from '../full-lead'
import { WhoToCallTab } from './tab-who'

const LF = '/api/v1/lead-finder'
const OFFER = `${LF}/contacts`
const LEAD = `${LF}/leads/${FULL_LEAD_ID}`
const REQUEST_ID = '6c1d0f6e-0000-4000-8000-000000000001'
const EMAIL = 'jo.sample@example.com'
const PHONE = '+61 400 000 000'
const CONTACT = 'https://app.hubspot.com/contacts/1/record/0-1/701'

function offer(changes: Partial<ContactsOffer> = {}): ContactsOffer {
  return {
    on: true,
    can_click: true,
    email: { credits: 10, used_up: false, set_up: true, held_back: null },
    phone: { credits: 1, used_up: false, set_up: true, held_back: null },
    save: { can_save: true, waiting_for: null },
    ...changes,
  }
}

function saveAnswer(outcome: 'saved' | 'already_in_hubspot') {
  return {
    outcome,
    detail: null,
    contact_url: CONTACT,
    write_id: '7d1d0f6e-0000-4000-8000-000000000002',
  }
}

function renderWho(lead: LeadDetail, answers: Record<string, unknown> = {}) {
  const calls = mockApi({ [OFFER]: offer(), ...answers })
  const view = renderWithProviders(<WhoToCallTab lead={lead} />)
  return { calls, ...view }
}

/** One person's row on the list, by their name. */
async function row(name: string): Promise<HTMLElement> {
  const list = await screen.findByRole('list', { name: 'People to call' })
  const found = within(list)
    .getAllByRole('listitem')
    .find((item) => item.textContent.startsWith(name))
  if (!found) throw new Error(`No row for ${name}`)
  return found
}

function posts(calls: Call[], ending: string): Call[] {
  return calls.filter((call) => call.method === 'POST' && call.path.endsWith(ending))
}

/** Waits until the offer has been read and shown. */
async function offerRead(calls: Call[]): Promise<void> {
  await waitFor(() => {
    expect(calls.some((call) => call.path === OFFER)).toBe(true)
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

describe('Who to call (PLAN-V34 T5-5)', () => {
  it('lists one row a person, Talk to first at the top, with each source and since when', async () => {
    renderWho(fullLead(), { [OFFER]: offer({ on: false, can_click: false }) })

    const list = await screen.findByRole('list', { name: 'People to call' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/^Jo Sample, Head of OperationsTalk to first/),
      'Pat Example, Chief Financial OfficerSignal Hire',
      'Lee Sample, Chief Operating OfficerCore SignalIn the job since July 2019',
      'Robin Sample, Facilities ManagerSignal HireIn the job since March 2024May run a move',
    ])
    // The public page that names Jo is a link.
    expect(within(rows[0]).getByRole('link', { name: /team\.example\.org/ })).toBeInTheDocument()
    expect(
      screen.getByText(
        'From public pages, Signal Hire and Core Signal. People change jobs, so check before you call.',
      ),
    ).toBeInTheDocument()
  })

  it('shows no buttons while the switch is off, or to someone who may only look', async () => {
    const off = renderWho(fullLead(), { [OFFER]: offer({ on: false, can_click: false }) })
    await offerRead(off.calls)
    expect(within(await row('Jo Sample')).queryByRole('button')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Get (email|phone)/ })).toBeNull()
    off.unmount()

    const viewer = renderWho(fullLead(), { [OFFER]: offer({ can_click: false }) })
    await offerRead(viewer.calls)
    expect(screen.queryByRole('button', { name: /^Get (email|phone)/ })).toBeNull()
  })

  it('shows each button with its price while the switch is on, and says once why one is off', async () => {
    renderWho(fullLead(), {
      [OFFER]: offer({ phone: { credits: 1, used_up: true, set_up: true, held_back: null } }),
    })

    const jo = await row('Jo Sample')
    expect(await within(jo).findByRole('button', { name: 'Get email · 10 credits' })).toBeEnabled()
    // Jo has no Signal Hire record, so there is no phone to look up.
    expect(within(jo).queryByRole('button', { name: /^Get phone/ })).toBeNull()
    const pat = await row('Pat Example')
    expect(within(pat).getByRole('button', { name: 'Get email · 10 credits' })).toBeEnabled()
    expect(within(pat).getByRole('button', { name: 'Get phone · 1 credit' })).toBeDisabled()
    expect(
      screen.getAllByText("This month's phone credits are used up. Ask an admin."),
    ).toHaveLength(1)
  })

  it('shows the email Core Signal found, and keeps it out of the browser storage', async () => {
    const { calls, user } = renderWho(fullLead(), {
      [`${LEAD}/contacts/email`]: { email: EMAIL, confidence: '95%', credits: 10 },
    })
    const jo = await row('Jo Sample')
    await user.click(await within(jo).findByRole('button', { name: 'Get email · 10 credits' }))

    expect(await within(jo).findByText(EMAIL)).toBeInTheDocument()
    expect(
      within(jo).getByText(
        'Work email from Core Signal, 95% sure. Shown until you close this page.',
      ),
    ).toBeInTheDocument()
    // Asked once: the answer stays, so there is no button to pay for it again.
    expect(within(jo).queryByRole('button', { name: /^Get email/ })).toBeNull()
    // The person is named by the row's key, never by a name.
    expect(posts(calls, '/contacts/email').map((call) => call.body)).toEqual([
      { person: FULL_PEOPLE.jo },
    ])
    const stored = JSON.stringify({ ...window.localStorage, ...window.sessionStorage })
    expect(stored).not.toContain(EMAIL)
    expect(window.location.href).not.toContain(EMAIL)
  })

  it('says "No email found" and "No phone found" when neither service has one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user } = renderWho(fullLead(), {
      [`${LEAD}/contacts/email`]: { email: null, confidence: null, credits: 10 },
      [`${LEAD}/contacts/phone`]: { request_id: REQUEST_ID, status: 'looking_up', phone: null },
      [`${LF}/contacts/phone/${REQUEST_ID}`]: {
        request_id: REQUEST_ID,
        status: 'none',
        phone: null,
      },
    })
    const pat = await row('Pat Example')
    await user.click(await within(pat).findByRole('button', { name: 'Get email · 10 credits' }))
    expect(await within(pat).findByText('No email found.')).toBeInTheDocument()
    await user.click(within(pat).getByRole('button', { name: 'Get phone · 1 credit' }))
    await wait(3_000)
    expect(await within(pat).findByText('No phone found.')).toBeInTheDocument()
    expect(within(pat).queryByText(/Shown until you close this page/)).toBeNull()
  })

  it('keeps Get email off for a company in HubSpot, and says why once', async () => {
    const heldBack =
      "Get email can't be used for this company yet. It is in HubSpot, or may be, and HubSpot " +
      "companies go to Core Signal only after Levi's OK."
    const { calls } = renderWho(fullLead(), {
      [OFFER]: offer({
        email: { credits: 10, used_up: false, set_up: true, held_back: heldBack },
      }),
    })
    const pat = await row('Pat Example')
    expect(
      await within(pat).findByRole('button', { name: 'Get email · 10 credits' }),
    ).toBeDisabled()
    expect(within(pat).getByRole('button', { name: 'Get phone · 1 credit' })).toBeEnabled()
    expect(
      within(await row('Jo Sample')).getByRole('button', { name: /^Get email/ }),
    ).toBeDisabled()
    expect(screen.getAllByText(heldBack)).toHaveLength(1)
    // The offer is asked for this lead, since a company can reach HubSpot after its research.
    expect(calls.filter((call) => call.path === OFFER).map((call) => call.search)).toContain(
      `?lead_id=${FULL_LEAD_ID}`,
    )
    expect(posts(calls, '/contacts/email')).toEqual([])
  })

  it('says "Looking up…" until Signal Hire answers with the phone', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let asks = 0
    const { calls, user } = renderWho(fullLead(), {
      [`${LEAD}/contacts/phone`]: { request_id: REQUEST_ID, status: 'looking_up', phone: null },
      [`${LF}/contacts/phone/${REQUEST_ID}`]: () => {
        asks += 1
        return Response.json(
          asks < 2
            ? { request_id: REQUEST_ID, status: 'looking_up', phone: null }
            : { request_id: REQUEST_ID, status: 'found', phone: PHONE },
        )
      },
    })
    const pat = await row('Pat Example')
    await user.click(await within(pat).findByRole('button', { name: 'Get phone · 1 credit' }))

    expect(await within(pat).findByRole('button', { name: 'Looking up…' })).toBeDisabled()
    expect(within(pat).queryByText(PHONE)).toBeNull()
    await wait(3_000)
    expect(await within(pat).findByText(PHONE)).toBeInTheDocument()
    expect(
      within(pat).getByText('Phone from Signal Hire. Shown until you close this page.'),
    ).toBeInTheDocument()
    expect(within(pat).queryByRole('button', { name: 'Looking up…' })).toBeNull()
    expect(posts(calls, '/contacts/phone').map((call) => call.body)).toEqual([
      { person: FULL_PEOPLE.pat },
    ])
    expect(asks).toBe(2)
    await wait(9_000)
    expect(asks).toBe(2) // found: no more asking
  })

  it('moves the focus to the answer when its button goes, so a keyboard keeps its place', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user } = renderWho(fullLead(), {
      [`${LEAD}/contacts/email`]: { email: EMAIL, confidence: '95%', credits: 10 },
      [`${LEAD}/contacts/phone`]: { request_id: REQUEST_ID, status: 'looking_up', phone: null },
      [`${LF}/contacts/phone/${REQUEST_ID}`]: {
        request_id: REQUEST_ID,
        status: 'found',
        phone: PHONE,
      },
    })
    const pat = await row('Pat Example')
    await user.click(await within(pat).findByRole('button', { name: 'Get email · 10 credits' }))
    const emailLine = (await within(pat).findByText(EMAIL)).closest('p')
    await waitFor(() => {
      expect(emailLine).toHaveFocus()
    })

    await user.click(within(pat).getByRole('button', { name: 'Get phone · 1 credit' }))
    await wait(3_000)
    const phoneLine = (await within(pat).findByText(PHONE)).closest('p')
    await waitFor(() => {
      expect(phoneLine).toHaveFocus()
    })
  })

  it('leaves the focus where the person moved it while the phone was looked up', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user } = renderWho(fullLead(), {
      [`${LEAD}/contacts/phone`]: { request_id: REQUEST_ID, status: 'looking_up', phone: null },
      [`${LF}/contacts/phone/${REQUEST_ID}`]: {
        request_id: REQUEST_ID,
        status: 'found',
        phone: PHONE,
      },
    })
    const pat = await row('Pat Example')
    await user.click(await within(pat).findByRole('button', { name: 'Get phone · 1 credit' }))
    expect(await within(pat).findByRole('button', { name: 'Looking up…' })).toBeDisabled()
    const elsewhere = within(await row('Jo Sample')).getByRole('button', { name: /^Get email/ })
    act(() => {
      elsewhere.focus()
    })
    await wait(3_000)
    expect(await within(pat).findByText(PHONE)).toBeInTheDocument()
    expect(elsewhere).toHaveFocus()
  })

  it('holds Save to HubSpot 5 seconds with Undo, then sends it once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { calls, user } = renderWho(fullLead(), {
      [`${LEAD}/contacts/email`]: { email: EMAIL, confidence: null, credits: 10 },
      [`${LEAD}/contacts/hubspot`]: saveAnswer('saved'),
    })
    const jo = await row('Jo Sample')
    await user.click(await within(jo).findByRole('button', { name: 'Get email · 10 credits' }))
    const save = await within(jo).findByRole('button', { name: 'Save to HubSpot' })

    // Undo: nothing goes, and the focus comes back to the button.
    await user.click(save)
    expect(within(jo).getAllByText('Saving to HubSpot in 5 s.').length).toBeGreaterThan(0)
    expect(within(jo).getByRole('button', { name: 'Undo' })).toHaveFocus()
    await user.click(within(jo).getByRole('button', { name: 'Undo' }))
    await wait(6_000)
    expect(posts(calls, '/contacts/hubspot')).toEqual([])
    expect(within(jo).getByRole('button', { name: 'Save to HubSpot' })).toHaveFocus()

    // Esc in the hold is Undo too.
    await user.click(within(jo).getByRole('button', { name: 'Save to HubSpot' }))
    await user.keyboard('{Escape}')
    await wait(6_000)
    expect(posts(calls, '/contacts/hubspot')).toEqual([])

    // Then the hold runs out, and the save goes once.
    await user.click(within(jo).getByRole('button', { name: 'Save to HubSpot' }))
    await wait(4_000)
    expect(posts(calls, '/contacts/hubspot')).toEqual([])
    await wait(1_500)
    expect(await within(jo).findByText('Saved to HubSpot and linked to the company.')).toBeVisible()
    expect(posts(calls, '/contacts/hubspot').map((call) => call.body)).toEqual([
      { person: FULL_PEOPLE.jo, email: EMAIL, phone: null },
    ])
    expect(within(jo).getByRole('link', { name: /Open in HubSpot/ })).toHaveAttribute(
      'href',
      CONTACT,
    )
    // Saved: the button is gone, so the person isn't saved twice.
    expect(within(jo).queryByRole('button', { name: /Save/ })).toBeNull()
  })

  it('says "Already in HubSpot" when HubSpot had the email, and links that contact', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user } = renderWho(fullLead(), {
      [`${LEAD}/contacts/email`]: { email: EMAIL, confidence: null, credits: 10 },
      [`${LEAD}/contacts/hubspot`]: saveAnswer('already_in_hubspot'),
    })
    const jo = await row('Jo Sample')
    await user.click(await within(jo).findByRole('button', { name: 'Get email · 10 credits' }))
    await user.click(await within(jo).findByRole('button', { name: 'Save to HubSpot' }))
    await wait(5_500)
    expect(await within(jo).findByText(/^Already in HubSpot/)).toBeVisible()
    expect(within(jo).getByRole('link', { name: /Open in HubSpot/ })).toBeInTheDocument()
  })

  it('says "Send the company first" until the company is in HubSpot', async () => {
    const lead = fullLead()
    const { calls, user } = renderWho(
      { ...lead, hubspot: { ...lead.hubspot, status: 'possible_match' } },
      {
        [`${LEAD}/contacts/email`]: { email: EMAIL, confidence: null, credits: 10 },
      },
    )
    const jo = await row('Jo Sample')
    await user.click(await within(jo).findByRole('button', { name: 'Get email · 10 credits' }))
    expect(await within(jo).findByRole('button', { name: 'Send the company first' })).toBeDisabled()
    expect(within(jo).queryByRole('button', { name: 'Save to HubSpot' })).toBeNull()
    expect(posts(calls, '/contacts/hubspot')).toEqual([])
  })

  it('keeps Save to HubSpot off, and says why, while writing to HubSpot waits', async () => {
    const { user } = renderWho(fullLead(), {
      [OFFER]: offer({ save: { can_save: false, waiting_for: 'Waiting for write access' } }),
      [`${LEAD}/contacts/email`]: { email: EMAIL, confidence: null, credits: 10 },
    })
    const jo = await row('Jo Sample')
    await user.click(await within(jo).findByRole('button', { name: 'Get email · 10 credits' }))
    expect(await within(jo).findByRole('button', { name: 'Save to HubSpot' })).toBeDisabled()
    expect(screen.getByText('Save to HubSpot: Waiting for write access')).toBeInTheDocument()
  })
})
