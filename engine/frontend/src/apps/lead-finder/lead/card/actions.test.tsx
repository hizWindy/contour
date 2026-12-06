/**
 * The action row (PLAN-V34 T4-3, choice 25): Send to HubSpot first, the card's one Navy button,
 * until the lead is sent, then "In HubSpot" with an arrow, a link; Watch, Reject and Re-check
 * after it; the mark on the right; and a Viewer's view. (Delete comes with Part 1's route, after
 * Re-check.)
 */
import { screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { LeadDetail } from '@/api/types'
import { makeWrite } from '@/components/hubspot/test-write'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import LeadPage from '../index'
import { FULL_LEAD_ID, fullLead } from '../full-lead'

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

function openCard(lead: LeadDetail, more: Record<string, unknown> = {}) {
  mockApi({
    [BASE]: lead,
    [`${BASE}/similar`]: { basis: 'none', note: 'No profile yet.', deals: [], leads: [] },
    '/api/v1/lead-finder/rules': {
      version: 'r1',
      criteria: { triggers: { consultant_window_months: 18 }, boosters: [] },
      watchlist: { tbc: [] },
    },
    ...more,
  })
  return renderWithProviders(
    <Routes>
      <Route path="/leads/:leadId" element={<LeadPage />} />
    </Routes>,
    { route: `/leads/${FULL_LEAD_ID}` },
  )
}

/** The Navy buttons on the page: the button's main look. */
function navy(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[data-slot="button"][data-variant="default"]'),
  )
}

describe('the action row (PLAN-V34 T4-3)', () => {
  it('puts Send to HubSpot first, the one Navy button, then Watch, Reject and Re-check', async () => {
    openCard(fullLead({ status: 'new' }))
    const group = await screen.findByRole('group', { name: 'Actions' })
    expect(
      within(group)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Send to HubSpot', 'Watch', 'Reject', 'Re-check'])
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
    for (const name of ['Send to HubSpot', 'Watch', 'Stop watching', 'Reject', 'Re-check']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    expect(screen.queryByRole('group', { name: 'Would you call this lead?' })).toBeNull()
    expect(screen.getByText('Marked: Would call.')).toBeInTheDocument()
    expect(navy()).toEqual([])
  })
})
