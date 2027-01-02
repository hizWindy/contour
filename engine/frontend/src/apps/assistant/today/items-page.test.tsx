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

  it('says a number once in a row of Waiting on you, as Finance sends its items', async () => {
    asLaptop()
    openToday(
      day({
        items: [
          // Many claims: the count beside a title with no number.
          waitingItem({ title: 'claims to approve', count: 3 }),
          // One claim: the title says it, and no count comes.
          waitingItem({ id: 'sample:one', title: '1 claim to approve', count: null }),
          // The card statement: one thing, and its title holds its own number.
          waitingItem({
            id: 'sample:statement',
            kind: 'card_statement',
            title: 'Card statement: 37 lines to code, due Mon',
            count: null,
            button: 'Code',
            line: 'November 2026.',
          }),
          // A title that says its number and comes with the count too (an older answer).
          waitingItem({ id: 'sample:both', title: '3 claims to approve', count: 3 }),
          waitingItem({
            id: 'sample:lines',
            title: 'Card statement: 1,037 lines to code, due Mon',
            count: 1037,
          }),
        ],
      }),
    )
    const waiting = await tile('Waiting on you')
    const rows = waiting.getAllByRole('article').filter((row) => {
      return row.getAttribute('data-row')?.startsWith('item:')
    })
    expect(rows.map((row) => row.getAttribute('aria-labelledby'))).not.toContain(null)
    const said = rows.map((row) => {
      const title = document.getElementById(row.getAttribute('aria-labelledby') ?? '')
      return title?.textContent
    })
    expect([...said].sort()).toEqual(
      [
        '3 claims to approve',
        '1 claim to approve',
        'Card statement: 37 lines to code, due Mon',
        '3 claims to approve',
        'Card statement: 1,037 lines to code, due Mon',
      ].sort(),
    )
  })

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

describe('an item for Next up that its tile has no room for (PLAN-V35 T1-5)', () => {
  /** How many times these words are on the page, hidden or not. */
  const timesOnPage = (words: string): number => screen.queryAllByText(words).length

  const HANDOVER = item({
    id: 'sample:handover',
    kind: 'handover',
    title: 'Finish the handover',
    line: null,
    link: '/sample/handover',
    // 1:00 pm, in 4 hours.
    due_at: '2026-11-19T13:00:00+11:00',
  })

  it.each(WIDTHS)(
    'is a row of Waiting on you behind an overdue task, a meeting at 10:00 and a task due today, at %s',
    async (_, setWidth) => {
      setWidth()
      const { user } = openToday(
        today({
          parts: ['tasks', 'meetings'],
          tasks: [
            task({ id: 't1' }),
            task({ id: 't2', subject: 'Email the floor plan', group: 'today', overdue: false }),
          ],
          meetings: [meeting()],
          deal_steps: [],
          calls: { to_confirm: 0, needs_look: 0 },
          items: [item(), HANDOVER],
        }),
      )
      // Next up's tile is full of the three things ahead of them.
      const nextUp = await tile('Next up')
      expect(nextItem()).toHaveAccessibleName(/Call Jo Sample about the quote/)
      const then = nextUp.getByText('Then:').parentElement
      expect(then).toHaveTextContent('Fitout catch-up')
      expect(then).toHaveTextContent('Email the floor plan')
      // So both items are rows of Waiting on you, in the server's order. The tile shows for
      // them, though this person sees none of its own parts.
      const waiting = await tile('Waiting on you')
      const rows = waiting.getAllByRole('article')
      expect(rows.map((row) => row.getAttribute('data-row'))).toEqual([
        'item:sample:claim_sent_back:7f3a',
        'item:sample:handover',
      ])
      const [sentBack, handover] = rows as [HTMLElement, HTMLElement]
      expect(sentBack).toHaveAccessibleName('Fix the claim sent back')
      expect(sentBack).toHaveTextContent('Add the receipt for the taxi')
      expect(
        within(sentBack).getByRole('link', { name: 'Open: Fix the claim sent back' }),
      ).toHaveAttribute('href', '/sample/claims/7f3a')
      // When it is due shows under it; not late, so not Ochre.
      expect(handover).toHaveAccessibleName('Finish the handover')
      const due = within(handover).getByText('Due today, 1:00 pm')
      expect(due).not.toHaveClass('text-review-ink')
      // Each is on the page once.
      expect(timesOnPage('Fix the claim sent back')).toBe(1)
      expect(timesOnPage('Finish the handover')).toBe(1)
      await user.click(within(handover).getByRole('link', { name: 'Open: Finish the handover' }))
      expect(where()).toBe('/sample/handover')
    },
  )

  it.each(WIDTHS)(
    'shows all of 5 for Next up and 5 that wait, each once, in the server’s order, at %s',
    async (_, setWidth) => {
      setWidth()
      const todo = ['a', 'b', 'c', 'd', 'e'].map((letter) =>
        item({
          id: `sample:todo-${letter}`,
          title: `To do ${letter}`,
          line: null,
          link: `/sample/todo-${letter}`,
        }),
      )
      const waits = ['v', 'w', 'x', 'y', 'z'].map((letter) =>
        waitingItem({
          id: `sample:wait-${letter}`,
          title: `Waits ${letter}`,
          count: null,
          line: null,
          link: `/sample/wait-${letter}`,
        }),
      )
      const { user } = openToday(
        today({
          parts: ['tasks'],
          tasks: [],
          deal_steps: [],
          calls: { to_confirm: 0, needs_look: 0 },
          items: [...todo, ...waits],
        }),
      )
      // The tile takes the first 3: Next up, and two in Then.
      const nextUp = await tile('Next up')
      expect(nextItem()).toHaveAccessibleName(/^To do a/)
      const then = nextUp.getByText('Then:').parentElement
      if (!then) throw new Error('no Then')
      expect(
        within(then)
          .getAllByRole('listitem')
          .map((line) => line.textContent),
      ).toEqual([expect.stringContaining('To do b'), expect.stringContaining('To do c')])
      // The other 2 lead Waiting on you, then the 5 that wait: the first 5, and the rest after one
      // press (PLAN-V41 T1-6).
      const waiting = await tile('Waiting on you')
      const rows = () => waiting.getAllByRole('article').map((row) => row.getAttribute('data-row'))
      const order = [
        'item:sample:todo-d',
        'item:sample:todo-e',
        ...['v', 'w', 'x', 'y', 'z'].map((letter) => `item:sample:wait-${letter}`),
      ]
      expect(rows()).toEqual(order.slice(0, 5))
      await user.click(
        waiting.getByRole('button', { name: 'Show all 7 things waiting on you', expanded: false }),
      )
      expect(rows()).toEqual(order)
      // All 10 are on the page, each once.
      for (const one of [...todo, ...waits]) {
        expect(timesOnPage(one.title), one.title).toBe(1)
      }
    },
  )

  it('stays on the page after Not now: a row of Waiting on you, late in Ochre, till Undo', async () => {
    asLaptop()
    const { user } = openToday(
      today({
        parts: ['tasks', 'meetings'],
        tasks: [
          task({ id: 't2', subject: 'Email the floor plan', group: 'today', overdue: false }),
          task({ id: 't3', subject: 'Send the samples', group: 'today', overdue: false }),
        ],
        meetings: [meeting()],
        deal_steps: [],
        calls: { to_confirm: 0, needs_look: 0 },
        // Due at 8:30 am, half an hour ago: it leads Next up.
        items: [item({ due_at: '2026-11-18T21:30:00Z' })],
      }),
    )
    await tile('Next up')
    expect(nextItem()).toHaveAccessibleName(/^Fix the claim sent back/)
    // Nothing waits, and the tile shows the item: no Waiting on you.
    expect(screen.queryByRole('region', { name: 'Waiting on you' })).toBeNull()
    await user.click(within(nextItem()).getByRole('button', { name: /^Not now/ }))
    // It went to the end of the list, behind the meeting and two tasks: now a row here.
    const waiting = await tile('Waiting on you')
    const row = waiting.getByRole('article')
    expect(row).toHaveAttribute('data-row', 'item:sample:claim_sent_back:7f3a')
    const due = within(row).getByText('Overdue, due today, 8:30 am')
    expect(due).toHaveClass('text-review-ink')
    // Never by colour alone: its clock comes with the words.
    expect(due.querySelector('svg')).not.toBeNull()
    // The newest toast's Undo: an earlier test's toast may still be on the page.
    const undo = (await screen.findAllByRole('button', { name: 'Undo' })).at(-1)
    if (!undo) throw new Error('no Undo')
    await user.click(undo)
    await waitFor(() => {
      expect(nextItem()).toHaveAccessibleName(/^Fix the claim sent back/)
    })
    expect(screen.queryByRole('region', { name: 'Waiting on you' })).toBeNull()
  })

  it('J and K go through the 5 rows that show, then on from the first new one', async () => {
    asLaptop()
    const waits = [1, 2, 3, 4, 5, 6, 7].map((number) =>
      waitingItem({
        id: `sample:wait-${String(number)}`,
        title: `Waits ${String(number)}`,
        count: null,
        link: `/sample/wait-${String(number)}`,
      }),
    )
    const { user } = openToday(
      today({
        parts: ['tasks'],
        tasks: [],
        deal_steps: [],
        calls: { to_confirm: 0, needs_look: 0 },
        items: waits,
      }),
    )
    const waiting = await tile('Waiting on you')
    const at = () => document.activeElement?.getAttribute('data-row')
    await user.keyboard('jjjjj')
    expect(at()).toBe('item:sample:wait-5')
    // The sixth is folded away: J has nowhere further to go.
    await user.keyboard('j')
    expect(at()).toBe('item:sample:wait-5')
    await user.click(waiting.getByRole('button', { name: /^Show all 7/ }))
    expect(at()).toBe('item:sample:wait-6')
    await user.keyboard('j')
    expect(at()).toBe('item:sample:wait-7')
    await user.click(waiting.getByRole('button', { name: 'Show less', expanded: true }))
    expect(waiting.getAllByRole('article')).toHaveLength(5)
    await user.keyboard('{Enter}')
    // Enter on the button opened the list again, and no folded row's page.
    expect(where()).toBe('/assistant')
  })

  it('on a phone, takes the whole width with Tasks over it, in the same order', async () => {
    asPhone()
    openToday(day({ items: [waitingItem()] }))
    await tile('Waiting on you')
    for (const title of ['Tasks', 'Waiting on you']) {
      expect(screen.getByRole('region', { name: title }), title).toHaveClass('col-span-2')
    }
  })

  it('on a phone, shares a row with Tasks while it holds only numbers', async () => {
    asPhone()
    openToday(day())
    await tile('Waiting on you')
    for (const title of ['Tasks', 'Waiting on you']) {
      expect(screen.getByRole('region', { name: title }), title).not.toHaveClass('col-span-2')
    }
  })

  it('is reached by J after the tile’s own rows, and Enter opens its page', async () => {
    asLaptop()
    const { user } = openToday(
      today({
        parts: ['tasks'],
        tasks: [task({ id: 't1' })],
        deal_steps: [],
        calls: { to_confirm: 0, needs_look: 0 },
        items: [
          item({ id: 'sample:a', title: 'To do a', link: '/sample/a' }),
          item({ id: 'sample:b', title: 'To do b', link: '/sample/b' }),
          item({ id: 'sample:c', title: 'To do c', link: '/sample/c' }),
        ],
      }),
    )
    await tile('Waiting on you')
    // Next up (the task), the Tasks tile's row, then the item the tile has no room for.
    await user.keyboard('jjj')
    expect(document.activeElement?.getAttribute('data-row')).toBe('item:sample:c')
    await user.keyboard('{Enter}')
    expect(where()).toBe('/sample/c')
  })
})
