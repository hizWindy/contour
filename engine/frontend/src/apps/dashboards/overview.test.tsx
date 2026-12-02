/**
 * The Overview (PLAN-V30 T4-3, choice 26) against a fake server (`fake-server.ts`): where to look
 * first, one card for each dashboard the person may see (the server sends only those), each with
 * its headline number, its one line of why and a way into it in the same scope, and Needs you
 * today with the most urgent row of each dashboard, whose buttons work as on the dashboard itself.
 * Nothing is sent on its own. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { closeCard, openedCard } from '@/apps/assistant/card/store'
import { asLaptop, asPhone } from '@/test/screen'
import { stopDrafts } from './draft-queue'
import { asked, meAs } from './fake-server'
import {
  BD,
  BD_MODULE,
  BIG_MOVE_ROW,
  LEAD_LINK,
  LEAD_MOVE_ROW,
  listOf,
  OVERVIEW,
  OVERVIEW_MODULE,
  OVERVIEW_NOTHING,
  PRE_READ_ROW,
  SALES,
  SALES_MODULE,
} from './fixtures'
import { ADMIN, renderAt, shown } from './test-page'

afterEach(() => {
  stopDrafts()
  closeCard()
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
    renderAt('/dashboards/overview', { me: ADMIN, list: ALL })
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
      '/dashboards/bd',
    )
    expect(sales).toHaveTextContent('A$900K')
    expect(within(sales).getByText(SALES.answer.line)).toBeInTheDocument()
    expect(within(sales).getByRole('link', { name: 'Open Sales pipeline' })).toHaveAttribute(
      'href',
      '/dashboards/sales',
    )
  })
})

describe('needs you today', () => {
  it('shows the most urgent row of each dashboard under its name, with no count', async () => {
    renderAt('/dashboards/overview', { me: ADMIN, list: ALL })
    await overviewShown()
    const list = screen.getByRole('region', { name: 'Needs you today' })
    expect(
      within(list).getByText(
        'The most urgent next step from each dashboard. Drafts go to the Assistant for you to check. Nothing is sent on its own.',
      ),
    ).toBeInTheDocument()
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((one) => one.textContent),
    ).toEqual(['BD pipeline', 'Sales pipeline', 'Jump on this now'])
    expect(
      [...list.querySelectorAll<HTMLElement>('[data-item]')].map((item) => item.dataset.item),
    ).toEqual(['bd:pre_read:304', 'sales:late_deal:d-901', 'big_move:41'])
  })

  it('ends with Core Signal’s big move, said as Today says a move, with Call now', async () => {
    renderAt('/dashboards/overview', { me: ADMIN, list: ALL })
    await overviewShown()
    const list = screen.getByRole('region', { name: 'Needs you today' })
    const move = within(list.querySelector<HTMLElement>('[data-item="big_move:41"]') ?? list)
    expect(move.getByRole('link', { name: 'Sample Freight' })).toHaveAttribute(
      'href',
      '/companies/305',
    )
    // The move once (the group's title says "Jump on this now"), its icon, then where and when.
    expect(move.getByText('A new COO')).toBeInTheDocument()
    expect(move.queryByText(/Jump on this now/)).toBeNull()
    expect(move.getByText('Core Signal')).toBeInTheDocument()
    expect(move.getByText('27 Nov 2026')).toBeInTheDocument()
    expect(list.querySelector('[data-item="big_move:41"] svg.lucide-user-check')).not.toBeNull()
    // Core Signal has no page for each company: its name, never a link to it.
    expect(move.queryByRole('link', { name: /Core Signal/ })).toBeNull()
    expect(move.getByText('Jo Sample')).toBeInTheDocument()
    expect(move.getByRole('link', { name: 'Call now, Sample Freight' })).toHaveAttribute(
      'href',
      '/companies/305?prep=1',
    )
  })

  it('opens a lead’s own page from its name, with no Call now: it isn’t in HubSpot yet', async () => {
    const { user, router } = renderAt('/dashboards/overview', {
      me: ADMIN,
      list: ALL,
      modules: {
        overview: { ...OVERVIEW, do_next: [...OVERVIEW.do_next.slice(0, 2), LEAD_MOVE_ROW] },
      },
    })
    await overviewShown()
    const list = screen.getByRole('region', { name: 'Needs you today' })
    const move = within(list.querySelector<HTMLElement>('[data-item="big_move:42"]') ?? list)
    expect(move.getByText('A capital raise (Series B, A$12M)')).toBeInTheDocument()
    expect(move.queryByRole('button')).toBeNull()
    expect(move.queryAllByRole('link').map((one) => one.getAttribute('href'))).toEqual([LEAD_LINK])
    await user.click(move.getByRole('link', { name: 'Sample Raising' }))
    expect(router.state.location.pathname).toBe(LEAD_LINK)
  })

  it('shows the server’s line as it is when it can’t be said the way Today says it', async () => {
    const odd = { ...BIG_MOVE_ROW, line: 'A new COO at Sample Freight.' }
    renderAt('/dashboards/overview', {
      me: ADMIN,
      list: ALL,
      modules: { overview: { ...OVERVIEW, do_next: [odd] } },
    })
    await overviewShown()
    const list = screen.getByRole('region', { name: 'Needs you today' })
    expect(within(list).getByRole('heading', { level: 3 })).toHaveTextContent('Jump on this now')
    expect(within(list).getByText('A new COO at Sample Freight.')).toBeInTheDocument()
  })

  it('has buttons that work as on the dashboard itself, and send nothing on their own', async () => {
    const { user, router, server } = renderAt('/dashboards/overview', { me: ADMIN, list: ALL })
    await overviewShown()
    await user.click(screen.getByRole('button', { name: 'Draft a nudge, Northwind - Fitout' }))
    const request = openedCard()
    if (request?.kind !== 'draft' || request.draft.action !== 'task') throw new Error('no task')
    expect(request.draft).toMatchObject({ subject: 'Nudge Northwind', kind: 'call' })
    expect(screen.getByRole('link', { name: 'Move the date, Northwind - Fitout' })).toHaveAttribute(
      'href',
      '/deals/d-901',
    )
    expect(server.sent.filter((one) => one.method !== 'GET')).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Draft the pre-read, Bluegum Sample' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/assistant/meetings/form-m-801')
    })
    expect(asked(server, 'POST', '/companies/meetings/forms').map((one) => one.body)).toEqual([
      { meeting_id: PRE_READ_ROW.meeting_id, where: 'unknown' },
    ])
  })
})

describe('whose numbers, and an Overview with nothing to gather', () => {
  it('keeps Just me in each card’s way in', async () => {
    renderAt('/dashboards/overview?scope=me', { me: ADMIN, list: ALL })
    await overviewShown()
    expect(screen.getByRole('link', { name: 'Open BD pipeline' })).toHaveAttribute(
      'href',
      '/dashboards/bd?scope=me',
    )
    expect(screen.getByRole('radio', { name: 'Just me' })).toHaveAttribute('aria-checked', 'true')
  })

  it('says so in plain words with the Overview tick alone, and shows nothing else', async () => {
    renderAt('/dashboards/overview', {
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

  it('says nothing needs you today, in the serif voice, when no row does', async () => {
    renderAt('/dashboards/overview', {
      me: ADMIN,
      list: ALL,
      modules: { overview: { ...OVERVIEW, do_next: [] } },
    })
    await overviewShown()
    expect(screen.getByText('Nothing needs you today.')).toHaveClass('font-serif')
  })
})
