/**
 * A deal's page (PLAN-V29 T5-5, choices 33 to 36), against a fake backend that answers as T5-5's
 * routes do (`fake-server.ts`), at a laptop's width (1440px) and a phone's (390px):
 *
 * - what HubSpot has, every check, the contacts and the playbook's steps;
 * - the review's states: a moment's wait, reviewing with the wait at Claude, ready, failed,
 *   refused, none that may start, and one already running;
 * - the quick review (PLAN-V31 T1-3): at once with no request of its own, Claude's review in its
 *   place once ready, kept when Claude fails, and marked as the checks' alone when none will come;
 * - Update HubSpot: the preview, the 5-second hold with Undo, then the send, once;
 * - Make it a task: the preview and the send with one Idempotency-Key;
 * - Next deal, J and K, in this page's place in the history, in the list's order and with its
 *   flag (PLAN-V31 T5-3); and what a Viewer sees.
 *
 * The clock is 12:00 pm on Monday 30 Nov 2026 in Melbourne. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { todayKey } from '@/api/hooks/assistant'
import { queryKeys } from '@/api/query'
import { AI_MADE, CAN_LEAVE } from '@/components/ai-working'
import { followAiWork } from '@/test/ai-work'
import { factIdsShown } from '@/test/fact-ids'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import DealPage from './deal-page'
import {
  BUSY,
  DAY_CAP,
  DEALS_PATH,
  dealServer,
  sentTo,
  STARTED_ID,
  TASKS_PATH,
  WORDS,
  type DealServer,
} from './fake-server'
import {
  AMBER,
  AMBER_ID,
  dealPage,
  fillsOut,
  GREEN,
  GREEN_ID,
  OVERDUE,
  OVERDUE_ID,
  readyReview,
  RED,
  RED_ID,
  REVIEW_ID,
  WRITE_ID,
} from './fixtures'
import { QUICK_COMING, QUICK_NOTHING, QUICK_ONLY } from './words'

/** 12:00 pm on Monday 30 Nov 2026 in Melbourne (+11:00). */
const NOW = new Date('2026-11-30T01:00:00Z')

const RED_PAGE = `${DEALS_PATH}/${RED_ID}`
const START = `${RED_PAGE}/review`
/** Reads of the review the page starts, and of the one the server already had. */
const READS = `${RED_PAGE}/reviews/${STARTED_ID}`
const READS_HELD = `${RED_PAGE}/reviews/${REVIEW_ID}`
const PREVIEW = `${RED_PAGE}/fills/preview`
const FILLS = `${RED_PAGE}/fills`

/** The review's email as one task: due today in Melbourne, on the company and the deal. */
const TASK = {
  company_key: '201',
  subject: 'Northwind: the revised floor plan',
  body: [
    'Hi, thanks for your time on the call last week.',
    'Here is the revised floor plan we talked about.',
    'Could we walk the site before the board meets?',
  ].join('\n'),
  due: '2026-11-30',
  kind: 'email',
  deal_id: RED_ID,
}

/** A clock that moves only when the test says: for the review's 2 seconds and its reads. */
function exactClock(): void {
  startManualClock()
  vi.setSystemTime(NOW)
}

/** A clock that also moves by itself: for the 5-second hold, as Results' tests do. */
function easyClock(): void {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(NOW)
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function ListStub() {
  const { search } = useLocation()
  return <h1>{`The list${search}`}</h1>
}

/** A deal's page, opened from the list (Back goes to it), or from a link. */
function renderDeal(path = `/deals/${RED_ID}?owner=me`, from: 'list' | 'link' = 'list') {
  const router = createMemoryRouter(
    [
      { path: '/deals', element: <ListStub /> },
      { path: '/deals/:dealId', element: <DealPage /> },
    ],
    from === 'list'
      ? { initialEntries: ['/deals', path], initialIndex: 1 }
      : { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

async function opened(name = 'Northwind fitout'): Promise<void> {
  await screen.findByRole('heading', { level: 1, name })
}

function reviewPart(): HTMLElement {
  return screen.getByRole('region', { name: 'The review' })
}

/** The shared "AI is working" piece's titles for the red deal's review (PLAN-V31 T2-3). */
const WAITING_TO_START = "Waiting to start reviewing Northwind's deal"
const REVIEWING = "Reviewing Northwind's deal"
const NOT_FINISHED = "Couldn't finish reviewing Northwind's deal"

/** The shared piece in the review, or null when no review of Claude's is on its way. */
function working(part: HTMLElement): HTMLElement | null {
  return part.querySelector<HTMLElement>('[data-slot=ai-working]')
}

/** The piece's steps, as their states: done, now, waiting or stopped. */
function stepStates(part: HTMLElement): (string | undefined)[] {
  return within(within(part).getByRole('list', { name: "How reviewing Northwind's deal is going" }))
    .getAllByRole('listitem')
    .map((item) => item.dataset.state)
}

function about(): HTMLElement {
  return screen.getByRole('complementary', { name: 'About the deal' })
}

/** The quick review's "This week" for the red deal: its top flag's action. */
const QUICK_WEEK = 'Call the main contact this week'

/** A list's items, as their text. */
function itemsOf(part: HTMLElement, name: string): (string | null)[] {
  return within(within(part).getByRole('region', { name }))
    .getAllByRole('listitem')
    .map((item) => item.textContent)
}

/** One line of what HubSpot has, by its label. */
function fact(label: string): string {
  const term = within(about()).getByText(label, { selector: 'dt' })
  return term.nextElementSibling?.textContent ?? ''
}

function posts(server: ReturnType<typeof dealServer>) {
  return server.sent.filter((one) => one.method === 'POST')
}

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file.
  toast.dismiss()
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])("a deal's page, on %s", (_width, size) => {
  it("shows the deal at a glance, what HubSpot has, every check and the stage's next steps", async () => {
    size()
    exactClock()
    dealServer()
    renderDeal()
    await opened()
    // Its place in the list it was opened from: Me's two deals.
    expect(screen.getByText('Northwind · Qualified Deal · Deal 1 of 2')).toBeInTheDocument()

    const glance = screen.getByRole('region', { name: 'The deal at a glance' })
    expect(within(glance).getByText('Off track')).toHaveAttribute('data-rating', 'red')
    expect(within(glance).getByText('No contact for 3 months')).toBeInTheDocument()
    expect(within(glance).getByText('Call the main contact this week')).toBeInTheDocument()
    expect(within(glance).getByText('Missing: amount, close date')).toBeInTheDocument()

    expect(fact('Stage')).toBe('Qualified Deal')
    expect(fact('Time in stage')).toBe('52 days')
    expect(fact('Pipeline')).toBe('Sales Pipeline')
    expect(fact('Amount')).toBe('A$450,000')
    expect(fact('Close date')).toBe('15 Dec 2026')
    expect(fact('Next step')).toBe('Not set')
    expect(fact('Owner')).toBe('Jo Sample')
    expect(fact('Contacts')).toBe('1 contact')
    expect(fact('Deal overview')).toBe('Two floors in the CBD.')
    expect(within(about()).getByRole('link', { name: /Open in HubSpot/ })).toHaveAttribute(
      'href',
      'https://app.hubspot.com/contacts/1/record/0-3/501',
    )
    expect(
      within(about()).getByText('From our copy of HubSpot, checked on 30 Nov 2026.'),
    ).toBeInTheDocument()

    const found = within(about()).getByRole('list', { name: 'What the checks found' })
    expect(
      within(found)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'No contact for 3 monthsCall the main contact this week',
      'In one stage for 52 days',
      'Needs HubSpot contacts',
    ])
    expect(within(about()).getByText('2 other checks are clear.')).toBeInTheDocument()
    expect(
      within(about()).getByText("HubSpot's contacts aren't in our copy yet."),
    ).toBeInTheDocument()
    const steps = within(about()).getByRole('list', { name: 'Good next steps at this stage' })
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Confirm the budget holder', 'Book a site visit'])

    // The first deal: no previous one, and the next is one key away (hidden on a phone).
    const nav = screen.getByRole('navigation', { name: 'Other deals in the list' })
    expect(within(nav).getByRole('button', { name: 'Previous deal' })).toBeDisabled()
    expect(within(nav).getByRole('button', { name: 'Next deal' })).toBeEnabled()
    expect(within(nav).getByText('J')).toHaveClass('max-sm:hidden')
  })

  it('starts the review once the page has been open 2 seconds, then reads it every 2 seconds', async () => {
    size()
    exactClock()
    const server = dealServer({ reads: 1, ahead: 2 })
    renderDeal()
    await opened()
    const part = reviewPart()
    expect(within(part).getByText(WAITING_TO_START)).toBeInTheDocument()
    expect(stepStates(part)).toEqual(['waiting', 'waiting', 'waiting'])

    // Not before 2 seconds: J and K through deals pay for none.
    await wait(1500)
    expect(sentTo(server, 'POST', START)).toHaveLength(0)
    await wait(600)
    await waitFor(() => {
      expect(sentTo(server, 'POST', START)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', START)[0]?.body).toEqual({ again: false })

    // Reviewing, at its first step, with the wait at Claude, and the shape of what is coming.
    expect(await within(part).findByText(REVIEWING)).toBeInTheDocument()
    expect(stepStates(part)).toEqual(['now', 'waiting', 'waiting'])
    // The line you see follows the count; the piece says its own one line for each change.
    expect(within(part).getByText('Waiting for Claude: 2 ahead of you.')).toBeInTheDocument()
    expect(sentTo(server, 'GET', READS)).toHaveLength(0)

    await wait(2000)
    await waitFor(() => {
      expect(sentTo(server, 'GET', READS)).toHaveLength(1)
    })
    expect(await within(part).findByText('Waiting for Claude: 1 ahead of you.')).toBeVisible()
    // The server's stage moved on: the deal is read, and HubSpot is checked now.
    expect(stepStates(part)).toEqual(['done', 'now', 'waiting'])

    await wait(2000)
    await waitFor(() => {
      expect(sentTo(server, 'GET', READS)).toHaveLength(2)
    })
    expect(
      await within(part).findByText('Call the CFO before the board meets on Friday.'),
    ).toBeInTheDocument()
    expect(working(part)).toBeNull()

    // Over: no more reads, and the deal's page was read once more.
    await wait(6000)
    expect(sentTo(server, 'GET', READS)).toHaveLength(2)
    expect(sentTo(server, 'GET', RED_PAGE)).toHaveLength(2)
    expect(sentTo(server, 'POST', START)).toHaveLength(1)
  })

  it("the piece follows the server's steps: the calls it reads, the usual time, and that you can leave (PLAN-V31 T2-3)", async () => {
    size()
    exactClock()
    dealServer({ reads: 2, ahead: null, calls: 8, usual: 20 })
    const { queryClient } = renderDeal()
    // The top bar follows the review this person starts, so the piece says they can leave.
    followAiWork(queryClient, { kind: 'deal_review', id: STARTED_ID })
    await opened()
    const part = reviewPart()
    await wait(2100)
    expect(await within(part).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(part).getByText('Usually about 20 seconds.')).toBeInTheDocument()
    expect(within(part).getByText(CAN_LEAVE)).toBeInTheDocument()
    expect(within(part).queryByText(/Waiting for Claude/)).toBeNull()
    expect(stepStates(part)).toEqual(['now', 'waiting', 'waiting'])
    // The piece grows as the server answers, so it sits under the quick review: what the rep
    // reads never moves.
    const quick = part.querySelector('[data-slot=quick-review]')
    const piece = working(part)
    expect(quick).not.toBeNull()
    expect(piece).not.toBeNull()
    expect(quick?.compareDocumentPosition(piece as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)

    await wait(2000)
    await waitFor(() => {
      expect(stepStates(part)).toEqual(['done', 'now', 'waiting'])
    })
    await wait(2000)
    // Writing the review, from the calls it reads: "Reading 8 calls".
    await waitFor(() => {
      expect(stepStates(part)).toEqual(['done', 'done', 'now'])
    })
    expect(
      within(part).getByText('Reading 8 calls', { selector: '[data-slot=ai-working-now]' }),
    ).toBeInTheDocument()
    // No AI work here says "Loading".
    expect(working(part)?.textContent).not.toMatch(/loading/i)

    await wait(2000)
    expect(
      await within(part).findByText('Call the CFO before the board meets on Friday.'),
    ).toBeInTheDocument()
    expect(working(part)).toBeNull()
    expect(within(part).queryByText(CAN_LEAVE)).toBeNull()
  })

  it("promises no notice for a review the top bar doesn't follow, like a teammate's (PLAN-V31 choice 20)", async () => {
    size()
    exactClock()
    dealServer({ reads: 2, ahead: null, calls: 8, usual: 20 })
    const { queryClient } = renderDeal()
    // The top bar holds only another review: this one is someone else's, or the morning job's.
    followAiWork(queryClient, { kind: 'deal_review', id: REVIEW_ID })
    await opened()
    const part = reviewPart()
    await wait(2100)
    expect(await within(part).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(part).getByText('Usually about 20 seconds.')).toBeInTheDocument()
    expect(within(part).queryByText(CAN_LEAVE)).toBeNull()
  })

  it('a deal left within 2 seconds is never reviewed', async () => {
    size()
    exactClock()
    const server = dealServer()
    const { user } = renderDeal(`/deals/${RED_ID}?owner=everyone`)
    await opened()
    await wait(1000)
    await user.keyboard('j')
    await opened('Sample Logistics new office')
    await wait(1000)
    await user.keyboard('j')
    await opened('Sample Foods refit')
    await wait(1500)
    expect(posts(server)).toEqual([])

    // The one the page stays on is reviewed, once.
    await wait(600)
    await waitFor(() => {
      expect(sentTo(server, 'POST', `${DEALS_PATH}/${GREEN_ID}/review`)).toHaveLength(1)
    })
    expect(posts(server)).toHaveLength(1)
  })

  it('a ready review shows at once, every line with its sources; Review again starts a new one', async () => {
    size()
    exactClock()
    const server = dealServer({ reviews: { [RED_ID]: readyReview() }, reads: 0 })
    const { user } = renderDeal()
    await opened()
    const part = reviewPart()

    expect(within(part).getByText('This week on this deal:')).toBeInTheDocument()
    const week = within(part).getByText('Call the CFO before the board meets on Friday.')
    const line = week.parentElement
    if (!line) throw new Error('The line has no parent')
    // One plain source line under it (PLAN-V32 T1-2): words, never F3 or C1.
    const source = within(line).getByRole('button', {
      name: 'Source: from the HubSpot deal and a call',
    })
    expect(source).toHaveTextContent('From the HubSpot deal and a call')
    await user.click(source)
    const list = screen.getByRole('dialog', { name: 'Sources' })
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.firstChild?.textContent),
    ).toEqual(['HubSpot deal', 'Call, 12 Nov'])
    expect(within(list).getByRole('link', { name: /Open in HubSpot/ })).toHaveAttribute(
      'href',
      'https://app.hubspot.com/contacts/1/record/0-48/9001',
    )
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Sources' })).toBeNull()

    const steps = within(part).getByRole('region', { name: 'Next steps' })
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Book a site walk with the CFO.Call, 12 Nov',
      'Send the revised floor plan.HubSpot deal',
    ])
    expect(
      within(within(part).getByRole('region', { name: "What's missing" })).getByText(
        'No decision maker is tagged on the deal.',
      ),
    ).toBeInTheDocument()
    const fills = within(part).getByRole('region', { name: 'Fields the calls can fill' })
    expect(within(fills).getByText('Second contact talked to:')).toBeInTheDocument()
    expect(within(fills).getByRole('link', { name: /the call on 12 Nov 2026/ })).toHaveAttribute(
      'href',
      'https://app.hubspot.com/contacts/1/record/0-48/9001',
    )
    const email = within(part).getByRole('region', { name: 'Suggested email' })
    expect(within(email).getByText('Northwind: the revised floor plan')).toBeInTheDocument()
    // One source line for the whole email, not one under each sentence (TBC at the look).
    expect(within(email).getAllByRole('button', { name: /^Source:/ })).toHaveLength(1)
    expect(
      within(email).getByRole('button', { name: 'Source: from the HubSpot deal and a call' }),
    ).toBeInTheDocument()
    // No fact id anywhere on the review: on its lines, in their names or in their hints.
    expect(factIdsShown(part)).toEqual([])
    expect(
      within(email).getByText(
        'Contour sends no email itself. Copy it, or make it a task in HubSpot.',
      ),
    ).toBeInTheDocument()
    expect(within(part).getByText('1 line left out: it had no source.')).toBeInTheDocument()
    expect(within(part).getByText('Reviewed 30 Nov 2026, 12:00 pm.')).toBeInTheDocument()

    // Ready: nothing is started, and nothing is read again, the deal's page neither.
    await wait(3000)
    expect(posts(server)).toEqual([])
    expect(sentTo(server, 'GET', READS_HELD)).toHaveLength(0)
    expect(sentTo(server, 'GET', RED_PAGE)).toHaveLength(1)

    await user.click(await within(part).findByRole('button', { name: 'Review again' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', START)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', START)[0]?.body).toEqual({ again: true })
    expect(await within(part).findByText(REVIEWING)).toBeInTheDocument()
    await wait(2100)
    await waitFor(() => {
      expect(working(part)).toBeNull()
    })
    expect(within(part).getByText('Call the CFO before the board meets on Friday.')).toBeVisible()
  })

  it("a failed review says why, in the server's words, with Review again", async () => {
    size()
    exactClock()
    const server = dealServer({
      reviews: {
        [RED_ID]: readyReview({
          status: 'failed',
          review: null,
          sources: [],
          error: WORDS.claudeBusy,
        }),
      },
    })
    const { user } = renderDeal()
    await opened()
    const part = reviewPart()
    expect(within(part).getByText(NOT_FINISHED)).toBeInTheDocument()
    expect(within(part).getByText(WORDS.claudeBusy)).toBeInTheDocument()
    // The quick review in its place, from the deal's checks.
    expect(within(part).getByText(QUICK_WEEK)).toBeInTheDocument()
    expect(within(part).getByText(QUICK_ONLY)).toBeInTheDocument()
    await wait(3000)
    expect(posts(server)).toEqual([])

    // Review again is with why, in the piece, and only there.
    const piece = working(part)
    if (!piece) throw new Error('No piece')
    expect(within(part).getAllByRole('button', { name: 'Review again' })).toHaveLength(1)
    await user.click(await within(piece).findByRole('button', { name: 'Review again' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', START)[0]?.body).toEqual({ again: true })
    })
  })

  it('when no review may start, the page says why, and starts none', async () => {
    size()
    exactClock()
    const server = dealServer({
      pages: { [RED_ID]: { review_can_start: false, review_note: WORDS.reviewsOff } },
    })
    renderDeal()
    await opened()
    const part = reviewPart()
    expect(within(part).getByText(WORDS.reviewsOff)).toBeInTheDocument()
    await wait(3000)
    expect(posts(server)).toEqual([])
    expect(within(part).queryByRole('button', { name: 'Review again' })).toBeNull()
  })

  it("a start the server refuses says so in its words; the deal's checks still show", async () => {
    size()
    exactClock()
    const server = dealServer({ refuse: DAY_CAP })
    renderDeal()
    await opened()
    await wait(2100)
    const part = reviewPart()
    expect(await within(part).findByText(WORDS.dayCap)).toBeInTheDocument()
    expect(within(part).getByText("Deal reviews have reached today's limit.")).toBeInTheDocument()
    expect(working(part)).toBeNull()
    expect(within(part).queryByRole('button', { name: 'Review again' })).toBeNull()
    // A 409 is a firm no for today: asking again wouldn't change it.
    expect(within(part).queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(within(about()).getByRole('list', { name: 'What the checks found' })).toBeVisible()
    // The quick review stays under the refusal, and says no review of Claude's is coming.
    expect(within(part).getByText(QUICK_WEEK)).toBeInTheDocument()
    expect(within(part).getByText(QUICK_ONLY)).toBeInTheDocument()
    expect(within(part).queryByText(QUICK_COMING)).toBeNull()
    // Asked once: the page doesn't keep trying.
    await wait(5000)
    expect(sentTo(server, 'POST', START)).toHaveLength(1)
  })

  it('a review already running when the page opens is read, not started again', async () => {
    size()
    exactClock()
    const server = dealServer({
      reviews: {
        [RED_ID]: readyReview({
          status: 'reviewing',
          review: null,
          sources: [],
          finished_at: null,
        }),
      },
      reads: 0,
    })
    renderDeal()
    await opened()
    const part = reviewPart()
    expect(within(part).getByText(REVIEWING)).toBeInTheDocument()
    await wait(2100)
    await waitFor(() => {
      expect(sentTo(server, 'GET', READS_HELD)).toHaveLength(1)
    })
    expect(
      await within(part).findByText('Call the CFO before the board meets on Friday.'),
    ).toBeInTheDocument()
    expect(posts(server)).toEqual([])
  })

  it("opens on a quick review at once, from the deal's checks, with no request of its own (PLAN-V31 T1-3)", async () => {
    size()
    exactClock()
    const server = dealServer()
    renderDeal()
    await opened()
    const part = reviewPart()
    // At once, in the shape of Claude's review: what to do this week, the next steps (the other
    // flags' actions, then the playbook's) and what's missing. Never grey lines.
    expect(within(part).getByText(QUICK_COMING)).toBeInTheDocument()
    expect(within(part).getByText(WAITING_TO_START)).toBeInTheDocument()
    expect(within(part).getByText('This week on this deal:')).toBeInTheDocument()
    expect(within(part).getByText(QUICK_WEEK)).toBeInTheDocument()
    expect(itemsOf(part, 'Next steps')).toEqual(['Confirm the budget holder', 'Book a site visit'])
    expect(itemsOf(part, "What's missing")).toEqual(['Amount', 'Close date'])
    expect(part.querySelector('[data-slot=skeleton]')).toBeNull()
    expect(within(part).queryByText(AI_MADE)).toBeNull()
    // It asked for nothing of its own: only reads, of who is signed in and of the deal's page
    // (and the next deal's, fetched ahead as before), and no review yet.
    expect(sentTo(server, 'GET', RED_PAGE)).toHaveLength(1)
    const reads = ['GET /api/v1/auth/me', `GET ${RED_PAGE}`, `GET ${DEALS_PATH}/${AMBER_ID}`]
    for (const one of server.sent) expect(reads).toContain(`${one.method} ${one.path}`)
  })

  it("Claude's review takes the quick review's place once it is ready", async () => {
    size()
    exactClock()
    dealServer({ reads: 1, ahead: null })
    renderDeal()
    await opened()
    const part = reviewPart()
    await wait(2100)
    // Reviewing: the piece says so, and the quick review stays in view meanwhile.
    expect(await within(part).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(part).getByText(QUICK_COMING)).toBeInTheDocument()
    expect(within(part).getByText(QUICK_WEEK)).toBeInTheDocument()
    expect(part.querySelector('[data-slot=skeleton]')).toBeNull()

    await wait(2000)
    expect(within(part).getByText(QUICK_WEEK)).toBeInTheDocument()
    await wait(2000)
    expect(
      await within(part).findByText('Call the CFO before the board meets on Friday.'),
    ).toBeInTheDocument()
    expect(within(part).queryByText(QUICK_WEEK)).toBeNull()
    expect(within(part).queryByText(QUICK_COMING)).toBeNull()
    expect(within(part).queryByText(QUICK_ONLY)).toBeNull()
    expect(part.querySelector('[data-slot=quick-review]')).toBeNull()
    // The AI-made mark (PLAN-V31 T2-5): the review can't be edited, so it stays the AI's.
    expect(within(part).getByText(AI_MADE)).toBeInTheDocument()
    expect(itemsOf(part, 'Next steps')).toEqual([
      'Book a site walk with the CFO.Call, 12 Nov',
      'Send the revised floor plan.HubSpot deal',
    ])
  })

  it('a review that fails keeps the quick review, with why and Review again', async () => {
    size()
    exactClock()
    const server = dealServer({ reads: 0, ends: 'failed' })
    const { user } = renderDeal()
    await opened()
    const part = reviewPart()
    await wait(2100)
    expect(await within(part).findByText(REVIEWING)).toBeInTheDocument()
    await wait(2000)
    expect(await within(part).findByText(NOT_FINISHED)).toBeInTheDocument()
    expect(within(part).getByText(WORDS.claudeBusy)).toBeInTheDocument()
    // The steps stop at the one it was on.
    expect(stepStates(part)).toEqual(['stopped', 'waiting', 'waiting'])
    // The quick review stays, and no longer says Claude's is on its way.
    expect(within(part).getByText(QUICK_WEEK)).toBeInTheDocument()
    expect(itemsOf(part, "What's missing")).toEqual(['Amount', 'Close date'])
    expect(within(part).getByText(QUICK_ONLY)).toBeInTheDocument()
    expect(within(part).queryByText(QUICK_COMING)).toBeNull()
    expect(within(part).queryByText(REVIEWING)).toBeNull()

    await user.click(within(part).getByRole('button', { name: 'Review again' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', START)).toHaveLength(2)
    })
    expect(sentTo(server, 'POST', START)[1]?.body).toEqual({ again: true })
    expect(await within(part).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(part).getByText(QUICK_COMING)).toBeInTheDocument()
    expect(within(part).getByText(QUICK_WEEK)).toBeInTheDocument()
  })

  it.each<[string, Partial<DealServer>, string]>([
    [
      'reviews are off',
      { pages: { [RED_ID]: { review_can_start: false, review_note: WORDS.reviewsOff } } },
      WORDS.reviewsOff,
    ],
    [
      "the day's limit is reached",
      { pages: { [RED_ID]: { review_can_start: false, review_note: WORDS.dayCap } } },
      WORDS.dayCap,
    ],
    ['a Viewer opens it', { signIn: 'viewer' }, WORDS.viewerNote],
  ])(
    'when no review will come (%s), the quick review says only where it comes from, and why',
    async (_why, changes, note) => {
      size()
      exactClock()
      const server = dealServer(changes)
      renderDeal()
      await opened()
      const part = reviewPart()
      expect(within(part).getByText(QUICK_ONLY)).toBeInTheDocument()
      expect(within(part).queryByText(QUICK_COMING)).toBeNull()
      expect(within(part).getByText(note)).toBeInTheDocument()
      expect(within(part).getByText(QUICK_WEEK)).toBeInTheDocument()
      expect(itemsOf(part, 'Next steps')).toEqual([
        'Confirm the budget holder',
        'Book a site visit',
      ])
      expect(working(part)).toBeNull()
      expect(within(part).queryByRole('button', { name: 'Review again' })).toBeNull()
      await wait(3000)
      expect(posts(server)).toEqual([])
    },
  )

  it('a deal whose checks find nothing to act on says so', async () => {
    size()
    exactClock()
    dealServer({
      pages: {
        [GREEN_ID]: {
          checks: [{ id: 'no_contact', state: 'clear', words: null, action: null }],
          missing: [],
          missing_words: null,
          next_steps: [],
          stage_listed: false,
          review_can_start: false,
          review_note: WORDS.reviewsOff,
        },
      },
    })
    renderDeal(`/deals/${GREEN_ID}?owner=everyone`)
    await opened('Sample Foods refit')
    const part = reviewPart()
    expect(within(part).getByText(QUICK_NOTHING)).toBeInTheDocument()
    expect(within(part).getByText(QUICK_ONLY)).toBeInTheDocument()
    expect(within(part).queryByRole('region', { name: 'Next steps' })).toBeNull()
  })

  it('Update HubSpot: the preview, 5 seconds with Undo, and Undo sends nothing; then one send', async () => {
    size()
    easyClock()
    const server = dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    await user.click(await within(reviewPart()).findByRole('button', { name: 'Update HubSpot' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await waitFor(() => {
      expect(sentTo(server, 'POST', PREVIEW)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', PREVIEW)[0]?.body).toEqual({ review_id: REVIEW_ID })
    const fields = await within(dialog).findByRole('list', { name: 'The fields' })
    expect(within(fields).getByText('Will be filled')).toBeInTheDocument()
    expect(within(fields).getByText('Second contact talked to:')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Update HubSpot' }))
    expect(
      within(dialog).getByText('Updating HubSpot in 5 s.', { selector: '[aria-hidden]' }),
    ).toBeVisible()
    const undo = within(dialog).getByRole('button', { name: 'Undo' })
    expect(undo).toHaveFocus()
    await wait(2000)
    expect(sentTo(server, 'POST', FILLS)).toHaveLength(0)

    await user.click(undo)
    await wait(6000)
    expect(sentTo(server, 'POST', FILLS)).toHaveLength(0)
    // Back on the preview, ready to send again.
    const send = within(dialog).getByRole('button', { name: 'Update HubSpot' })
    expect(send).toHaveFocus()

    await user.click(send)
    await wait(5000)
    await waitFor(() => {
      expect(sentTo(server, 'POST', FILLS)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', FILLS)[0]?.body).toEqual({ write_id: WRITE_ID })
    expect(
      await within(dialog).findByRole('heading', { name: 'HubSpot is updated' }),
    ).toBeInTheDocument()
    expect(within(dialog).getByText('Written to HubSpot')).toBeInTheDocument()
    // Said once, in the dialog's one live region.
    expect(dialog.querySelector('[data-slot=fills-summary]')).toHaveTextContent(
      'HubSpot is updated.',
    )
    const close = within(dialog).getByRole('button', { name: 'Close' })
    expect(close).toHaveFocus()
    await user.click(close)

    // The deal is read again, and the field says it was written, on this visit and the next.
    await waitFor(() => {
      expect(within(reviewPart()).getByText('Written to HubSpot')).toBeInTheDocument()
    })
    expect(sentTo(server, 'POST', FILLS)).toHaveLength(1)
  })

  it("until updating deals is on, the preview says so in the server's words, with Copy", async () => {
    size()
    easyClock()
    const preview = fillsOut()
    const server = dealServer({
      reviews: { [RED_ID]: readyReview() },
      preview: fillsOut({
        can_write: false,
        waiting_for: WORDS.updatesOff,
        write_id: null,
        status: null,
        fills: preview.fills.map((line) => ({ ...line, state: 'unchecked' })),
      }),
    })
    const { user } = renderDeal()
    await opened()
    await user.click(await within(reviewPart()).findByRole('button', { name: 'Update HubSpot' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    expect(await within(dialog).findByText(WORDS.updatesOff)).toBeInTheDocument()
    expect(within(dialog).getByText('Not checked with HubSpot')).toBeInTheDocument()
    const send = within(dialog).getByRole('button', { name: 'Update HubSpot' })
    expect(send).toBeDisabled()
    expect(send).toHaveAccessibleDescription(
      `${WORDS.updatesOff} Until then, copy the fields into HubSpot yourself. Copy the fields`,
    )

    await user.click(within(dialog).getByRole('button', { name: 'Copy the fields' }))
    expect(await navigator.clipboard.readText()).toBe('Second contact talked to: Yes')
    expect(await within(dialog).findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(sentTo(server, 'POST', FILLS)).toHaveLength(0)
  })

  it('Make it a task: the email as one task, its preview and its send under one Idempotency-Key', async () => {
    size()
    easyClock()
    const server = dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    const email = within(reviewPart()).getByRole('region', { name: 'Suggested email' })

    await user.click(await within(email).findByRole('button', { name: 'Make it a task' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
    await waitFor(() => {
      expect(sentTo(server, 'POST', `${TASKS_PATH}/preview`)).toHaveLength(1)
    })
    const [preview] = sentTo(server, 'POST', `${TASKS_PATH}/preview`)
    expect(preview?.body).toEqual(TASK)
    const key = preview?.headers.get('Idempotency-Key') ?? ''
    expect(key).not.toBe('')
    expect(
      await within(dialog).findByText(
        'Email: Northwind: the revised floor plan, due 30 Nov 2026, for you',
      ),
    ).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Add the task' }))
    expect(
      within(dialog).getByText('Adding the task in 5 s.', { selector: '[aria-hidden]' }),
    ).toBeVisible()
    expect(sentTo(server, 'POST', TASKS_PATH)).toHaveLength(0)
    await wait(5000)
    await waitFor(() => {
      expect(sentTo(server, 'POST', TASKS_PATH)).toHaveLength(1)
    })
    const [added] = sentTo(server, 'POST', TASKS_PATH)
    expect(added?.body).toEqual(TASK)
    expect(added?.headers.get('Idempotency-Key')).toBe(key)
    expect(await within(dialog).findByRole('heading', { name: 'Task added' })).toBeInTheDocument()
    expect(dialog.querySelector('[data-slot=task-summary]')).toHaveTextContent(
      'The task is in HubSpot.',
    )
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))

    // A new open is a new task: a new key.
    await user.click(within(email).getByRole('button', { name: 'Make it a task' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', `${TASKS_PATH}/preview`)).toHaveLength(2)
    })
    expect(
      sentTo(server, 'POST', `${TASKS_PATH}/preview`)[1]?.headers.get('Idempotency-Key'),
    ).not.toBe(key)
  })

  it('Esc or Cancel on Update HubSpot puts the focus back on Update HubSpot (WCAG 2.4.3)', async () => {
    size()
    easyClock()
    dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    const button = await within(reviewPart()).findByRole('button', { name: 'Update HubSpot' })
    // By keyboard, as the browser check did: the button has the focus, and Enter opens the dialog.
    act(() => {
      button.focus()
    })
    await user.keyboard('{Enter}')
    await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })

    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })
  })

  it('Esc or Cancel on Make it a task puts the focus back on Make it a task (WCAG 2.4.3)', async () => {
    size()
    easyClock()
    dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    const email = await within(reviewPart()).findByRole('region', { name: 'Suggested email' })
    const button = await within(email).findByRole('button', { name: 'Make it a task' })
    act(() => {
      button.focus()
    })
    await user.keyboard('{Enter}')
    await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })

    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })
  })

  it("Next deal and J go to the next deal, K to the one before, in this page's place", async () => {
    size()
    exactClock()
    const server = dealServer()
    const { user, router } = renderDeal(`/deals/${AMBER_ID}?owner=everyone`)
    await opened('Sample Logistics new office')
    expect(
      screen.getByText('Sample Logistics · Strategy Proposal Request · Deal 2 of 3'),
    ).toBeInTheDocument()

    await user.keyboard('j')
    await opened('Sample Foods refit')
    expect(router.state.location.pathname).toBe(`/deals/${GREEN_ID}`)
    expect(router.state.location.search).toBe('?owner=everyone')
    expect(router.state.historyAction).toBe('REPLACE')
    // The last deal: no next one.
    expect(screen.getByRole('button', { name: 'Next deal' })).toBeDisabled()

    await user.keyboard('k')
    await opened('Sample Logistics new office')
    await user.keyboard('k')
    await opened()
    expect(screen.getByRole('button', { name: 'Previous deal' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Next deal' }))
    await opened('Sample Logistics new office')

    // Back goes to the list in one step.
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { name: 'The list' })).toBeVisible()
    // Each deal was left within 2 seconds: none was reviewed.
    expect(posts(server)).toEqual([])
  })

  it('a deal opened from a link links back to its list, even after Next deal', async () => {
    size()
    exactClock()
    dealServer()
    const { user } = renderDeal(`/deals/${RED_ID}?owner=everyone`, 'link')
    await opened()
    expect(screen.getByRole('link', { name: 'Back to Deals' })).toHaveAttribute(
      'href',
      '/deals?owner=everyone',
    )
    await user.keyboard('j')
    await opened('Sample Logistics new office')
    expect(screen.getByRole('link', { name: 'Back to Deals' })).toHaveAttribute(
      'href',
      '/deals?owner=everyone',
    )
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
  })

  it("a deal keeps its list's order: its place, its next deal and the way back (PLAN-V31 T5-3)", async () => {
    size()
    exactClock()
    // An old red deal: first by rating, last newest first.
    const oldRed = { ...RED, created_in_hubspot: '2026-08-01' }
    const server = dealServer({ deals: [oldRed, AMBER, GREEN, OVERDUE] })
    const { user, router } = renderDeal(`/deals/${AMBER_ID}?owner=everyone&sort=rating`, 'link')
    await opened('Sample Logistics new office')
    expect(sentTo(server, 'GET', `${DEALS_PATH}/${AMBER_ID}`)[0]?.search.get('sort')).toBe('rating')
    // By rating it is second, after the red deal, as on the list (newest first, it would be first).
    expect(
      screen.getByText('Sample Logistics · Strategy Proposal Request · Deal 2 of 4'),
    ).toBeInTheDocument()

    // The next deal by rating: the other amber one, newest first inside its group.
    await user.keyboard('j')
    await opened('Sample Freight relocation')
    expect(router.state.location.search).toBe('?owner=everyone&sort=rating')
    expect(screen.getByRole('link', { name: 'Back to Deals' })).toHaveAttribute(
      'href',
      '/deals?owner=everyone&sort=rating',
    )
  })

  it('a deal opened from Fix close dates keeps the flag: its place in that list, and the way back', async () => {
    size()
    exactClock()
    const server = dealServer({ deals: [RED, AMBER, GREEN, OVERDUE] })
    renderDeal(`/deals/${OVERDUE_ID}?owner=me&flag=close_date_passed`, 'link')
    await opened('Sample Freight relocation')
    expect(sentTo(server, 'GET', `${DEALS_PATH}/${OVERDUE_ID}`)[0]?.search.get('flag')).toBe(
      'close_date_passed',
    )
    // Me's only deal whose close date passed: no deal before or after it.
    expect(screen.getByText('Sample Freight · Contract Sent · Deal 1 of 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next deal' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Back to Deals' })).toHaveAttribute(
      'href',
      '/deals?owner=me&flag=close_date_passed',
    )
  })

  it('a Viewer reads the review, with no Update HubSpot, Make it a task or Review again', async () => {
    size()
    exactClock()
    const server = dealServer({ signIn: 'viewer', reviews: { [RED_ID]: readyReview() } })
    renderDeal()
    await opened()
    await waitFor(() => {
      expect(sentTo(server, 'GET', '/api/v1/auth/me')).toHaveLength(1)
    })
    const part = reviewPart()
    expect(
      within(part).getByText('Call the CFO before the board meets on Friday.'),
    ).toBeInTheDocument()
    expect(within(part).getByRole('button', { name: 'Copy the email' })).toBeInTheDocument()
    expect(within(part).queryByRole('button', { name: 'Update HubSpot' })).toBeNull()
    expect(within(part).queryByRole('button', { name: 'Make it a task' })).toBeNull()
    expect(within(part).queryByRole('button', { name: 'Review again' })).toBeNull()
    await wait(3000)
    expect(posts(server)).toEqual([])
  })

  it("a Viewer's deal with no review says why none starts", async () => {
    size()
    exactClock()
    const server = dealServer({ signIn: 'viewer' })
    renderDeal()
    await opened()
    expect(within(reviewPart()).getByText(WORDS.viewerNote)).toBeInTheDocument()
    await wait(3000)
    expect(posts(server)).toEqual([])
  })

  it('a deal HubSpot now marks closed says so, with the way back to the list', async () => {
    size()
    exactClock()
    dealServer({ closed: [RED_ID] })
    renderDeal()
    expect(await screen.findByText(WORDS.notActive)).toBeInTheDocument()
    expect(screen.getByText("This deal isn't active")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'The review' })).toBeNull()
  })

  it('a start that fails for a reason that passes offers Try again, and Try again starts it', async () => {
    size()
    exactClock()
    const server = dealServer({ refuseOnce: BUSY, reads: 0 })
    const { user } = renderDeal()
    await opened()
    await wait(2100)
    const part = reviewPart()
    expect(await within(part).findByText('Try again in a few seconds.')).toBeInTheDocument()
    expect(within(part).getByText('Contour is busy.')).toBeInTheDocument()
    // Nothing more is asked by itself: the person tries again.
    await wait(5000)
    expect(sentTo(server, 'POST', START)).toHaveLength(1)

    await user.click(within(part).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', START)).toHaveLength(2)
    })
    // The same start: one ready meanwhile would come back, free.
    expect(sentTo(server, 'POST', START)[1]?.body).toEqual({ again: false })
    expect(await within(part).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(part).queryByText('Contour is busy.')).toBeNull()
    await wait(2100)
    expect(
      await within(part).findByText('Call the CFO before the board meets on Friday.'),
    ).toBeInTheDocument()
  })

  it('an account with no HubSpot user sees no HubSpot link, and only Copy for the email', async () => {
    size()
    exactClock()
    const server = dealServer({ signIn: 'no_hubspot_user', reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    await waitFor(() => {
      expect(sentTo(server, 'GET', '/api/v1/auth/me')).toHaveLength(1)
    })
    const part = reviewPart()
    // The email: Copy, and why there is no task, in plain words.
    const email = await within(part).findByText(
      "Contour sends no email itself. You don't have a HubSpot user, so this can't go to HubSpot as a task. Copy it instead.",
    )
    expect(email).toBeInTheDocument()
    expect(within(part).getByRole('button', { name: 'Copy the email' })).toBeInTheDocument()
    expect(within(part).queryByRole('button', { name: 'Make it a task' })).toBeNull()
    // No link into HubSpot: not the deal's, not a call's, not one a source line lists.
    expect(within(about()).queryByRole('link', { name: /Open in HubSpot/ })).toBeNull()
    const fills = within(part).getByRole('region', { name: 'Fields the calls can fill' })
    expect(within(fills).getByText('the call on 12 Nov 2026')).toBeInTheDocument()
    expect(within(fills).queryByRole('link')).toBeNull()
    const line = within(part).getByText(
      'Call the CFO before the board meets on Friday.',
    ).parentElement
    if (!line) throw new Error('The line has no parent')
    await user.click(
      within(line).getByRole('button', { name: 'Source: from the HubSpot deal and a call' }),
    )
    const list = screen.getByRole('dialog', { name: 'Sources' })
    expect(within(list).getByText('Call, 12 Nov')).toBeInTheDocument()
    expect(within(list).queryByRole('link')).toBeNull()
    await user.keyboard('{Escape}')
    // Updating the deal's fields still works for them.
    expect(within(part).getByRole('button', { name: 'Update HubSpot' })).toBeInTheDocument()
  })

  it("after Update HubSpot, the deal's link stays hidden for an account with no HubSpot user", async () => {
    size()
    easyClock()
    const server = dealServer({ signIn: 'no_hubspot_user', reviews: { [RED_ID]: readyReview() } })
    const { user } = renderDeal()
    await opened()
    await waitFor(() => {
      expect(sentTo(server, 'GET', '/api/v1/auth/me')).toHaveLength(1)
    })
    await user.click(await within(reviewPart()).findByRole('button', { name: 'Update HubSpot' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await within(dialog).findByRole('list', { name: 'The fields' })
    expect(within(dialog).queryByRole('link')).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Update HubSpot' }))
    await wait(5000)
    expect(
      await within(dialog).findByRole('heading', { name: 'HubSpot is updated' }),
    ).toBeInTheDocument()
    expect(within(dialog).queryByRole('link', { name: /The deal in HubSpot/ })).toBeNull()
  })

  it('after Update HubSpot, the lists and Today are read again, for the new rating', async () => {
    size()
    easyClock()
    const server = dealServer({ reviews: { [RED_ID]: readyReview() } })
    const { user, queryClient } = renderDeal()
    // What other pages hold: the list a rating shows on, and Today's lines.
    const list = queryKeys.deals.list({ owner: 'me', limit: 50, offset: 0 })
    queryClient.setQueryData(list, dealPage())
    queryClient.setQueryData(todayKey(), { parts: ['deals'], deal_steps: [] })
    await opened()
    await user.click(await within(reviewPart()).findByRole('button', { name: 'Update HubSpot' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Update HubSpot?' })
    await within(dialog).findByRole('list', { name: 'The fields' })
    expect(queryClient.getQueryState(list)?.isInvalidated).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Update HubSpot' }))
    await wait(5000)
    await waitFor(() => {
      expect(sentTo(server, 'POST', FILLS)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(queryClient.getQueryState(list)?.isInvalidated).toBe(true)
    })
    expect(queryClient.getQueryState(todayKey())?.isInvalidated).toBe(true)
  })
})
