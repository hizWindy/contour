/**
 * A company's Growth part (PLAN-V30 T1-1, choice 10): its Core Signal numbers, the same on the
 * lead card, the company page and call prep. The page around it gives the section and its title,
 * "Growth"; these are what go inside.
 *
 * - `GrowthPart`, for the lead card and the company page: the line the backend wrote ("240 staff,
 *   up 22% in 12 months (Core Signal, 3 Dec)"), the 36-month headcount line, the headcount 12
 *   months ago and in Australia, the job ads open with their trend, a note that a headcount isn't
 *   payroll, and "Show the months" (the line as a table).
 * - `GrowthBrief`, for call prep's quick look: the same line, the headcounts and job ads in one
 *   short line under it, and a small line chart beside them.
 *
 * With no numbers, one calm line says so, and why when the backend says (a HubSpot company held
 * back from Core Signal until Levi's OK), all in muted text with no icon: there is nothing to fix.
 * A read that failed says why, in the backend's plain words, after an icon, so it never rests on
 * colour.
 */
import { CircleAlert } from 'lucide-react'
import type { MonthCount } from '@/api/types'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { GrowthLine, GrowthSparkline } from './growth-line'
import {
  GROWTH_FAILED,
  GROWTH_NONE,
  GROWTH_NONE_SHORT,
  HEADCOUNT_NOTE,
  SHOW_MONTHS,
  growthBrief,
  growthFigures,
  growthWords,
  linePoints,
  monthName,
  monthTable,
  type GrowthView,
} from './growth-words'

/** "Show the months": the headcount line as a table, a row a month and a column a year. */
function MonthsTable({ points }: { points: readonly MonthCount[] }) {
  const table = monthTable(points)
  return (
    <details className="text-ui">
      {/* 44px tall under a finger (DESIGN.md "Touch"): the room is above and below its words. */}
      <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground hover:text-foreground touch:py-3">
        {SHOW_MONTHS}
      </summary>
      {/* A wide table scrolls inside its own box on a phone, never the page. */}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-ui">
          <caption className="sr-only">Headcount each month, by year</caption>
          <thead>
            <tr className="border-b">
              <th scope="col" className="py-1.5 pr-4 text-left font-semibold">
                Month
              </th>
              {table.years.map((year) => (
                <th key={year} scope="col" className="py-1.5 pl-4 text-right font-semibold">
                  {year}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.month} className="border-b last:border-0">
                <th scope="row" className="py-1.5 pr-4 text-left font-normal">
                  {monthName(row.month)}
                </th>
                {row.counts.map((count, index) => (
                  <td
                    key={table.years[index] ?? index}
                    className="py-1.5 pl-4 text-right tabular-nums"
                  >
                    {count === null ? (
                      <span className="sr-only">No count</span>
                    ) : (
                      formatNumber(count)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

function Failed({ problem, short = false }: { problem: string; short?: boolean }) {
  return (
    <p className="flex items-start gap-2 text-ui text-pretty">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span>
        {short ? `${GROWTH_NONE_SHORT}.` : GROWTH_FAILED}{' '}
        <span className="text-muted-foreground">{problem}</span>
      </span>
    </p>
  )
}

export interface GrowthPartProps {
  growth: GrowthView
  className?: string
}

/** The full part: the lead card's and the company page's. */
export function GrowthPart({ growth, className }: GrowthPartProps) {
  if (growth.state === 'none') {
    return (
      <p
        data-slot="growth"
        className={cn('max-w-prose text-ui text-pretty text-muted-foreground', className)}
      >
        {growth.problem ? `${GROWTH_NONE} ${growth.problem}` : GROWTH_NONE}
      </p>
    )
  }
  if (growth.state === 'failed') {
    return (
      <div data-slot="growth" className={className}>
        <Failed problem={growth.problem} />
      </div>
    )
  }
  const { numbers } = growth
  const points = linePoints(numbers.headcount_line)
  const figures = growthFigures(numbers)
  return (
    // Its own box decides how many numbers go across (`@container`), not the screen: a company's
    // facts column is 346 to 378px on a 1200 to 1280px laptop (PLAN-V40 T4-5).
    <div data-slot="growth" className={cn('@container flex flex-col gap-3', className)}>
      <p className="max-w-prose text-body text-pretty">{growthWords(numbers)}</p>
      {/* Capped, so in a wide box, like a company's page in one column, the 3 years keep their shape. */}
      {points.length >= 2 ? <GrowthLine points={points} className="max-w-2xl" /> : null}
      {figures.length > 0 ? (
        // Three across from 24rem (384px) of box, two under that.
        <dl
          aria-label="Growth numbers"
          className="grid grid-cols-2 gap-x-4 gap-y-2 @sm:grid-cols-3"
        >
          {figures.map((figure) => (
            <div key={figure.label} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-caption text-muted-foreground">{figure.label}</dt>
              <dd className="text-ui">{figure.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <p className="max-w-prose text-caption text-pretty text-muted-foreground">{HEADCOUNT_NOTE}</p>
      {points.length >= 2 ? <MonthsTable points={points} /> : null}
    </div>
  )
}

/** The short part: call prep's quick look, where every fact is one or two lines. */
export function GrowthBrief({ growth }: { growth: GrowthView }) {
  if (growth.state === 'none') {
    return (
      <span className="text-muted-foreground">
        {growth.problem ? `${GROWTH_NONE_SHORT}. ${growth.problem}` : GROWTH_NONE_SHORT}
      </span>
    )
  }
  if (growth.state === 'failed') {
    return <Failed problem={growth.problem} short />
  }
  const { numbers } = growth
  const points = linePoints(numbers.headcount_line)
  const brief = growthBrief(numbers)
  return (
    <span className="flex items-start justify-between gap-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span>{growthWords(numbers)}</span>
        {brief ? <span className="text-caption text-muted-foreground">{brief}</span> : null}
      </span>
      {points.length >= 2 ? (
        <GrowthSparkline points={points} className="h-9 w-24 shrink-0" />
      ) : null}
    </span>
  )
}
