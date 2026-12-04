/**
 * Settings' "Reporting targets" group (PLAN-V30 choice 5; "Dashboards targets" until PLAN-V31 T3-1),
 * against a fake server, at a laptop's width (1440 px) and a phone's (390 px): the BD and Sales
 * targets in a group of their own, with the two switches for PLAN-V31's new numbers (choice 30), a
 * blank target that says "No target" (and saves as blank), and the BD team's name in a normal text
 * box, kept as typed and saved on one line. A model left blank still says "The main model".
 * Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { SettingField } from '@/api/types'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import AdminSettingsTab from './settings'
import { groupOf } from './settings-groups'

const RUN_CAP: SettingField = {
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
  nullable: false,
}

/**
 * A model left blank: the main model. The model for call prep, a shared one that stays in its
 * group (Why now's own model is its row in the AI tasks since PLAN-V31 T1-5).
 */
const MODEL_PREP: SettingField = {
  ...RUN_CAP,
  key: 'model_prep',
  label: 'Model for call prep',
  description: 'The model that writes call prep.',
  type: 'choice_or_null',
  min: null,
  max: null,
  choices: ['claude-sonnet-5-5'],
  default: null,
  value: 'claude-sonnet-5-5',
  overridden: true,
  nullable: true,
}

/** The backend's targets (`core/prefs/service.py`), some changed. */
const TEAM_NAME: SettingField = {
  ...RUN_CAP,
  key: 'bd_team_name',
  label: 'BD team in HubSpot',
  description:
    "The HubSpot team whose people are the BD reps on the BD pipeline report: their calls and meetings count, and each rep's targets add up for the team. Blank, or a team HubSpot doesn't have: the report counts everyone who made a call or booked a meeting in the last 30 days, and says so. The team's name is TBC.",
  type: 'text',
  min: null,
  max: 120,
  default: null,
  value: 'BD Sample',
  overridden: true,
  nullable: true,
}

const FIRST_MEETINGS: SettingField = {
  ...RUN_CAP,
  key: 'bd_target_first_meetings',
  label: 'BD target: first meetings a rep a month',
  description:
    "How many first meetings with new leads each BD rep should book in 30 days. The team's target is this times the reps. Blank: no target line and no status on the card. 4 to start, TBC with Levi.",
  type: 'int',
  min: 0,
  max: 100,
  default: 4,
  value: null,
  overridden: true,
  nullable: true,
}

const CALLS: SettingField = {
  ...FIRST_MEETINGS,
  key: 'bd_target_calls',
  label: 'BD target: calls a rep a week',
  description: 'How many calls each BD rep should make in 7 days, in HubSpot and Contour.',
  max: 500,
  default: 14,
  value: 14,
  overridden: false,
}

const QUARTER: SettingField = {
  ...RUN_CAP,
  key: 'sales_target_quarter_aud',
  label: 'Sales target: won a quarter (A$)',
  description: 'The money the Sales team should win in a quarter, for the whole team.',
  min: '0.00',
  max: '100000000.00',
  default: '1500000.00',
  value: '1500000.00',
  nullable: true,
}

const WEIGHT: SettingField = {
  ...RUN_CAP,
  key: 'sales_weight_early_pct',
  label: 'Forecast: how much an early deal counts (%)',
  description:
    'An open deal in an early stage counts this share of its amount toward the forecast.',
  type: 'int',
  min: 0,
  max: 100,
  default: 20,
  value: 20,
}

/** PLAN-V31 choice 30: the two new numbers' switches (`core/prefs/service.py`), on to start. */
const VALUE_AT_RISK: SettingField = {
  ...RUN_CAP,
  key: 'sales_show_value_at_risk',
  label: 'Sales: show the value at risk',
  description:
    'The main line of Deals gone quiet: the money in open deals that have gone quiet or are past their close date, each deal counted once, like "A$240K at risk in 2 quiet deals". Off: the card shows its count only. On to start, TBC with Levi.',
  type: 'bool',
  min: null,
  max: null,
  default: true,
  value: true,
}

const DAYS_TO_MEETING: SettingField = {
  ...VALUE_AT_RISK,
  key: 'bd_show_days_to_first_meeting',
  label: 'BD: show days to first meeting',
  description:
    "A note under the funnel: the median days from a lead's first call to its first meeting, over the first meetings of the last 90 days. It shows from 5 leads. On to start, TBC with Levi.",
}

const FIELDS = [
  RUN_CAP,
  MODEL_PREP,
  TEAM_NAME,
  FIRST_MEETINGS,
  CALLS,
  QUARTER,
  WEIGHT,
  VALUE_AT_RISK,
  DAYS_TO_MEETING,
]

function server(): Call[] {
  return mockApi({
    '/api/v1/settings': (call: Call) =>
      call.method === 'GET'
        ? Response.json({ daily_left_usd: '48.50', fields: FIELDS })
        : call.method === 'PATCH'
          ? Response.json({ daily_left_usd: '48.50', fields: FIELDS })
          : undefined,
  })
}

async function openTargets() {
  const rendered = renderWithProviders(<AdminSettingsTab />)
  await screen.findByLabelText('Cap for one run (US$)')
  const groups = screen.getByRole('radiogroup', { name: 'Settings group' })
  await rendered.user.click(within(groups).getByRole('radio', { name: 'Reporting targets' }))
  const list = await screen.findByRole('list', { name: 'Reporting targets' })
  return { ...rendered, groups, list: within(list) }
}

describe('the Reporting targets group', () => {
  it('holds the BD and Sales targets, the BD team, the forecast’s weights and the two switches', () => {
    expect(
      [
        'bd_team_name',
        'bd_target_first_meetings',
        'bd_target_calls',
        'bd_target_call_to_meeting_pct',
        'sales_target_quarter_aud',
        'sales_target_cover',
        'sales_target_win_rate_pct',
        'sales_weight_early_pct',
        'sales_weight_proposal_pct',
        'sales_weight_negotiation_pct',
        'sales_show_value_at_risk',
        'bd_show_days_to_first_meeting',
      ].map(groupOf),
    ).toEqual(Array(12).fill('dashboards'))
  })
})

describe.each([
  ['1440 px (a laptop)', asLaptop],
  ['390 px (a phone)', asPhone],
])('at %s', (_, width) => {
  it('is a group of its own, last, and says a change shows at once', async () => {
    width()
    server()
    const { groups, list } = await openTargets()
    expect(
      within(groups)
        .getAllByRole('radio')
        .map((radio) => radio.textContent),
    ).toEqual(['Money', 'Call prep', 'Reporting targets'])
    expect(list.getByLabelText('BD target: calls a rep a week')).toHaveValue('14')
    expect(list.queryByLabelText('Cap for one run (US$)')).toBeNull()
    expect(screen.getByText(/^Each change shows in Reporting at once\./)).toBeInTheDocument()
  })

  it('shows the two new numbers’ switches, on, and saves one turned off', async () => {
    width()
    const calls = server()
    const { user, list } = await openTargets()
    const risk = list.getByRole('switch', { name: 'Sales: show the value at risk' })
    expect(risk).toBeChecked()
    expect(list.getByRole('switch', { name: 'BD: show days to first meeting' })).toBeChecked()
    await user.click(risk)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => {
      expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
        values: { sales_show_value_at_risk: false },
      })
    })
    expect(
      (await screen.findAllByText('Settings saved. Reporting shows them at once.')).length,
    ).toBeGreaterThan(0)
  })

  it('says "No target" for a blank target, and saves a cleared one as blank', async () => {
    width()
    const calls = server()
    const { user, list } = await openTargets()
    const blank = list.getByLabelText('BD target: first meetings a rep a month')
    expect(blank).toHaveValue('')
    expect(blank).toHaveAttribute('placeholder', 'No target')
    expect(blank).toHaveAttribute('inputmode', 'numeric')

    const calls14 = list.getByLabelText('BD target: calls a rep a week')
    await user.clear(calls14)
    expect(calls14).toHaveAttribute('placeholder', 'No target')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => {
      expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
        values: { bd_target_calls: null },
      })
    })
    // A toast (another test's may still be fading).
    expect(
      (await screen.findAllByText('Settings saved. Reporting shows them at once.')).length,
    ).toBeGreaterThan(0)
  })

  it('counts a target cleared and typed back as no change', async () => {
    width()
    server()
    const { user, list } = await openTargets()
    const field = list.getByLabelText('BD target: first meetings a rep a month')
    await user.type(field, '6')
    expect(screen.getByText('1 change, saved together.')).toBeInTheDocument()
    await user.clear(field)
    expect(screen.queryByText('1 change, saved together.')).toBeNull()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })

  it('shows a changed target’s default, and a blank default as "Not set" for a name', async () => {
    width()
    server()
    const { list } = await openTargets()
    // The first meetings' target was cleared: its default is 4.
    const first = list.getByLabelText('BD target: first meetings a rep a month').closest('li')
    expect(first).toHaveTextContent('Default 4')
    const team = list.getByLabelText('BD team in HubSpot').closest('li')
    expect(team).toHaveTextContent('Default Not set')
  })

  it('gives the BD team a normal text box, keeps its spaces while typed, and saves one line', async () => {
    width()
    const calls = server()
    const { user, list } = await openTargets()
    const team = list.getByLabelText('BD team in HubSpot')
    expect(team).toHaveValue('BD Sample')
    expect(team).not.toHaveAttribute('inputmode')
    expect(team).not.toHaveClass('tabular-nums')
    expect(team).toHaveAttribute('maxlength', '120')
    expect(team).toHaveAttribute('placeholder', 'Not set')
    await user.clear(team)
    await user.type(team, '  BD   Sample team ')
    expect(team).toHaveValue('  BD   Sample team ')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => {
      expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
        values: { bd_team_name: 'BD Sample team' },
      })
    })
  })

  it('saves a cleared team name as blank', async () => {
    width()
    const calls = server()
    const { user, list } = await openTargets()
    await user.clear(list.getByLabelText('BD team in HubSpot'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => {
      expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
        values: { bd_team_name: null },
      })
    })
  })

  it('still says "The main model" for a model left blank, as before', async () => {
    width()
    server()
    const { user, groups } = await openTargets()
    await user.click(within(groups).getByRole('radio', { name: 'Call prep' }))
    const prep = within(await screen.findByRole('list', { name: 'Call prep' }))
    expect(prep.getByText('Model for call prep').closest('li')).toHaveTextContent(
      'Default The main model',
    )
  })
})
