/**
 * The marks a job carries, on the list, in the "This week" box and in its panel (PLAN-V35 T4-3).
 * Each says its state in words, with an icon: never by colour alone (DESIGN.md "Colour").
 *
 * - **Late** is Ochre (`review`): the handover day has passed, and someone should look.
 * - **Over budget** is Terracotta (`destructive`): spent is more than the budget with its approved
 *   variations.
 * - **Deleted** is a grey outline.
 */
import { Clock, Trash2, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { DELETED, doneWords, lateWords, OVER_BUDGET } from './words'

export function LateMark({ days, className }: { days: number; className?: string }) {
  return (
    <Badge variant="review" data-mark="late" className={className}>
      <Clock aria-hidden="true" />
      {lateWords(days)}
    </Badge>
  )
}

export function OverBudgetMark({ className }: { className?: string }) {
  return (
    <Badge variant="destructive" data-mark="over-budget" className={className}>
      <TriangleAlert aria-hidden="true" />
      {OVER_BUDGET}
    </Badge>
  )
}

export function DeletedMark({ className }: { className?: string }) {
  return (
    <Badge variant="outline" data-mark="deleted" className={className}>
      <Trash2 aria-hidden="true" />
      {DELETED}
    </Badge>
  )
}

/**
 * How much of the work is done: the words, and a thin bar under them. The bar is drawn for the
 * eye only; the words carry the number. Its fill is a transform, so it never moves the layout.
 */
export function WorkDone({ percent, className }: { percent: number; className?: string }) {
  const share = Math.min(100, Math.max(0, percent))
  return (
    <span data-slot="work-done" className={cn('flex w-full max-w-28 flex-col gap-1', className)}>
      <span className="text-caption text-muted-foreground tabular-nums">{doneWords(percent)}</span>
      <span aria-hidden="true" className="block h-1 overflow-hidden rounded-sm bg-muted">
        <span
          className="block h-full origin-left rounded-sm bg-series-2"
          style={{ transform: `scaleX(${String(share / 100)})` }}
        />
      </span>
    </span>
  )
}
