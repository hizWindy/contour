/**
 * The Deals list (PLAN-V29 T5-5, choice 36), against a fake backend that answers as T5-5's routes
 * do (`fake-server.ts`), at a laptop's width (1440px) and a phone's (390px): whose deals, the list
 * red first with its counts in one sentence, the rating and the search, J, K and Enter, a row
 * opening its deal with the list it came from, and the empty states. Made-up names only: Northwind,
 * Sample Logistics, Sample Foods, Jo Sample and Sam Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useLocation, useParams } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import { queryKeys } from '@/api/query'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { DEALS_PATH, dealServer, sentTo, type DealServer } from './fake-server'
import { AMBER_ID, NO_ME, RED_ID } from './fixtures'
import DealsPage from './index'

/** Where a row leads: the deal's page, with the address it was opened at. */
function DealStub() {
  const { dealId = '' } = useParams()
  const { search } = useLocation()
  return <h1>{`Deal ${dealId}${search}`}</h1>
}

function renderDeals(path = '/deals') {
  const router = createMemoryRouter(
    [
      { path: '/deals', element: <DealsPage /> },
      { path: '/deals/:dealId', element: <DealStub /> },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

function bodyRows(table: HTMLElement): HTMLElement[] {
  return within(table)
    .getAllByRole('row')
    .filter((row) => row.hasAttribute('data-row-id'))
}

/** The deals listed, by name, in order. */
function names(table: HTMLElement): string[] {
  return bodyRows(table).map((row) => row.querySelector('button')?.textContent ?? '')
}

/** The list, once it shows its rows. */
async function dealsTable(): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name: 'Deals' })
  await waitFor(() => {
    expect(bodyRows(table).length).toBeGreaterThan(0)
  })
  return table
}

/** Each list asked for, as its query. */
function lists(server: DealServer): URLSearchParams[] {
  return sentTo(server, 'GET', DEALS_PATH).map((one) => one.search)
}

function header(table: HTMLElement, name: string): HTMLElement {
  return within(table).getByRole('columnheader', { name })
}

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file.
  toast.dismiss()
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('the Deals list, on %s', (_width, size) => {
  it('lists my active deals red first, each with its rating, top flag and one step, and says the counts', async () => {
    size()
    const server = dealServer()
    renderDeals()
    expect(screen.getByRole('heading', { level: 1, name: 'Deals' })).toBeInTheDocument()
    const table = await dealsTable()

    // Me (Jo Sample) has the red and the amber deal; the green one is Sam Sample's.
    expect(names(table)).toEqual(['Northwind fitout', 'Sample Logistics new office'])
    const [red, amber] = bodyRows(table)
    if (!red || !amber) throw new Error('Two rows expected')
    expect(within(red).getByText('Red')).toHaveAttribute('data-rating', 'red')
    expect(within(red).getByText('Northwind')).toBeInTheDocument()
    expect(within(red).getByText('No contact for 3 months')).toBeInTheDocument()
    expect(within(red).getByText('Call the main contact this week')).toBeInTheDocument()
    expect(within(red).getByText('Qualified Deal')).toBeInTheDocument()
    expect(within(red).getByText('52 days in stage')).toBeInTheDocument()
    expect(within(red).getByText('A$450,000')).toBeInTheDocument()
    expect(within(red).getByText('15 Nov 2026')).toBeInTheDocument()
    expect(within(amber).getByText('Amber')).toHaveAttribute('data-rating', 'amber')
    expect(within(amber).getByText('No next step')).toBeInTheDocument()

    // The counts in one sentence: the owner's, before the rating and the search.
    expect(
      screen.getByText('You have 2 active deals: 1 red, 1 amber and 0 green.'),
    ).toBeInTheDocument()
    // It asked for Me's first page, and no review: the list is a free read.
    expect(lists(server)[0]?.toString()).toBe('owner=me&limit=50&offset=0')
    expect(server.sent.filter((one) => one.method === 'POST')).toEqual([])
  })

  it('on a phone the rows keep the deal and its rating; the rest is on the deal page', async () => {
    size()
    dealServer()
    renderDeals()
    const table = await dealsTable()
    // What tells the rows apart stays at every width.
    expect(header(table, 'Deal')).not.toHaveClass('max-sm:hidden')
    expect(header(table, 'Rating')).not.toHaveClass('max-sm:hidden', 'max-md:hidden')
    // The rest folds away under 640px, 768px and 1024px.
    expect(header(table, 'Top flag')).toHaveClass('max-sm:hidden')
    expect(header(table, 'Stage')).toHaveClass('max-md:hidden')
    expect(header(table, 'Amount')).toHaveClass('max-md:hidden')
    expect(header(table, 'Close date')).toHaveClass('max-md:hidden')
    expect(header(table, 'Last contact')).toHaveClass('max-lg:hidden')
    // One owner's list has no owner column.
    expect(within(table).queryByRole('columnheader', { name: 'Owner' })).toBeNull()
  })

  it('Whose deals: Me first, then each teammate, then everyone, each with a count', async () => {
    size()
    const server = dealServer()
    const { user, router } = renderDeals()
    const table = await dealsTable()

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

    // A teammate: their deals, their counts, and the address keeps them.
    await user.click(within(picker).getByRole('option', { name: 'Sam Sample, 1 active deal' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=88')
    })
    await waitFor(() => {
      expect(names(table)).toEqual(['Sample Foods refit'])
    })
    expect(lists(server).at(-1)?.get('owner')).toBe('88')
    expect(
      screen.getByText('Sam Sample has 1 active deal: 0 red, 0 amber and 1 green.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Whose deals: Sam Sample' })).toBeInTheDocument()

    // Everyone: every deal, red first, with whose it is.
    await user.click(screen.getByRole('button', { name: 'Whose deals: Sam Sample' }))
    await user.click(await screen.findByRole('option', { name: 'Everyone, 3 active deals' }))
    await waitFor(() => {
      expect(names(table)).toEqual([
        'Northwind fitout',
        'Sample Logistics new office',
        'Sample Foods refit',
      ])
    })
    expect(router.state.location.search).toBe('?owner=everyone')
    expect(screen.getByText('3 active deals: 1 red, 1 amber and 1 green.')).toBeInTheDocument()
    const owner = header(table, 'Owner')
    // The owner's column is the first to fold away, under 1024px.
    expect(owner).toHaveClass('max-lg:hidden')
    expect(within(bodyRows(table)[2] ?? table).getByText('Sam Sample')).toBeInTheDocument()

    // Back to Me: the default stays out of the address.
    await user.click(screen.getByRole('button', { name: 'Whose deals: Everyone' }))
    await user.click(await screen.findByRole('option', { name: 'Me, 2 active deals' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
    await waitFor(() => {
      expect(names(table)).toEqual(['Northwind fitout', 'Sample Logistics new office'])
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
    expect(screen.getByText('Counting the deals.')).toBeInTheDocument()

    server.release?.()
    expect(await screen.findByText(NO_ME.me_sentence ?? '')).toBeInTheDocument()
    const table = await dealsTable()
    expect(names(table)).toEqual([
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

  it('the rating narrows the list, and the address keeps it', async () => {
    size()
    const server = dealServer()
    const { user, router } = renderDeals('/deals?owner=everyone')
    const table = await dealsTable()
    const rating = screen.getByRole('radiogroup', { name: 'Rating' })
    expect(
      within(rating)
        .getAllByRole('radio')
        .map((radio) => radio.textContent),
    ).toEqual(['All', 'Red', 'Amber', 'Green'])

    await user.click(within(rating).getByRole('radio', { name: 'Green' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone&rating=green')
    })
    await waitFor(() => {
      expect(names(table)).toEqual(['Sample Foods refit'])
    })
    expect(lists(server).at(-1)?.get('rating')).toBe('green')
    // The counts stay the owner's, before the rating.
    expect(screen.getByText('3 active deals: 1 red, 1 amber and 1 green.')).toBeInTheDocument()

    await user.click(within(rating).getByRole('radio', { name: 'All' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone')
    })
  })

  it('the search asks once typing pauses; no match says so, with Clear the filters', async () => {
    size()
    const server = dealServer()
    const { user, router } = renderDeals('/deals?owner=everyone')
    await dealsTable()
    const search = screen.getByRole('searchbox', { name: 'Search deals by deal or company name' })
    // As many characters as the route takes.
    expect(search).toHaveAttribute('maxlength', '100')

    await user.type(search, 'logistics')
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone&q=logistics')
    })
    const table = await dealsTable()
    await waitFor(() => {
      expect(names(table)).toEqual(['Sample Logistics new office'])
    })
    expect(lists(server).at(-1)?.get('q')).toBe('logistics')

    await user.clear(search)
    await user.type(search, 'vitera')
    expect(await screen.findByRole('heading', { name: 'No deals match.' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear the filters' }))
    // The owner stays: only the rating and the words go.
    await waitFor(() => {
      expect(router.state.location.search).toBe('?owner=everyone')
    })
    expect(search).toHaveValue('')
    await waitFor(() => {
      expect(names(table)).toHaveLength(3)
    })
  })

  it('an owner with no active deals: the empty list says so, in the words the server gives', async () => {
    size()
    dealServer({ deals: [] })
    renderDeals()
    expect(await screen.findByRole('heading', { name: 'No active deals.' })).toBeInTheDocument()
    expect(screen.getByText(/after its next sync/)).toBeInTheDocument()
    expect(
      screen.getByText('You have 0 active deals: 0 red, 0 amber and 0 green.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear the filters' })).toBeNull()
  })

  it('J and K move through the rows, each loaded first for free, and Enter opens one', async () => {
    size()
    const server = dealServer()
    const { user, router } = renderDeals()
    const table = await dealsTable()
    const [red, amber] = bodyRows(table)
    if (!red || !amber) throw new Error('Two rows expected')

    await user.keyboard('j')
    expect(red).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('j')
    expect(amber).toHaveAttribute('aria-selected', 'true')
    expect(red).toHaveAttribute('aria-selected', 'false')
    await user.keyboard('k')
    expect(red).toHaveAttribute('aria-selected', 'true')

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

  it("a click opens the deal's page, carrying the list it came from", async () => {
    size()
    dealServer()
    const { user } = renderDeals('/deals?owner=everyone&rating=amber&page=1')
    const table = await dealsTable()
    await user.click(within(table).getByRole('button', { name: 'Sample Logistics new office' }))
    expect(
      await screen.findByRole('heading', {
        name: `Deal ${AMBER_ID}?owner=everyone&rating=amber`,
      }),
    ).toBeVisible()
  })

  it('a pointer resting on a row loads its deal first, and starts no review', async () => {
    size()
    const server = dealServer()
    const { user } = renderDeals()
    const table = await dealsTable()
    const [, amber] = bodyRows(table)
    if (!amber) throw new Error('Two rows expected')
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
    const table = await dealsTable()
    expect(names(table)).toEqual(['Northwind fitout', 'Sample Logistics new office'])
  })

  it('a link with an owner that cannot be read opens on Me', async () => {
    size()
    const server = dealServer()
    renderDeals('/deals?owner=bad%20owner!&rating=purple')
    const table = await dealsTable()
    expect(names(table)).toHaveLength(2)
    expect(lists(server)[0]?.toString()).toBe('owner=me&limit=50&offset=0')
  })
})
