/**
 * Settings' AI helpers group (PLAN-V35 choice 38), against a fake server, at a laptop's width
 * (1440 px) and a phone's (390 px): each helper's switch beside its cap for one day, the weekly
 * report's three questions and who gets Monday's email, all under "AI helpers". Every helper is
 * off until the Platform admin switches it on. The two new AI task rows keep to AI tasks.
 *
 * PLAN-V41 T1-5 adds seven helpers of a rep's own week, in the same group, and six plain settings.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { openSettingsEntry, settingsEntries } from '@/test/settings-groups'
import { asLaptop, asPhone } from '@/test/screen'
import AdminSettingsTab from './settings'
import { groupOf, GROUPS, REP_AI_TASKS } from './settings-groups'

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

const HELPERS = ['weekly_report', 'first_calls', 'what_changed', 'ask_numbers', 'leads_worked']

/** PLAN-V41's seven: each one's key, its switch, its limit's name and what it starts with. */
const REP_HELPERS = [
  ['week_summary', "AI writes the week's summary", "The week's summary", '1.00'],
  ['promises', 'AI finds what we promised', 'What we promised', '1.00'],
  ['thank_you', 'AI drafts the thank-you email', 'Thank-you email', '0.50'],
  ['day_plan', "AI plans the day's tasks", 'Plan my day', '1.00'],
  [
    'weekly_fill',
    'AI fills in the weekly report each day',
    'Weekly report fills itself in',
    '0.50',
  ],
  ['team_summary', 'AI writes the team summary', 'Team summary', '0.50'],
  ['call_tips', 'AI writes call tips', 'Call tips', '0.50'],
] as const

const limitWords = (name: string) => `${name}: AI limit for one day (US$)`

function switchOf(helper: string, label: string) {
  return {
    ...RUN_CAP,
    key: `ai_${helper}_enabled`,
    label,
    description: 'Off: nothing asks Claude.',
    type: 'bool',
    min: null,
    max: null,
    default: false,
    value: false,
  }
}

function capOf(helper: string, label: string) {
  return {
    ...RUN_CAP,
    key: `ai_${helper}_cap_usd`,
    label,
    description: 'The most it may spend in one day. 0 asks Claude nothing.',
    max: '20.00',
    default: '1.00',
    value: '1.00',
  }
}

function textOf(key: string, label: string, value: string | null) {
  return {
    ...RUN_CAP,
    key,
    label,
    description: 'As the rep reads it.',
    type: 'text',
    min: null,
    max: null,
    default: value,
    value,
  }
}

/** A made-up copy of the backend's rows (`core/prefs/service.py`), at their defaults. */
const HELPER_SETTINGS = [
  switchOf('weekly_report', 'AI drafts the weekly report'),
  capOf('weekly_report', 'Cap for weekly report drafts, per day (US$)'),
  switchOf('first_calls', 'AI picks the first calls'),
  capOf('first_calls', 'Cap for first calls, per day (US$)'),
  textOf(
    'weekly_report_question_wins',
    'Weekly report: the first question',
    'What were your wins?',
  ),
  textOf('weekly_report_to', "Who gets Monday's email", null),
]

describe.each([
  ['1440 px (a laptop)', asLaptop],
  ['390 px (a phone)', asPhone],
])('at %s', (_, width) => {
  it('puts each switch, its cap, the questions and the email under AI helpers', async () => {
    width()
    const calls = mockApi({
      '/api/v1/settings': (call: Call) =>
        call.method === 'GET'
          ? Response.json({ daily_left_usd: '48.50', fields: [RUN_CAP, ...HELPER_SETTINGS] })
          : undefined,
    })
    const { user } = renderWithProviders(<AdminSettingsTab />)
    await screen.findByLabelText('Cap for one run (US$)')
    expect(await settingsEntries(user)).toEqual(['Money', 'AI helpers', 'Names the mic learned'])

    await openSettingsEntry(user, 'AI helpers')
    const helpers = within(await screen.findByRole('list', { name: 'AI helpers' }))
    // Off until someone switches it on.
    expect(helpers.getByRole('switch', { name: 'AI drafts the weekly report' })).not.toBeChecked()
    expect(helpers.getByRole('switch', { name: 'AI picks the first calls' })).not.toBeChecked()
    // Each cap sits with its switch, not under Money.
    expect(helpers.getByLabelText('Cap for weekly report drafts, per day (US$)')).toHaveValue(
      '1.00',
    )
    expect(helpers.getByLabelText('Cap for first calls, per day (US$)')).toHaveValue('1.00')
    expect(helpers.getByLabelText('Weekly report: the first question')).toHaveValue(
      'What were your wins?',
    )
    expect(helpers.getByLabelText("Who gets Monday's email")).toHaveValue('')
    expect(helpers.queryByLabelText('Cap for one run (US$)')).toBeNull()
    // Only read: nothing is saved by looking.
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it("shows the seven helpers of a rep's own week, all off, each beside its limit", async () => {
    width()
    const fields = REP_HELPERS.flatMap(([key, label, name, limit]) => [
      switchOf(key, label),
      { ...capOf(key, limitWords(name)), default: limit, value: limit },
    ])
    mockApi({
      '/api/v1/settings': () =>
        Response.json({ daily_left_usd: '48.50', fields: [RUN_CAP, ...fields] }),
    })
    const { user } = renderWithProviders(<AdminSettingsTab />)
    await screen.findByLabelText('Cap for one run (US$)')
    await openSettingsEntry(user, 'AI helpers')
    const helpers = within(await screen.findByRole('list', { name: 'AI helpers' }))
    expect(helpers.getAllByRole('switch')).toHaveLength(7)
    for (const [, label, name, limit] of REP_HELPERS) {
      expect(helpers.getByRole('switch', { name: label }), label).not.toBeChecked()
      expect(helpers.getByLabelText(limitWords(name)), name).toHaveValue(limit)
    }
  })
})

describe('the AI helpers group', () => {
  it('comes right after AI tasks', () => {
    const order = GROUPS.map((group) => group.value)
    expect(order.indexOf('ai_helpers')).toBe(order.indexOf('ai_tasks') + 1)
    expect(GROUPS.find((group) => group.value === 'ai_helpers')?.label).toBe('AI helpers')
  })

  it("holds every helper's switch and cap, the three questions and Monday's email", () => {
    for (const helper of HELPERS) {
      expect(groupOf(`ai_${helper}_enabled`), helper).toBe('ai_helpers')
      expect(groupOf(`ai_${helper}_cap_usd`), helper).toBe('ai_helpers')
    }
    for (const key of ['wins', 'help', 'focus']) {
      expect(groupOf(`weekly_report_question_${key}`)).toBe('ai_helpers')
    }
    expect(groupOf('weekly_report_to')).toBe('ai_helpers')
  })

  it("holds the seven of a rep's own week, and how long Plan my day keeps for a task", () => {
    expect(REP_HELPERS.map(([key]) => key)).toEqual(REP_AI_TASKS)
    for (const helper of REP_AI_TASKS) {
      expect(groupOf(`ai_${helper}_enabled`), helper).toBe('ai_helpers')
      expect(groupOf(`ai_${helper}_cap_usd`), helper).toBe('ai_helpers')
    }
    for (const kind of ['call', 'email', 'task']) {
      expect(groupOf(`plan_${kind}_minutes`), kind).toBe('ai_helpers')
    }
  })

  it("leaves Try again's three numbers to Call notes: it asks no AI", () => {
    for (const key of ['try_again_days', 'try_again_most', 'try_again_gap_hours']) {
      expect(groupOf(key), key).toBe('notes')
    }
  })

  it("leaves each new task's model, effort, Think first and output limit to AI tasks", () => {
    for (const task of ['weekly_report', 'first_calls', ...REP_AI_TASKS]) {
      for (const part of ['model', 'effort', 'think_first', 'max_tokens']) {
        expect(groupOf(`${part}_${task}`), `${part}_${task}`).toBe('ai_tasks')
      }
    }
  })
})
