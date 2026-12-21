/**
 * Key projects' grid (PLAN-V38 T2-2, choices 14 to 18 and 36 to 39; PLAN-V40 T6-1, choices 38 and
 * 40): the header with Export to Excel after Sync and "Up to date…" under the subtitle, the tiles,
 * Talk about these first, the two tabs with Everyone or Mine, the search and "Add to Key projects"
 * beside it, the sections, the filter line, and the page's last lines. Every state: the first
 * visit, no meeting yet, AI off, no HubSpot user, HubSpot down, a failed read, a Viewer and a Join
 * tick alone. And the whole page by keyboard alone, at a phone's, a tablet's and a laptop's width.
 * The panel and the pop-ups are `panel.test.tsx`'s and `pop-ups.test.tsx`'s. Made-up names only.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { Feature } from '@/auth/can'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { formatTime, melbourneDate } from '@/lib/format'
import { MEETING_PATH, STRATEGY_MEETING_PATH } from '../names'
import { NOW_PATH, strategyNow, strategyPerson as person } from '../now-fixtures'
import { ALEX, emptyList, keyProjects, LIST_TODAY, longList, projectId } from './fixtures'
import KeyProjectsPage from './index'
import { allProjects } from './model'
import { asked, changes, LIST_PATH, problem, serveProjects, type ServeOptions } from './test-server'

const RUN: Feature = 'strategy_meeting.run'
const JOIN: Feature = 'strategy_meeting.join'
const COMPANIES: Feature = 'companies.companies'

/** The meeting screen, as far as these tests go: the state it was opened with. */
function MeetingProbe() {
  const state: unknown = useLocation().state
  return <p data-testid="meeting-probe">{JSON.stringify(state)}</p>
}

/** The address the page is at. */
function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

interface ShowOptions extends ServeOptions {
  signIn?: SignIn
  width?: number
  route?: string
}

/** Key projects at this width, for this person, on a fake server. */
function show({
  signIn = person('staff', [RUN, COMPANIES]),
  width = 1440,
  route = STRATEGY_MEETING_PATH,
  ...options
}: ShowOptions = {}) {
  asWidth(width)
  const server = serveProjects(signIn, options)
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path={STRATEGY_MEETING_PATH} element={<KeyProjectsPage />} />
        <Route path={MEETING_PATH} element={<MeetingProbe />} />
      </Routes>
      <Where />
    </>,
    { queryClient: server.queryClient, route },
  )
  return { ...view, calls: server.calls, list: server.list }
}

/** The list, once it shows. */
async function theList(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Key projects by group' })
}

function tile(name: string | RegExp): HTMLElement {
  return screen.getByRole('region', { name })
}

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name })
}

/** A section's fold button: its name, count and total. */
function fold(name: string): HTMLElement {
  return within(section(name)).getByRole('button', { name: new RegExp(`^${name}`) })
}

/** The companies a section lists, in order. */
function companies(name: string): string[] {
  return [
    ...section(name).querySelectorAll('[data-row-id] [data-part="project"] button:first-child'),
  ].map((button) => button.textContent)
}

function filterLine(): HTMLElement | null {
  return document.querySelector('[data-slot="filter-line"]')
}

function where(): string {
  return screen.getByTestId('where').textContent
}

/** Tab, and only Tab, until `target` has the focus. */
async function tabTo(user: UserEvent, target: HTMLElement, most = 120): Promise<void> {
  for (let step = 0; step < most && document.activeElement !== target; step += 1) {
    await user.tab()
  }
  expect(document.activeElement).toBe(target)
}

// A toast from one test would stay in the next one's way.
afterEach(() => {
  toast.dismiss()
})

const NOW_SECTION = 'To handover/strategy this quarter'
const NEXT_SECTION = 'To handover/strategy next quarter'
const FOCUS_SECTION = 'Focus follow-up projects'

describe('the header', () => {
  it('says how fresh the list is, from the last copy from HubSpot', async () => {
    const copied = new Date(Date.now() - 3_600_000).toISOString()
    show({ list: keyProjects({ change: { copied_at: copied, today: melbourneDate(copied) } }) })
    await theList()
    expect(document.querySelector('[data-slot="up-to-date"]')).toHaveTextContent(
      `Up to date: today, ${formatTime(copied)}`,
    )
    expect(document.querySelector('[data-slot="up-to-date"] svg')).toBeNull()
    expect(document.querySelector('[data-slot="hubspot-down"]')).toBeNull()
  })

  // PLAN-V40 T6-1 "Done when": "Up to date…" under the subtitle.
  it('puts "Up to date…" under the subtitle, before the meeting, and out of the buttons', async () => {
    show()
    await theList()
    const header = document.querySelector<HTMLElement>('[data-slot="page-header"]')
    const upToDate = header?.querySelector<HTMLElement>('[data-slot="up-to-date"]')
    expect(upToDate).toHaveTextContent(/^Up to date: /)
    const subtitle = within(header as HTMLElement).getByText(
      "What's on the list, and what needs talking about?",
    )
    const meeting = within(header as HTMLElement).getByText(/^For the strategy meeting on /)
    const after = Node.DOCUMENT_POSITION_FOLLOWING
    expect(subtitle.compareDocumentPosition(upToDate as HTMLElement) & after).toBeTruthy()
    expect((upToDate as HTMLElement).compareDocumentPosition(meeting) & after).toBeTruthy()
    // In the title's own column, with the subtitle: not among the header's buttons.
    expect(subtitle.parentElement?.contains(upToDate as HTMLElement)).toBe(true)
    const sync = screen.getByRole('button', { name: 'Sync with HubSpot' })
    expect(sync.parentElement?.contains(upToDate as HTMLElement)).toBe(false)
  })

  // PLAN-V40 T6-1 "Done when": "Export to Excel" in the header for either tick.
  it('has Export to Excel in the header, right after Sync with HubSpot and before Start meeting', async () => {
    show()
    const list = await theList()
    const header = document.querySelector<HTMLElement>('[data-slot="page-header"]') as HTMLElement
    const names = [...header.querySelectorAll('button, a')].map(
      (one) => one.getAttribute('aria-label') ?? one.textContent,
    )
    expect(names).toEqual([
      'Sync with HubSpot',
      'Export to Excel',
      'Meeting settings',
      'Start meeting',
    ])
    // It left the list, which has no foot any more.
    expect(within(list).queryByRole('button', { name: 'Export to Excel' })).toBeNull()
    // Start meeting is still the page's one Navy button.
    expect(within(header).getByRole('button', { name: 'Export to Excel' })).toHaveAttribute(
      'data-variant',
      'outline',
    )
  })

  it('has no Export on the first visit: an empty list has nothing to export', async () => {
    show({ list: emptyList() })
    expect(await screen.findByText('No key projects yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Export to Excel' })).toBeNull()
  })

  it('names the meeting, with Sync, Meeting settings and Start meeting for the Run tick', async () => {
    const { user } = show()
    await theList()
    expect(
      screen.getByText(
        'For the strategy meeting on Tue 22 Dec, 9:00 am · 18 projects, filled from HubSpot',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sync with HubSpot' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Meeting settings' })).toBeInTheDocument()

    // Start meeting: the meeting screen, told to start one.
    const start = screen.getByRole('link', { name: 'Start meeting' })
    expect(start).toHaveAttribute('href', MEETING_PATH)
    await user.click(start)
    expect(await screen.findByTestId('meeting-probe')).toHaveTextContent('{"start":true}')
  })

  it('gives a Join tick alone and a Viewer no Meeting settings, no Start meeting and no Add', async () => {
    for (const signIn of [person('staff', [JOIN]), person('viewer', [JOIN, RUN, COMPANIES])]) {
      const { unmount, calls } = show({ signIn })
      const list = await theList()
      expect(screen.queryByRole('button', { name: 'Meeting settings' })).toBeNull()
      expect(screen.queryByRole('link', { name: 'Start meeting' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Add to Key projects' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Sync with HubSpot' })).toBeNull()
      // Each reads, and exports, from the header.
      const header = document.querySelector<HTMLElement>('[data-slot="page-header"]')
      expect(
        within(header as HTMLElement).getByRole('button', { name: 'Export to Excel' }),
      ).toBeInTheDocument()
      expect(within(list).queryByRole('button', { name: 'Export to Excel' })).toBeNull()
      expect(companies(NOW_SECTION)).toContain('Northwind Traders')
      expect(changes(calls)).toEqual([])
      unmount()
    }
  })
})

describe('the tiles', () => {
  it('shows Now, This quarter and Changed since the last meeting, in that order, with no gap', async () => {
    show()
    await theList()
    expect(
      [...document.querySelectorAll('[data-tile]')].map((one) => one.getAttribute('data-tile')),
    ).toEqual(['now', 'this-quarter', 'changed'])
    expect(document.querySelectorAll('[data-slot="tile-row"] > *')).toHaveLength(3)

    const quarter = tile('This quarter, BD and CR')
    expect(within(quarter).getByText('A$15.6M')).toBeInTheDocument()
    expect(within(quarter).getByText('9 projects, 1 with no value')).toBeInTheDocument()
    expect(within(quarter).getByText('+A$2.62M since 15 Dec')).toBeInTheDocument()

    const changed = tile('Changed since 15 Dec')
    expect(within(changed).getByText('6 projects')).toBeInTheDocument()
    expect(
      within(changed).getByText(
        '2 new, 1 value up, 1 value down, 1 date moved and 1 moved section.',
      ),
    ).toBeInTheDocument()
    expect(within(changed).getByRole('button', { name: 'Show only these' })).toBeInTheDocument()

    expect(tile('Your updates for tomorrow')).toBeInTheDocument()
  })

  it('says "No meeting yet" before the first meeting, with no change and no button', async () => {
    const list = keyProjects()
    show({
      list: {
        ...list,
        changes: null,
        this_quarter: { ...list.this_quarter, change_cents: null },
      },
    })
    await theList()
    const changed = tile('Changed since the last meeting')
    expect(within(changed).getByText('No meeting yet')).toBeInTheDocument()
    expect(
      within(changed).getByText('What changed shows after the first meeting.'),
    ).toBeInTheDocument()
    expect(within(changed).queryByRole('button')).toBeNull()
    expect(within(tile('This quarter, BD and CR')).queryByText(/since/)).toBeNull()
  })

  it('says "No changes" when nothing changed since the last meeting', async () => {
    const list = keyProjects()
    show({
      list: {
        ...list,
        changes: list.changes ? { ...list.changes, projects: 0, words: 'Nothing changed.' } : null,
        this_quarter: { ...list.this_quarter, change_cents: 0 },
      },
    })
    await theList()
    const changed = tile('Changed since 15 Dec')
    expect(within(changed).getByText('No changes')).toBeInTheDocument()
    expect(within(changed).queryByRole('button')).toBeNull()
    expect(
      within(tile('This quarter, BD and CR')).getByText('No change since 15 Dec'),
    ).toBeInTheDocument()
  })

  it("gives the Run tick Start meeting on the meeting's day, on the Now tile too", async () => {
    const { user } = show({ now: strategyNow({ phase: 'day', can_run: true }) })
    await theList()
    const now = tile(/^Strategy meeting/)
    const start = within(now).getByRole('link', { name: 'Start meeting' })
    expect(start).toHaveAttribute('href', MEETING_PATH)
    await user.click(start)
    expect(await screen.findByTestId('meeting-probe')).toHaveTextContent('{"start":true}')
  })

  it("never gives a Join tick Start meeting on the meeting's day", async () => {
    show({
      signIn: person('staff', [JOIN]),
      now: strategyNow({ phase: 'day', can_run: false }),
    })
    await theList()
    expect(
      within(tile(/^Strategy meeting/)).queryByRole('link', { name: 'Start meeting' }),
    ).toBeNull()
  })
})

describe('Talk about these first', () => {
  it("shows up to 4 cards, with code's reasons and AI's question, marked once", async () => {
    show()
    await theList()
    const talk = screen.getByRole('region', { name: 'Talk about these first' })
    // Each card's name is its way into the panel (PLAN-V40 choice 45); `cards.test.tsx` has
    // the cards' buttons.
    expect(
      within(talk)
        .getAllByRole('button')
        .map((name) => name.textContent),
    ).toEqual(['Northwind Traders', 'Acme Software', 'Contoso Media', 'Northwind Freight'])
    const cards = [...talk.querySelectorAll<HTMLElement>('[data-slot="talk-card"]')]
    expect(cards).toHaveLength(4)
    expect(cards[0]).toHaveTextContent('Strategy date moved 2 times.')
    expect(cards[0]).toHaveTextContent('Ask Jo: Has the board signed off the budget?')
    expect(cards[1]).toHaveTextContent('Its next action is 10 days late.')
    expect(cards[2]).not.toHaveTextContent('Ask')
    // AI's mark, once, by the heading.
    expect(talk.querySelectorAll('[data-slot="ai-made"]')).toHaveLength(1)
  })

  it("keeps code's reasons with AI off, and nothing says AI", async () => {
    const list = keyProjects()
    show({
      list: { ...list, cards: list.cards.map((card) => ({ ...card, question: null, ask: null })) },
    })
    await theList()
    const talk = screen.getByRole('region', { name: 'Talk about these first' })
    expect(within(talk).getAllByRole('button')).toHaveLength(4)
    expect(within(talk).getByText('Strategy date moved 2 times.')).toBeInTheDocument()
    expect(talk.querySelector('[data-slot="ai-made"]')).toBeNull()
    expect(talk).not.toHaveTextContent('Ask Jo')
  })

  it('says so in one line when nothing needs a decision first', async () => {
    show({ list: { ...keyProjects(), cards: [] } })
    await theList()
    const talk = screen.getByRole('region', { name: 'Talk about these first' })
    expect(within(talk).getByText('Nothing needs a decision first this week.')).toBeInTheDocument()
    expect(within(talk).queryByRole('button')).toBeNull()
  })
})

describe('the list', () => {
  it("shows each group's tab with its total and count, and each section's, the Focus one folded", async () => {
    const { user } = show()
    const list = await theList()
    const tabs = within(list).getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      expect.stringMatching(/^Business developmentA\$25\.5M.*·14 projects$/),
      expect.stringMatching(/^Client relationsA\$7\.3M.*·4 projects$/),
    ])
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')

    expect(fold(NOW_SECTION)).toHaveAccessibleName(`${NOW_SECTION} 7 projects A$11.7M`)
    expect(fold(NEXT_SECTION)).toHaveAccessibleName(`${NEXT_SECTION} 4 projects A$7M`)
    expect(companies(NOW_SECTION)).toEqual([
      'Northwind Traders',
      'Sample Legal',
      'Acme Software',
      'Contoso Freight',
      'Fabrikam Health',
      'Sample Energy',
      'Northwind Partners',
    ])
    // Focus follow-up starts folded: its count and total, no rows.
    expect(fold(FOCUS_SECTION)).toHaveAttribute('aria-expanded', 'false')
    expect(fold(FOCUS_SECTION)).toHaveAccessibleName(`${FOCUS_SECTION} 3 projects A$6.8M`)
    expect(companies(FOCUS_SECTION)).toEqual([])
    await user.click(fold(FOCUS_SECTION))
    expect(fold(FOCUS_SECTION)).toHaveAttribute('aria-expanded', 'true')
    expect(companies(FOCUS_SECTION)).toEqual(['Northwind Group', 'Sample Retail', 'Acme Health'])
    // And folds again.
    await user.click(fold(NOW_SECTION))
    expect(companies(NOW_SECTION)).toEqual([])

    // Client relations, kept in the address.
    await user.click(tabs[1])
    expect(where()).toBe('/strategy-meeting?tab=cr')
    expect(companies('To contract this quarter')).toEqual(['Contoso Media', 'Sample Studio'])
    expect(companies('To contract next quarter')).toEqual(['Northwind Freight', 'Fabrikam Systems'])
  })

  it('filters to Mine, says what it hides, and counts and adds up only what shows', async () => {
    const { user } = show()
    const list = await theList()
    expect(filterLine()).toBeNull()
    await user.click(within(list).getByRole('radio', { name: 'Mine' }))

    expect(filterLine()).toHaveTextContent('Showing 5 of 18 projects. The totals count only these.')
    expect(filterLine()).toHaveAttribute('role', 'status')
    const [bd, cr] = within(list).getAllByRole('tab')
    expect(bd).toHaveTextContent(/A\$13\.8M.*4 of 14 shown/)
    expect(cr).toHaveTextContent(/A\$1\.3M.*1 of 4 shown/)
    expect(fold(NOW_SECTION)).toHaveAccessibleName(`${NOW_SECTION} 2 of 7 shown A$5.7M`)
    expect(companies(NOW_SECTION)).toEqual(['Northwind Traders', 'Contoso Freight'])
    // A filter opens the folded section: what matches never hides.
    expect(fold(FOCUS_SECTION)).toHaveAttribute('aria-expanded', 'true')
    expect(companies(FOCUS_SECTION)).toEqual(['Northwind Group'])

    // A section where nothing matches says so.
    await user.click(cr)
    expect(
      within(section('To contract next quarter')).getByText(
        'No projects here match what you picked.',
      ),
    ).toBeInTheDocument()

    await user.click(within(filterLine() as HTMLElement).getByRole('button', { name: 'Show all' }))
    expect(filterLine()).toBeNull()
    expect(within(list).getByRole('radio', { name: 'Everyone' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(companies('To contract next quarter')).toEqual(['Northwind Freight', 'Fabrikam Systems'])
    // The focus goes on to the search, not to the page's top.
    expect(screen.getByRole('searchbox', { name: 'Search key projects' })).toHaveFocus()
  })

  it('searches projects, places and people after a pause, whatever the case', async () => {
    const { user } = show()
    const list = await theList()
    const search = within(list).getByRole('searchbox', { name: 'Search key projects' })
    expect(search).toHaveAttribute('placeholder', 'Search projects, places or people')

    await user.type(search, 'NORTHWIND')
    await waitFor(() => {
      expect(filterLine()).toHaveTextContent('Showing 4 of 18 projects.')
    })
    expect(companies(NOW_SECTION)).toEqual(['Northwind Traders', 'Northwind Partners'])
    expect(companies(FOCUS_SECTION)).toEqual(['Northwind Group'])
    expect(
      within(section(NEXT_SECTION)).getByText('No projects here match what you picked.'),
    ).toBeInTheDocument()

    // A rep's name finds their projects.
    await user.clear(search)
    await user.type(search, `${ALEX.name.split(' ')[0] ?? ''} legal`)
    await waitFor(() => {
      expect(filterLine()).toHaveTextContent('Showing 1 of 18 projects.')
    })
    expect(companies(NEXT_SECTION)).toEqual(['Fabrikam Legal'])
    expect(companies(NOW_SECTION)).toEqual([])

    await user.clear(search)
    await waitFor(() => {
      expect(filterLine()).toBeNull()
    })
  })

  it('shows only the changed projects with "Show only these", and Show all projects brings back the rest', async () => {
    const { user } = show()
    const list = await theList()
    const changed = tile('Changed since 15 Dec')
    await user.click(within(changed).getByRole('button', { name: 'Show only these' }))

    expect(filterLine()).toHaveTextContent('Showing 6 of 18 projects.')
    expect(companies(NOW_SECTION)).toEqual(['Northwind Traders', 'Sample Legal', 'Contoso Freight'])
    expect(companies(NEXT_SECTION)).toEqual(['Acme Foods'])
    expect(within(list).getAllByRole('tab')[1]).toHaveTextContent('2 of 4 shown')

    const again = within(changed).getByRole('button', { name: 'Show all projects' })
    expect(again).toHaveFocus()
    await user.click(again)
    expect(filterLine()).toBeNull()
    expect(within(changed).getByRole('button', { name: 'Show only these' })).toBeInTheDocument()
  })

  it('opens with "Show only these" on from the Strategy meeting report (`?changed=1`)', async () => {
    const { user } = show({ route: `${STRATEGY_MEETING_PATH}?changed=1` })
    const list = await theList()
    expect(filterLine()).toHaveTextContent('Showing 6 of 18 projects.')
    expect(companies(NOW_SECTION)).toEqual(['Northwind Traders', 'Sample Legal', 'Contoso Freight'])
    expect(companies(NEXT_SECTION)).toEqual(['Acme Foods'])
    expect(within(list).getAllByRole('tab')[1]).toHaveTextContent('2 of 4 shown')
    // Show all projects brings back the rest, as after a click.
    const changed = tile('Changed since 15 Dec')
    await user.click(within(changed).getByRole('button', { name: 'Show all projects' }))
    expect(filterLine()).toBeNull()
  })

  it('opens the whole list from `?changed=1` when nothing changed since the last meeting', async () => {
    const list = keyProjects()
    show({
      route: `${STRATEGY_MEETING_PATH}?changed=1`,
      list: {
        ...list,
        changes: list.changes ? { ...list.changes, projects: 0, words: 'Nothing changed.' } : null,
      },
    })
    await theList()
    expect(filterLine()).toBeNull()
    expect(within(tile('Changed since 15 Dec')).getByText('No changes')).toBeInTheDocument()
  })

  it('says why Mine is empty for someone with no HubSpot user', async () => {
    const base = person('staff', [JOIN])
    const signIn: SignIn =
      base.state === 'signed_in' ? { ...base, user: { ...base.user, hubspot: 'none' } } : base
    const { user } = show({
      signIn,
      list: keyProjects({
        me: { account_id: 'a0000000-0000-4000-8000-0000000000ff', name: 'Pat Sample' },
      }),
    })
    const list = await theList()
    await user.click(within(list).getByRole('radio', { name: 'Mine' }))
    expect(
      screen.getByText(
        'Your account has no HubSpot user, so no key project is yours. Everyone shows them all.',
      ),
    ).toBeInTheDocument()
    expect(filterLine()).toHaveTextContent('Showing 0 of 18 projects.')
  })

  it('draws 60 projects, each in its section', async () => {
    const long = longList(60)
    show({ list: long })
    await theList()
    expect(allProjects(long)).toHaveLength(60)
    // Business development's two open sections: Focus follow-up starts folded.
    const open = allProjects(long).filter(
      (one) => one.section === 'bd_now' || one.section === 'bd_next',
    )
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(open.length)
    expect(fold(NOW_SECTION)).toHaveAccessibleName(
      new RegExp(
        `^${NOW_SECTION} ${String(open.filter((one) => one.section === 'bd_now').length)} projects`,
      ),
    )
  })
})

describe('the first visit', () => {
  it('offers the Run tick "Set up Key projects", and keeps the Now tile', async () => {
    show({ list: emptyList() })
    expect(await screen.findByRole('heading', { name: 'No key projects yet.' })).toBeInTheDocument()
    expect(
      screen.getByText(
        "Start from the biggest open deals in HubSpot. You pick which go on the list, and each one's group.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Set up Key projects' })).toBeInTheDocument()
    expect(tile('Your updates for tomorrow')).toBeInTheDocument()
    // Set up is the one Navy button: Start meeting waits for a list.
    expect(screen.queryByRole('link', { name: 'Start meeting' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Meeting settings' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Key projects by group' })).toBeNull()
  })

  it('tells a Join tick who sets the list up, with nothing to press', async () => {
    show({ signIn: person('staff', [JOIN]), list: emptyList() })
    expect(await screen.findByRole('heading', { name: 'No key projects yet.' })).toBeInTheDocument()
    expect(
      screen.getByText(
        'The person who runs the strategy meeting sets up the list. It shows here once they do.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Set up Key projects' })).toBeNull()
  })
})

describe('HubSpot down', () => {
  it('says from when the copy is, and that the list shows HubSpot as it was then', async () => {
    const copied = new Date(Date.now() - 30 * 3_600_000).toISOString()
    show({ list: keyProjects({ change: { copied_at: copied } }) })
    await theList()
    const down = document.querySelector('[data-slot="hubspot-down"]')
    expect(down).toHaveAttribute('role', 'status')
    expect(down).toHaveTextContent(/^HubSpot hasn't been copied since .+, \d{1,2}:\d{2} (am|pm)\./)
    expect(down).toHaveTextContent(
      'The list shows HubSpot as it was then. It updates by itself once the copy runs again.',
    )
    // The header keeps saying when, with a mark, never colour alone.
    expect(document.querySelector('[data-slot="up-to-date"] svg')).not.toBeNull()
    // The list still works from the copy.
    expect(companies(NOW_SECTION)).toContain('Northwind Traders')
  })

  it('says the list fills once the first copy is done', async () => {
    show({ list: emptyList({ copied_at: null }) })
    expect(await screen.findByText('Nothing has been copied from HubSpot yet.')).toBeInTheDocument()
    expect(
      screen.getByText('The list fills once the first copy from HubSpot is done.'),
    ).toBeInTheDocument()
    expect(document.querySelector('[data-slot="up-to-date"]')).toHaveTextContent(
      'Not copied from HubSpot yet',
    )
  })
})

describe('a failed read', () => {
  it('keeps the Now tile, and says so with Try again', async () => {
    const { user, calls } = show({
      more: {
        [LIST_PATH]: () =>
          problem(503, 'hubspot_unreachable', 'HubSpot is not answering', 'Try again in a minute.'),
      },
    })
    expect(
      await screen.findByText("The key projects couldn't be loaded right now.", { exact: false }),
    ).toBeInTheDocument()
    expect(tile('Your updates for tomorrow')).toBeInTheDocument()
    const before = asked(calls).filter((path) => path === LIST_PATH).length
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(asked(calls).filter((path) => path === LIST_PATH).length).toBe(before + 1)
    })
  })
})

describe("the page's last lines", () => {
  it("says how many deals aren't shown, and where a row is changed", async () => {
    const { unmount } = show()
    await theList()
    expect(document.querySelector('[data-slot="not-shown"]')).toHaveTextContent(
      "2 deals aren't shown: they have no company in HubSpot.",
    )
    expect(
      screen.getByText(
        "To change a row, use a card's button, save your update in Status updates, or change the deal in HubSpot.",
      ),
    ).toBeInTheDocument()
    unmount()

    const one = show({
      list: keyProjects({
        change: { not_shown: { count: 1, as_of: '2026-12-21T06:00:00+11:00' } },
      }),
    })
    await theList()
    expect(document.querySelector('[data-slot="not-shown"]')).toHaveTextContent(
      "1 deal isn't shown: it has no company in HubSpot.",
    )
    one.unmount()

    show({ list: keyProjects({ change: { not_shown: null } }) })
    await theList()
    expect(document.querySelector('[data-slot="not-shown"]')).toBeNull()
  })
})

/** Catches the file the page downloads, so the test can read its name and its kind. */
function watchDownloads(): { clicked: HTMLAnchorElement[]; files: Blob[] } {
  const files: Blob[] = []
  class TestURL extends URL {
    static override createObjectURL = vi.fn((file: Blob) => {
      files.push(file)
      return 'blob:key-projects'
    })
    static override revokeObjectURL = vi.fn()
  }
  vi.stubGlobal('URL', TestURL)
  const clicked: HTMLAnchorElement[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this)
  })
  return { clicked, files }
}

/** An Excel file's kind, as the server sends it. */
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** A stand-in for the Excel file: its first bytes are a zip's, as every .xlsx starts. */
function excelFile(headers: Record<string, string> = {}): Response {
  return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
    headers: { 'content-type': XLSX, ...headers },
  })
}

// PLAN-V40 T6-1 "Done when": "Add to Key projects" beside the search for the Run tick only, and
// gone from the foot.
describe('Add to Key projects, beside the search', () => {
  it('sits right after the search box in the toolbar, for the Run tick', async () => {
    show()
    const list = await theList()
    const search = within(list).getByRole('searchbox', { name: 'Search key projects' })
    const add = within(list).getByRole('button', { name: 'Add to Key projects' })
    // The same toolbar: Everyone or Mine, the search, then Add.
    const toolbar = add.parentElement as HTMLElement
    expect(toolbar.contains(search)).toBe(true)
    expect(within(toolbar).getByRole('radiogroup', { name: 'Whose projects' })).toBeInTheDocument()
    expect(search.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Before the sections: at the top, not at the list's foot.
    expect(
      add.compareDocumentPosition(section(NOW_SECTION)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Add to Key projects' })).toHaveLength(1)
    // Nothing is left under the last section.
    const last = [...list.querySelectorAll('button')].at(-1) as HTMLElement
    expect(last).not.toHaveTextContent('Add to Key projects')
    expect(last).not.toHaveTextContent('Export to Excel')
  })

  it('opens the Add pop-up', async () => {
    const { user } = show()
    const list = await theList()
    await user.click(within(list).getByRole('button', { name: 'Add to Key projects' }))
    expect(await screen.findByRole('dialog', { name: 'Add to Key projects' })).toBeInTheDocument()
  })

  it('is not there for a Join tick alone, or for a Viewer with the Run tick', async () => {
    for (const signIn of [person('staff', [JOIN]), person('viewer', [RUN, JOIN])]) {
      const { unmount } = show({ signIn })
      const list = await theList()
      expect(
        within(list).getByRole('searchbox', { name: 'Search key projects' }),
      ).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Add to Key projects' })).toBeNull()
      unmount()
    }
  })
})

describe('Export to Excel', () => {
  const EXPORT = `${LIST_PATH}/export`

  // PLAN-V40 T6-6 (choices 47 to 49): the page saves the real Excel file the server makes.
  it("downloads the Excel file under the server's name, once for a double press, for either tick", async () => {
    const { clicked, files } = watchDownloads()
    const { calls } = show({
      signIn: person('staff', [JOIN]),
      more: {
        [EXPORT]: () =>
          excelFile({
            'content-disposition': 'attachment; filename="key-projects-2026-12-21.xlsx"',
          }),
      },
    })
    await theList()
    const button = screen.getByRole('button', { name: 'Export to Excel' })
    // Two presses before the page draws again.
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => {
      expect(clicked).toHaveLength(1)
    })
    expect(clicked[0]?.download).toBe('key-projects-2026-12-21.xlsx')
    // The file is saved as the server sent it: an Excel file, byte for byte.
    expect(files).toHaveLength(1)
    expect(files[0]?.type).toBe(XLSX)
    expect(files[0]?.size).toBe(4)
    expect(asked(calls).filter((path) => path === EXPORT)).toHaveLength(1)
    expect(button).toHaveTextContent('Export to Excel')
  })

  it("names the Excel file by today's date when the server doesn't, and says why one failed", async () => {
    const { clicked } = watchDownloads()
    let fail = false
    const { user } = show({
      more: {
        [EXPORT]: () =>
          fail
            ? problem(503, 'export_failed', "The export couldn't be made", 'Try again in a minute.')
            : excelFile(),
      },
    })
    await theList()
    await user.click(screen.getByRole('button', { name: 'Export to Excel' }))
    await waitFor(() => {
      expect(clicked[0]?.download).toBe(`key-projects-${LIST_TODAY}.xlsx`)
    })

    fail = true
    await user.click(screen.getByRole('button', { name: 'Export to Excel' }))
    expect(
      await screen.findByText("The export couldn't be made", { exact: false }),
    ).toBeInTheDocument()
    expect(clicked).toHaveLength(1)
  })
})

describe('by keyboard alone', () => {
  // One pass down the page, in its own order, as a person with no mouse goes.
  it.each([390, 768, 1440])(
    'unfolds, filters, changes tab and opens a project at %ipx',
    async (width) => {
      const { user } = show({ width })
      const list = await theList()

      // The folded section, open: Tab from the top of the page.
      await tabTo(user, fold(FOCUS_SECTION))
      expect(fold(FOCUS_SECTION)).toHaveAttribute('aria-expanded', 'false')
      await user.keyboard('{Enter}')
      await waitFor(() => {
        expect(fold(FOCUS_SECTION)).toHaveAttribute('aria-expanded', 'true')
      })
      expect(companies(FOCUS_SECTION)).toEqual(['Northwind Group', 'Sample Retail', 'Acme Health'])

      // On past the list's end and round to the tiles: "Show only these".
      const only = within(tile('Changed since 15 Dec')).getByRole('button', {
        name: 'Show only these',
      })
      await tabTo(user, only)
      await user.keyboard('{Enter}')
      expect(filterLine()).toHaveTextContent('Showing 6 of 18 projects.')

      // Client relations and back, with the arrow keys.
      const [bd, cr] = within(list).getAllByRole('tab')
      await tabTo(user, bd)
      await user.keyboard('{ArrowRight}')
      await waitFor(() => {
        expect(cr).toHaveAttribute('aria-selected', 'true')
      })
      expect(where()).toBe('/strategy-meeting?tab=cr')
      await user.keyboard('{ArrowLeft}')
      await waitFor(() => {
        expect(bd).toHaveAttribute('aria-selected', 'true')
      })

      // Show all, in the filter line: the focus goes on to the search.
      await tabTo(
        user,
        within(filterLine() as HTMLElement).getByRole('button', { name: 'Show all' }),
      )
      await user.keyboard('{Enter}')
      expect(filterLine()).toBeNull()
      const search = within(list).getByRole('searchbox', { name: 'Search key projects' })
      expect(search).toHaveFocus()

      // Mine, with the arrow keys.
      await user.keyboard('{Shift>}{Tab}{/Shift}')
      expect(within(list).getByRole('radio', { name: 'Everyone' })).toHaveFocus()
      await user.keyboard('{ArrowRight}')
      expect(within(list).getByRole('radio', { name: 'Mine' })).toHaveAttribute(
        'aria-checked',
        'true',
      )
      expect(filterLine()).toHaveTextContent('Showing 5 of 18 projects.')
      await user.keyboard('{ArrowLeft}')
      expect(filterLine()).toBeNull()

      // A project, by its company: the panel, then Esc and back to its row.
      const northwind = projectId(1)
      const row = section(NOW_SECTION).querySelector<HTMLElement>(
        `[data-row-id="${northwind}"] button`,
      )
      await tabTo(user, row as HTMLElement)
      await user.keyboard('{Enter}')
      expect(where()).toBe(`/strategy-meeting?project=${northwind}`)
      expect(await screen.findByRole('dialog', { name: 'Northwind Traders' })).toBeInTheDocument()
      await user.keyboard('{Escape}')
      await waitFor(
        () => {
          expect(where()).toBe('/strategy-meeting')
        },
        { timeout: 3000 },
      )
      await waitFor(
        () => {
          expect(row).toHaveFocus()
        },
        { timeout: 3000 },
      )
    },
    // Many key presses: slow on a busy computer.
    30_000,
  )
})

describe('what it asks', () => {
  it('reads the list, the week and the sync once, and nothing else', async () => {
    const { calls } = show()
    await theList()
    await waitFor(() => {
      expect(new Set(asked(calls))).toEqual(new Set([NOW_PATH, LIST_PATH, '/api/v1/hubspot/syncs']))
    })
    expect(changes(calls)).toEqual([])
  })
})
