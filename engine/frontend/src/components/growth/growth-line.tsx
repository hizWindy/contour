/**
 * The Growth part's headcount line, up to 36 months (PLAN-V30 T1-1), hand-built SVG: no chart
 * library on the pages that show it.
 *
 * How it looks (DESIGN.md "The accent", and the dataviz method):
 * - One series, so no legend: the part's line above it says what it is.
 * - A 2px line in the muted ink at 70%, which stays 3:1 on the card in light and dark, and one 8px
 *   dot in the accent with a 2px ring of the card's colour: the lit month, which is the newest
 *   unless you point at another or move to it with the arrow keys.
 * - No gridlines and no axis. The months at the two ends are written under the line with their
 *   counts, and the right one follows the lit month.
 * - The height spans the counts (`lineDomain`), but a change under 30% of the biggest count never
 *   fills it, so a wobble of 2% isn't drawn as a boom.
 *
 * The SVG stretches to its box and the line keeps its 2px (`non-scaling-stroke`); the dot is a
 * small SVG of its own, so it stays round. Nothing animates: the dot and the hairline under the
 * pointer move at once, so reduced motion changes nothing.
 */
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { MonthCount } from '@/api/types'
import { cn } from '@/lib/utils'
import {
  lineLayout,
  linePath,
  monthLabel,
  nearestPoint,
  pointWords,
  type LinePoint,
} from './growth-words'

/** The muted ink at 70%: 3:1 on the card in light and dark (DESIGN.md "The accent"). */
const LINE_OPACITY = 0.7

function Path({ layout }: { layout: readonly LinePoint[] }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="absolute inset-0 size-full overflow-visible"
    >
      <path
        d={linePath(layout)}
        fill="none"
        stroke="var(--muted-foreground)"
        strokeOpacity={LINE_OPACITY}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

/** The lit month: an 8px dot in the accent, with a 2px ring of the card's colour around it. */
function Dot({ at }: { at: LinePoint }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      data-slot="growth-dot"
      className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2"
      style={{ left: `${String(at.x)}%`, top: `${String(at.y)}%` }}
    >
      <circle
        cx="6"
        cy="6"
        r="4"
        fill="var(--chart-1)"
        stroke="var(--card)"
        strokeWidth="4"
        paintOrder="stroke"
      />
    </svg>
  )
}

export interface GrowthLineProps {
  /** The months, oldest first, each once (`linePoints`). Fewer than 2 draws nothing. */
  points: readonly MonthCount[]
  className?: string
}

/**
 * The full line, for the lead card and the company page. It takes the keyboard's focus: the left
 * and right arrows move the lit month (Home and End jump to the ends), and the line under it says
 * that month's count. The pointer does the same. A screen reader hears the month as it changes,
 * and "Show the months" under the part is the same numbers as a table.
 */
export function GrowthLine({ points, className }: GrowthLineProps) {
  const layout = useMemo(() => lineLayout(points), [points])
  const plot = useRef<HTMLDivElement>(null)
  const [pointed, setPointed] = useState<number | null>(null)
  const [moved, setMoved] = useState<number | null>(null)
  const last = layout.length - 1
  const first = layout[0]
  const lit = layout[pointed ?? moved ?? last]
  const newest = layout[last]
  if (layout.length < 2 || !first || !lit || !newest) {
    return null
  }
  const following = pointed !== null || moved !== null

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const at = moved ?? last
    const next =
      event.key === 'ArrowRight'
        ? Math.min(at + 1, last)
        : event.key === 'ArrowLeft'
          ? Math.max(at - 1, 0)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    if (next === null) return
    event.preventDefault()
    setMoved(next)
  }

  function follow(event: PointerEvent<HTMLDivElement>) {
    const box = plot.current?.getBoundingClientRect()
    if (!box || box.width <= 0) return
    setPointed(nearestPoint(layout, (event.clientX - box.left) / box.width))
  }

  return (
    <div data-slot="growth-line" className={cn('flex flex-col gap-1', className)}>
      <div
        tabIndex={0}
        role="group"
        aria-label={`Headcount each month, ${monthLabel(first.point.month)} to ${monthLabel(newest.point.month)}. The left and right arrows move between months.`}
        className="rounded-sm p-1.5"
        onKeyDown={onKeyDown}
        onBlur={() => {
          setMoved(null)
        }}
        onPointerDown={follow}
        onPointerMove={follow}
        onPointerLeave={() => {
          setPointed(null)
        }}
      >
        <div ref={plot} className="relative h-14">
          <Path layout={layout} />
          {following ? (
            <span
              aria-hidden="true"
              data-slot="growth-hairline"
              className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-input"
              style={{ left: `${String(lit.x)}%` }}
            />
          ) : null}
          <Dot at={lit} />
        </div>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-1.5 text-caption tabular-nums">
        <span className="text-muted-foreground">{pointWords(first.point)}</span>
        <span aria-live="polite" data-slot="growth-lit" className="text-foreground">
          {pointWords(lit.point)}
        </span>
      </div>
    </div>
  )
}

/**
 * The small line for call prep's quick look: the same line and the newest month's dot, with no
 * words and no keyboard stop. The words beside it carry the numbers, so a screen reader skips it.
 */
export function GrowthSparkline({ points, className }: GrowthLineProps) {
  const layout = useMemo(() => lineLayout(points), [points])
  const newest = layout.at(-1)
  if (layout.length < 2 || !newest) {
    return null
  }
  return (
    <div aria-hidden="true" data-slot="growth-sparkline" className={cn('p-1.5', className)}>
      <div className="relative size-full">
        <Path layout={layout} />
        <Dot at={newest} />
      </div>
    </div>
  )
}
