/**
 * Settings' Calendar group (PLAN-V35 T6-2, choices 41 and 42), against a fake server, at a
 * laptop's width (1440 px) and a phone's (390 px): the working day's start and end, the travel
 * time, the meeting length and "Also log in HubSpot" sit under "Calendar", the last group, in the
 * backend's own words, and a change is saved as the backend takes it.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { SettingField } from '@/api/types'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import AdminSettingsTab from './settings'
import { GROUPS, groupOf } from './settings-groups'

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

/** The backend's five (`core/prefs/service.py`), at their defaults. */
const CALENDAR_SETTINGS: SettingField[] = [
  {
    ...RUN_CAP,
    key: 'calendar_day_start',
    label: 'Calendar: working day starts',
    description:
      "The earliest a free time may start, as a 24-hour time like 08:30, in each person's own time zone (their Outlook's, else Melbourne's). TBC at the look.",
    type: 'text',
    min: null,
    max: 5,
    default: '08:30',
    value: '08:30',
  },
  {
    ...RUN_CAP,
    key: 'calendar_day_end',
    label: 'Calendar: working day ends',
    description:
      'The latest a meeting may end, as a 24-hour time like 17:30. The day must be at least as long as one meeting.',
    type: 'text',
    min: null,
    max: 5,
    default: '17:30',
    value: '17:30',
  },
  {
    ...RUN_CAP,
    key: 'calendar_travel_minutes',
    label: 'Calendar: travel time (minutes)',
    description:
      "Kept free before and after a meeting somewhere else: one whose place isn't online and isn't our office. 0 keeps no travel time.",
    type: 'int',
    min: 0,
    max: 180,
    default: 30,
    value: 30,
  },
  {
    ...RUN_CAP,
    key: 'calendar_meeting_minutes',
    label: 'Calendar: meeting length (minutes)',
    description: 'How long a new meeting is unless the person says another length.',
    type: 'int',
    min: 15,
    max: 240,
    default: 60,
    value: 60,
  },
  {
    ...RUN_CAP,
    key: 'calendar_log_to_hubspot',
    label: 'Calendar: also log in HubSpot',
    description:
      'Whether the booking card starts with "Also log in HubSpot" ticked, so a meeting booked here is added to HubSpot too. Turn it off if HubSpot already logs Outlook meetings, or each one would show twice.',
    type: 'bool',
    min: null,
    max: null,
    default: true,
    value: true,
  },
]

function serve(): Call[] {
  let fields = [RUN_CAP, ...CALENDAR_SETTINGS]
  return mockApi({
    '/api/v1/settings': (call: Call) => {
      if (call.method === 'GET') return Response.json({ daily_left_usd: '48.50', fields })
      if (call.method !== 'PATCH') return undefined
      const changes = (call.body as { values: Record<string, unknown> }).values
      fields = fields.map((field) =>
        field.key in changes
          ? ({ ...field, value: changes[field.key], overridden: true } as SettingField)
          : field,
      )
      return Response.json({ daily_left_usd: '48.50', fields })
    },
  })
}

describe.each([
  ['1440 px (a laptop)', asLaptop],
  ['390 px (a phone)', asPhone],
])('at %s', (_, width) => {
  it('puts the working hours, travel time, meeting length and HubSpot switch under Calendar, the last group', async () => {
    width()
    const calls = serve()
    const { user } = renderWithProviders(<AdminSettingsTab />)
    await screen.findByLabelText('Cap for one run (US$)')
    const groups = screen.getByRole('radiogroup', { name: 'Settings group' })
    expect(
      within(groups)
        .getAllByRole('radio')
        .map((radio) => radio.textContent),
    ).toEqual(['Money', 'Calendar'])

    await user.click(within(groups).getByRole('radio', { name: 'Calendar' }))
    const calendar = await screen.findByRole('list', { name: 'Calendar' })
    expect(within(calendar).getByLabelText('Calendar: working day starts')).toHaveValue('08:30')
    expect(within(calendar).getByLabelText('Calendar: working day ends')).toHaveValue('17:30')
    expect(within(calendar).getByLabelText('Calendar: travel time (minutes)')).toHaveValue('30')
    expect(within(calendar).getByLabelText('Calendar: meeting length (minutes)')).toHaveValue('60')
    expect(
      within(calendar).getByRole('switch', { name: 'Calendar: also log in HubSpot' }),
    ).toBeChecked()
    // Nothing of another group's is here, and nothing is under Runs by default.
    expect(within(calendar).queryByLabelText('Cap for one run (US$)')).toBeNull()
    expect(within(calendar).getAllByRole('listitem')).toHaveLength(5)
    // Only read: nothing is saved by looking.
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })
})

describe('the Calendar group', () => {
  it('holds the five Calendar settings, in its own group after Reporting targets', () => {
    expect(CALENDAR_SETTINGS.map((field) => groupOf(field.key))).toEqual([
      'calendar',
      'calendar',
      'calendar',
      'calendar',
      'calendar',
    ])
    const labels = GROUPS.map((group) => group.label)
    expect(GROUPS).toContainEqual({ value: 'calendar', label: 'Calendar' })
    expect(labels.indexOf('Calendar')).toBe(labels.indexOf('Reporting targets') + 1)
    // Another project's setting is never pulled in by a name that starts alike.
    expect(groupOf('call_notes_enabled')).toBe('notes')
  })

  it('saves a new start of the working day as the 24-hour time typed', async () => {
    asLaptop()
    const calls = serve()
    const { user } = renderWithProviders(<AdminSettingsTab />)
    await screen.findByLabelText('Cap for one run (US$)')
    await user.click(screen.getByRole('radio', { name: 'Calendar' }))
    const start = await screen.findByLabelText('Calendar: working day starts')

    await user.clear(start)
    await user.type(start, '09:00')
    await user.click(screen.getByRole('button', { name: /^Save/ }))

    await waitFor(() => {
      expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
        values: { calendar_day_start: '09:00' },
      })
    })
  })
})
