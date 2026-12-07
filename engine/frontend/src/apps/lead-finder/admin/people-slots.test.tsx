/**
 * Edit person's two places for lines later steps of PLAN-V35 bring (T1-2): `WeeklyReportLine`
 * (T5-2, "Gets a weekly report") and `OutlookCalendarLine` (T6-2, "Outlook calendar: connected"
 * with Disconnect). Here each is swapped for a marker, to show where it sits and that it gets the
 * person being edited. That the weekly report line draws nothing for now is in
 * `people-v35.test.tsx`; the Outlook line itself is in `people-outlook.test.tsx`. Made-up names
 * only.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Person } from '@/api/hooks'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import AdminPeopleTab from './people'

vi.mock('./people-weekly-report', () => ({
  WeeklyReportLine: ({ person }: { person: Person }) => (
    <p data-slot="weekly-report-line">Weekly report line for {person.name}</p>
  ),
}))
vi.mock('./people-outlook', () => ({
  OutlookCalendarLine: ({ person }: { person: Person }) => (
    <p data-slot="outlook-line">Outlook line for {person.name}</p>
  ),
}))

const JO: Person = {
  id: 'aaaaaaaa-2222-3333-4444-555555555555',
  name: 'Jo Sample',
  email: 'jo@example.test',
  username: null,
  position: null,
  role: 'staff',
  apps: ['companies'],
  features: ['companies.call_logs'],
  active: true,
  created_at: '2026-12-01T00:00:00Z',
  last_signed_in_at: null,
  hubspot_owner: null,
  hubspot: 'none',
  live_voice: false,
}
const PAT: Person = { ...JO, id: 'bbbbbbbb-2222-3333-4444-555555555555', name: 'Pat Sample' }

/** True when `first` comes before `second` on the page. */
function isBefore(first: Element, second: Element): boolean {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)
}

describe("Edit person's places for later lines", () => {
  it('puts the weekly report line after Live voice, and the Outlook line after HubSpot user', async () => {
    mockApi({
      '/api/v1/auth/me': { auth_required: false, user: null, session: null },
      '/api/v1/hubspot/owners': { owners: [] },
      '/api/v1/people': [JO, PAT],
    })
    const { user } = renderWithProviders(<AdminPeopleTab />)
    await user.click(await screen.findByRole('button', { name: 'Edit Pat Sample' }))
    const sheet = await screen.findByRole('dialog')

    // Each gets the person being edited, once.
    const weekly = within(sheet).getByText('Weekly report line for Pat Sample')
    const outlook = within(sheet).getByText('Outlook line for Pat Sample')
    expect(sheet.querySelectorAll('[data-slot="weekly-report-line"]')).toHaveLength(1)
    expect(sheet.querySelectorAll('[data-slot="outlook-line"]')).toHaveLength(1)

    const access = within(sheet).getByRole('group', { name: 'Finance' })
    const liveVoice = within(sheet).getByRole('switch', { name: /Live voice/ })
    const hubspot = within(sheet).getByRole('combobox', { name: 'HubSpot user' })
    const canSignIn = within(sheet).getByRole('switch', { name: /Can sign in/ })
    // Access, Live voice, the weekly report line, HubSpot user, the Outlook line, then the rest.
    expect(isBefore(access, liveVoice)).toBe(true)
    expect(isBefore(liveVoice, weekly)).toBe(true)
    expect(isBefore(weekly, hubspot)).toBe(true)
    expect(isBefore(hubspot, outlook)).toBe(true)
    expect(isBefore(outlook, canSignIn)).toBe(true)
  })
})
