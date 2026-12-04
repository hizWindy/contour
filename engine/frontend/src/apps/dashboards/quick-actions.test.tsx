/**
 * The quick actions on each report (PLAN-V31 choice 29, T4-2), against the fake server: BD's "Call
 * the next lead" opens call prep and is the screen's one Navy button, "Draft all follow-ups" opens
 * each follow-up in turn; Sales' "Nudge quiet deals" opens the nudge, and "Fix close dates" opens
 * Deals filtered to overdue close dates; the Overview has none. Nothing is sent on its own.
 * Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { keepCardDraft } from '@/apps/assistant/card/drafts'
import { closeCard, openedCard } from '@/apps/assistant/card/store'
import { asLaptop, asPhone } from '@/test/screen'
import { stopDrafts } from './draft-queue'
import { BD, BD_MODULE, listOf, OVERVIEW, OVERVIEW_MODULE, SALES, SALES_MODULE } from './fixtures'
import { ADMIN, renderAt, shown } from './test-page'

afterEach(() => {
  stopDrafts()
  closeCard()
  window.localStorage.clear()
})

function quick(): HTMLElement {
  return screen.getByRole('group', { name: 'Quick actions' })
}

/** The Navy buttons on the screen: one at most (DESIGN.md "Buttons"). */
function navy(): string[] {
  return [...document.querySelectorAll<HTMLElement>('button.bg-primary, a.bg-primary')].map(
    (one) => one.textContent,
  )
}

/** The company of the task the Assistant's card holds now. */
function cardCompany(): string | null | undefined {
  const request = openedCard()
  return request?.kind === 'draft' && request.draft.action === 'task'
    ? request.draft.company.found?.name
    : null
}

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('on %s', (_width, size) => {
  it('BD: Call the next lead opens call prep, and is the one Navy button', async () => {
    size()
    renderAt('/reporting/bd', { me: ADMIN, list: listOf([BD_MODULE]) })
    await shown(BD.question)
    const actions = within(quick())
    const call = actions.getByRole('link', { name: 'Call the next lead' })
    expect(call).toHaveAttribute('href', '/companies/302?prep=1')
    expect(call).toHaveAccessibleDescription(
      'Opens call prep for Sample Logistics Pty Ltd, the lead waiting longest for a follow-up.',
    )
    expect(actions.getByRole('button', { name: 'Draft all follow-ups' })).toBeInTheDocument()
    expect(navy()).toEqual(['Call the next lead'])
  })

  it('Sales: Fix close dates opens Deals filtered to overdue close dates', async () => {
    size()
    const { user, router } = renderAt('/reporting/sales', {
      me: ADMIN,
      list: listOf([SALES_MODULE]),
    })
    await shown(SALES.question)
    const actions = within(quick())
    expect(navy()).toEqual(['Nudge quiet deals'])
    await user.click(actions.getByRole('link', { name: 'Fix close dates' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/deals')
    })
    expect(new URLSearchParams(router.state.location.search).get('flag')).toBe('close_date_passed')
    expect(new URLSearchParams(router.state.location.search).get('owner')).toBe('everyone')
  })
})

describe('the BD pipeline', () => {
  it('Draft all follow-ups opens each follow-up in turn, and says where it stopped', async () => {
    asLaptop()
    const { user, server } = renderAt('/reporting/bd', { me: ADMIN, list: listOf([BD_MODULE]) })
    await shown(BD.question)
    await user.click(within(quick()).getByRole('button', { name: 'Draft all follow-ups' }))
    expect(
      await screen.findByText('3 follow-ups to check, one card at a time. Close a card to stop.'),
    ).toBeInTheDocument()
    expect(cardCompany()).toBe('Sample Logistics Pty Ltd')
    // The rep sends it: the next one opens.
    act(() => {
      const request = openedCard()
      if (request?.kind !== 'draft') throw new Error('no draft')
      keepCardDraft(request.draft, true)
      closeCard()
    })
    await waitFor(() => {
      expect(cardCompany()).toBe('Northwind')
    })
    // While they take turns, the draft buttons wait.
    expect(within(quick()).getByRole('button', { name: 'Draft all follow-ups' })).toBeDisabled()
    act(() => {
      const request = openedCard()
      if (request?.kind !== 'draft') throw new Error('no draft')
      keepCardDraft(request.draft)
      closeCard()
    })
    expect(await screen.findByText('Stopped at follow-up 2 of 3.')).toBeInTheDocument()
    // Only cards were opened: nothing was sent.
    expect(server.sent.filter((one) => one.method !== 'GET')).toEqual([])
  })

  it('gives the Navy to a picked step’s Draft all, and back when it is let go', async () => {
    asLaptop()
    const { user } = renderAt('/reporting/bd', { me: ADMIN, list: listOf([BD_MODULE]) })
    await shown(BD.question)
    await user.click(screen.getByRole('button', { name: /^Called: 8 leads/ }))
    expect(navy()).toEqual([expect.stringMatching(/^Draft all 3/)])
    await user.click(screen.getByRole('button', { name: 'Show all' }))
    expect(navy()).toEqual(['Call the next lead'])
  })
})

describe('the Sales pipeline', () => {
  it('Nudge quiet deals opens the nudge for the quiet deal, and sends nothing', async () => {
    asLaptop()
    const { user, server } = renderAt('/reporting/sales', {
      me: ADMIN,
      list: listOf([SALES_MODULE]),
    })
    await shown(SALES.question)
    await user.click(within(quick()).getByRole('button', { name: 'Nudge quiet deals' }))
    const request = openedCard()
    if (request?.kind !== 'draft' || request.draft.action !== 'task') throw new Error('no task')
    expect(request.draft).toMatchObject({
      subject: 'Nudge Harbour Sample Co',
      kind: 'call',
      company: { found: { key: '303', name: 'Harbour Sample Co' } },
    })
    // One deal: no turns to announce.
    expect(screen.queryByText(/nudges to check/)).toBeNull()
    expect(server.sent.filter((one) => one.method !== 'GET')).toEqual([])
  })

  it('opens my own overdue deals on Just me', async () => {
    asLaptop()
    renderAt('/reporting/sales?scope=me', { me: ADMIN, list: listOf([SALES_MODULE]) })
    await shown(SALES.question)
    expect(within(quick()).getByRole('link', { name: 'Fix close dates' })).toHaveAttribute(
      'href',
      '/deals?flag=close_date_passed',
    )
  })

  it('leaves Fix close dates out for someone without the Deals tick', async () => {
    asLaptop()
    renderAt('/reporting/sales', {
      me: { ...ADMIN, user: { ...ADMIN.user, role: 'staff', features: ['dashboards.sales'] } },
      list: listOf([SALES_MODULE]),
    })
    await shown(SALES.question)
    expect(within(quick()).queryByRole('link', { name: 'Fix close dates' })).toBeNull()
  })
})

describe('the Overview', () => {
  it('has no quick actions', async () => {
    asLaptop()
    renderAt('/reporting/overview', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE]),
    })
    await shown(OVERVIEW.question)
    expect(screen.queryByRole('group', { name: 'Quick actions' })).toBeNull()
  })
})
