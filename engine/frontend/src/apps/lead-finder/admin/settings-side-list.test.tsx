/**
 * PLAN-V37 T3-2 (choices 18 and 19): Settings' side list. Every group in one place, the names the
 * mic learned and the values set on the server as its last two entries, the open group in the
 * address, a dot for a change not saved, and one "Settings group" list under 1024px.
 * `scripts/admin-tabs.js` checks the same in a browser: the list in view, and sticky.
 *
 * T3-3, the review's fixes: the Save row names the groups with a change, a refused value's group
 * is a new step in the history, and a pick in the side list puts the focus on the group's title.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { useLocation, useNavigate } from 'react-router'
import { describe, expect, it } from 'vitest'
import { SAMPLE_USER, signedIn } from '@/test/fake-auth'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import AdminSettingsTab from './settings'
import { changesWords, GROUPS } from './settings-groups'

/** One made-up setting in every group, Runs with two, and two values set on the server. */
const KEYS: Record<string, string> = {
  money: 'run_cap_usd',
  claude: 'claude_people_concurrency',
  ai_tasks: 'max_tokens_deal_review',
  ai_helpers: 'ai_weekly_report_cap_usd',
  runs: 'run_max_companies',
  why: 'why_now_enabled',
  prep: 'prep_max_searches',
  research: 'research_reuse_days',
  sources: 'source_pages_per_day',
  notes: 'today_quiet_days',
  deals: 'deal_review_reuse_days',
  strategy_meeting: 'strategy_meeting_quiet_weeks',
  dashboards: 'bd_target_calls',
  calendar: 'calendar_travel_minutes',
  ops: 'ops_won_deal_days',
  finance: 'claims_days_to_repay_target',
}

function field(key: string, label: string, changes: Record<string, unknown> = {}) {
  return {
    key,
    label,
    description: `${label} for the test. A second sentence.`,
    type: 'int',
    min: 0,
    max: 100,
    choices: null,
    default: 5,
    value: 5,
    overridden: false,
    editable: true,
    nullable: false,
    ...changes,
  }
}

const FIELDS = [
  ...Object.entries(KEYS).map(([group, key]) => field(key, `Sample ${group} setting`)),
  field('discovery_max_sweeps', 'Sample runs sweeps'),
  field('server_only_one', 'Sample server value one', { editable: false }),
  field('server_only_two', 'Sample server value two', { editable: false }),
]

const WORDS = [
  ...GROUPS.map((group) => group.label),
  'Names the mic learned',
  'Set on the server (2)',
]

const REFUSED = 'Must be 100 or less.'

/** A Platform admin's fake server: every group, and a Save that refuses Runs' value. */
function server(): Call[] {
  return mockApi({
    '/api/v1/auth/me': () => signedIn({ ...SAMPLE_USER, role: 'platform_admin' }),
    '/api/v1/ai/tasks': { days: 30, tasks: [] },
    '/api/v1/companies/assistant/learned': { items: [], total: 0 },
    '/api/v1/settings': (call: Call) =>
      call.method === 'PATCH'
        ? Response.json(
            {
              title: "The settings aren't valid",
              status: 422,
              errors: [{ field: 'body.values.run_max_companies', message: REFUSED }],
            },
            { status: 422 },
          )
        : Response.json({ daily_left_usd: '48.50', fields: FIELDS }),
  })
}

/** The address, and Back, as a person sees and uses them. */
function Address() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <output aria-label="Address">{`${location.pathname}${location.search}`}</output>
      <button
        type="button"
        onClick={() => {
          void navigate(-1)
        }}
      >
        Back
      </button>
    </>
  )
}

function renderSettings(route = '/admin/settings') {
  return renderWithProviders(
    <>
      <AdminSettingsTab />
      <Address />
    </>,
    { route },
  )
}

function sideList(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Settings groups' })
}

function address(): string {
  return screen.getByRole('status', { name: 'Address' }).textContent ?? ''
}

describe.each([1440, 1280])('Settings at %i px', (width) => {
  it('lists all 16 groups, then the names the mic learned and the server’s values', async () => {
    asWidth(width)
    server()
    renderSettings()
    await screen.findByRole('list', { name: 'Money' })
    await waitFor(() => {
      expect(within(sideList()).getAllByRole('link')).toHaveLength(18)
    })
    const links = within(sideList()).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(WORDS)
    expect(GROUPS).toHaveLength(16)
    // The open group is marked, the first to start, and its name heads the card.
    expect(within(sideList()).getByRole('link', { current: 'page' })).toHaveTextContent('Money')
    expect(screen.getByText('Applies from the next run.', { exact: false })).toBeInTheDocument()
    // Nothing waits below the card: no learned names and no server values until opened.
    expect(screen.queryByText('No learned names yet.')).toBeNull()
    expect(screen.queryByText('Sample server value one')).toBeNull()
    // No list to pick from: that is for narrower screens.
    expect(screen.queryByRole('combobox', { name: 'Settings group' })).toBeNull()
  })

  it('keeps the list in view while a long group scrolls', async () => {
    asWidth(width)
    server()
    renderSettings('/admin/settings?group=runs')
    await screen.findByRole('list', { name: 'Runs' })
    // Sticky under the top bar (56px) with 16px to spare, and it scrolls inside itself if it is
    // ever taller than the screen. The browser check measures it.
    expect(sideList()).toHaveClass('sticky', 'top-18', 'self-start', 'overflow-y-auto')
  })

  it('opens a group from the address, and Back returns to the one before', async () => {
    asWidth(width)
    server()
    const { user } = renderSettings('/admin/settings?group=calendar')
    expect(await screen.findByRole('list', { name: 'Calendar' })).toHaveTextContent(
      'Sample calendar setting',
    )
    expect(within(sideList()).getByRole('link', { current: 'page' })).toHaveTextContent('Calendar')

    await user.click(within(sideList()).getByRole('link', { name: 'Deals' }))
    expect(await screen.findByRole('list', { name: 'Deals' })).toBeInTheDocument()
    expect(address()).toBe('/admin/settings?group=deals')

    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('list', { name: 'Calendar' })).toBeInTheDocument()
    expect(address()).toBe('/admin/settings?group=calendar')
  })

  it('opens the first group for an address it doesn’t know', async () => {
    asWidth(width)
    server()
    renderSettings('/admin/settings?group=nowhere')
    expect(await screen.findByRole('list', { name: 'Money' })).toBeInTheDocument()
  })

  it('shows a dot on a group with a change not saved, until it is saved or discarded', async () => {
    asWidth(width)
    server()
    const { user } = renderSettings('/admin/settings?group=runs')
    const input = await screen.findByLabelText('Sample runs setting')
    await user.clear(input)
    await user.type(input, '7')
    await user.click(within(sideList()).getByRole('link', { name: 'Deals' }))
    await screen.findByRole('list', { name: 'Deals' })

    const runs = within(sideList()).getByRole('link', { name: 'Runs, changes not saved' })
    expect(runs.querySelector('[data-slot=unsaved-dot]')).not.toBeNull()
    expect(within(sideList()).getByRole('link', { name: 'Deals' })).toBeInTheDocument()
    expect(sideList().querySelectorAll('[data-slot=unsaved-dot]')).toHaveLength(1)
    // Save waits for them, on any group, and says where they are.
    expect(screen.getByText('1 change in Runs, saved together.')).toBeInTheDocument()
    const deals = screen.getByLabelText('Sample deals setting')
    await user.clear(deals)
    await user.type(deals, '8')
    expect(screen.getByText('2 changes in Runs and Deals, saved together.')).toBeInTheDocument()
    expect(sideList().querySelectorAll('[data-slot=unsaved-dot]')).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(sideList().querySelectorAll('[data-slot=unsaved-dot]')).toHaveLength(0)
  })

  it('opens the group of a refused value by itself, with the server’s words', async () => {
    asWidth(width)
    const calls = server()
    const { user } = renderSettings('/admin/settings?group=runs')
    const input = await screen.findByLabelText('Sample runs setting')
    await user.clear(input)
    await user.type(input, '700')
    await user.click(within(sideList()).getByRole('link', { name: 'Money' }))
    await screen.findByRole('list', { name: 'Money' })

    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const runs = await screen.findByRole('list', { name: 'Runs' })
    expect(within(runs).getByText(REFUSED)).toBeInTheDocument()
    expect(within(runs).getByLabelText('Sample runs setting')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    expect(address()).toBe('/admin/settings?group=runs')
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      values: { run_max_companies: 700 },
    })
    // Not a pick: the focus stays where it was.
    expect(screen.getByRole('heading', { level: 2, name: 'Runs' })).not.toHaveFocus()
    // A new step in the history: Back returns to Money, where Save was pressed.
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('list', { name: 'Money' })).toBeInTheDocument()
    expect(address()).toBe('/admin/settings?group=money')
  })

  it('puts the focus on the group’s title after a pick, so the next Tab is in the group', async () => {
    asWidth(width)
    server()
    const { user } = renderSettings('/admin/settings?group=calendar')
    await screen.findByRole('list', { name: 'Calendar' })
    // Opening the page leaves the focus alone.
    expect(screen.getByRole('heading', { level: 2, name: 'Calendar' })).not.toHaveFocus()

    await user.click(within(sideList()).getByRole('link', { name: 'Deals' }))
    await screen.findByRole('list', { name: 'Deals' })
    expect(screen.getByRole('heading', { level: 2, name: 'Deals' })).toHaveFocus()
    // Then "Show the details", then the group's first field.
    await user.tab()
    expect(screen.getByRole('button', { name: 'Show the details' })).toHaveFocus()
    await user.tab()
    expect(screen.getByLabelText('Sample deals setting')).toHaveFocus()

    // The open group again: its title takes the focus too.
    await user.click(within(sideList()).getByRole('link', { name: 'Deals' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Deals' })).toHaveFocus()

    // Back isn't a pick: the focus stays on Back.
    const back = screen.getByRole('button', { name: 'Back' })
    await user.click(back)
    await screen.findByRole('list', { name: 'Calendar' })
    expect(back).toHaveFocus()
  })

  it('picks by keyboard alone: Enter on an entry, then Tab into the group', async () => {
    asWidth(width)
    server()
    const { user } = renderSettings()
    await screen.findByRole('list', { name: 'Money' })
    within(sideList()).getByRole('link', { name: 'Research' }).focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('list', { name: 'Research' })
    expect(screen.getByRole('heading', { level: 2, name: 'Research' })).toHaveFocus()
  })

  it('opens the names the mic learned and the server’s values in the card, in a group’s place', async () => {
    asWidth(width)
    server()
    const { user } = renderSettings()
    await screen.findByRole('list', { name: 'Money' })

    await user.click(await within(sideList()).findByRole('link', { name: 'Names the mic learned' }))
    expect(await screen.findByText('No learned names yet.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Money' })).toBeNull()
    expect(
      screen.getByText('Each is a name the mic misheard, and the company a rep picked for it.', {
        exact: false,
      }),
    ).toBeInTheDocument()
    // No Save, and no details to show, where nothing waits.
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Show the details' })).toBeNull()
    expect(address()).toBe('/admin/settings?group=learned')

    await user.click(within(sideList()).getByRole('link', { name: 'Set on the server (2)' }))
    expect(screen.getByText('Sample server value one')).toBeInTheDocument()
    expect(screen.queryByLabelText('Sample server value one')).toBeNull()
    expect(
      screen.getByText("These change only in the server's own settings, then a restart."),
    ).toBeInTheDocument()
    expect(address()).toBe('/admin/settings?group=server')
  })
})

describe('the Save row’s words (PLAN-V37 T3-3)', () => {
  it('name each group with a change, in the list’s order', () => {
    expect(changesWords(1, ['Runs'])).toBe('1 change in Runs, saved together.')
    expect(changesWords(3, ['Money', 'Runs'])).toBe('3 changes in Money and Runs, saved together.')
    expect(changesWords(4, ['Money', 'Runs', 'Deals'])).toBe(
      '4 changes in Money, Runs and Deals, saved together.',
    )
    expect(changesWords(2, [])).toBe('2 changes, saved together.')
  })
})

describe('Settings on a phone (390 px)', () => {
  it('has one "Settings group" list at the top of the card, with every entry', async () => {
    asWidth(390)
    const calls = server()
    const { user } = renderSettings()
    await screen.findByRole('list', { name: 'Money' })
    // AI tasks is the Platform admin's: it shows once who is signed in is known.
    await waitFor(() => {
      expect(calls.some((call) => call.path === '/api/v1/ai/tasks')).toBe(true)
    })
    expect(screen.queryByRole('navigation', { name: 'Settings groups' })).toBeNull()
    const pick = await screen.findByRole('combobox', { name: 'Settings group' })
    expect(pick).toHaveTextContent('Money')
    // The list names the group on screen; its title is there for a screen reader.
    expect(screen.getByRole('heading', { level: 2, name: 'Money' })).toHaveClass('sr-only')
    // At the top of the card: before the group's rows.
    expect(
      pick.compareDocumentPosition(screen.getByRole('list', { name: 'Money' })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    await user.click(pick)
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(WORDS)
    await user.click(screen.getByRole('option', { name: 'Calendar' }))
    expect(await screen.findByRole('list', { name: 'Calendar' })).toBeInTheDocument()
    expect(address()).toBe('/admin/settings?group=calendar')
  })

  it('marks a group with a change not saved in the list too', async () => {
    asWidth(390)
    server()
    const { user } = renderSettings('/admin/settings?group=runs')
    const input = await screen.findByLabelText('Sample runs setting')
    await user.clear(input)
    await user.type(input, '7')
    await user.click(screen.getByRole('combobox', { name: 'Settings group' }))
    expect(screen.getByRole('option', { name: 'Runs, changes not saved' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Deals' })).toBeInTheDocument()
  })
})
