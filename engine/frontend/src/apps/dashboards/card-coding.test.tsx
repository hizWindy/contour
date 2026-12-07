/**
 * Reporting's Card coding report (PLAN-V35 T3-5) against a fake server (`fake-server.ts`): its
 * answer and four cards; each card, bar and row opening Finance's Card coding page with the
 * server's own filter, only for someone who can open that page; the key naming both months; no
 * Just me; nothing to change here; no statement yet; and no report without its tick. Made-up
 * names only.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { asLaptop, asPhone } from '@/test/screen'
import {
  CARD_CODING,
  CARD_CODING_EMPTY,
  CARD_CODING_MODULE,
  CARD_LINKS,
} from './card-coding-fixtures'
import { CLAIMS_MODULE, OPS_MODULE } from './claims-fixtures'
import { asked, meAs, problem, WORDS } from './fake-server'
import { BD_MODULE, listOf } from './fixtures'
import { isBuilt, moduleName, scopeFor } from './params'
import { ADMIN, LAZY, renderAt, shown } from './test-page'

/** The report's tick and the page's tick: the numbers, and the lines they open. */
const CODER = meAs('staff', ['dashboards.card_coding', 'finance.card_coding'])
/** The report's tick alone: the numbers, with no way into Finance's page. */
const READER = meAs('staff', ['dashboards.card_coding'])

function open(me: unknown = ADMIN, report = CARD_CODING, path = '/reporting/card_coding') {
  return renderAt(path, {
    me,
    list: listOf([CARD_CODING_MODULE], { just_me: false }),
    modules: { card_coding: report },
  })
}

function cardsOf(): HTMLElement[] {
  return screen.getAllByRole('group').filter((one) => one.dataset.slot === 'kpi-card')
}

function chart(name: string): HTMLElement {
  return screen.getByRole('region', { name })
}

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('the Card coding report, on %s', (_width, size) => {
  it('answers its question, then lines left, ready to export, missing receipts and the due day', async () => {
    size()
    open()
    const question = await shown(CARD_CODING.question)
    expect(question).toHaveTextContent(
      'Mostly. November 2026: 37 of 120 lines are left to code. 63 are ready to export. 5 receipts are missing. It is due Mon 7 Dec.',
    )
    // What the cards don't say: an earlier month is still open.
    expect(question).toHaveTextContent(
      "1 earlier month still has lines that aren't exported: October 2026.",
    )
    const [left, ready, receipts, due] = cardsOf()
    expect(cardsOf().map((card) => within(card).getByRole('heading').textContent)).toEqual([
      'Lines left to code',
      'Ready to export',
      'Missing receipts',
      'Export due',
    ])
    expect(left).toHaveTextContent('37 of 120')
    expect(left).toHaveTextContent('None left by Mon 7 Dec')
    expect(within(left).getByText('On track')).toBeInTheDocument()
    // Fewer is better: nothing counts up to none, so no "37 of 0" and no bar.
    expect(left.querySelector('[data-slot="kpi-anchor"]')).toBeNull()
    expect(left.querySelector('[data-slot="kpi-progress"]')).toBeNull()
    expect(ready).toHaveTextContent('63')
    expect(receipts).toHaveTextContent('5')
    expect(due).toHaveTextContent('Mon 7 Dec')
    expect(due).toHaveTextContent('Due in 4 days.')
  })
})

describe('each number opens its lines in Finance', () => {
  it("gives each card a link with the server's own filter", async () => {
    open(CODER)
    await shown(CARD_CODING.question)

    const links = cardsOf().map((card) =>
      within(card).getByRole('link', { name: /^See these lines: / }),
    )
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'See these lines: Lines left to code',
      'See these lines: Ready to export',
      'See these lines: Missing receipts',
      'See these lines: Export due',
    ])
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      CARD_LINKS.lines_to_code,
      CARD_LINKS.lines_to_export,
      CARD_LINKS.missing_receipts,
      CARD_LINKS.export_due,
    ])
    expect(links[0]).toHaveTextContent('See these lines')
  })

  it('makes each bar a link: the steps as counts, the accounts as money beside last month', async () => {
    open(CODER)
    await shown(CARD_CODING.question)

    const steps = chart('Lines by step')
    const toCode = within(steps).getByRole('link', { name: /^To code: / })
    expect(toCode).toHaveAttribute('href', CARD_LINKS.lines_to_code)
    expect(toCode).toHaveAccessibleName('To code: 37.')
    expect(within(steps).getByRole('link', { name: /^Exported: / })).toHaveAttribute(
      'href',
      CARD_LINKS.exported,
    )
    // One colour and no tick: no key.
    expect(within(steps).queryByRole('list', { name: 'Key' })).not.toBeInTheDocument()

    const spend = chart('Spend by account')
    const travel = within(spend).getByRole('link', { name: /^6-1200 Travel: / })
    expect(travel).toHaveAttribute('href', CARD_LINKS.travel)
    // This month's bar and the month before's tick, each named by the server.
    // And how many card lines it adds up: lines, never "claims".
    expect(travel).toHaveAccessibleName('6-1200 Travel: A$1,841. October A$1,210. 2 lines.')
    expect(
      within(spend).getByRole('link', { name: /^6-1410 Software: / }),
    ).toHaveAccessibleName('6-1410 Software: A$960. October A$960. 1 line.')
    expect(spend).not.toHaveTextContent(/claim/i)
    expect(
      within(within(spend).getByRole('list', { name: 'Key' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['November', 'October'])
  })

  it('lists the months to close, the oldest first, each opening its month, with no buttons', async () => {
    open(CODER)
    await shown(CARD_CODING.question)

    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByRole('heading', { name: /Months to close/ })).toBeInTheDocument()
    expect(within(list).getByText('Each one opens in Finance. Nothing changes here.')).toBeVisible()
    const months = within(list).getAllByRole('link')
    expect(months.map((link) => link.textContent)).toEqual([
      'October 2026 card statement',
      'November 2026 card statement',
    ])
    expect(months.map((link) => link.getAttribute('href'))).toEqual([
      CARD_LINKS.october,
      '/finance/card?month=2026-11',
    ])
    expect(list).toHaveTextContent(
      '37 lines to code, 63 ready to export, 5 receipts missing. Due Mon 7 Dec.',
    )
    expect(within(list).queryByRole('button')).not.toBeInTheDocument()
    expect(list).not.toHaveTextContent('Drafts go to the Assistant')
  })

  it('shows a Viewer with both ticks the links too: Finance lets them read the lines', async () => {
    open(meAs('viewer', ['dashboards.card_coding', 'finance.card_coding']))
    await shown(CARD_CODING.question)

    expect(screen.getAllByRole('link', { name: /^See these lines: / })).toHaveLength(4)
  })

  it('draws no link for someone who can’t open the Card coding page', async () => {
    open(READER)
    await shown(CARD_CODING.question)

    // The numbers and the bars are all there, as plain words.
    expect(cardsOf()).toHaveLength(4)
    expect(chart('Lines by step')).toHaveTextContent('To code')
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(list).toHaveTextContent('November 2026 card statement')
    expect(list).toHaveTextContent(
      'Card lines are coded in Finance, by people who have Card coding.',
    )
    expect(screen.queryByRole('link', { name: /See these lines/ })).not.toBeInTheDocument()
    expect(document.querySelector('[data-slot="chart-row-link"]')).toBeNull()
    expect(document.querySelector('a[href^="/finance"]')).toBeNull()
  })

  it('reads a chart as the server wrote it for a reader: no "Click a bar"', async () => {
    // The server cuts the links and the hint for someone without Finance's tick.
    const plain = {
      ...CARD_CODING,
      kpis: CARD_CODING.kpis.map((kpi) => ({ ...kpi, link: null })),
      charts: CARD_CODING.charts.map((found) =>
        found.kind === 'bars'
          ? {
              ...found,
              how_to_read: found.how_to_read.replace(
                ' Click a bar to open its lines in Finance.',
                '',
              ),
              bars: found.bars.map((bar) => ({ ...bar, link: null })),
            }
          : found,
      ),
    }
    open(READER, plain)
    await shown(CARD_CODING.question)

    expect(chart('Spend by account')).toHaveTextContent('2 lines')
    expect(document.body).not.toHaveTextContent('Click a bar')
    expect(document.querySelector('a[href^="/finance"]')).toBeNull()
  })
})

describe('whose numbers, and nothing to count', () => {
  it('has no Just me, and asks for the whole team whatever the address says', async () => {
    const { server } = open(ADMIN, CARD_CODING, '/reporting/card_coding?scope=me')
    await shown(CARD_CODING.question)

    expect(screen.queryByRole('radio', { name: 'Just me' })).not.toBeInTheDocument()
    expect(asked(server, 'GET', '/dashboards/card_coding').map((one) => one.search)).toEqual([
      '?scope=team',
    ])
    expect(scopeFor('card_coding', 'me')).toBe('team')
  })

  it('says so in plain words when no statement is loaded, and keeps the way to the page', async () => {
    open(CODER, CARD_CODING_EMPTY)
    const question = await shown(CARD_CODING.question)

    expect(question).toHaveTextContent(
      'No card statement is loaded yet. Load one in Finance, under Card coding.',
    )
    expect(cardsOf().map((card) => card.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('No statement')]),
    )
    expect(screen.getByText('No month waits to be closed.')).toBeInTheDocument()
    expect(
      screen
        .getAllByRole('link', { name: /^See these lines: / })
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/finance/card', '/finance/card', '/finance/card', '/finance/card'])
  })
})

describe('where the report sits', () => {
  it('is built, named, and listed between Claims and Ops', async () => {
    expect(isBuilt('card_coding')).toBe(true)
    expect(moduleName('card_coding')).toBe('Card coding')

    renderAt('/reporting/card_coding', {
      me: ADMIN,
      list: listOf([BD_MODULE, CLAIMS_MODULE, CARD_CODING_MODULE, OPS_MODULE], { just_me: false }),
      modules: { card_coding: CARD_CODING },
    })
    await shown(CARD_CODING.question)

    const tabs = within(screen.getByRole('navigation', { name: 'Reporting' })).getAllByRole('link')
    expect(tabs.map((tab) => tab.getAttribute('href'))).toEqual([
      '/reporting/bd',
      '/reporting/claims',
      '/reporting/card_coding',
      '/reporting/ops',
    ])
    expect(tabs[2]).toHaveAttribute('aria-current', 'page')
  })

  it('shows what any report shows when the server says it isn’t there (no tick)', async () => {
    // Without the report's tick the server lists no Card coding and answers 404 for it.
    renderAt('/reporting/card_coding', {
      me: meAs('staff', ['dashboards.bd']),
      list: listOf([BD_MODULE]),
      modules: {
        card_coding: problem(
          404,
          WORDS.notFound.title,
          WORDS.notFound.detail,
          'dashboard_not_found',
        ),
      },
    })

    // The same words as for any report that isn't there.
    expect(
      await screen.findByRole('heading', { name: "This report isn't built yet" }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to Reporting' })).toHaveAttribute(
      'href',
      '/reporting',
    )
    expect(screen.queryByText(CARD_CODING.question)).not.toBeInTheDocument()
    expect(document.querySelector('a[href^="/finance"]')).toBeNull()
  })
})
