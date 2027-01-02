/**
 * Research in the Assistant (PLAN-V27 T4-2, choices 18 and 19), with a fake server, a fake mic and
 * a fake run stream, at a laptop's width (1440px) and a phone's (390px):
 *
 * - the card shows what we know, each line with its source, and the cost line;
 * - Enter, "yes" (said after a spoken command, or in a long conversation) or a tap starts a run of
 *   one company, and the POST carries the company, its key, its city and the words as said;
 * - a spoken "yes" waits 5 seconds with Undo first (from PLAN-V33 T2-6's check): Undo, Esc or
 *   closing the card in them starts nothing;
 * - the card closes at once, and a new command can be given while the run goes on;
 * - each finding shows as it arrives, one line with its source; the end says "Done: Northwind is a
 *   B lead." with "Open the lead card" and "Add to HubSpot";
 * - a lead card from the last 30 days and a HubSpot company's call prep open with no POST;
 * - a maybe shows the best guess and "It's new", and a pick reads the free block with the words as
 *   heard, never the choice's name;
 * - `can_start: false` shows the blocked words and starts nothing; a 409 or a 403 shows plain words;
 * - PLAN-V29 T3-4 (choice 20): a fresh research report opens at once in the Research tab
 *   (`open_report`), and a research it starts lands in the tab: its progress links to its report,
 *   for people with the Research tick, and the tab's lists are read again at the end.
 *
 * Made-up names only: Northwind, Northwind Pty Ltd, Sample Logistics Pty Ltd, Jo Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { researchKeys } from '@/api/hooks/research'
import { queryKeys } from '@/api/query'
import type { AssistantChoice, AssistantCommand, AssistantResearch, RunEvent } from '@/api/types'
import { FakeMic } from '@/apps/companies/call-notes/mic/fake-mic'
import { FakeEventSource } from '@/test/fake-event-source'
import { mockApi, TEST_RUN_ID, type Call } from '@/test/mock-api'
import { HOLD_MS } from '@/lib/hold'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import VoiceBar from '../voice/bar'
import type { Times } from '../voice/bar-session'
import { handOver } from '../voice/hand-over'
import { setKeepListening } from '../voice/keep-listening'
import { closeVoiceBar, openVoiceBar } from '../voice/store'
import { API, CLOCK, command, NORTHWIND, options, SAMPLE, taskCommand, write } from './fixtures'
import { CardHost } from './host'
import { clearResearches } from './research-store'
import { closeCard, openCard } from './store'

// --- Made-up data --------------------------------------------------------------------------------

const RESEARCH = '/api/v1/companies/assistant/research'
const LEAD_ID = '6a1f0000-0000-4000-8000-000000000001'
const QUESTION = 'Research Northwind? About US$0.38.'
const LISTENING_YES = "Listening. Say 'yes', or press Enter."
/** In touch mode, where the card hides its key hints (from T2-6's check; TBC). */
const LISTENING_YES_TOUCH = "Listening. Say 'yes', or tap Start research."
/** The pill's hint beside the card, on a laptop and in touch mode (touch: TBC). */
const SAY_YES = "Say 'yes' or press Enter"
const SAY_YES_TOUCH = "Say 'yes' or tap Start research"
/** The 5 seconds a spoken "yes" waits, as the line beside Undo says them at the start. */
const STARTING = 'Starting research in 5 s.'

function research(change: Partial<AssistantResearch> = {}): AssistantResearch {
  return {
    company: 'Northwind',
    company_key: null,
    city: 'Perth',
    hubspot: 'new',
    last_activity: null,
    lead: null,
    lease_end: '2028-03-31',
    area_m2: 1200,
    known: [
      {
        kind: 'hubspot',
        text: 'Northwind: not in HubSpot.',
        day: null,
        source: 'HubSpot',
        url: null,
      },
      {
        kind: 'lease_end',
        text: 'Property Daily, 3 Oct: lease ends March 2028.',
        day: '2026-10-03',
        source: 'Property Daily',
        url: 'https://www.propertydaily.example.com/northwind-lease',
      },
    ],
    next: 'ask',
    question: QUESTION,
    cost_usd: '0.38',
    can_start: true,
    blocked: null,
    ...change,
  }
}

function researchCommand(
  block: AssistantResearch = research(),
  change: Partial<AssistantCommand> = {},
): AssistantCommand {
  return command({
    action: 'research',
    read_back: block.question ?? block.known[0]?.text ?? '',
    company: { found: null, choices: [], from_page: false, heard: 'Northwind' },
    research: block,
    ...change,
  })
}

/** "Research Northwind" said: two may match, and Northwind Pty Ltd is likely. */
const CHOICES: AssistantChoice[] = [
  { ...NORTHWIND, reason: 'Yours.', detail: 'Perth' },
  { ...SAMPLE, detail: 'Owner: Jo Sample' },
]
function maybeCommand(): AssistantCommand {
  return researchCommand(
    research({
      company: '',
      hubspot: 'possible_match',
      known: [
        {
          kind: 'hubspot',
          text: 'Northwind may be in HubSpot.',
          day: null,
          source: 'HubSpot',
          url: null,
        },
      ],
      next: 'choose',
      question: null,
      cost_usd: null,
    }),
    {
      read_back: 'Northwind may be in HubSpot.',
      company: {
        found: null,
        choices: CHOICES,
        from_page: false,
        heard: 'Northwind',
        level: 'likely',
        reason: 'Yours.',
      },
    },
  )
}

function event(seq: number, type: RunEvent['type'], data: Record<string, unknown>): RunEvent {
  return { seq, type, created_at: '2026-11-24T01:00:00Z', data } as unknown as RunEvent
}

const STARTED = { run_id: TEST_RUN_ID, company: 'Northwind', status: 'queued' }
/** PLAN-V29 T3-4: the start answers its report in the Research tab too. */
const REPORT_ID = '7b2f0c1e-1111-2222-3333-444444444444'
const STARTED_WITH_REPORT = { ...STARTED, report_id: REPORT_ID }
/** The company's fresh research report, as the server settles it (`open_report`). */
const FRESH_REPORT = {
  id: REPORT_ID,
  finished_on: '2026-11-27',
  result: 'pass',
  tier: 'B',
  link: `/research/${REPORT_ID}`,
}
/** Someone who may start a research (the Lead Finder's Start a run) but not read reports. */
const NO_RESEARCH_TICK: SignIn = {
  state: 'signed_in',
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'jo@example.test',
    username: 'jo',
    name: 'Jo Sample',
    position: null,
    role: 'staff',
    apps: ['companies', 'lead_finder'],
    features: [
      'companies.call_logs',
      'companies.companies',
      'lead_finder.start_run',
      'lead_finder.results',
    ],
  },
}

// --- The page ------------------------------------------------------------------------------------

function Where() {
  const location = useLocation()
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>
}

interface Show {
  answers?: Record<string, unknown>
  source?: 'mic' | 'typed'
  /** Who is signed in. Left out: sign-in is off, so every tick. */
  me?: SignIn
}

function show(
  made: AssistantCommand,
  { answers = {}, source = 'typed', me = { state: 'off' } }: Show = {},
) {
  const mic = new FakeMic()
  const calls = mockApi({
    [API.options]: options(),
    [API.summary]: { to_confirm: 0, needs_look: 0, logged_today: 0 },
    [API.taskPreview]: write(),
    [RESEARCH]: (call: Call) =>
      call.method === 'POST' ? Response.json(STARTED, { status: 201 }) : Response.json(research()),
    ...answers,
  })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), me)
  const view = renderWithProviders(
    <>
      <CardHost env={mic.env()} makeTool={mic.tool} times={{ guard: 0, preview: 0 }} />
      <Where />
    </>,
    { queryClient },
  )
  act(() => {
    openCard({ kind: 'command', command: made, words: 'research Northwind', source })
  })
  const posts = () => calls.filter((call) => call.path === RESEARCH && call.method === 'POST')
  const gets = () => calls.filter((call) => call.path === RESEARCH && call.method === 'GET')
  return { mic, calls, posts, gets, ...view }
}

async function card() {
  return screen.findByRole('dialog')
}

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** The card's own mic is on. */
async function micOn(mic: FakeMic) {
  await waitFor(() => {
    expect(mic.tools.at(-1)?.started).toBe(true)
  })
}

/** The run's stream, once the tray has opened it. */
async function stream(): Promise<FakeEventSource> {
  await waitFor(() => {
    expect(FakeEventSource.instances.length).toBeGreaterThan(0)
  })
  const source = FakeEventSource.last()
  expect(source.url).toContain(`/runs/${TEST_RUN_ID}/events`)
  act(() => {
    source.emitOpen()
  })
  return source
}

function send(source: FakeEventSource, item: RunEvent) {
  act(() => {
    source.emitMessage(item)
  })
}

/** The progress. A dialog open over it hides it from the reading order, as any page behind. */
function tray(behindDialog = false): HTMLElement {
  if (!behindDialog) return screen.getByRole('region', { name: 'Research in the background' })
  const found = document.querySelector<HTMLElement>('[data-slot=research-tray]')
  if (!found) throw new Error('No research tray')
  return found
}

afterEach(() => {
  act(() => {
    closeVoiceBar()
    closeCard()
    clearResearches()
    toast.dismiss()
  })
  window.localStorage.clear()
  setKeepListening(true)
})

// --- On screen -----------------------------------------------------------------------------------

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('research in the Assistant, on %s', (_width, size) => {
  it('the card shows what we know, with its source, and asks with the cost', async () => {
    size()
    show(researchCommand())
    const found = await card()
    expect(found).toHaveAccessibleName(QUESTION)
    const known = within(found).getByRole('list', { name: 'What we know' })
    expect(within(known).getByText('Northwind: not in HubSpot.')).toBeInTheDocument()
    expect(within(known).getByText(/lease ends March 2028/)).toBeInTheDocument()
    expect(
      within(known).getByRole('link', { name: /propertydaily\.example\.com/ }),
    ).toHaveAttribute('href', 'https://www.propertydaily.example.com/northwind-lease')
    // The one main button, with the focus, and Cancel.
    await waitFor(() => {
      expect(within(found).getByRole('button', { name: /Start research/ })).toHaveFocus()
    })
    expect(within(found).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })

  it('Enter starts a run of one company, and the card closes at once', async () => {
    size()
    const { user, posts } = show(
      researchCommand(research({ company_key: 'lead:9b1d', city: 'Perth' })),
    )
    const found = await card()
    await waitFor(() => {
      expect(within(found).getByRole('button', { name: /Start research/ })).toHaveFocus()
    })
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
    expect(posts()[0]?.body).toEqual({
      company: 'Northwind',
      company_key: 'lead:9b1d',
      city: 'Perth',
      said: 'Northwind',
    })
    expect(posts()[0]?.headers?.get('idempotency-key')).toBeTruthy()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    // The progress's code loads as the first research starts.
    expect(
      await within(
        await screen.findByRole('region', { name: 'Research in the background' }),
      ).findByRole('heading', { name: 'Researching Northwind' }),
    ).toBeInTheDocument()
    // The shared "AI is working" piece (PLAN-V31 T2-3), still, with what it has cost so far. It
    // says nothing of its own: the panel's one live region does.
    const item = within(tray()).getByRole('region', { name: 'Researching Northwind' })
    expect(within(item).getByRole('heading', { name: 'Researching Northwind' })).toHaveAttribute(
      'data-slot',
      'ai-working-title',
    )
    expect(within(item).getByText(/so far$/)).toBeInTheDocument()
    expect(item.querySelectorAll('[aria-live], [role=status], [role=alert]')).toHaveLength(0)
    expect(item.textContent).not.toMatch(/loading/i)
    // It follows you to every page, so it doesn't say you can leave.
    expect(within(item).queryByText(/You can leave/)).toBeNull()
  })

  it('a tap starts it too, once, and each finding shows as it arrives, then the end', async () => {
    size()
    const { user, posts, queryClient } = show(researchCommand())
    const refreshed = vi.spyOn(queryClient, 'invalidateQueries')
    const found = await card()
    await user.click(within(found).getByRole('button', { name: /Start research/ }))
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
    const source = await stream()
    expect(within(tray()).getByText(/Each finding shows here as it arrives/)).toBeInTheDocument()

    send(source, event(1, 'run_started', { mode: 'company' }))
    send(
      source,
      event(2, 'finding', {
        company: 'Northwind',
        text: 'Northwind hired 40 staff this year.',
        source_url: 'https://news.example.com/northwind',
        next_question: 'A second office?',
      }),
    )
    const first = within(tray()).getAllByRole('listitem')
    expect(first).toHaveLength(1)
    expect(first[0]).toHaveTextContent(
      'Found: Northwind hired 40 staff this year (news.example.com',
    )
    expect(first[0]).toHaveTextContent('Now checking: A second office?')
    expect(within(first[0]).getByRole('link')).toHaveAttribute(
      'href',
      'https://news.example.com/northwind',
    )

    send(
      source,
      event(3, 'finding', {
        company: 'Northwind',
        text: 'Its lease ends in March 2028',
        source_url: null,
      }),
    )
    expect(within(tray()).getAllByRole('listitem')).toHaveLength(2)
    expect(within(tray()).getAllByRole('listitem')[1]).toHaveTextContent(
      'Found: Its lease ends in March 2028.',
    )

    send(
      source,
      event(4, 'company_done', {
        name: 'Northwind',
        lead_id: LEAD_ID,
        result: 'pass',
        score: 71,
        cost_usd: '0.36',
        hubspot_status: 'new',
        tier: 'B',
      }),
    )
    send(
      source,
      event(5, 'run_finished', { status: 'done', stop_reason: null, cost_usd: '0.36', counts: {} }),
    )
    expect(
      within(tray()).getByRole('heading', { name: 'Done: Northwind is a B lead.' }),
    ).toBeInTheDocument()
    expect(within(tray()).getByRole('link', { name: 'Open the lead card' })).toHaveAttribute(
      'href',
      `/leads/${LEAD_ID}`,
    )
    expect(within(tray()).getByRole('button', { name: 'Add to HubSpot' })).toBeInTheDocument()
    // One polite line at the end, not one for each finding.
    expect(document.querySelector('[data-slot=research-said]')).toHaveTextContent(
      'Done: Northwind is a B lead.',
    )
    // Its lead shows in Results, on Home and in the runs list without a reload.
    expect(refreshed).toHaveBeenCalledWith({ queryKey: queryKeys.leads.lists() })
    expect(refreshed).toHaveBeenCalledWith({ queryKey: queryKeys.runs.lists() })
  })

  it('a failed or stopped research says so plainly, with Open the run', async () => {
    size()
    const { user, posts } = show(researchCommand())
    await user.click(within(await card()).getByRole('button', { name: /Start research/ }))
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
    const source = await stream()
    send(
      source,
      event(1, 'company_failed', { name: 'Northwind', reason: 'Claude did not answer in time.' }),
    )
    send(
      source,
      event(2, 'run_finished', {
        status: 'cancelled',
        stop_reason: 'Stopped by Jo Sample.',
        cost_usd: '0.10',
        counts: {},
      }),
    )
    expect(
      within(tray()).getByText("Northwind couldn't be researched: Claude did not answer in time."),
    ).toBeInTheDocument()
    expect(
      within(tray()).getByRole('heading', {
        name: 'The research of Northwind was stopped. Stopped by Jo Sample.',
      }),
    ).toBeInTheDocument()
    expect(within(tray()).getByRole('link', { name: 'Open the run' })).toHaveAttribute(
      'href',
      `/runs/${TEST_RUN_ID}`,
    )
    expect(within(tray()).queryByRole('button', { name: 'Add to HubSpot' })).toBeNull()
  })

  it('Add to HubSpot opens the lead card’s own preview, and sends nothing before Confirm', async () => {
    size()
    const preview = `/api/v1/lead-finder/leads/${LEAD_ID}/hubspot/preview`
    const { user, calls } = show(researchCommand(), { answers: { [preview]: write() } })
    await user.click(within(await card()).getByRole('button', { name: /Start research/ }))
    const source = await stream()
    send(
      source,
      event(1, 'company_done', {
        name: 'Northwind',
        lead_id: LEAD_ID,
        result: 'pass',
        score: 80,
        cost_usd: '0.35',
        hubspot_status: 'new',
        tier: 'A',
      }),
    )
    expect(
      within(tray()).getByRole('heading', { name: 'Done: Northwind is an A lead.' }),
    ).toBeInTheDocument()
    await user.click(within(tray()).getByRole('button', { name: 'Add to HubSpot' }))
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    await waitFor(() => {
      expect(calls.filter((call) => call.path === preview)).toHaveLength(1)
    })
    expect(calls.filter((call) => call.path.endsWith('/hubspot/send'))).toHaveLength(0)
  })

  it('a second research starts at once while the first goes, and both show (PLAN-V36 T1-4)', async () => {
    size()
    const secondRun = '5d2c7a10-aaaa-bbbb-cccc-000000000002'
    let started = 0
    const { user, posts } = show(researchCommand(), {
      answers: {
        [RESEARCH]: (call: Call) => {
          if (call.method !== 'POST') return Response.json(research())
          started += 1
          const answer =
            started === 1
              ? STARTED
              : { run_id: secondRun, company: 'Boxhill Software', status: 'running' }
          return Response.json(answer, { status: 201 })
        },
      },
    })
    await user.click(within(await card()).getByRole('button', { name: /Start research/ }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    // The next company, while Northwind's research goes: nothing waits for it
    const boxhill = research({
      company: 'Boxhill Software',
      question: 'Research Boxhill Software? About US$0.38.',
    })
    act(() => {
      openCard({
        kind: 'command',
        command: researchCommand(boxhill, {
          company: { found: null, choices: [], from_page: false, heard: 'Boxhill Software' },
        }),
        words: 'research Boxhill Software',
        source: 'typed',
      })
    })
    await user.click(within(await card()).getByRole('button', { name: /Start research/ }))
    await waitFor(() => {
      expect(posts()).toHaveLength(2)
    })
    expect(posts()[1]?.body).toMatchObject({ company: 'Boxhill Software' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    const panel = screen.getByRole('region', { name: 'Research in the background' })
    expect(
      await within(panel).findByRole('heading', { name: 'Researching Boxhill Software' }),
    ).toBeInTheDocument()
    expect(
      within(panel).getByRole('heading', { name: 'Researching Northwind' }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/already going/)).toBeNull()
  })

  it('a new command can be given while the research runs', async () => {
    size()
    const { user, posts } = show(researchCommand())
    await user.click(within(await card()).getByRole('button', { name: /Start research/ }))
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
    const source = await stream()
    // The next command, as the voice bar hands it on: its card opens at once.
    const go = vi.fn()
    act(() => {
      void handOver(
        { kind: 'command', command: taskCommand(), words: 'add a task', source: 'typed' },
        { go },
      )
    })
    const next = await card()
    expect(within(next).getByRole('button', { name: 'Add task' })).toBeInTheDocument()
    // The research goes on beside it, and its findings still arrive.
    send(
      source,
      event(1, 'finding', {
        company: 'Northwind',
        text: 'Northwind opened a Sydney office',
        source_url: 'https://news.example.com/sydney',
      }),
    )
    expect(within(tray(true)).getByText(/Northwind opened a Sydney office/)).toBeInTheDocument()
    expect(FakeEventSource.instances.filter((one) => !one.closedByClient)).toHaveLength(1)
  })

  it('can_start false shows the blocked words and starts nothing', async () => {
    size()
    const blocked = 'Researching a new company needs the Lead Finder. Ask your Platform admin.'
    const { user, posts } = show(
      researchCommand(research({ can_start: false, question: null, blocked })),
    )
    const found = await card()
    expect(found).toHaveAccessibleName(blocked)
    expect(within(found).getByText('Northwind: not in HubSpot.')).toBeInTheDocument()
    expect(within(found).queryByRole('button', { name: /Start research/ })).toBeNull()
    await user.keyboard('{Enter}')
    await user.click(within(found).getByRole('button', { name: 'Close' }))
    expect(posts()).toHaveLength(0)
  })

  it.each([
    [
      409,
      'too_many_runs',
      'Runs are busy',
      'Too many runs are going at once (20). Try again in a few minutes.',
    ],
    [
      403,
      'feature_not_allowed',
      'Not open to you',
      'Researching a new company needs the Lead Finder. Ask your Platform admin.',
    ],
  ])('a %s shows its plain words, and the card stays', async (status, code, title, detail) => {
    size()
    const { user, posts } = show(researchCommand(), {
      answers: {
        [RESEARCH]: () => Response.json({ title, detail, status, code }, { status }),
      },
    })
    const found = await card()
    await user.click(within(found).getByRole('button', { name: /Start research/ }))
    expect(await within(found).findByText(`${title}. ${detail}`)).toBeInTheDocument()
    expect(posts()).toHaveLength(1)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Research in the background' })).toBeNull()
  })

  it('a maybe shows the best guess and "It\'s new"; a pick reads the block with the words as heard', async () => {
    size()
    const { user, gets, posts } = show(maybeCommand())
    const found = await card()
    expect(found).toHaveAccessibleName('Northwind may be in HubSpot.')
    expect(found.querySelector('[data-slot=suggestion]')).toHaveTextContent(
      'Northwind Pty Ltd? Yours.',
    )
    expect(within(found).getByRole('button', { name: 'Use it' })).toBeInTheDocument()
    await user.click(within(found).getByRole('button', { name: "It's new" }))
    await waitFor(() => {
      expect(gets()).toHaveLength(1)
    })
    // "It's new": the words as heard only.
    expect(new URLSearchParams(gets()[0]?.search).get('name')).toBe('Northwind')
    expect(new URLSearchParams(gets()[0]?.search).get('company_key')).toBeNull()
    const asked = await screen.findByRole('dialog', { name: QUESTION })
    // The focus goes on to the one main button, so Enter starts it from here.
    await waitFor(() => {
      expect(within(asked).getByRole('button', { name: /Start research/ })).toHaveFocus()
    })
    expect(posts()).toHaveLength(0)
  })

  it('a picked HubSpot company that is not quiet opens its call prep, with no POST', async () => {
    size()
    const { user, gets, posts } = show(maybeCommand(), {
      answers: {
        [RESEARCH]: () =>
          Response.json(
            research({
              company: 'Northwind',
              company_key: NORTHWIND.key,
              hubspot: 'in_hubspot',
              next: 'open_prep',
              question: null,
            }),
          ),
      },
    })
    const found = await card()
    await user.click(within(found).getByRole('button', { name: 'Use it' }))
    await waitFor(() => {
      expect(screen.getByTestId('where')).toHaveTextContent(`/companies/${NORTHWIND.key}?prep=1`)
    })
    // The key of the pick, and the rep's words, never the choice's HubSpot name.
    const asked = new URLSearchParams(gets()[0]?.search)
    expect(asked.get('company_key')).toBe(NORTHWIND.key)
    expect(asked.get('name')).toBe('Northwind')
    expect(
      await screen.findByText('Northwind Pty Ltd is in HubSpot. Opening its call prep.'),
    ).toBeInTheDocument()
    expect(posts()).toHaveLength(0)
  })

  // --- PLAN-V29 T3-4: the Research tab ------------------------------------------------------------

  it('a picked company with a fresh research report opens it in the Research tab, with no POST', async () => {
    size()
    const { user, posts } = show(maybeCommand(), {
      answers: {
        [RESEARCH]: () =>
          Response.json(
            research({
              company: 'Northwind',
              company_key: NORTHWIND.key,
              hubspot: 'in_hubspot',
              next: 'open_report',
              question: null,
              report: FRESH_REPORT,
            }),
          ),
      },
    })
    await user.click(within(await card()).getByRole('button', { name: 'Use it' }))
    await waitFor(() => {
      expect(screen.getByTestId('where')).toHaveTextContent(`/research/${REPORT_ID}`)
    })
    expect(
      await screen.findByText(
        'Northwind Pty Ltd has a research report from 27 Nov 2026. Opening it.',
      ),
    ).toBeInTheDocument()
    expect(posts()).toHaveLength(0)
  })

  it('a research it starts lands in the Research tab: its progress links to its report', async () => {
    size()
    const { user, posts, queryClient } = show(researchCommand(), {
      answers: {
        [RESEARCH]: (call: Call) =>
          call.method === 'POST'
            ? Response.json(STARTED_WITH_REPORT, { status: 201 })
            : Response.json(research()),
      },
    })
    const refreshed = vi.spyOn(queryClient, 'invalidateQueries')
    await user.click(within(await card()).getByRole('button', { name: /Start research/ }))
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
    const source = await stream()
    // While it runs, the progress shows its findings; the report waits for the end.
    expect(within(tray()).queryByRole('link', { name: 'Open the report' })).toBeNull()

    send(
      source,
      event(1, 'company_done', {
        name: 'Northwind',
        lead_id: LEAD_ID,
        result: 'pass',
        score: 71,
        cost_usd: '0.36',
        hubspot_status: 'new',
        tier: 'B',
      }),
    )
    send(source, event(2, 'run_finished', { status: 'done', cost_usd: '0.36', counts: {} }))
    expect(within(tray()).getByRole('link', { name: 'Open the report' })).toHaveAttribute(
      'href',
      `/research/${REPORT_ID}`,
    )
    // The lead card stays the main button; the report is the quiet one beside it.
    expect(within(tray()).getByRole('link', { name: 'Open the lead card' })).toHaveAttribute(
      'data-variant',
      'default',
    )
    expect(within(tray()).getByRole('link', { name: 'Open the report' })).toHaveAttribute(
      'data-variant',
      'outline',
    )
    // The tab's lists are read again, so the report shows there at once.
    expect(refreshed).toHaveBeenCalledWith({ queryKey: researchKeys.lists() })
  })

  it('links a failed research to its report too, which says why', async () => {
    size()
    const { user, posts } = show(researchCommand(), {
      answers: {
        [RESEARCH]: (call: Call) =>
          call.method === 'POST'
            ? Response.json(STARTED_WITH_REPORT, { status: 201 })
            : Response.json(research()),
      },
    })
    await user.click(within(await card()).getByRole('button', { name: /Start research/ }))
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
    const source = await stream()
    send(source, event(1, 'run_finished', { status: 'failed', cost_usd: '0.02', counts: {} }))
    expect(within(tray()).getByRole('link', { name: 'Open the run' })).toBeInTheDocument()
    expect(within(tray()).getByRole('link', { name: 'Open the report' })).toHaveAttribute(
      'href',
      `/research/${REPORT_ID}`,
    )
  })

  it('shows no report link to someone without the Research tick', async () => {
    size()
    const { user, posts } = show(researchCommand(), {
      me: NO_RESEARCH_TICK,
      answers: {
        [RESEARCH]: (call: Call) =>
          call.method === 'POST'
            ? Response.json(STARTED_WITH_REPORT, { status: 201 })
            : Response.json(research()),
      },
    })
    await user.click(within(await card()).getByRole('button', { name: /Start research/ }))
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
    const source = await stream()
    send(
      source,
      event(1, 'company_done', {
        name: 'Northwind',
        lead_id: LEAD_ID,
        result: 'pass',
        score: 71,
        cost_usd: '0.36',
        hubspot_status: 'new',
        tier: 'B',
      }),
    )
    send(source, event(2, 'run_finished', { status: 'done', cost_usd: '0.36', counts: {} }))
    expect(within(tray()).getByRole('link', { name: 'Open the lead card' })).toBeInTheDocument()
    expect(within(tray()).queryByRole('link', { name: 'Open the report' })).toBeNull()
  })

  it('"Research Northwind" opens a fresh report at once, with the server\'s line, call prep or not', () => {
    size()
    const calls = mockApi({})
    const made = researchCommand(
      research({ next: 'open_report', question: null, report: FRESH_REPORT }),
      { read_back: 'Northwind has a research report from 27 Nov. Opening it.' },
    )
    const heard = {
      kind: 'command',
      command: made,
      words: 'research Northwind',
      source: 'typed',
    } as const
    for (const canPrep of [true, false]) {
      const go = vi.fn()
      const tell = vi.fn()
      expect(handOver(heard, { go, tell, canPrep: () => canPrep })).toEqual({ kind: 'close' })
      expect(go).toHaveBeenCalledWith(`/research/${REPORT_ID}`)
      expect(tell).toHaveBeenCalledWith('Northwind has a research report from 27 Nov. Opening it.')
    }
    expect(calls).toHaveLength(0)
  })
})

// --- "yes" by voice ------------------------------------------------------------------------------

describe('"yes" by voice', () => {
  it('after a spoken command, "yes" waits 5 seconds with Undo, then starts the run', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, posts } = show(researchCommand(), { source: 'mic' })
    const found = await card()
    const strip = await within(found).findByText(LISTENING_YES)
    // No countdown: it listens while the card is open (PLAN-V33 choice 13).
    expect(
      strip.closest('[data-slot=card-listen]')?.querySelector('[data-slot=countdown-bar]'),
    ).toBeNull()
    expect(found).toHaveAccessibleDescription(LISTENING_YES)
    await micOn(mic)
    act(() => {
      mic.say('Yes.')
    })
    // A "yeah" misheard in a room that talks costs nothing: 5 seconds with Undo first (T2-6).
    const undo = await within(found).findByRole('button', { name: 'Undo' })
    await waitFor(() => {
      expect(undo).toHaveFocus()
    })
    expect(undo).toHaveAccessibleDescription(STARTING)
    expect(within(found).getByText(STARTING, { selector: '[aria-hidden]' })).toBeInTheDocument()
    expect(within(found).queryByRole('button', { name: 'Start research' })).toBeNull()
    // The card's own mic stops as the hold starts.
    await waitFor(() => {
      expect(mic.live()).toBe(0)
    })
    expect(found.querySelector('[data-slot=card-listen]')).toBeNull()
    expect(found).not.toHaveAccessibleDescription(LISTENING_YES)
    await wait(HOLD_MS - 2000)
    expect(posts()).toHaveLength(0)
    await wait(2000)
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  it('"yes" after other words starts it too, and keys and clicks don’t end the listening (PLAN-V33 T2-5)', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, posts, user } = show(researchCommand(), { source: 'mic' })
    const found = await card()
    await micOn(mic)
    await user.keyboard('{Tab}')
    await user.click(found.querySelector<HTMLElement>('[data-slot=research-question]') ?? found)
    act(() => {
      mic.say('Northwind, the one in Perth')
    })
    act(() => {
      mic.say("Don't start it yet")
    })
    expect(posts()).toHaveLength(0)
    expect(within(found).getByText(LISTENING_YES)).toBeInTheDocument()
    act(() => {
      mic.say('OK. Yes.')
    })
    expect(await within(found).findByRole('button', { name: 'Undo' })).toBeInTheDocument()
    expect(posts()).toHaveLength(0)
    await wait(HOLD_MS)
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
    expect(mic.tools).toHaveLength(1)
  })

  it('in touch mode, the strip names Start research to tap instead of Enter', async () => {
    asPhone()
    const { mic } = show(researchCommand(), { source: 'mic' })
    const found = await card()
    await micOn(mic)
    expect(await within(found).findByText(LISTENING_YES_TOUCH)).toBeInTheDocument()
    expect(found).toHaveAccessibleDescription(LISTENING_YES_TOUCH)
    expect(within(found).queryByText(LISTENING_YES)).toBeNull()
    expect(within(found).getByRole('button', { name: 'Start research' })).toBeInTheDocument()
  })

  it('Undo in the 5 seconds starts nothing: the card stays, its mic is over, and Enter starts at once', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, posts, user } = show(researchCommand(), { source: 'mic' })
    const found = await card()
    await micOn(mic)
    act(() => {
      mic.say('Yeah.')
    })
    await user.click(await within(found).findByRole('button', { name: 'Undo' }))
    const start = within(found).getByRole('button', { name: 'Start research' })
    await waitFor(() => {
      expect(start).toHaveFocus()
    })
    await wait(HOLD_MS)
    expect(posts()).toHaveLength(0)
    expect(screen.getByRole('dialog', { name: QUESTION })).toBeInTheDocument()
    // The rep is at the screen: the card's own mic stays off, so the room can't start it again.
    expect(mic.live()).toBe(0)
    expect(found.querySelector('[data-slot=card-listen]')).toBeNull()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
  })

  it('Enter away from Undo starts nothing in the 5 seconds; Esc undoes, and the card stays', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, posts, user } = show(researchCommand(), { source: 'mic' })
    const found = await card()
    await micOn(mic)
    act(() => {
      mic.say('Yes.')
    })
    expect(await within(found).findByRole('button', { name: 'Undo' })).toBeInTheDocument()
    await user.click(found.querySelector<HTMLElement>('[data-slot=research-question]') ?? found)
    await user.keyboard('{Enter}')
    expect(posts()).toHaveLength(0)
    expect(within(found).getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    const start = await within(found).findByRole('button', { name: 'Start research' })
    await waitFor(() => {
      expect(start).toHaveFocus()
    })
    await wait(HOLD_MS)
    expect(posts()).toHaveLength(0)
    expect(screen.getByRole('dialog', { name: QUESTION })).toBeInTheDocument()
  })

  it('the card closed in the 5 seconds starts nothing', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, posts } = show(researchCommand(), { source: 'mic' })
    const found = await card()
    await micOn(mic)
    act(() => {
      mic.say('Yes.')
    })
    expect(await within(found).findByRole('button', { name: 'Undo' })).toBeInTheDocument()
    act(() => {
      closeCard()
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await wait(HOLD_MS + 1000)
    expect(posts()).toHaveLength(0)
  })

  it('"cancel" closes the card and starts nothing', async () => {
    const { mic, posts } = show(researchCommand(), { source: 'mic' })
    await card()
    await micOn(mic)
    act(() => {
      mic.say('cancel')
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(posts()).toHaveLength(0)
  })
})

describe('"yes" in a conversation, and once it stops (PLAN-V33 T2-5)', () => {
  /** A turn ends after a short pause; nothing else ends the conversation by itself here. */
  const TALK: Partial<Times> = { pause: 50, longPause: 50, quiet: 600_000, turn: 600_000 }

  /** The voice bar on the Assistant page, in a long conversation: "Research Northwind" asks. */
  async function talkToBar() {
    vi.useFakeTimers(CLOCK)
    setKeepListening(true)
    const mic = new FakeMic()
    const calls = mockApi({
      [API.options]: options(),
      [API.summary]: { to_confirm: 0, needs_look: 0, logged_today: 0 },
      [API.command]: () => Response.json(researchCommand()),
      [RESEARCH]: (call: Call) =>
        call.method === 'POST'
          ? Response.json(STARTED, { status: 201 })
          : Response.json(research()),
    })
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
    renderWithProviders(<VoiceBar env={mic.env()} makeTool={mic.tool} times={TALK} />, {
      queryClient,
      route: '/assistant',
    })
    const turn = async (words: string) => {
      act(() => {
        mic.say(words)
      })
      await wait(TALK.pause ?? 0)
    }
    const posts = () => calls.filter((call) => call.path === RESEARCH && call.method === 'POST')
    act(() => {
      openVoiceBar()
    })
    await waitFor(() => {
      expect(mic.tools[0]?.started).toBe(true)
    })
    await turn('Research Northwind')
    const found = await screen.findByRole('dialog', { name: QUESTION })
    // The conversation's mic is on: its pill shows, and the card opens none of its own.
    await waitFor(() => {
      expect(found.querySelector('[data-slot=listening-pill]')).not.toBeNull()
    })
    return { mic, posts, turn, found }
  }

  /** The voice bar's pill beside the card. */
  function pillIn(found: HTMLElement): HTMLElement | null {
    return found.querySelector<HTMLElement>('[data-slot=listening-pill]')
  }

  it('opens no mic of its own while the conversation listens; once it stops, it listens with its own', async () => {
    const { mic, posts, turn, found } = await talkToBar()
    expect(pillIn(found)).toHaveTextContent(SAY_YES)
    expect(found.querySelector('[data-slot=card-listen]')).toBeNull()
    expect(mic.tools).toHaveLength(1)
    // "That's all": the conversation stops, and the card's own listening takes over.
    await turn("That's all")
    await waitFor(() => {
      expect(found.querySelector('[data-slot=card-listen]')).toHaveTextContent(LISTENING_YES)
    })
    await waitFor(() => {
      expect(mic.tools[1]?.started).toBe(true)
    })
    expect(mic.tools[0]?.stopped || mic.tools[0]?.aborted).toBe(true)
    expect(mic.live()).toBe(1)
    act(() => {
      mic.say('Yes.')
    })
    expect(await within(found).findByRole('button', { name: 'Undo' })).toBeInTheDocument()
    expect(posts()).toHaveLength(0)
    await wait(HOLD_MS)
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
  })

  it('in touch mode, the pill beside the card names Start research to tap', async () => {
    asPhone()
    const { found } = await talkToBar()
    await waitFor(() => {
      expect(pillIn(found)).toHaveTextContent(SAY_YES_TOUCH)
    })
    expect(pillIn(found)).not.toHaveTextContent(SAY_YES)
  })

  it('"yes" said to the conversation waits 5 seconds with Undo too, and starts once they are over', async () => {
    const { posts, turn, found } = await talkToBar()
    await turn('Yes')
    const undo = await within(found).findByRole('button', { name: 'Undo' })
    await waitFor(() => {
      expect(undo).toHaveFocus()
    })
    // Said again while it waits: still one hold, and one run.
    await turn('Yes')
    expect(posts()).toHaveLength(0)
    await wait(HOLD_MS)
    await waitFor(() => {
      expect(posts()).toHaveLength(1)
    })
    await wait(HOLD_MS)
    expect(posts()).toHaveLength(1)
  })

  it('"cancel" said to the conversation in the 5 seconds closes the card, and nothing starts', async () => {
    const { posts, turn, found } = await talkToBar()
    await turn('Yes')
    expect(await within(found).findByRole('button', { name: 'Undo' })).toBeInTheDocument()
    await turn('cancel')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: QUESTION })).toBeNull()
    })
    await wait(HOLD_MS + 1000)
    expect(posts()).toHaveLength(0)
  })
})

// --- Where the command goes, with no card ---------------------------------------------------------

describe('the hand-over (choice 18)', () => {
  it('a lead card from the last 30 days opens at once, with no cost', () => {
    const calls = mockApi({})
    const go = vi.fn()
    const tell = vi.fn()
    const after = handOver(
      {
        kind: 'command',
        command: researchCommand(
          research({
            next: 'open_lead',
            question: null,
            lead: {
              lead_id: LEAD_ID,
              found_on: '2026-11-20',
              result: 'pass',
              tier: 'B',
              link: `/leads/${LEAD_ID}`,
            },
          }),
          { read_back: 'Northwind has a lead card from 20 Nov. Opening it.' },
        ),
        words: 'research Northwind',
        source: 'typed',
      },
      { go, tell },
    )
    expect(after).toEqual({ kind: 'close' })
    expect(go).toHaveBeenCalledWith(`/leads/${LEAD_ID}`)
    expect(tell).toHaveBeenCalledWith('Northwind has a lead card from 20 Nov. Opening it.')
    expect(calls).toHaveLength(0)
  })

  it('a HubSpot company that is not quiet opens its call prep; without call prep, its page', () => {
    const calls = mockApi({})
    const made = researchCommand(
      research({ company_key: '301', hubspot: 'in_hubspot', next: 'open_prep', question: null }),
      {
        read_back: 'Northwind Pty Ltd is in HubSpot. Opening its call prep.',
        company: { found: NORTHWIND, choices: [], from_page: false, heard: 'Northwind' },
      },
    )
    const heard = {
      kind: 'command',
      command: made,
      words: 'research Northwind',
      source: 'typed',
    } as const
    const go = vi.fn()
    const tell = vi.fn()
    void handOver(heard, { go, tell })
    expect(go).toHaveBeenLastCalledWith('/companies/301?prep=1')
    expect(tell).toHaveBeenLastCalledWith('Northwind Pty Ltd is in HubSpot. Opening its call prep.')
    void handOver(heard, { go, tell, canPrep: () => false })
    expect(go).toHaveBeenLastCalledWith('/companies/301')
    expect(tell).toHaveBeenLastCalledWith(
      "Northwind Pty Ltd is in HubSpot. Call prep isn't open to you, so its page opens.",
    )
    expect(calls).toHaveLength(0)
  })

  it('no name asks for one in the bar', () => {
    const after = handOver(
      {
        kind: 'command',
        command: researchCommand(
          research({ company: '', known: [], next: 'needs_name', question: null }),
          { read_back: 'Research which company? Say or type its name.' },
        ),
        words: 'research',
        source: 'typed',
      },
      { go: vi.fn() },
    )
    expect(after).toEqual({
      kind: 'show',
      line: 'Research which company? Say or type its name.',
      unsure: null,
      again: true,
    })
  })
})
