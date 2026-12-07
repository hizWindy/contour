/**
 * Other projects' items on Today's page (PLAN-V35 T1-4, choice 7), against a fake server, at a
 * laptop's width and a phone's: a made-up project's items in Next up, "Then:" and Waiting on you,
 * in order; each item's words, its number and its one button to its own page; a link that isn't a
 * page of this app, which draws no button; Not now and its Undo; the keys; and a page with no
 * items, which is what it was. Made-up names only: the project "sample", Sample Logistics Pty Ltd,
 * Vitera Pty Ltd, Jo Sample.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import type { Today } from '@/api/types'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { item, meeting, task, TEST_NOW, today, waitingItem } from './fixtures'
import TodayPage from './index'

const TODAY = '/api/v1/companies/assistant/today'
const OPTIONS = '/api/v1/companies/call-notes/options'
const ITEMS = '/api/v1/today/items'

const WIDTHS: [string, () => void][] = [
  ['1440px', asLaptop],
  ['390px', asPhone],
]

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

function openToday(answer: Today) {
  const calls = mockApi({ [TODAY]: answer, [OPTIONS]: { enabled: false } })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path="/assistant" element={<TodayPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </>,
    { queryClient, route: '/assistant' },
  )
  return { calls, ...view }
}

/** A quiet day of Jo Sample's: a task due today and a meeting at 3:00 pm, then the items. */
function day(change: Partial<Today> = {}): Today {
  return today({
    parts: ['tasks', 'meetings', 'calls'],
    tasks: [task({ id: 't2', subject: 'Email the floor plan', group: 'today', overdue: false })],
    meetings: [
      meeting({ starts_at: '2026-11-19T15:00:00+11:00', ends_at: '2026-11-19T16:00:00+11:00' }),
    ],
    calls: { to_confirm: 2, needs_look: 0 },
    deal_steps: [],
    ...change,
  })
}

async function tile(title: string) {
  return within(await screen.findByRole('region', { name: title }))
}

const nextItem = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-slot="next-up-item"]')
  if (!found) throw new Error('Next up has no item')
  return found
}

const where = (): string => screen.getByTestId('where').textContent

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  vi.useRealTimers()
  window.localStorage.clear()
})

describe("a project's items on Today", () => {
  it.each(WIDTHS)(
    'leads Next up when it is late, with its words and one Navy button to its page, at %s',
    async (_, setWidth) => {
      setWidth()
      const late = item({ due_at: '2026-11-18T21:30:00Z', button: 'Fix it' })
      const { user } = openToday(day({ items: [late, waitingItem()] }))
      const nextUp = await tile('Next up')
      expect(nextItem()).toHaveAttribute('data-kind', 'item')
      expect(nextItem()).toHaveAttribute('data-item-kind', 'claim_sent_back')
      expect(nextItem()).toHaveAccessibleName(
        'Fix the claim sent back Add the receipt for the taxi',
      )
      // Late: its due words are Ochre, with the clock and the word.
      expect(within(nextItem()).getByText('Overdue, due today, 8:30 am').closest('p')).toHaveClass(
        'text-review-ink',
      )
      // Its own word on the page's one Navy button, to its own page.
      const main = within(nextItem()).getByRole('link', { name: 'Fix it: Fix the claim sent back' })
      expect(main).toHaveAttribute('href', '/sample/claims/7f3a')
      expect(main).toHaveAttribute('data-variant', 'default')
      expect(within(nextItem()).getByRole('button', { name: /^Not now/ })).toBeInTheDocument()
      expect(within(nextItem()).queryByRole('button', { name: /^Done/ })).toBeNull()
      // Then: today's task, then the calls to confirm. The item that waits isn't in the list.
      const then = nextUp.getByText('Then:').parentElement
      expect(then).toHaveTextContent('Email the floor plan')
      expect(then).toHaveTextContent('2 calls to confirm')
      expect(then).not.toHaveTextContent('Claims to approve')
      await user.click(main)
      expect(where()).toBe('/sample/claims/7f3a')
    },
  )

  it("comes after today's tasks with no due time, in Then, as a link to its page", async () => {
    asLaptop()
    openToday(day({ items: [item()] }))
    const nextUp = await tile('Next up')
    expect(nextItem()).toHaveAccessibleName(/Email the floor plan/)
    const then = nextUp.getByText('Then:').parentElement
    if (!then) throw new Error('no Then')
    const lines = within(then).getAllByRole('listitem')
    expect(lines.map((line) => line.textContent)).toEqual([
      expect.stringContaining('Fix the claim sent back'),
      expect.stringContaining('2 calls to confirm'),
    ])
    expect(within(lines[0]).getByRole('link')).toHaveAttribute('href', '/sample/claims/7f3a')
    expect(lines[0]).toHaveTextContent('Add the receipt for the taxi')
  })

  it.each(WIDTHS)(
    'is a row of Waiting on you, after its numbers: its number, title, line and button, at %s',
    async (_, setWidth) => {
      setWidth()
      const { user } = openToday(
        day({
          items: [
            waitingItem(),
            waitingItem({
              id: 'sample:statement',
              title: 'Card statement to code',
              count: null,
              button: null,
              line: null,
              link: '/sample/statement',
            }),
          ],
        }),
      )
      const waiting = await tile('Waiting on you')
      const rows = waiting.getAllByRole('article')
      expect(rows.map((row) => row.getAttribute('data-row'))).toEqual([
        'calls:to_confirm',
        'item:sample:claims_to_approve',
        'item:sample:statement',
      ])
      const [, claims, statement] = rows as [HTMLElement, HTMLElement, HTMLElement]
      expect(claims).toHaveAccessibleName('4 Claims to approve')
      expect(claims).toHaveTextContent('The oldest has waited 8 days')
      // The project's own word, quiet: Next up keeps the page's one Navy button.
      const approve = within(claims).getByRole('link', { name: 'Approve: Claims to approve' })
      expect(approve).toHaveAttribute('href', '/sample/approve')
      expect(approve).toHaveAttribute('data-variant', 'outline')
      // One thing, no word of its own: no number, and Open.
      expect(statement).toHaveAccessibleName('Card statement to code')
      expect(
        within(statement).getByRole('link', { name: 'Open: Card statement to code' }),
      ).toHaveAttribute('href', '/sample/statement')
      await user.click(approve)
      expect(where()).toBe('/sample/approve')
    },
  )

  it('draws no button for a link that is not a page of this app, in either place', async () => {
    asLaptop()
    openToday(
      today({
        parts: ['calls'],
        calls: { to_confirm: 0, needs_look: 0 },
        deal_steps: [],
        items: [
          item({ link: 'https://example.test/claims', button: 'Fix it' }),
          item({ id: 'sample:second', title: 'Send the weekly report', link: '//example.test/x' }),
          waitingItem({ link: 'javascript:alert(1)' }),
        ],
      }),
    )
    const nextUp = await tile('Next up')
    expect(nextItem()).toHaveAccessibleName(/^Fix the claim sent back/)
    expect(within(nextItem()).queryByRole('link')).toBeNull()
    // Not now still moves past it.
    expect(within(nextItem()).getByRole('button', { name: /^Not now/ })).toBeInTheDocument()
    // Then: its words, and no link.
    const then = nextUp.getByText('Then:').parentElement
    expect(then).toHaveTextContent('Send the weekly report')
    expect(then ? within(then).queryByRole('link') : null).toBeNull()
    const waiting = await tile('Waiting on you')
    expect(waiting.getByRole('article')).toHaveAccessibleName('4 Claims to approve')
    expect(waiting.queryByRole('link')).toBeNull()
    expect(
      document.querySelector('a[href^="http"], a[href^="//"], a[href^="javascript"]'),
    ).toBeNull()
  })

  it('goes to the end of the list with Not now, and comes back with Undo', async () => {
    asLaptop()
    const { user } = openToday(day({ items: [item({ due_at: '2026-11-18T21:30:00Z' })] }))
    await tile('Next up')
    expect(nextItem()).toHaveAccessibleName(/^Fix the claim sent back/)
    await user.click(within(nextItem()).getByRole('button', { name: /^Not now/ }))
    await waitFor(() => {
      expect(nextItem()).toHaveAccessibleName(/Email the floor plan/)
    })
    expect(
      await screen.findByText("Moved to the end of today's list: Fix the claim sent back"),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(nextItem()).toHaveAccessibleName(/^Fix the claim sent back/)
    })
  })

  it('works by the keys: J reaches a waiting item, and Enter opens its page', async () => {
    asLaptop()
    const { user } = openToday(
      today({
        parts: ['calls'],
        calls: { to_confirm: 0, needs_look: 0 },
        deal_steps: [],
        items: [item(), waitingItem()],
      }),
    )
    await tile('Next up')
    await user.keyboard('j')
    expect(document.activeElement).toBe(nextItem())
    await user.keyboard('j')
    expect(document.activeElement?.getAttribute('data-row')).toBe('item:sample:claims_to_approve')
    await user.keyboard('{Enter}')
    expect(where()).toBe('/sample/approve')
  })

  it('shows Waiting on you with "Nothing needs you right now." when an item only waits', async () => {
    asLaptop()
    openToday(today({ parts: ['tasks'], tasks: [], items: [waitingItem()] }))
    const nextUp = await tile('Next up')
    expect(nextUp.getByText('Nothing needs you right now.')).toBeInTheDocument()
    expect((await tile('Waiting on you')).getByRole('article')).toHaveAccessibleName(
      '4 Claims to approve',
    )
  })

  it.each(WIDTHS)(
    'is the page it was with no items, and never asks for the items on their own, at %s',
    async (_, setWidth) => {
      setWidth()
      const before = openToday(day())
      await tile('Next up')
      await tile('Waiting on you')
      const was = before.container.innerHTML
      before.unmount()
      const after = openToday(day({ items: [] }))
      await tile('Next up')
      await tile('Waiting on you')
      // React's ids differ between two renders; nothing else does.
      const plain = (html: string): string => html.replace(/(_r_|:r)[a-z0-9]+_?:?/g, 'id')
      expect(plain(after.container.innerHTML)).toBe(plain(was))
      expect(after.calls.some((call) => call.path === ITEMS)).toBe(false)
      expect(before.calls.some((call) => call.path === ITEMS)).toBe(false)
    },
  )
})
