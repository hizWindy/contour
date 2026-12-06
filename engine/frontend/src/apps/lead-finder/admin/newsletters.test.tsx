/**
 * Admin, Newsletters (PLAN-V34 T3-4, choices 21 and 24), against a fake server: the list with
 * made-up outlets (on and off; read today, yesterday, earlier and never; a property one), the
 * empty list, the outlets file's problem and a failed load. Read only: it only ever asks. The
 * outlets' names are made up.
 */
import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NewsletterList, NewsletterOut } from '@/api/hooks/newsletters'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import AdminNewslettersTab from './newsletters'
import {
  countsWords,
  EMPTY_NEXT,
  EMPTY_TITLE,
  kindWords,
  lastReadWords,
  NEWSLETTERS,
  OFF,
  ON,
  PROPERTY_NOTE,
  SWITCH_ON_LINE,
} from './newsletters-words'

const PATH = '/api/v1/sources/newsletters'
const TODAY = '2026-12-06'
/** 6:30 am in Melbourne (UTC+11 in December) on 6 Dec, 5 Dec and 2 Dec 2026. */
const TODAY_0630 = '2026-12-05T19:30:00Z'
const YESTERDAY_0630 = '2026-12-04T19:30:00Z'
const EARLIER_0630 = '2026-12-01T19:30:00Z'

const GROWTH: NewsletterOut = {
  id: 'sample_growth',
  name: 'Sample Growth Daily',
  kind: 'growth',
  covers: null,
  on: true,
  last_read_at: TODAY_0630,
  items_30_days: 12,
  companies_30_days: 2,
}
const CITY: NewsletterOut = {
  id: 'perth_sample',
  name: 'Perth Sample Business',
  kind: 'city',
  covers: 'Perth',
  on: true,
  last_read_at: YESTERDAY_0630,
  items_30_days: 1,
  companies_30_days: 0,
}
const TRADE: NewsletterOut = {
  id: 'northwind_wire',
  name: 'Northwind Insurance Wire',
  kind: 'trade',
  covers: 'insurance',
  on: false,
  last_read_at: null,
  items_30_days: 0,
  companies_30_days: 0,
}
const PROPERTY: NewsletterOut = {
  id: 'sample_property',
  name: 'Sample Property Weekly',
  kind: 'property',
  covers: 'Melbourne',
  on: true,
  last_read_at: EARLIER_0630,
  items_30_days: 5,
  companies_30_days: 1,
}

const LIST: NewsletterList = { days: 30, items: [GROWTH, CITY, TRADE, PROPERTY], problem: null }
const FILE_PROBLEM = "The newsletters' outlets file can't be read. A developer needs to fix it."

function serve(answer: NewsletterList | Response): Call[] {
  return mockApi({ [PATH]: answer instanceof Response ? () => answer : answer })
}

function row(name: string): HTMLElement {
  const list = screen.getByRole('list', { name: NEWSLETTERS })
  const item = within(list)
    .getAllByRole('listitem')
    .find((candidate) => within(candidate).queryByText(name))
  if (!item) throw new Error(`No row for ${name}`)
  return item
}

beforeEach(() => {
  // 6 Dec 2026, 2 pm in Melbourne: "today" for the last reads.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T03:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Admin, Newsletters (PLAN-V34 T3-4)', () => {
  it("lists each newsletter in the file's order: On or Off, its kind, its last read and its 30 days", async () => {
    const calls = serve(LIST)
    renderWithProviders(<AdminNewslettersTab />)

    const list = await screen.findByRole('list', { name: NEWSLETTERS })
    expect(screen.getByRole('heading', { level: 2, name: NEWSLETTERS })).toBeInTheDocument()
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('data-outlet')),
    ).toEqual(['sample_growth', 'perth_sample', 'northwind_wire', 'sample_property'])

    const growth = row('Sample Growth Daily')
    expect(within(growth).getByText(ON)).toBeInTheDocument()
    expect(growth).toHaveTextContent('Growth news for all of Australia')
    expect(growth).toHaveTextContent('Last read 6:30 am. 12 items, 2 companies in 30 days.')

    const city = row('Perth Sample Business')
    expect(within(city).getByText(ON)).toBeInTheDocument()
    expect(city).toHaveTextContent('City news for Perth')
    expect(city).toHaveTextContent('Last read yesterday, 6:30 am. 1 item, no companies in 30 days.')

    const trade = row('Northwind Insurance Wire')
    expect(within(trade).getByText(OFF)).toBeInTheDocument()
    expect(trade).toHaveTextContent('Trade news for insurance')
    expect(trade).toHaveTextContent('Never read. No items in 30 days.')

    // Property news brings no company into a run (choice 24), and only its row says so.
    const property = row('Sample Property Weekly')
    expect(property).toHaveTextContent('Property news for Melbourne')
    expect(property).toHaveTextContent('Last read 2 Dec, 6:30 am. 5 items, 1 company in 30 days.')
    expect(within(property).getByText(PROPERTY_NOTE)).toBeInTheDocument()
    expect(screen.getAllByText(PROPERTY_NOTE)).toHaveLength(1)

    // Each On or Off has its icon, so colour is never the only sign.
    for (const item of within(list).getAllByRole('listitem')) {
      expect(item.querySelector('[data-slot="badge"] svg')).not.toBeNull()
    }

    // Read only: no switch and no button. Switching one on is done at the laptop (choice 21).
    expect(screen.queryAllByRole('switch')).toEqual([])
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(screen.getByText(SWITCH_ON_LINE)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Schedules' })).toHaveAttribute(
      'href',
      '/admin/schedules',
    )
    expect(screen.queryByText(FILE_PROBLEM)).toBeNull()
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([`GET ${PATH}`])
  })

  it('says so in plain words when no newsletter is set up', async () => {
    serve({ days: 30, items: [], problem: null })
    renderWithProviders(<AdminNewslettersTab />)

    expect(await screen.findByRole('heading', { name: EMPTY_TITLE })).toBeInTheDocument()
    expect(screen.getByText(EMPTY_NEXT)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: NEWSLETTERS })).toBeNull()
  })

  it("shows the outlets file's problem in place of the list, and not the empty words", async () => {
    serve({ days: 30, items: [], problem: FILE_PROBLEM })
    renderWithProviders(<AdminNewslettersTab />)

    expect(await screen.findByText(FILE_PROBLEM)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: NEWSLETTERS })).toBeNull()
    expect(screen.queryByText(EMPTY_TITLE)).toBeNull()
    expect(screen.queryByText(SWITCH_ON_LINE)).toBeNull()
  })

  it("says the list couldn't be loaded, with Try again", async () => {
    serve(
      Response.json(
        { title: 'The engine had a problem', status: 500, code: 'internal' },
        { status: 500 },
      ),
    )
    renderWithProviders(<AdminNewslettersTab />)

    expect(await screen.findByText("The newsletters couldn't be loaded.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})

describe('the Newsletters words (PLAN-V34 "Words on screen")', () => {
  it('say the plan’s words, with its example numbers', () => {
    expect([NEWSLETTERS, ON, OFF]).toEqual(['Newsletters', 'On', 'Off'])
    expect(lastReadWords(TODAY_0630, TODAY)).toBe('Last read 6:30 am')
    expect(countsWords(12, 2, 30)).toBe('12 items, 2 companies in 30 days')
  })

  it('read a last read, a count and a kind in plain words', () => {
    expect(lastReadWords(YESTERDAY_0630, TODAY)).toBe('Last read yesterday, 6:30 am')
    expect(lastReadWords(EARLIER_0630, TODAY)).toBe('Last read 2 Dec, 6:30 am')
    expect(lastReadWords('2025-11-30T19:30:00Z', TODAY)).toBe('Last read 1 Dec 2025, 6:30 am')
    expect(lastReadWords(null, TODAY)).toBe('Never read')
    expect(countsWords(1, 1, 30)).toBe('1 item, 1 company in 30 days')
    expect(countsWords(4, 0, 30)).toBe('4 items, no companies in 30 days')
    expect(countsWords(0, 0, 30)).toBe('No items in 30 days')
    expect(kindWords('national', null)).toBe('National news for all of Australia')
    expect(kindWords('trade', ' clean energy ')).toBe('Trade news for clean energy')
    expect(kindWords('growth', '')).toBe('Growth news for all of Australia')
  })
})
