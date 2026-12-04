/**
 * The nudges that help people act (PLAN-V31 choice 31, T4-4), against the fake server: one number
 * lit, the furthest behind, and none when all are on track; each target as its number's anchor
 * ("3 of 8") with what is left ("5 to go"); "Target hit" with the On track mark, once; "2
 * follow-ups waiting" beside Do next's title; the money at risk as Deals gone quiet's main line;
 * the days to a first meeting under the funnel; and the reps by name, none in red. Made-up names
 * only.
 */
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { DashboardKpi, DashboardOut } from '@/api/types'
import { asLaptop } from '@/test/screen'
import { stopDrafts } from './draft-queue'
import {
  BD,
  BD_MODULE,
  CALL_TO_MEETING,
  CALLS_MADE,
  COUNTED_AT,
  FIRST_MEETINGS,
  FUNNEL,
  listOf,
  OVERVIEW,
  OVERVIEW_MODULE,
  QUIET_DEALS,
  REPS,
  SALES,
  SALES_MODULE,
  WAITING,
  WIN_RATE,
  WON_QUARTER,
} from './fixtures'
import { barsOf, kpisOf } from './map'
import { firstHits, periodOf, TARGETS_HIT_KEY } from './target-hit'
import { ADMIN, renderAt, shown } from './test-page'

afterEach(() => {
  stopDrafts()
  window.localStorage.clear()
})

const ALL = listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE])

/** A KPI card on the page, by its key. */
function card(key: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-slot=kpi-card][data-kpi=${key}]`)
  if (!found) throw new Error(`no ${key} card`)
  return found
}

/** The keys of the lit cards. */
function litCards(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[data-slot=kpi-card]')]
    .filter((one) => one.querySelector('[data-lit]'))
    .map((one) => one.dataset.kpi ?? '')
}

/** First meetings, 8 of 8: the target itself is reached. */
const HIT: DashboardKpi = {
  ...FIRST_MEETINGS,
  value: '8',
  value_text: '8',
  status: 'on_track',
  status_word: 'On track',
  amber: false,
  lit: false,
  to_go_line: null,
  target_hit: true,
}

/** Every number with a target on track: the server lights none. */
const BD_ON_TRACK: DashboardOut = {
  ...BD,
  kpis: [
    HIT,
    { ...CALLS_MADE, status: 'on_track', status_word: 'On track', lit: false },
    { ...CALL_TO_MEETING, status: 'on_track', status_word: 'On track', lit: false },
    { ...WAITING, value: '0', value_text: '0', status: 'on_track', status_word: 'On track' },
  ],
}

describe('one lit number', () => {
  it('lights the furthest behind in the accent, and that one only (BD: 3 of 8 first meetings)', async () => {
    renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    await shown(BD.question)
    expect(litCards()).toEqual(['first_meetings'])
    const value = card('first_meetings').querySelector('[data-lit]')
    expect(value).toHaveClass('text-accent-strong')
    // The others keep the ink.
    expect(card('calls_made').querySelector('p.text-title')).toHaveClass('text-foreground')
  })

  it('lights the win rate on Sales, 30% against 35%, ahead of the money won against its pace', async () => {
    renderAt('/reporting/sales', { me: ADMIN, list: ALL })
    await shown(SALES.question)
    expect(litCards()).toEqual(['win_rate'])
  })

  it('lights one across the Overview too', async () => {
    renderAt('/reporting/overview', { me: ADMIN, list: ALL })
    await shown(OVERVIEW.question)
    expect(litCards()).toEqual(['first_meetings'])
  })

  it('lights none when every number is on track', async () => {
    renderAt('/reporting/bd', { me: ADMIN, list: ALL, modules: { bd: BD_ON_TRACK } })
    await shown(BD.question)
    expect(litCards()).toEqual([])
  })

  it('lights one on one screen too', async () => {
    asLaptop()
    renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    await shown(BD.question)
    expect(card('first_meetings')).toHaveAttribute('data-compact')
    expect(litCards()).toEqual(['first_meetings'])
  })

  it('lets a second lit number go, keeping the first the server lit', () => {
    const cards = kpisOf([FIRST_MEETINGS, { ...CALLS_MADE, lit: true }, CALL_TO_MEETING])
    expect(cards.map((one) => one.lit)).toEqual([true, false, false])
    // A card with no target is never lit, whatever is sent.
    const [blank] = kpisOf([{ ...WIN_RATE, target: null, target_line: null }])
    expect(blank?.lit).toBe(false)
  })
})

describe('the target as the anchor, and what is left', () => {
  it('says "3 of 8" and "5 to go" on a count, and nothing to go on a rate or a count of problems', async () => {
    renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    await shown(BD.question)
    const meetings = card('first_meetings')
    expect(meetings.querySelector('p.text-title')).toHaveTextContent(/^3 of 8$/)
    expect(within(meetings).getByText('5 to go')).toBeInTheDocument()
    expect(meetings.querySelector('[data-slot=kpi-progress-done]')).toHaveStyle({
      width: '37.5%',
    })
    const calls = card('calls_made')
    expect(calls.querySelector('p.text-title')).toHaveTextContent(/^26 of 28$/)
    expect(within(calls).getByText('2 to go')).toBeInTheDocument()
    // A share doesn't add up toward its target, and a count that should stay at 0 has no anchor.
    for (const key of ['call_to_meeting', 'waiting']) {
      expect(card(key).querySelector('[data-slot=kpi-anchor]')).toBeNull()
      expect(card(key).querySelector('[data-slot=kpi-progress]')).toBeNull()
    }
  })

  it('says the money won against the quarter’s target, what is left, and today’s pace as a tick', async () => {
    renderAt('/reporting/sales', { me: ADMIN, list: ALL })
    await shown(SALES.question)
    const won = card('won_quarter')
    expect(won.querySelector('p.text-title')).toHaveTextContent(/^A\$900K of A\$1\.5M$/)
    expect(within(won).getByText('A$600K to go')).toBeInTheDocument()
    // Where we should be today: A$1.03M of A$1.5M.
    const pace = won.querySelector<HTMLElement>('[data-slot=kpi-progress-pace]')
    expect(pace?.style.left).toMatch(/^calc\(68\.4\d*% - 1px\)$/)
    // Just me has no target: no anchor, no bar.
    expect(card('pipeline_cover').querySelector('[data-slot=kpi-anchor]')).toBeNull()
  })

  it('keeps the anchor and what is left on one screen', async () => {
    asLaptop()
    renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    await shown(BD.question)
    const meetings = card('first_meetings')
    expect(meetings.querySelector('p.text-title')).toHaveTextContent(/^3 of 8$/)
    expect(within(meetings).getByText('5 to go')).toBeInTheDocument()
  })
})

describe('"Target hit"', () => {
  it('says it with the On track mark the first time, and no more on the next visit', async () => {
    const options = { me: ADMIN, list: ALL, modules: { bd: BD_ON_TRACK } }
    const first = renderAt('/reporting/bd', options)
    await shown(BD.question)
    const hit = card('first_meetings').querySelector('[data-slot=kpi-target-hit]')
    expect(hit).toHaveTextContent('Target hit')
    expect(hit?.querySelector('svg')).toHaveClass('text-pass')
    expect(card('first_meetings').querySelector('p.text-title')).toHaveTextContent(/^8 of 8$/)
    first.unmount()

    renderAt('/reporting/bd', options)
    await shown(BD.question)
    const again = card('first_meetings')
    expect(within(again).queryByText('Target hit')).toBeNull()
    // The bar stays, full, with no words.
    expect(again.querySelector('[data-slot=kpi-progress-done]')).toHaveStyle({ width: '100%' })
  })

  it('is said once across the Overview and the number’s own report', async () => {
    const first = renderAt('/reporting/overview', {
      me: ADMIN,
      list: ALL,
      modules: { overview: { ...OVERVIEW, kpis: [{ ...HIT, module: 'bd', why: null }] } },
    })
    await shown(OVERVIEW.question)
    expect(within(card('first_meetings')).getByText('Target hit')).toBeInTheDocument()
    first.unmount()

    renderAt('/reporting/bd', { me: ADMIN, list: ALL, modules: { bd: BD_ON_TRACK } })
    await shown(BD.question)
    expect(within(card('first_meetings')).queryByText('Target hit')).toBeNull()
  })

  it('is kept in the browser for each whose numbers and each number', async () => {
    renderAt('/reporting/bd', { me: ADMIN, list: ALL, modules: { bd: BD_ON_TRACK } })
    await shown(BD.question)
    expect(JSON.parse(window.localStorage.getItem(TARGETS_HIT_KEY) ?? '{}')).toEqual({
      'team:first_meetings': 'Last 30 days',
    })
  })

  it('says a rolling number’s next hit after it drops, and a quarter’s in the next quarter', () => {
    const first = firstHits([HIT], 'team', COUNTED_AT, {})
    expect([...first.first]).toEqual(['first_meetings'])
    // Still hit the next morning: nothing more.
    const next = firstHits([HIT], 'team', COUNTED_AT, first.said)
    expect([...next.first]).toEqual([])
    // Just me is its own number.
    expect([...firstHits([HIT], 'me', COUNTED_AT, next.said).first]).toEqual(['first_meetings'])
    // It drops under its target, then reaches it again: a new small win.
    const dropped = firstHits([FIRST_MEETINGS], 'team', COUNTED_AT, next.said)
    expect(dropped.said).toEqual({})
    expect([...firstHits([HIT], 'team', COUNTED_AT, dropped.said).first]).toEqual([
      'first_meetings',
    ])
    // The money won, hit last quarter: said again this quarter.
    const won = { ...WON_QUARTER, target_hit: true }
    expect([
      ...firstHits([won], 'team', COUNTED_AT, { 'team:won_quarter': '2026 Q3' }).first,
    ]).toEqual(['won_quarter'])
    expect([
      ...firstHits([won], 'team', COUNTED_AT, { 'team:won_quarter': '2026 Q4' }).first,
    ]).toEqual([])
  })

  it('dates a quarter on Melbourne’s calendar', () => {
    expect(periodOf(WON_QUARTER, COUNTED_AT)).toBe('2026 Q4')
    // 1 am on 1 Oct in Melbourne, still 30 Sep in UTC.
    expect(periodOf(WON_QUARTER, '2026-09-30T15:00:00Z')).toBe('2026 Q4')
    expect(periodOf(WON_QUARTER, '2026-09-30T13:00:00Z')).toBe('2026 Q3')
    expect(periodOf(FIRST_MEETINGS, COUNTED_AT)).toBe('Last 30 days')
  })
})

describe('open loops and the money at risk', () => {
  it('says the follow-ups waiting beside Do next’s title, in both layouts', async () => {
    const first = renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    await shown(BD.question)
    // The card keeps its name; its heading says both.
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Do next, 2 follow-ups waiting',
    )
    first.unmount()

    asLaptop()
    renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    await shown(BD.question)
    const glance = screen.getByRole('region', { name: 'Do next' })
    expect(within(glance).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Do next, 2 follow-ups waiting',
    )
  })

  it('says nothing when none are waiting, nor on Sales', async () => {
    const first = renderAt('/reporting/bd', { me: ADMIN, list: ALL, modules: { bd: BD_ON_TRACK } })
    await shown(BD.question)
    expect(
      within(screen.getByRole('region', { name: 'Do next' })).getByRole('heading', { level: 2 }),
    ).toHaveTextContent(/^Do next$/)
    first.unmount()

    renderAt('/reporting/sales', { me: ADMIN, list: ALL })
    await shown(SALES.question)
    expect(
      within(screen.getByRole('region', { name: 'Do next' })).getByRole('heading', { level: 2 }),
    ).toHaveTextContent(/^Do next$/)
  })

  it('makes the money at risk the main line of Deals gone quiet, its count kept', async () => {
    const first = renderAt('/reporting/sales', { me: ADMIN, list: ALL })
    await shown(SALES.question)
    const quiet = card('quiet_deals')
    expect(quiet.querySelector('p.text-title')).toHaveTextContent(/^1$/)
    expect(quiet.querySelector('[data-slot=kpi-risk]')).toHaveTextContent(
      'A$1.05M at risk in 2 quiet or overdue deals',
    )
    expect(quiet.querySelector('[data-slot=kpi-risk]')).toHaveClass('font-semibold')
    // No other card has one.
    expect(document.querySelectorAll('[data-slot=kpi-risk]')).toHaveLength(1)
    first.unmount()

    // On one screen it takes the meaning's line; a screen reader still hears the meaning.
    asLaptop()
    renderAt('/reporting/sales', { me: ADMIN, list: ALL })
    await shown(SALES.question)
    const compact = card('quiet_deals')
    expect(compact.querySelector('[data-slot=kpi-risk]')).toHaveTextContent(
      'A$1.05M at risk in 2 quiet or overdue deals',
    )
    expect(compact.querySelector('.sr-only')).toHaveTextContent(QUIET_DEALS.meaning)
  })

  it('has no line of risk when the server sends none (its setting is off)', async () => {
    renderAt('/reporting/sales', {
      me: ADMIN,
      list: ALL,
      modules: {
        sales: {
          ...SALES,
          kpis: SALES.kpis.map((kpi) => ({ ...kpi, risk_line: null, risk_value: null })),
        },
      },
    })
    await shown(SALES.question)
    expect(document.querySelector('[data-slot=kpi-risk]')).toBeNull()
  })
})

describe('the days to a first meeting', () => {
  it('is one line under the funnel, and whole on hover on one screen', async () => {
    const note = FUNNEL.note ?? ''
    const first = renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    await shown(BD.question)
    const funnel = screen.getByRole('region', { name: FUNNEL.title })
    expect(within(funnel).getByText(note)).toHaveAttribute('data-slot', 'funnel-note')
    first.unmount()

    asLaptop()
    renderAt('/reporting/bd', { me: ADMIN, list: ALL })
    await shown(BD.question)
    const line = within(screen.getByRole('group', { name: FUNNEL.title })).getByText(note)
    expect(line).toHaveClass('truncate')
    expect(line).toHaveAttribute('title', note)
  })

  it('is left out when the server sends none', async () => {
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: ALL,
      modules: { bd: { ...BD, charts: [{ ...FUNNEL, note: null }, REPS] } },
    })
    await shown(BD.question)
    expect(document.querySelector('[data-slot=funnel-note]')).toBeNull()
  })
})

describe('the reps', () => {
  /** The reps as an older server might send them: ranked, most first, and one in lower case. */
  const RANKED = {
    ...REPS,
    bars: [
      { ...REPS.bars[1], key: '7003', label: 'alex Sample', value: '4', value_text: '4' },
      ...REPS.bars.slice().reverse(),
    ].filter((bar): bar is NonNullable<typeof bar> => bar !== undefined),
  } as typeof REPS

  it('are ordered by name, never ranked', () => {
    expect(barsOf(RANKED).map((bar) => bar.label)).toEqual([
      'alex Sample',
      'Jo Sample',
      'Sam Sample',
    ])
  })

  it('are drawn by name, with your own bar lit and no rep in red', async () => {
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: ALL,
      modules: { bd: { ...BD, charts: [FUNNEL, RANKED] } },
    })
    await shown(BD.question)
    const chart = screen.getByRole('region', { name: REPS.title })
    expect(
      within(chart)
        .getAllByRole('button')
        .map((bar) => bar.getAttribute('aria-label')?.split(':')[0]),
    ).toEqual(['alex Sample', 'Jo Sample', 'Sam Sample'])
    // Each rep is behind their target, and none is drawn in a state's colour (a class that only
    // applies in a state, like a button's `aria-invalid:`, is left aside): your own in the accent.
    const colours = [...chart.querySelectorAll('*')]
      .flatMap((one) => (one.getAttribute('class') ?? '').split(/\s+/))
      .filter((name) => !name.includes(':'))
    expect(colours.filter((name) => /(destructive|review|fail|red)\b/.test(name))).toEqual([])
    const lit = [...chart.querySelectorAll('[data-slot=bar-rows] > li')].filter((row) =>
      row.querySelector('.bg-chart-1'),
    )
    expect(lit.map((row) => row.querySelector('button')?.getAttribute('aria-label'))).toEqual([
      expect.stringMatching(/^Jo Sample: 2\./),
    ])
  })
})
