/**
 * How a list's leads are marked (PLAN-V29 choice 10): "Would call 12 · Wouldn't call 5 · Not
 * marked 13", then why not, "Too small 2 · A competitor 1". Results shows it for its filters, and
 * each run's page for that run's leads. The three marks add up to the leads the list has, over
 * every page of it.
 *
 * A reason shows only once a lead was marked with it, most used first (the server's order), so a
 * line of eight zeros doesn't hide the ones that count. Older "Not useful" marks have no reason:
 * they are "No reason given". The numbers roll when a mark changes them (`RollingNumber`).
 *
 * It loads as a still grey line after 200ms, and says so in words if it can't be counted. While
 * the list has no lead it shows nothing: the list's own empty state says it.
 */
import { useId } from 'react'
import { useLeadMarks } from '@/api/hooks'
import type { QueryOf } from '@/api/types'
import { RollingNumber } from '@/components/motion/rolling-number'
import { PendingText } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { NOT_MARKED, WOULD_CALL, WOULD_NOT_CALL } from './marks-data'

interface Count {
  key: string
  label: string
  count: number
}

function Counts({
  items,
  ...name
}: { items: Count[] } & ({ 'aria-label': string } | { 'aria-labelledby': string })) {
  return (
    <ul {...name} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
      {items.map((item, index) => (
        <li key={item.key} className="inline-flex items-baseline gap-1.5">
          {index > 0 ? <span aria-hidden="true">·</span> : null}
          <span>{item.label}</span>{' '}
          <RollingNumber value={item.count} className="font-semibold text-foreground" />
        </li>
      ))}
    </ul>
  )
}

export function MarkCounts({
  query,
  className,
}: {
  /** The filters the page lists its leads with, so the counts are its rows. */
  query: QueryOf<'lead_marks'>
  className?: string
}) {
  const marks = useLeadMarks(query)
  const whyNot = useId()
  if (marks.isError) {
    return (
      <p className={cn('text-caption text-muted-foreground', className)}>
        The marks couldn&apos;t be counted.{' '}
        <Button
          type="button"
          variant="link"
          size="xs"
          className="h-auto p-0 text-caption"
          onClick={() => void marks.refetch()}
        >
          Try again
        </Button>
      </p>
    )
  }
  const data = marks.data
  if (!data) {
    // One line of the same text, so the counts take its place without a jump.
    return (
      <p className={cn('text-caption', className)}>
        <PendingText label="Counting the marks." className="w-80" />
      </p>
    )
  }
  if (data.total === 0) {
    return null
  }
  const reasons: Count[] = data.reasons
    .filter((item) => item.count > 0)
    .map((item) => ({ key: item.reason, label: item.label, count: item.count }))
  if (data.no_reason > 0) {
    reasons.push({ key: 'no_reason', label: 'No reason given', count: data.no_reason })
  }
  return (
    <div
      data-slot="mark-counts"
      className={cn(
        'flex flex-wrap items-baseline gap-x-4 gap-y-1 text-caption text-muted-foreground',
        className,
      )}
    >
      <Counts
        aria-label="Marks"
        items={[
          { key: 'would_call', label: WOULD_CALL, count: data.would_call },
          { key: 'would_not_call', label: WOULD_NOT_CALL, count: data.would_not_call },
          { key: 'not_marked', label: NOT_MARKED, count: data.not_marked },
        ]}
      />
      {reasons.length > 0 ? (
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
          <span id={whyNot}>Why not:</span>
          <Counts aria-labelledby={whyNot} items={reasons} />
        </div>
      ) : null}
    </div>
  )
}
