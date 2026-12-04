/**
 * The Overview (PLAN-V30 T4-3, choice 26; numbers only since PLAN-V31 T3-3) against a fake server
 * (`fake-server.ts`): where to look first, and one card for each dashboard the person may see (the
 * server sends only those), each with its headline number, its one line of why and a way into it
 * in the same scope. Its "Needs you today" moved to Home (`shell/home.test.tsx`), Core Signal's
 * newest big move with it. Made-up names only.
 */
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { asLaptop, asPhone } from '@/test/screen'
import { meAs } from './fake-server'
import {
  BD,
  BD_MODULE,
  BIG_MOVE_ROW,
  listOf,
  OVERVIEW,
  OVERVIEW_MODULE,
  OVERVIEW_NOTHING,
  SALES,
  SALES_MODULE,
} from './fixtures'
import { ADMIN, renderAt, shown } from './test-page'

afterEach(() => {
  window.localStorage.clear()
})

const ALL = listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE])

async function overviewShown() {
  return shown(OVERVIEW.question)
}

function cardsOf(): HTMLElement[] {
  return screen.queryAllByRole('group').filter((one) => one.dataset.slot === 'kpi-card')
}

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('the Overview, on %s', (_width, size) => {
  it('says where to look first, then a card for each dashboard, the one to look at first first', async () => {
    size()
    renderAt('/reporting/overview', { me: ADMIN, list: ALL })
    const question = await overviewShown()
    expect(question).toHaveTextContent(
      'Not yet. Look first at BD pipeline: 3 of 8 first meetings booked. Leads stall after the first call. Sales pipeline: Probably.',
    )
    const cards = cardsOf()
    expect(cards.map((card) => card.getAttribute('aria-labelledby') !== null)).toEqual([true, true])
    const [bd, sales] = cards
    expect(bd).toHaveAccessibleName('BD pipeline, First meetings booked')
    expect(sales).toHaveAccessibleName('Sales pipeline, Won this quarter')
    // Its headline number as the dashboard shows it, its one line of why, and the way in.
    expect(bd).toHaveTextContent('Target 8: 4 a rep a month, 2 reps')
    expect(within(bd).getByText('Behind')).toBeInTheDocument()
    expect(within(bd).getByText(BD.answer.line)).toBeInTheDocument()
    expect(within(bd).getByRole('link', { name: 'Open BD pipeline' })).toHaveAttribute(
      'href',
      '/reporting/bd',
    )
    expect(sales).toHaveTextContent('A$900K')
    expect(within(sales).getByText(SALES.answer.line)).toBeInTheDocument()
    expect(within(sales).getByRole('link', { name: 'Open Sales pipeline' })).toHaveAttribute(
      'href',
      '/reporting/sales',
    )
  })
})

describe('numbers only (PLAN-V31 T3-3, choice 26)', () => {
  it('has no Needs you today and no row buttons, though the server still sends its rows', async () => {
    const { server } = renderAt('/reporting/overview', { me: ADMIN, list: ALL })
    await overviewShown()
    expect(OVERVIEW.do_next.map((row) => row.key)).toContain(BIG_MOVE_ROW.key)
    expect(cardsOf()).toHaveLength(2)
    expect(screen.queryByRole('region', { name: 'Needs you today' })).toBeNull()
    expect(screen.queryByText('Needs you today')).toBeNull()
    // Core Signal's big move went to Home with the list.
    expect(screen.queryByText(/Sample Freight/)).toBeNull()
    expect(screen.queryByText('Jump on this now')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Draft/ })).toBeNull()
    expect(server.sent.filter((one) => one.method !== 'GET')).toEqual([])
  })
})

describe('whose numbers, and an Overview with nothing to gather', () => {
  it('keeps Just me in each card’s way in', async () => {
    renderAt('/reporting/overview?scope=me', { me: ADMIN, list: ALL })
    await overviewShown()
    expect(screen.getByRole('link', { name: 'Open BD pipeline' })).toHaveAttribute(
      'href',
      '/reporting/bd?scope=me',
    )
    expect(screen.getByRole('radio', { name: 'Just me' })).toHaveAttribute('aria-checked', 'true')
  })

  it('says so in plain words with the Overview tick alone, and shows nothing else', async () => {
    renderAt('/reporting/overview', {
      me: meAs('staff', ['dashboards.overview']),
      list: listOf([OVERVIEW_MODULE]),
      modules: { overview: OVERVIEW_NOTHING },
    })
    const question = await overviewShown()
    expect(question).toHaveTextContent(
      'Nothing to show yet. The Overview gathers the other dashboards you can see, and none is open to you yet.',
    )
    expect(question).toHaveTextContent(
      'A Platform admin can tick BD pipeline or Sales pipeline for you in People.',
    )
    expect(cardsOf()).toHaveLength(0)
    expect(screen.queryByRole('region', { name: 'Needs you today' })).toBeNull()
  })
})
