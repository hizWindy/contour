/**
 * A row of a dashboard chart (a funnel's step, a rep, a stage) and its bar (PLAN-V30 "Decided in
 * chat" 5: charts are clickable).
 *
 * - **Picking:** with `onToggle`, the row is a button. A click, Enter or Space picks it, and again
 *   lets it go. It says so with `aria-pressed`, and a picked row has the selected rows' look: the
 *   Navy tint and the Navy edge (DESIGN.md "The accent": a selected row stays Navy). The page
 *   filters its list by the picked row.
 * - **A link:** with `href` the row opens a page of the site that lists what it counts, like a
 *   Claims bar and Finance's list (PLAN-V35 T2-5). It has the picked rows' hover, and no pressed
 *   state.
 * - **The bar** grows once from its start when the chart first shows (a transform), and is simply
 *   there with reduced motion. Its end is rounded, its start square on the baseline.
 * - **On one screen** (`compact`, PLAN-V31 choice 28) a row is two lines, its words over its bar,
 *   with less room around them.
 */
import { m } from 'motion/react'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router'
import { springs } from '@/components/motion/springs'
import { useStill } from '@/components/motion/use-still'
import { cn } from '@/lib/utils'

export interface ChartRowProps {
  /** What a screen reader hears for a row that can be picked: its words and numbers. */
  label: string
  /** Picks or lets go of the row. Left out: the row is plain text. */
  onToggle?: (() => void) | null
  picked?: boolean
  /**
   * A page of the site the row opens instead (PLAN-V35 T2-5: Finance's list for a Claims bar;
   * T4-4: a stage's jobs, or one job, in Ops). It is then a link, named by `label`, and `onToggle`
   * is left alone. Leave it out for someone who can't open that page: the row is then plain words.
   */
  href?: string | null
  /** One screen's tighter row. */
  compact?: boolean
  children: ReactNode
}

export function ChartRow({
  label,
  onToggle,
  picked = false,
  href = null,
  compact = false,
  children,
}: ChartRowProps) {
  const look = cn(
    'flex w-full flex-col rounded-md px-2 text-left',
    compact ? 'gap-0.5 py-1' : 'gap-1.5 py-2',
  )
  if (href) {
    return (
      <li>
        <Link
          to={href}
          aria-label={label}
          data-slot="chart-row-link"
          className={cn(
            look,
            'transition-colors duration-150 hover:bg-muted/60 focus-visible:-outline-offset-2 touch:min-h-11',
          )}
        >
          {children}
        </Link>
      </li>
    )
  }
  if (!onToggle) {
    return (
      <li>
        <div className={look}>{children}</div>
      </li>
    )
  }
  return (
    <li>
      <button
        type="button"
        aria-pressed={picked}
        aria-label={label}
        onClick={onToggle}
        className={cn(
          look,
          'cursor-pointer transition-colors duration-150 focus-visible:-outline-offset-2 touch:min-h-11',
          picked
            ? 'bg-selected text-selected-foreground shadow-[inset_3px_0_0_var(--primary)]'
            : 'hover:bg-muted/60',
        )}
      >
        {children}
      </button>
    </li>
  )
}

export interface GrowBarProps {
  /** The bar's share of the row, 0 to 100. */
  share: number
  /** Its place in the chart, for the one-after-another growth. */
  index?: number
  className?: string
  style?: CSSProperties
}

/** A bar from the row's start, `share` per cent long, that grows once. */
export function GrowBar({ share, index = 0, className, style }: GrowBarProps) {
  const still = useStill()
  return (
    <m.span
      aria-hidden="true"
      className={cn('absolute inset-y-0 left-0 block rounded-r-xs', className)}
      style={{ width: `${share.toString()}%`, transformOrigin: 'left', ...style }}
      initial={still ? false : { scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ ...springs.smooth, delay: Math.min(index, 8) * 0.04 }}
    />
  )
}
