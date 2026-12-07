/**
 * Leads that worked, under Reporting's BD pipeline (PLAN-V35 T5-6, choice 37), against the fake
 * server. "Not enough data yet" until three months are saved, with how many are; then what was
 * sent, met and won, the lines (marked when AI wrote them), what to look for more, and three
 * tables where a small group says it is too small. A tab on one screen, asked for only when it
 * opens; a card on a phone. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { closeCard } from '@/apps/assistant/card/store'
import { asLaptop, asPhone } from '@/test/screen'
import { stopDrafts } from './draft-queue'
import { asked, problem } from './fake-server'
import { BD, BD_MODULE, listOf, SALES, SALES_MODULE } from './fixtures'
import { LEADS_NOT_ENOUGH, LEADS_READY, type HelperAnswers } from './helper-fixtures'
import {
  LEADS_WORKED,
  lookForLine,
  monthsSavedWords,
  notEnoughLine,
  withinWords,
} from './leads-worked-words'
import { ADMIN, renderAt, shown } from './test-page'

afterEach(() => {
  stopDrafts()
  closeCard()
  window.localStorage.clear()
})

const PATH = '/dashboards/bd/leads-worked'

function open(leadsWorked?: HelperAnswers['leadsWorked']) {
  return renderAt('/reporting/bd', {
    me: ADMIN,
    list: listOf([BD_MODULE, SALES_MODULE]),
    helpers: leadsWorked === undefined ? {} : { leadsWorked },
  })
}

/** The card on a page that scrolls: a region named by its title. */
async function card(): Promise<HTMLElement> {
  await shown(BD.question)
  return screen.findByRole('region', { name: LEADS_WORKED }, { timeout: 5000 })
}

function slot(box: HTMLElement, name: string): HTMLElement {
  const found = box.querySelector<HTMLElement>(`[data-slot="${name}"]`)
  if (!found) throw new Error(`No ${name} here.`)
  return found
}

function tableOf(box: HTMLElement, name: string): HTMLElement {
  return within(box).getByRole('table', { name })
}

function rowOf(table: HTMLElement, name: string): HTMLElement {
  return within(table).getByRole('row', { name: new RegExp(`^${name}`) })
}

describe('Leads that worked, not enough data yet', () => {
  it('says so, with the months saved of the months it needs, and ranks nothing', async () => {
    open(LEADS_NOT_ENOUGH)
    const box = await card()
    const body = await waitFor(() => slot(box, 'leads-worked'))
    expect(body).toHaveAttribute('data-status', 'not_enough')
    expect(within(body).getByText('Not enough data yet')).toBeInTheDocument()
    expect(
      within(body).getByText('1 of the 3 months it needs is saved so far.'),
    ).toBeInTheDocument()
    // The server's own line says the same thing: it isn't said twice.
    expect(within(body).queryByText(/is counted\.$/)).toBeNull()
    // No table, no totals and no suggestions before there is enough.
    expect(within(box).queryByRole('table')).toBeNull()
    expect(box.querySelector('[data-slot="leads-worked-totals"]')).toBeNull()
    expect(box.querySelector('[data-slot="look-for"]')).toBeNull()
    // How it is counted still shows, in the server's words.
    expect(slot(box, 'leads-worked-how')).toHaveTextContent('A lead worked when its company')
  })

  it('is what a server with no month saved shows', async () => {
    open()
    const box = await card()
    await waitFor(() => {
      expect(slot(box, 'leads-worked')).toHaveAttribute('data-status', 'not_enough')
    })
  })

  it('counts the months in plain words', () => {
    expect(monthsSavedWords(0, 3)).toBe('0 of the 3 months it needs are saved so far.')
    expect(monthsSavedWords(1, 3)).toBe('1 of the 3 months it needs is saved so far.')
    expect(monthsSavedWords(2, 3)).toBe('2 of the 3 months it needs are saved so far.')
  })
})

describe('Leads that worked, ready', () => {
  it('shows what was sent, met and won, over the months counted', async () => {
    open(LEADS_READY)
    const box = await card()
    const body = await waitFor(() => slot(box, 'leads-worked'))
    expect(body).toHaveAttribute('data-status', 'ready')
    expect(within(body).getByText('July 2026 to October 2026')).toBeInTheDocument()
    const totals = slot(box, 'leads-worked-totals')
    const names = Array.from(totals.querySelectorAll('dt')).map((one) => one.textContent)
    const values = Array.from(totals.querySelectorAll('dd')).map((one) => one.textContent)
    expect(names).toEqual(['Leads sent to HubSpot', 'Met within 4 weeks', 'Deal within 4 weeks'])
    expect(values).toEqual(['56', '15', '3'])
  })

  it('shows the lines, marked as written by AI', async () => {
    open(LEADS_READY)
    const box = await card()
    const lines = await waitFor(() => slot(box, 'leads-worked-lines'))
    const items = within(lines).getAllByRole('listitem')
    expect(items.map((one) => one.textContent)).toEqual(LEADS_READY.lines)
    expect(within(lines).getByText('Written by AI')).toBeInTheDocument()
    expect(within(lines).getByText(/^As of 1 Dec/)).toBeInTheDocument()
  })

  it("shows code's own lines with no mark, and why AI didn't write them", async () => {
    const reason = 'AI was busy, so these lines are counted by code.'
    open({ ...LEADS_READY, ai_written: false, reason })
    const box = await card()
    const lines = await waitFor(() => slot(box, 'leads-worked-lines'))
    expect(within(lines).queryByText('Written by AI')).toBeNull()
    expect(within(lines).getByText(reason)).toBeInTheDocument()
  })

  it('lists what the Lead Finder should look for more, in order', async () => {
    open(LEADS_READY)
    const box = await card()
    const look = await waitFor(() => slot(box, 'look-for'))
    expect(
      within(look).getByRole('heading', { name: 'What the Lead Finder should look for more' }),
    ).toBeInTheDocument()
    expect(
      within(look)
        .getAllByRole('listitem')
        .map((one) => one.textContent),
    ).toEqual(['Fast growth, a sign', 'Web search, a source'])
  })

  it('has a table by source, by sign and by industry, each with real heads', async () => {
    open(LEADS_READY)
    const box = await card()
    const source = await waitFor(() => tableOf(box, 'By source'))
    expect(
      within(source)
        .getAllByRole('columnheader')
        .map((one) => one.textContent),
    ).toEqual(['By source', 'Sent', 'Met', 'Deals', 'Met share'])
    const web = rowOf(source, 'Web search')
    expect(
      within(web)
        .getAllByRole('cell')
        .map((one) => one.textContent),
    ).toEqual(['30', '12', '3', '40%'])
    expect(within(tableOf(box, 'By sign')).getAllByRole('rowheader')).toHaveLength(3)
    // No lead came from an industry search: the table's place says so, in words.
    expect(within(box).queryByRole('table', { name: 'By industry' })).toBeNull()
    expect(within(box).getByRole('heading', { name: 'By industry' })).toBeInTheDocument()
    expect(
      within(box).getByText('No lead has come from an industry search yet.'),
    ).toBeInTheDocument()
  })

  it('says a small group is too small, and gives it no share', async () => {
    open(LEADS_READY)
    const box = await card()
    const source = await waitFor(() => tableOf(box, 'By source'))
    const small = rowOf(source, 'Newsletters')
    expect(small).toHaveAttribute('data-enough', 'false')
    expect(slot(small, 'too-small')).toHaveTextContent('Only 3 leads: too few to judge.')
    const cells = within(small).getAllByRole('cell')
    expect(cells.map((one) => one.textContent)).toEqual(['3', '0', '0', 'Too few to judge'])
    // A group of 2 that both met is not "100%": it is too few to judge.
    const two = rowOf(tableOf(box, 'By sign'), 'New CEO')
    expect(two).not.toHaveTextContent('100%')
    expect(slot(two, 'too-small')).toBeInTheDocument()
    // A group big enough has no such line.
    expect(rowOf(source, 'Property Daily').querySelector('[data-slot="too-small"]')).toBeNull()
  })

  it('uses its own words when the server gives a small group no line', async () => {
    const [web, daily, letters] = LEADS_READY.by_source
    if (!web || !daily || !letters) throw new Error('The sample has three sources.')
    open({ ...LEADS_READY, by_source: [web, daily, { ...letters, note: null }] })
    const box = await card()
    const source = await waitFor(() => tableOf(box, 'By source'))
    expect(slot(rowOf(source, 'Newsletters'), 'too-small')).toHaveTextContent(
      'Fewer than 5 leads: too few to judge.',
    )
  })

  it('marks the best group of a table in words, once', async () => {
    open(LEADS_READY)
    const box = await card()
    const source = await waitFor(() => tableOf(box, 'By source'))
    expect(within(source).getAllByText('Best share')).toHaveLength(1)
    expect(within(rowOf(source, 'Web search')).getByText('Best share')).toBeInTheDocument()
    const sign = tableOf(box, 'By sign')
    expect(within(rowOf(sign, 'Fast growth')).getByText('Best share')).toBeInTheDocument()
  })

  it('says how long a lead has in weeks, or in days', () => {
    expect(withinWords(28)).toBe('4 weeks')
    expect(withinWords(7)).toBe('1 week')
    expect(withinWords(60)).toBe('60 days')
  })
})

describe('Leads that worked, its states', () => {
  it('says it is loading, by name, until the answer comes', async () => {
    const { server } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([BD_MODULE]),
      helpers: { leadsWorked: LEADS_READY },
      stall: ['leads-worked'],
    })
    const box = await card()
    expect(await within(box).findByText('Loading the leads that worked.')).toBeInTheDocument()
    expect(box.querySelector('[data-slot="leads-worked"]')).toBeNull()
    // The report around it doesn't wait for it.
    expect(screen.getByRole('region', { name: BD.question })).toBeInTheDocument()
    expect(asked(server, 'GET', PATH)).toHaveLength(1)
  })

  it('says it could not be loaded, with a way to try again, and the report still shows', async () => {
    const { user, server } = open(
      problem(500, 'Something went wrong', 'The server had a problem.', 'server_error'),
    )
    const box = await card()
    expect(
      await within(box).findByText('Leads that worked could not be loaded.'),
    ).toBeInTheDocument()
    // The report around it is whole.
    expect(screen.getByRole('region', { name: BD.question })).toBeInTheDocument()
    const before = asked(server, 'GET', PATH).length
    await user.click(within(box).getByRole('button', { name: /Try again/ }))
    await waitFor(() => {
      expect(asked(server, 'GET', PATH).length).toBeGreaterThan(before)
    })
  })

  it('only reads: opening it sends nothing', async () => {
    const { server } = open(LEADS_READY)
    const box = await card()
    await waitFor(() => slot(box, 'leads-worked'))
    expect(server.sent.filter((one) => one.method !== 'GET')).toEqual([])
  })

  it('is on the BD pipeline only', async () => {
    const { server } = renderAt('/reporting/sales', {
      me: ADMIN,
      list: listOf([BD_MODULE, SALES_MODULE]),
      helpers: { leadsWorked: LEADS_READY },
    })
    await shown(SALES.question)
    expect(screen.queryByRole('region', { name: LEADS_WORKED })).toBeNull()
    expect(asked(server, 'GET', PATH)).toEqual([])
  })
})

describe('Leads that worked, on one screen and on a phone', () => {
  it('is a tab on one screen, asked for only when the tab opens', async () => {
    asLaptop()
    const { user, server } = open(LEADS_READY)
    await shown(BD.question)
    const tabs = within(screen.getByRole('tablist', { name: 'Charts' }))
    const tab = tabs.getByRole('tab', { name: LEADS_WORKED })
    expect(tab).toHaveAttribute('aria-selected', 'false')
    expect(asked(server, 'GET', PATH)).toEqual([])
    await user.click(tab)
    await waitFor(() => {
      expect(document.querySelector('[data-slot="leads-worked"]')).toHaveAttribute(
        'data-status',
        'ready',
      )
    })
    expect(asked(server, 'GET', PATH)).toHaveLength(1)
    expect(screen.getByRole('table', { name: 'By source' })).toBeInTheDocument()
  })

  it('opens from the keyboard', async () => {
    asLaptop()
    const { user } = open(LEADS_NOT_ENOUGH)
    await shown(BD.question)
    const tabs = within(screen.getByRole('tablist', { name: 'Charts' }))
    tabs.getByRole('tab', { selected: true }).focus()
    // The third tab: the funnel, the reps, then Leads that worked (the weekly reports are last).
    await user.keyboard('{ArrowRight}{ArrowRight}')
    const tab = tabs.getByRole('tab', { name: LEADS_WORKED })
    await waitFor(() => {
      expect(tab).toHaveAttribute('aria-selected', 'true')
    })
    expect(tab).toHaveFocus()
    expect(await screen.findByText('Not enough data yet')).toBeInTheDocument()
  })

  it('is a card of its own on a phone, with every table', async () => {
    asPhone()
    open(LEADS_READY)
    const box = await card()
    await waitFor(() => tableOf(box, 'By source'))
    expect(screen.queryByRole('tablist', { name: 'Charts' })).toBeNull()
    expect(within(box).getAllByRole('table')).toHaveLength(2)
  })
})

describe("Leads that worked, the Search log's line", () => {
  it('names what to look for more', () => {
    expect(lookForLine(['Fast growth'])).toBe(
      'Leads that worked says to look for more of: Fast growth.',
    )
    expect(lookForLine(['Fast growth', 'Web search'])).toBe(
      'Leads that worked says to look for more of: Fast growth and Web search.',
    )
    expect(lookForLine(['Fast growth', 'Web search', 'Law firms'])).toBe(
      'Leads that worked says to look for more of: Fast growth, Web search and Law firms.',
    )
    expect(lookForLine([])).toBe('')
  })

  it('says when there is not enough yet', () => {
    expect(notEnoughLine('Not enough data yet')).toBe('Leads that worked: Not enough data yet.')
    expect(notEnoughLine(null)).toBe('Leads that worked: Not enough data yet.')
  })
})
