/**
 * A company's record with the work first (PLAN-V40 Part 4): two columns by the view's own box
 * (T4-1), Activity, the one quiet line and each fact once (T4-2), and a phone, where the facts
 * are folded closed (T4-3). jsdom draws nothing, so these check the order, the words and the
 * classes; `scripts/company-page.js` checks the real columns in Chromium at every size, the
 * dialog at 768px and what a finger can hit. Made-up names only.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { CompanyCall, CompanyDetail, GrowthPart, MeetingItem } from '@/api/types'
import type { Feature } from '@/auth/can'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asPhone, asWidth } from '@/test/screen'
import { CallNote } from './call-note'
import { CompanyView, CompanyViewPending } from './company-view'

const TODAY = '2026-12-21'

/** Northwind: 3 people, 2 meetings and 1 call, like the company the plan describes. */
function company(changes: Partial<CompanyDetail> = {}): CompanyDetail {
  return {
    key: '101',
    source: 'hubspot',
    name: 'Northwind Pty Ltd',
    domain: 'northwind.example.com',
    website: null,
    city: 'Melbourne',
    state: 'VIC',
    industry: 'Financial Services',
    staff: 50,
    linkedin_staff: 50,
    description: 'A made-up financial services firm with one office in Melbourne.',
    owner: 'Jo Sample',
    lifecycle_stage: 'Lead',
    last_talk: '2026-12-18',
    last_talk_note: 'Rang the switchboard. Left a message with reception.',
    next_lease_end: null,
    deal: 'none',
    hubspot_url: null,
    offices: [
      {
        label: 'Melbourne',
        city: 'Melbourne',
        street: '1 Sample Street',
        level: 'Level 5',
        lease_end: null,
        moved_in: null,
        office_m2: null,
        linkedin_staff: 50,
        quality: null,
      },
    ],
    deals: [
      {
        name: 'Melbourne fit-out',
        stage: 'Qualified Deal',
        state: 'open',
        pipeline: 'Sales Pipeline',
        amount_aud: '1500000',
        close_date: '2027-03-01',
        owner: 'Jo Sample',
        next_step: 'Site visit',
        hubspot_url: null,
      },
    ],
    notes: [],
    people: [
      { id: '201', name: 'Dana Sample', title: 'COO', phone: null, last_activity: null },
      { id: '202', name: 'Ravi Sample', title: 'CEO', phone: null, last_activity: null },
      { id: '203', name: 'Mia Sample', title: null, phone: null, last_activity: null },
    ],
    calls: [
      {
        id: '301',
        called_at: '2026-11-27T01:00:00Z',
        person: 'Dana Sample',
        owner: 'Jo Sample',
        minutes: null,
        outcome: 'No answer',
        note: 'Rang the switchboard. Left a message with reception.',
        hubspot_url: null,
      },
    ],
    people_status: 'ready',
    lead: null,
    ...changes,
  }
}

function view(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-slot=company-view]')
  if (!found) throw new Error('No company view on screen.')
  return found
}

function column(name: 'work' | 'facts'): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-slot=company-${name}]`)
  if (!found) throw new Error(`No ${name} column on screen.`)
  return found
}

/** The parts' names in a column, top to bottom. */
function parts(inside: HTMLElement): (string | null)[] {
  return within(inside)
    .getAllByRole('region')
    .map(
      (part) =>
        document.getElementById(part.getAttribute('aria-labelledby') ?? '')?.textContent ?? null,
    )
}

function meeting(id: string, changes: Partial<MeetingItem['meeting']> = {}): MeetingItem {
  return {
    meeting: {
      id,
      title: 'Workplace strategy catch-up',
      starts_at: '2026-12-18T02:00:00Z',
      where: 'online',
      more_companies: false,
      ...changes,
    },
    company_name: 'Northwind Pty Ltd',
    form: null,
    group: null,
    mine: true,
    notes_logged: false,
    owner_name: 'Jo Sample',
    typed: false,
  }
}

function call(id: string, changes: Partial<CompanyCall> = {}): CompanyCall {
  return {
    id,
    called_at: '2026-11-27T01:00:00Z',
    person: 'Dana Sample',
    owner: 'Jo Sample',
    minutes: null,
    outcome: 'No answer',
    note: null,
    hubspot_url: null,
    ...changes,
  }
}

/** The company the plan describes: 3 people, 2 meetings and 1 call. */
function northwind(changes: Partial<CompanyDetail> = {}): CompanyDetail {
  return company({
    meetings: [
      meeting('m1'),
      meeting('m2', {
        title: 'Intro meeting',
        starts_at: '2026-12-09T02:00:00Z',
        where: 'unknown',
      }),
    ],
    ...changes,
  })
}

function activityRows(): HTMLElement[] {
  return within(screen.getByRole('region', { name: 'Activity' })).getAllByRole('listitem')
}

/** Someone signed in with these ticks, with a HubSpot user or without one (like a designer). */
function signedIn(features: Feature[], hubspot: 'linked' | 'none' = 'linked') {
  const me: SignIn = {
    state: 'signed_in',
    user: {
      id: '22222222-3333-4444-5555-666666666666',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role: 'staff',
      apps: [...new Set(features.map((feature) => feature.split('.')[0] ?? ''))],
      features,
      hubspot,
    },
  }
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), me)
  return { queryClient }
}

/**
 * jsdom has no scrolling: this stands in for the browser's, and lists what was brought into view,
 * in order. `scripts/company-page.js` checks where the page really ends up.
 */
function watchScrolls(): { element: Element; how: unknown }[] {
  const seen: { element: Element; how: unknown }[] = []
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(function (this: Element, how: unknown) {
      seen.push({ element: this, how })
    }),
  })
  return seen
}

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

/** At once, and by the least scroll: nothing slides, so reduced motion has nothing to turn off. */
const AT_ONCE = { block: 'nearest', inline: 'nearest', behavior: 'instant' }

/** A busy company: the record's last 20 meetings, a day apart in December, of more. */
function busyMeetings(): MeetingItem[] {
  return Array.from({ length: 20 }, (_, index) =>
    meeting(`b${String(index)}`, {
      title: `Site meeting ${String(index + 1)}`,
      starts_at: `2026-12-${String(20 - index).padStart(2, '0')}T02:00:00Z`,
    }),
  )
}

describe("a company's record in two columns (PLAN-V40 T4-1)", () => {
  it('lays itself out by its own box: one column, and two from 56rem of box', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={company()} today={TODAY} />)
    // The box the columns measure (`company-wide` in styles/index.css), not the screen.
    expect(view()).toHaveClass('@container/company')
    const columns = column('work').parentElement
    expect(columns).toHaveClass(
      'grid',
      'grid-cols-1',
      'company-wide:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]',
    )
    expect(columns).toContainElement(column('facts'))
    // Neither column can be pushed wider than its share by a long word.
    expect(column('work')).toHaveClass('min-w-0')
    expect(column('facts')).toHaveClass('min-w-0')
    const css = readFileSync(join(import.meta.dirname, '../../styles/index.css'), 'utf8')
    expect(css).toMatch(
      /@custom-variant company-wide \{\s*@container company \(min-width: 56rem\) \{\s*@slot;/,
    )
  })

  it('puts the work first, then the facts: one column reads in that order too', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={company()} today={TODAY} />)
    expect(parts(column('work'))).toEqual(['People', 'Activity', 'Deals'])
    expect(parts(column('facts'))).toEqual(['About', 'Offices'])
    // In the page's own order, the work column comes before the facts column.
    expect(
      column('work').compareDocumentPosition(column('facts')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    // The four boxes stay across the top, above both columns.
    const boxes = screen.getByText('Next lease end')
    expect(column('work').parentElement).not.toContainElement(boxes)
    expect(
      boxes.compareDocumentPosition(column('work')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('makes the Deal box of a company with an open deal a link down to its deals (PLAN-V40 T4-5)', async () => {
    mockApi({})
    const scrolls = watchScrolls()
    const { user } = renderWithProviders(
      <CompanyView company={company({ deal: 'open' })} today={TODAY} />,
    )
    // It looked like a button and did nothing. Now it is a link, and says where it goes.
    const link = screen.getByRole('link', { name: 'Open deal. Go to its deals' })
    expect(link).toHaveAttribute('href', '#company-deals')
    // A finger gets the whole box, not the mark's 24px.
    expect(link).toHaveClass('after:absolute', 'after:inset-0')
    expect(link.closest('.relative')).toHaveTextContent(/^Deal/)

    await user.click(link)
    // The Deals part comes to the top of the page, clear of the top bar, at once.
    const deals = screen.getByRole('region', { name: 'Deals' })
    expect(scrolls).toEqual([
      { element: deals, how: { block: 'start', inline: 'nearest', behavior: 'instant' } },
    ])
    expect(deals).toHaveClass('scroll-mt-20')
    // Focus goes there too: on the heading, so the next Tab is the first deal's link.
    expect(screen.getByRole('heading', { level: 3, name: 'Deals' })).toHaveFocus()
    // No step in the browser's history: Back still leaves the page in one press.
    expect(window.location.hash).toBe('')
  })

  it('opens the Deals part by keyboard too: Enter on the Deal box', async () => {
    mockApi({})
    const { user } = renderWithProviders(
      <CompanyView company={company({ deal: 'open' })} today={TODAY} />,
    )
    screen.getByRole('link', { name: /^Open deal/ }).focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('heading', { level: 3, name: 'Deals' })).toHaveFocus()
  })

  it('keeps the Deal box a plain mark with no deals to go to: none listed yet, a customer, or no deal', () => {
    mockApi({})
    // The dialog shows the list's row first: an open deal, and no deals listed until the record
    // arrives.
    const first = renderWithProviders(
      <CompanyView company={company({ deal: 'open', deals: [] })} today={TODAY} />,
    )
    expect(screen.getByText('Open deal')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Open deal/ })).toBeNull()
    first.unmount()
    const second = renderWithProviders(
      <CompanyView company={company({ deal: 'customer' })} today={TODAY} />,
    )
    expect(screen.getByText('Customer')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Customer|deal/i })).toBeNull()
    second.unmount()
    renderWithProviders(<CompanyView company={company({ deal: 'none' })} today={TODAY} />)
    expect(screen.getByText('No deal')).toBeInTheDocument()
    expect(document.querySelector('[data-slot=deal-jump]')).toBeNull()
  })

  /** An open deal our deal page opens (the server gives its id), and a lost one it doesn't. */
  function twoDeals(): CompanyDetail['deals'] {
    const [open] = company().deals
    if (!open) throw new Error('The sample company has a deal')
    return [
      { ...open, deal_id: '501', hubspot_url: 'https://app.hubspot.example/deal/501' },
      { ...open, name: 'Sydney refresh', state: 'lost', stage: 'Closed lost', deal_id: null },
    ]
  }

  it("links an open deal's name to our own deal page for a person with the Deals tick (PLAN-V40 T4-5)", async () => {
    mockApi({})
    const { user } = renderWithProviders(
      <CompanyView company={company({ deal: 'open', deals: twoDeals() })} today={TODAY} />,
      signedIn(['companies.companies', 'companies.deals']),
    )
    const deals = within(screen.getByRole('region', { name: 'Deals' }))
    const page = deals.getByRole('link', { name: 'Melbourne fit-out' })
    expect(page).toHaveAttribute('href', '/deals/501')
    // Underlined in the hairline colour, like a job's line, and 44px tall under a finger.
    expect(page).toHaveClass('underline', 'decoration-input', 'touch:min-h-11')
    // The server gives no id for a deal the page doesn't open: a lost one stays plain words.
    expect(deals.getByText('Sydney refresh')).toBeInTheDocument()
    expect(deals.queryByRole('link', { name: 'Sydney refresh' })).toBeNull()
    // HubSpot's own link stays, for a person with a HubSpot user.
    expect(deals.getByRole('link', { name: /^Open the deal in HubSpot/ })).toBeInTheDocument()
    // From the Deal box, the next Tab is the first deal's own page.
    await user.click(screen.getByRole('link', { name: 'Open deal. Go to its deals' }))
    await user.tab()
    expect(page).toHaveFocus()
  })

  it("keeps a deal's name plain without the Deals tick, and its HubSpot link for a HubSpot user only", () => {
    mockApi({})
    const view = <CompanyView company={company({ deal: 'open', deals: twoDeals() })} today={TODAY} />
    const linked = renderWithProviders(view, signedIn(['companies.companies']))
    const deals = () => within(screen.getByRole('region', { name: 'Deals' }))
    expect(deals().getByText('Melbourne fit-out')).toBeInTheDocument()
    expect(deals().queryByRole('link', { name: 'Melbourne fit-out' })).toBeNull()
    expect(deals().getByRole('link', { name: /^Open the deal in HubSpot/ })).toBeInTheDocument()
    linked.unmount()
    // A designer with no HubSpot user and no Deals tick: the deal is there, with no link at all.
    renderWithProviders(view, signedIn(['companies.companies'], 'none'))
    expect(deals().getByText('Melbourne fit-out')).toBeInTheDocument()
    expect(deals().queryAllByRole('link')).toEqual([])
  })

  it('loads in the same two columns, so nothing jumps when the company arrives', () => {
    const { container } = renderWithProviders(<CompanyViewPending />)
    expect(container.querySelector('[class~="@container/company"]')).not.toBeNull()
    expect(
      container.querySelector('[class~="company-wide:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"]'),
    ).not.toBeNull()
  })

  it('breaks a long one-word owner inside the Owner box (PLAN-V40 T4-5)', () => {
    mockApi({})
    const owner = 'samplebusinessdevelopmentteam@northwind.example.com'
    renderWithProviders(<CompanyView company={company({ owner })} today={TODAY} />)
    expect(screen.getByText(owner)).toHaveClass('min-w-0', '[overflow-wrap:anywhere]')
  })

  it('breaks a long word in a call note, like a meeting link, so the page never scrolls sideways', () => {
    renderWithProviders(<CallNote text={`See https://example.test/${'a1b2c3'.repeat(60)}`} />)
    expect(screen.getByText(/^See https/)).toHaveClass('[overflow-wrap:anywhere]')
  })
})

describe("a company's Activity, the quiet line and each fact once (PLAN-V40 T4-2)", () => {
  it('lists meetings and calls in one list, newest first', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={northwind()} today={TODAY} />)
    const activity = screen.getByRole('region', { name: 'Activity' })
    // One list, named by the part: no Meetings or Call history part beside it.
    expect(within(activity).getAllByRole('list')).toHaveLength(1)
    expect(within(activity).getByRole('list', { name: 'Activity' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Meetings' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Call history' })).toBeNull()
    const rows = activityRows()
    expect(rows.map((row) => row.getAttribute('data-kind'))).toEqual(['meeting', 'meeting', 'call'])
    // The date, the kind, who and how it went.
    expect(rows[0]).toHaveTextContent('18 Dec · Meeting, Teams · Jo Sample')
    expect(rows[0]).toHaveTextContent('No notes yet')
    expect(rows[0]).toHaveTextContent('Workplace strategy catch-up')
    expect(rows[1]).toHaveTextContent('9 Dec · Meeting · Jo Sample')
    expect(rows[2]).toHaveTextContent('27 Nov · Call · Dana Sample · by Jo Sample · No answer')
    // A meeting keeps its way in: Meetings' Past, found by the company's name.
    expect(
      within(rows[0]).getByRole('link', {
        name: 'Open Meetings: Workplace strategy catch-up, 18 Dec',
      }),
    ).toHaveAttribute('href', '/assistant/meetings?when=past&q=Northwind+Pty+Ltd')
  })

  it("shows a call's note in the serif, 2 lines with More", async () => {
    mockApi({})
    const note = `Rang the switchboard. ${'Reception said the lease is under review. '.repeat(8)}`
    const { user } = renderWithProviders(
      <CompanyView company={northwind({ calls: [call('c1', { note })] })} today={TODAY} />,
    )
    const quote = screen.getByText(/^Rang the switchboard\./)
    expect(quote.tagName).toBe('BLOCKQUOTE')
    expect(quote).toHaveClass('font-serif', 'line-clamp-2', '[overflow-wrap:anywhere]')
    const more = screen.getByRole('button', { name: /^More\s*of the call note from 27 Nov$/ })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    await user.click(more)
    expect(quote).not.toHaveClass('line-clamp-2')
    const less = screen.getByRole('button', { name: /^Less\s*of the call note from 27 Nov$/ })
    expect(less).toBe(more)
    expect(less).toHaveAttribute('aria-expanded', 'true')
    expect(less).toHaveFocus()
  })

  it('shows 5 rows, then "Show all" opens the rest and "Show less" folds them', async () => {
    mockApi({})
    const calls = Array.from({ length: 6 }, (_, index) =>
      call(`c${String(index)}`, { called_at: `2026-11-${String(10 + index)}T01:00:00Z` }),
    )
    const { user } = renderWithProviders(
      <CompanyView company={northwind({ calls })} today={TODAY} />,
    )
    expect(activityRows()).toHaveLength(5)
    // Newest first: the two meetings in December, then the newest calls.
    expect(activityRows()[2]).toHaveTextContent('15 Nov · Call')
    const all = screen.getByRole('button', { name: /^Show all\s*8 calls and meetings$/ })
    expect(all).toHaveTextContent(/^Show all/)
    expect(all).toHaveAttribute('aria-expanded', 'false')
    await user.click(all)
    expect(activityRows()).toHaveLength(8)
    expect(activityRows()[7]).toHaveTextContent('10 Nov · Call')
    const less = screen.getByRole('button', { name: 'Show less' })
    expect(less).toBe(all)
    await user.click(less)
    expect(activityRows()).toHaveLength(5)
    expect(less).toHaveFocus()
  })

  it('after "Show all" puts focus on the first new row, so Tab carries on down the list (PLAN-V40 T4-5)', async () => {
    mockApi({})
    const scrolls = watchScrolls()
    const people = Array.from({ length: 7 }, (_, index) => ({
      id: String(300 + index),
      name: `Person ${String(index + 1)} Sample`,
      title: 'Manager',
      phone: null,
      last_activity: null,
    }))
    const { user } = renderWithProviders(
      <CompanyView company={northwind({ people })} today={TODAY} onPrep={() => undefined} />,
    )
    const section = within(screen.getByRole('region', { name: 'People' }))
    const all = section.getByRole('button', { name: /^Show all\s*7 people$/ })
    all.focus()
    await user.keyboard('{Enter}')
    // The sixth person: the first new row, right where the button was. Before, focus stayed on
    // the button, now under the last row, and the next Tab left the list.
    const sixth = section.getAllByRole('listitem')[5]
    expect(sixth).toHaveTextContent('Person 6 Sample')
    expect(sixth).toHaveFocus()
    // A place to stand, not a stop for Tab, with its ring drawn inside the list's box.
    expect(sixth).toHaveAttribute('tabindex', '-1')
    expect(sixth).toHaveClass('focus-visible:-outline-offset-2')
    // The page isn't moved: the new rows are where the reader was looking.
    expect(scrolls).toEqual([])
    await user.tab()
    expect(
      section.getByRole('button', { name: /^Prep a call\s*with Person 6 Sample$/ }),
    ).toHaveFocus()
  })

  it('after "Show less" brings the part\'s heading and the button into view, with focus on the button', async () => {
    mockApi({})
    const scrolls = watchScrolls()
    const calls = Array.from({ length: 9 }, (_, index) =>
      call(`c${String(index)}`, { called_at: `2026-11-${String(10 + index)}T01:00:00Z` }),
    )
    const { user } = renderWithProviders(
      <CompanyView company={northwind({ calls })} today={TODAY} />,
    )
    const activity = screen.getByRole('region', { name: 'Activity' })
    await user.click(within(activity).getByRole('button', { name: /^Show all/ }))
    expect(activityRows()[5]).toHaveFocus()
    const less = within(activity).getByRole('button', { name: 'Show less' })
    await user.click(less)
    expect(activityRows()).toHaveLength(5)
    // The button jumped up the page with the list's end: the page follows it, at once.
    expect(scrolls).toEqual([
      { element: activity, how: AT_ONCE },
      { element: less, how: AT_ONCE },
    ])
    expect(less).toHaveFocus()
    // Clear of the 56px top bar, and with room under the button. A phone's bar keeps its own room.
    expect(activity).toHaveClass('scroll-mt-20')
    expect(less).toHaveClass('scroll-mb-4')
  })

  it('stops where the record would start to skip rows, and says the older ones are in HubSpot (PLAN-V40 T4-5)', async () => {
    mockApi({})
    const { user } = renderWithProviders(
      <CompanyView
        company={northwind({
          hubspot_url: 'https://app.hubspot.example/contacts/1/company/101',
          meetings: busyMeetings(),
          meetings_more: true,
          calls: [
            call('c1', { called_at: '2026-12-10T01:00:00Z' }),
            // From before the 20 meetings: the meetings between it and them aren't on the record.
            call('c2', { called_at: '2026-10-20T01:00:00Z' }),
            call('c3', { called_at: '2026-10-01T01:00:00Z' }),
          ],
        })}
        today={TODAY}
      />,
    )
    const activity = within(screen.getByRole('region', { name: 'Activity' }))
    expect(activityRows()).toHaveLength(5)
    // Folded, the list's end isn't on screen: nothing is said about it yet.
    expect(screen.queryByText('Older calls and meetings are in HubSpot.')).toBeNull()
    // 20 meetings and the one call among them: the count is the rows the list will show.
    await user.click(activity.getByRole('button', { name: /^Show all\s*21 calls and meetings$/ }))
    const rows = activityRows()
    expect(rows).toHaveLength(21)
    expect(rows.at(-1)).toHaveTextContent('1 Dec · Meeting')
    expect(activity.queryByText(/Oct · Call/)).toBeNull()
    const older = activity.getByText('Older calls and meetings are in HubSpot.')
    expect(older.parentElement).toHaveClass('text-muted-foreground')
    // Under the list, above "Show less".
    const list = activity.getByRole('list')
    const less = activity.getByRole('button', { name: 'Show less' })
    expect(list.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(older.compareDocumentPosition(less) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(activity.getByRole('link', { name: /^Open the company in HubSpot/ })).toHaveAttribute(
      'href',
      'https://app.hubspot.example/contacts/1/company/101',
    )
  })

  it('stops where the newest 20 calls end, and gives no HubSpot link to someone with no HubSpot user', async () => {
    mockApi({})
    const calls = Array.from({ length: 20 }, (_, index) =>
      call(`k${String(index)}`, {
        called_at: `2026-12-${String(20 - index).padStart(2, '0')}T01:00:00Z`,
      }),
    )
    const { user } = renderWithProviders(
      <CompanyView
        company={northwind({
          hubspot_url: 'https://app.hubspot.example/contacts/1/company/101',
          calls,
          calls_more: true,
          meetings: [meeting('m1'), meeting('m2', { starts_at: '2026-06-09T02:00:00Z' })],
        })}
        today={TODAY}
      />,
      signedIn(['companies.companies'], 'none'),
    )
    // 20 calls and December's meeting. June's meeting is older than the oldest call here.
    await user.click(screen.getByRole('button', { name: /^Show all\s*21 calls and meetings$/ }))
    expect(activityRows()).toHaveLength(21)
    expect(screen.queryByText(/9 Jun/)).toBeNull()
    expect(screen.getByText('Older calls and meetings are in HubSpot.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /in HubSpot/ })).toBeNull()
  })

  it('says nothing about older ones when the record holds them all', async () => {
    mockApi({})
    const { user } = renderWithProviders(
      <CompanyView
        company={northwind({ meetings: busyMeetings(), calls_more: false, meetings_more: false })}
        today={TODAY}
      />,
    )
    await user.click(screen.getByRole('button', { name: /^Show all\s*21 calls and meetings$/ }))
    expect(activityRows()).toHaveLength(21)
    expect(activityRows().at(-1)).toHaveTextContent('27 Nov · Call')
    expect(screen.queryByText('Older calls and meetings are in HubSpot.')).toBeNull()
  })

  it('links a meeting to Meetings only when Meetings lists it (PLAN-V40 T4-5)', () => {
    mockApi({})
    renderWithProviders(
      <CompanyView
        company={northwind({
          calls: [],
          meetings: [
            // Booked 9 days out: Upcoming lists the next 7 days.
            {
              ...meeting('m0', { title: 'Board day', starts_at: '2026-12-30T02:00:00Z' }),
              group: 'later',
              in_meetings: false,
            },
            { ...meeting('m1'), in_meetings: true },
            // 40 days ago: Past lists the last 30.
            {
              ...meeting('m2', { title: 'Intro meeting', starts_at: '2026-11-11T02:00:00Z' }),
              in_meetings: false,
            },
            // Its pre-read has its own page, whatever the day.
            {
              ...meeting('m3', { title: 'First coffee', starts_at: '2026-10-01T02:00:00Z' }),
              in_meetings: false,
              form: { id: 'f3', status: 'sent', sent_at: null, sent_count: 0, sent_names: [] },
            },
          ],
        })}
        today={TODAY}
      />,
    )
    const activity = within(screen.getByRole('region', { name: 'Activity' }))
    const [booked] = within(activity.getByRole('list', { name: 'Coming up' })).getAllByRole(
      'listitem',
    )
    expect(booked).toHaveTextContent('Board day')
    expect(within(booked).queryByRole('link')).toBeNull()
    const rows = within(activity.getByRole('list', { name: 'Past' })).getAllByRole('listitem')
    expect(within(rows[0]).getByRole('link')).toHaveAttribute(
      'href',
      '/assistant/meetings?when=past&q=Northwind+Pty+Ltd',
    )
    // The row still says what happened and how it stands, with no link to a list without it.
    expect(rows[1]).toHaveTextContent('11 Nov · Meeting, Teams · Jo Sample')
    expect(rows[1]).toHaveTextContent('No notes yet')
    expect(within(rows[1]).queryByRole('link')).toBeNull()
    expect(within(rows[2]).getByRole('link', { name: /^Open the pre-read/ })).toHaveAttribute(
      'href',
      '/assistant/meetings/f3',
    )
  })

  it('has no "Show all" with 5 rows or fewer', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={northwind()} today={TODAY} />)
    expect(activityRows()).toHaveLength(3)
    expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull()
  })

  it('shows the first 5 people, then "Show all", and each keeps its "Prep a call"', async () => {
    mockApi({})
    const people = Array.from({ length: 7 }, (_, index) => ({
      id: String(300 + index),
      name: `Person ${String(index + 1)} Sample`,
      title: 'Manager',
      phone: null,
      last_activity: null,
    }))
    const prepped: string[] = []
    const { user } = renderWithProviders(
      <CompanyView
        company={northwind({ people })}
        today={TODAY}
        onPrep={(person) => prepped.push(person.name)}
      />,
    )
    const section = within(screen.getByRole('region', { name: 'People' }))
    expect(section.getByRole('heading', { level: 3 })).toHaveTextContent('People(7)')
    expect(section.getAllByRole('listitem')).toHaveLength(5)
    await user.click(section.getByRole('button', { name: /^Show all\s*7 people$/ }))
    expect(section.getAllByRole('listitem')).toHaveLength(7)
    await user.click(section.getByRole('button', { name: /^Prep a call\s*with Person 7 Sample$/ }))
    expect(prepped).toEqual(['Person 7 Sample'])
  })

  it('says the empty parts in one quiet line, with no heading each', () => {
    mockApi({})
    renderWithProviders(
      <CompanyView
        company={northwind({
          deals: [],
          growth: { state: 'none', numbers: null, problem: null },
        })}
        today={TODAY}
      />,
    )
    const line = screen.getByText(/^Not on record yet:/)
    expect(line).toHaveTextContent(
      'Not on record yet: growth, deals, news and research, connections.',
    )
    expect(line).toHaveClass('text-muted-foreground')
    for (const name of ['Growth', 'Deals', 'News and research', 'Connections']) {
      expect(screen.queryByRole('heading', { name })).toBeNull()
    }
    expect(parts(column('work'))).toEqual(['People', 'Activity'])
    expect(parts(column('facts'))).toEqual(['About', 'Offices'])
  })

  it('puts the quiet line after the facts, so one column ends with it (PLAN-V40 T4-5)', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={northwind()} today={TODAY} />)
    const line = screen.getByText(/^Not on record yet:/)
    // The work, the facts, then the line: in one column it is the last thing on the page.
    const record = column('work').parentElement
    expect([...(record?.children ?? [])]).toEqual([column('work'), column('facts'), line])
    // Side by side, the facts run down both rows and the line takes the second row on the left:
    // the foot of the work, however tall the facts are.
    expect(record).toHaveClass('company-wide:grid-rows-[auto_1fr]')
    expect(column('facts')).toHaveClass(
      'company-wide:col-start-2',
      'company-wide:row-start-1',
      'company-wide:row-span-2',
    )
    expect(line).toHaveClass(
      'company-wide:col-start-1',
      'company-wide:row-start-2',
      'company-wide:self-start',
    )
  })

  it('names every missing fact in that line, and still says who to call and what happened', () => {
    mockApi({})
    renderWithProviders(
      <CompanyView
        company={company({
          industry: null,
          staff: null,
          linkedin_staff: null,
          description: null,
          domain: null,
          lifecycle_stage: null,
          state: null,
          offices: [],
          deals: [],
          people: [],
          calls: [],
        })}
        today={TODAY}
      />,
    )
    expect(screen.getByText(/^Not on record yet:/)).toHaveTextContent(
      'Not on record yet: industry, staff count, description, website, lifecycle stage, state, offices, deals, news and research, connections.',
    )
    // The page's two answers always show, and say so when empty.
    expect(
      within(screen.getByRole('region', { name: 'People' })).getByText(
        'No people on record in HubSpot.',
      ),
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Activity' })).getByText(
        'No calls or meetings to show yet.',
      ),
    ).toBeInTheDocument()
    expect(document.querySelector('[data-slot=company-facts]')).toBeEmptyDOMElement()
  })

  it("doesn't say HubSpot holds no calls for a lead that isn't in HubSpot (PLAN-V40 T4-5)", () => {
    mockApi({})
    renderWithProviders(
      <CompanyView
        company={company({ source: 'lead', hubspot_url: null, calls: [], meetings: [] })}
        today={TODAY}
      />,
    )
    const activity = screen.getByRole('region', { name: 'Activity' })
    expect(within(activity).getByText('No calls or meetings to show yet.')).toBeInTheDocument()
    expect(activity).not.toHaveTextContent('HubSpot')
  })

  it("keeps a person's phone number whole: it never breaks in the middle (PLAN-V40 T4-5)", () => {
    mockApi({})
    renderWithProviders(
      <CompanyView
        company={company({
          people: [
            {
              id: '201',
              name: 'Dana Sample',
              title: 'Chief Operating Officer',
              phone: '+61 3 9000 0001',
              last_activity: null,
            },
            {
              id: '202',
              name: 'Ravi Sample',
              title: null,
              phone: '+61 3 9000 0002',
              last_activity: null,
            },
            { id: '203', name: 'Mia Sample', title: null, phone: null, last_activity: null },
          ],
        })}
        today={TODAY}
      />,
    )
    const rows = within(screen.getByRole('region', { name: 'People' })).getAllByRole('listitem')
    // The number is one piece that can't break. The words before it still can.
    const number = within(rows[0]).getByText('+61 3 9000 0001')
    expect(number).toHaveClass('whitespace-nowrap')
    expect(rows[0]).toHaveTextContent('Dana SampleChief Operating Officer · +61 3 9000 0001')
    // A number with no title has no dot before it, and no "No title on record".
    expect(rows[1]).toHaveTextContent(/^Ravi Sample\+61 3 9000 0002/)
    expect(rows[2]).toHaveTextContent('Mia SampleNo title on record')
  })

  it('gives a company with no facts one column, the whole width (PLAN-V40 T4-5)', () => {
    mockApi({})
    renderWithProviders(
      <CompanyView
        company={company({
          description: null,
          domain: null,
          lifecycle_stage: null,
          state: null,
          offices: [],
        })}
        today={TODAY}
      />,
    )
    // Nothing in the facts: hidden, and the grid is one column, so the work isn't held to 60%.
    expect(column('facts')).toBeEmptyDOMElement()
    expect(column('facts')).toHaveClass('empty:hidden')
    expect(column('work').parentElement).toHaveClass(
      'has-[>[data-slot=company-facts]:empty]:grid-cols-1',
    )
  })

  it('leaves the staff count to the header: none in About, and none on a lone office', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={northwind()} today={TODAY} />)
    // The header above the view says "Financial Services · Melbourne · 50 staff".
    expect(view()).not.toHaveTextContent(/staff/i)
    expect(view()).not.toHaveTextContent('Financial Services')
    const about = within(screen.getByRole('region', { name: 'About' }))
    expect(about.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Website',
      'Lifecycle stage',
      'State',
    ])
  })

  it("shows LinkedIn's count only when it differs, and an office's count when it has more than one", () => {
    mockApi({})
    const office = northwind().offices[0]
    if (!office) throw new Error('The sample company has an office.')
    renderWithProviders(
      <CompanyView
        company={northwind({
          linkedin_staff: 51,
          offices: [
            { ...office, linkedin_staff: 40 },
            { ...office, label: 'Sydney', city: 'Sydney', linkedin_staff: 11 },
          ],
        })}
        today={TODAY}
      />,
    )
    const about = within(screen.getByRole('region', { name: 'About' }))
    expect(about.getByText('Staff in Australia (LinkedIn)').nextElementSibling).toHaveTextContent(
      /^51$/,
    )
    const offices = within(screen.getByRole('region', { name: 'Offices' })).getAllByRole('listitem')
    expect(offices[0]).toHaveTextContent('40 staff')
    expect(offices[1]).toHaveTextContent('11 staff')
    // Each office says which lease the date is.
    expect(offices[0]).toHaveTextContent('Lease endNone on record')
    // The lease end goes beside the address by the list's own box, not the screen (PLAN-V40
    // T4-5): the facts column is narrow on a wide laptop.
    const list = within(screen.getByRole('region', { name: 'Offices' })).getByRole('list')
    expect(list).toHaveClass('@container')
    expect(offices[0]).toHaveClass('flex-col', '@sm:flex-row')
    expect(offices[0]).not.toHaveClass('sm:flex-row')
  })

  it('shows the last call note once, in Activity, with no line of its own at the top', () => {
    mockApi({})
    const note = 'Rang the switchboard. Left a message with reception.'
    renderWithProviders(
      <CompanyView
        company={northwind({ last_talk_note: note, calls: [call('c1', { note })] })}
        today={TODAY}
      />,
    )
    expect(screen.getAllByText(note)).toHaveLength(1)
    expect(screen.getByRole('region', { name: 'Activity' })).toContainElement(
      screen.getByText(note),
    )
    expect(screen.queryByText('The last call note')).toBeNull()
  })

  it('holds About to 3 lines, then More', async () => {
    mockApi({})
    const description = 'Northwind looks after superannuation funds and their members. '.repeat(6)
    const { user } = renderWithProviders(
      <CompanyView company={northwind({ description })} today={TODAY} />,
    )
    const about = within(screen.getByRole('region', { name: 'About' }))
    const text = about.getByText(/^Northwind looks after/)
    expect(text).toHaveClass('line-clamp-3')
    await user.click(about.getByRole('button', { name: /^More\s*about the company$/ }))
    expect(text).not.toHaveClass('line-clamp-3')
    expect(about.getByRole('button', { name: /^Less\s*about the company$/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  })

  /**
   * jsdom draws nothing: this lays out an 800px screen and where the About text and its button
   * end up once opened, for `fitsInView` (`keep-in-view.ts`).
   */
  function opensTo(text: Element, button: Element, textBottom: number): void {
    Object.defineProperty(document.documentElement, 'clientHeight', {
      configurable: true,
      value: 800,
    })
    const boxes = new Map([
      [text, { top: 300, bottom: textBottom }],
      [button, { top: textBottom + 4, bottom: textBottom + 28 }],
    ])
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const { top, bottom } = boxes.get(this) ?? { top: 0, bottom: 0 }
      return DOMRect.fromRect({ x: 0, y: top, width: 300, height: bottom - top })
    })
  }

  afterEach(() => {
    Reflect.deleteProperty(document.documentElement, 'clientHeight')
  })

  it('keeps the reader\'s place after "More" and after "Less" (PLAN-V40 T4-5)', async () => {
    mockApi({})
    const scrolls = watchScrolls()
    const description = 'Northwind looks after superannuation funds and their members. '.repeat(6)
    const { user } = renderWithProviders(
      <CompanyView company={northwind({ description })} today={TODAY} />,
    )
    const about = within(screen.getByRole('region', { name: 'About' }))
    const text = about.getByText(/^Northwind looks after/)
    const button = about.getByRole('button', { name: /^More\s*about the company$/ })
    // Opened, the text and its button fit the screen together (300 to 632 of 800px).
    opensTo(text, button, 600)
    await user.click(button)
    // The button moved down under the longer text: the whole text and the button come into view.
    expect(scrolls).toEqual([
      { element: text, how: AT_ONCE },
      { element: button, how: AT_ONCE },
    ])
    expect(button).toHaveFocus()
    scrolls.length = 0
    await user.click(button)
    // Folded, the button jumped up: the text's first line, then the button, which holds focus.
    expect(scrolls).toEqual([
      { element: text, how: AT_ONCE },
      { element: button, how: AT_ONCE },
    ])
    expect(button).toHaveFocus()
    expect(text).toHaveClass('scroll-mt-20', 'line-clamp-3')
    expect(button).toHaveClass('scroll-mb-4')
  })

  it('leaves the page where it is after "More" on a text taller than the screen (PLAN-V40 T4-5)', async () => {
    mockApi({})
    const scrolls = watchScrolls()
    const description = 'Northwind looks after superannuation funds and their members. '.repeat(40)
    const { user } = renderWithProviders(
      <CompanyView company={northwind({ description })} today={TODAY} />,
    )
    const about = within(screen.getByRole('region', { name: 'About' }))
    const text = about.getByText(/^Northwind looks after/)
    const button = about.getByRole('button', { name: /^More\s*about the company$/ })
    // Opened, it runs from 300 to 1,900px on an 800px screen. "The least scroll" would show its
    // last lines, with the first ones far above (found in the browser): nothing moves instead, so
    // the first line stays where the reader was looking.
    opensTo(text, button, 1900)
    await user.click(button)
    expect(scrolls).toEqual([])
    expect(text).not.toHaveClass('line-clamp-3')
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-expanded', 'true')
  })

  it('has no More under a short description', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={northwind()} today={TODAY} />)
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull()
  })

  it('waits for HubSpot access to calls under any meetings, and for people', () => {
    mockApi({})
    renderWithProviders(
      <CompanyView
        company={northwind({ people_status: 'waiting', people: [], calls: [] })}
        today={TODAY}
      />,
    )
    expect(activityRows()).toHaveLength(2)
    expect(screen.getAllByText('Waiting for HubSpot access to contacts and calls.')).toHaveLength(2)
  })
})

const GROWTH: GrowthPart = {
  state: 'numbers',
  problem: null,
  numbers: {
    source: 'core_signal',
    source_name: 'Core Signal',
    read_at: '2026-11-27T01:00:00Z',
    read_on: '2026-11-27',
    headcount_now: 58,
    headcount_12m_ago: 50,
    headcount_change_12m: 16,
    headcount_au: 58,
    au_scope: 'australia',
    headcount_line: [
      { month: '2026-10-01', count: 56 },
      { month: '2026-11-01', count: 58 },
    ],
    open_jobs: 3,
    open_jobs_trend: 'up',
    open_jobs_line: [],
    words: '58 staff, up 16% in 12 months (Core Signal, 27 Nov)',
  },
}

const LEAD: NonNullable<CompanyDetail['lead']> = {
  lead_id: '00000000-0000-4000-8000-000000000001',
  title: 'Lead Finder',
  result: 'good',
  result_label: 'Good lead',
  score: 7,
  score_checked: 9,
  found_at: '2026-12-01T01:00:00Z',
  summary: 'A made-up lead with a lease ending soon.',
  best_sign: 'Lease ends in 2027',
  sign_date: '2026-11-20',
  status: 'new',
  link: '/lead-finder/leads/00000000-0000-4000-8000-000000000001',
}

/** A company with every facts part: About, Offices, Growth and the Lead Finder. */
function full(changes: Partial<CompanyDetail> = {}): CompanyDetail {
  return northwind({ growth: GROWTH, lead: LEAD, ...changes })
}

describe("a company's record on a phone (PLAN-V40 T4-3)", () => {
  it('reads in the order of the work: the boxes, People, Activity, Deals, then the facts', () => {
    asPhone()
    mockApi({})
    renderWithProviders(<CompanyView company={full()} today={TODAY} />)
    const order = [
      screen.getByText('Next lease end'),
      screen.getByRole('region', { name: 'People' }),
      screen.getByRole('region', { name: 'Activity' }),
      screen.getByRole('region', { name: 'Deals' }),
      screen.getByRole('region', { name: 'About' }),
      screen.getByRole('region', { name: 'Offices' }),
      screen.getByRole('region', { name: 'Growth' }),
      screen.getByRole('region', { name: 'Lead Finder' }),
    ]
    order.slice(1).forEach((part, index) => {
      expect(
        order[index].compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })
    // The four boxes are 2 by 2 under 640px, and 4 across from there.
    expect(screen.getByText('Next lease end').parentElement?.parentElement).toHaveClass(
      'grid-cols-2',
      'sm:grid-cols-4',
    )
  })

  it('folds the facts closed, each behind its own heading, and leaves the work open', () => {
    asPhone()
    mockApi({})
    renderWithProviders(<CompanyView company={full()} today={TODAY} onPrep={() => undefined} />)
    for (const name of ['About', 'Offices', 'Growth', 'Lead Finder']) {
      const heading = screen.getByRole('heading', { level: 3, name })
      const button = within(heading).getByRole('button', { name })
      expect(button).toHaveAttribute('aria-expanded', 'false')
      // A fingertip's 44px, the whole width of the page.
      expect(button).toHaveClass('min-h-11', 'w-full')
    }
    // Nothing of the facts shows while they are folded.
    expect(screen.queryByText(/A made-up financial services firm/)).toBeNull()
    expect(screen.queryByText('1 Sample Street', { exact: false })).toBeNull()
    expect(screen.queryByText(/58 staff/)).toBeNull()
    expect(screen.queryByRole('link', { name: 'Open the lead card' })).toBeNull()
    // The work is open: who to call, what happened last and the deal.
    for (const name of ['People', 'Activity', 'Deals']) {
      const heading = screen.getByRole('heading', { level: 3, name: new RegExp(`^${name}`) })
      expect(within(heading).queryByRole('button')).toBeNull()
    }
    expect(screen.getByRole('button', { name: /^Prep a call\s*with Dana Sample$/ })).toBeVisible()
    expect(activityRows()).toHaveLength(3)
    expect(screen.getByText('Melbourne fit-out')).toBeVisible()
    // The quiet line is the page's last thing, after the folded facts (PLAN-V40 T4-5). The
    // folded list's own last line is the line above it.
    const line = screen.getByText(/^Not on record yet:/)
    expect(column('facts').nextElementSibling).toBe(line)
    expect(column('work').parentElement?.lastElementChild).toBe(line)
    expect(column('facts')).toHaveAttribute('data-folded')
    expect(line).toHaveClass('[[data-folded]:not(:empty)+&]:border-t-0')
  })

  it('opens a folded part with a tap or the keyboard, and folds it again', async () => {
    asPhone()
    mockApi({})
    const { user } = renderWithProviders(<CompanyView company={full()} today={TODAY} />)
    const about = screen.getByRole('button', { name: 'About' })
    await user.click(about)
    expect(about).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/A made-up financial services firm/)).toBeVisible()
    expect(screen.getByRole('link', { name: /^northwind\.example\.com/ })).toBeVisible()
    // The others stay as they were: each part folds by itself.
    expect(screen.getByRole('button', { name: 'Offices' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )

    await user.tab()
    expect(screen.getByRole('link', { name: /^northwind\.example\.com/ })).toHaveFocus()
    await user.tab()
    const offices = screen.getByRole('button', { name: 'Offices' })
    expect(offices).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(offices).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Level 5, 1 Sample Street, Melbourne')).toBeVisible()
    expect(screen.getByText('Lease end')).toBeVisible()
    await user.keyboard(' ')
    expect(offices).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Level 5, 1 Sample Street, Melbourne')).toBeNull()
    expect(offices).toHaveFocus()

    await user.click(about)
    expect(screen.queryByText(/A made-up financial services firm/)).toBeNull()
  })

  it('gives a finger 44px on what it taps inside the parts', async () => {
    asPhone()
    mockApi({})
    const long = 'Northwind is a made-up firm that looks after superannuation funds. '.repeat(6)
    const { user } = renderWithProviders(
      <CompanyView company={full()} today={TODAY} onPrep={() => undefined} />,
    )
    await user.click(screen.getByRole('button', { name: 'About' }))
    expect(screen.getByRole('link', { name: /^northwind\.example\.com/ })).toHaveClass(
      'touch:min-h-11',
    )
    await user.click(screen.getByRole('button', { name: 'Growth' }))
    expect(screen.getByText('Show the months')).toHaveClass('touch:py-3')
    await user.click(screen.getByRole('button', { name: 'Lead Finder' }))
    expect(screen.getByRole('link', { name: 'Open the lead card' })).toHaveClass('touch:min-h-11')
    expect(screen.getByRole('button', { name: /^Prep a call\s*with Dana Sample$/ })).toHaveClass(
      'touch:h-11',
    )
    // "More" under a long text: 44px each way.
    renderWithProviders(<CallNote text={long} lines={2} about="of the call note" />)
    expect(screen.getByRole('button', { name: /^More\s*of the call note$/ })).toHaveClass(
      'touch:h-11',
      'touch:min-w-11',
    )
  })

  it("wraps a deal's HubSpot link and a news line on a narrow phone, with nothing cut short", () => {
    asPhone()
    mockApi({})
    const [deal] = company().deals
    renderWithProviders(
      <CompanyView
        company={full({
          deals: deal ? [{ ...deal, hubspot_url: 'https://app.hubspot.example/deal/501' }] : [],
          notes: [
            {
              text: 'Northwind to merge with a made-up fund.',
              url: 'https://news.example.test/story',
              date: '2026-12-11',
              found_by: 'lead_finder',
            },
          ],
        })}
        today={TODAY}
      />,
    )
    // At 360px the link's two parts go one under the other (it was cut off with "…").
    const link = screen.getByRole('link', { name: /^Open the deal in HubSpot/ })
    expect(link).toHaveClass('flex-wrap', 'touch:min-h-11')
    expect(within(link).getByText('Open the deal in HubSpot')).toHaveClass(
      '[overflow-wrap:anywhere]',
    )
    // The news line keeps a gap between its lines, so the words under the link leave it 44px.
    const source = screen.getByRole('link', { name: /^news\.example\.test/ })
    expect(source.parentElement).toHaveClass('flex-wrap', 'gap-y-1')
  })

  it('shows the facts open, with no fold, on a tablet and a laptop', () => {
    asWidth(768)
    mockApi({})
    renderWithProviders(<CompanyView company={full()} today={TODAY} />)
    for (const name of ['About', 'Offices', 'Growth', 'Lead Finder']) {
      const heading = screen.getByRole('heading', { level: 3, name })
      expect(within(heading).queryByRole('button')).toBeNull()
    }
    expect(screen.getByText(/A made-up financial services firm/)).toBeVisible()
    expect(screen.getByText('Level 5, 1 Sample Street, Melbourne')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open the lead card' })).toBeVisible()
  })

  it('has no line above the first part under the boxes, and no empty facts column', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={company()} today={TODAY} />)
    expect(column('work')).toHaveClass('*:first:border-t-0', '*:first:pt-0')
    // The facts are under the boxes only when the columns are side by side.
    expect(column('facts')).toHaveClass(
      'company-wide:*:first:border-t-0',
      'company-wide:*:first:pt-0',
      'empty:hidden',
    )
  })
})
