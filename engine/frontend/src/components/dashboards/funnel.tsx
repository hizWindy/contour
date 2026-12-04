/**
 * A funnel, step by step (PLAN-V30 choice 24, BD's main chart): New leads, Called, Meeting booked,
 * and so on. Each step is a row: its name and how many reached it, a bar of that length, then the
 * share that went on to the next step and how many stopped there. The biggest drop is marked in
 * words, "Biggest drop", with its icon.
 *
 * A click, Enter or Space on a step picks it, so the list below shows who stopped there (`selected`
 * and `onSelect`, owned by the page); again, or "Show all", lets it go. The bars are one colour, the
 * muted ink, so the chart needs no key.
 *
 * **On one screen** (`compact`, PLAN-V31 choice 28) each step is two lines: its name, its words and
 * the biggest drop's mark, with its count at the right, then its bar the whole width, so every bar
 * keeps one scale. Words too long for the line end with "..." and show whole on hover; a screen
 * reader hears them whole.
 *
 * **A note under the funnel** (`note`, PLAN-V31 choice 30, TBC with Levi), in the server's words:
 * "9 days from first call to first meeting, the median of the last 90 days." One line on one
 * screen.
 */
import { ChevronsDown } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { formatNumber, formatPercent, pluralise } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ChartCard } from './chart-card'
import { ChartRow, GrowBar } from './chart-row'
import { biggestDropKey, scaleMax, shareOf } from './numbers'
import type { FunnelStep } from './types'
import { BIGGEST_DROP, FUNNEL_BARS, FUNNEL_HOW_TO_READ, SHOW_ALL } from './words'

export interface FunnelChartProps {
  /** "Where leads stop, last 30 days". */
  title: string
  /** Default: "Each bar is how many reached the step. Click a step to see who stopped there." */
  howToRead?: string
  steps: readonly FunnelStep[]
  /** The picked step's key, or null. */
  selected?: string | null
  /** Picks a step (its key) or lets it go (null). Left out: the steps can't be picked. */
  onSelect?: ((key: string | null) => void) | null
  /** What it counts, for a screen reader: `['lead', 'leads']`. */
  unit?: readonly [string, string]
  /** The button that lets the picked step go. Default "Show all". */
  clearLabel?: string
  headingLevel?: 2 | 3 | 4
  /** In a tab of one screen's chart card (`ChartCard`'s `compact`), two lines a step. */
  compact?: boolean
  /** One line under the funnel: "9 days from first call to first meeting, ...". */
  note?: string | null
  className?: string
}

/** "Biggest drop", with its icon. */
function DropMark() {
  return (
    <Badge variant="outline" data-drop="" className="shrink-0">
      <ChevronsDown aria-hidden="true" />
      {BIGGEST_DROP}
    </Badge>
  )
}

/** "45% went on, 20 stopped here", or nothing on the last step. */
function stepWords(step: FunnelStep): string {
  const parts: string[] = []
  if (step.went_on_pct !== null && step.went_on_pct !== undefined) {
    parts.push(`${formatPercent(Math.round(step.went_on_pct))} went on`)
  }
  if (step.stopped !== null && step.stopped !== undefined) {
    parts.push(`${formatNumber(step.stopped)} stopped here`)
  }
  return parts.join(', ')
}

export function FunnelChart({
  title,
  howToRead,
  steps,
  selected = null,
  onSelect,
  unit,
  clearLabel = SHOW_ALL,
  headingLevel,
  compact = false,
  note,
  className,
}: FunnelChartProps) {
  const max = scaleMax(steps.map((step) => step.count))
  const drop = biggestDropKey(steps)
  const picked = selected !== null && steps.some((step) => step.key === selected) ? selected : null
  return (
    <ChartCard
      title={title}
      howToRead={howToRead ?? (onSelect ? FUNNEL_HOW_TO_READ : FUNNEL_BARS)}
      clear={
        onSelect
          ? { label: clearLabel, onClear: () => onSelect(null), hidden: picked === null }
          : null
      }
      headingLevel={headingLevel}
      compact={compact}
      className={className}
    >
      <ol data-slot="funnel" className={cn('-mx-2 flex flex-col', compact ? 'gap-0.5' : 'gap-1')}>
        {steps.map((step, index) => {
          const words = stepWords(step)
          const isDrop = step.key === drop
          const count = unit ? pluralise(step.count, unit[0], unit[1]) : formatNumber(step.count)
          const label = [
            `${step.label}: ${count}.`,
            words ? `${words}.` : '',
            isDrop ? `${BIGGEST_DROP}.` : '',
          ]
            .filter(Boolean)
            .join(' ')
          const bar = (
            <span className={cn('relative block w-full', compact ? 'h-1.5' : 'h-2.5')}>
              <GrowBar
                index={index}
                share={Math.max(step.count > 0 ? 1 : 0, shareOf(step.count, max))}
                className="bg-muted-foreground/70"
              />
            </span>
          )
          return (
            <ChartRow
              key={step.key}
              label={label}
              picked={picked === step.key}
              compact={compact}
              onToggle={
                onSelect
                  ? () => {
                      onSelect(picked === step.key ? null : step.key)
                    }
                  : null
              }
            >
              {compact ? (
                <>
                  <span className="flex items-center gap-3 text-ui">
                    <span className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="shrink-0 text-foreground">{step.label}</span>
                      {words ? (
                        <span
                          className="min-w-0 truncate text-caption text-muted-foreground"
                          title={words}
                        >
                          {words}
                        </span>
                      ) : null}
                      {isDrop ? <DropMark /> : null}
                    </span>
                    <span className="shrink-0 font-semibold text-foreground tabular-nums">
                      {formatNumber(step.count)}
                    </span>
                  </span>
                  {bar}
                </>
              ) : (
                <>
                  <span className="flex items-baseline justify-between gap-3 text-ui">
                    <span className="min-w-0 truncate text-foreground" title={step.label}>
                      {step.label}
                    </span>
                    <span className="shrink-0 font-semibold text-foreground tabular-nums">
                      {formatNumber(step.count)}
                    </span>
                  </span>
                  {bar}
                  {words || isDrop ? (
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
                      {words ? <span>{words}</span> : null}
                      {isDrop ? <DropMark /> : null}
                    </span>
                  ) : null}
                </>
              )}
            </ChartRow>
          )
        })}
      </ol>
      {note ? (
        <p
          data-slot="funnel-note"
          title={compact ? note : undefined}
          className={cn(
            'text-caption text-muted-foreground',
            compact ? 'mt-1.5 shrink-0 truncate' : 'mt-3 text-pretty',
          )}
        >
          {note}
        </p>
      ) : null}
    </ChartCard>
  )
}
