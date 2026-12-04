/**
 * The Sales pipeline's main chart (PLAN-V30 T4-2, choices 25 and 27; DESIGN.md "Dashboards"): the
 * money won so far this quarter, day by day, against the target's pace, with a Today line and the
 * forecast to the quarter's end. Where everything goes is `pace.ts`.
 *
 * - **Marks:** the money won is the accent's line, the chart's one lit mark, with a dot at Today.
 *   The forecast goes on from it in the accent's dashes. The target's pace is the muted ink's
 *   dashes, with a dot at Today, so the two dots compare. The Today line is a hairline named at its
 *   top, and each clean step of money a hairline across.
 * - **Words carry every number:** the money won and the target above the chart, the forecast and
 *   where we should be today in the key, and the whole chart in one sentence for a screen reader.
 * - **Pointing** marks the nearest day and writes its money won, and where we should have been,
 *   in place of the days under the chart, as the KPI cards' trend does. It never moves by itself.
 * - **A click, Enter or Space** lists the deals won this quarter below; again, or "Show all", lets
 *   them go. It says so with `aria-pressed`, and a picked chart has the selected rows' look.
 * - **On one screen** (`compact`, PLAN-V31 choice 28) it sits in a tab of the report's chart card,
 *   which shows its title. The money won and the target are the KPI card's, so they aren't said
 *   again over the drawing, and the drawing takes the height that is left.
 */
import { useId, useState, type PointerEvent } from 'react'
import type { DashboardPace } from '@/api/types'
import {
  ChartCard,
  DashNumber,
  dashboardWords,
  valueWords,
  type DashValue,
  type KeyItem,
} from '@/components/dashboards'
import { cn } from '@/lib/utils'
import { dayLabel } from './map'
import { dayAt, pacePlot, stepWords, type PlotPoint } from './pace'
import { FORECAST, paceDayWords, paceWords, TODAY, WON, WON_SO_FAR, wonDealsWords } from './words'

export interface PaceChartProps {
  chart: DashboardPace
  /** The deals won are listed below. */
  picked: boolean
  onPick: (picked: boolean) => void
  /** In a tab of one screen's chart card. */
  compact?: boolean
}

function money(value: string | number): DashValue {
  return { kind: 'money', value: typeof value === 'number' ? value.toFixed(2) : value }
}

/** A place in the drawing's own room: 100 across and 100 down, as SVG counts. */
function across(point: PlotPoint): number {
  return point.x * 100
}

function down(point: PlotPoint): number {
  return (1 - point.y) * 100
}

/** A dot on a line, 8px, with a 2px ring of the card's colour where it crosses another. */
function Dot({ point, className }: { point: PlotPoint; className: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 overflow-visible"
      style={{ left: `${across(point).toString()}%`, top: `${down(point).toString()}%` }}
    >
      <circle cx={6} cy={6} r={4} strokeWidth={2} className={cn('stroke-card', className)} />
    </svg>
  )
}

/** Words placed along the chart: the first start at their place, the last end there. */
const ALIGN = {
  start: '',
  center: '-translate-x-1/2',
  end: '-translate-x-full',
} as const

function alignOf(x: number): keyof typeof ALIGN {
  return x < 0.08 ? 'start' : x > 0.92 ? 'end' : 'center'
}

export function PaceChart({ chart, picked, onPick, compact = false }: PaceChartProps) {
  const summaryId = useId()
  const [pointed, setPointed] = useState<number | null>(null)
  const plot = pacePlot(chart)
  const axis = plot.steps.at(-1) ?? 1
  const day = pointed === null ? null : dayAt(chart, pointed)
  const end = plot.forecast.from

  const point = (event: PointerEvent<HTMLButtonElement>): void => {
    const box = event.currentTarget.getBoundingClientRect()
    if (box.width <= 0) return
    setPointed(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)))
  }

  const keyItems: KeyItem[] = [
    { key: 'won', label: WON_SO_FAR, mark: 'line-accent' },
    {
      key: 'forecast',
      label: (
        <>
          {FORECAST}{' '}
          <DashNumber value={money(chart.forecast)} className="font-semibold text-foreground" />
        </>
      ),
      mark: 'line-accent-dashed',
    },
  ]
  if (chart.pace !== null) {
    keyItems.push({
      key: 'pace',
      label: (
        <>
          {dashboardWords.PACE}:{' '}
          <DashNumber value={money(chart.pace)} className="font-semibold text-foreground" />
        </>
      ),
      mark: 'line-dashed',
    })
  }

  const summary = paceWords({
    won: valueWords(money(chart.won)),
    today: dayLabel(chart.today),
    day: chart.days_gone + 1,
    days: chart.days,
    pace: chart.pace === null ? null : valueWords(money(chart.pace)),
    target: chart.target === null ? null : valueWords(money(chart.target)),
    forecast: valueWords(money(chart.forecast)),
    end: dayLabel(chart.ends),
  })
  const readout = day
    ? paceDayWords(
        dayLabel(day.day),
        valueWords(money(day.won)),
        day.pace === null ? null : valueWords(money(day.pace)),
      )
    : null

  return (
    <ChartCard
      title={chart.title}
      howToRead={chart.how_to_read}
      keyItems={keyItems}
      clear={{
        label: dashboardWords.SHOW_ALL,
        onClear: () => {
          onPick(false)
        },
        hidden: !picked,
      }}
      compact={compact}
    >
      <div
        data-slot="pace-chart"
        className={cn('flex flex-col gap-3', compact && 'min-h-0 flex-1')}
      >
        {/* On one screen the KPI card above says the money won and the target. */}
        {compact ? null : (
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-ui text-muted-foreground">
              <DashNumber
                value={money(chart.won)}
                className="text-title font-semibold text-foreground"
              />{' '}
              {WON}
            </p>
            {chart.target !== null ? (
              <p className="text-ui text-muted-foreground">
                {dashboardWords.TARGET}{' '}
                <DashNumber value={money(chart.target)} className="font-semibold text-foreground" />
              </p>
            ) : null}
          </div>
        )}
        <div
          className={cn(
            'grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2',
            // On one screen the drawing takes the card's height that is left, 6rem at least.
            compact && 'min-h-0 flex-1 grid-rows-[auto_minmax(6rem,1fr)_auto]',
          )}
        >
          {/* Today's name, over its line. */}
          <div aria-hidden="true" className="col-start-2 h-5">
            <div className="relative h-full">
              <span
                className={cn(
                  'absolute bottom-1 text-caption whitespace-nowrap text-muted-foreground',
                  ALIGN[alignOf(plot.today)],
                )}
                style={{ left: `${(plot.today * 100).toString()}%` }}
              >
                {TODAY}
              </span>
            </div>
          </div>
          {/* The money axis's steps, each beside its line. */}
          <div
            aria-hidden="true"
            className={cn('relative col-start-1', compact ? 'h-full' : 'h-44 touch:h-48')}
          >
            {plot.steps.map((step) => (
              <span
                key={step}
                className="absolute right-0 -translate-y-1/2 text-caption whitespace-nowrap text-muted-foreground tabular-nums"
                style={{ top: `${((1 - step / axis) * 100).toString()}%` }}
              >
                {stepWords(step)}
              </span>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={picked}
            aria-label={wonDealsWords(chart.rows_total)}
            aria-describedby={summaryId}
            data-slot="pace-plot"
            onClick={() => {
              onPick(!picked)
            }}
            onPointerMove={point}
            onPointerLeave={() => {
              setPointed(null)
            }}
            className={cn(
              'relative col-start-2 block w-full cursor-pointer rounded-xs transition-colors duration-150 focus-visible:outline-offset-2',
              compact ? 'h-full' : 'h-44 touch:h-48',
              picked ? 'bg-selected shadow-[inset_3px_0_0_var(--primary)]' : 'hover:bg-muted/40',
            )}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 size-full overflow-visible"
            >
              {plot.steps.map((step) => {
                const y = (1 - step / axis) * 100
                return (
                  <line
                    key={step}
                    x1={0}
                    x2={100}
                    y1={y}
                    y2={y}
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    className="stroke-border"
                  />
                )
              })}
              <line
                data-slot="today-line"
                x1={plot.today * 100}
                x2={plot.today * 100}
                y1={0}
                y2={100}
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
                className="stroke-muted-foreground"
              />
              {plot.pace ? (
                <line
                  data-slot="pace-line"
                  x1={0}
                  y1={100}
                  x2={across(plot.pace.to)}
                  y2={down(plot.pace.to)}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  className="stroke-muted-foreground"
                />
              ) : null}
              <line
                data-slot="forecast-line"
                x1={across(plot.forecast.from)}
                y1={down(plot.forecast.from)}
                x2={across(plot.forecast.to)}
                y2={down(plot.forecast.to)}
                strokeWidth={2}
                strokeDasharray="5 4"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                className="stroke-chart-1"
              />
              <polyline
                data-slot="won-line"
                points={plot.won
                  .map((one) => `${across(one).toString()},${down(one).toString()}`)
                  .join(' ')}
                fill="none"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                className="stroke-chart-1"
              />
              {day ? (
                <line
                  x1={day.x * 100}
                  x2={day.x * 100}
                  y1={0}
                  y2={100}
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                  className="stroke-foreground/40"
                />
              ) : null}
            </svg>
            {plot.pace ? <Dot point={plot.pace.today} className="fill-muted-foreground" /> : null}
            <Dot point={plot.forecast.to} className="fill-card stroke-chart-1" />
            <Dot point={end} className="fill-chart-1" />
            {day ? (
              <Dot point={{ x: day.x, y: Math.min(1, day.won / axis) }} className="fill-chart-1" />
            ) : null}
          </button>
          {/* The days under the chart, or the day pointed at. */}
          <div aria-hidden="true" className="relative col-start-2 mt-1 h-5">
            {readout ? (
              <span className="absolute inset-x-0 top-0 truncate text-caption text-foreground tabular-nums">
                {readout}
              </span>
            ) : (
              plot.ticks.map((tick) => (
                <span
                  key={`${tick.label}:${tick.x.toString()}`}
                  className={cn(
                    'absolute top-0 text-caption whitespace-nowrap text-muted-foreground',
                    ALIGN[tick.align],
                  )}
                  style={{ left: `${(tick.x * 100).toString()}%` }}
                >
                  {tick.label}
                </span>
              ))
            )}
          </div>
        </div>
        <p id={summaryId} className="sr-only">
          {summary}
        </p>
      </div>
    </ChartCard>
  )
}
