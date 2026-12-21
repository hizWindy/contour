/**
 * The Deals list (PLAN-V29 T5-5, choice 36; PLAN-V31 T5-2 to T5-5), against a fake backend that
 * answers as the routes do (`fake-server.ts`), at a laptop's width (1440px) and a phone's (390px):
 *
 * - each deal in two lines, newest first, with its dates in words and the exact date on hover:
 *   overdue (a Terracotta badge), closing soon (plain words), no date, and the stale badge;
 * - each deal's one next step, and where each goes; a step this person can't take opens the deal;
 * - the two lines side by side from 768px, stacked on a phone;
 * - the sort switch, kept in the address; By rating's groups, each with its count and open value,
 *   folding shut with a click; old deals sorted lower, never hidden;
 * - the rating switch with its counts, and the counts sentence a screen reader still hears;
 * - one check's flag from the address (Reporting's Fix close dates), with "Show all deals";
 * - whose deals, the search, J, K and Enter, a row opening its deal with the list it came from,
 *   and the empty and error states;
 * - a list anyone can read: the stage and its days ("Qualified Deal", "52 days in stage"), the
 *   owner's name ("Sam S."), a table with a head over each column on a wide box, and a card that
 *   labels its own facts on a narrow one.
 *
 * Made-up names only: Northwind, Sample Logistics, Sample Foods, Sample Freight, Jo Sample and Sam
 * Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useLocation, useParams } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import { queryKeys } from '@/api/query'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { DEALS_PATH, dealServer, sentTo, type DealServer } from './fake-server'
import {
  AMBER,
  AMBER_ID,
  GREEN,
  GREEN_ID,
  NO_ME,
  ONE_CONTACT,
  ONE_CONTACT_ID,
  OVERDUE,
  OVERDUE_ID,
  RED,
  RED_ID,
} from './fixtures'
import DealsPage from './index'

/** Where a row leads: the deal's page, with the address it was opened at. */
function DealStub() {
  const { dealId = '' } = useParams()
  const { search } = useLocation()
  return <h1>{`Deal ${dealId}${search}`}</h1>
}

/** Where Call now leads: the company's page, with the address it was opened at. */
function CompanyStub() {
  const { companyKey = '' } = useParams()
  const { search } = useLocation()
  return <h1>{`Company ${companyKey}${search}`}</h1>
}

function renderDeals(path = '/deals') {
  const router = createMemoryRouter(
    [
      { path: '/deals', element: <DealsPage /> },
      { path: '/deals/:dealId', element: <DealStub /> },
      { path: '/companies/:companyKey', element: <CompanyStub /> },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

/** The deals in a list, each one row. */
function rowsOf(list: HTMLElement): HTMLElement[] {
  return within(list)
    .getAllByRole('listitem')
    .filter((row) => row.hasAttribute('data-row-id'))
}

/** The deals listed, by name, in order. */
function names(list: HTMLElement): string[] {
  return rowsOf(list).map((row) => within(row).getAllByRole('link')[0]?.textContent ?? '')
}

/** A list of deals, once it shows its rows: the flat one ("Deals"), or a group's ("Deals off track"). */
async function dealsList(name = 'Deals'): Promise<HTMLElement> {
  const list = await screen.findByRole('list', { name })
  await waitFor(() => {
    expect(rowsOf(list).length).toBeGreaterThan(0)
  })
  return list
}

/** One deal's row, by its name. */
function rowNamed(list: HTMLElement, name: string): HTMLElement {
  const row = rowsOf(list).find((item) => within(item).queryByRole('link', { name }) !== null)
  if (!row) throw new Error(`No row for ${name}`)
  return row
}

/** One part of a row: "deal", "status", "facts" or "step" (`row.tsx`). */
function part(row: HTMLElement, name: 'deal' | 'status' | 'facts' | 'step'): HTMLElement {
  const found = row.querySelector<HTMLElement>(`[data-part="${name}"]`)
  if (!found) throw new Error(`No ${name} part`)
  return found
}

/** Each list asked for, as its query. */
function lists(server: DealServer): URLSearchParams[] {
  return sentTo(server, 'GET', DEALS_PATH).map((one) => one.search)
}

/** A row's next-step button, on its second line, by its name ("Call now, Northwind fitout"). */
function stepOf(list: HTMLElement, deal: string, name: string): HTMLElement {
  return within(part(rowNamed(list, deal), 'step')).getByRole('link', { name })
}

/** Every deal with its own next step: Call now, Set a next step, Open, Fix the close date, Add a contact. */
const EVERY_STEP = [RED, AMBER, GREEN, OVERDUE, ONE_CONTACT]

/** Picks one order from the Order menu (PLAN-V40 choice 19: a menu, with four orders). */
async function pickOrder(user: ReturnType<typeof renderDeals>['user'], name: string) {
  await user.click(screen.getByRole('combobox', { name: 'Order' }))
  await user.click(await screen.findByRole('option', { name }))
}

/** The words on a switch's choices, in order. */
function choices(name: string): string[] {
  return within(screen.getByRole('radiogroup', { name }))
    .getAllByRole('radio')
    .map((radio) => radio.textContent)
}

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file.
  toast.dismiss()
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('the Deals list, on %s', (_width, size) => {
  it('lists my active deals newest first, each with its facts and dates in words', async () => {
    size()
    // Jo Sample's three deals, and Sam Sample's green one.
    const server = dealServer({ deals: [RED, AMBER, GREEN, OVERDUE] })
    renderDeals()
    expect(screen.getByRole('heading', { level: 1, name: 'Deals' })).toBeInTheDocument()
    const list = await dealsList()

    // Me (Jo Sample): newest first. The green deal is Sam Sample's.
    expect(names(list)).toEqual([
      'Northwind fitout',
      'Sample Logistics new office',
      'Sample Freight relocation',
    ])
    const red = rowNamed(list, 'Northwind fitout')
    // Deal: the deal, its company and when it was created.
    const deal = part(red, 'deal')
    expect(within(deal).getByRole('link', { name: 'Northwind fitout' })).toHaveAttribute(
      'href',
      `/deals/${RED_ID}?owner=me`,
    )
    expect(within(deal).getByText('Northwind')).toBeInTheDocument()
    expect(within(deal).getByText('Created 3 days ago')).toBeInTheDocument()
    // Status: its rating and its top flag.
    const status = part(red, 'status')
    expect(within(status).getByText('Off track')).toHaveAttribute('data-rating', 'red')
    expect(within(status).getByText('No contact for 3 months')).toBeInTheDocument()
    // The facts, each labelled: the stage and its days (stuck, from 45: the Ochre badge), the
    // amount, and the timing (the close date, soon: plain words; then the last contact).
    const facts = part(red, 'facts')
    expect(within(facts).getByText('Qualified Deal')).toBeInTheDocument()
    const stuck = within(facts).getByText('52 days in stage').closest('[data-stuck]')
    expect(stuck).toHaveAttribute('data-variant', 'review')
    expect(stuck?.querySelector('svg')).not.toBeNull()
    expect(within(facts).getByText('A$450,000')).toBeInTheDocument()
    expect(within(facts).getByText('Closes in 15 days').closest('[data-slot="badge"]')).toBeNull()
    expect(within(facts).getByText('Last contact 3 months ago')).toBeInTheDocument()
    for (const label of ['Stage', 'Amount', 'Timing']) {
      expect(within(facts).getByText(label)).toBeInTheDocument()
    }
    // The flag's one suggested step gave way to the row's one button (T5-4).
    expect(
      within(part(red, 'step')).getByRole('link', { name: 'Call now, Northwind fitout' }),
    ).toBeVisible()
    expect(within(red).queryByText('Call the main contact this week')).toBeNull()

    // A close date that passed: the Terracotta badge, in the checks' words.
    const overdue = part(rowNamed(list, 'Sample Freight relocation'), 'facts')
    expect(within(overdue).getByText('Overdue 19 days').closest('[data-overdue]')).toHaveAttribute(
      'data-variant',
      'destructive',
    )
    expect(within(overdue).getByText('20 days in stage').closest('[data-slot="badge"]')).toBeNull()

    // Closing soon is plain words, and days in a stage under the rule's 45 are no badge.
    const amber = rowNamed(list, 'Sample Logistics new office')
    expect(within(amber).getByText('Created 5 days ago')).toBeInTheDocument()
    expect(within(amber).getByText('Needs a look')).toHaveAttribute('data-rating', 'amber')
    expect(within(amber).getByText('Last contact 10 days ago')).toBeInTheDocument()
    expect(within(amber).getByText('Closes in 8 days').closest('[data-slot="badge"]')).toBeNull()
    expect(within(amber).getByText('Strategy Proposal Request')).toBeInTheDocument()
    expect(within(amber).getByText('12 days in stage').closest('[data-slot="badge"]')).toBeNull()

    // The counts sentence: a screen reader hears it; the eye reads the switch's counts.
    expect(
      screen.getByText('You have 3 active deals: 1 off track, 2 need a look and 0 on track.'),
    ).toHaveClass('sr-only')
    expect(choices('Rating')).toEqual(['All 3', 'Off track 1', 'Needs a look 2', 'On track 0'])
    // It asked for Me's first page, newest first (the default, never sent), and no review.
    expect(lists(server)[0]?.toString()).toBe('owner=me&limit=50&offset=0')
    expect(server.sent.filter((one) => one.method === 'POST')).toEqual([])
  })

  it('each date in words shows its exact date on hover', async () => {
    size()
    dealServer({ deals: [RED, AMBER, GREEN, OVERDUE] })
    const { user } = renderDeals()
    const list = await dealsList()
    const red = rowNamed(list, 'Northwind fitout')
    const overdue = rowNamed(list, 'Sample Freight relocation')
    const hover = async (row: HTMLElement, words: string, exact: string): Promise<void> => {
      await user.hover(within(row).getByText(words))
      expect(await screen.findByRole('tooltip')).toHaveTextContent(exact)
      // Esc closes it (a test page has no room for the pointer to leave by).
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('tooltip')).toBeNull()
      })
    }
    await hover(overdue, 'Overdue 19 days', 'Close date 11 Nov 2026')
    await hover(red, 'Closes in 15 days', 'Close date 15 Dec 2026')
    await hover(red, 'Created 3 days ago', 'Created 27 Nov 2026')
    await hover(red, 'Last contact 3 months ago', 'Last contact 28 Aug 2026')
    await hover(red, '52 days in stage', 'In this stage since 9 Oct 2026')
    // The machine-readable day is on each one too.
    expect(within(overdue).getByText('Overdue 19 days').closest('time')).toHaveAttribute(
      'datetime',
      '2026-11-11',
    )
  })

  it('a deal with no close date, amount or created date says so, and goes last', async () => {
    size()
    dealServer({ deals: [RED, AMBER, { ...GREEN, created_in_hubspot: null }] })
    renderDeals('/deals?owner=everyone')
    const list = await dealsList()
    expect(names(list)).toEqual([
      'Northwind fitout',
      'Sample Logistics new office',
      'Sample Foods refit',
    ])
    const green = rowNamed(list, 'Sample Foods refit')
    expect(within(green).getByText('No close date')).toBeInTheDocument()
    expect(within(green).getByText('No amount')).toBeInTheDocument()
    expect(within(green).getByText('No created date')).toBeInTheDocument()
    // No date: nothing to point at.
    expect(within(green).getByText('No close date').closest('time')).toBeNull()
    // No flag: the rating says it all.
    expect(within(green).getByText('On track')).toHaveAttribute('data-rating', 'green')
  })

  it("each deal's one next step opens its flow (T5-4)", async () => {
    size()
    const server = dealServer({ deals: EVERY_STEP })
    renderDeals('/deals?owner=everyone')
    const list = await dealsList()
    // Call now: the company's page, with its call prep open.
    expect(stepOf(list, 'Northwind fitout', 'Call now, Northwind fitout')).toHaveAttribute(
      'href',
      '/companies/201?prep=1',
    )
    // Set a next step, and Fix the close date until a card that moves it is built (A7): the
    // deal's page, carrying the list.
    expect(
      stepOf(list, 'Sample Logistics new office', 'Set a next step, Sample Logistics new office'),
    ).toHaveAttribute('href', `/deals/${AMBER_ID}?owner=everyone`)
    expect(
      stepOf(list, 'Sample Freight relocation', 'Fix the close date, Sample Freight relocation'),
    ).toHaveAttribute('href', `/deals/${OVERDUE_ID}?owner=everyone`)
    // No flag: Open, the deal's page.
    expect(stepOf(list, 'Sample Foods refit', 'Open, Sample Foods refit')).toHaveAttribute(
      'href',
      `/deals/${GREEN_ID}?owner=everyone`,
    )
    // Add a contact, until Contour has a flow for it (A8): the deal in HubSpot, in a new tab.
    const add = stepOf(
      list,
      'Northwind second floor',
      'Add a contact, Northwind second floor, opens in a new tab',
    )
    expect(add).toHaveAttribute('href', ONE_CONTACT.hubspot_url)
    expect(add).toHaveAttribute('target', '_blank')
    expect(add).toHaveAttribute('rel', expect.stringContaining('noopener'))
    // One quiet button a row: none is the page's Navy button.
    for (const row of rowsOf(list)) {
      const steps = row.querySelectorAll('[data-action]')
      expect(steps).toHaveLength(1)
      expect(steps[0]).toHaveAttribute('data-variant', 'outline')
    }
    // Each only opens a page: nothing is sent.
    expect(server.sent.filter((one) => one.method !== 'GET')).toEqual([])
  })

  it('Fix the close date opens the deal, in the list it came from', async () => {
    size()
    dealServer({ deals: EVERY_STEP })
    const { user, router } = renderDeals('/deals?flag=close_date_passed')
    const list = await dealsList()
    await user.click(
      stepOf(list, 'Sample Freight relocation', 'Fix the close date, Sample Freight relocation'),
    )
    expect(
      await screen.findByRole('heading', {
        name: `Deal ${OVERDUE_ID}?owner=me&flag=close_date_passed`,
      }),
    ).toBeVisible()
    // Once: the row's own click didn't open it a second time, so one Back is the list.
    await act(async () => {
      await router.navigate(-1)
    })
    expect(router.state.location.pathname).toBe('/deals')
    expect(router.state.location.search).toBe('?flag=close_date_passed')
  })

  it('Call now opens the company with its call prep', async () => {
    size()
    dealServer({ deals: EVERY_STEP })
    const { user } = renderDeals('/deals?owner=everyone')
    const list = await dealsList()
    await user.click(stepOf(list, 'Northwind fitout', 'Call now, Northwind fitout'))
    expect(await screen.findByRole('heading', { name: 'Company 201?prep=1' })).toBeVisible()
  })

  it("a step this person can't take opens the deal instead", async () => {
    size()
    // A Viewer has no call prep.
    dealServer({ signIn: 'viewer', deals: EVERY_STEP })
    const viewer = renderDeals('/deals?owner=everyone')
    let list = await dealsList()
    expect(stepOf(list, 'Northwind fitout', 'Open, Northwind fitout')).toHaveAttribute(
      'href',
      `/deals/${RED_ID}?owner=everyone`,
    )
    expect(within(list).queryByRole('link', { name: /^Call now/ })).toBeNull()
    viewer.unmount()

    // Someone with no HubSpot user can't add a contact there.
    dealServer({ signIn: 'no_hubspot_user', deals: EVERY_STEP })
    renderDeals('/deals?owner=everyone')
    list = await dealsList()
    expect(stepOf(list, 'Northwind second floor', 'Open, Northwind second floor')).toHaveAttribute(
      'href',
      `/deals/${ONE_CONTACT_ID}?owner=everyone`,
    )
    expect(list.querySelector('a[href^="https://app.hubspot.com"]')).toBeNull()
  })

  it('a card on a narrow box, a table row on a wide one: the box decides, not the screen', async () => {
    size()
    dealServer()
    renderDeals()
    const list = await dealsList()
    const red = rowNamed(list, 'Northwind fitout')
    // The box is the container the row measures (`deals-table` in styles/index.css).
    expect(list.parentElement).toHaveClass('@container/deals-mine')
    // A card: the name and the rating mark side by side, the rest under them; a table row from
    // the container's width up.
    expect(red).toHaveClass('grid-cols-[minmax(0,1fr)_auto]', 'deals-table:grid')
    // On a card the facts are a labelled grid; in the table each is its own cell.
    expect(part(red, 'facts')).toHaveClass('grid-cols-2', 'deals-table:contents')
    expect(within(part(red, 'facts')).getByText('Stage')).toHaveClass('deals-table:sr-only')
    // Nothing is hidden on a phone: every part of the deal is still there.
    expect(within(red).getByText('Last contact 3 months ago')).toBeVisible()
    expect(within(red).getByText('Closes in 15 days')).toBeVisible()
  })

  it("Whose deals: Me first, then each teammate, then everyone, with the owner's name on each row", async () => {
    size()
    const server = dealServer()
    const { user, router } = renderDeals()
    const list = await dealsList()

    await user.click(screen.getByRole('button', { name: 'Whose deals: Me' }))
    const picker = await screen.findByRole('listbox', { name: 'Whose deals' })
    expect(
      within(picker)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual([
      'Me, 2 active deals, picked',
      'Sam Sample, 1 active deal',
      'Everyone, 3 active deals',
    ])
    expect(within(picker).getByRole('option', { name: /^Me/ })).toHaveAttribute(
      'data-checked',
      'true',
    )
    // One owner's list says nothing of whose each deal is.
    expect(list.querySelector('[data-slot="owner-name"]')).toBeNull()

    // A teammate: their deals, their counts, and the address keeps them.
    await user.click(within(picker).getByRole('option', { name: 'Sam Sample, 1 active deal' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=88')
    })
    await waitFor(() => {
      expect(names(screen.getByRole('list', { name: 'Deals' }))).toEqual(['Sample Foods refit'])
    })
    expect(lists(server).at(-1)?.get('owner')).toBe('88')
    expect(
      screen.getByText('Sam Sample has 1 active deal: 0 off track, 0 need a look and 1 on track.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Whose deals: Sam Sample' })).toBeInTheDocument()

    // Everyone: every deal, newest first, each with its owner's name, short (PLAN-V32 T1-4).
    await user.click(screen.getByRole('button', { name: 'Whose deals: Sam Sample' }))
    await user.click(await screen.findByRole('option', { name: 'Everyone, 3 active deals' }))
    await waitFor(() => {
      expect(names(screen.getByRole('list', { name: 'Deals' }))).toEqual([
        'Northwind fitout',
        'Sample Logistics new office',
        'Sample Foods refit',
      ])
    })
    const everyone = screen.getByRole('list', { name: 'Deals' })
    expect(router.state.location.search).toBe('?owner=everyone')
    expect(
      screen.getByText('3 active deals: 1 off track, 1 needs a look and 1 on track.'),
    ).toBeInTheDocument()
    const green = rowNamed(everyone, 'Sample Foods refit')
    // "Sam S." to the eye, and the full name for a screen reader and on hover.
    const owner = within(part(green, 'facts')).getByText('Owner: Sam Sample').parentElement
    expect(owner).toHaveAttribute('data-slot', 'owner-name')
    expect(owner).toHaveTextContent(/^Sam S\.Owner: Sam Sample$/)
    expect(within(owner as HTMLElement).getByText('Sam S.')).toHaveAttribute('aria-hidden', 'true')
    expect(within(rowNamed(everyone, 'Northwind fitout')).getByText('Jo S.')).toBeInTheDocument()
    expect(within(everyone).queryByText('JS')).toBeNull()
    await user.hover(within(green).getByText('Sam S.'))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Sam Sample')
    await user.keyboard('{Escape}')

    // Back to Me: the default stays out of the address.
    await user.click(screen.getByRole('button', { name: 'Whose deals: Everyone' }))
    await user.click(await screen.findByRole('option', { name: 'Me, 2 active deals' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
    await waitFor(() => {
      expect(names(screen.getByRole('list', { name: 'Deals' }))).toEqual([
        'Northwind fitout',
        'Sample Logistics new office',
      ])
    })
  })

  it("without a HubSpot owner there is no Me: everyone's deals, and the page says why", async () => {
    size()
    const server = dealServer({ owners: NO_ME, holdOwners: true })
    const { user, queryClient } = renderDeals()
    // The list for Me answers first, empty: it waits for the picker rather than say "No deals".
    await waitFor(() => {
      expect(
        queryClient.getQueryData(queryKeys.deals.list({ owner: 'me', limit: 50, offset: 0 })),
      ).toMatchObject({ total: 0 })
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.queryByText('No active deals.')).toBeNull()
    expect(screen.queryByText(/You have 0 active deals/)).toBeNull()
    expect(screen.getByText('Loading the deals.')).toBeInTheDocument()

    server.release?.()
    expect(await screen.findByText(NO_ME.me_sentence ?? '')).toBeInTheDocument()
    const list = await dealsList()
    expect(names(list)).toEqual([
      'Northwind fitout',
      'Sample Logistics new office',
      'Sample Foods refit',
    ])
    expect(lists(server).at(-1)?.get('owner')).toBe('everyone')
    expect(screen.queryByText('No active deals.')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Whose deals: Everyone' }))
    const picker = await screen.findByRole('listbox', { name: 'Whose deals' })
    expect(
      within(picker)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual([
      'Jo Sample, 2 active deals',
      'Sam Sample, 1 active deal',
      'Everyone, 3 active deals, picked',
    ])
  })

  it('the rating narrows the list; its switch shows each count, and the address keeps it', async () => {
    size()
    const server = dealServer()
    const { user, router } = renderDeals('/deals?owner=everyone')
    await dealsList()
    // The whole list's counts, from the server's groups.
    expect(choices('Rating')).toEqual(['All 3', 'Off track 1', 'Needs a look 1', 'On track 1'])

    const rating = screen.getByRole('radiogroup', { name: 'Rating' })
    await user.click(within(rating).getByRole('radio', { name: 'On track 1' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone&rating=green')
    })
    await waitFor(() => {
      expect(names(screen.getByRole('list', { name: 'Deals' }))).toEqual(['Sample Foods refit'])
    })
    expect(lists(server).at(-1)?.get('rating')).toBe('green')
    // The counts are counted before the rating, so the switch still says them all.
    expect(choices('Rating')).toEqual(['All 3', 'Off track 1', 'Needs a look 1', 'On track 1'])
    expect(within(rating).getByRole('radio', { name: 'On track 1' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    // A screen reader still hears the owner's counts in one sentence.
    expect(
      screen.getByText('3 active deals: 1 off track, 1 needs a look and 1 on track.'),
    ).toHaveClass('sr-only')

    await user.click(within(rating).getByRole('radio', { name: 'All 3' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone')
    })
  })

  it('By rating groups the deals under Off track, Needs a look and On track, and the address keeps it', async () => {
    size()
    // An old deal that is off track: newest first moves it down, and never hides it (choice 39).
    const oldRed = { ...RED, created_in_hubspot: '2026-08-01' }
    const server = dealServer({ deals: [oldRed, AMBER, GREEN] })
    const { user, router } = renderDeals('/deals?owner=everyone')
    expect(names(await dealsList())).toEqual([
      'Sample Logistics new office',
      'Sample Foods refit',
      'Northwind fitout',
    ])
    expect(screen.getByRole('combobox', { name: 'Order' })).toHaveTextContent('Newest first')

    await pickOrder(user, 'By rating')
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone&sort=rating')
    })
    await waitFor(() => {
      expect(lists(server).at(-1)?.get('sort')).toBe('rating')
    })
    // Each group under a heading with its count and open value, for the whole list.
    expect(names(await dealsList('Deals off track'))).toEqual(['Northwind fitout'])
    expect(names(await dealsList('Deals that need a look'))).toEqual([
      'Sample Logistics new office',
    ])
    expect(names(await dealsList('Deals on track'))).toEqual(['Sample Foods refit'])
    expect(screen.getAllByRole('heading', { level: 2 }).map((head) => head.textContent)).toEqual([
      'Off track: 1 deal worth A$450K',
      'Needs a look: 1 deal worth A$180K',
      'On track: 1 deal',
    ])
    expect(screen.queryByRole('list', { name: 'Deals' })).toBeNull()

    // A row opens its deal in the same order, so its page's Next deal follows it.
    expect(
      within(await dealsList('Deals off track')).getByRole('link', { name: 'Northwind fitout' }),
    ).toHaveAttribute('href', `/deals/${RED_ID}?owner=everyone&sort=rating`)

    // Back to newest first: the default leaves the address.
    await pickOrder(user, 'Newest first')
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone')
    })
    expect(names(await dealsList())).toEqual([
      'Sample Logistics new office',
      'Sample Foods refit',
      'Northwind fitout',
    ])
  })

  it('each row shows both scores beside its rating mark, in the table and on the card (PLAN-V40 T3-4)', async () => {
    size()
    dealServer({ deals: [RED, AMBER, GREEN] })
    const { unmount } = renderDeals('/deals?owner=everyone')
    const list = await dealsList()
    const scoresOf = (name: string) =>
      part(rowNamed(list, name), 'status').querySelector('[data-slot=row-scores]')?.textContent
    expect(scoresOf('Northwind fitout')).toBe('Admin 50 · Engagement 10')
    expect(scoresOf('Sample Logistics new office')).toBe('Admin 30 · Engagement not known')
    expect(scoresOf('Sample Foods refit')).toBe('Admin 90 · Engagement 60')
    // Beside the mark, under it: on a card at the top right, in the table in the Status cell.
    const red = rowNamed(list, 'Northwind fitout')
    const rating = red.querySelector<HTMLElement>('[data-slot=row-rating]')
    expect(rating?.firstElementChild).toHaveAttribute('data-rating', 'red')
    expect(rating).toHaveClass('col-start-2', 'row-start-1', 'max-w-40', 'deals-table:max-w-full')
    // Nothing scrolls sideways: the two scores break onto two lines, never inside one.
    const parts = rating?.querySelectorAll('[data-slot=row-scores] > span.whitespace-nowrap')
    expect(parts).toHaveLength(2)
    unmount()

    // A server from before PLAN-V40 sends no scores: the row shows the mark alone.
    const { scores: _none, ...before } = RED
    dealServer({ deals: [before] })
    renderDeals('/deals?owner=everyone')
    const old = await dealsList()
    expect(within(old).getByText('Off track')).toHaveAttribute('data-rating', 'red')
    expect(old.querySelector('[data-slot=row-scores]')).toBeNull()
  })

  it('Lowest admin first and Lowest engagement first: in the menu and the address, and J and K follow them (PLAN-V40 T3-4)', async () => {
    size()
    const server = dealServer({ deals: [RED, AMBER, GREEN] })
    const { user, router } = renderDeals('/deals?owner=everyone')
    expect(names(await dealsList())).toEqual([
      'Northwind fitout',
      'Sample Logistics new office',
      'Sample Foods refit',
    ])
    const order = screen.getByRole('combobox', { name: 'Order' })
    // 32px with a mouse, 44px where a finger taps.
    expect(order).toHaveClass('touch:data-[size=sm]:h-11')
    await user.click(order)
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Newest first',
      'By rating',
      'Lowest admin first',
      'Lowest engagement first',
    ])
    await user.click(screen.getByRole('option', { name: 'Lowest admin first' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone&sort=admin')
    })
    expect(order).toHaveTextContent('Lowest admin first')
    await waitFor(() => {
      expect(lists(server).at(-1)?.get('sort')).toBe('admin')
    })
    // The lowest Admin score first: 30, 50, then 90. One flat list.
    await waitFor(() => {
      expect(names(screen.getByRole('list', { name: 'Deals' }))).toEqual([
        'Sample Logistics new office',
        'Northwind fitout',
        'Sample Foods refit',
      ])
    })
    const list = screen.getByRole('list', { name: 'Deals' })
    expect(within(list).getByRole('link', { name: 'Northwind fitout' })).toHaveAttribute(
      'href',
      `/deals/${RED_ID}?owner=everyone&sort=admin`,
    )

    // J and K follow the order on screen.
    await user.click(screen.getByRole('heading', { level: 1, name: 'Deals' }))
    const [first, second] = rowsOf(list)
    await user.keyboard('j')
    expect(first).toHaveAttribute('data-row-id', AMBER_ID)
    expect(first).toHaveAttribute('aria-current', 'true')
    await user.keyboard('j')
    expect(second).toHaveAttribute('data-row-id', RED_ID)
    expect(second).toHaveAttribute('aria-current', 'true')
    await user.keyboard('k')
    expect(first).toHaveAttribute('aria-current', 'true')

    // The lowest Engagement first: 10, 60, and the one not known yet last.
    await pickOrder(user, 'Lowest engagement first')
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone&sort=engagement')
    })
    await waitFor(() => {
      expect(names(screen.getByRole('list', { name: 'Deals' }))).toEqual([
        'Northwind fitout',
        'Sample Foods refit',
        'Sample Logistics new office',
      ])
    })
    expect(lists(server).at(-1)?.get('sort')).toBe('engagement')
  })

  it('newest first still finds an old deal that is off track with the Off track filter', async () => {
    size()
    dealServer({ deals: [{ ...RED, created_in_hubspot: '2026-08-01' }, AMBER, GREEN] })
    renderDeals('/deals?owner=everyone&rating=red')
    const list = await dealsList()
    expect(names(list)).toEqual(['Northwind fitout'])
    expect(within(list).getByText('Created 3 months ago')).toBeInTheDocument()
  })

  it('a group folds shut with a click, and J and K skip its rows', async () => {
    size()
    dealServer()
    const { user, router } = renderDeals('/deals?owner=everyone&sort=rating')
    await dealsList('Deals off track')
    const redHead = screen.getByRole('button', { name: 'Off track: 1 deal worth A$450K' })
    expect(redHead).toHaveAttribute('aria-expanded', 'true')

    await user.click(redHead)
    expect(redHead).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: 'Deals off track' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Northwind fitout' })).toBeNull()
    // The fold is the page's own: the address keeps only the list's choices.
    expect(router.state.location.search).toBe('?owner=everyone&sort=rating')

    // J starts on the first row on screen: Needs a look's.
    await user.keyboard('j')
    const amber = rowNamed(await dealsList('Deals that need a look'), 'Sample Logistics new office')
    expect(amber).toHaveAttribute('aria-current', 'true')

    // Again, and it opens.
    await user.click(redHead)
    expect(redHead).toHaveAttribute('aria-expanded', 'true')
    expect(names(await dealsList('Deals off track'))).toEqual(['Northwind fitout'])
  })

  it('the search asks once typing pauses; no match says so, with Clear the filters', async () => {
    size()
    const server = dealServer()
    const { user, router } = renderDeals('/deals?owner=everyone&sort=rating')
    await dealsList('Deals off track')
    const search = screen.getByRole('searchbox', { name: 'Search deals by deal or company name' })
    // As many characters as the route takes.
    expect(search).toHaveAttribute('maxlength', '100')

    await user.type(search, 'logistics')
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone&sort=rating&q=logistics')
    })
    // The switch counts what the words found (the list shown until then is the last one, whose
    // Needs a look group looks the same), and only that deal's group is left.
    await waitFor(() => {
      expect(choices('Rating')).toEqual(['All 1', 'Off track 0', 'Needs a look 1', 'On track 0'])
    })
    expect(screen.getAllByRole('heading', { level: 2 }).map((head) => head.textContent)).toEqual([
      'Needs a look: 1 deal worth A$180K',
    ])
    expect(names(screen.getByRole('list', { name: 'Deals that need a look' }))).toEqual([
      'Sample Logistics new office',
    ])
    expect(lists(server).at(-1)?.get('q')).toBe('logistics')

    await user.clear(search)
    await user.type(search, 'vitera')
    expect(await screen.findByRole('heading', { name: 'No deals match.' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear the filters' }))
    // The owner and the order stay: only the rating, the flag and the words go.
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone&sort=rating')
    })
    expect(search).toHaveValue('')
    await waitFor(() => {
      expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(3)
    })
  })

  it('Fix close dates: a flag in the address keeps only its deals, and says so with a way back', async () => {
    size()
    const server = dealServer({ deals: [RED, AMBER, GREEN, OVERDUE] })
    const { user, router } = renderDeals('/deals?flag=close_date_passed')
    const list = await dealsList()
    expect(names(list)).toEqual(['Sample Freight relocation'])
    expect(lists(server)[0]?.get('flag')).toBe('close_date_passed')
    expect(within(list).getByText('Overdue 19 days')).toBeInTheDocument()
    expect(screen.getByText('Only deals whose close date passed.')).toBeInTheDocument()
    expect(choices('Rating')).toEqual(['All 1', 'Off track 0', 'Needs a look 1', 'On track 0'])

    // A row carries the flag, so its page's Next deal stays in the same list.
    expect(within(list).getByRole('link', { name: 'Sample Freight relocation' })).toHaveAttribute(
      'href',
      '/deals/504?owner=me&flag=close_date_passed',
    )

    await user.click(screen.getByRole('button', { name: 'Show all deals' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
    await waitFor(() => {
      expect(names(screen.getByRole('list', { name: 'Deals' }))).toEqual([
        'Northwind fitout',
        'Sample Logistics new office',
        'Sample Freight relocation',
      ])
    })
    expect(screen.queryByText('Only deals whose close date passed.')).toBeNull()
    expect(lists(server).at(-1)?.has('flag')).toBe(false)
  })

  it("a link with a flag the checks don't have opens every deal", async () => {
    size()
    const server = dealServer()
    renderDeals('/deals?flag=bogus')
    expect(names(await dealsList())).toEqual(['Northwind fitout', 'Sample Logistics new office'])
    expect(lists(server)[0]?.has('flag')).toBe(false)
    expect(screen.queryByText(/^Only deals/)).toBeNull()
  })

  it('an owner with no active deals: the empty list says so, in the words the server gives', async () => {
    size()
    dealServer({ deals: [] })
    renderDeals()
    expect(await screen.findByRole('heading', { name: 'No active deals.' })).toBeInTheDocument()
    expect(screen.getByText(/after its next sync/)).toBeInTheDocument()
    expect(
      screen.getByText('You have 0 active deals: 0 off track, 0 need a look and 0 on track.'),
    ).toHaveClass('sr-only')
    expect(choices('Rating')).toEqual(['All 0', 'Off track 0', 'Needs a look 0', 'On track 0'])
    expect(screen.queryByRole('button', { name: 'Clear the filters' })).toBeNull()
    // Nothing to page through.
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull()
  })

  it('J and K move through the rows, each loaded first for free, and Enter opens one', async () => {
    size()
    const server = dealServer()
    const { user, router } = renderDeals()
    const list = await dealsList()
    const [red, amber] = rowsOf(list)
    if (!red || !amber) throw new Error('Two rows expected')

    await user.keyboard('j')
    expect(red).toHaveAttribute('aria-current', 'true')
    expect(red).toHaveAttribute('data-state', 'selected')
    await user.keyboard('j')
    expect(amber).toHaveAttribute('aria-current', 'true')
    expect(red).not.toHaveAttribute('aria-current')
    await user.keyboard('k')
    expect(red).toHaveAttribute('aria-current', 'true')

    // Each row the keys landed on was loaded ahead, with the list it sits in; none was reviewed.
    await waitFor(() => {
      expect(sentTo(server, 'GET', `${DEALS_PATH}/${AMBER_ID}`)).toHaveLength(1)
    })
    expect(sentTo(server, 'GET', `${DEALS_PATH}/${RED_ID}`)[0]?.search.toString()).toBe('owner=me')
    expect(server.sent.filter((one) => one.method === 'POST')).toEqual([])

    await user.keyboard('{Enter}')
    expect(await screen.findByRole('heading', { name: `Deal ${RED_ID}?owner=me` })).toBeVisible()
    expect(router.state.location.pathname).toBe(`/deals/${RED_ID}`)
  })

  it("a click on a deal's name opens its page, carrying the list it came from", async () => {
    size()
    dealServer()
    const { user } = renderDeals('/deals?owner=everyone&sort=rating&rating=amber&page=1')
    const list = await dealsList('Deals that need a look')
    await user.click(within(list).getByRole('link', { name: 'Sample Logistics new office' }))
    expect(
      await screen.findByRole('heading', {
        name: `Deal ${AMBER_ID}?owner=everyone&sort=rating&rating=amber`,
      }),
    ).toBeVisible()
  })

  it('a click anywhere else on the row opens it too', async () => {
    size()
    dealServer()
    const { user } = renderDeals('/deals?owner=everyone')
    const amber = rowNamed(await dealsList(), 'Sample Logistics new office')
    await user.click(within(amber).getByText('Strategy Proposal Request'))
    expect(
      await screen.findByRole('heading', { name: `Deal ${AMBER_ID}?owner=everyone` }),
    ).toBeVisible()
  })

  it('a pointer resting on a row loads its deal first, and starts no review', async () => {
    size()
    const server = dealServer()
    const { user } = renderDeals()
    const amber = rowNamed(await dealsList(), 'Sample Logistics new office')
    await user.hover(within(amber).getByText('No next step'))
    await waitFor(() => {
      expect(sentTo(server, 'GET', `${DEALS_PATH}/${AMBER_ID}`)).toHaveLength(1)
    })
    expect(server.sent.filter((one) => one.method === 'POST')).toEqual([])
  })

  it("a list that can't load says so, with Try again", async () => {
    size()
    const server = dealServer({ failList: true })
    const { user } = renderDeals()
    expect(await screen.findByText("The deals couldn't be loaded.")).toBeInTheDocument()
    expect(screen.queryByText(/active deals:/)).toBeNull()
    server.failList = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(names(await dealsList())).toEqual(['Northwind fitout', 'Sample Logistics new office'])
  })

  it('a link with an owner, an order or a rating that cannot be read opens on Me', async () => {
    size()
    const server = dealServer()
    renderDeals('/deals?owner=bad%20owner!&sort=oldest&rating=purple')
    expect(names(await dealsList())).toHaveLength(2)
    expect(lists(server)[0]?.toString()).toBe('owner=me&limit=50&offset=0')
  })
})

describe('a table on a wide box: every column has a head that names it', () => {
  /** The head row's words, in order, in the box a list sits in. */
  function headsOf(list: HTMLElement): (string | null)[] {
    const heads = list.parentElement?.querySelector('[data-slot="column-heads"]')
    return heads ? [...heads.children].map((head) => head.textContent) : []
  }

  const EVERYONE_GRID =
    'deals-table:grid-cols-[minmax(0,1.5fr)_minmax(7.5rem,1fr)_minmax(9rem,1fr)_6.5rem_9.5rem_10.5rem_6.5rem]'
  const MINE_GRID =
    'deals-table:grid-cols-[minmax(0,1.5fr)_minmax(7.5rem,1fr)_minmax(9rem,1fr)_6.5rem_9.5rem_10.5rem]'
  const HEADS = ['Deal', 'Status', 'Stage', 'Amount', 'Timing', 'Next step']

  it('Everyone: one head row names each column, Owner last, and each part sits in its column', async () => {
    asLaptop()
    dealServer()
    renderDeals('/deals?owner=everyone')
    const list = await dealsList()
    // The Everyone view needs a wider box to be a table: it has an Owner column more.
    expect(list.parentElement).toHaveClass('@container/deals-all')
    expect(headsOf(list)).toEqual([...HEADS, 'Owner'])
    const heads = document.querySelectorAll('[data-slot="column-heads"]')
    expect(heads).toHaveLength(1)
    // For the eye only: each part says what it is to a screen reader.
    expect(heads[0]).toHaveAttribute('aria-hidden', 'true')
    expect(heads[0]).toHaveClass('hidden', 'deals-table:grid', EVERYONE_GRID)

    // Each row is on the same grid, so its parts line up under the heads.
    for (const row of rowsOf(list)) expect(row).toHaveClass('deals-table:grid', EVERYONE_GRID)
    const red = rowNamed(list, 'Northwind fitout')
    expect(part(red, 'deal')).toHaveClass('deals-table:col-start-1')
    expect(part(red, 'status')).toHaveClass('deals-table:col-start-2')
    expect(within(red).getByText('Qualified Deal').parentElement).toHaveClass(
      'deals-table:col-start-3',
    )
    expect(within(red).getByText('A$450,000').closest('.deals-table\\:col-start-4')).not.toBeNull()
    expect(
      within(red).getByText('Closes in 15 days').closest('.deals-table\\:col-start-5'),
    ).not.toBeNull()
    expect(part(red, 'step')).toHaveClass('deals-table:col-start-6')
    expect(within(red).getByText('Jo S.').closest('.deals-table\\:col-start-7')).not.toBeNull()
  })

  it("one owner's list has no Owner column", async () => {
    asLaptop()
    dealServer()
    renderDeals()
    const list = await dealsList()
    expect(list.parentElement).toHaveClass('@container/deals-mine')
    expect(headsOf(list)).toEqual(HEADS)
    expect(rowNamed(list, 'Northwind fitout')).toHaveClass(MINE_GRID)
    expect(list.querySelector('[data-slot="owner-name"]')).toBeNull()
  })

  it('By rating has the head row over each group', async () => {
    asLaptop()
    dealServer()
    renderDeals('/deals?owner=everyone&sort=rating')
    const red = await dealsList('Deals off track')
    expect(headsOf(red)).toEqual([...HEADS, 'Owner'])
    expect(headsOf(screen.getByRole('list', { name: 'Deals that need a look' }))).toHaveLength(7)
  })

  it('on a narrow box (a phone) the head row hides, and each card labels its own facts', async () => {
    asPhone()
    dealServer()
    renderDeals('/deals?owner=everyone')
    const list = await dealsList()
    expect(document.querySelector('[data-slot="column-heads"]')).toHaveClass('hidden')
    const red = rowNamed(list, 'Northwind fitout')
    const facts = part(red, 'facts')
    for (const label of ['Stage', 'Amount', 'Timing', 'Owner']) {
      expect(within(facts).getByText(label)).toBeVisible()
    }
    expect(within(red).getByText('Qualified Deal')).toBeVisible()
    expect(within(red).getByText('Owner: Jo Sample')).toBeInTheDocument()
    expect(within(red).getByText('Jo S.')).toBeVisible()
  })
})
