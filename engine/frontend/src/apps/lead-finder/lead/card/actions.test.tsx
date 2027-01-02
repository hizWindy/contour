/**
 * The action row (PLAN-V34 T4-3, choice 25): Send to HubSpot first, the card's one Navy button,
 * until the lead is sent, then "In HubSpot" with an arrow, a link; Watch, Reject, Re-check and
 * Delete after it; the mark on the right; and a Viewer's view.
 *
 * Delete (Part 1, choices 8 to 10) has no box: the lead goes at once, and the card leaves, back to
 * where the person came from, or out of Results' side panel. Its toast and Undo are Results' own
 * (`reset-delete/use-actions.ts`, tested with Results' Delete in `results-delete.test.tsx`): here,
 * the card's part, and that Undo still works once the card has gone.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LeadDetail } from '@/api/types'
import { makeWrite } from '@/components/hubspot/test-write'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { LeadPanel } from '../../results/lead-panel'
import LeadPage from '../index'
import { FULL_LEAD_ID, fullLead } from '../full-lead'

/** Today, for every test here: a date of another year shows its year, and this data is from 2026. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-06T03:00:00Z') })
})

const BASE = `/api/v1/lead-finder/leads/${FULL_LEAD_ID}`
const RECORD = 'https://app.hubspot.com/contacts/1/record/0-2/9001'

/** A signed-in person: a role, their ticks, and whether they have a HubSpot user. */
function me(role: 'admin' | 'staff' | 'viewer', features: string[], hubspot = 'linked') {
  return Response.json({
    auth_required: true,
    user: {
      id: `u-${role}`,
      email: `${role}@example.test`,
      username: null,
      name: 'Sam Sample',
      position: null,
      role,
      apps: ['lead_finder'],
      features,
      hubspot,
      hubspot_owner: null,
      active: true,
      last_signed_in_at: '2026-12-01T01:00:00Z',
      created_at: '2026-11-01T00:00:00Z',
    },
    session: { id: 'sess-1', current: true },
    platform_admin_name: 'Sample Admin',
  })
}

/** The card's answers, and `more`. It returns the calls made. */
function answer(lead: LeadDetail, more: Record<string, unknown> = {}): Call[] {
  return mockApi({
    [BASE]: lead,
    [`${BASE}/similar`]: { basis: 'none', note: 'No profile yet.', deals: [], leads: [] },
    '/api/v1/lead-finder/rules': {
      version: 'r1',
      criteria: { triggers: { consultant_window_months: 18 }, boosters: [] },
      watchlist: { tbc: [] },
    },
    ...more,
  })
}

/**
 * The lead's page, opened from the pages `behind` it (Results, say), or from a link with nothing of
 * ours behind it (none), so Back and a Delete have somewhere to go.
 */
function openCard(
  lead: LeadDetail,
  more: Record<string, unknown> = {},
  { behind = [] }: { behind?: string[] } = {},
) {
  const calls = answer(lead, more)
  const rendered = renderWithProviders(
    <Routes>
      <Route path="/leads/:leadId" element={<LeadPage />} />
      <Route path="/results" element={<p>The Results list</p>} />
      <Route path="/start" element={<p>Where they started</p>} />
    </Routes>,
    { initialEntries: [...behind, `/leads/${FULL_LEAD_ID}`] },
  )
  return { ...rendered, calls }
}

/** The Navy buttons on the page: the button's main look. */
function navy(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[data-slot="button"][data-variant="default"]'),
  )
}

describe('the action row (PLAN-V34 T4-3)', () => {
  it('puts Send to HubSpot first, the one Navy button, then Watch, Reject, Re-check and Delete', async () => {
    openCard(fullLead({ status: 'new' }))
    const group = await screen.findByRole('group', { name: 'Actions' })
    expect(
      within(group)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Send to HubSpot', 'Watch', 'Reject', 'Re-check', 'Delete'])
    expect(navy()).toEqual([within(group).getByRole('button', { name: 'Send to HubSpot' })])
    // The mark sits after the actions, on the right.
    const mark = screen.getByRole('group', { name: 'Would you call this lead?' })
    expect(group.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(mark.parentElement).toHaveClass('sm:ml-auto')
    // Print the profile is for a Tier A lead only.
    expect(screen.queryByRole('link', { name: 'Print the profile' })).toBeNull()
  })

  it('makes "In HubSpot" a link to the record once the lead is sent, and nothing Navy', async () => {
    openCard(fullLead({ status: 'sent', tier: 'A' }), {
      [`${BASE}/hubspot`]: makeWrite({ status: 'done', hubspot_url: RECORD }),
    })
    const link = await screen.findByRole('link', { name: 'In HubSpot, opens in a new tab' })
    expect(link).toHaveAttribute('href', RECORD)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveTextContent(/^In HubSpot, opens in a new tab$/)
    // The arrow is Lucide's icon, not a character: DESIGN.md has no emoji.
    expect(link.querySelector('svg.lucide-arrow-up-right')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Send to HubSpot' })).toBeNull()
    expect(navy()).toEqual([])
    expect(screen.getByRole('link', { name: 'Print the profile' })).toBeInTheDocument()
  })

  it('says "In HubSpot" without the link to someone with no HubSpot user', async () => {
    openCard(fullLead({ status: 'sent' }), {
      '/api/v1/auth/me': () =>
        me('staff', ['lead_finder.results', 'lead_finder.send_to_hubspot'], 'none'),
      [`${BASE}/hubspot`]: makeWrite({ status: 'done', hubspot_url: RECORD }),
    })
    const group = await screen.findByRole('group', { name: 'Actions' })
    expect(within(group).getByText('In HubSpot')).toBeInTheDocument()
    expect(within(group).queryByRole('link')).toBeNull()
  })

  it("keeps the button while a send didn't finish, to try the rest again", async () => {
    openCard(fullLead({ status: 'new' }), {
      [`${BASE}/hubspot`]: makeWrite({ status: 'partial', hubspot_url: RECORD }),
    })
    const group = await screen.findByRole('group', { name: 'Actions' })
    expect(within(group).getByRole('button', { name: 'Send to HubSpot' })).toBeInTheDocument()
    expect(within(group).queryByRole('link', { name: /In HubSpot/ })).toBeNull()
  })

  it("shows a Viewer no buttons: the mark in words, and a sent lead's link", async () => {
    openCard(fullLead({ status: 'sent', useful: true }), {
      '/api/v1/auth/me': () => me('viewer', ['lead_finder.results', 'lead_finder.send_to_hubspot']),
      [`${BASE}/hubspot`]: makeWrite({ status: 'done', hubspot_url: RECORD }),
    })
    await screen.findByRole('region', { name: 'Key numbers' })
    expect(await screen.findByRole('link', { name: /In HubSpot/ })).toHaveAttribute('href', RECORD)
    for (const name of [
      'Send to HubSpot',
      'Watch',
      'Stop watching',
      'Reject',
      'Re-check',
      'Delete',
    ]) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    expect(screen.queryByRole('group', { name: 'Would you call this lead?' })).toBeNull()
    expect(screen.getByText('Marked: Would call.')).toBeInTheDocument()
    expect(navy()).toEqual([])
  })
})

const DELETE = '/api/v1/lead-finder/leads/delete'
const UNDO = '/api/v1/lead-finder/leads/delete/undo'
/** The Delete's moment, with its time zone, as the backend sends it. */
const DELETED_AT = '2026-12-06T03:00:00.123456+00:00'

/** The answer to a Delete of the card's lead. */
function deleted(changes: Record<string, unknown> = {}) {
  return {
    deleted: 1,
    in_hubspot: 0,
    already_deleted: 0,
    deleted_at: DELETED_AT,
    lead_ids: [FULL_LEAD_ID],
    ...changes,
  }
}

/** The toast that says `text`. */
async function toastSaying(text: string): Promise<HTMLElement> {
  const words = await screen.findByText(text)
  return words.closest('[data-sonner-toast]') as HTMLElement
}

describe("Reject's box gives the focus back (PLAN-V34 T6-4)", () => {
  afterEach(() => {
    toast.dismiss()
  })

  it('to Reject after Esc or Cancel, and to Watch after a reject, never to the page', async () => {
    let current = fullLead({ status: 'new' })
    const calls = answer(current, {
      [BASE]: (call: Call) => {
        if (call.method === 'PATCH') current = { ...current, ...(call.body as Partial<LeadDetail>) }
        return Response.json(current)
      },
    })
    const { user } = renderWithProviders(
      <Routes>
        <Route path="/leads/:leadId" element={<LeadPage />} />
      </Routes>,
      { route: `/leads/${FULL_LEAD_ID}` },
    )
    const group = await screen.findByRole('group', { name: 'Actions' })
    const reject = within(group).getByRole('button', { name: 'Reject' })
    const open = async (): Promise<HTMLElement> => {
      reject.focus()
      await user.keyboard('{Enter}')
      return screen.findByRole('dialog', { name: 'Reject Northwind Advisory' })
    }
    const closed = async (): Promise<void> => {
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      })
    }

    await open()
    await user.keyboard('{Escape}')
    await closed()
    expect(reject).toHaveFocus()

    const box = await open()
    await user.click(within(box).getByRole('radio', { name: 'Too small' }))
    await user.click(within(box).getByRole('button', { name: 'Cancel' }))
    await closed()
    expect(reject).toHaveFocus()

    // It starts again each time: the reason picked before Cancel is gone.
    const again = await open()
    expect(within(again).getByRole('radio', { name: 'Too small' })).not.toBeChecked()
    await user.click(within(again).getByRole('radio', { name: 'Too small' }))
    await user.click(within(again).getByRole('button', { name: 'Reject' }))
    await closed()
    // The lead is rejected, so Reject is greyed out: the focus goes to Watch, beside it.
    expect(reject).toBeDisabled()
    expect(within(group).getByRole('button', { name: 'Watch' })).toHaveFocus()
    expect(calls.filter((call) => call.method === 'PATCH').map((call) => call.body)).toEqual([
      { status: 'rejected', reject_reason: 'too_small', reject_note: null },
    ])
  })
})

describe("the card's Delete (PLAN-V34 T4-3, choices 8 to 10)", () => {
  // A toast outlives its test: the next one starts with none.
  afterEach(() => {
    toast.dismiss()
  })

  it('deletes at once, with no box, goes back, and its Undo still works once the card has gone', async () => {
    const { user, calls } = openCard(
      fullLead({ status: 'new' }),
      { [DELETE]: deleted(), [UNDO]: { restored: 1 } },
      { behind: ['/results'] },
    )
    const group = await screen.findByRole('group', { name: 'Actions' })
    await user.click(within(group).getByRole('button', { name: 'Delete' }))
    // No box: one lead's Delete has Undo instead (choice 9).
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(calls.filter((call) => call.path === DELETE)).toEqual([
      expect.objectContaining({ method: 'POST', body: { lead_ids: [FULL_LEAD_ID] } }),
    ])
    // Back where the person came from: the card has gone, and its toast stays.
    expect(await screen.findByText('The Results list')).toBeInTheDocument()
    const toast = await toastSaying('Lead deleted.')
    await user.click(within(toast).getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(calls.filter((call) => call.path === UNDO)).toEqual([
        expect.objectContaining({
          method: 'POST',
          body: { lead_ids: [FULL_LEAD_ID], deleted_at: DELETED_AT },
        }),
      ])
    })
  })

  it('takes a person nowhere when they left the card before the answer came', async () => {
    let answerNow: (response: Response) => void = () => undefined
    const late = new Promise<Response>((resolve) => {
      answerNow = resolve
    })
    const { user } = openCard(
      fullLead({ status: 'new' }),
      { [DELETE]: () => late },
      { behind: ['/start', '/results'] },
    )
    const group = await screen.findByRole('group', { name: 'Actions' })
    await user.click(within(group).getByRole('button', { name: 'Delete' }))
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByText('The Results list')).toBeInTheDocument()
    answerNow(Response.json(deleted()))
    // The toast still comes, with its Undo, and the person stays where they went.
    expect(await toastSaying('Lead deleted.')).toBeInTheDocument()
    expect(screen.getByText('The Results list')).toBeInTheDocument()
    expect(screen.queryByText('Where they started')).toBeNull()
  })

  it('says a lead in HubSpot stays there, and goes to Results when opened from a link', async () => {
    const { user } = openCard(fullLead({ status: 'sent' }), {
      [DELETE]: deleted({ in_hubspot: 1 }),
      [`${BASE}/hubspot`]: makeWrite({ status: 'done', hubspot_url: RECORD }),
    })
    const group = await screen.findByRole('group', { name: 'Actions' })
    await user.click(within(group).getByRole('button', { name: 'Delete' }))
    expect(await toastSaying('Lead deleted.')).toHaveTextContent('It stays in HubSpot.')
    expect(await screen.findByText('The Results list')).toBeInTheDocument()
  })

  it('stays on the card and says why when the server says no', async () => {
    const { user } = openCard(fullLead({ status: 'new' }), {
      [DELETE]: () =>
        Response.json(
          {
            title: 'You can only look',
            status: 403,
            detail: 'A Viewer can read the leads, not change them.',
            code: 'viewer_read_only',
            request_id: 'req-1',
          },
          { status: 403 },
        ),
    })
    const group = await screen.findByRole('group', { name: 'Actions' })
    await user.click(within(group).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('You can only look')).toBeInTheDocument()
    expect(screen.queryByText('Lead deleted.')).toBeNull()
    expect(screen.queryByText('The Results list')).toBeNull()
    expect(within(group).getByRole('button', { name: 'Delete' })).toBeEnabled()
  })

  it('marks a deleted card, opened by its id, and has no Delete on it', async () => {
    openCard(fullLead({ status: 'new', deleted_at: DELETED_AT, reset_at: '2026-12-02T23:30:00Z' }))
    const group = await screen.findByRole('group', { name: 'Actions' })
    expect(within(group).queryByRole('button', { name: 'Delete' })).toBeNull()
    const header = document.querySelector<HTMLElement>('[data-slot="page-header"]') as HTMLElement
    // Results' own marks, each with its icon; a Reset's says its day, in place of Test set.
    for (const words of ['Deleted', 'Reset 3 Dec']) {
      expect(within(header).getByText(words).querySelector('svg')).not.toBeNull()
    }
    expect(within(header).queryByText('Test set')).toBeNull()
  })

  it('goes to Results after a tab change on a page opened from a link, by Back or Delete', async () => {
    const { user } = openCard(fullLead({ status: 'new' }), { [DELETE]: deleted() })
    await user.click(await screen.findByRole('tab', { name: 'Who to call' }))
    // The tab took the page's place in the history: still nothing of ours is behind it.
    expect(screen.getByRole('link', { name: 'Back to Results' })).toBeInTheDocument()
    const group = screen.getByRole('group', { name: 'Actions' })
    await user.click(within(group).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('The Results list')).toBeInTheDocument()
  })

  it("closes Results' side panel after a Delete", async () => {
    answer(fullLead({ status: 'new' }), { [DELETE]: deleted() })
    const onClose = vi.fn()
    const { user } = renderWithProviders(<LeadPanel leadId={FULL_LEAD_ID} onClose={onClose} />)
    const panel = await screen.findByRole('dialog')
    const group = await within(panel).findByRole('group', { name: 'Actions' })
    await user.click(within(group).getByRole('button', { name: 'Delete' }))
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })
    expect(await toastSaying('Lead deleted.')).toBeInTheDocument()
  })
})
