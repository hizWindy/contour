/**
 * The progress chart (PLAN-V35 T4-4, the Ops report's "Budget used against work done"): two bars a
 * job, one under the other on the same scale. The share of its budget spent, in Plum
 * (`--series-1`), and the share of its work done, in Teal (`--series-2`): the two colours a chart
 * of two kinds uses (DESIGN.md "A chart of two to four kinds").
 *
 * - **The scale ends at the whole budget, 100%,** marked on the money's bar with the target's tick
 *   (2px ink, ringed in the card's colour). A job that has spent more fills its bar to the end,
 *   and says "Over budget" in words, with an icon: never by colour alone.
 * - **"Money ahead of the work"** is said in words too, where the money's share is the bigger one.
 * - **Each number is written out** beside its bar ("80%", "60% done", "A$1M of A$1.25M"), so the
 *   chart reads without the bars, and a screen reader hears the row as one sentence.
 * - **A row opens its job** when it has an address (`href`). Without one it is plain words.
 * - **Compact** (a report on one screen) keeps one line of words a job.
 */
import { TrendingUp, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { ChartCard, type KeyItem } from './chart-card'
import { ChartRow, GrowBar } from './chart-row'
import type { ProgressRow } from './types'
import {
  BUDGET_SPENT,
  MONEY_AHEAD,
  NOTHING_YET,
  OVER_BUDGET,
  WHOLE_BUDGET,
  WORK_DONE,
} from './words'

export interface ProgressRowsProps {
  title: string
  howToRead: string
  rows: readonly ProgressRow[]
  headingLevel?: 2 | 3 | 4
  compact?: boolean
  className?: string
}

const KEY: readonly KeyItem[] = [
  { key: 'spent', label: BUDGET_SPENT, mark: 'series-1' },
  { key: 'done', label: WORK_DONE, mark: 'series-2' },
  { key: 'budget', label: WHOLE_BUDGET, mark: 'tick' },
]

/** A share from 0 to 100, for a bar's width: the money's bar stops at the end of the scale. */
function width(share: number): number {
  return Math.min(100, Math.max(0, share))
}

function percent(share: number): string {
  return `${Math.round(share).toString()}%`
}

function rowLabel(row: ProgressRow): string {
  const said = [`${row.label}: ${row.line}.`, `${row.spentText}.`]
  if (row.overBudget) said.push(`${OVER_BUDGET}.`)
  else if (row.ahead) said.push(`${MONEY_AHEAD}.`)
  return said.join(' ')
}

export function ProgressRows({
  title,
  howToRead,
  rows,
  headingLevel,
  compact = false,
  className,
}: ProgressRowsProps) {
  return (
    <ChartCard
      title={title}
      howToRead={howToRead}
      keyItems={rows.length > 0 ? KEY : []}
      headingLevel={headingLevel}
      compact={compact}
      className={className}
    >
      <ul
        data-slot="progress-rows"
        className={cn('-mx-2 flex flex-col', compact ? 'gap-0.5' : 'gap-1')}
      >
        {rows.map((row, index) => (
          <ChartRow key={row.key} label={rowLabel(row)} href={row.href} compact={compact}>
            <span className="flex items-baseline justify-between gap-3 text-ui">
              <span className="flex min-w-0 flex-1 items-baseline gap-3">
                <span className="min-w-0 truncate text-foreground" title={row.label}>
                  {row.label}
                </span>
                {row.detail && !compact ? (
                  <span
                    className="min-w-0 truncate text-caption text-muted-foreground"
                    title={row.detail}
                  >
                    {row.detail}
                  </span>
                ) : null}
              </span>
              {row.overBudget ? (
                <Badge variant="destructive" data-mark="over-budget" className="shrink-0">
                  <TriangleAlert aria-hidden="true" />
                  {OVER_BUDGET}
                </Badge>
              ) : row.ahead ? (
                <Badge variant="review" data-mark="ahead" className="shrink-0">
                  <TrendingUp aria-hidden="true" />
                  {MONEY_AHEAD}
                </Badge>
              ) : null}
            </span>
            <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
              <span
                data-slot="progress-spent"
                className={cn('relative block w-full bg-muted', compact ? 'h-1.5' : 'h-2')}
              >
                <GrowBar index={index} share={width(row.spent)} className="bg-series-1" />
                {/* The whole budget: the end of the scale. */}
                <span
                  aria-hidden="true"
                  data-slot="progress-budget"
                  className="absolute -top-1 right-0 -bottom-1 w-0.5 bg-foreground ring-2 ring-card"
                />
              </span>
              <span className="w-36 text-right text-caption text-muted-foreground tabular-nums">
                <span className="font-semibold text-foreground">{percent(row.spent)}</span>{' '}
                {compact ? null : row.spentText}
              </span>
              <span
                data-slot="progress-done"
                className={cn('relative block w-full bg-muted', compact ? 'h-1.5' : 'h-2')}
              >
                <GrowBar index={index} share={width(row.done)} className="bg-series-2" />
              </span>
              <span className="w-36 text-right text-caption text-muted-foreground tabular-nums">
                <span className="font-semibold text-foreground">{percent(row.done)}</span>{' '}
                {WORK_DONE.toLowerCase()}
              </span>
            </span>
          </ChartRow>
        ))}
      </ul>
      {rows.length === 0 ? (
        <p className="font-serif text-ui text-muted-foreground">{NOTHING_YET}</p>
      ) : null}
    </ChartCard>
  )
}
