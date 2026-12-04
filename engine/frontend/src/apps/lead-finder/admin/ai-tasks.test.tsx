/**
 * Admin, Settings, "AI tasks" (PLAN-V31 T1-5, choice 11), against a fake server that keeps the
 * settings and follows the backend's rules (`core/ai_tasks.py`): a blank model or effort follows a
 * shared setting, Think first shows for Claude Sonnet 5.5 only, Think first off limits the effort
 * to high or below (a change that breaks it is a 422 in plain words), the output limit follows the
 * effort until a number is set, and Reset deletes the row's own overrides. At a laptop's width
 * (1440 px) and a phone's (390 px). Made-up words only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import { queryKeys } from '@/api/query'
import type { AITask, SettingField, SettingValue } from '@/api/types'
import { SAMPLE_USER, signedIn } from '@/test/fake-auth'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { effortWords, failuresWords, modelWords, readLimit, usualTimeWords } from './ai-task-words'
import AdminSettingsTab from './settings'
import { groupOf } from './settings-groups'

const OPUS = 'claude-opus-5-5'
const SONNET = 'claude-sonnet-5-5'
const HAIKU = 'claude-haiku-5-5'
const MODELS = [OPUS, SONNET, HAIKU]
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const WHEN_OFF = ['low', 'medium', 'high']
const LIMITS: Record<string, number> = {
  low: 16_000,
  medium: 32_000,
  high: 48_000,
  xhigh: 64_000,
  max: 64_000,
}

/** A row's model or effort: its own setting, and what a blank one follows (none: never blank). */
interface Chain {
  key: string
  base: string | null
  follows?: string
}

interface Spec {
  key: string
  name: string
  about: string
  group: string
  model: Chain
  effort: Chain
  usual_ms: number | null
  requests: number
  failures: number
}

const SPECS: Spec[] = [
  {
    key: 'deal_review',
    name: 'Deal review',
    about: 'Reads one open deal on the Deals tab and suggests its next steps.',
    group: 'Companies',
    model: { key: 'model_deal_review', base: null, follows: 'model_prep' },
    effort: { key: 'effort_deal_review', base: null, follows: 'claude_effort' },
    usual_ms: 21_500,
    requests: 140,
    failures: 2,
  },
  {
    key: 'meeting_form',
    name: 'Pre-read',
    about: 'Drafts the pre-read before a client meeting, from HubSpot.',
    group: 'Companies',
    model: { key: 'model_meeting_form', base: SONNET },
    effort: { key: 'effort_meeting_form', base: 'medium' },
    usual_ms: null,
    requests: 3,
    failures: 0,
  },
  {
    key: 'discover',
    name: 'Discovery',
    about: 'Searches the web for new companies with a sign of growth.',
    group: 'Lead Finder',
    model: { key: 'model_discover', base: null, follows: 'claude_model' },
    effort: { key: 'claude_effort_discover', base: 'medium' },
    usual_ms: 115_000,
    requests: 40,
    failures: 5,
  },
  {
    key: 'why',
    name: 'Why now',
    about: "Writes a lead's Why now: why call, why now and the questions to ask.",
    group: 'Lead Finder',
    model: { key: 'model_why', base: null, follows: 'claude_model' },
    effort: { key: 'effort_why', base: null, follows: 'claude_effort_research' },
    usual_ms: null,
    requests: 0,
    failures: 0,
  },
]

/** A row the page doesn't know by name: its own settings are found from the rows alone. */
const SITE_VISIT: Spec = {
  key: 'site_visit',
  name: 'Site visit',
  about: 'Writes the notes for a site visit.',
  group: 'Companies',
  model: { key: 'model_site_visit', base: null, follows: 'claude_model' },
  effort: { key: 'effort_site_visit', base: null, follows: 'claude_effort' },
  usual_ms: null,
  requests: 0,
  failures: 0,
}

const think = (spec: Spec): string => `think_first_${spec.key}`
const limitOf = (spec: Spec): string => `max_tokens_${spec.key}`
const ownKeys = (spec: Spec): string[] => [
  spec.model.key,
  spec.effort.key,
  think(spec),
  limitOf(spec),
]

/** The shared settings a blank row follows, and one plain setting of each group. */
const SHARED: Record<string, SettingValue> = {
  run_cap_usd: '20.00',
  claude_model: OPUS,
  claude_effort: 'medium',
  claude_effort_research: 'medium',
  model_prep: SONNET,
}

interface Server {
  calls: Call[]
  stored: Record<string, SettingValue>
}

interface ServerOptions {
  /** Who is signed in. */
  role?: 'platform_admin' | 'admin'
  specs?: Spec[]
  /** The AI tasks fail to load. */
  failTasks?: boolean
}

/**
 * The fake server. `stored` holds the overrides, as the backend's settings table does: a value
 * equal to its default is not stored.
 */
function fakeServer(
  start: Record<string, SettingValue> = {},
  { role = 'platform_admin', specs = SPECS, failTasks = false }: ServerOptions = {},
): Server {
  const stored: Record<string, SettingValue> = { ...start }
  const bases: Record<string, SettingValue> = { ...SHARED }
  for (const spec of specs) {
    bases[spec.model.key] = spec.model.base
    bases[spec.effort.key] = spec.effort.base
    bases[think(spec)] = true
    bases[limitOf(spec)] = null
  }
  const value = (key: string): SettingValue => (key in stored ? (stored[key] ?? null) : bases[key])
  const resolve = (chain: Chain): string =>
    String(value(chain.key) ?? (chain.follows ? value(chain.follows) : null))
  const reads = (spec: Spec): string[] =>
    [...ownKeys(spec), spec.model.follows, spec.effort.follows].filter(
      (key): key is string => key !== undefined,
    )

  const row = (spec: Spec): AITask => {
    const model = resolve(spec.model)
    const effort = resolve(spec.effort)
    const thinking = value(think(spec)) === true
    const shown = model === SONNET
    const limit = value(limitOf(spec))
    return {
      key: spec.key,
      name: spec.name,
      about: spec.about,
      group: spec.group,
      steps: [spec.key],
      model: {
        value: model,
        default: String(spec.model.base ?? value(spec.model.follows ?? '')),
        setting: spec.model.key,
        choices: MODELS,
      },
      effort: {
        value: effort,
        default: String(spec.effort.base ?? value(spec.effort.follows ?? '')),
        setting: spec.effort.key,
        choices: shown && !thinking ? WHEN_OFF : EFFORTS,
      },
      think_first: {
        value: thinking,
        shown,
        setting: think(spec),
        efforts_when_off: WHEN_OFF,
      },
      output_limit: {
        value: typeof limit === 'number' ? limit : (LIMITS[effort] ?? 16_000),
        follows_effort: limit === null,
        setting: limitOf(spec),
        min: 1_000,
        max: 128_000,
      },
      usual_ms: spec.usual_ms,
      requests: spec.requests,
      failures: spec.failures,
      overridden: ownKeys(spec).some((key) => key in stored),
    }
  }

  const field = (
    key: string,
    label: string,
    type: SettingField['type'],
    extra: Partial<SettingField> = {},
  ): SettingField => ({
    key,
    label,
    description: `${label}.`,
    type,
    min: null,
    max: null,
    choices: null,
    default: bases[key] ?? null,
    value: value(key),
    overridden: key in stored,
    editable: true,
    nullable: false,
    ...extra,
  })

  const settingsOut = () => ({
    daily_left_usd: '48.50',
    fields: [
      field('run_cap_usd', 'Cap for one run (US$)', 'decimal', { min: '1.00', max: '50.00' }),
      field('claude_model', 'Main Claude model', 'choice', { choices: MODELS }),
      field('claude_effort', 'Claude effort', 'choice', { choices: EFFORTS }),
      field('claude_effort_research', 'Claude effort for research', 'choice', {
        choices: EFFORTS,
      }),
      field('model_prep', 'Model for call prep', 'choice_or_null', {
        choices: MODELS,
        nullable: true,
      }),
      ...specs.flatMap((spec) => [
        field(
          spec.model.key,
          `${spec.name}: model`,
          spec.model.base === null ? 'choice_or_null' : 'choice',
          { choices: MODELS, nullable: spec.model.base === null },
        ),
        field(
          spec.effort.key,
          `${spec.name}: effort`,
          spec.effort.base === null ? 'choice_or_null' : 'choice',
          { choices: EFFORTS, nullable: spec.effort.base === null },
        ),
        field(think(spec), `${spec.name}: Think first`, 'bool'),
        field(limitOf(spec), `${spec.name}: output limit`, 'int', {
          min: 1_000,
          max: 128_000,
          nullable: true,
        }),
      ]),
    ],
  })

  const patch = (body: unknown): Response => {
    const values = (body as { values: Record<string, SettingValue> }).values
    const before = { ...stored }
    Object.assign(stored, values)
    const errors: { field: string; message: string }[] = []
    for (const spec of specs) {
      const touched = Object.keys(values).filter((key) => reads(spec).includes(key))
      if (touched.length === 0) continue
      const off = value(think(spec)) !== true
      if (resolve(spec.model) === SONNET && off && !WHEN_OFF.includes(resolve(spec.effort))) {
        const message = `${spec.name}: Think first is off, so its effort can be low, medium or high. Turn Think first on, or pick one of those.`
        errors.push(...touched.map((key) => ({ field: `body.values.${key}`, message })))
      }
    }
    if (errors.length > 0) {
      for (const key of Object.keys(stored)) delete stored[key]
      Object.assign(stored, before)
      return Response.json(
        {
          title: "The settings aren't valid",
          status: 422,
          detail: 'Nothing was changed. Fix the fields listed in errors.',
          errors,
        },
        { status: 422 },
      )
    }
    // A value equal to its default is not stored: it removes the override.
    for (const [key, next] of Object.entries(values)) {
      if (next === bases[key]) delete stored[key]
    }
    return Response.json(settingsOut())
  }

  const calls = mockApi({
    '/api/v1/auth/me': () => signedIn({ ...SAMPLE_USER, role }),
    '/api/v1/companies/assistant/learned': { items: [], total: 0 },
    '/api/v1/settings': (call: Call) =>
      call.method === 'PATCH' ? patch(call.body) : Response.json(settingsOut()),
    '/api/v1/ai/tasks': () =>
      failTasks
        ? Response.json({ title: 'Something went wrong', status: 500 }, { status: 500 })
        : Response.json({ tasks: specs.map(row), days: 30 }),
    ...Object.fromEntries(
      specs.map((spec) => [
        `/api/v1/ai/tasks/${spec.key}/reset`,
        () => {
          for (const key of ownKeys(spec)) delete stored[key]
          return Response.json(row(spec))
        },
      ]),
    ),
  })
  return { calls, stored }
}

afterEach(() => {
  // Sonner keeps its toasts in one store for the whole file, and shows a new page the ones still up.
  toast.dismiss()
})

/** The changes sent, oldest first. */
function patches(calls: Call[]): unknown[] {
  return calls
    .filter((call) => call.method === 'PATCH')
    .map((call) => (call.body as { values: unknown }).values)
}

/** Opens Settings on its AI tasks. */
async function openTasks() {
  const rendered = renderWithProviders(<AdminSettingsTab />)
  await rendered.user.click(await screen.findByRole('radio', { name: 'AI tasks' }))
  await screen.findByRole('region', { name: 'Companies' })
  return rendered
}

/** One task's row. */
function row(name: string): HTMLElement {
  const item = screen.getByRole('heading', { level: 3, name }).closest('li')
  if (!item) throw new Error(`No row for ${name}`)
  return item
}

/** Picks a choice in one of a row's selects. */
async function pick(
  user: ReturnType<typeof renderWithProviders>['user'],
  field: string,
  option: RegExp,
) {
  await user.click(screen.getByRole('combobox', { name: field }))
  await user.click(screen.getByRole('option', { name: option }))
}

describe('the AI tasks words', () => {
  it('says how long a request usually takes, in seconds and minutes', () => {
    expect(usualTimeWords(20_000)).toBe('About 20 seconds')
    expect(usualTimeWords(21_500)).toBe('About 22 seconds')
    expect(usualTimeWords(1_200)).toBe('About 1 second')
    expect(usualTimeWords(300)).toBe('Under a second')
    expect(usualTimeWords(60_000)).toBe('About 1 minute')
    expect(usualTimeWords(115_000)).toBe('About 1 minute 55 seconds')
    expect(usualTimeWords(null)).toBe('Not enough requests yet')
  })

  it('counts the failures out of the requests', () => {
    expect(failuresWords(2, 140)).toBe('2 of 140')
    expect(failuresWords(0, 1_250)).toBe('0 of 1,250')
    expect(failuresWords(0, 0)).toBe('No requests')
  })

  it('reads a model and an effort as words', () => {
    expect(MODELS.map(modelWords)).toEqual([
      'Claude Opus 5.5',
      'Claude Sonnet 5.5',
      'Claude Haiku 5.5',
    ])
    expect(EFFORTS.map(effortWords)).toEqual(['Low', 'Medium', 'High', 'Extra high', 'Max'])
    expect(modelWords('a-model-we-do-not-know')).toBe('a-model-we-do-not-know')
  })

  it('reads an output limit typed any reasonable way', () => {
    for (const typed of ['40000', '40,000', '40 000', '40k', ' 40K ']) {
      expect(readLimit(typed), typed).toBe(40_000)
    }
    expect(readLimit('4.5k')).toBe(4_500)
    expect(readLimit('lots')).toBeNull()
    expect(readLimit('-5')).toBeNull()
  })
})

describe('the AI tasks group', () => {
  it("holds every row's own settings, and the shared ones stay in their groups", () => {
    const own = [
      ...[
        'deal_review',
        'prep_web',
        'prep_script',
        'meeting_form',
        'call_notes',
        'assistant',
        'account_news',
      ].flatMap((task) => [
        `model_${task}`,
        `effort_${task}`,
        `think_first_${task}`,
        `max_tokens_${task}`,
      ]),
      ...[
        'model_discover',
        'claude_effort_discover',
        'think_first_discover',
        'max_tokens_discover',
      ],
      ...['model_search', 'effort_research', 'think_first_research', 'max_tokens_research'],
      ...['model_extract', 'effort_extract', 'think_first_extract', 'max_tokens_extract'],
      ...['model_why', 'effort_why', 'think_first_why', 'max_tokens_why'],
    ]
    expect(own).toHaveLength(44)
    expect(new Set(own.map(groupOf))).toEqual(new Set(['ai_tasks']))
    // A row the backend adds later: its Think first and its output limit are never under Runs.
    expect(groupOf('think_first_site_visit')).toBe('ai_tasks')
    expect(groupOf('max_tokens_site_visit')).toBe('ai_tasks')
    expect(
      ['claude_model', 'claude_effort', 'claude_effort_research', 'model_deep'].map(groupOf),
    ).toEqual(['claude', 'claude', 'claude', 'claude'])
    expect(groupOf('model_prep')).toBe('prep')
    expect(groupOf('why_now_enabled')).toBe('why')
  })
})

describe.each([
  ['1440 px (a laptop)', asLaptop],
  ['390 px (a phone)', asPhone],
])('Admin, Settings, AI tasks at %s', (_, width) => {
  it("is a group of its own, and no other group lists a row's settings", async () => {
    width()
    fakeServer()
    const { user } = renderWithProviders(<AdminSettingsTab />)
    const groups = within(await screen.findByRole('radiogroup', { name: 'Settings group' }))
    // It shows once the page knows who is signed in.
    await waitFor(() => {
      expect(groups.getAllByRole('radio').map((radio) => radio.textContent)).toEqual([
        'Money',
        'Claude',
        'AI tasks',
        'Call prep',
      ])
    })
    // Not under Runs, where a setting nobody placed goes.
    for (const name of ['Money', 'Claude', 'Call prep']) {
      await user.click(groups.getByRole('radio', { name }))
      const list = screen.getByRole('list', { name })
      expect(list).not.toHaveTextContent(/: (model|effort|Think first|output limit)/)
    }
    // The shared settings a blank row follows stay, in words.
    await user.click(groups.getByRole('radio', { name: 'Claude' }))
    expect(screen.getByRole('combobox', { name: 'Main Claude model' })).toHaveTextContent(
      'Claude Opus 5.5',
    )
  })

  it('shows each row: what it does, its fields, its usual time and its failures', async () => {
    width()
    fakeServer()
    await openTasks()
    expect(screen.getByText(/^A change saves at once and applies from the next request\./))
    // Grouped by project, in the server's order.
    const names = (group: string) =>
      within(screen.getByRole('region', { name: group }))
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent)
    expect(names('Companies')).toEqual(['Deal review', 'Pre-read'])
    expect(names('Lead Finder')).toEqual(['Discovery', 'Why now'])

    const deal = within(row('Deal review'))
    expect(deal.getByText(SPECS[0]?.about ?? '')).toBeInTheDocument()
    expect(deal.getByRole('combobox', { name: 'Deal review: model' })).toHaveTextContent(
      'Claude Sonnet 5.5',
    )
    expect(deal.getByRole('combobox', { name: 'Deal review: effort' })).toHaveTextContent('Medium')
    expect(deal.getByRole('switch', { name: 'Deal review: Think first' })).toBeChecked()
    expect(deal.getByText('Follows the effort: 32,000')).toBeInTheDocument()
    expect(deal.queryByRole('button', { name: 'Reset Deal review' })).toBeNull()

    // The usual time and the failures, as the server sends them.
    const times = {
      'Deal review': ['Usual time: About 22 seconds', 'Failures, last 30 days: 2 of 140'],
      'Pre-read': ['Usual time: Not enough requests yet', 'Failures, last 30 days: 0 of 3'],
      Discovery: ['Usual time: About 1 minute 55 seconds', 'Failures, last 30 days: 5 of 40'],
      'Why now': ['Usual time: Not enough requests yet', 'Failures, last 30 days: No requests'],
    }
    for (const [name, lines] of Object.entries(times)) {
      for (const line of lines) expect(row(name), name).toHaveTextContent(line)
    }
  })

  it("changes only the row's own settings, and each row shows the server's answer", async () => {
    width()
    const { calls } = fakeServer()
    const { user } = await openTasks()

    await pick(user, 'Deal review: model', /^Claude Opus 5\.5/)
    await waitFor(() => {
      expect(patches(calls)).toEqual([{ model_deal_review: OPUS }])
    })
    const deal = within(row('Deal review'))
    expect(await deal.findByRole('button', { name: 'Reset Deal review' })).toBeInTheDocument()
    expect(deal.getByText('Changed')).toBeInTheDocument()
    expect(deal.getByRole('combobox', { name: 'Deal review: model' })).toHaveTextContent(
      'Claude Opus 5.5',
    )
    // Opus can't be asked not to think first.
    expect(deal.queryByRole('switch')).toBeNull()

    await pick(user, 'Discovery: effort', /^High/)
    await user.click(screen.getByRole('switch', { name: 'Pre-read: Think first' }))
    await user.click(within(row('Why now')).getByRole('button', { name: 'Set a limit' }))
    await user.type(screen.getByRole('textbox', { name: 'Why now: output limit' }), '40k{Enter}')
    await waitFor(() => {
      expect(patches(calls)).toHaveLength(4)
    })
    const sent = patches(calls) as Record<string, SettingValue>[]
    expect(sent).toEqual([
      { model_deal_review: OPUS },
      { claude_effort_discover: 'high' },
      { think_first_meeting_form: false },
      { max_tokens_why: 40_000 },
    ])
    // Each change names one setting, and it is that row's own.
    const rows = ['deal_review', 'discover', 'meeting_form', 'why']
    sent.forEach((values, index) => {
      const spec = SPECS.find((item) => item.key === rows[index])
      expect(Object.keys(values).every((key) => spec && ownKeys(spec).includes(key))).toBe(true)
    })

    const why = within(row('Why now'))
    expect(await why.findByRole('button', { name: 'Follow the effort' })).toBeInTheDocument()
    expect(why.getByRole('textbox', { name: 'Why now: output limit' })).toHaveValue('40,000')
    expect(
      within(row('Discovery')).getByRole('combobox', { name: 'Discovery: effort' }),
    ).toHaveTextContent('High')
    // A row nobody changed is as it was.
    expect(
      within(row('Pre-read')).getByRole('combobox', { name: 'Pre-read: model' }),
    ).toHaveTextContent('Claude Sonnet 5.5')

    // No change sends a request to Claude: only the settings and the AI tasks are asked.
    const asked = new Set(calls.map((call) => call.path))
    expect([...asked].sort()).toEqual([
      '/api/v1/ai/tasks',
      '/api/v1/auth/me',
      '/api/v1/companies/assistant/learned',
      '/api/v1/settings',
    ])
  })

  it('marks the default, and picking it again leaves the setting blank where it may be', async () => {
    width()
    const { calls, stored } = fakeServer({ model_deal_review: OPUS, model_meeting_form: OPUS })
    const { user } = await openTasks()
    await user.click(screen.getByRole('combobox', { name: 'Deal review: model' }))
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Claude Opus 5.5',
      'Claude Sonnet 5.5 Default',
      'Claude Haiku 5.5',
    ])
    await user.click(screen.getByRole('option', { name: /^Claude Sonnet 5\.5/ }))
    await waitFor(() => {
      expect(patches(calls)).toEqual([{ model_deal_review: null }])
    })
    // The pre-read's model is never blank: its default is sent, and the server drops it.
    await pick(user, 'Pre-read: model', /^Claude Sonnet 5\.5/)
    await waitFor(() => {
      expect(patches(calls)).toEqual([{ model_deal_review: null }, { model_meeting_form: SONNET }])
    })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Reset / })).toBeNull()
    })
    expect(stored).toEqual({})
  })

  it('shows Think first only for Sonnet 5.5, and off, it offers high effort or below', async () => {
    width()
    const { calls } = fakeServer({ effort_meeting_form: 'xhigh' })
    const { user } = await openTasks()
    // Discovery and Why now follow the main model, Claude Opus 5.5.
    expect(within(row('Discovery')).queryByRole('switch')).toBeNull()
    expect(within(row('Why now')).queryByRole('switch')).toBeNull()
    expect(
      within(row('Pre-read')).getByRole('switch', { name: 'Pre-read: Think first' }),
    ).toBeChecked()

    // Off at extra high: the server refuses, in plain words, and the switch stays on.
    await user.click(screen.getByRole('switch', { name: 'Pre-read: Think first' }))
    const refused = await within(row('Pre-read')).findByRole('alert')
    expect(refused).toHaveTextContent(
      'Not saved. Pre-read: Think first is off, so its effort can be low, medium or high. Turn Think first on, or pick one of those.',
    )
    const preRead = within(row('Pre-read'))
    await waitFor(() => {
      expect(preRead.getByRole('switch', { name: 'Pre-read: Think first' })).toBeChecked()
    })
    expect(preRead.getByRole('switch', { name: 'Pre-read: Think first' })).toHaveAttribute(
      'aria-invalid',
      'true',
    )

    // High first, then off: saved, and the effort offers high or below.
    await pick(user, 'Pre-read: effort', /^High/)
    await waitFor(() => {
      expect(preRead.queryByRole('alert')).toBeNull()
    })
    await user.click(preRead.getByRole('switch', { name: 'Pre-read: Think first' }))
    await waitFor(() => {
      expect(preRead.getByRole('switch', { name: 'Pre-read: Think first' })).not.toBeChecked()
    })
    expect(patches(calls)).toEqual([
      { think_first_meeting_form: false },
      { effort_meeting_form: 'high' },
      { think_first_meeting_form: false },
    ])
    await user.click(preRead.getByRole('combobox', { name: 'Pre-read: effort' }))
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Low',
      'Medium Default',
      'High',
    ])
  })

  it('shows Think first once a row moves to Sonnet 5.5', async () => {
    width()
    fakeServer()
    const { user } = await openTasks()
    expect(within(row('Discovery')).queryByRole('switch')).toBeNull()
    await pick(user, 'Discovery: model', /^Claude Sonnet 5\.5/)
    expect(
      await within(row('Discovery')).findByRole('switch', { name: 'Discovery: Think first' }),
    ).toBeChecked()
  })

  it('puts a row back to its defaults with Reset, and Undo brings it back', async () => {
    width()
    const { calls } = fakeServer({
      model_deal_review: OPUS,
      effort_deal_review: 'high',
      max_tokens_deal_review: 50_000,
    })
    const { user } = await openTasks()
    const deal = within(row('Deal review'))
    expect(deal.getByRole('combobox', { name: 'Deal review: model' })).toHaveTextContent(
      'Claude Opus 5.5',
    )
    expect(deal.getByRole('textbox', { name: 'Deal review: output limit' })).toHaveValue('50,000')

    await user.click(deal.getByRole('button', { name: 'Reset Deal review' }))
    await waitFor(() => {
      expect(deal.getByRole('combobox', { name: 'Deal review: model' })).toHaveTextContent(
        'Claude Sonnet 5.5',
      )
    })
    expect(calls.filter((call) => call.method === 'POST').map((call) => call.path)).toEqual([
      '/api/v1/ai/tasks/deal_review/reset',
    ])
    expect(deal.getByRole('combobox', { name: 'Deal review: effort' })).toHaveTextContent('Medium')
    expect(deal.getByText('Follows the effort: 32,000')).toBeInTheDocument()
    expect(deal.queryByRole('button', { name: 'Reset Deal review' })).toBeNull()
    expect(deal.queryByText('Changed')).toBeNull()
    // The button went, so the focus moved to the row's first field.
    expect(deal.getByRole('combobox', { name: 'Deal review: model' })).toHaveFocus()
    // Other rows kept theirs: Reset is for one row only.
    expect(patches(calls)).toEqual([])

    const toastText = await screen.findByText('Deal review is back to its defaults.')
    const toastBox = toastText.closest('[data-sonner-toast]')
    if (!(toastBox instanceof HTMLElement)) throw new Error('No toast')
    await user.click(within(toastBox).getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(patches(calls)).toEqual([
        {
          model_deal_review: OPUS,
          effort_deal_review: 'high',
          think_first_deal_review: true,
          max_tokens_deal_review: 50_000,
        },
      ])
    })
    expect(await screen.findByText('Undone. Deal review is back as it was.')).toBeInTheDocument()
    expect(deal.getByRole('combobox', { name: 'Deal review: model' })).toHaveTextContent(
      'Claude Opus 5.5',
    )
  })

  it('undoes one change from its toast', async () => {
    width()
    const { calls } = fakeServer()
    const { user } = await openTasks()
    await pick(user, 'Deal review: model', /^Claude Haiku 5\.5/)
    const toastText = await screen.findByText('Deal review: model saved.')
    const toastBox = toastText.closest('[data-sonner-toast]')
    if (!(toastBox instanceof HTMLElement)) throw new Error('No toast')
    await user.click(within(toastBox).getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(patches(calls)).toEqual([{ model_deal_review: HAIKU }, { model_deal_review: null }])
    })
    await waitFor(() => {
      expect(
        within(row('Deal review')).getByRole('combobox', { name: 'Deal review: model' }),
      ).toHaveTextContent('Claude Sonnet 5.5')
    })
  })

  it('sets an output limit typed any way, refuses one it cannot use, and follows the effort again', async () => {
    width()
    const { calls } = fakeServer()
    const { user } = await openTasks()
    const why = within(row('Why now'))
    expect(why.getByText('Follows the effort: 32,000')).toBeInTheDocument()

    // Esc closes the field and sends nothing.
    await user.click(why.getByRole('button', { name: 'Set a limit' }))
    await user.type(why.getByRole('textbox', { name: 'Why now: output limit' }), '9{Escape}')
    expect(why.queryByRole('textbox')).toBeNull()
    expect(why.getByRole('button', { name: 'Set a limit' })).toHaveFocus()

    await user.click(why.getByRole('button', { name: 'Set a limit' }))
    const field = why.getByRole('textbox', { name: 'Why now: output limit' })
    expect(field).toHaveFocus()
    await user.type(field, '500k{Enter}')
    expect(why.getByRole('alert')).toHaveTextContent(
      'Not saved. The output limit is a number from 1,000 to 128,000.',
    )
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(patches(calls)).toEqual([])

    await user.clear(field)
    await user.type(field, '40,000{Enter}')
    await waitFor(() => {
      expect(patches(calls)).toEqual([{ max_tokens_why: 40_000 }])
    })
    expect(why.queryByRole('alert')).toBeNull()
    expect(await why.findByRole('button', { name: 'Follow the effort' })).toBeInTheDocument()
    expect(why.getByRole('textbox', { name: 'Why now: output limit' })).toHaveValue('40,000')

    await user.click(why.getByRole('button', { name: 'Follow the effort' }))
    await waitFor(() => {
      expect(why.getByText('Follows the effort: 32,000')).toBeInTheDocument()
    })
    expect(patches(calls)).toEqual([{ max_tokens_why: 40_000 }, { max_tokens_why: null }])
    expect(why.getByRole('button', { name: 'Set a limit' })).toHaveFocus()
  })

  it("finds a new row's settings from the rows, so none is left under Runs", async () => {
    width()
    fakeServer({}, { specs: [...SPECS, SITE_VISIT] })
    const { user } = renderWithProviders(<AdminSettingsTab />)
    await user.click(await screen.findByRole('radio', { name: 'AI tasks' }))
    expect(await screen.findByRole('heading', { level: 3, name: 'Site visit' })).toBeInTheDocument()
    const groups = within(screen.getByRole('radiogroup', { name: 'Settings group' }))
    expect(groups.queryByRole('radio', { name: 'Runs' })).toBeNull()
  })

  it("says so when the AI tasks can't be loaded", async () => {
    width()
    fakeServer({}, { failTasks: true })
    await renderWithProviders(<AdminSettingsTab />).user.click(
      await screen.findByRole('radio', { name: 'AI tasks' }),
    )
    expect(await screen.findByText("The AI tasks couldn't be loaded.")).toBeInTheDocument()
  })

  it("is the Platform admin's alone: an Admin neither sees it nor asks for it", async () => {
    width()
    const { calls } = fakeServer({}, { role: 'admin' })
    const { user, queryClient } = renderWithProviders(<AdminSettingsTab />)
    const groups = within(await screen.findByRole('radiogroup', { name: 'Settings group' }))
    // Once the page knows who is signed in: an Admin, not the Platform admin.
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.auth.me())).toMatchObject({
        state: 'signed_in',
        user: { role: 'admin' },
      })
    })
    expect(groups.getAllByRole('radio').map((radio) => radio.textContent)).toEqual([
      'Money',
      'Claude',
      'Call prep',
    ])
    for (const name of ['Money', 'Claude', 'Call prep']) {
      await user.click(groups.getByRole('radio', { name }))
      expect(screen.getByRole('list', { name })).not.toHaveTextContent(
        /: (model|effort|Think first|output limit)/,
      )
    }
    expect(screen.queryByText('Deal review')).toBeNull()
    expect(calls.some((call) => call.path.startsWith('/api/v1/ai/tasks'))).toBe(false)
  })
})
