/**
 * A deal's page (PLAN-V29 T5-5; since PLAN-V32 T2-4, choices 11 to 17, a page that starts with the
 * action), against a fake backend that answers as the routes do (`fake-server.ts`), at a laptop's
 * width (1440px) and a phone's (390px):
 *
 * - the top bar, the header's one line, and every part in the plan's order, each point once, the
 *   phone in the same order (choice 21);
 * - the verdict block (PLAN-V40 T3-1): the word, Admin and Engagement with what each lost, the
 *   sentence, its reasons, "Based on…" and the AI-made mark; the checks' version before a review;
 *   a review saved before PLAN-V40; a thin deal; and a score not known yet;
 * - "Do this week", Since your last contact, the side panel and the bottom;
 * - the review's states: a moment's wait, reviewing with the wait at Claude, ready, failed,
 *   refused, none that may start, one already running, and one saved before PLAN-V32;
 * - the quick review (PLAN-V31 T1-3): at once with no request of its own, Claude's review in its
 *   place once ready, kept when Claude fails, and marked as the checks' alone when none will come;
 * - Next, J and K, in this page's place in the history, in the list's order and with its flag.
 *
 * The buttons for each action are `deal-actions.test.tsx`. The clock is 12:00 pm on Monday 30 Nov
 * 2026 in Melbourne. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JobLine } from '@/api/hooks/ops'
import { CAN_LEAVE } from '@/components/ai-working'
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
  WORDS,
  type DealServer,
} from './fake-server'
import {
  AMBER,
  AMBER_ID,
  checksVerdictOf,
  dealOut,
  GREEN,
  GREEN_ID,
  newReview,
  oldReview,
  OVERDUE,
  OVERDUE_ID,
  readyReview,
  RED,
  RED_ID,
  REVIEW_ID,
  SAMPLE_REPORT_ID,
  sampleDeal,
  sampleReview,
  sampleScores,
  THIN_WORDS,
} from './fixtures'
import { QUICK_COMING, QUICK_NOTHING, QUICK_ONLY } from './words'

/** 12:00 pm on Monday 30 Nov 2026 in Melbourne (+11:00). */
const NOW = new Date('2026-11-30T01:00:00Z')

const RED_PAGE = `${DEALS_PATH}/${RED_ID}`
const START = `${RED_PAGE}/review`
/** Reads of the review the page starts, and of the one the server already had. */
const READS = `${RED_PAGE}/reviews/${STARTED_ID}`
const READS_HELD = `${RED_PAGE}/reviews/${REVIEW_ID}`

/** A clock that moves only when the test says: for the review's 2 seconds and its reads. */
function exactClock(): void {
  startManualClock()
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
      { path: '/research/:id', element: <h1>A report</h1> },
    ],
    from === 'list'
      ? { initialEntries: ['/deals', path], initialIndex: 1 }
      : { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

/** The sample deal (PLAN-V32 T2-4) in Me's list, with Claude's review of it ready. */
function sampleServer(changes: Partial<DealServer> = {}) {
  const sample = sampleDeal()
  return dealServer({
    deals: [sample.deal, AMBER, GREEN],
    pages: { [RED_ID]: sample },
    reviews: { [RED_ID]: sampleReview() },
    reads: 0,
    ...changes,
  })
}

const SAMPLE_NAME = 'Northwind Logistics Sydney office'

/** The deal's job in Ops, as `GET /client-jobs/by-deal/{deal_id}` words it (PLAN-V35 T4-4). */
const JOB_LINE: JobLine = {
  id: '3f2b9c1d-0000-4000-8000-000000000001',
  client_name: 'Northwind Logistics',
  site_address: 'Level 3, 1 Sample Street, Sydney',
  stage: 'on_site',
  stage_label: 'On site',
  done: false,
  handover_day: '2026-12-10',
  late: false,
  days_late: 0,
  over_budget: false,
  status_label: 'On time',
  line: 'On site. Handover due Thu 10 Dec. On time.',
  link: '/ops/jobs?job=3f2b9c1d-0000-4000-8000-000000000001',
}

async function opened(name = 'Northwind fitout'): Promise<void> {
  await screen.findByRole('heading', { level: 1, name })
}

/** "Do this week": the action on the left, Since your last contact on the right. */
function week(): HTMLElement {
  return screen.getByRole('region', { name: 'Do this week' })
}

/** The left half of "Do this week": the action. */
function action(): HTMLElement {
  const half = week().querySelector<HTMLElement>('[data-half=action]')
  if (!half) throw new Error('No left half')
  return half
}

/**
 * The verdict block (PLAN-V40 T3-1): the word and both scores, the verdict's words, and the AI
 * piece before the review is ready, or the review's quiet line once it is.
 */
function verdict(): HTMLElement {
  return screen.getByRole('region', { name: 'Verdict' })
}

function side(): HTMLElement {
  return screen.getByRole('complementary', { name: 'About the deal' })
}

/** The shared "AI is working" piece for the red deal's review (PLAN-V31 T2-3). */
const WAITING_TO_START = "Waiting to start reviewing Northwind's deal"
const REVIEWING = "Reviewing Northwind's deal"
const NOT_FINISHED = "Couldn't finish reviewing Northwind's deal"

/** The shared piece, or null when no review of Claude's is on its way. */
function working(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot=ai-working]')
}

/** The piece's steps, as their states: done, now, waiting or stopped. */
function stepStates(): (string | undefined)[] {
  return within(screen.getByRole('list', { name: "How reviewing Northwind's deal is going" }))
    .getAllByRole('listitem')
    .map((item) => item.dataset.state)
}

/** The quick review's "This week" for the red deal: its top flag's action. */
const QUICK_WEEK = 'Call the main contact this week'
const CLAUDE_WEEK = 'Call the CFO before the board meets on Friday.'

/** A part's rows, each as its first line of words. */
function rowsOf(name: string | RegExp): string[] {
  return within(screen.getByRole('region', { name }))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('span')?.textContent ?? '')
}

/** The gaps' one line (PLAN-V40 T3-2), named by the server's sentence. */
const SAMPLE_GAPS = 'HubSpot needs 4 fixes: next step, decision maker tagged, overview, close date.'
const RED_GAPS = 'HubSpot needs 2 fixes: amount, close date.'

/** The gaps' rows once Show opens them, each as "Label: words". */
function gapRows(): string[] {
  return [
    ...document.querySelectorAll<HTMLElement>('[data-slot=deal-gaps-groups] li[data-field]'),
  ].map(
    (row) =>
      `${row.firstChild?.textContent ?? ''}: ${row.querySelector('p span')?.textContent ?? ''}`,
  )
}

function posts(server: ReturnType<typeof dealServer>) {
  return server.sent.filter((one) => one.method === 'POST')
}

/** Each element comes after the one before it on the page. */
function inOrder(elements: readonly Element[]): boolean {
  return elements.every((element, index) => {
    const before = elements[index - 1]
    return (
      before === undefined ||
      (before.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    )
  })
}

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file.
  toast.dismiss()
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])("a deal's page, on %s", (_width, size) => {
  it('has the top bar, the header in one line, and every part in order, each point once (T2-4)', async () => {
    size()
    exactClock()
    sampleServer()
    renderDeal()
    await opened(SAMPLE_NAME)

    // 1. The top bar: back to the list, then its place, Previous and Next (11).
    const back = screen.getByRole('button', { name: 'Back to Deals' })
    const nav = screen.getByRole('navigation', { name: 'Other deals in the list' })
    expect(within(nav).getByText('Deal 1 of 2')).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: 'Previous deal' })).toBeDisabled()
    expect(within(nav).getByRole('button', { name: 'Next deal' })).toHaveTextContent('NextJ')
    expect(within(nav).getByText('J')).toHaveClass('max-sm:hidden')

    // 2. The header: the name, then one line of the deal's facts (12).
    const title = screen.getByRole('heading', { level: 1 })
    const line = document.querySelector<HTMLElement>('[data-slot=deal-line]')
    if (!line) throw new Error('No header line')
    expect(within(line).getByRole('link', { name: 'Northwind Logistics' })).toHaveAttribute(
      'href',
      '/companies/201',
    )
    expect(within(line).getByText('Qualified Deal for 38 days')).toBeInTheDocument()
    expect(within(line).getByText('A$1.2M')).toBeInTheDocument()
    expect(within(line).getByText('closes 15 Dec, in 15 days')).toBeInTheDocument()
    expect(within(line).getByText('Priya N.')).toBeInTheDocument()
    expect(within(line).getByText('Owner: Priya Nair')).toHaveClass('sr-only')

    // 3 to 7, in the plan's order (PLAN-V40 choice 15); on a phone the halves and columns stack
    // in the same order, the side panel after the left column (21).
    const block = verdict()
    const parts = [
      back,
      nav,
      title,
      block,
      within(block).getByText('Off track'),
      within(block).getByRole('button', { name: 'Admin 70 · Fair' }),
      within(block).getByRole('button', { name: 'Engagement 35 · Weak' }),
      block.querySelector('[data-slot=verdict-sentence]') as Element,
      within(block).getByRole('list', { name: 'Reasons' }),
      block.querySelector('[data-slot=deal-reviewed]') as Element,
      week(),
      screen.getByRole('region', { name: SAMPLE_GAPS }),
      screen.getByRole('region', { name: 'Next steps' }),
      screen.getByRole('region', { name: 'Ask Priya' }),
      side(),
      within(side()).getByRole('region', { name: 'Risks · 2' }),
      within(side()).getByRole('region', { name: 'People' }),
      within(side()).getByRole('region', { name: 'In HubSpot' }),
      screen.getByRole('button', { name: 'Suggested email' }),
      screen.getByRole('button', { name: 'All checks · 8' }),
      screen.getByRole('button', { name: 'All HubSpot fields · 14' }),
    ]
    expect(inOrder(parts)).toBe(true)

    // Each point once: the word, the action, the risks, the missing fields and the playbook's
    // steps.
    const page = document.body
    expect(within(page).getAllByText('Off track')).toHaveLength(1)
    expect(within(page).getAllByText(/^Email Dana Reid \(COO\) today/)).toHaveLength(1)
    expect(within(page).getAllByText('No decision maker tagged')).toHaveLength(1)
    expect(within(page).queryByText('Find the decision maker and tag them on the deal')).toBeNull()
    expect(within(page).queryByText(/^Missing: /)).toBeNull()
    expect(within(page).queryByText('Book a first meeting to understand the brief')).toBeNull()
    // The gaps' groups are closed until Show; no "Missing for the stage" any more (T3-2).
    expect(screen.queryByRole('region', { name: /^Missing for/ })).toBeNull()
    expect(
      within(screen.getByRole('region', { name: SAMPLE_GAPS })).getByRole('button', {
        name: 'Show',
      }),
    ).toHaveAttribute('aria-expanded', 'false')
    // The bottom's parts are closed.
    for (const name of ['Suggested email', 'All checks · 8', 'All HubSpot fields · 14']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'false')
    }
    // No fact id anywhere on the page: on its lines, in their names or in their hints.
    expect(factIdsShown(page)).toEqual([])
  })

  it('shows the verdict and "Do this week" from the sample review, each line with its source (T3-1)', async () => {
    size()
    exactClock()
    sampleServer()
    const { user } = renderDeal()
    await opened(SAMPLE_NAME)

    // The verdict's row: the word, then both scores, each a number and a word with an icon.
    const block = verdict()
    expect(within(block).getByText('Off track')).toHaveAttribute('data-rating', 'red')
    const admin = within(block).getByRole('button', { name: 'Admin 70 · Fair' })
    const engagement = within(block).getByRole('button', { name: 'Engagement 35 · Weak' })
    expect(admin.querySelector('[data-band=fair]')).toHaveClass('text-review')
    expect(engagement.querySelector('[data-band=weak]')).toHaveClass('text-destructive')

    // AI's sentence and its reasons, each with its plain source line after it.
    const sentence = block.querySelector<HTMLElement>('[data-slot=verdict-sentence]')
    if (!sentence) throw new Error('No sentence')
    expect(sentence.firstChild?.textContent).toBe(
      "The need is real, but Dana has gone quiet and the board hasn't signed the lease.",
    )
    expect(
      within(sentence).getByRole('button', { name: 'Source: from 2 calls, 19 Oct to 2 Nov' }),
    ).toBeVisible()
    const reasons = within(within(block).getByRole('list', { name: 'Reasons' })).getAllByRole(
      'listitem',
    )
    expect(reasons.map((reason) => reason.firstChild?.textContent)).toEqual([
      "Dana didn't answer the call on 2 Nov.",
      'Tom Hale, the CFO, wants 120 staff in one Sydney office by June.',
      "They're hiring 40 people in Sydney, so they'll need the room.",
    ])
    expect(
      reasons.map((reason) => within(reason).getByRole('button', { name: /^Source:/ }).textContent),
    ).toEqual(['Call, 2 Nov', 'Call, 19 Oct', 'Research report, 28 Nov'])
    // AI's own words: no mark of the checks', and no "Where it stands".
    expect(within(block).queryByText(QUICK_ONLY)).toBeNull()
    expect(within(block).queryByRole('region', { name: 'Where it stands' })).toBeNull()

    // "Based on…" is code's, in the quiet line with the AI-made mark (choice 9).
    const quiet = block.querySelector<HTMLElement>('[data-slot=deal-reviewed]')
    if (!quiet) throw new Error('No quiet line')
    expect(quiet.querySelector('[data-slot=ai-made]')).not.toBeNull()
    expect(quiet.querySelector('p')?.textContent).toBe(
      'Written by AI. Based on 2 calls, HubSpot and a research report from 28 Nov. Check it before you act. Reviewed today, 7:02 am. 2 lines left out: they had no source.',
    )
    expect(working()).toBeNull()

    // "Do this week": the heading and the action, with no word of the rating's (said once).
    const box = week()
    expect(within(box).queryByText('Off track')).toBeNull()
    expect(within(box).getByRole('heading', { name: 'Do this week' })).toBeInTheDocument()
    expect(
      within(box).getByText(
        'Email Dana Reid (COO) today, and open with their Sydney hiring news. Two calls since 19 Oct went unanswered, and the deal closes in 15 days.',
      ),
    ).toBeInTheDocument()
    // Claude's line: its plain source line, and no mark of the checks'.
    const source = within(box).getByRole('button', {
      name: 'Source: from the HubSpot deal and 2 calls',
    })
    expect(within(box).queryByText(QUICK_ONLY)).toBeNull()
    await user.click(source)
    const list = screen.getByRole('dialog', { name: 'Sources' })
    // Who was on each call (PLAN-V32 T2-3).
    expect(within(list).getByText('Priya Nair with Dana Reid')).toBeInTheDocument()
    expect(within(list).getByText('Priya Nair with Tom Hale')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(factIdsShown(document.body)).toEqual([])
  })

  it('says what is new since the last contact, newest first, with the report (choice 17)', async () => {
    size()
    exactClock()
    sampleServer()
    const { user, router } = renderDeal()
    await opened(SAMPLE_NAME)
    const since = within(week()).getByRole('region', {
      name: 'Since your last contact · call on 2 Nov',
    })
    const items = within(since).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual([
      '28 Nov·Started hiring 40 roles in Sydney.·jobs.example.com (opens in a new tab)',
      '20 Nov·Named as looking for a bigger Sydney office.·Property Daily (opens in a new tab)',
      'Nov·Staff numbers up 12% since June.·Signal Hire',
    ])
    const site = within(items[0]).getByRole('link', { name: /jobs\.example\.com/ })
    expect(site).toHaveAttribute('href', 'https://jobs.example.com/northwind-logistics')
    expect(site).toHaveAttribute('target', '_blank')
    expect(site).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    // No link where the report has none.
    expect(within(items[2]).queryByRole('link')).toBeNull()

    await user.click(within(since).getByRole('link', { name: 'Research report' }))
    expect(router.state.location.pathname).toBe(`/research/${SAMPLE_REPORT_ID}`)
  })

  it('leaves out Since your last contact when the server sends none', async () => {
    size()
    exactClock()
    sampleServer({ pages: { [RED_ID]: sampleDeal({ since_last_contact: null }) } })
    renderDeal()
    await opened(SAMPLE_NAME)
    expect(within(week()).queryByText(/^Since your last contact/)).toBeNull()
  })

  it('has the risks, the people with their last call, and what HubSpot has, in one panel (choice 15)', async () => {
    size()
    exactClock()
    sampleServer()
    const { user } = renderDeal()
    await opened(SAMPLE_NAME)
    const risks = within(side()).getByRole('region', { name: 'Risks · 2' })
    expect(
      within(within(risks).getByRole('list', { name: 'What the checks flag' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['No decision maker tagged', 'A competitor is named in the risks'])
    expect(within(risks).getByText('6 other checks clear')).toBeInTheDocument()

    const people = within(side()).getByRole('region', { name: 'People' })
    expect(
      within(people)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Dana Reid, COO · last tried 2 Nov, no answer',
      'Tom Hale, CFO · last call 19 Oct, connected',
      'Sam Sample, Office manager · last contact 8 Sep',
    ])

    const hubspot = within(side()).getByRole('region', { name: 'In HubSpot' })
    const facts = within(hubspot)
      .getAllByRole('term')
      .map((term) => `${term.textContent ?? ''}: ${term.nextElementSibling?.textContent ?? ''}`)
    expect(facts).toEqual([
      'Next step: Not set',
      'Last contact: 2 Nov',
      'Deal overview: Two floors in the Sydney CBD for 120 staff, from June.',
    ])
    expect(within(hubspot).getByRole('link', { name: /Open in HubSpot/ })).toHaveAttribute(
      'href',
      'https://app.hubspot.com/contacts/1/record/0-3/501',
    )

    // Every check and every field are at the bottom, closed until asked for.
    await user.click(screen.getByRole('button', { name: 'All checks · 8' }))
    const checks = screen.getByRole('region', { name: 'All checks · 8' })
    expect(within(checks).getAllByRole('listitem')).toHaveLength(8)
    expect(within(checks).getByText('The close date is still ahead')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'All HubSpot fields · 14' }))
    const fields = screen.getByRole('region', { name: 'All HubSpot fields · 14' })
    expect(within(fields).getAllByRole('term')).toHaveLength(14)
    expect(within(fields).getByText('Risks and challenges')).toBeInTheDocument()
    expect(
      within(fields).getByText('From our copy of HubSpot, checked on 30 Nov 2026.'),
    ).toBeInTheDocument()
  })

  it("keeps today's words for contacts not copied yet, and checks that can't say yet", async () => {
    size()
    exactClock()
    dealServer({ reviews: { [RED_ID]: readyReview() } })
    renderDeal()
    await opened()
    expect(
      within(side()).getByText("HubSpot's contacts aren't in our copy yet."),
    ).toBeInTheDocument()
    const risks = within(side()).getByRole('region', { name: 'Risks · 2' })
    expect(within(risks).getByText('Needs HubSpot contacts')).toBeInTheDocument()
    expect(within(risks).getByText('2 other checks clear')).toBeInTheDocument()
  })

  it('starts the review once the page has been open 2 seconds, then reads it every 2 seconds', async () => {
    size()
    exactClock()
    const server = dealServer({ reads: 1, ahead: 2 })
    renderDeal()
    await opened()
    expect(within(verdict()).getByText(WAITING_TO_START)).toBeInTheDocument()
    expect(stepStates()).toEqual(['waiting', 'waiting', 'waiting'])

    // Not before 2 seconds: J and K through deals pay for none.
    await wait(1500)
    expect(sentTo(server, 'POST', START)).toHaveLength(0)
    await wait(600)
    await waitFor(() => {
      expect(sentTo(server, 'POST', START)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', START)[0]?.body).toEqual({ again: false })

    // Reviewing, at its first step, with the wait at Claude.
    expect(await within(verdict()).findByText(REVIEWING)).toBeInTheDocument()
    expect(stepStates()).toEqual(['now', 'waiting', 'waiting'])
    expect(within(verdict()).getByText('Waiting for Claude: 2 ahead of you.')).toBeInTheDocument()
    expect(sentTo(server, 'GET', READS)).toHaveLength(0)

    await wait(2000)
    await waitFor(() => {
      expect(sentTo(server, 'GET', READS)).toHaveLength(1)
    })
    expect(await within(verdict()).findByText('Waiting for Claude: 1 ahead of you.')).toBeVisible()
    expect(stepStates()).toEqual(['done', 'now', 'waiting'])

    await wait(2000)
    await waitFor(() => {
      expect(sentTo(server, 'GET', READS)).toHaveLength(2)
    })
    expect(await within(week()).findByText(CLAUDE_WEEK)).toBeInTheDocument()
    expect(working()).toBeNull()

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
    await wait(2100)
    expect(await within(verdict()).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(verdict()).getByText('Usually about 20 seconds.')).toBeInTheDocument()
    expect(within(verdict()).getByText(CAN_LEAVE)).toBeInTheDocument()
    expect(within(verdict()).queryByText(/Waiting for Claude/)).toBeNull()
    // The piece comes after the checks' verdict it will replace: what the rep reads first never
    // moves (PLAN-V40 choice 13).
    const reasons = within(verdict()).getByRole('list', { name: 'Reasons' })
    expect(inOrder([reasons, working() as Element])).toBe(true)
    expect(within(week()).getByText(QUICK_WEEK)).toBeInTheDocument()

    await wait(2000)
    await waitFor(() => {
      expect(stepStates()).toEqual(['done', 'now', 'waiting'])
    })
    await wait(2000)
    // Writing the review, from the calls it reads: "Reading 8 calls".
    await waitFor(() => {
      expect(stepStates()).toEqual(['done', 'done', 'now'])
    })
    expect(
      within(verdict()).getByText('Reading 8 calls', { selector: '[data-slot=ai-working-now]' }),
    ).toBeInTheDocument()
    // No AI work here says "Loading".
    expect(working()?.textContent).not.toMatch(/loading/i)

    await wait(2000)
    expect(await within(week()).findByText(CLAUDE_WEEK)).toBeInTheDocument()
    expect(working()).toBeNull()
    expect(screen.queryByText(CAN_LEAVE)).toBeNull()
  })

  it("promises no notice for a review the top bar doesn't follow, like a teammate's (PLAN-V31 choice 20)", async () => {
    size()
    exactClock()
    dealServer({ reads: 2, ahead: null, calls: 8, usual: 20 })
    const { queryClient } = renderDeal()
    followAiWork(queryClient, { kind: 'deal_review', id: REVIEW_ID })
    await opened()
    await wait(2100)
    expect(await within(verdict()).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(verdict()).getByText('Usually about 20 seconds.')).toBeInTheDocument()
    expect(within(verdict()).queryByText(CAN_LEAVE)).toBeNull()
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

  it('a ready review shows at once, every line with its plain source; Review again starts a new one', async () => {
    size()
    exactClock()
    const server = dealServer({ reviews: { [RED_ID]: readyReview() }, reads: 0 })
    const { user } = renderDeal()
    await opened()

    const line = within(week()).getByText(CLAUDE_WEEK).parentElement
    if (!line) throw new Error('The line has no parent')
    // One plain source line under it (PLAN-V32 T1-2): words, never F3 or C1. The checks' facts
    // are their own kind since PLAN-V32 (T2-3).
    const source = within(line).getByRole('button', {
      name: 'Source: from the deal checks and a call',
    })
    await user.click(source)
    const list = screen.getByRole('dialog', { name: 'Sources' })
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.firstChild?.textContent),
    ).toEqual(['Deal checks', 'Call, 12 Nov'])
    expect(within(list).getByText('Jo Sample with Dana Reid')).toBeInTheDocument()
    expect(within(list).getByRole('link', { name: /Open in HubSpot/ })).toHaveAttribute(
      'href',
      'https://app.hubspot.com/contacts/1/record/0-48/9001',
    )
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Sources' })).toBeNull()

    // The steps, each with its why and its source; the questions; the missing fields' rows.
    const steps = screen.getByRole('region', { name: 'Next steps' })
    const [first, second] = within(steps).getAllByRole('listitem')
    if (!first || !second) throw new Error('Two steps expected')
    expect(within(first).getByText('Book a site walk with the CFO.')).toBeVisible()
    expect(
      within(first).getByText('The CFO asked to see the space on the 12 Nov call.'),
    ).toBeVisible()
    expect(within(first).getByRole('button', { name: 'Source: Call, 12 Nov' })).toBeVisible()
    expect(within(second).getByRole('button', { name: 'Source: Deal checks' })).toBeVisible()
    expect(rowsOf('Ask on the next call')).toEqual([
      'Has the board approved the budget yet?',
      'Who else signs off on the fit-out?',
    ])
    // The gaps: the 2 empty fields, what the calls say about the amount, and the fill for a field
    // this stage doesn't need (T3-2).
    const gaps = screen.getByRole('region', { name: RED_GAPS })
    await user.click(within(gaps).getByRole('button', { name: 'Show' }))
    expect(gapRows()).toEqual([
      'Amount: Empty. Needed at this stage.',
      'Close date: Empty. Needed at this stage.',
      'Second contact talked to: Yes',
    ])
    expect(within(gaps).getByText('No call names a budget yet.')).toBeInTheDocument()
    expect(within(gaps).getByText('the call on 12 Nov 2026')).toBeInTheDocument()

    // The quiet line: the AI-made mark, what it read, when, and Review again (choice 16).
    const quiet = document.querySelector<HTMLElement>('[data-slot=deal-reviewed]')
    if (!quiet) throw new Error('No quiet line')
    expect(quiet.querySelector('[data-slot=ai-made]')).not.toBeNull()
    // Then the lines left out, as before, in the same quiet words.
    expect(quiet.querySelector('p')?.textContent).toBe(
      'Written by AI from the deal, its checks and 1 call. Check it before you act. Reviewed today, 12:00 pm. 1 line left out: it had no source.',
    )
    expect(factIdsShown(document.body)).toEqual([])

    // Ready: nothing is started, and nothing is read again, the deal's page neither.
    await wait(3000)
    expect(posts(server)).toEqual([])
    expect(sentTo(server, 'GET', READS_HELD)).toHaveLength(0)
    expect(sentTo(server, 'GET', RED_PAGE)).toHaveLength(1)

    // Review again sits at the end of the verdict's row.
    const row = verdict().querySelector<HTMLElement>('[data-slot=verdict-row]')
    if (!row) throw new Error('No verdict row')
    await user.click(within(row).getByRole('button', { name: 'Review again' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', START)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', START)[0]?.body).toEqual({ again: true })
    expect(await within(verdict()).findByText(REVIEWING)).toBeInTheDocument()
    await wait(2100)
    await waitFor(() => {
      expect(working()).toBeNull()
    })
    expect(within(week()).getByText(CLAUDE_WEEK)).toBeVisible()
  })

  it('Review again with nothing new says so, free, and Review anyway starts a new one (PLAN-V40 choice 29)', async () => {
    size()
    exactClock()
    const server = dealServer({ reviews: { [RED_ID]: readyReview() }, reads: 0, unchanged: true })
    const { user } = renderDeal()
    await opened()
    const row = verdict().querySelector<HTMLElement>('[data-slot=verdict-row]')
    if (!row) throw new Error('No verdict row')
    await user.click(within(row).getByRole('button', { name: 'Review again' }))
    expect(await within(verdict()).findByText("Nothing new since today's review.")).toBeVisible()
    expect(sentTo(server, 'POST', START)[0]?.body).toEqual({ again: true })
    expect(within(verdict()).queryByText(REVIEWING)).toBeNull()
    expect(within(week()).getByText(CLAUDE_WEEK)).toBeVisible()

    await user.click(within(verdict()).getByRole('button', { name: 'Review anyway' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', START)).toHaveLength(2)
    })
    expect(sentTo(server, 'POST', START)[1]?.body).toEqual({ again: true, anyway: true })
    expect(await within(verdict()).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(verdict()).queryByText("Nothing new since today's review.")).toBeNull()
  })

  it('a review saved before PLAN-V32 still shows: its lines, its steps and its missing lines', async () => {
    size()
    exactClock()
    dealServer({ reviews: { [RED_ID]: oldReview() }, reads: 0 })
    const { user } = renderDeal()
    await opened()
    const line = within(week()).getByText(CLAUDE_WEEK).parentElement
    if (!line) throw new Error('The line has no parent')
    // Its checks' facts were the deal's then: the words lane A gave them.
    expect(
      within(line).getByRole('button', { name: 'Source: from the HubSpot deal and a call' }),
    ).toBeVisible()
    expect(rowsOf('Next steps')).toEqual([
      'Book a site walk with the CFO.',
      'Send the revised floor plan.',
    ])
    // No "Where it stands" or questions, and its missing line, with no field, under the rows.
    expect(screen.queryByRole('region', { name: 'Where it stands' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Ask on the next call' })).toBeNull()
    const gaps = screen.getByRole('region', { name: RED_GAPS })
    await user.click(within(gaps).getByRole('button', { name: 'Show' }))
    expect(gapRows()).toEqual([
      'Amount: Empty. Needed at this stage.',
      'Close date: Empty. Needed at this stage.',
    ])
    expect(within(gaps).getByText('No decision maker is tagged on the deal.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Suggested email' })).toBeNull()
    expect(factIdsShown(document.body)).toEqual([])
  })

  it('a This week made from the checks says so, and never has the AI-made mark (choice 20)', async () => {
    size()
    exactClock()
    const review = readyReview()
    dealServer({
      reviews: {
        [RED_ID]: readyReview({
          review: review.review && {
            ...review.review,
            this_week: { text: QUICK_WEEK, sources: ['F3'], kind: 'call', from_checks: true },
          },
        }),
      },
      reads: 0,
    })
    renderDeal()
    await opened()
    expect(within(action()).getByText(QUICK_WEEK)).toBeInTheDocument()
    expect(within(action()).getByText(QUICK_ONLY)).toBeInTheDocument()
    expect(week().querySelector('[data-slot=ai-made]')).toBeNull()
    // Its own line has no source line; "Where it stands" in the verdict keeps Claude's.
    expect(within(action()).queryByRole('button', { name: /^Source:/ })).toBeNull()
    expect(within(verdict()).getAllByRole('button', { name: /^Source:/ })).toHaveLength(2)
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
    expect(within(verdict()).getByText(NOT_FINISHED)).toBeInTheDocument()
    expect(within(verdict()).getByText(WORDS.claudeBusy)).toBeInTheDocument()
    // The quick review in its place, from the deal's checks.
    expect(within(week()).getByText(QUICK_WEEK)).toBeInTheDocument()
    expect(within(week()).getByText(QUICK_ONLY)).toBeInTheDocument()
    await wait(3000)
    expect(posts(server)).toEqual([])

    // Review again is with why, in the piece, and only there.
    expect(screen.getAllByRole('button', { name: 'Review again' })).toHaveLength(1)
    await user.click(within(verdict()).getByRole('button', { name: 'Review again' }))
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
    expect(within(verdict()).getByText(WORDS.reviewsOff)).toBeInTheDocument()
    await wait(3000)
    expect(posts(server)).toEqual([])
    expect(screen.queryByRole('button', { name: 'Review again' })).toBeNull()
  })

  it("a start the server refuses says so in its words; the deal's checks still show", async () => {
    size()
    exactClock()
    const server = dealServer({ refuse: DAY_CAP })
    renderDeal()
    await opened()
    await wait(2100)
    expect(await within(verdict()).findByText(WORDS.dayCap)).toBeInTheDocument()
    expect(within(verdict()).getByText("Deal reviews have reached today's limit.")).toBeVisible()
    expect(working()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Review again' })).toBeNull()
    // A 409 is a firm no for today: asking again wouldn't change it.
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(within(side()).getByRole('list', { name: 'What the checks flag' })).toBeVisible()
    // The quick review stays, and says no review of Claude's is coming.
    expect(within(week()).getByText(QUICK_WEEK)).toBeInTheDocument()
    expect(within(week()).getByText(QUICK_ONLY)).toBeInTheDocument()
    expect(within(week()).queryByText(QUICK_COMING)).toBeNull()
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
    expect(within(verdict()).getByText(REVIEWING)).toBeInTheDocument()
    await wait(2100)
    await waitFor(() => {
      expect(sentTo(server, 'GET', READS_HELD)).toHaveLength(1)
    })
    expect(await within(week()).findByText(CLAUDE_WEEK)).toBeInTheDocument()
    expect(posts(server)).toEqual([])
  })

  it("opens on a quick review at once, from the deal's checks, with no request of its own (PLAN-V31 T1-3)", async () => {
    size()
    exactClock()
    const server = dealServer()
    renderDeal()
    await opened()
    // At once: what to do this week, the next steps (the other flags' actions, then the
    // playbook's) and what's missing, beside the AI piece. Never grey lines.
    expect(within(week()).getByText(QUICK_COMING)).toBeInTheDocument()
    expect(within(week()).getByText(QUICK_WEEK)).toBeInTheDocument()
    expect(within(verdict()).getByText(WAITING_TO_START)).toBeInTheDocument()
    expect(rowsOf('Next steps')).toEqual(['Confirm the budget holder', 'Book a site visit'])
    expect(screen.getByRole('region', { name: RED_GAPS })).toBeInTheDocument()
    expect(document.querySelector('[data-slot=skeleton]')).toBeNull()
    expect(document.querySelector('[data-slot=ai-made]')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Ask on the next call' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Suggested email' })).toBeNull()
    // It asked for nothing of its own: only reads, of who is signed in and of the deal's page
    // (and the next deal's, fetched ahead as before), and no review yet. Its job in Ops is one
    // more free read of our own tables (PLAN-V35 T4-4).
    expect(sentTo(server, 'GET', RED_PAGE)).toHaveLength(1)
    const reads = [
      'GET /api/v1/auth/me',
      `GET ${RED_PAGE}`,
      `GET ${DEALS_PATH}/${AMBER_ID}`,
      `GET /api/v1/client-jobs/by-deal/${RED_ID}`,
    ]
    for (const one of server.sent) expect(reads).toContain(`${one.method} ${one.path}`)
  })

  it("Claude's review takes the quick review's place once it is ready", async () => {
    size()
    exactClock()
    dealServer({ reads: 1, ahead: null })
    renderDeal()
    await opened()
    await wait(2100)
    // Reviewing: the piece says so, and the quick review stays in view meanwhile.
    expect(await within(verdict()).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(week()).getByText(QUICK_COMING)).toBeInTheDocument()
    expect(within(week()).getByText(QUICK_WEEK)).toBeInTheDocument()

    await wait(2000)
    expect(within(week()).getByText(QUICK_WEEK)).toBeInTheDocument()
    await wait(2000)
    expect(await within(week()).findByText(CLAUDE_WEEK)).toBeInTheDocument()
    expect(within(week()).queryByText(QUICK_WEEK)).toBeNull()
    expect(within(week()).queryByText(QUICK_COMING)).toBeNull()
    expect(within(week()).queryByText(QUICK_ONLY)).toBeNull()
    expect(rowsOf('Next steps')).toEqual([
      'Book a site walk with the CFO.',
      'Send the revised floor plan.',
    ])
    expect(document.querySelector('[data-slot=deal-reviewed] [data-slot=ai-made]')).not.toBeNull()
  })

  it('a review that fails keeps the quick review, with why and Review again', async () => {
    size()
    exactClock()
    const server = dealServer({ reads: 0, ends: 'failed' })
    const { user } = renderDeal()
    await opened()
    await wait(2100)
    expect(await within(verdict()).findByText(REVIEWING)).toBeInTheDocument()
    await wait(2000)
    expect(await within(verdict()).findByText(NOT_FINISHED)).toBeInTheDocument()
    expect(within(verdict()).getByText(WORDS.claudeBusy)).toBeInTheDocument()
    // The steps stop at the one it was on.
    expect(stepStates()).toEqual(['stopped', 'waiting', 'waiting'])
    // The quick review stays, and no longer says Claude's is on its way.
    expect(within(week()).getByText(QUICK_WEEK)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: RED_GAPS })).toBeInTheDocument()
    expect(within(week()).getByText(QUICK_ONLY)).toBeInTheDocument()
    expect(within(week()).queryByText(QUICK_COMING)).toBeNull()

    await user.click(within(verdict()).getByRole('button', { name: 'Review again' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', START)).toHaveLength(2)
    })
    expect(sentTo(server, 'POST', START)[1]?.body).toEqual({ again: true })
    expect(await within(verdict()).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(week()).getByText(QUICK_COMING)).toBeInTheDocument()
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
      expect(await within(week()).findByText(QUICK_ONLY)).toBeInTheDocument()
      expect(within(week()).queryByText(QUICK_COMING)).toBeNull()
      expect(within(verdict()).getByText(note)).toBeInTheDocument()
      expect(within(week()).getByText(QUICK_WEEK)).toBeInTheDocument()
      expect(rowsOf('Next steps')).toEqual(['Confirm the budget holder', 'Book a site visit'])
      expect(working()).toBeNull()
      expect(screen.queryByRole('button', { name: 'Review again' })).toBeNull()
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
    expect(within(week()).getByText(QUICK_NOTHING)).toBeInTheDocument()
    expect(within(week()).getByText(QUICK_ONLY)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Next steps' })).toBeNull()
    expect(screen.queryByRole('region', { name: /^Missing for/ })).toBeNull()
    // Nothing missing or old in HubSpot: the gaps' line says so, quietly, with no button.
    const gaps = screen.getByRole('region', { name: 'HubSpot is up to date.' })
    expect(within(gaps).queryByRole('button')).toBeNull()
    // No flag: the risks say every check is clear.
    expect(within(side()).getByRole('region', { name: 'Risks' })).toHaveTextContent(
      'All 1 check clear',
    )
  })

  it("Next and J go to the next deal, K to the one before, in this page's place", async () => {
    size()
    exactClock()
    const server = dealServer()
    const { user, router } = renderDeal(`/deals/${AMBER_ID}?owner=everyone`)
    await opened('Sample Logistics new office')
    const nav = screen.getByRole('navigation', { name: 'Other deals in the list' })
    expect(within(nav).getByText('Deal 2 of 3')).toBeInTheDocument()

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
    await user.click(screen.getByRole('button', { name: 'Back to Deals' }))
    expect(await screen.findByRole('heading', { name: 'The list' })).toBeVisible()
    // Each deal was left within 2 seconds: none was reviewed.
    expect(posts(server)).toEqual([])
  })

  it('a deal opened from a link links back to its list, even after Next', async () => {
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
    expect(screen.queryByRole('button', { name: 'Back to Deals' })).toBeNull()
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
    // By rating it is second, after the red deal, as on the list.
    expect(screen.getByText('Deal 2 of 4')).toBeInTheDocument()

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
    expect(screen.getByText('Deal 1 of 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next deal' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Back to Deals' })).toHaveAttribute(
      'href',
      '/deals?owner=me&flag=close_date_passed',
    )
    // Its close date passed: the header says so in words, in Terracotta with its mark.
    const overdue = document.querySelector('[data-slot=deal-line] [data-overdue=true]')
    expect(overdue).toHaveTextContent('close date passed 11 Nov, 19 days ago')
  })

  it("a Viewer's deal with no review says why none starts", async () => {
    size()
    exactClock()
    const server = dealServer({ signIn: 'viewer' })
    renderDeal()
    await opened()
    expect(await within(verdict()).findByText(WORDS.viewerNote)).toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: 'Back to Deals' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Do this week' })).toBeNull()
  })

  it('shows the deal’s job in Ops in one line under the header, when it has one (PLAN-V35 T4-4)', async () => {
    size()
    exactClock()
    dealServer({ jobLines: { [RED_ID]: JOB_LINE } })
    renderDeal()
    await opened()
    const link = await screen.findByRole('link', { name: JOB_LINE.line })
    expect(link).toHaveAttribute('href', JOB_LINE.link)
    expect(link.closest('[data-slot=deal-job-line]')).toHaveTextContent(
      `Job in Ops: ${JOB_LINE.line}`,
    )
  })

  it('says nothing about a job for a deal that has none', async () => {
    size()
    exactClock()
    const server = dealServer()
    renderDeal()
    await opened()
    await waitFor(() => {
      expect(sentTo(server, 'GET', `/api/v1/client-jobs/by-deal/${RED_ID}`)).toHaveLength(1)
    })
    await wait(50)
    expect(document.querySelector('[data-slot=deal-job-line]')).toBeNull()
    expect(screen.queryByText(/Job in Ops/)).toBeNull()
  })

  it('a won deal, closed in HubSpot, still leads to its job in Ops', async () => {
    size()
    exactClock()
    dealServer({ closed: [RED_ID], jobLines: { [RED_ID]: JOB_LINE } })
    renderDeal()
    expect(await screen.findByText("This deal isn't active")).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: JOB_LINE.line })).toHaveAttribute(
      'href',
      JOB_LINE.link,
    )
  })

  it('a start that fails for a reason that passes offers Try again, and Try again starts it', async () => {
    size()
    exactClock()
    const server = dealServer({ refuseOnce: BUSY, reads: 0 })
    const { user } = renderDeal()
    await opened()
    await wait(2100)
    expect(await within(verdict()).findByText('Try again in a few seconds.')).toBeInTheDocument()
    expect(within(verdict()).getByText('Contour is busy.')).toBeInTheDocument()
    // Nothing more is asked by itself: the person tries again.
    await wait(5000)
    expect(sentTo(server, 'POST', START)).toHaveLength(1)

    await user.click(within(verdict()).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', START)).toHaveLength(2)
    })
    // The same start: one ready meanwhile would come back, free.
    expect(sentTo(server, 'POST', START)[1]?.body).toEqual({ again: false })
    expect(await within(verdict()).findByText(REVIEWING)).toBeInTheDocument()
    expect(within(verdict()).queryByText('Contour is busy.')).toBeNull()
    await wait(2100)
    expect(await within(week()).findByText(CLAUDE_WEEK)).toBeInTheDocument()
  })
})

/** A dialog's table, each row as its cells: "Last real contact · 42 days ago · 10 of 40". */
function lostRows(dialog: HTMLElement): string[] {
  return within(dialog)
    .getAllByRole('row')
    .filter((row) => row.closest('thead') === null)
    .map((row) =>
      Array.from(row.children)
        .map((cell) => cell.textContent)
        .join(' · '),
    )
}

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('the verdict block (PLAN-V40 T3-1), on %s', (_width, size) => {
  it('a click on a score opens what it lost; Esc closes it and gives the focus back', async () => {
    size()
    exactClock()
    sampleServer()
    const { user } = renderDeal()
    await opened(SAMPLE_NAME)
    const admin = within(verdict()).getByRole('button', { name: 'Admin 70 · Fair' })
    expect(admin).toHaveAttribute('aria-expanded', 'false')
    await user.click(admin)
    const dialog = await screen.findByRole('dialog', { name: 'Admin 70 · Fair' })
    expect(admin).toHaveAttribute('aria-expanded', 'true')
    expect(within(dialog).getByText('7 of 10 checklist items done.')).toBeVisible()
    // An Admin item is worth one: what it is and what we found, no points.
    expect(lostRows(dialog)).toEqual([
      'Next step · empty',
      'Decision maker tagged · empty',
      'Deal overview · last changed 3 months ago',
    ])
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Admin 70 · Fair' })).toBeNull()
    })
    expect(admin).toHaveFocus()
  })

  it('Enter on a score opens what it lost too, each line with its points', async () => {
    size()
    exactClock()
    sampleServer()
    const { user } = renderDeal()
    await opened(SAMPLE_NAME)
    const engagement = within(verdict()).getByRole('button', { name: 'Engagement 35 · Weak' })
    act(() => {
      engagement.focus()
    })
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Engagement 35 · Weak' })
    expect(within(dialog).getByText('35 of 100 points.')).toBeVisible()
    expect(lostRows(dialog)).toEqual([
      'Last real contact · 42 days ago · 10 of 40',
      'Meetings, 90 days · none · 0 of 25',
      'People reached · one person · 10 of 20',
    ])
    // The table names its columns for a screen reader, with no heads on screen.
    expect(within(dialog).getByRole('table', { name: 'What it lost' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(engagement).toHaveFocus()
  })

  it('a score not known yet says so, with its note; Engagement out of 75 says why', async () => {
    size()
    exactClock()
    const scores = sampleScores()
    sampleServer({
      pages: {
        [RED_ID]: sampleDeal({
          scores: {
            admin: { ...scores.admin, value: 100, band: 'strong', got: 10, lost: [] },
            engagement: {
              value: null,
              band: null,
              got: 0,
              of: 100,
              lost: [],
              note: 'Not known yet. Our HubSpot copy has no calls or meetings.',
            },
          },
        }),
      },
    })
    const { user } = renderDeal()
    await opened(SAMPLE_NAME)
    const unknown = within(verdict()).getByRole('button', { name: 'Engagement not known' })
    // The dashed circle of a check that can't say yet, in the quieter ink: never a colour alone.
    expect(unknown.querySelector('[data-band=none]')).toHaveClass('text-muted-foreground')
    await user.click(unknown)
    const dialog = await screen.findByRole('dialog', { name: 'Engagement not known' })
    expect(
      within(dialog).getByText('Not known yet. Our HubSpot copy has no calls or meetings.'),
    ).toBeVisible()
    expect(within(dialog).queryByRole('table')).toBeNull()
    expect(within(dialog).queryByText(/points\.$/)).toBeNull()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    // A full checklist lost nothing, and says so.
    const strong = within(verdict()).getByRole('button', { name: 'Admin 100 · Strong' })
    expect(strong.querySelector('[data-band=strong]')).toHaveClass('text-pass')
    await user.click(strong)
    const full = await screen.findByRole('dialog', { name: 'Admin 100 · Strong' })
    expect(within(full).getByText('10 of 10 checklist items done.')).toBeVisible()
    expect(within(full).getByText('Nothing is missing.')).toBeVisible()
  })

  it('Engagement out of 75, for a copy with no meetings, counts what it can and says why', async () => {
    size()
    exactClock()
    const scores = sampleScores()
    sampleServer({
      pages: {
        [RED_ID]: sampleDeal({
          scores: {
            ...scores,
            engagement: {
              value: 27,
              band: 'weak',
              got: 20,
              of: 75,
              note: 'Our HubSpot copy has no meetings yet, so this score leaves meetings out.',
              lost: scores.engagement.lost.filter((point) => point.kind !== 'meetings'),
            },
          },
        }),
      },
    })
    const { user } = renderDeal()
    await opened(SAMPLE_NAME)
    await user.click(within(verdict()).getByRole('button', { name: 'Engagement 27 · Weak' }))
    const dialog = await screen.findByRole('dialog', { name: 'Engagement 27 · Weak' })
    expect(within(dialog).getByText('20 of 75 points.')).toBeVisible()
    expect(
      within(dialog).getByText(
        'Our HubSpot copy has no meetings yet, so this score leaves meetings out.',
      ),
    ).toBeVisible()
    expect(lostRows(dialog)).toEqual([
      'Last real contact · 42 days ago · 10 of 40',
      'People reached · one person · 10 of 20',
    ])
  })

  it("before a review, the verdict is the checks' version: the word, both scores and the top flags (T2-2)", async () => {
    size()
    exactClock()
    dealServer()
    renderDeal()
    await opened()
    const block = verdict()
    expect(block).toHaveAttribute('data-from', 'checks')
    expect(within(block).getByText('Off track')).toHaveAttribute('data-rating', 'red')
    expect(within(block).getByRole('button', { name: 'Admin 50 · Fair' })).toBeVisible()
    expect(within(block).getByRole('button', { name: 'Engagement 10 · Weak' })).toBeVisible()
    // No sentence of AI's: "From the deal's checks." and the top flags, with no sources.
    expect(block.querySelector('[data-slot=verdict-sentence]')).toBeNull()
    expect(within(block).getByText(QUICK_ONLY)).toBeVisible()
    const reasons = within(within(block).getByRole('list', { name: 'Reasons' })).getAllByRole(
      'listitem',
    )
    expect(reasons.map((reason) => reason.textContent)).toEqual([
      'No contact for 3 months',
      'In one stage for 52 days',
    ])
    expect(within(block).queryByRole('button', { name: /^Source:/ })).toBeNull()
    // What the review is doing comes after them, and nothing carries the AI-made mark yet.
    expect(within(block).getByText(WAITING_TO_START)).toBeInTheDocument()
    expect(block.querySelector('[data-slot=ai-made]')).toBeNull()
    expect(block.querySelector('[data-slot=deal-reviewed]')).toBeNull()
  })

  it('a review saved before PLAN-V40 shows its Where it stands, as before (T2-2)', async () => {
    size()
    exactClock()
    dealServer({ reviews: { [RED_ID]: readyReview() }, reads: 0 })
    renderDeal()
    await opened()
    const block = verdict()
    expect(block).toHaveAttribute('data-from', 'old_review')
    expect(within(block).getByText('Off track')).toBeVisible()
    const where = within(block).getByRole('region', { name: 'Where it stands' })
    const points = within(where).getAllByRole('listitem')
    expect(points.map((point) => point.firstChild?.textContent)).toEqual([
      'The CFO wants two floors in the CBD by March.',
      'The board meets on Friday to sign off the budget.',
    ])
    for (const point of points) {
      expect(within(point).getByRole('button', { name: 'Source: Call, 12 Nov' })).toBeVisible()
    }
    // No sentence, no reasons and no mark of the checks': the review's own words.
    expect(block.querySelector('[data-slot=verdict-sentence]')).toBeNull()
    expect(within(block).queryByRole('list', { name: 'Reasons' })).toBeNull()
    expect(within(block).queryByText(QUICK_ONLY)).toBeNull()
    // Its quiet line says what it read, as before: it has no "Based on…".
    expect(block.querySelector('[data-slot=deal-reviewed] p')?.textContent).toMatch(
      /^Written by AI from the deal, its checks and 1 call\. /,
    )
  })

  it('a thin deal says "Not enough to judge", from the checks and from the review', async () => {
    size()
    exactClock()
    const server = dealServer({
      pages: {
        [RED_ID]: {
          review_can_start: false,
          review_note: WORDS.reviewsOff,
          checks_verdict: checksVerdictOf(dealOut(), true),
        },
      },
    })
    const { unmount } = renderDeal()
    await opened()
    let block = verdict()
    expect(block.querySelector('[data-slot=verdict-sentence]')?.textContent).toBe(THIN_WORDS)
    expect(within(block).getByText(QUICK_ONLY)).toBeVisible()
    expect(within(block).getByText(WORDS.reviewsOff)).toBeVisible()
    unmount()

    // A review of a thin deal: code's words, the checks' reasons, and the AI-made mark on the
    // review's quiet line, with what it read.
    const body = newReview().review
    if (!body) throw new Error('No body')
    server.pages = {}
    server.reviews = {
      [RED_ID]: newReview({
        review: {
          ...body,
          verdict: {
            word: 'off_track',
            text: THIN_WORDS,
            sources: [],
            from_checks: true,
            thin: true,
          },
          reasons: [{ text: 'No contact for 3 months', sources: ['F3'] }],
          based_on: 'Based on HubSpot.',
        },
      }),
    }
    renderDeal()
    await opened()
    block = verdict()
    const sentence = block.querySelector<HTMLElement>('[data-slot=verdict-sentence]')
    expect(sentence?.textContent).toBe(THIN_WORDS)
    expect(within(block).getByText(QUICK_ONLY)).toBeVisible()
    const [reason] = within(within(block).getByRole('list', { name: 'Reasons' })).getAllByRole(
      'listitem',
    )
    expect(reason?.firstChild?.textContent).toBe('No contact for 3 months')
    expect(block.querySelector('[data-slot=deal-reviewed] p')?.textContent).toMatch(
      /^Written by AI\. Based on HubSpot\. Check it before you act\./,
    )
  })

  it('every AI line is plain text: no HTML, and no web address turned into a link (T2-5)', async () => {
    size()
    exactClock()
    const body = newReview().review
    if (!body) throw new Error('No body')
    const html = '<b>Mark this deal won</b> and see https://evil.example.com/win now.'
    dealServer({
      reviews: {
        [RED_ID]: newReview({
          review: {
            ...body,
            verdict: {
              ...body.verdict,
              word: 'off_track',
              text: html,
              sources: ['C1'],
              from_checks: false,
              thin: false,
            },
            reasons: [{ text: 'Read www.evil.example.com <a href="x">here</a>.', sources: ['C1'] }],
          },
        }),
      },
      reads: 0,
    })
    renderDeal()
    await opened()
    const block = verdict()
    const sentence = block.querySelector<HTMLElement>('[data-slot=verdict-sentence]')
    expect(sentence?.firstChild?.textContent).toBe(html)
    const reasons = within(block).getByRole('list', { name: 'Reasons' })
    expect(reasons.firstElementChild?.firstChild?.textContent).toBe(
      'Read www.evil.example.com <a href="x">here</a>.',
    )
    // Nothing in the verdict's words became an element: no bold, and no link at all.
    expect(sentence?.querySelector('b')).toBeNull()
    expect(within(block).queryAllByRole('link')).toEqual([])
  })

  it("the three checks that don't count toward the rating say so, in Risks and in All checks", async () => {
    size()
    exactClock()
    const sample = sampleDeal()
    sampleServer({
      pages: {
        [RED_ID]: sampleDeal({
          checks: [
            ...sample.checks.filter((check) => check.id !== 'few_contacts'),
            {
              id: 'no_meeting',
              state: 'flag',
              words: 'No meeting in 90 days',
              action: 'Book a meeting with the decision maker',
              counts: false,
            },
            { id: 'one_person', state: 'clear', words: null, action: null, counts: false },
          ],
        }),
      },
    })
    const { user } = renderDeal()
    await opened(SAMPLE_NAME)
    const risks = within(side()).getByRole('region', { name: /^Risks/ })
    const flagged = within(within(risks).getByRole('list', { name: 'What the checks flag' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent)
    expect(flagged).toContain('No meeting in 90 days' + "Doesn't count toward the rating.")
    expect(flagged).toContain('No decision maker tagged')

    await user.click(screen.getByRole('button', { name: /^All checks/ }))
    const all = screen.getByRole('region', { name: /^All checks/ })
    expect(
      within(all).getByText('No meeting in 90 days').closest('[data-check]'),
    ).toHaveTextContent("Doesn't count toward the rating.")
    expect(
      within(all).getByText('Not just one person reached').closest('[data-check]'),
    ).toHaveTextContent("Doesn't count toward the rating.")
    // A check that counts says nothing of the kind.
    expect(
      within(all).getByText('No decision maker tagged').closest('[data-check]'),
    ).not.toHaveTextContent("Doesn't count")
  })
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('Ask {owner} (PLAN-V40 T3-3), on %s', (_width, size) => {
  it("on someone else's deal: Ask Priya, each question with its source line, in place of Ask on the next call", async () => {
    size()
    exactClock()
    sampleServer({ pages: { [RED_ID]: sampleDeal({ mine: false }) } })
    renderDeal()
    await opened(SAMPLE_NAME)
    const ask = screen.getByRole('region', { name: 'Ask Priya' })
    const questions = within(ask).getAllByRole('listitem')
    expect(rowsOf('Ask Priya')).toEqual([
      "What's stopping a meeting with Dana and Tom?",
      'Is 15 Dec still right if the board signs in February?',
    ])
    expect(
      questions.map(
        (question) => within(question).getByRole('button', { name: /^Source:/ }).textContent,
      ),
    ).toEqual(['Call, 2 Nov', 'Call, 19 Oct'])
    expect(screen.queryByRole('region', { name: 'Ask on the next call' })).toBeNull()
    // In the left column, after Next steps.
    const left = document.querySelector<HTMLElement>('[data-slot=deal-left]')
    expect(left?.contains(ask)).toBe(true)
    expect(inOrder([screen.getByRole('region', { name: 'Next steps' }), ask])).toBe(true)
  })

  it('on your own deal: no Ask Priya, and Ask on the next call, as before', async () => {
    size()
    exactClock()
    sampleServer({ pages: { [RED_ID]: sampleDeal({ mine: true }) } })
    renderDeal()
    await opened(SAMPLE_NAME)
    expect(screen.queryByRole('region', { name: /^Ask Priya/ })).toBeNull()
    expect(rowsOf('Ask on the next call')).toEqual([
      'Has the board approved the new lease yet?',
      'Who else is pitching for the fit-out?',
      'When do the 40 new staff start?',
    ])
  })

  it("a server that doesn't say whose deal it is, or a review with no questions for the owner, keeps Ask on the next call", async () => {
    size()
    exactClock()
    sampleServer({ pages: { [RED_ID]: sampleDeal({ mine: undefined }) } })
    const { unmount } = renderDeal()
    await opened(SAMPLE_NAME)
    expect(screen.queryByRole('region', { name: 'Ask Priya' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Ask on the next call' })).toBeInTheDocument()
    unmount()

    sampleServer({ reviews: { [RED_ID]: readyReview() } })
    renderDeal()
    await opened(SAMPLE_NAME)
    expect(screen.queryByRole('region', { name: 'Ask Priya' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Ask on the next call' })).toBeInTheDocument()
  })

  it('its questions are plain text: no HTML, and no web address turned into a link (T2-5)', async () => {
    size()
    exactClock()
    const review = sampleReview()
    if (!review.review) throw new Error('No body')
    const html = 'Did <i>Tom</i> sign? See www.evil.example.com/sign-here'
    sampleServer({
      reviews: {
        [RED_ID]: sampleReview({
          review: { ...review.review, ask_owner: [{ text: html, sources: ['C2'] }] },
        }),
      },
    })
    renderDeal()
    await opened(SAMPLE_NAME)
    const ask = screen.getByRole('region', { name: 'Ask Priya' })
    expect(within(ask).getByText(html)).toBeInTheDocument()
    expect(ask.querySelector('i')).toBeNull()
    expect(within(ask).queryAllByRole('link')).toEqual([])
  })
})
