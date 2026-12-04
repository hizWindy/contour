/**
 * Settings' Deals group (PLAN-V29 T5-3, T5-5), against a fake server, at a laptop's width
 * (1440 px) and a phone's (390 px): the deal review's switch and reuse days sit under "Deals", the
 * last group, and its day cap under "Money", in the backend's own words. Reviews are off until an
 * admin turns them on.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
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

/** The backend's three (`core/prefs/service.py`), at their defaults. */
const DEAL_SETTINGS = [
  {
    ...RUN_CAP,
    key: 'deal_review_enabled',
    label: 'Deal reviews are on',
    description:
      "Lets the Deals tab ask Claude for a deal's next steps, what's missing and a suggested email when someone opens it. About US$0.02 a review (TBC). Off: the deal's checks and rating still show, free.",
    type: 'bool',
    min: null,
    max: null,
    default: false,
    value: false,
  },
  {
    ...RUN_CAP,
    key: 'deal_review_cap_usd',
    label: 'Cap for deal reviews, per day (US$)',
    description:
      'The most all deal reviews together may spend in one day, from midnight in Melbourne. It also counts in the cap for one day. US$5 to start, TBC.',
    min: '1.00',
    max: '100.00',
    default: '5.00',
    value: '5.00',
  },
  {
    ...RUN_CAP,
    key: 'deal_review_reuse_days',
    label: 'Days a deal review is reused',
    description:
      'A ready review of the same deal is shown again for free this long. Review again makes a new one.',
    type: 'int',
    min: 1,
    max: 30,
    default: 7,
    value: 7,
  },
]

describe.each([
  ['1440 px (a laptop)', asLaptop],
  ['390 px (a phone)', asPhone],
])('at %s', (_, width) => {
  it("puts the deal review's switch and reuse days under Deals, the last group, and its cap under Money", async () => {
    width()
    const calls = mockApi({
      '/api/v1/settings': (call: Call) =>
        call.method === 'GET'
          ? Response.json({ daily_left_usd: '48.50', fields: [RUN_CAP, ...DEAL_SETTINGS] })
          : undefined,
    })
    const { user } = renderWithProviders(<AdminSettingsTab />)
    await screen.findByLabelText('Cap for one run (US$)')
    const groups = screen.getByRole('radiogroup', { name: 'Settings group' })
    expect(
      within(groups)
        .getAllByRole('radio')
        .map((radio) => radio.textContent),
    ).toEqual(['Money', 'Deals'])

    await user.click(within(groups).getByRole('radio', { name: 'Deals' }))
    const deals = await screen.findByRole('list', { name: 'Deals' })
    expect(within(deals).getByRole('switch', { name: 'Deal reviews are on' })).not.toBeChecked()
    expect(within(deals).getByLabelText('Days a deal review is reused')).toHaveValue('7')
    expect(within(deals).queryByLabelText('Cap for one run (US$)')).toBeNull()
    // The day cap sits under Money, with every other US$ cap (M1's review)
    expect(within(deals).queryByLabelText('Cap for deal reviews, per day (US$)')).toBeNull()
    await user.click(within(groups).getByRole('radio', { name: 'Money' }))
    const money = await screen.findByRole('list', { name: 'Money' })
    expect(within(money).getByLabelText('Cap for deal reviews, per day (US$)')).toHaveValue('5.00')
    // Only read: nothing is saved by looking.
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })
})

describe('the Deals group', () => {
  it("holds the deal review's switch and reuse days, and its cap is under Money", () => {
    expect(DEAL_SETTINGS.map((field) => groupOf(field.key))).toEqual(['deals', 'money', 'deals'])
    expect(groupOf('today_quiet_days')).toBe('notes')
    // PLAN-V31 T1-4: the morning reviews' cap sits with the other caps, their at-once with Deals
    expect(groupOf('deal_reviews_ahead_cap_usd')).toBe('money')
    expect(groupOf('deal_reviews_ahead_at_once')).toBe('deals')
  })
})
