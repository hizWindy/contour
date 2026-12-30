/**
 * The Growth part (PLAN-V30 T1-1, choice 10): a company with growth numbers, one without, and one
 * whose read failed, in the full part (the lead card and the company page) and the short one (call
 * prep), plus the words, the line's scale and its keyboard. Made-up names and numbers only, like
 * the e2e fake backend's Sample Scaling Pty Ltd.
 */
import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GrowthFacts, GrowthSummary, MonthCount } from '@/api/types'
import { renderWithProviders } from '@/test/render'
import { GrowthBrief, GrowthPart } from './growth-part'
import {
  GROWTH_FAILED,
  GROWTH_NONE,
  GROWTH_NONE_SHORT,
  HEADCOUNT_NOTE,
  MIN_SPAN_SHARE,
  growthBrief,
  growthFigures,
  growthOfLead,
  growthOfPart,
  growthWords,
  jobsWords,
  lineDomain,
  lineLayout,
  linePoints,
  monthLabel,
  monthTable,
  nearestPoint,
  readDay,
  type GrowthView,
} from './growth-words'

/** `counts` one a month, oldest first, ending in the month `newest` ("2026-11"). */
function months(newest: string, counts: readonly number[]): MonthCount[] {
  const [year, month] = newest.split('-').map(Number) as [number, number]
  const end = year * 12 + month - 1
  return counts.map((count, index) => {
    const at = end - (counts.length - 1 - index)
    const y = Math.floor(at / 12)
    const m = (at % 12) + 1
    return { month: `${String(y)}-${String(m).padStart(2, '0')}-01`, count }
  })
}

/** Like the fake backend's Sample Scaling: 36 months from 182 to 270, Australia 235, 16 job ads. */
const LINE = months(
  '2026-11',
  Array.from({ length: 36 }, (_, index) => 270 - Math.round((35 - index) * 2.5)),
)

function numbers(changes: Partial<GrowthSummary> = {}): GrowthSummary {
  return {
    source: 'core_signal',
    source_name: 'Core Signal',
    read_at: '2026-11-27T01:00:00Z',
    read_on: '2026-11-27',
    headcount_now: 270,
    headcount_12m_ago: 240,
    headcount_change_12m: 12.5,
    headcount_au: 235,
    au_scope: 'australia',
    headcount_line: LINE,
    open_jobs: 16,
    open_jobs_trend: 'up',
    open_jobs_line: months('2026-11', [8, 9, 11, 12, 14, 16]),
    words: '270 staff, up 12% in 12 months (Core Signal, 27 Nov)',
    ...changes,
  }
}

const SCALING: GrowthView = { state: 'numbers', numbers: numbers() }
const STEADY: GrowthView = { state: 'none' }
const UNREAD: GrowthView = {
  state: 'failed',
  problem: "Core Signal took too long. It didn't answer in time.",
}
/** Why a HubSpot company has no numbers, in the backend's words: it waits for Levi's OK. */
const HELD_WHY =
  "The company is in HubSpot, so its numbers were not read. HubSpot companies go to Core Signal only after Levi's OK."
/** So it has none, on purpose: a calm none with its reason, not a failed read. */
const HELD: GrowthView = { state: 'none', problem: HELD_WHY }

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the Growth part, in words', () => {
  it('reads the company page and call prep: numbers, none, failed, or nothing sent', () => {
    expect(growthOfPart({ state: 'numbers', numbers: numbers(), problem: null })).toEqual(SCALING)
    expect(growthOfPart({ state: 'none', numbers: null, problem: null })).toEqual(STEADY)
    expect(growthOfPart({ state: 'failed', numbers: null, problem: UNREAD.problem })).toEqual(
      UNREAD,
    )
    // A failed read always says why; if it ever didn't, the part still does.
    expect(growthOfPart({ state: 'failed', numbers: null, problem: null })).toEqual({
      state: 'failed',
      problem: 'The last try to read them failed.',
    })
    expect(growthOfPart(undefined)).toBeNull()
  })

  it('keeps why there are none, when the backend says, like a hold until Levi’s OK', () => {
    expect(growthOfPart({ state: 'none', numbers: null, problem: HELD_WHY })).toEqual(HELD)
    expect(growthOfPart({ state: 'none', numbers: null, problem: `  ${HELD_WHY} ` })).toEqual(HELD)
    // A blank reason is no reason: none, as before.
    expect(growthOfPart({ state: 'none', numbers: null, problem: '  ' })).toEqual(STEADY)
  })

  it('reads the lead card: its numbers, why a read gave none, or none', () => {
    const card: GrowthFacts = {
      ...numbers(),
      added_sign: 'fast_growth',
      company: 'Sample Scaling Pty Ltd',
      url: 'https://coresignal.com/',
      website: 'samplescaling.example.com',
    }
    expect(growthOfLead({ growth: card, growth_problem: null })).toEqual({
      state: 'numbers',
      numbers: card,
    })
    expect(growthOfLead({ growth: null, growth_problem: UNREAD.problem })).toEqual(UNREAD)
    expect(growthOfLead({ growth: null, growth_problem: null })).toEqual(STEADY)
    // A card with neither field was made by hand, before PLAN-V30: no part.
    expect(growthOfLead({})).toBeNull()
  })

  it('reads the lead card by its state, as the company page: a hold for Levi’s OK is a calm none', () => {
    expect(growthOfLead({ growth: null, growth_problem: HELD_WHY, growth_state: 'none' })).toEqual(
      HELD,
    )
    expect(
      growthOfLead({ growth: null, growth_problem: UNREAD.problem, growth_state: 'failed' }),
    ).toEqual(UNREAD)
    expect(growthOfLead({ growth: null, growth_problem: null, growth_state: 'none' })).toEqual(
      STEADY,
    )
    // A failed read always says why; if it ever didn't, the part still does.
    expect(growthOfLead({ growth: null, growth_problem: null, growth_state: 'failed' })).toEqual({
      state: 'failed',
      problem: 'The last try to read them failed.',
    })
  })

  it("uses the backend's line, and makes the same one for a card made before it had one", () => {
    expect(growthWords(numbers())).toBe('270 staff, up 12% in 12 months (Core Signal, 27 Nov)')
    const old = numbers({ words: null, read_on: null, read_at: '2026-12-02T20:00:00Z' })
    // 7 am on 3 Dec in Melbourne.
    expect(readDay(old)).toBe('3 Dec')
    expect(growthWords(old)).toBe('270 staff, up 13% in 12 months (Core Signal, 3 Dec)')
    expect(growthWords(numbers({ words: null, headcount_change_12m: -4.2 }))).toBe(
      '270 staff, down 4% in 12 months (Core Signal, 27 Nov)',
    )
    expect(growthWords(numbers({ words: null, headcount_change_12m: 0.2 }))).toBe(
      '270 staff, no change in 12 months (Core Signal, 27 Nov)',
    )
    expect(growthWords(numbers({ words: null, headcount_now: null }))).toBe(
      'No headcount (Core Signal, 27 Nov)',
    )
  })

  it('lists the headcount 12 months ago, in Australia and the job ads with their trend', () => {
    expect(growthFigures(numbers())).toEqual([
      { label: '12 months ago', value: '240 staff' },
      { label: 'In Australia', value: '235 staff' },
      { label: 'Job ads open', value: '16, up on 3 months ago' },
    ])
    expect(
      growthFigures(
        numbers({
          headcount_12m_ago: null,
          au_scope: 'australia_new_zealand',
          open_jobs_trend: 'flat',
        }),
      ),
    ).toEqual([
      { label: 'In Australia and New Zealand', value: '235 staff' },
      { label: 'Job ads open', value: '16, the same as 3 months ago' },
    ])
    expect(jobsWords(numbers({ open_jobs: 3, open_jobs_trend: 'down' }))).toBe(
      '3, down on 3 months ago',
    )
    expect(jobsWords(numbers({ open_jobs_trend: null }))).toBe('16')
    expect(
      growthFigures(numbers({ headcount_12m_ago: null, headcount_au: null, open_jobs: null })),
    ).toEqual([])
  })

  it("puts Australia's headcount against 12 months before when the card has both (PLAN-V30 T2-4)", () => {
    const australia = (now: number, before: number | null | undefined): string | undefined =>
      growthFigures({ ...numbers({ headcount_au: now }), headcount_au_12m_ago: before }).find(
        (figure) => figure.label === 'In Australia',
      )?.value
    expect(australia(235, 190)).toBe('235 staff, up from 190 in 12 months')
    expect(australia(180, 205)).toBe('180 staff, down from 205 in 12 months')
    expect(australia(190, 190)).toBe('190 staff, the same as 12 months ago')
    expect(australia(235, null)).toBe('235 staff')
    expect(australia(235, undefined)).toBe('235 staff')
    expect(growthBrief({ ...numbers(), headcount_au_12m_ago: 190 })).toBe(
      '240 staff 12 months ago · 235 staff in Australia, up from 190 in 12 months · 16 job ads open, up on 3 months ago',
    )
  })

  it("says call prep's short line in one go", () => {
    expect(growthBrief(numbers())).toBe(
      '240 staff 12 months ago · 235 staff in Australia · 16 job ads open, up on 3 months ago',
    )
    expect(growthBrief(numbers({ open_jobs: 1, open_jobs_trend: null, headcount_au: null }))).toBe(
      '240 staff 12 months ago · 1 job ad open',
    )
  })
})

describe("the headcount line's scale", () => {
  it('fills the height with a big change, but draws a wobble as a wobble', () => {
    expect(lineDomain([182, 270])).toEqual([182, 270])
    const [low, high] = lineDomain([200, 204])
    // At least 30% of the biggest count, so 4 people are about 7% of the height, not all of it.
    expect(high - low).toBeCloseTo(204 * MIN_SPAN_SHARE)
    expect(4 / (high - low)).toBeLessThan(0.07)
    // It never reaches below 0 staff.
    expect(lineDomain([0, 3])[0]).toBe(0)
    expect(lineDomain([5, 5])[1]).toBeGreaterThan(5)
  })

  it('keeps months in order, once each, and spaces them by how far apart they are', () => {
    const points = linePoints([
      { month: '2026-03-01', count: 30 },
      { month: '2026-01-01', count: 10 },
      { month: '2026-01-01', count: 99 },
      { month: 'not a month', count: 5 },
    ])
    expect(points).toEqual([
      { month: '2026-01-01', count: 10 },
      { month: '2026-03-01', count: 30 },
    ])
    const layout = lineLayout([...points, { month: '2026-04-01', count: 40 }])
    expect(layout.map((point) => Math.round(point.x))).toEqual([0, 67, 100])
    expect(layout[0]?.y).toBe(100)
    expect(layout[2]?.y).toBe(0)
    expect(nearestPoint(layout, 0.6)).toBe(1)
    expect(lineLayout(points.slice(0, 1))).toEqual([])
  })

  it('lays the months out as a row a month and a column a year', () => {
    const table = monthTable(LINE)
    expect(table.years).toEqual([2023, 2024, 2025, 2026])
    expect(table.rows).toHaveLength(12)
    expect(table.rows[11]).toEqual({ month: 11, counts: [182, 212, 242, null] })
    expect(monthLabel('2023-12-01')).toBe('Dec 2023')
  })
})

describe('the full Growth part (the lead card and the company page)', () => {
  it('shows the line, the 36 months, the numbers under it, and that a headcount is not payroll', () => {
    renderWithProviders(<GrowthPart growth={SCALING} />)
    expect(
      screen.getByText('270 staff, up 12% in 12 months (Core Signal, 27 Nov)'),
    ).toBeInTheDocument()
    const line = screen.getByRole('group', {
      name: 'Headcount each month, Dec 2023 to Nov 2026. The left and right arrows move between months.',
    })
    expect(line).toHaveAttribute('tabindex', '0')
    // The months at the ends, with their counts; the newest is lit.
    expect(screen.getByText('Dec 2023: 182 staff')).toBeInTheDocument()
    expect(screen.getByText('Nov 2026: 270 staff')).toBeInTheDocument()
    const list = within(screen.getByLabelText('Growth numbers'))
    expect(list.getAllByRole('term').map((term) => term.textContent)).toEqual([
      '12 months ago',
      'In Australia',
      'Job ads open',
    ])
    expect(list.getByText('16, up on 3 months ago')).toBeInTheDocument()
    // Two across, then three once the part's own box has room: the box decides, not the screen
    // (PLAN-V40 T4-5: a company's facts column is narrow on a wide laptop).
    const numbers = screen.getByLabelText('Growth numbers')
    expect(numbers).toHaveClass('grid-cols-2', '@sm:grid-cols-3')
    expect(numbers).not.toHaveClass('sm:grid-cols-3')
    expect(numbers.closest('[data-slot=growth]')).toHaveClass('@container')
    expect(screen.getByText(HEADCOUNT_NOTE)).toBeInTheDocument()
    // The same numbers as a table, folded away.
    expect(screen.getByText('Show the months')).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Headcount each month, by year', hidden: true })
    expect(within(table).getAllByRole('columnheader', { hidden: true })).toHaveLength(5)
  })

  it('moves the lit month with the arrow keys, Home and End, and says each one', () => {
    renderWithProviders(<GrowthPart growth={SCALING} />)
    const line = screen.getByRole('group', { name: /^Headcount each month/ })
    line.focus()
    const lit = (): string | null =>
      line.parentElement?.querySelector('[data-slot=growth-lit]')?.textContent ?? null
    expect(lit()).toBe('Nov 2026: 270 staff')
    expect(line.querySelector('[data-slot=growth-hairline]')).toBeNull()
    fireEvent.keyDown(line, { key: 'ArrowLeft' })
    expect(lit()).toBe('Oct 2026: 267 staff')
    expect(line.querySelector('[data-slot=growth-hairline]')).not.toBeNull()
    fireEvent.keyDown(line, { key: 'Home' })
    expect(lit()).toBe('Dec 2023: 182 staff')
    fireEvent.keyDown(line, { key: 'ArrowLeft' })
    expect(lit()).toBe('Dec 2023: 182 staff')
    fireEvent.keyDown(line, { key: 'End' })
    expect(lit()).toBe('Nov 2026: 270 staff')
    fireEvent.keyDown(line, { key: 'Home' })
    // Leaving puts it back on the newest month.
    fireEvent.blur(line)
    expect(lit()).toBe('Nov 2026: 270 staff')
  })

  it('follows the pointer to the nearest month, and goes back when it leaves', () => {
    renderWithProviders(<GrowthPart growth={SCALING} />)
    const line = screen.getByRole('group', { name: /^Headcount each month/ })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      width: 350,
      top: 0,
      height: 56,
      right: 450,
      bottom: 56,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    })
    const lit = (): string | null =>
      line.parentElement?.querySelector('[data-slot=growth-lit]')?.textContent ?? null
    fireEvent.pointerMove(line, { clientX: 100 })
    expect(lit()).toBe('Dec 2023: 182 staff')
    // 100 px into 350 is month 11 of 36, and a little to either side still finds it.
    fireEvent.pointerMove(line, { clientX: 200 })
    expect(lit()).toBe('Oct 2024: 207 staff')
    fireEvent.pointerMove(line, { clientX: 203 })
    expect(lit()).toBe('Oct 2024: 207 staff')
    fireEvent.pointerLeave(line)
    expect(lit()).toBe('Nov 2026: 270 staff')
  })

  it('has no link: Core Signal has no page for each company, and the line names it', () => {
    renderWithProviders(<GrowthPart growth={SCALING} />)
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('shows the numbers it has when the line is missing, like on a card made before PLAN-V30', () => {
    renderWithProviders(
      <GrowthPart
        growth={{
          state: 'numbers',
          numbers: numbers({ headcount_line: [], headcount_au: null, au_scope: null }),
        }}
      />,
    )
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.queryByText('Show the months')).toBeNull()
    expect(screen.getByText('240 staff')).toBeInTheDocument()
  })

  it('says calmly when there are no numbers', () => {
    renderWithProviders(<GrowthPart growth={STEADY} />)
    expect(screen.getByText(GROWTH_NONE)).toBeInTheDocument()
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('says calmly why there are none, when the backend says, in muted text with no icon', () => {
    const { container } = renderWithProviders(<GrowthPart growth={HELD} />)
    const line = screen.getByText(GROWTH_NONE, { exact: false })
    expect(line).toHaveTextContent(
      "No growth numbers from Core Signal for this company. The company is in HubSpot, so its numbers were not read. HubSpot companies go to Core Signal only after Levi's OK.",
    )
    expect(line).toHaveClass('text-muted-foreground')
    expect(container.querySelector('svg')).toBeNull()
  })

  it('says why a read gave none, in plain words, after an icon', () => {
    const { container } = renderWithProviders(<GrowthPart growth={UNREAD} />)
    const line = screen.getByText(GROWTH_FAILED, { exact: false })
    expect(line).toHaveTextContent(
      "No growth numbers from Core Signal. Core Signal took too long. It didn't answer in time.",
    )
    expect(container.querySelector('svg.lucide')).not.toBeNull()
  })
})

describe("call prep's short Growth part", () => {
  it('shows the line, the headcounts and job ads in one line, and a small line chart', () => {
    const { container } = renderWithProviders(<GrowthBrief growth={SCALING} />)
    expect(
      screen.getByText('270 staff, up 12% in 12 months (Core Signal, 27 Nov)'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        '240 staff 12 months ago · 235 staff in Australia · 16 job ads open, up on 3 months ago',
      ),
    ).toBeInTheDocument()
    const spark = container.querySelector('[data-slot=growth-sparkline]')
    expect(spark).toHaveAttribute('aria-hidden', 'true')
    // No keyboard stop: the words carry the numbers.
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('says there are no numbers in a few words, like its other facts', () => {
    renderWithProviders(<GrowthBrief growth={STEADY} />)
    expect(screen.getByText(GROWTH_NONE_SHORT)).toBeInTheDocument()
  })

  it('says calmly why there are none, when the backend says, with no icon', () => {
    const { container } = renderWithProviders(<GrowthBrief growth={HELD} />)
    const line = screen.getByText(/^No numbers from Core Signal\./)
    expect(line).toHaveTextContent(
      "No numbers from Core Signal. The company is in HubSpot, so its numbers were not read. HubSpot companies go to Core Signal only after Levi's OK.",
    )
    expect(line).toHaveClass('text-muted-foreground')
    expect(container.querySelector('svg')).toBeNull()
  })

  it('says why a read failed', () => {
    renderWithProviders(<GrowthBrief growth={UNREAD} />)
    expect(screen.getByText(/^No numbers from Core Signal\./)).toHaveTextContent(
      "No numbers from Core Signal. Core Signal took too long. It didn't answer in time.",
    )
  })
})
