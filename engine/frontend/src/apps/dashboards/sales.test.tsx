/**
 * The Sales pipeline (PLAN-V30 T4-2, choice 25) against a fake server (`fake-server.ts`): won this
 * quarter against its pace, the forecast, pipeline cover, win rate, quiet deals and the stage list,
 * each in words; a click on the money won lists the deals won, and on a stage its deals; Do next is
 * grouped by what each deal needs, and each button goes to a flow the website has. Nothing is sent
 * on its own. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { closeCard, openedCard } from '@/apps/assistant/card/store'
import { asLaptop, asPhone } from '@/test/screen'
import { stopDrafts } from './draft-queue'
import { meAs } from './fake-server'
import { listOf, SALES, SALES_MODULE } from './fixtures'
import { ADMIN, renderAt, shown } from './test-page'

afterEach(() => {
  stopDrafts()
  closeCard()
  window.localStorage.clear()
})

async function salesShown() {
  return shown(SALES.question)
}

function cardsOf(): HTMLElement[] {
  return screen.getAllByRole('group').filter((one) => one.dataset.slot === 'kpi-card')
}

/** The task the Assistant's card holds now. */
function task() {
  const request = openedCard()
  if (request?.kind !== 'draft' || request.draft.action !== 'task') throw new Error('no task')
  return request.draft
}

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('the Sales pipeline, on %s', (_width, size) => {
  it('answers its question, then won this quarter, pipeline cover, win rate and quiet deals', async () => {
    size()
    renderAt('/dashboards/sales', { me: ADMIN, list: listOf([SALES_MODULE]) })
    const question = await salesShown()
    expect(question).toHaveTextContent(
      'Probably. A$900K won of A$1.5M this quarter. Forecast A$1.53M by 31 Dec. 1 deal has gone quiet.',
    )
    expect(within(question).getByText('Probably.')).toHaveClass('font-semibold')
    const [won, cover, rate, quiet] = cardsOf()
    expect(cardsOf().map((card) => within(card).getByRole('heading').textContent)).toEqual([
      'Won this quarter',
      'Pipeline cover',
      'Win rate',
      'Deals gone quiet',
    ])
    expect(won).toHaveTextContent('A$900K')
    expect(won).toHaveTextContent('Target A$1.5M')
    expect(won).toHaveTextContent('Where we should be today: A$1.03M')
    expect(within(won).getByText('Watch')).toBeInTheDocument()
    expect(cover).toHaveTextContent('1.1x')
    expect(cover).toHaveTextContent('Target 1.0x')
    expect(rate).toHaveTextContent('30%')
    expect(rate).toHaveTextContent('6 of 20 deals won or lost were won.')
    expect(within(quiet).getByText('Needs you')).toBeInTheDocument()
  })
})

describe('the money won against the pace', () => {
  it('says every number in words: won, the target, the forecast and where we should be today', async () => {
    renderAt('/dashboards/sales', { me: ADMIN, list: listOf([SALES_MODULE]) })
    await salesShown()
    const chart = screen.getByRole('region', {
      name: "Won this quarter against the target's pace",
    })
    expect(chart).toHaveTextContent('A$900K won')
    expect(chart).toHaveTextContent('Target A$1.5M')
    expect(
      within(within(chart).getByRole('list', { name: 'Key' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Won so far', 'Forecast A$1.53M', 'Where we should be today: A$1.03M'])
    const plot = within(chart).getByRole('button', { name: 'Deals won this quarter: 2.' })
    expect(plot).toHaveAccessibleDescription(
      'A$900K won by 3 Dec, day 64 of 92. Where we should be today: A$1.03M. Target A$1.5M by 31 Dec. Forecast A$1.53M by 31 Dec.',
    )
    // Today is named over its line, and the quarter's days under the chart.
    expect(within(chart).getByText('Today')).toBeInTheDocument()
    for (const day of ['1 Oct', '1 Nov', '1 Dec', '31 Dec']) {
      expect(within(chart).getByText(day)).toBeInTheDocument()
    }
    expect(chart.querySelector('[data-slot=pace-line]')).not.toBeNull()
    expect(chart.querySelector('[data-slot=forecast-line]')).not.toBeNull()
  })

  it('lists the deals won on a click, newest first, and lets them go with Show all', async () => {
    const { user } = renderAt('/dashboards/sales', { me: ADMIN, list: listOf([SALES_MODULE]) })
    await salesShown()
    const chart = screen.getByRole('region', {
      name: "Won this quarter against the target's pace",
    })
    const plot = within(chart).getByRole('button', { name: 'Deals won this quarter: 2.' })
    await user.click(plot)
    expect(plot).toHaveAttribute('aria-pressed', 'true')
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByRole('heading', { level: 3 })).toHaveTextContent('Won this quarter, 2')
    expect(
      [...list.querySelectorAll<HTMLElement>('[data-item]')].map((item) => item.dataset.item),
    ).toEqual(['won_deal:d-905', 'won_deal:d-906'])
    expect(screen.getByText('2 deals won this quarter.')).toBeInTheDocument()
    // A deal won is closed in HubSpot: its name opens its company, not the Deals tab.
    expect(within(list).getByRole('link', { name: 'Sample Freight - Fitout' })).toHaveAttribute(
      'href',
      '/companies/305',
    )
    await user.click(within(chart).getByRole('button', { name: 'Show all' }))
    expect(plot).toHaveAttribute('aria-pressed', 'false')
    expect(within(list).getAllByRole('heading', { level: 3 })).toHaveLength(5)
  })

  it('has no target or pace on Just me, and the cards say why in the server’s words', async () => {
    renderAt('/dashboards/sales?scope=me', { me: ADMIN, list: listOf([SALES_MODULE]) })
    await salesShown()
    const chart = screen.getByRole('region', {
      name: "Won this quarter against the target's pace",
    })
    expect(chart).not.toHaveTextContent('Target')
    expect(chart.querySelector('[data-slot=pace-line]')).toBeNull()
    expect(
      within(within(chart).getByRole('list', { name: 'Key' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Won so far', 'Forecast A$1.53M'])
    const [won, cover] = cardsOf()
    expect(won).not.toHaveTextContent('Target')
    expect(won).toHaveTextContent(
      "The quarter's target is the team's, so Just me has no target line.",
    )
    expect(cover).toHaveTextContent('No target')
    expect(cover).toHaveTextContent('Cover needs a target')
    expect(screen.getByRole('region', { name: SALES.question })).toHaveTextContent(
      'A$900K won this quarter.',
    )
  })
})

describe('the open deals by stage', () => {
  it('shows each stage’s open deals and what counts, in words, and lists a stage’s deals on a click', async () => {
    const { user } = renderAt('/dashboards/sales', { me: ADMIN, list: listOf([SALES_MODULE]) })
    await salesShown()
    const chart = screen.getByRole('region', { name: 'Open deals by stage' })
    expect(
      within(within(chart).getByRole('list', { name: 'Key' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Counts in the forecast', 'Open deals'])
    const proposal = within(chart).getByRole('button', {
      name: 'Proposal: A$1.15M. Counts in the forecast A$500K. 3 deals, 1 gone quiet.',
    })
    expect(proposal).toHaveTextContent('Counts in the forecast A$500K. 3 deals, 1 gone quiet.')
    await user.click(proposal)
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByRole('heading', { level: 3 })).toHaveTextContent('Proposal, 30')
    expect(
      within(list).getByText(
        'Counts 50% of a deal due by 31 Dec. HubSpot stages: Sales Pipeline: Proposal Requested (1), Whales Pipeline: Proposal Submitted (2). The 3 most urgent of 30.',
      ),
    ).toBeInTheDocument()
    // The quiet ones first.
    expect(
      [...list.querySelectorAll<HTMLElement>('[data-item]')].map((item) => item.dataset.item),
    ).toEqual(['quiet_deal:d-902', 'proposal:d-903', 'deal_follow_up:d-904'])
    expect(screen.getByText('30 open deals at Proposal.')).toBeInTheDocument()

    await user.click(within(chart).getByRole('button', { name: /^Negotiation/ }))
    expect(within(list).getByText('No open deals at these stages.')).toHaveClass('font-serif')
  })
})

describe('Do next and its buttons', () => {
  it('groups the deals by what each needs, each named by its deal', async () => {
    renderAt('/dashboards/sales', { me: ADMIN, list: listOf([SALES_MODULE]) })
    await salesShown()
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((one) => one.textContent),
    ).toEqual([
      'Close date passed, 1',
      'Gone quiet, 1',
      'Proposal asked for, 1',
      'Proposals to follow up, 1',
      'Won lately, 1',
    ])
    // An open deal opens on the Deals tab; a deal named without its company says the company too.
    expect(within(list).getByRole('link', { name: 'Northwind - Fitout' })).toHaveAttribute(
      'href',
      '/deals/d-901',
    )
    const proposal = list.querySelector<HTMLElement>('[data-item="proposal:d-903"]')
    expect(proposal).toHaveTextContent('Level 12 refit')
    expect(proposal).toHaveTextContent('Sample Systems')
  })

  it('Move the date opens the deal on the Deals tab, where the date is moved', async () => {
    renderAt('/dashboards/sales', { me: ADMIN, list: listOf([SALES_MODULE]) })
    await salesShown()
    expect(screen.getByRole('link', { name: 'Move the date, Northwind - Fitout' })).toHaveAttribute(
      'href',
      '/deals/d-901',
    )
  })

  it('Draft a nudge, Send the proposal and Hand over to Ops each open a task card, and send nothing', async () => {
    const { user, server } = renderAt('/dashboards/sales', {
      me: ADMIN,
      list: listOf([SALES_MODULE]),
    })
    await salesShown()
    await user.click(screen.getByRole('button', { name: 'Draft a nudge, Northwind - Fitout' }))
    expect(task()).toMatchObject({
      subject: 'Nudge Northwind',
      kind: 'call',
      body: 'Northwind - Fitout: Close date passed 5 days ago. Qualified Deal, A$450K.',
      company: { found: { key: '301', name: 'Northwind' } },
    })
    closeCard()
    await user.click(screen.getByRole('button', { name: 'Send the proposal, Level 12 refit' }))
    expect(task()).toMatchObject({
      subject: 'Send the proposal to Sample Systems',
      kind: 'email',
      company: { found: { key: '306', name: 'Sample Systems' } },
    })
    closeCard()
    await user.click(
      screen.getByRole('button', { name: 'Hand over to Ops, Sample Freight - Fitout' }),
    )
    expect(task()).toMatchObject({
      subject: 'Hand over Sample Freight - Fitout to Ops',
      kind: 'todo',
      body: 'Sample Freight - Fitout: Won 2 days ago. A$350K.',
    })
    expect(server.sent.filter((one) => one.method !== 'GET')).toEqual([])
  })

  it('leaves out Move the date without the Deals tick, and a deal’s name opens its company', async () => {
    renderAt('/dashboards/sales', {
      me: meAs('staff', ['dashboards.sales', 'companies.companies', 'companies.call_logs']),
      list: listOf([SALES_MODULE]),
    })
    await salesShown()
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /^Move the date/ })).toBeNull()
    })
    expect(screen.getByRole('link', { name: 'Northwind - Fitout' })).toHaveAttribute(
      'href',
      '/companies/301',
    )
    // Its other button stays.
    expect(
      screen.getByRole('button', { name: 'Draft a nudge, Northwind - Fitout' }),
    ).toBeInTheDocument()
  })
})
