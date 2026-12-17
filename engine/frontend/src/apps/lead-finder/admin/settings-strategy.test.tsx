/**
 * Settings' Strategy meeting group (PLAN-V38 T1-3, choices 5, 6, 14, 22 and 43), against a fake
 * server, at a laptop's width (1440 px) and a phone's (390 px): the field map, the rules' numbers,
 * "Project names in emails" and each AI task's switch beside its cap for one day, in plain words.
 * The meeting's own settings (its day, time, how often, the reminder and who also gets the
 * minutes) are the Run tick's, in the tab's Meeting settings, so they never show here. Each AI
 * task's model, effort, Think first and output limit keep to AI tasks.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { openSettingsEntry, settingsEntries } from '@/test/settings-groups'
import AdminSettingsTab from './settings'
import {
  blankWordsOf,
  groupOf,
  GROUPS,
  isShown,
  MEETING_OWN_SETTINGS,
  STRATEGY_AI_TASKS,
} from './settings-groups'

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
  nullable: false,
}

function row(key: string, label: string, changes: Record<string, unknown>) {
  return { ...RUN_CAP, key, label, description: `${label}, for the test.`, ...changes }
}

function fieldMap(field: string, label: string) {
  const blank = { type: 'text', min: null, max: 100, default: null, value: null, nullable: true }
  return row(`strategy_meeting_field_${field}`, `Strategy meeting field: ${label}`, blank)
}

function onOff(key: string, label: string, value: boolean) {
  return row(key, label, { type: 'bool', min: null, max: null, default: value, value })
}

/** A made-up copy of the backend's rows (`core/prefs/service.py`), at their defaults. */
const STRATEGY_SETTINGS = [
  fieldMap('status', 'Status update'),
  fieldMap('description', 'Description (read only)'),
  row(
    'strategy_meeting_min_value_aud',
    'Strategy meeting: the value a key project starts at (A$)',
    {
      max: '1000000000.00',
      default: '2000000.00',
      value: '2000000.00',
    },
  ),
  row('strategy_meeting_quiet_weeks', 'Strategy meeting: weeks with no activity before a card', {
    type: 'int',
    min: 1,
    max: 26,
    default: 3,
    value: 3,
  }),
  onOff(
    'strategy_meeting_project_names_in_emails',
    'Strategy meeting: project names in emails',
    true,
  ),
  onOff('ai_strategy_news_enabled', 'AI: News that matters', false),
  row('ai_strategy_news_cap_usd', 'News that matters: AI limit for one day (US$)', {
    max: '20.00',
    default: '0.50',
    value: '0.50',
  }),
  // The meeting's own: never on this page.
  row('strategy_meeting_day', 'Strategy meeting: day', {
    type: 'choice',
    min: null,
    max: null,
    choices: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
    default: 'tuesday',
    value: 'tuesday',
  }),
  row('strategy_meeting_time', 'Strategy meeting: time', {
    type: 'text',
    min: null,
    max: 5,
    default: '09:00',
    value: '09:00',
  }),
  onOff('strategy_meeting_remind', 'Strategy meeting: remind everyone the day before', true),
  row('strategy_meeting_minutes_to', 'Strategy meeting: who also gets the minutes', {
    type: 'emails',
    min: null,
    max: null,
    default: [],
    value: [],
  }),
  // A task's own row: AI tasks draws it, never this group.
  row('max_tokens_strategy_news', 'News that matters: output limit', {
    type: 'int',
    min: 256,
    max: 8000,
    default: 2000,
    value: 2000,
  }),
]

describe.each([
  ['1440 px (a laptop)', asLaptop],
  ['390 px (a phone)', asPhone],
])('at %s', (_, width) => {
  it('puts the field map, the rules and the AI switches under Strategy meeting', async () => {
    width()
    const calls = mockApi({
      '/api/v1/settings': (call: Call) =>
        call.method === 'GET'
          ? Response.json({ daily_left_usd: '48.50', fields: [RUN_CAP, ...STRATEGY_SETTINGS] })
          : undefined,
    })
    const { user } = renderWithProviders(<AdminSettingsTab />)
    await screen.findByLabelText('Cap for one run (US$)')
    // The task's output limit makes AI tasks show: it is that group's, not this one's.
    expect(await settingsEntries(user)).toEqual([
      'Money',
      'AI tasks',
      'Strategy meeting',
      'Names the mic learned',
    ])

    await openSettingsEntry(user, 'Strategy meeting')
    const group = within(await screen.findByRole('list', { name: 'Strategy meeting' }))
    // The field map: blank keeps the field in Contour HQ; a read-only one shows nothing.
    expect(group.getByLabelText('Strategy meeting field: Status update')).toHaveAttribute(
      'placeholder',
      'Kept in Contour HQ',
    )
    expect(group.getByLabelText('Strategy meeting field: Description (read only)')).toHaveAttribute(
      'placeholder',
      'Not shown',
    )
    // The rules' numbers, as the server keeps them.
    expect(
      group.getByLabelText('Strategy meeting: the value a key project starts at (A$)'),
    ).toHaveValue('2000000.00')
    expect(
      group.getByLabelText('Strategy meeting: weeks with no activity before a card'),
    ).toHaveValue('3')
    expect(
      group.getByRole('switch', { name: 'Strategy meeting: project names in emails' }),
    ).toBeChecked()
    // Each AI task is off until someone switches it on, with its cap beside it.
    expect(group.getByRole('switch', { name: 'AI: News that matters' })).not.toBeChecked()
    expect(group.getByLabelText('News that matters: AI limit for one day (US$)')).toHaveValue(
      '0.50',
    )
    // The meeting's own settings are the tab's Meeting settings, not the Platform admin's.
    for (const label of [
      'Strategy meeting: day',
      'Strategy meeting: time',
      'Strategy meeting: remind everyone the day before',
      'Strategy meeting: who also gets the minutes',
    ]) {
      expect(screen.queryByText(label), label).toBeNull()
    }
    // A task's own row is AI tasks', and no setting's name is on screen.
    expect(screen.queryByText('News that matters: output limit')).toBeNull()
    expect(document.body.textContent).not.toMatch(/strategy_meeting_|ai_strategy_/)
    // Only read: nothing is saved by looking.
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })
})

describe('the Strategy meeting group', () => {
  it('comes right after Deals', () => {
    const order = GROUPS.map((group) => group.value)
    expect(order.indexOf('strategy_meeting')).toBe(order.indexOf('deals') + 1)
    expect(GROUPS.find((group) => group.value === 'strategy_meeting')?.label).toBe(
      'Strategy meeting',
    )
  })

  it('holds the field map, the rules and each AI task’s switch and cap', () => {
    const fields = ['status', 'next_action', 'cr_rep', 'group', 'focus', 'rating']
    for (const field of [...fields, 'strategy_date', 'description', 'location']) {
      expect(groupOf(`strategy_meeting_field_${field}`), field).toBe('strategy_meeting')
    }
    for (const rule of ['min_value_aud', 'first_cards', 'quiet_weeks', 'moved_times']) {
      expect(groupOf(`strategy_meeting_${rule}`), rule).toBe('strategy_meeting')
    }
    expect(groupOf('strategy_meeting_project_names_in_emails')).toBe('strategy_meeting')
    expect(STRATEGY_AI_TASKS).toHaveLength(10)
    for (const task of STRATEGY_AI_TASKS) {
      expect(groupOf(`ai_${task}_enabled`), task).toBe('strategy_meeting')
      expect(groupOf(`ai_${task}_cap_usd`), task).toBe('strategy_meeting')
    }
  })

  it("leaves each task's model, effort, Think first and output limit to AI tasks", () => {
    for (const task of STRATEGY_AI_TASKS) {
      for (const part of ['model', 'effort', 'think_first', 'max_tokens']) {
        expect(groupOf(`${part}_${task}`), `${part}_${task}`).toBe('ai_tasks')
      }
    }
  })

  it("hides the meeting's own six, and only them", () => {
    expect(MEETING_OWN_SETTINGS).toEqual([
      'strategy_meeting_day',
      'strategy_meeting_time',
      'strategy_meeting_every',
      'strategy_meeting_count_from',
      'strategy_meeting_remind',
      'strategy_meeting_minutes_to',
    ])
    for (const key of MEETING_OWN_SETTINGS) {
      expect(isShown(key), key).toBe(false)
      expect(groupOf(key), key).toBe('strategy_meeting')
    }
    expect(isShown('strategy_meeting_quiet_weeks')).toBe(true)
    expect(isShown('ai_strategy_news_enabled')).toBe(true)
  })

  it('says what a blank field means', () => {
    expect(blankWordsOf('strategy_meeting_field_status')).toBe('Kept in Contour HQ')
    // The list field waits for S2, so it isn't one of Admin's fields (PLAN-V38 choice 8).
    expect(blankWordsOf('strategy_meeting_field_list')).toBeNull()
    expect(blankWordsOf('strategy_meeting_field_location')).toBe('Not shown')
    expect(blankWordsOf('bd_team_name')).toBeNull()
  })
})
