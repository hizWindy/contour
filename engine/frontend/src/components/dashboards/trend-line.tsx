/**
 * The last 8 weeks of a number, as a small line (PLAN-V30 "Decided in chat" 4): oldest on the left,
 * this week on the right with a dot in the accent. The line is the muted ink, so it stays context
 * for the number above it. No axes: the first week's date is under the left end and "This week"
 * under the right.
 *
 * - **Pointing** at the line marks the nearest week and writes it under the line ("9 Nov: 5").
 * - **A screen reader** hears every week in one sentence instead ("Last 8 weeks: 2, 3, ... Highest:
 *   5, in the week of 9 Nov."), so no number needs the pointer.
 * - It never moves by itself.
 */
import { useState, type PointerEvent } from 'react'
import { cn } from '@/lib/utils'
import { pointNumber, trendFormat, trendSummary } from './numbers'
import type { TrendPoint } from './types'
import { THIS_WEEK } from './words'

/** The drawing's height in pixels, and the room kept above and below for the dot. */
const HEIGHT = 40
const ROOM = 6

export interface TrendLineProps {
  /** Oldest first. None draws nothing. */
  points: readonly TrendPoint[]
  /** How to write a week's number when the point has no words of its own. */
  format?: (value: number | string) => string
  className?: string
}

function Dot({ x, y, className }: { x: number; y: number; className: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className="pointer-events-none absolute size-3"
      style={{ left: `calc(${x.toString()}% - 6px)`, top: `${(y - 6).toString()}px` }}
    >
      <circle cx={6} cy={6} r={4} strokeWidth={2} className={cn('stroke-card', className)} />
    </svg>
  )
}

export function TrendLine({ points, format = trendFormat(null), className }: TrendLineProps) {
  const [pointed, setPointed] = useState<number | null>(null)
  const count = points.length
  if (count === 0) {
    return null
  }
  const numbers = points.map(pointNumber)
  const low = Math.min(...numbers)
  const span = Math.max(...numbers) - low
  const xAt = (index: number) => (count === 1 ? 100 : (index / (count - 1)) * 100)
  const yAt = (number: number) =>
    span === 0 ? HEIGHT / 2 : ROOM + (1 - (number - low) / span) * (HEIGHT - ROOM * 2)
  const words = (index: number) => {
    const point = points[index]
    return point ? (point.display ?? format(point.value)) : ''
  }
  const last = count - 1
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    if (box.width <= 0) return
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    setPointed(Math.round(share * last))
  }
  const weekOf = (index: number) => (index === last ? THIS_WEEK : (points[index]?.label ?? ''))
  const readout = pointed === null ? weekOf(0) : `${weekOf(pointed)}: ${words(pointed)}`
  return (
    <div data-slot="trend-line" className={cn('flex flex-col gap-1', className)}>
      <div
        className="relative h-10"
        onPointerMove={point}
        onPointerLeave={() => {
          setPointed(null)
        }}
      >
        <svg
          aria-hidden="true"
          viewBox={`0 0 100 ${HEIGHT.toString()}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          {pointed !== null ? (
            <line
              x1={xAt(pointed)}
              x2={xAt(pointed)}
              y1={0}
              y2={HEIGHT}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
              className="stroke-border"
            />
          ) : null}
          {count > 1 ? (
            <polyline
              points={numbers
                .map((number, index) => `${xAt(index).toString()},${yAt(number).toString()}`)
                .join(' ')}
              fill="none"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              className="stroke-muted-foreground/70"
            />
          ) : null}
        </svg>
        {pointed !== null && pointed !== last ? (
          <Dot x={xAt(pointed)} y={yAt(numbers[pointed] ?? 0)} className="fill-muted-foreground" />
        ) : null}
        <Dot x={xAt(last)} y={yAt(numbers[last] ?? 0)} className="fill-chart-1" />
      </div>
      <div
        aria-hidden="true"
        className="flex justify-between gap-2 text-caption text-muted-foreground tabular-nums"
      >
        <span className={cn('truncate', pointed !== null && 'text-foreground')}>{readout}</span>
        {count > 1 ? <span className="shrink-0">{THIS_WEEK}</span> : null}
      </div>
      <p className="sr-only">{trendSummary(points, format)}</p>
    </div>
  )
}
