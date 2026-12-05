/**
 * When a task is due, in words (PLAN-V33 T3-4): "Overdue, due Tue 17 Nov", "Due today", "Due Fri 20
 * Nov", "No due date", or "Done Tue 1 Dec" in Done lately. Overdue is the page's only colour:
 * Ochre, with its clock and its words, so never by colour alone (choice 28).
 */
import { Clock } from 'lucide-react'
import type { TaskGroup } from '@/api/types'
import { cn } from '@/lib/utils'
import { dueText } from './words'

/** When a task is due, in words: overdue in Ochre with its clock, so never by colour alone. */
export function DueLine({
  group,
  due,
  doneAt = null,
  today,
  className,
}: {
  group: TaskGroup
  due: string | null
  doneAt?: string | null
  today: string
  className?: string
}) {
  const overdue = group === 'overdue'
  return (
    <span className={cn('inline-flex items-center gap-1', overdue && 'text-review-ink', className)}>
      {overdue ? <Clock aria-hidden="true" className="size-3.5 shrink-0" /> : null}
      {dueText(group, due, doneAt, today)}
    </span>
  )
}
