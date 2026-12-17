/**
 * The Strategy meeting report (PLAN-V38 T7-1) against the fake server (`fake-server.ts`,
 * `strategy-fixtures.ts`): its four cards ("6 of 8" is the server's number and its target), each
 * card's name opening the list behind it, the sections and the dates that slipped as bars that
 * open the tab, Do next by why, "Not enough meetings yet" before the first meeting, and the whole
 * team only. Without either of the tab's ticks the server sends the same numbers with no address,
 * and the page shows them with no link. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { asLaptop, asPhone } from '@/test/screen'
import { asked, meAs } from './fake-server'
import { BD_MODULE, listOf, OVERVIEW, OVERVIEW_MODULE, SALES_MODULE } from './fixtures'
import { kpiOf, linkBarsOf, linkedKpisOf, moneyLinkBarsOf } from './map'
import { isBuilt, moduleName, scopeFor } from './params'
import {
  ACTIONS_ON_TIME,
  QUARTER_TOTAL,
  SECTIONS_READ,
  SLIPPED_READ,
  STRATEGY,
  STRATEGY_FIRST,
  STRATEGY_MODULE,
  STRATEGY_REPORT_ONLY,
  strategyForReader,
  OVERVIEW_WITH_STRATEGY,
} from './strategy-fixtures'
import { ADMIN, renderAt, shown } from './test-page'
import { viewOf } from './views'

afterEach(() => {
  window.localStorage.clear()
})

/** Someone with the report and the tab. */
const WITH_TAB = meAs('staff', ['dashboards.strategy', 'strategy_meeting.join'])

/** Someone with the report alone: the numbers, and no way into the tab. */
const REPORT_ONLY = meAs('staff', ['dashboards.strategy'])

const ONLY_STRATEGY = listOf([STRATEGY_MODULE])

async function strategyShown() {
  return shown(STRATEGY.question)
}

function cards(): HTMLElement[] {
  return screen.getAllByRole('group').filter((one) => one.dataset.slot === 'kpi-card')
}

function card(key: string): HTMLElement {
  const found = cards().find((one) => one.dataset.kpi === key)
  if (!found) throw new Error(`no card ${key}`)
  return found
}

function chart(name: string): HTMLElement {
  return screen.getByRole('region', { name })
}

/** Every link on the page that goes into the Strategy meeting tab. */
function tabLinks(): string[] {
  return screen
    .queryAllByRole('link')
    .map((link) => link.getAttribute('href') ?? '')
    .filter((href) => href.startsWith('/strategy-meeting'))
}

describe('the Strategy meeting report: the mapping', () => {
  it('takes "6 of 8" as a number and its target, and the total as money', () => {
    expect(kpiOf(ACTIONS_ON_TIME)).toMatchObject({
      value: { kind: 'count', value: 6, display: '6' },
      target: {
        value: { kind: 'count', value: 8, display: '8' },
        words: 'All 8 done on time',
      },
      blank: null,
    })
    expect(kpiOf(QUARTER_TOTAL)).toMatchObject({
      value: { kind: 'money', value: '3300000' },
      target: null,
      note: '3 projects, 1 with no value.',
    })
    // Before the first meeting ends: only the server's words.
    const [, slipped] = STRATEGY_FIRST.kpis
    if (!slipped) throw new Error('no card')
    expect(kpiOf(slipped)).toMatchObject({ value: null, blank: 'Not enough meetings yet' })
  })

  it('links each card’s name to the list behind it, and nothing without an address', () => {
    expect(linkedKpisOf(STRATEGY.kpis).map((one) => one.href)).toEqual([
      '/strategy-meeting',
      '/strategy-meeting?changed=1',
      '/strategy-meeting/actions?view=everyone',
      '/strategy-meeting/updates?tab=team',
    ])
    expect(linkedKpisOf(STRATEGY_REPORT_ONLY.kpis).map((one) => one.href)).toEqual([
      null,
      null,
      null,
      null,
    ])
  })

  it('draws the sections as money and the slipped dates in days, each bar opening its page', () => {
    const [sections, slipped] = STRATEGY.charts
    if (sections?.kind !== 'bars' || slipped?.kind !== 'bars') throw new Error('no bars')
    expect(moneyLinkBarsOf(sections).map((bar) => [bar.label, bar.value, bar.href])).toEqual([
      [
        'BD · handover/strategy this quarter',
        { kind: 'money', value: '2100000' },
        '/strategy-meeting',
      ],
      ['BD · handover/strategy next quarter', { kind: 'money', value: '0' }, '/strategy-meeting'],
      ['BD · focus follow-up', { kind: 'money', value: '3000000' }, '/strategy-meeting'],
      [
        'CR · contract this quarter',
        { kind: 'money', value: '1200000' },
        '/strategy-meeting?tab=cr',
      ],
      [
        'CR · contract next quarter',
        { kind: 'money', value: '850000' },
        '/strategy-meeting?tab=cr',
      ],
    ])
    expect(linkBarsOf(slipped).map((bar) => [bar.label, bar.value, bar.href])).toEqual([
      [
        'Northwind store',
        { kind: 'count', value: 57, display: '57 days later' },
        '/strategy-meeting?project=p11&tab=cr',
      ],
      [
        'Northwind fit-out',
        { kind: 'count', value: 10, display: '10 days later' },
        '/strategy-meeting?project=p9',
      ],
    ])
  })

  it('has, for someone without the tab, the report the server sends: no address, no "Click ..."', () => {
    const sent = JSON.stringify(STRATEGY_REPORT_ONLY)
    expect(sent).not.toContain('/strategy-meeting')
    expect(sent).not.toContain('Click')
    expect(STRATEGY_REPORT_ONLY.charts.map((one) => one.how_to_read)).toEqual([
      SECTIONS_READ,
      SLIPPED_READ,
    ])
    expect(STRATEGY_REPORT_ONLY.do_next.map((row) => row.line)).toEqual(
      STRATEGY.do_next.map((row) => row.line),
    )
    // Another report with a chart of the same key is left alone.
    expect(strategyForReader(OVERVIEW)).toEqual(OVERVIEW)
  })

  it('is built, named, and the whole team’s only', () => {
    expect(isBuilt('strategy')).toBe(true)
    expect(moduleName('strategy')).toBe('Strategy meeting')
    expect(viewOf('strategy')?.scoped).toBe(false)
    expect(viewOf('strategy')?.cards(undefined)).toBe(4)
    expect(scopeFor('strategy', 'me')).toBe('team')
  })
})

describe('the Strategy meeting report: the page', () => {
  it('answers the question in the server’s words', async () => {
    renderAt('/reporting/strategy', {
      me: WITH_TAB,
      list: ONLY_STRATEGY,
      modules: { strategy: STRATEGY },
    })
    const question = await strategyShown()
    expect(question).toHaveTextContent(
      "Not yet. This quarter's key projects add up to A$3.3M, down A$300K since 15 Dec.",
    )
    expect(within(question).getByText('Not yet.')).toHaveClass('font-semibold')
    expect(screen.getByRole('heading', { level: 1, name: 'Strategy meeting' })).toBeInTheDocument()
  })

  it('shows four cards, each name opening the list behind its number', async () => {
    renderAt('/reporting/strategy', {
      me: WITH_TAB,
      list: ONLY_STRATEGY,
      modules: { strategy: STRATEGY },
    })
    await strategyShown()
    expect(cards().map((one) => one.dataset.kpi)).toEqual([
      'quarter_total',
      'dates_slipped',
      'actions_on_time',
      'updates_ready',
    ])
    const total = card('quarter_total')
    expect(total).toHaveTextContent('A$3.3M')
    expect(total).toHaveTextContent('as Key projects adds it up, Oct to Dec 2026.')
    expect(total).toHaveTextContent('Down A$300K since 15 Dec')
    expect(total).toHaveTextContent('3 projects, 1 with no value.')
    expect(within(total).getByRole('link', { name: 'This quarter, BD and CR' })).toHaveAttribute(
      'href',
      '/strategy-meeting',
    )
    const slipped = card('dates_slipped')
    expect(slipped).toHaveTextContent('Key projects whose date moved later, since 15 Dec.')
    expect(slipped).toHaveTextContent('1 of them left this quarter.')
    expect(within(slipped).getByRole('link', { name: 'Dates slipped' })).toHaveAttribute(
      'href',
      '/strategy-meeting?changed=1',
    )
    const actions = card('actions_on_time')
    expect(actions).toHaveTextContent('6 of 8')
    expect(actions).not.toHaveTextContent('of 8 of 8')
    expect(actions).toHaveTextContent('2 are open and past their day.')
    expect(within(actions).getByRole('link', { name: 'Actions done on time' })).toHaveAttribute(
      'href',
      '/strategy-meeting/actions?view=everyone',
    )
    const ready = card('updates_ready')
    expect(ready).toHaveTextContent('7 of 9')
    expect(within(ready).getByRole('link', { name: 'Updates ready' })).toHaveAttribute(
      'href',
      '/strategy-meeting/updates?tab=team',
    )
    // One number is lit: the actions, the furthest behind.
    expect(document.querySelectorAll('[data-lit]')).toHaveLength(1)
  })

  it('draws the sections and the dates that slipped, each bar opening its page', async () => {
    renderAt('/reporting/strategy', {
      me: WITH_TAB,
      list: ONLY_STRATEGY,
      modules: { strategy: STRATEGY },
    })
    await strategyShown()
    const sections = chart('Key projects by section')
    expect(sections).toHaveTextContent('Click a bar to see its projects.')
    expect(
      within(sections)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '/strategy-meeting',
      '/strategy-meeting',
      '/strategy-meeting',
      '/strategy-meeting?tab=cr',
      '/strategy-meeting?tab=cr',
    ])
    expect(sections).toHaveTextContent('A$2.1M')
    const slipped = chart('Dates slipped since 15 Dec')
    const bars = within(slipped).getAllByRole('link')
    expect(
      bars.map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')]),
    ).toEqual([
      ['Northwind store: 57 days later.', '/strategy-meeting?project=p11&tab=cr'],
      ['Northwind fit-out: 10 days later.', '/strategy-meeting?project=p9'],
    ])
  })

  it('says how many slipped dates the chart leaves out, past the 25 that slipped most', async () => {
    const [sections, slipped] = STRATEGY.charts
    if (!sections || slipped?.kind !== 'bars') throw new Error('no bars')
    renderAt('/reporting/strategy', {
      me: WITH_TAB,
      list: ONLY_STRATEGY,
      modules: { strategy: { ...STRATEGY, charts: [sections, { ...slipped, more: 3 }] } },
    })
    await strategyShown()
    expect(chart('Dates slipped since 15 Dec')).toHaveTextContent(
      "Click one to open it. 3 more projects aren't shown.",
    )
    expect(chart('Key projects by section')).not.toHaveTextContent('more projects')
  })

  it('lists Do next by why, each named by its project with its owner, and no button', async () => {
    renderAt('/reporting/strategy', {
      me: WITH_TAB,
      list: ONLY_STRATEGY,
      modules: { strategy: STRATEGY },
    })
    await strategyShown()
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((one) => one.textContent),
    ).toEqual(['Dates slipped, 2', 'Late actions, 2'])
    expect(list).toHaveTextContent('A name opens it in the Strategy meeting.')
    const store = within(list).getByRole('link', { name: 'Northwind store' })
    expect(store).toHaveAttribute('href', '/strategy-meeting?project=p11&tab=cr')
    const row = store.closest('li')
    expect(row).toHaveTextContent('Date moved from 20 Dec to 15 Feb: 57 days later.')
    expect(row).toHaveTextContent('Sam Sample')
    expect(within(list).getByRole('link', { name: 'Northwind warehouse' })).toHaveAttribute(
      'href',
      '/strategy-meeting/actions?view=everyone',
    )
    expect(within(list).queryAllByRole('button')).toEqual([])
  })

  it('shows the same numbers with no way into the tab, for someone without its ticks', async () => {
    renderAt('/reporting/strategy', {
      me: REPORT_ONLY,
      list: ONLY_STRATEGY,
      modules: { strategy: STRATEGY_REPORT_ONLY },
    })
    await strategyShown()
    expect(tabLinks()).toEqual([])
    expect(card('quarter_total')).toHaveTextContent('A$3.3M')
    expect(card('actions_on_time')).toHaveTextContent('6 of 8')
    const sections = chart('Key projects by section')
    expect(sections).toHaveTextContent(SECTIONS_READ)
    expect(sections).not.toHaveTextContent('Click a bar')
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(list).toHaveTextContent('Northwind store')
    expect(list).toHaveTextContent(
      'Key projects open in the Strategy meeting, for people who have it.',
    )
    expect(within(list).queryAllByRole('link')).toEqual([])
  })

  it('says "Not enough meetings yet" before the first meeting ends', async () => {
    renderAt('/reporting/strategy', {
      me: WITH_TAB,
      list: ONLY_STRATEGY,
      modules: { strategy: STRATEGY_FIRST },
    })
    const question = await strategyShown()
    expect(question).toHaveTextContent(
      "Not enough meetings yet. This quarter's key projects add up to A$3.3M.",
    )
    expect(card('quarter_total')).toHaveTextContent('A$3.3M')
    for (const key of ['dates_slipped', 'actions_on_time', 'updates_ready']) {
      expect(card(key), key).toHaveTextContent('Not enough meetings yet')
    }
    // Nothing has changed since a meeting yet: Dates slipped opens Key projects as it is.
    expect(
      within(card('dates_slipped')).getByRole('link', { name: 'Dates slipped' }),
    ).toHaveAttribute('href', '/strategy-meeting')
    expect(card('dates_slipped')).toHaveTextContent(
      'Key projects whose date moved later since the last meeting.',
    )
    expect(chart('Dates slipped')).toHaveTextContent('Nothing to show yet.')
    expect(screen.getByRole('region', { name: 'Do next' })).toHaveTextContent(
      'No date slipped and no action is late.',
    )
  })

  it('counts the whole team only: Just me in the address still asks for the team, with no switch', async () => {
    const { server } = renderAt('/reporting/strategy?scope=me', {
      me: WITH_TAB,
      list: ONLY_STRATEGY,
      modules: { strategy: STRATEGY },
    })
    await strategyShown()
    const reads = asked(server, 'GET', '/dashboards/strategy')
    expect(reads.length).toBeGreaterThan(0)
    expect(reads.every((one) => !one.search.includes('scope=me'))).toBe(true)
    expect(screen.queryByRole('radio', { name: 'Just me' })).not.toBeInTheDocument()
  })

  it('fits one screen on a laptop: four compact cards, the charts as tabs, the top of Do next', async () => {
    asLaptop()
    const { user } = renderAt('/reporting/strategy', {
      me: WITH_TAB,
      list: ONLY_STRATEGY,
      modules: { strategy: STRATEGY },
    })
    await strategyShown()
    expect(cards()).toHaveLength(4)
    expect(cards().every((one) => one.dataset.compact === '')).toBe(true)
    const sections = screen.getByRole('group', { name: 'Key projects by section' })
    expect(within(sections).getAllByRole('link')).toHaveLength(5)
    expect(screen.queryByRole('group', { name: 'Dates slipped since 15 Dec' })).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'Dates slipped since 15 Dec' }))
    const slipped = screen.getByRole('group', { name: 'Dates slipped since 15 Dec' })
    expect(within(slipped).getAllByRole('link')).toHaveLength(2)
    expect(screen.getByRole('region', { name: 'Do next' })).toBeInTheDocument()
  })

  it('draws on a phone, the page scrolling, with every link still there', async () => {
    asPhone()
    renderAt('/reporting/strategy', {
      me: WITH_TAB,
      list: ONLY_STRATEGY,
      modules: { strategy: STRATEGY },
    })
    await strategyShown()
    expect(cards().every((one) => one.dataset.compact === undefined)).toBe(true)
    // 4 cards, 5 sections, 2 slipped dates and 4 rows.
    expect(tabLinks()).toHaveLength(15)
  })

  it('sits last in the switcher, and opens from there', async () => {
    const { user, router } = renderAt('/reporting/sales', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE, STRATEGY_MODULE]),
      modules: { strategy: STRATEGY },
    })
    const tabs = await screen.findByRole('navigation', { name: 'Reporting' }, { timeout: 5000 })
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((link) => link.textContent.split(',')[0]),
    ).toEqual(['Overview', 'BD pipeline', 'Sales pipeline', 'Strategy meeting'])
    await user.click(within(tabs).getByRole('link', { name: /Strategy meeting/ }))
    await strategyShown()
    expect(router.state.location.pathname).toBe('/reporting/strategy')
  })
})

describe('the Overview with the Strategy meeting report', () => {
  it('has a card for it: this quarter’s total, its answer, and the way in', async () => {
    renderAt('/reporting/overview', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE, STRATEGY_MODULE]),
      modules: { overview: OVERVIEW_WITH_STRATEGY },
    })
    await shown(OVERVIEW_WITH_STRATEGY.question)
    await waitFor(() => {
      expect(cards()).toHaveLength(3)
    })
    const strategy = cards()[2]
    if (!strategy) throw new Error('no Strategy meeting card')
    expect(strategy).toHaveAccessibleName('Strategy meeting, This quarter, BD and CR')
    expect(strategy).toHaveTextContent('A$3.3M')
    expect(strategy).toHaveTextContent('Down A$300K since 15 Dec')
    expect(strategy).toHaveTextContent("Not yet. This quarter's key projects add up to A$3.3M")
    expect(within(strategy).getByRole('link', { name: 'Open Strategy meeting' })).toHaveAttribute(
      'href',
      '/reporting/strategy',
    )
    // The card's name is plain here: the way in is "Open Strategy meeting".
    expect(
      within(strategy).queryByRole('link', { name: 'This quarter, BD and CR' }),
    ).not.toBeInTheDocument()
  })
})
