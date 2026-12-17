/**
 * One screen (PLAN-V31 choice 28, T4-1), against the fake server, at a laptop's size: the title's
 * row holds the tabs and Whose numbers; the answer and the quick actions share one strip; 4 compact
 * KPI cards; the main chart open, the side chart a tab drawn only on a click; the top 3 of Do
 * next, with "See all 8" opening every row in a side panel. A phone keeps the page that scrolls.
 * Whether it truly fits 1280 by 800 is the browser's check (`scripts/one-screen.js`). Made-up
 * names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { closeCard, openedCard } from '@/apps/assistant/card/store'
import type { DashboardOut, DashboardRow } from '@/api/types'
import { asLaptop, asPhone } from '@/test/screen'
import { CARD_CODING_MODULE } from './card-coding-fixtures'
import { CLAIMS_MODULE } from './claims-fixtures'
import { stopDrafts } from './draft-queue'
import {
  BD,
  BD_MODULE,
  CALL_ROW,
  FOLLOW_UP_ROW,
  FOLLOW_UP_ROWS,
  FUNNEL,
  listOf,
  OPEN_DEAL_ROW,
  OVERVIEW_MODULE,
  PRE_READ_ROW,
  REPS,
  SALES,
  SALES_MODULE,
} from './fixtures'
import { LEADS_WORKED } from './leads-worked-words'
import { OPS_MODULE } from './ops-fixtures'
import { STRATEGY_MODULE } from './strategy-fixtures'
import { ADMIN, renderAt, shown } from './test-page'

afterEach(() => {
  stopDrafts()
  closeCard()
  window.localStorage.clear()
})

const LONG_NAME = 'Northwind Harbour Logistics and Cold Storage Services Pty Ltd'

/** A lead not called yet, under another made-up name. */
function called(id: string, name: string): DashboardRow {
  return {
    ...CALL_ROW,
    key: `call:${id}`,
    company: { ...CALL_ROW.company, hubspot_id: id, name },
  }
}

/** BD with 8 rows in Do next, as many as the server sends, one with a long name. */
const BD_EIGHT: DashboardOut = {
  ...BD,
  do_next: [
    PRE_READ_ROW,
    ...FOLLOW_UP_ROWS,
    OPEN_DEAL_ROW,
    CALL_ROW,
    called('310', LONG_NAME),
    called('311', 'Sample Ridge'),
  ],
}

const ALL = listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE])

function kpiCards(): HTMLElement[] {
  return screen.getAllByRole('group').filter((one) => one.dataset.slot === 'kpi-card')
}

function header(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-slot=page-header]')
  if (!found) throw new Error('no page header')
  return found
}

/** The Do next card on screen, named by its title. */
function doNext(): HTMLElement {
  return screen.getByRole('region', { name: /^Do next/ })
}

/** The rows a list shows. */
function rowsIn(box: HTMLElement): string[] {
  return [...box.querySelectorAll<HTMLElement>('[data-item]')].map((row) => row.dataset.item ?? '')
}

describe('the BD pipeline on one screen', () => {
  it('puts the tabs and Whose numbers in the title’s row, and the quick actions on the answer’s strip', async () => {
    asLaptop()
    renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    const question = await shown(BD.question)
    expect(within(header()).getByRole('heading', { level: 1, name: 'Reporting' })).toBeVisible()
    expect(within(header()).getByRole('navigation', { name: 'Reporting' })).toBeInTheDocument()
    expect(within(header()).getByRole('radiogroup', { name: 'Whose numbers' })).toBeInTheDocument()
    // The answer, then the quick actions, in the same strip.
    expect(question).toHaveTextContent(
      'Not yet. 3 of 8 first meetings booked. Leads stall after the first call.',
    )
    expect(within(question).getByRole('group', { name: 'Quick actions' })).toBeInTheDocument()
    // 4 compact numbers, each still telling a screen reader all it knows.
    const cards = kpiCards()
    expect(cards).toHaveLength(4)
    for (const card of cards) expect(card).toHaveAttribute('data-compact')
    const [first] = cards
    expect(first).toHaveTextContent('Target 8: 4 a rep a month, 2 reps')
    expect(first).toHaveTextContent('Up 1 on the 30 days before')
    expect(within(first ?? document.body).getByText('Behind')).toBeInTheDocument()
  })

  it("keeps all 7 of a Platform admin's reports in the title's row, in the server's order", async () => {
    asLaptop()
    const every = [
      OVERVIEW_MODULE,
      BD_MODULE,
      SALES_MODULE,
      CLAIMS_MODULE,
      CARD_CODING_MODULE,
      OPS_MODULE,
      STRATEGY_MODULE,
    ]
    renderAt('/reporting/bd', { me: ADMIN, list: listOf(every) })
    await shown(BD.question)
    // One line at 1280px is the browser's check (`scripts/one-screen.js`): the tabs scroll sideways.
    const tabs = within(header()).getByRole('navigation', { name: 'Reporting' })
    const links = within(tabs).getAllByRole('link')
    expect(links.map((link) => link.dataset.module)).toEqual(every.map((module) => module.key))
    expect(within(tabs).getByRole('link', { current: 'page' })).toHaveAttribute('data-module', 'bd')
    expect(header().querySelector('[data-slot=title-row]')).toContainElement(tabs)
    expect(within(header()).getByRole('radiogroup', { name: 'Whose numbers' })).toBeInTheDocument()
  })

  it('opens on the funnel, and draws the side chart only when its tab is clicked', async () => {
    asLaptop()
    const { user } = renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    await shown(BD.question)
    const tabs = within(screen.getByRole('tablist', { name: 'Charts' }))
    expect(tabs.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      FUNNEL.title,
      REPS.title,
      LEADS_WORKED,
      // Everyone's past weekly reports (PLAN-V35 T5-2, `team-weeks.test.tsx`).
      'Weekly reports',
    ])
    expect(tabs.getByRole('tab', { name: FUNNEL.title })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: /^Called: 8 leads/ })).toBeInTheDocument()
    // The side chart isn't drawn yet.
    expect(screen.queryByRole('button', { name: /^Jo Sample: 2\./ })).toBeNull()
    await user.click(tabs.getByRole('tab', { name: REPS.title }))
    expect(await screen.findByRole('button', { name: /^Jo Sample: 2\./ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Called: 8 leads/ })).toBeNull()
  })

  it('lists a picked step at a glance with its Draft all, and lets it go when the other chart opens', async () => {
    asLaptop()
    const { user } = renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    await shown(BD.question)
    await user.click(screen.getByRole('button', { name: /^Called: 8 leads/ }))
    expect(
      within(doNext()).getByRole('heading', { level: 3, name: /^Called, no meeting yet/ }),
    ).toBeInTheDocument()
    expect(within(doNext()).getByRole('button', { name: /^Draft all 3/ })).toHaveClass('bg-primary')
    expect(rowsIn(doNext())).toEqual(FOLLOW_UP_ROWS.map((row) => row.key))
    await user.click(screen.getByRole('tab', { name: REPS.title }))
    // Back to Do next: the step is let go.
    await waitFor(() => {
      expect(rowsIn(doNext())).toEqual([PRE_READ_ROW.key, FOLLOW_UP_ROW.key, OPEN_DEAL_ROW.key])
    })
  })

  it('shows the top 3 of Do next, and See all 8 opens every row, grouped, in a side panel', async () => {
    asLaptop()
    const { user } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: ALL,
      modules: { bd: BD_EIGHT },
    })
    await shown(BD.question)
    expect(rowsIn(doNext())).toEqual(BD_EIGHT.do_next.slice(0, 3).map((row) => row.key))
    // A row at a glance has its most likely button only.
    const glance = within(doNext())
    expect(
      glance.getByRole('button', { name: 'Draft a follow-up, Sample Logistics Pty Ltd' }),
    ).toBeInTheDocument()
    expect(glance.queryByRole('button', { name: /^Set a reminder/ })).toBeNull()

    await user.click(glance.getByRole('button', { name: 'See all 8' }))
    const panel = await screen.findByRole('dialog', { name: /^Do next/ })
    expect(rowsIn(panel)).toEqual(BD_EIGHT.do_next.map((row) => row.key))
    expect(
      within(panel)
        .getAllByRole('heading', { level: 3 })
        .map((one) => one.textContent),
    ).toEqual([
      'Pre-reads to draft, 1',
      'Waiting for a follow-up, 3',
      'Met, no deal yet, 1',
      'Not called yet, 3',
    ])
    // Every button of a row is there.
    expect(
      within(panel).getByRole('button', { name: 'Set a reminder, Sample Logistics Pty Ltd' }),
    ).toBeInTheDocument()
    // A click there closes the panel: the click's own flow takes over.
    await user.click(
      within(panel).getByRole('button', { name: 'Draft a follow-up, Sample Logistics Pty Ltd' }),
    )
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /^Do next/ })).toBeNull()
    })
    expect(openedCard()?.kind).toBe('draft')
  })

  it('ends a long name with "..." at a glance, whole on hover and to a screen reader', async () => {
    asLaptop()
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: ALL,
      modules: { bd: { ...BD_EIGHT, do_next: [called('310', LONG_NAME), CALL_ROW] } },
    })
    await shown(BD.question)
    // The name's line ends with "..." when too long, and says the whole name on hover.
    const line = within(doNext()).getByText(LONG_NAME).closest('p')
    expect(line).toHaveClass('truncate')
    expect(line).toHaveAttribute('title', LONG_NAME)
    expect(
      within(doNext()).getByRole('link', { name: `Call now, ${LONG_NAME}` }),
    ).toBeInTheDocument()
    // Two rows: nothing more to see.
    expect(within(doNext()).queryByRole('button', { name: /^See all/ })).toBeNull()
  })
})

describe('the Sales pipeline on one screen', () => {
  it('opens on the money won, with the stages a tab beside it', async () => {
    asLaptop()
    const { user } = renderAt('/reporting/sales', { me: ADMIN, list: ALL })
    await shown(SALES.question)
    const tabs = within(screen.getByRole('tablist', { name: 'Charts' }))
    const [won, stages] = tabs.getAllByRole('tab')
    expect(won).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: /deals won this quarter/i })).toBeInTheDocument()
    if (!stages) throw new Error('no stages tab')
    await user.click(stages)
    expect(await screen.findByRole('group', { name: 'Open deals by stage' })).toBeInTheDocument()
    expect(kpiCards()).toHaveLength(4)
  })
})

describe('on a phone', () => {
  it('keeps the page that scrolls: the charts one under another, and Do next whole', async () => {
    asPhone()
    renderAt('/reporting/bd', { me: ADMIN, list: ALL, modules: { bd: BD_EIGHT } })
    await shown(BD.question)
    expect(screen.queryByRole('tablist', { name: 'Charts' })).toBeNull()
    expect(screen.getByRole('region', { name: REPS.title })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^See all/ })).toBeNull()
    expect(rowsIn(doNext())).toEqual(BD_EIGHT.do_next.map((row) => row.key))
    for (const card of kpiCards()) expect(card).not.toHaveAttribute('data-compact')
    // The tabs keep their own row, under the title.
    expect(within(header()).queryByRole('navigation', { name: 'Reporting' })).toBeNull()
  })
})
