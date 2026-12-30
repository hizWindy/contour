/**
 * First calls on Today (PLAN-V35 T5-3, choice 34) against a fake server, at a laptop's width
 * (1440px) and a phone's (390px): no tile and the same bento with none, the tile's place, each
 * call's words, AI's words marked the house way, the server's note when our own rules wrote the
 * lines, Prep a call by the Call prep tick, Log a call, and the keys. Made-up names only: Sample
 * Logistics Pty Ltd, Vitera Pty Ltd, Northwind Pty Ltd, Jo Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions, Today } from '@/api/types'
import { PICKS, picksPage } from '@/apps/research/test-accounts'
import { signedInAs } from '@/apps/research/test-reports'
import type { Feature } from '@/auth/can'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { closeCard } from '../card/store'
import { lineOf } from '../needs-you-lines'
import { showOnScreen } from '../voice/on-screen'
import { closeVoiceBar } from '../voice/store'
import {
  bentoDay,
  codeFirstCall,
  firstCall,
  firstCalls,
  NORTHWIND,
  SAMPLE,
  TEST_DAY,
  TEST_NOW,
  today,
  VITERA,
} from './fixtures'
import TodayPage from './index'
import {
  companyOf,
  firstCallRows,
  firstCallsOf,
  nextUpList,
  nextUpOf,
  rowsOf,
  type TodayRow,
} from './rows'

const TODAY = '/api/v1/companies/assistant/today'
const OPTIONS = '/api/v1/companies/call-notes/options'

function options(): CallNoteOptions {
  return {
    enabled: true,
    ai_enabled: true,
    sending_ready: true,
    waiting_for: null,
    outcomes: ['Connected'],
    fields: [],
    soft_seconds: 180,
    max_chars: 6000,
    voice_tool: 'browser_service',
  }
}

const EVERY: Feature[] = [
  'companies.companies',
  'companies.call_logs',
  'companies.call_prep',
  'companies.meetings',
  'companies.research',
  'companies.deals',
]

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

function openToday(day: Today, signIn: SignIn = signedInAs('staff', EVERY)) {
  mockApi({ [TODAY]: day, [OPTIONS]: options(), [PICKS]: picksPage() })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return renderWithProviders(
    <>
      <TodayPage />
      <Where />
    </>,
    { queryClient, route: '/assistant' },
  )
}

/** The tiles on screen, in the page's order. */
function tilesInOrder(): string[] {
  return [...document.querySelectorAll('[data-slot="today-tile"]')].map(
    (one) => one.getAttribute('data-tile') ?? '',
  )
}

/** Each tile's place in the bento: the classes of the grid's own children. */
function places(): string[] {
  const grid = document.querySelector('[data-slot="today-tiles"]')
  return [...(grid?.children ?? [])].map((one) => one.getAttribute('class') ?? '')
}

function tileOf(name: string): HTMLElement {
  return document.querySelector(`[data-slot="today-tile"][data-tile="${name}"]`) as HTMLElement
}

async function firstCallsTile() {
  return within(await screen.findByRole('region', { name: 'First calls' }))
}

function rowOf(company: { key: string }): HTMLElement {
  return document.querySelector(`article[data-row="first-call:${company.key}"]`) as HTMLElement
}

function active(): string | null {
  return document.activeElement?.getAttribute('data-row') ?? null
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  showOnScreen(null)
  act(() => {
    closeVoiceBar()
    closeCard()
  })
})

describe('the rules', () => {
  it('has no first calls when the server sends none, an empty list, or another day’s', () => {
    expect(firstCallsOf({}, TEST_DAY)).toBeNull()
    expect(firstCallsOf({ first_calls: null }, TEST_DAY)).toBeNull()
    expect(firstCallsOf({ first_calls: firstCalls({ picks: [] }) }, TEST_DAY)).toBeNull()
    // A page left open past midnight never shows yesterday's list.
    expect(firstCallsOf({ first_calls: firstCalls({ day: '2026-11-18' }) }, TEST_DAY)).toBeNull()
    expect(firstCallRows({ first_calls: firstCalls({ day: '2026-11-18' }) }, TEST_DAY)).toEqual([])
    expect(firstCallsOf({ first_calls: firstCalls() }, TEST_DAY)?.picks).toHaveLength(3)
  })

  it('makes a row of each call, the best first, each company once', () => {
    const calls = firstCalls({
      picks: [firstCall(), firstCall({ why_now: 'The same company again.' }), codeFirstCall()],
    })
    const rows = firstCallRows({ first_calls: calls }, TEST_DAY)
    expect(rows.map((row) => [row.id, row.place])).toEqual([
      ['first-call:201', 1],
      ['first-call:301', 2],
    ])
    expect(rows[0]?.call.why_now).toMatch(/^The fit-out quote/)
    expect(companyOf(rows[0])).toEqual(SAMPLE)
  })

  it.each([
    ['a laptop', false],
    ['a phone', true],
  ])('puts their rows after the other tiles’ and before Worth a call’s, on %s', (_name, phone) => {
    const day = bentoDay({ first_calls: firstCalls() })
    const { next, then } = nextUpOf(nextUpList(day, { now: TEST_NOW }))
    const ids = rowsOf(day, { next, then, tomorrowOpen: false, phone, day: TEST_DAY }).map(
      (row) => row.id,
    )
    const first = ids.indexOf('first-call:201')
    expect(ids.slice(first, first + 3)).toEqual([
      'first-call:201',
      'first-call:202',
      'first-call:301',
    ])
    // Worth a call's rows, the big move at Northwind here, come after.
    expect(ids.slice(first + 3).every((id) => /^(move|pick):/.test(id))).toBe(true)
    expect(ids.slice(0, first).some((id) => /^(move|pick):/.test(id))).toBe(false)
  })

  it('never puts a first call in Next up’s list, or in Home’s lines', () => {
    const day = today({ first_calls: firstCalls() })
    const kinds = nextUpList(day, { now: TEST_NOW }).map((item) => item.row.kind as string)
    expect(kinds).not.toContain('first_call')
    const [row] = firstCallRows(day, TEST_DAY)
    expect(lineOf(row as TodayRow, TEST_DAY, true, TEST_NOW)).toBeNull()
  })
})

describe('with no first calls', () => {
  it.each([
    ['none sent', undefined],
    ['null', null],
    ['an empty list', firstCalls({ picks: [] })],
    ['another day’s', firstCalls({ day: '2026-11-18' })],
  ])('draws no tile at all (%s), and the bento keeps its shape', async (_name, sent) => {
    asLaptop()
    const plain = openToday(bentoDay())
    await screen.findByRole('region', { name: 'Worth a call this month' })
    const before = { tiles: tilesInOrder(), places: places() }
    plain.unmount()

    openToday(bentoDay(sent === undefined ? {} : { first_calls: sent }))
    await screen.findByRole('region', { name: 'Worth a call this month' })
    expect(screen.queryByRole('region', { name: 'First calls' })).toBeNull()
    expect(tilesInOrder()).toEqual(before.tiles)
    expect(tilesInOrder()).not.toContain('first-calls')
    expect(places()).toEqual(before.places)
    // Worth a call takes the whole row under the small tiles, as it did (My week is the strip at
    // the top since 20 Dec 2026, so two small tiles fill their row).
    expect(tileOf('worth')).toHaveClass('@4xl/today:col-span-6')
  })
})

describe('the tile', () => {
  it('sits after the small tiles and before Worth a call, which takes the next row', async () => {
    asLaptop()
    openToday(bentoDay({ first_calls: firstCalls() }))
    await firstCallsTile()
    await screen.findByRole('region', { name: 'Worth a call this month' })
    const tiles = tilesInOrder()
    expect(tiles.slice(-2)).toEqual(['first-calls', 'worth'])
    expect(tiles).toHaveLength(7)
    // The two small tiles fill their row, so First calls takes the next one whole.
    expect(tileOf('first-calls')).toHaveClass('@4xl/today:col-span-6')
    expect(tileOf('worth')).toHaveClass('@4xl/today:col-span-6')
    expect(tileOf('first-calls')).toHaveClass('@container')
  })

  it('takes the whole row when Worth a call isn’t there and the small tiles fill theirs', async () => {
    asLaptop()
    openToday(
      today({ first_calls: firstCalls() }),
      signedInAs('staff', ['companies.companies', 'companies.call_logs', 'companies.call_prep']),
    )
    await firstCallsTile()
    expect(tilesInOrder().at(-1)).toBe('first-calls')
    expect(tileOf('first-calls')).toHaveClass('@4xl/today:col-span-6')
  })

  it('shows on a phone too, after Your day and before Worth a call', async () => {
    asPhone()
    openToday(bentoDay({ first_calls: firstCalls() }))
    const tile = await firstCallsTile()
    await screen.findByRole('region', { name: 'Worth a call this month' })
    const tiles = tilesInOrder()
    expect(tiles.slice(-3)).toEqual(['your-day', 'first-calls', 'worth'])
    expect(tile.getByText('Sample Logistics Pty Ltd')).toBeVisible()
    expect(tile.getByRole('link', { name: /^Prep a call: Sample Logistics/ })).toBeVisible()
  })

  it('says each call: its place, the company, where it is from, why now and the first line', async () => {
    asLaptop()
    openToday(today({ first_calls: firstCalls() }))
    const tile = await firstCallsTile()
    const items = tile.getAllByRole('listitem').filter((one) => one.querySelector('article'))
    expect(items).toHaveLength(3)

    const sample = within(rowOf(SAMPLE))
    expect(rowOf(SAMPLE)).toHaveAccessibleName(/^1\.\s?Sample Logistics Pty Ltd$/)
    expect(sample.getByText('Late task')).toBeVisible()
    expect(sample.getByText('Deal')).toBeVisible()
    expect(
      sample.getByText('The fit-out quote has waited since 2 Nov, and their lease ends in March.'),
    ).toBeVisible()
    expect(sample.getByText("Today's first line")).toBeVisible()
    expect(
      sample.getByText('“Jo, I said I would come back on the fit-out quote, and I have it here.”'),
    ).toBeVisible()
    // Code's own reasons sit under AI's words, so they can be checked.
    const found = sample.getByRole('list', { name: 'What Contour found' })
    expect(
      within(found)
        .getAllByRole('listitem')
        .map((one) => one.textContent),
    ).toEqual(['A task is late: it was due 2 Nov.', 'A deal needs a nudge: no step in 21 days.'])

    expect(rowOf(VITERA)).toHaveAccessibleName(/^2\.\s?Vitera Pty Ltd$/)
    expect(rowOf(NORTHWIND)).toHaveAccessibleName(/^3\.\s?Northwind Pty Ltd$/)
    expect(tile.getByText('Picked today at 6:50 am.')).toBeVisible()
  })

  it('marks AI’s words the house way, and only on the calls AI wrote', async () => {
    asLaptop()
    openToday(today({ first_calls: firstCalls() }))
    const tile = await firstCallsTile()
    expect(within(rowOf(SAMPLE)).getByText('Written by AI')).toBeVisible()
    expect(within(rowOf(VITERA)).getByText('Written by AI')).toBeVisible()
    expect(within(rowOf(NORTHWIND)).queryByText('Written by AI')).toBeNull()
    expect(tile.getByText('Written by AI. Check it before you use it.')).toBeVisible()
  })

  it('shows the server’s note when our own rules wrote the lines: no AI mark, no first line', async () => {
    asLaptop()
    const note = 'AI is off, so these were picked by our own rules.'
    openToday(
      today({
        first_calls: firstCalls({
          ai_written: false,
          note,
          picks: [codeFirstCall(), codeFirstCall({ company: SAMPLE, kinds: ['late_task'] })],
        }),
      }),
    )
    const tile = await firstCallsTile()
    expect(tile.getByText(note)).toBeVisible()
    expect(tile.queryByText(/Written by AI/)).toBeNull()
    expect(tile.queryByText(/first line/i)).toBeNull()
    const northwind = within(rowOf(NORTHWIND))
    expect(
      northwind.getByText(
        'Worth a call this month: a new lease was signed. A new lead was sent to HubSpot.',
      ),
    ).toBeVisible()
    // Why now already says code's reasons: they aren't said twice.
    expect(northwind.queryByRole('list', { name: 'What Contour found' })).toBeNull()
    expect(northwind.getByText('Worth a call')).toBeVisible()
    expect(northwind.getByText('New lead')).toBeVisible()
  })

  it('shows no note when there is none', async () => {
    asLaptop()
    openToday(today({ first_calls: firstCalls() }))
    await firstCallsTile()
    expect(document.querySelector('[data-slot="first-calls-note"]')).toBeNull()
    expect(document.querySelector('[data-slot="first-calls-tasks-note"]')).toBeNull()
  })

  it('says in one plain line when HubSpot was too slow for the late tasks', async () => {
    asLaptop()
    const tasksNote = "Late tasks couldn't be read from HubSpot, so they aren't in this list."
    openToday(today({ first_calls: firstCalls({ tasks_note: tasksNote }) }))
    const tile = await firstCallsTile()
    expect(tile.getByText(tasksNote)).toBeVisible()
    // Words only: the calls are still there, and nothing looks like an error.
    expect(rowOf(SAMPLE)).toBeVisible()
    expect(document.querySelector('[data-slot="first-calls-tasks-note"] [role=alert]')).toBeNull()
    // It sits beside the server's other line, when both are there.
    expect(document.querySelector('[data-slot="first-calls-note"]')).toBeNull()
  })

  it('adds no Navy button and no status colour to the page', async () => {
    asLaptop()
    openToday(today({ first_calls: firstCalls() }))
    await firstCallsTile()
    const tile = tileOf('first-calls')
    expect(tile.querySelectorAll('[data-variant="default"]')).toHaveLength(0)
    const coloured = [...tile.querySelectorAll('[class]')].filter((one) =>
      (one.getAttribute('class') ?? '')
        .split(/\s+/)
        .some((token) =>
          /^(text|bg|border)-(pass|review|watch|destructive|accent)(-|$)/.test(token),
        ),
    )
    expect(coloured).toEqual([])
  })
})

describe('each call’s buttons', () => {
  it('Prep a call opens the company’s call prep', async () => {
    asLaptop()
    const user = userEvent.setup()
    openToday(today({ first_calls: firstCalls() }))
    const tile = await firstCallsTile()
    const prep = tile.getByRole('link', { name: 'Prep a call: Sample Logistics Pty Ltd' })
    expect(prep).toHaveAttribute('href', '/companies/201?prep=1')
    expect(tile.getByRole('link', { name: 'Prep a call: Northwind Pty Ltd' })).toHaveAttribute(
      'href',
      '/companies/301?prep=1',
    )
    await user.click(prep)
    expect(screen.getByTestId('where')).toHaveTextContent('/companies/201?prep=1')
  })

  it('without the Call prep tick, Open goes to the company’s page', async () => {
    asLaptop()
    openToday(
      today({ first_calls: firstCalls() }),
      signedInAs('staff', ['companies.companies', 'companies.call_logs']),
    )
    const tile = await firstCallsTile()
    expect(tile.queryByRole('link', { name: /^Prep a call/ })).toBeNull()
    expect(tile.getByRole('link', { name: 'Open: Sample Logistics Pty Ltd' })).toHaveAttribute(
      'href',
      '/companies/201',
    )
  })

  it('a Viewer, who can’t prep a call, gets Open, and no Log a call', async () => {
    asLaptop()
    openToday(today({ first_calls: firstCalls() }), signedInAs('viewer', EVERY))
    const tile = await firstCallsTile()
    expect(tile.queryByRole('link', { name: /^Prep a call/ })).toBeNull()
    expect(tile.getByRole('link', { name: 'Open: Sample Logistics Pty Ltd' })).toBeVisible()
    expect(tile.queryByRole('button', { name: /^Log a call/ })).toBeNull()
  })

  it('without the Companies tick, a call has its words and no link', async () => {
    asLaptop()
    openToday(today({ first_calls: firstCalls() }), signedInAs('staff', ['companies.call_logs']))
    const tile = await firstCallsTile()
    expect(tile.getByText('Sample Logistics Pty Ltd')).toBeVisible()
    expect(tile.queryByRole('link')).toBeNull()
  })

  it('Log a call is there once call notes are on, named by its company', async () => {
    asLaptop()
    openToday(today({ first_calls: firstCalls() }))
    const tile = await firstCallsTile()
    expect(
      await tile.findByRole('button', { name: /^Log a call: Sample Logistics Pty Ltd/ }),
    ).toBeVisible()
    expect(tile.getAllByRole('button', { name: /^Log a call/ })).toHaveLength(3)
  })
})

describe('the keys', () => {
  it('J and K move through the calls, and Enter opens the call’s prep', async () => {
    asLaptop()
    const user = userEvent.setup()
    openToday(
      today({
        parts: ['calls'],
        tasks: [],
        meetings: [],
        calls: { to_confirm: 0, needs_look: 0 },
        deals: [],
        first_calls: firstCalls(),
      }),
    )
    await firstCallsTile()
    // Next up's item first (the first company worth a call), then the calls.
    await user.keyboard('j')
    await waitFor(() => {
      expect(active()).toBe('next-up')
    })
    await user.keyboard('j')
    expect(active()).toBe('first-call:201')
    expect(rowOf(SAMPLE)).toHaveAttribute('aria-current', 'true')
    await user.keyboard('j')
    expect(active()).toBe('first-call:202')
    await user.keyboard('k')
    expect(active()).toBe('first-call:201')
    await user.keyboard('j')
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(screen.getByTestId('where')).toHaveTextContent('/companies/202?prep=1')
    })
  })
})
