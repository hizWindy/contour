/**
 * Edit person's "Gets a weekly report" (PLAN-V35 T5-2): a sliding switch, on to start, saved on
 * its own like the lines around it. A save that fails puts it back and says so. Where it sits in
 * Edit person is in `people-slots.test.tsx`. Made-up names only.
 */
import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Person } from '@/api/hooks'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { WeeklyReportLine } from './people-weekly-report'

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
  weekly_report: true,
}
const PATH = `/api/v1/people/${JO.id}`

function theSwitch(): HTMLElement {
  return screen.getByRole('switch', { name: /Gets a weekly report/ })
}

function patches(calls: Call[]): unknown[] {
  return calls.filter((call) => call.method === 'PATCH').map((call) => call.body)
}

describe("Edit person's weekly report line", () => {
  it('is a sliding switch, on to start, and says what else a report needs', () => {
    mockApi({})
    renderWithProviders(<WeeklyReportLine person={{ ...JO, weekly_report: undefined }} />)
    expect(theSwitch()).toBeChecked()
    expect(
      screen.getByText('A report is made only with a HubSpot user and the Call logs tick too.'),
    ).toBeInTheDocument()
  })

  it('is off for someone it was switched off for', () => {
    mockApi({})
    renderWithProviders(<WeeklyReportLine person={{ ...JO, weekly_report: false }} />)
    expect(theSwitch()).not.toBeChecked()
  })

  it('saves on its own, only this field, and says what changed', async () => {
    const calls = mockApi({
      [PATH]: (call: Call) =>
        Response.json({ ...JO, ...(call.body as { weekly_report: boolean }) }),
    })
    const { user } = renderWithProviders(<WeeklyReportLine person={JO} />)
    await user.click(theSwitch())
    // It shows the new place at once.
    expect(theSwitch()).not.toBeChecked()
    expect(await screen.findByText('No weekly report for Jo Sample from now.')).toBeInTheDocument()
    expect(patches(calls)).toEqual([{ weekly_report: false }])
    // The list hasn't been read again yet: the switch keeps the place that was saved.
    expect(theSwitch()).not.toBeChecked()
    await waitFor(() => {
      expect(theSwitch()).toBeEnabled()
    })
    await user.click(theSwitch())
    expect(await screen.findByText('Jo Sample gets a weekly report now.')).toBeInTheDocument()
    expect(patches(calls)).toEqual([{ weekly_report: false }, { weekly_report: true }])
    expect(theSwitch()).toBeChecked()
  })

  it('goes back when the save fails, and says why in plain words', async () => {
    mockApi({
      [PATH]: () =>
        Response.json(
          {
            title: 'Only the Platform admin can do that',
            status: 403,
            detail: 'Ask them to change it.',
            code: 'platform_admin_only',
          },
          { status: 403 },
        ),
    })
    const { user } = renderWithProviders(<WeeklyReportLine person={JO} />)
    await user.click(theSwitch())
    expect(await screen.findByText('Only the Platform admin can do that')).toBeInTheDocument()
    await waitFor(() => {
      expect(theSwitch()).toBeChecked()
    })
    expect(theSwitch()).toBeEnabled()
  })

  it("starts afresh for another person: one person's change never shows on the next", async () => {
    const pat: Person = { ...JO, id: 'bbbbbbbb-2222-3333-4444-555555555555', name: 'Pat Sample' }
    mockApi({
      [PATH]: (call: Call) =>
        Response.json({ ...JO, ...(call.body as { weekly_report: boolean }) }),
    })
    const { user, rerender } = renderWithProviders(<WeeklyReportLine person={JO} />)
    await user.click(theSwitch())
    expect(theSwitch()).not.toBeChecked()
    await waitFor(() => {
      expect(theSwitch()).toBeEnabled()
    })
    rerender(<WeeklyReportLine person={pat} />)
    expect(theSwitch()).toBeChecked()
  })
})
