/**
 * Reporting's Claims report (PLAN-V35 T2-5, choice 37) against a fake server (`fake-server.ts`):
 * its answer and four cards; each card, bar and row opening Finance's list with the server's own
 * filter, only for someone who can open that page; the key naming both months and "Needs you"; no
 * Just me; nothing to change here; and its card on the Overview. Made-up names only.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { asLaptop, asPhone } from '@/test/screen'
import {
  CLAIM_ID,
  CLAIM_LINKS,
  CLAIMS,
  CLAIMS_EMPTY,
  CLAIMS_MODULE,
  DAYS_TO_REPAY,
  OPS_MODULE,
  OVERVIEW_WITH_CLAIMS,
  SECOND_CLAIM_ID,
} from './claims-fixtures'
import { asked, meAs } from './fake-server'
import { BD_MODULE, listOf, OVERVIEW_MODULE, SALES_MODULE } from './fixtures'
import { ADMIN, renderAt, shown } from './test-page'

/** The Claims tick and the Approve claims tick: the numbers, and the lists they open. */
const APPROVER = meAs('staff', ['dashboards.claims', 'finance.approve'])
/** The Claims tick alone: the numbers, with no way into Finance's list. */
const READER = meAs('staff', ['dashboards.claims'])

function open(me: unknown = ADMIN, claims = CLAIMS) {
  return renderAt('/reporting/claims', {
    me,
    list: listOf([CLAIMS_MODULE], { just_me: false }),
    modules: { claims },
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
])('the Claims report, on %s', (_width, size) => {
  it('answers its question, then days to repay, money waiting, paid this month and problems', async () => {
    size()
    open()
    const question = await shown(CLAIMS.question)
    expect(question).toHaveTextContent(
      'Mostly. Claims paid in the last 30 days took 4 days, against a goal of 7. A$1,240 is waiting in 12 claims. 3 claims need a check.',
    )
    const [repay, waiting, paid, problems] = cardsOf()
    expect(cardsOf().map((card) => within(card).getByRole('heading').textContent)).toEqual([
      'Days to repay',
      'Money waiting',
      'Paid this month',
      'Problems to check',
    ])
    expect(repay).toHaveTextContent('4 days')
    expect(repay).toHaveTextContent('Goal: 7 days or fewer')
    expect(within(repay).getByText('On track')).toBeInTheDocument()
    // Fewer is better: nothing counts up to the goal, so no "4 days of 7" and no bar.
    expect(repay.querySelector('[data-slot="kpi-anchor"]')).toBeNull()
    expect(repay.querySelector('[data-slot="kpi-progress"]')).toBeNull()
    expect(waiting).toHaveTextContent('A$1,240')
    expect(waiting).toHaveTextContent('12 claims: 8 to approve, 4 approved and not paid.')
    expect(paid).toHaveTextContent('A$310')
    expect(within(problems).getByText('Needs you')).toBeInTheDocument()
    expect(problems).toHaveTextContent('2 no receipt, 1 waiting 8 days.')
  })
})

describe('each number opens its claims in Finance', () => {
  it("gives each card a link with the server's own filter", async () => {
    open(APPROVER)
    await shown(CLAIMS.question)

    const links = cardsOf().map((card) =>
      within(card).getByRole('link', { name: /^See these claims: / }),
    )
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'See these claims: Days to repay',
      'See these claims: Money waiting',
      'See these claims: Paid this month',
      'See these claims: Problems to check',
    ])
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      CLAIM_LINKS.days_to_repay,
      CLAIM_LINKS.money_waiting,
      CLAIM_LINKS.paid_this_month,
      CLAIM_LINKS.problems_to_check,
    ])
    expect(links[0]).toHaveTextContent('See these claims')
  })

  it('makes each bar a link, says how many claims it counts, and lights the late one', async () => {
    open(APPROVER)
    await shown(CLAIMS.question)

    const ages = chart('Money waiting, by how long')
    const late = within(ages).getByRole('link', { name: /^8 days or more: / })
    expect(late).toHaveAttribute('href', CLAIM_LINKS.late)
    expect(late).toHaveAccessibleName('8 days or more: A$180. 1 claim. Needs you.')
    expect(within(ages).getByRole('link', { name: /^0 to 2 days: / })).toHaveAccessibleName(
      '0 to 2 days: A$640. 7 claims.',
    )
    expect(
      within(within(ages).getByRole('list', { name: 'Key' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Needs you', 'Not late yet'])

    const spend = chart('Spend by category')
    const travel = within(spend).getByRole('link', { name: /^Travel and parking: / })
    expect(travel).toHaveAttribute('href', CLAIM_LINKS.travel)
    // This month's bar and last month's tick, each named by the server.
    expect(travel).toHaveAccessibleName('Travel and parking: A$820. November A$610. 6 claims.')
    expect(
      within(within(spend).getByRole('list', { name: 'Key' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['December', 'November'])
  })

  it('lists the claims to approve by the person, each opening its claim, with no buttons', async () => {
    open(APPROVER)
    await shown(CLAIMS.question)

    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByRole('heading', { name: /Claims to approve/ })).toBeInTheDocument()
    expect(within(list).getByText('Each one opens in Finance. Nothing changes here.')).toBeVisible()
    const jo = within(list).getByRole('link', { name: 'Jo Sample' })
    expect(jo).toHaveAttribute('href', `/finance/approve?claim=${CLAIM_ID}`)
    expect(within(list).getByRole('link', { name: 'Sam Sample' })).toHaveAttribute(
      'href',
      `/finance/approve?claim=${SECOND_CLAIM_ID}`,
    )
    expect(list).toHaveTextContent(
      'A$180.00 for Travel and parking, sent 9 days ago. Waiting 8 days.',
    )
    expect(within(list).queryByRole('button')).not.toBeInTheDocument()
    expect(list).not.toHaveTextContent('Drafts go to the Assistant')
  })

  it('shows a Viewer with both ticks the links too: Finance lets them read the list', async () => {
    open(meAs('viewer', ['dashboards.claims', 'finance.approve']))
    await shown(CLAIMS.question)

    expect(screen.getAllByRole('link', { name: /^See these claims: / })).toHaveLength(4)
  })

  it('draws no link for someone who can’t open Claims to approve', async () => {
    open(READER)
    await shown(CLAIMS.question)

    // The numbers and the bars are all there, as plain words.
    expect(cardsOf()).toHaveLength(4)
    expect(chart('Money waiting, by how long')).toHaveTextContent('8 days or more')
    expect(screen.getByRole('region', { name: 'Do next' })).toHaveTextContent('Jo Sample')
    expect(screen.queryByRole('link', { name: /See these claims/ })).not.toBeInTheDocument()
    expect(document.querySelector('[data-slot="chart-row-link"]')).toBeNull()
    expect(document.querySelector('a[href^="/finance"]')).toBeNull()
  })
})

describe('days to repay over its goal', () => {
  it('says Behind with no bar: 9 days of 7 would read as done', async () => {
    open(APPROVER, {
      ...CLAIMS,
      kpis: [
        {
          ...DAYS_TO_REPAY,
          value: '9',
          value_text: '9 days',
          status: 'behind',
          status_word: 'Behind',
          amber: true,
          lit: true,
          target_hit: false,
        },
        ...CLAIMS.kpis.slice(1),
      ],
    })
    await shown(CLAIMS.question)

    const [repay] = cardsOf()
    expect(repay).toHaveTextContent('9 days')
    expect(within(repay).getByText('Behind')).toBeInTheDocument()
    expect(repay).toHaveTextContent('Goal: 7 days or fewer')
    expect(repay.querySelector('[data-slot="kpi-anchor"]')).toBeNull()
    expect(repay.querySelector('[data-slot="kpi-progress"]')).toBeNull()
  })
})

describe('whose numbers, and nothing to count', () => {
  it('has no Just me: a claim has no HubSpot owner', async () => {
    const { server } = open()
    await shown(CLAIMS.question)

    expect(screen.queryByRole('radio', { name: 'Just me' })).not.toBeInTheDocument()
    expect(asked(server, 'GET', '/dashboards/claims').map((one) => one.search)).not.toContain(
      '?scope=me',
    )
  })

  it('says so in plain words when no claim waits, with no key and no lit bar', async () => {
    open(APPROVER, CLAIMS_EMPTY)
    const question = await shown(CLAIMS.question)

    expect(question).toHaveTextContent(
      'No claim was paid in the last 30 days. No claim is waiting.',
    )
    expect(screen.getByText('No claims wait to be approved.')).toBeInTheDocument()
    const ages = chart('Money waiting, by how long')
    expect(within(ages).queryByRole('list', { name: 'Key' })).not.toBeInTheDocument()
    expect(ages).not.toHaveTextContent('Needs you')
  })
})

describe('Claims on the Overview', () => {
  it('has its card after the others, named Claims, with its why and its way in', async () => {
    renderAt('/reporting/overview', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE, OPS_MODULE, CLAIMS_MODULE]),
      modules: { overview: OVERVIEW_WITH_CLAIMS },
    })
    await shown(OVERVIEW_WITH_CLAIMS.question)

    const cards = cardsOf()
    expect(cards.map((card) => card)).toHaveLength(4)
    const [bd, sales, ops, claims] = cards
    expect(bd).toHaveAccessibleName('BD pipeline, First meetings booked')
    expect(sales).toHaveAccessibleName('Sales pipeline, Won this quarter')
    expect(ops).toHaveAccessibleName('Ops, Jobs on time')
    expect(claims).toHaveAccessibleName('Claims, Days to repay')
    expect(claims).toHaveTextContent('4 days')
    expect(claims).toHaveTextContent('Goal: 7 days or fewer')
    expect(within(claims).getByText(CLAIMS.answer.line)).toBeInTheDocument()
    expect(within(claims).getByRole('link', { name: 'Open Claims' })).toHaveAttribute(
      'href',
      '/reporting/claims',
    )
    // The Overview's cards open reports, never Finance's lists.
    expect(screen.queryByRole('link', { name: /See these claims/ })).not.toBeInTheDocument()
  })
})
