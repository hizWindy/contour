/**
 * Settings' Sources group (PLAN-V34 choices 20 and 23), against a fake server: the lease list's
 * switch and the newsletters' switch sit beside Property Daily's news items, in the backend's own
 * words ("The lease list finds companies", "Newsletters find companies"), and the newsletters'
 * daily limit sits under Money, with every other US$ limit (M1's review of PLAN-V29).
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import AdminSettingsTab from './settings'
import { groupOf } from './settings-groups'

const RUN_CAP = {
  key: 'run_cap_usd',
  label: 'Cap for one run (US$)',
  description: 'The most one run may cost.',
  type: 'decimal',
  min: '0.00',
  max: '50.00',
  choices: null,
  default: '20.00',
  value: '20.00',
  overridden: false,
  editable: true,
}

function onOff(key: string, label: string, description: string) {
  return {
    ...RUN_CAP,
    key,
    label,
    description,
    type: 'bool',
    min: null,
    max: null,
    default: true,
    value: true,
  }
}

/** The backend's four (`core/prefs/service.py`), at their defaults. */
const SOURCE_SETTINGS = [
  onOff(
    'tool_feeds_find_companies',
    "Property Daily's news items become companies found",
    "Off: Property Daily's daily news items bring no company into a run.",
  ),
  onOff(
    'lease_list_finds_companies',
    'The lease list finds companies',
    "Property Daily's list of leases of 500 m² and up that end in 12 to 36 months.",
  ),
  onOff(
    'newsletters_find_companies',
    'Newsletters find companies',
    "On: a company with a growth sign in a newsletter's headline comes into a run in its city.",
  ),
  {
    ...RUN_CAP,
    key: 'newsletters_cap_usd',
    label: 'Newsletters: daily limit (US$)',
    description:
      "The most Claude's read of the newsletters' headlines may cost in a day (Melbourne days).",
    min: '0.00',
    max: '20.00',
    default: '1.00',
    value: '1.00',
  },
]

describe('the Sources group (PLAN-V34 choices 20 and 23)', () => {
  it("holds the lease list's and the newsletters' switches, and the newsletters' limit is under Money", async () => {
    const calls = mockApi({
      '/api/v1/settings': (call: Call) =>
        call.method === 'GET'
          ? Response.json({ daily_left_usd: '48.50', fields: [RUN_CAP, ...SOURCE_SETTINGS] })
          : undefined,
    })
    const { user } = renderWithProviders(<AdminSettingsTab />)
    await screen.findByLabelText('Cap for one run (US$)')
    const groups = screen.getByRole('radiogroup', { name: 'Settings group' })
    expect(
      within(groups)
        .getAllByRole('radio')
        .map((radio) => radio.textContent),
    ).toEqual(['Money', 'Sources'])

    // Money: the newsletters' daily limit, with the run's cap.
    const money = screen.getByRole('list', { name: 'Money' })
    expect(within(money).getByLabelText('Newsletters: daily limit (US$)')).toHaveValue('1.00')

    await user.click(within(groups).getByRole('radio', { name: 'Sources' }))
    const sources = await screen.findByRole('list', { name: 'Sources' })
    expect(within(sources).getAllByRole('switch')).toHaveLength(3)
    for (const label of [
      "Property Daily's news items become companies found",
      'The lease list finds companies',
      'Newsletters find companies',
    ]) {
      expect(within(sources).getByRole('switch', { name: label })).toBeChecked()
    }
    expect(within(sources).queryByLabelText('Newsletters: daily limit (US$)')).toBeNull()
    // Only read: nothing is saved by looking.
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it('places each by its key, so none falls under Runs', () => {
    expect(SOURCE_SETTINGS.map((field) => groupOf(field.key))).toEqual([
      'sources',
      'sources',
      'sources',
      'money',
    ])
  })
})
