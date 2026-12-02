/**
 * The Dashboards' shared pieces (PLAN-V30 T3-3). Made-up names only: "Northwind", "Sample
 * Logistics Pty Ltd", "Jo Sample".
 */
import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { BarRows } from './bar-rows'
import { ChartKey } from './chart-card'
import { DashCard } from './dash-card'
import { DoNextList } from './do-next'
import { FunnelChart } from './funnel'
import { KpiCard } from './kpi-card'
import { ModuleSwitcher } from './module-switcher'
import { QuestionCard } from './question-card'
import { ScopeSwitch } from './scope-switch'
import { StatusPill } from './status-pill'
import { DashboardSurface } from './surface'
import { TargetBar } from './target-bar'
import { TrendLine } from './trend-line'
import type { DashModule, DoNextGroup, FunnelStep, Kpi } from './types'
import { NO_HUBSPOT_USER } from './words'

const WEEKS = ['12 Oct', '19 Oct', '26 Oct', '2 Nov', '9 Nov', '16 Nov', '23 Nov', '30 Nov']
const trend = (values: number[]) =>
  values.map((value, index) => ({ label: WEEKS[index] ?? '', value }))

const FIRST_MEETINGS: Kpi = {
  key: 'first_meetings',
  name: 'First meetings booked',
  value: { kind: 'count', value: 12, display: '12' },
  target: { value: { kind: 'count', value: 16, display: '16' }, detail: 'this month' },
  pace: { kind: 'count', value: 14, display: '14' },
  change: { direction: 'up', words: 'Up 2 on the 30 days before' },
  trend: trend([2, 3, 2, 4, 3, 5, 4, 4]),
  meaning: 'First meetings with new leads, last 30 days.',
  status: 'behind',
  note: "Counts Contour's call logs only.",
}

const STEPS: FunnelStep[] = [
  { key: 'new', label: 'New leads', count: 80, went_on_pct: 45, stopped: 44 },
  { key: 'called', label: 'Called', count: 36, went_on_pct: 33, stopped: 24 },
  { key: 'meeting', label: 'Meeting booked', count: 12, went_on_pct: 83, stopped: 2 },
  { key: 'deal', label: 'Deal opened', count: 10 },
]

describe('StatusPill', () => {
  it.each([
    ['on_track', 'On track', 'pass'],
    ['watch', 'Watch', 'watch'],
    ['behind', 'Behind', 'review'],
    ['needs_you', 'Needs you', 'review'],
  ] as const)('%s shows its word and its icon, never colour alone', (status, word, variant) => {
    const { container } = renderWithProviders(<StatusPill status={status} />)
    const badge = screen.getByText(word)
    expect(badge).toHaveAttribute('data-variant', variant)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('is amber only for Behind and Needs you, and those two have different icons', () => {
    const { container } = renderWithProviders(
      <>
        <StatusPill status="behind" />
        <StatusPill status="needs_you" />
        <StatusPill status="on_track" />
        <StatusPill status="watch" />
      </>,
    )
    const amber = [...container.querySelectorAll('[data-variant=review]')].map((badge) =>
      badge.textContent?.trim(),
    )
    expect(amber).toEqual(['Behind', 'Needs you'])
    const icons = [...container.querySelectorAll('svg')].map((icon) => icon.getAttribute('class'))
    expect(new Set(icons).size).toBe(4)
  })

  it('is never round', () => {
    renderWithProviders(<StatusPill status="watch" />)
    expect(screen.getByText('Watch').className).not.toMatch(/rounded-full/)
  })
})

describe('QuestionCard', () => {
  it('says what the dashboard answers, the question, and today’s answer', () => {
    renderWithProviders(
      <QuestionCard
        question="Are we booking enough first meetings, and where do leads stall?"
        answer={{
          verdict: 'Not yet',
          sentence: '12 of 16 first meetings booked. Leads stall after the first call.',
        }}
        asOf="Counted at 7:02 am."
      />,
    )
    const card = screen.getByRole('region', {
      name: 'Are we booking enough first meetings, and where do leads stall?',
    })
    expect(within(card).getByText('This dashboard answers')).toBeInTheDocument()
    expect(within(card).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Are we booking enough first meetings',
    )
    expect(card).toHaveTextContent(
      'Not yet. 12 of 16 first meetings booked. Leads stall after the first call.',
    )
    expect(within(card).getByText('Not yet.')).toHaveClass('font-semibold')
    expect(within(card).getByText('Counted at 7:02 am.')).toBeInTheDocument()
  })

  it('keeps a verdict that already ends a sentence', () => {
    renderWithProviders(
      <QuestionCard
        question="Is it on track?"
        answer={{ verdict: 'Yes!', sentence: 'All good.' }}
      />,
    )
    expect(screen.getByText('Yes!')).toBeInTheDocument()
  })

  it('is frosted glass', () => {
    renderWithProviders(
      <QuestionCard
        question="Is it on track?"
        answer={{ verdict: 'Mostly', sentence: 'Two of three.' }}
      />,
    )
    expect(screen.getByRole('region', { name: 'Is it on track?' })).toHaveClass('glass-dash')
  })

  it('is the sentence alone when there is no verdict (no target), with no stray full stop', () => {
    const { container } = renderWithProviders(
      <QuestionCard
        question="Is it on track?"
        answer={{ verdict: null, sentence: '3 first meetings booked in the last 30 days.' }}
      />,
    )
    const card = screen.getByRole('region', { name: 'Is it on track?' })
    expect(card).toHaveTextContent(
      'This dashboard answersIs it on track?3 first meetings booked in the last 30 days.',
    )
    expect(container.querySelector('.font-semibold.text-title')).toBeNull()
  })

  it('says how the numbers were counted, each note with its icon, under when', () => {
    renderWithProviders(
      <QuestionCard
        question="Is it on track?"
        answer={{ verdict: 'Mostly', sentence: 'Two of three.' }}
        asOf="Counted at 7:02 am."
        notes={["The BD team isn't set yet, so the whole team here is everyone.", ' ']}
      />,
    )
    const notes = screen.getByRole('list')
    expect(
      within(notes)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(["The BD team isn't set yet, so the whole team here is everyone."])
    expect(notes.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('KpiCard', () => {
  it('shows the name, value, status, change, target, pace, trend and meaning', () => {
    renderWithProviders(<KpiCard kpi={FIRST_MEETINGS} />)
    const card = screen.getByRole('group', { name: 'First meetings booked' })
    expect(within(card).getByRole('heading', { level: 3 })).toHaveTextContent(
      'First meetings booked',
    )
    expect(within(card).getByText('12')).toBeInTheDocument()
    expect(within(card).getByText('Behind')).toBeInTheDocument()
    expect(within(card).getByText('Up 2 on the 30 days before')).toBeInTheDocument()
    expect(card.querySelector('[data-slot=kpi-target]')).toHaveTextContent('Target 16 this month')
    expect(card.querySelector('[data-slot=kpi-pace]')).toHaveTextContent(
      'Where we should be today: 14',
    )
    expect(card).toHaveTextContent('Last 8 weeks: 2, 3, 2, 4, 3, 5, 4, and 4 this week.')
    expect(
      within(card).getByText('First meetings with new leads, last 30 days.'),
    ).toBeInTheDocument()
    expect(within(card).getByText("Counts Contour's call logs only.")).toBeInTheDocument()
  })

  it('reads the name, then the value, then the status, though the status sits top right', () => {
    renderWithProviders(<KpiCard kpi={FIRST_MEETINGS} />)
    const text = screen.getByRole('group').textContent ?? ''
    expect(text.indexOf('First meetings booked')).toBeLessThan(text.indexOf('12'))
    expect(text.indexOf('12')).toBeLessThan(text.indexOf('Behind'))
  })

  it('shows no target line, no pace line and no status when the target is blank', () => {
    renderWithProviders(
      <KpiCard kpi={{ ...FIRST_MEETINGS, target: null, status: 'needs_you', note: null }} />,
    )
    const card = screen.getByRole('group', { name: 'First meetings booked' })
    expect(within(card).queryByText(/Target/)).not.toBeInTheDocument()
    expect(within(card).queryByText(/Where we should be today/)).not.toBeInTheDocument()
    for (const word of ['On track', 'Watch', 'Behind', 'Needs you']) {
      expect(within(card).queryByText(word)).not.toBeInTheDocument()
    }
    expect(card.querySelector('[data-status]')).toBeNull()
    // The rest still shows.
    expect(within(card).getByText('12')).toBeInTheDocument()
    expect(within(card).getByText('Up 2 on the 30 days before')).toBeInTheDocument()
  })

  it('writes money with Money, short, in Australian dollars', () => {
    renderWithProviders(
      <KpiCard
        kpi={{
          ...FIRST_MEETINGS,
          name: 'Won this quarter',
          value: { kind: 'money', value: '1010000.00' },
          target: { value: { kind: 'money', value: '1500000' }, detail: 'this quarter' },
          pace: { kind: 'money', value: '1010000' },
          trend: [],
        }}
      />,
    )
    const card = screen.getByRole('group', { name: 'Won this quarter' })
    expect(card.querySelector('[data-slot=kpi-target]')).toHaveTextContent(
      'Target A$1.5M this quarter',
    )
    expect(card.querySelector('[data-slot=kpi-pace]')).toHaveTextContent(
      'Where we should be today: A$1.01M',
    )
    expect(card.querySelector('[data-slot=trend-line]')).toBeNull()
  })

  it('shows a share and a ratio as the server wrote them', () => {
    renderWithProviders(
      <>
        <KpiCard
          kpi={{
            ...FIRST_MEETINGS,
            key: 'rate',
            name: 'Rate',
            value: { kind: 'percent', value: 31, display: '31%' },
          }}
        />
        <KpiCard
          kpi={{
            ...FIRST_MEETINGS,
            key: 'cover',
            name: 'Cover',
            value: { kind: 'ratio', value: 1.2, display: '1.2x' },
          }}
        />
      </>,
    )
    expect(screen.getByText('31%')).toBeInTheDocument()
    expect(screen.getByText('1.2x')).toBeInTheDocument()
  })

  it('says so when the value is not known yet', () => {
    renderWithProviders(<KpiCard kpi={{ ...FIRST_MEETINGS, value: null }} />)
    expect(screen.getByText('Not known yet')).toBeInTheDocument()
  })

  it('says why there is no number in the server’s words, when it sends some', () => {
    renderWithProviders(
      <KpiCard kpi={{ ...FIRST_MEETINGS, value: null, blank: 'Target reached' }} />,
    )
    expect(screen.getByText('Target reached')).toBeInTheDocument()
    expect(screen.queryByText('Not known yet')).not.toBeInTheDocument()
  })

  it('names the dashboard it comes from over its name, and is named by both', () => {
    renderWithProviders(<KpiCard kpi={FIRST_MEETINGS} eyebrow="BD pipeline" />)
    expect(screen.getByRole('group')).toHaveAccessibleName('BD pipeline, First meetings booked')
    expect(screen.getByText('BD pipeline')).toHaveClass('text-caption')
  })

  it('shows the server’s own target line as it is, when it sends one', () => {
    renderWithProviders(
      <KpiCard
        kpi={{
          ...FIRST_MEETINGS,
          target: {
            value: { kind: 'count', value: 16, display: '16' },
            words: 'Target 16: 4 a rep a month, 4 reps',
          },
        }}
      />,
    )
    const card = screen.getByRole('group', { name: 'First meetings booked' })
    const target = card.querySelector('[data-slot=kpi-target]')
    expect(target).toHaveTextContent('TargetTarget 16: 4 a rep a month, 4 reps')
    // "Target" is said once on screen; the first is for a screen reader's list of terms.
    expect(within(card).getByText('Target')).toHaveClass('sr-only')
    expect(within(card).getByText('Behind')).toBeInTheDocument()
  })
})

describe('TrendLine', () => {
  it('says every week in words for a screen reader, and draws nothing for no weeks', () => {
    const { container, rerender } = renderWithProviders(
      <TrendLine points={trend([2, 3, 2, 4, 3, 5, 4, 4])} />,
    )
    expect(
      screen.getByText(
        'Last 8 weeks: 2, 3, 2, 4, 3, 5, 4, and 4 this week. Highest: 5, in the week of 16 Nov.',
      ),
    ).toHaveClass('sr-only')
    expect(container.querySelector('polyline')).not.toBeNull()
    rerender(<TrendLine points={[]} />)
    expect(container.querySelector('[data-slot=trend-line]')).toBeNull()
  })

  it('writes the week under the line while it is pointed at', () => {
    const { container } = renderWithProviders(
      <TrendLine points={trend([2, 3, 2, 4, 3, 5, 4, 4])} />,
    )
    const area = container.querySelector('[data-slot=trend-line] > div')
    if (!(area instanceof HTMLElement)) throw new Error('no drawing')
    const box = { x: 0, y: 0, left: 0, top: 0, right: 700, bottom: 40, width: 700, height: 40 }
    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({ ...box, toJSON: () => box })
    expect(screen.getByText('12 Oct')).toBeInTheDocument()
    fireEvent.pointerMove(area, { clientX: 400 })
    expect(screen.getByText('9 Nov: 3')).toBeInTheDocument()
    fireEvent.pointerMove(area, { clientX: 700 })
    expect(screen.getByText('This week: 4')).toBeInTheDocument()
    fireEvent.pointerLeave(area)
    expect(screen.getByText('12 Oct')).toBeInTheDocument()
  })
})

describe('FunnelChart', () => {
  function setup(selected: string | null = null) {
    const onSelect = vi.fn()
    const view = renderWithProviders(
      <FunnelChart
        title="Where leads stop, last 30 days"
        steps={STEPS}
        unit={['lead', 'leads']}
        selected={selected}
        onSelect={onSelect}
      />,
    )
    return { onSelect, ...view }
  }

  it('has its words: a title, how to read it, and each step’s numbers', () => {
    setup()
    const chart = screen.getByRole('region', { name: 'Where leads stop, last 30 days' })
    expect(
      within(chart).getByText(
        'Each bar is how many reached the step. Click a step to see who stopped there.',
      ),
    ).toBeInTheDocument()
    expect(within(chart).getByText('45% went on, 44 stopped here')).toBeInTheDocument()
    expect(
      within(chart).getByRole('button', {
        name: 'Called: 36 leads. 33% went on, 24 stopped here. Biggest drop.',
      }),
    ).toBeInTheDocument()
    expect(
      within(chart).getByRole('button', { name: 'Deal opened: 10 leads.' }),
    ).toBeInTheDocument()
    // One colour: no key.
    expect(chart.querySelector('[data-slot=chart-key]')).toBeNull()
  })

  it('marks the biggest drop the server marks, else the lowest share that went on', () => {
    const { rerender } = setup()
    expect(screen.getAllByText('Biggest drop')).toHaveLength(1)
    expect(screen.getByRole('button', { name: /^Called/ })).toHaveTextContent('Biggest drop')
    rerender(
      <FunnelChart
        title="Funnel"
        steps={STEPS.map((step) => ({ ...step, biggest_drop: step.key === 'new' }))}
      />,
    )
    expect(screen.getAllByText('Biggest drop')).toHaveLength(1)
    expect(screen.getByText('New leads').closest('li')).toHaveTextContent('Biggest drop')
  })

  it('picks a step on a click, and lets it go on a second click', async () => {
    const { onSelect, user, rerender } = setup()
    await user.click(screen.getByRole('button', { name: /^Called/ }))
    expect(onSelect).toHaveBeenLastCalledWith('called')
    rerender(
      <FunnelChart
        title="Where leads stop, last 30 days"
        steps={STEPS}
        selected="called"
        onSelect={onSelect}
      />,
    )
    expect(screen.getByRole('button', { name: /^Called/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^New leads/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await user.click(screen.getByRole('button', { name: /^Called/ }))
    expect(onSelect).toHaveBeenLastCalledWith(null)
  })

  it('picks a step with Enter or Space, from the keyboard alone', async () => {
    const { onSelect, user } = setup()
    await user.tab()
    expect(screen.getByRole('button', { name: /^New leads/ })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenLastCalledWith('new')
    await user.tab()
    expect(screen.getByRole('button', { name: /^Called/ })).toHaveFocus()
    await user.keyboard(' ')
    expect(onSelect).toHaveBeenLastCalledWith('called')
    expect(onSelect).toHaveBeenCalledTimes(2)
  })

  it('lets go of the picked step from "Show all", which shows only while a step is picked', async () => {
    const { onSelect, user, rerender } = setup('meeting')
    await user.click(screen.getByRole('button', { name: 'Show all' }))
    expect(onSelect).toHaveBeenLastCalledWith(null)
    rerender(<FunnelChart title="Funnel" steps={STEPS} selected={null} onSelect={onSelect} />)
    expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeInTheDocument()
    // It keeps its room, so the chart doesn't jump when a step is picked; it can't be reached.
    const kept = document.querySelector('[data-slot=chart-clear]')
    expect(kept).toHaveClass('invisible')
    expect(kept).toBeDisabled()
    expect(kept).toHaveAttribute('aria-hidden', 'true')
  })

  it('is plain text, with no word about clicking, when the page gives no onSelect', () => {
    renderWithProviders(<FunnelChart title="Funnel" steps={STEPS} />)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.getByText('Each bar is how many reached the step.')).toBeInTheDocument()
  })
})

describe('BarRows', () => {
  const reps = [
    {
      key: 'jo',
      label: 'Jo Sample',
      value: { kind: 'count', value: 3, display: '3' },
      marker: { kind: 'count', value: 4, display: '4' },
      detail: '3 of 4',
      highlight: true,
    },
    {
      key: 'sam',
      label: 'Sam Example',
      value: { kind: 'count', value: 5, display: '5' },
      marker: { kind: 'count', value: 4, display: '4' },
      detail: '5 of 4',
    },
  ] as const

  it('has a title, how to read it, a key for its two colours and its tick, and labels', () => {
    renderWithProviders(
      <BarRows
        title="First meetings by rep"
        howToRead="Each bar is a rep's first meetings. The tick is their target."
        rows={reps}
        keyWords={{ highlight: 'You', value: 'The rest of the team', marker: 'Target' }}
      />,
    )
    const chart = screen.getByRole('region', { name: 'First meetings by rep' })
    const key = within(chart).getByRole('list', { name: 'Key' })
    expect(
      within(key)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['You', 'The rest of the team', 'Target'])
    expect(within(chart).getByText('Jo Sample')).toBeInTheDocument()
    expect(within(chart).getByText('3 of 4')).toBeInTheDocument()
    expect(chart.querySelectorAll('[data-slot=bar-marker]')).toHaveLength(2)
  })

  it('needs no key for one colour and no tick', () => {
    renderWithProviders(
      <BarRows
        title="Weeks"
        howToRead="Each bar is a week."
        rows={[{ key: 'w1', label: '9 Nov', value: { kind: 'count', value: 2, display: '2' } }]}
      />,
    )
    expect(screen.queryByRole('list', { name: 'Key' })).not.toBeInTheDocument()
  })

  it('draws no outline for a whole of nothing, so no stray line shows', () => {
    const { container } = renderWithProviders(
      <BarRows
        title="Open deals by stage"
        howToRead="Each bar is a stage's open deals."
        rows={[
          {
            key: 'negotiation',
            label: 'Negotiation',
            value: { kind: 'money', value: '0' },
            part: { kind: 'money', value: '0' },
          },
        ]}
      />,
    )
    expect(container.querySelectorAll('[data-slot=bar-rows] .border-input')).toHaveLength(0)
  })

  it('says a part’s number under its bar, with the page’s words', () => {
    renderWithProviders(
      <BarRows
        title="Open deals by stage"
        howToRead="The outline is a stage's open deals. The solid part counts in the forecast."
        rows={[
          {
            key: 'proposal',
            label: 'Proposal',
            value: { kind: 'money', value: '400000' },
            part: { kind: 'money', value: '200000' },
            detail: '3 deals, 1 gone quiet.',
          },
        ]}
        keyWords={{ part: 'Counts in the forecast', value: 'Open deals' }}
      />,
    )
    expect(
      screen.getByText((_, element) => {
        return (
          element?.tagName === 'SPAN' &&
          element.textContent === 'Counts in the forecast A$200K. 3 deals, 1 gone quiet.'
        )
      }),
    ).toBeInTheDocument()
  })

  it('shows a part inside its whole, in money, with both in the key', () => {
    renderWithProviders(
      <BarRows
        title="Open deals by stage"
        howToRead="The outline is a stage's open deals. The solid part counts in the forecast."
        rows={[
          {
            key: 'proposal',
            label: 'Proposal',
            value: { kind: 'money', value: '400000' },
            part: { kind: 'money', value: '200000' },
            detail: 'Counts A$200K, 50%',
          },
        ]}
        keyWords={{ part: 'Counts in the forecast', value: 'Open deals' }}
        onSelect={() => undefined}
      />,
    )
    expect(screen.getByText('A$400K')).toBeInTheDocument()
    expect(
      within(screen.getByRole('list', { name: 'Key' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Counts in the forecast', 'Open deals'])
    expect(
      screen.getByRole('button', {
        name: 'Proposal: A$400K. Counts in the forecast A$200K. Counts A$200K, 50%.',
      }),
    ).toBeInTheDocument()
  })

  it('picks a row by keyboard, and lets go of it', async () => {
    const onSelect = vi.fn()
    const { user, rerender } = renderWithProviders(
      <BarRows title="Reps" howToRead="Bars." rows={reps} onSelect={onSelect} />,
    )
    await user.tab()
    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenLastCalledWith('jo')
    rerender(
      <BarRows title="Reps" howToRead="Bars." rows={reps} selected="jo" onSelect={onSelect} />,
    )
    expect(screen.getByRole('button', { name: /^Jo Sample/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    screen.getByRole('button', { name: /^Jo Sample/ }).focus()
    await user.keyboard(' ')
    expect(onSelect).toHaveBeenLastCalledWith(null)
  })
})

describe('ChartKey', () => {
  it('mirrors a line chart’s marks: a line for a line, dashes for a forecast or a pace', () => {
    renderWithProviders(
      <ChartKey
        items={[
          { key: 'won', label: 'Won so far', mark: 'line-accent' },
          { key: 'forecast', label: 'Forecast', mark: 'line-accent-dashed' },
          { key: 'pace', label: 'Where we should be today', mark: 'line-dashed' },
        ]}
      />,
    )
    const marks = within(screen.getByRole('list', { name: 'Key' }))
      .getAllByRole('listitem')
      .map((item) => item.querySelector('[aria-hidden=true]')?.className ?? '')
    expect(marks[0]).toContain('bg-chart-1')
    expect(marks[1]).toContain('border-dashed')
    expect(marks[1]).toContain('border-chart-1')
    expect(marks[2]).toContain('border-dashed')
    expect(marks[2]).toContain('border-muted-foreground')
  })
})

describe('TargetBar', () => {
  it('says the number, the target, the forecast and today’s pace in words', () => {
    const { container } = renderWithProviders(
      <TargetBar
        title="Won this quarter"
        howToRead="The bar is money won since 1 Oct. The tick is where we should be today."
        value={{ kind: 'money', value: '1010000' }}
        valueWords="won"
        target={{ kind: 'money', value: '1500000' }}
        pace={{ kind: 'money', value: '1010000' }}
        forecast={{ kind: 'money', value: '1320000' }}
        keyWords={{ value: 'Won' }}
      />,
    )
    const chart = screen.getByRole('region', { name: 'Won this quarter' })
    expect(chart).toHaveTextContent('A$1.01M won')
    expect(chart).toHaveTextContent('Target A$1.5M')
    const key = within(chart).getByRole('list', { name: 'Key' })
    expect(
      within(key)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Won', 'Forecast A$1.32M', 'Where we should be today: A$1.01M'])
    // The drawing repeats the words, so a screen reader skips it.
    expect(
      container.querySelector('[data-slot=pace-tick]')?.closest('[aria-hidden=true]'),
    ).not.toBeNull()
  })

  it('can sit bare inside another card', () => {
    renderWithProviders(
      <TargetBar
        title="Won"
        howToRead="The bar."
        value={{ kind: 'count', value: 3, display: '3' }}
        target={{ kind: 'count', value: 4, display: '4' }}
        framed={false}
      />,
    )
    expect(screen.queryByRole('region', { name: 'Won' })).not.toBeInTheDocument()
    const group = screen.getByRole('group', { name: 'Won' })
    expect(group).not.toHaveClass('glass-dash')
    expect(group.closest('.glass-dash')).toBeNull()
    expect(within(group).getByText('The bar.')).toBeInTheDocument()
  })
})

describe('DoNextList', () => {
  const GROUPS: DoNextGroup[] = [
    {
      key: 'called',
      title: 'Called, no meeting yet',
      bulk: { key: 'draft_all', label: 'Draft all 2', kind: 'draft' },
      items: [
        {
          key: 'northwind',
          name: 'Northwind',
          href: '/companies?q=Northwind',
          why: 'Called 9 days ago, no meeting since.',
          facts: ['Sydney', '120 staff', 'Jo Sample'],
          actions: [
            { key: 'draft', label: 'Draft a follow-up', kind: 'draft' },
            { key: 'call', label: 'Call now', kind: 'call' },
          ],
        },
        {
          key: 'sample',
          name: 'Sample Logistics Pty Ltd',
          why: 'Called twice.',
          actions: [{ key: 'remind', label: 'Set a reminder', kind: 'remind', busy: true }],
        },
      ],
    },
  ]

  it('shows each row and says that nothing is sent on its own', () => {
    renderWithProviders(<DoNextList groups={GROUPS} onAction={() => undefined} />)
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(
      within(list).getByText(
        'Drafts go to the Assistant for you to check. Nothing is sent on its own.',
      ),
    ).toBeInTheDocument()
    expect(within(list).getByRole('link', { name: 'Northwind' })).toHaveAttribute(
      'href',
      '/companies?q=Northwind',
    )
    expect(within(list).getByText('Called 9 days ago, no meeting since.')).toBeInTheDocument()
    expect(within(list).getByText('120 staff')).toBeInTheDocument()
  })

  it('hands a click to the page, with the row and the button, and names each button by its row', async () => {
    const onAction = vi.fn()
    const { user } = renderWithProviders(<DoNextList groups={GROUPS} onAction={onAction} />)
    await user.click(screen.getByRole('button', { name: 'Call now, Northwind' }))
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(onAction.mock.calls[0]?.[0]).toMatchObject({ key: 'northwind' })
    expect(onAction.mock.calls[0]?.[1]).toMatchObject({ key: 'call' })
    expect(
      screen.getByRole('button', { name: 'Set a reminder, Sample Logistics Pty Ltd' }),
    ).toBeDisabled()
  })

  it('has one button for a group, quiet unless the page makes it the main one', async () => {
    const onGroupAction = vi.fn()
    const { user, rerender } = renderWithProviders(
      <DoNextList groups={GROUPS} onAction={() => undefined} onGroupAction={onGroupAction} />,
    )
    const bulk = screen.getByRole('button', { name: 'Draft all 2, Called, no meeting yet' })
    expect(bulk).toHaveAttribute('data-variant', 'outline')
    await user.click(bulk)
    expect(onGroupAction).toHaveBeenCalledWith(GROUPS[0], GROUPS[0]?.bulk)
    rerender(
      <DoNextList
        groups={GROUPS}
        onAction={() => undefined}
        onGroupAction={onGroupAction}
        main="called"
      />,
    )
    expect(
      screen.getByRole('button', { name: 'Draft all 2, Called, no meeting yet' }),
    ).toHaveAttribute('data-variant', 'default')
  })

  it('says so, in the serif voice, when there is nothing to do', () => {
    renderWithProviders(<DoNextList groups={[]} onAction={() => undefined} />)
    expect(screen.getByText('Nothing needs a next step right now.')).toHaveClass('font-serif')
  })

  it('makes a button that only opens a page a link, and says when it leaves Contour', async () => {
    const onAction = vi.fn()
    const { user } = renderWithProviders(
      <DoNextList
        groups={[
          {
            key: 'met',
            title: 'Met, no deal yet',
            items: [
              {
                key: 'harbour',
                name: 'Harbour Sample Co',
                why: 'Met 3 days ago.',
                actions: [
                  { key: 'call', label: 'Call now', kind: 'call', href: '/companies/303?prep=1' },
                  {
                    key: 'deal',
                    label: 'Open a deal',
                    kind: 'deal',
                    href: 'https://app.hubspot.com/contacts/1/company/303',
                    external: true,
                  },
                ],
              },
            ],
          },
        ]}
        onAction={onAction}
      />,
    )
    expect(screen.getByRole('link', { name: 'Call now, Harbour Sample Co' })).toHaveAttribute(
      'href',
      '/companies/303?prep=1',
    )
    const deal = screen.getByRole('link', {
      name: 'Open a deal, Harbour Sample Co, opens in a new tab',
    })
    expect(deal).toHaveAttribute('target', '_blank')
    expect(deal).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    await user.click(screen.getByRole('link', { name: 'Call now, Harbour Sample Co' }))
    // A link goes where it points; the page has nothing to do.
    expect(onAction).not.toHaveBeenCalled()
  })

  it('leaves a group’s count out when the page says it tells nothing', () => {
    renderWithProviders(
      <DoNextList
        title="Needs you today"
        groups={[{ ...GROUPS[0], title: 'BD pipeline', count: false }]}
        onAction={() => undefined}
      />,
    )
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(/^BD pipeline$/)
  })

  it('says a group’s full count when only its first rows are listed, with one line', () => {
    renderWithProviders(
      <DoNextList
        groups={[{ ...GROUPS[0], total: 28, note: 'The 2 most urgent of 28.' }]}
        onAction={() => undefined}
      />,
    )
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(
      'Called, no meeting yet, 28',
    )
    expect(screen.getByText('The 2 most urgent of 28.')).toBeInTheDocument()
  })

  it('says what a button does beyond its name, as a tooltip and to a screen reader', async () => {
    const note = "AI drafts it. You check it before it's sent."
    const { user } = renderWithProviders(
      <DoNextList
        groups={[
          {
            ...GROUPS[0],
            bulk: { key: 'draft_all', label: 'Draft all 2', kind: 'draft', note },
          },
        ]}
        onAction={() => undefined}
        onGroupAction={() => undefined}
      />,
    )
    const bulk = screen.getByRole('button', { name: 'Draft all 2, Called, no meeting yet' })
    expect(bulk).toHaveAccessibleDescription(note)
    await user.hover(bulk)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(note)
    // A button with no note has no description.
    expect(screen.getByRole('button', { name: 'Call now, Northwind' })).not.toHaveAttribute(
      'aria-describedby',
    )
  })

  it('lets the page draw a row’s why, and keeps the plain line where it draws nothing', () => {
    renderWithProviders(
      <DoNextList
        groups={GROUPS}
        onAction={() => undefined}
        renderWhy={(item) =>
          item.key === 'northwind' ? <span data-testid="drawn">A new COO</span> : null
        }
      />,
    )
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByTestId('drawn')).toHaveTextContent('A new COO')
    expect(within(list).queryByText('Called 9 days ago, no meeting since.')).toBeNull()
    expect(within(list).getByText('Called twice.')).toBeInTheDocument()
    // The rest of the row stays: its name, its facts and its buttons.
    expect(within(list).getByRole('link', { name: 'Northwind' })).toBeInTheDocument()
    expect(within(list).getByText('120 staff')).toBeInTheDocument()
  })
})

describe('ScopeSwitch', () => {
  it('greys out "Just me" without a HubSpot user, and says why', () => {
    renderWithProviders(
      <ScopeSwitch value="team" onChange={() => undefined} justMeReason={NO_HUBSPOT_USER} />,
    )
    const group = screen.getByRole('radiogroup', { name: 'Whose numbers' })
    expect(screen.getByRole('radio', { name: 'Whole team' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('radio', { name: 'Just me' })).toBeDisabled()
    const reason = screen.getByText(NO_HUBSPOT_USER)
    expect(group).toHaveAttribute('aria-describedby', reason.id)
  })

  it('switches to "Just me" when the person has a HubSpot user', async () => {
    const onChange = vi.fn()
    const { user } = renderWithProviders(<ScopeSwitch value="team" onChange={onChange} />)
    expect(screen.getByRole('radiogroup')).not.toHaveAttribute('aria-describedby')
    await user.click(screen.getByRole('radio', { name: 'Just me' }))
    expect(onChange).toHaveBeenCalledWith('me')
  })
})

describe('ModuleSwitcher', () => {
  const MODULES: DashModule[] = [
    { key: 'bd', label: 'BD pipeline', status: 'behind', amber: 2 },
    { key: 'overview', label: 'Overview', status: 'watch' },
    { key: 'sales', label: 'Sales pipeline', status: 'on_track' },
  ]
  const hrefFor = (key: string) => `/dashboards/${key}`

  it('draws nothing for one dashboard, or none', () => {
    const { container, rerender } = renderWithProviders(
      <ModuleSwitcher
        modules={MODULES.slice(0, 1)}
        value="bd"
        hrefFor={hrefFor}
        onStar={() => undefined}
      />,
    )
    const drawn = () => ({
      switcher: container.querySelector('[data-slot=module-switcher]'),
      navigation: screen.queryByRole('navigation'),
      links: screen.queryAllByRole('link').length,
      buttons: screen.queryAllByRole('button').length,
    })
    expect(drawn()).toEqual({ switcher: null, navigation: null, links: 0, buttons: 0 })
    rerender(<ModuleSwitcher modules={[]} value="bd" hrefFor={hrefFor} />)
    expect(drawn()).toEqual({ switcher: null, navigation: null, links: 0, buttons: 0 })
  })

  it('puts Overview first and says each status in words', () => {
    renderWithProviders(<ModuleSwitcher modules={MODULES} value="bd" hrefFor={hrefFor} />)
    const nav = screen.getByRole('navigation', { name: 'Dashboards' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('data-module'))).toEqual([
      'overview',
      'bd',
      'sales',
    ])
    expect(within(nav).getByRole('link', { name: 'Overview, Watch' })).toHaveAttribute(
      'href',
      '/dashboards/overview',
    )
    const open = within(nav).getByRole('link', { name: 'BD pipeline, Behind, 2 need a look' })
    expect(open).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Sales pipeline, On track' })).not.toHaveAttribute(
      'aria-current',
    )
    // The status's icon is in its colour, and hidden: the word is in the name.
    expect(open.querySelector('svg[data-status=behind]')).toHaveAttribute('aria-hidden', 'true')
  })

  it('stars the open dashboard to open it first, and again to go back to Overview', async () => {
    const onStar = vi.fn()
    const { user, rerender } = renderWithProviders(
      <ModuleSwitcher
        modules={MODULES}
        value="bd"
        hrefFor={hrefFor}
        starred={null}
        onStar={onStar}
      />,
    )
    const star = screen.getByRole('button', { name: 'Open BD pipeline first' })
    expect(star).toHaveAttribute('aria-pressed', 'false')
    await user.click(star)
    expect(onStar).toHaveBeenLastCalledWith('bd')
    rerender(
      <ModuleSwitcher
        modules={MODULES}
        value="bd"
        hrefFor={hrefFor}
        starred="bd"
        onStar={onStar}
      />,
    )
    expect(screen.getByRole('button', { name: 'Open BD pipeline first' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(
      screen.getByRole('link', { name: 'BD pipeline, Behind, 2 need a look, opens first' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Open BD pipeline first' }))
    expect(onStar).toHaveBeenLastCalledWith(null)
  })

  it('has no star without onStar', () => {
    renderWithProviders(<ModuleSwitcher modules={MODULES} value="bd" hrefFor={hrefFor} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('DashboardSurface and DashCard', () => {
  it('draws its fields as decoration only, behind what it holds', () => {
    const { container } = renderWithProviders(
      <DashboardSurface>
        <DashCard>Northwind</DashCard>
      </DashboardSurface>,
    )
    const fields = container.querySelector('[data-slot=dashboard-fields]')
    expect(fields).toHaveAttribute('aria-hidden', 'true')
    expect(fields).toHaveClass('pointer-events-none', 'overflow-hidden', 'print:hidden')
    expect(fields?.querySelectorAll('svg[data-field]')).toHaveLength(3)
    expect(screen.getByText('Northwind')).toHaveClass('glass-dash')
  })
})
