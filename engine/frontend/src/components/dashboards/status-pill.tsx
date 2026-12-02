/**
 * A dashboard number's status: On track, Watch, Behind or Needs you (PLAN-V30 choice 4).
 *
 * PLAN-V30 calls it the status pill. It is a badge with the 8px corner, never round (DESIGN.md "No
 * pills"), and it always carries its icon and its word, so colour is never the only signal. Amber is
 * only for Behind and Needs you, which have different icons (a clock with a mark, a raised hand).
 */
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { STATUS_META } from './status'
import type { DashStatus } from './types'

export interface StatusPillProps {
  status: DashStatus
  className?: string
}

export function StatusPill({ status, className }: StatusPillProps) {
  const meta = STATUS_META[status]
  const Icon = meta.icon
  return (
    <Badge variant={meta.variant} data-status={status} className={className}>
      <Icon aria-hidden="true" />
      {meta.label}
    </Badge>
  )
}

export interface StatusIconProps {
  status: DashStatus
  className?: string
}

/**
 * The status as its icon alone, in its colour, where a badge would crowd (a tab). The icon's shape
 * differs by status, and the word must be in the name of what it sits in: this part is hidden from
 * a screen reader.
 */
export function StatusIcon({ status, className }: StatusIconProps) {
  const meta = STATUS_META[status]
  const Icon = meta.icon
  return (
    <Icon
      aria-hidden="true"
      data-status={status}
      className={cn('size-3.5 shrink-0', meta.iconClass, className)}
    />
  )
}
